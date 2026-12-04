import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseLogcatThreadtimeLine } from '../src/main/services/adb/adbParsers.ts';
import type { AdbService } from '../src/main/services/adb/adbService.ts';
import type { AndroidAppService } from '../src/main/services/android/androidAppService.ts';
import type { AndroidDeviceManager } from '../src/main/services/android/androidDeviceManager.ts';
import type { AndroidDeviceService } from '../src/main/services/android/androidDeviceService.ts';
import type { AndroidDiagnosticsService } from '../src/main/services/android/androidDiagnosticsService.ts';
import type { AndroidFileService } from '../src/main/services/android/androidFileService.ts';
import { AndroidLogcatService } from '../src/main/services/android/androidLogcatService.ts';
import type { AndroidScreenService } from '../src/main/services/android/androidScreenService.ts';
import { AssertionEngine } from '../src/main/services/automation/assertionEngine.ts';
import { AutomationEngine } from '../src/main/services/automation/automationEngine.ts';
import { AutomationStorageService } from '../src/main/services/automation/automationStorage.ts';
import { BUILTIN_WORKFLOWS } from '../src/main/services/automation/builtinWorkflows.ts';
import { DeviceActionDispatcher } from '../src/main/services/automation/deviceActionDispatcher.ts';
import { EvidenceCollector } from '../src/main/services/automation/evidenceCollector.ts';
import { ManualInterventionService } from '../src/main/services/automation/executionHelpers.ts';
import { WorkflowParser } from '../src/main/services/automation/workflowParser.ts';
import { CarPlayService } from '../src/main/services/carplay/carplayService.ts';
import type { DeviceRegistry } from '../src/main/services/device/deviceRegistry.ts';
import { CrashAnrAnalyzer } from '../src/main/services/diagnostics/crashAnrAnalyzer.ts';
import { DiagnosticSessionService } from '../src/main/services/diagnostics/diagnosticSessionService.ts';
import { DiagnosticStorageService } from '../src/main/services/diagnostics/diagnosticStorageService.ts';
import { EventDetectionEngine } from '../src/main/services/diagnostics/eventDetectionEngine.ts';
import { IOSAutomationService } from '../src/main/services/ios/iosAutomationService.ts';
import type { IOSDeviceService } from '../src/main/services/ios/iosDeviceService.ts';
import type { IOSDiagnosticsService } from '../src/main/services/ios/iosDiagnosticsService.ts';
import type { IOSScreenService } from '../src/main/services/ios/iosScreenService.ts';
import { StructuredLogger } from '../src/main/services/logging/structuredLogger.ts';
import type { WorkflowDefinition } from '../src/shared/types/automation.ts';
import type { ManagedDevice } from '../src/shared/types/device.ts';

function waitForRunEnd(engine: AutomationEngine, runId: string, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for workflow end')), timeoutMs);
    const cur = engine.getActiveExecution();
    if (cur?.runId === runId && ['PASSED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(cur.status)) {
      clearTimeout(timer);
      resolve();
      return;
    }
    const handler = (st: { runId: string; status: string } | null) => {
      if (st?.runId === runId && ['PASSED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(st.status)) {
        clearTimeout(timer);
        engine.off('execution-updated', handler);
        resolve();
      }
    };
    engine.on('execution-updated', handler);
  });
}

function makeHarness(tmpDir: string, options: { failTapAttempts?: number; disconnectOnStep?: boolean; bonded?: boolean } = {}) {
  const logger = new StructuredLogger();
  const storage = new AutomationStorageService(path.join(tmpDir, 'auto.sqlite'));
  const diagStorage = new DiagnosticStorageService({
    dbPath: path.join(tmpDir, 'diag.sqlite'),
    sessionsDir: path.join(tmpDir, 'diag-sess')
  });
  const evidenceCollector = new EvidenceCollector(path.join(tmpDir, 'runs'));
  const manualService = new ManualInterventionService();
  const carplay = new CarPlayService(logger);

  let huOnline = true;
  let tapCount = 0;

  const huDev: ManagedDevice = {
    id: 'android:HU1',
    platform: 'android',
    serial: 'HU1',
    name: 'Automotive HU',
    model: 'IVI',
    connectionType: 'usb',
    connectionState: 'online',
    rawState: 'device',
    lastSeenAt: new Date().toISOString(),
    capabilities: {
      discovery: { supported: true },
      screenCapture: { supported: true },
      liveMirroring: { supported: true },
      touchControl: { supported: true },
      fileTransfer: { supported: true },
      appManagement: { supported: true },
      logCollection: { supported: true }
    }
  };

  const iosDev: ManagedDevice = {
    id: 'ios:UDID1',
    platform: 'ios',
    serial: 'UDID1',
    name: 'Test iPhone',
    model: 'iPhone15,2',
    osVersion: 'iOS 17.5',
    connectionType: 'usb',
    connectionState: 'online',
    rawState: 'paired',
    paired: true,
    trusted: true,
    lastSeenAt: new Date().toISOString(),
    capabilities: {
      discovery: { supported: true },
      screenCapture: { supported: false, reason: 'No DDI' },
      liveMirroring: { supported: false },
      touchControl: { supported: false },
      fileTransfer: { supported: false },
      appManagement: { supported: false },
      logCollection: { supported: true }
    }
  };

  const mockRegistry = {
    refreshAll: async () => (huOnline ? [huDev, iosDev] : [iosDev]),
    getDeviceById: (id: string) => (id === huDev.id ? (huOnline ? huDev : undefined) : id === iosDev.id ? iosDev : undefined),
    captureScreenshot: async (id: string) => ({
      deviceId: id,
      mimeType: 'image/png' as const,
      dataUrl: `data:image/png;base64,${Buffer.from('PNGTEST').toString('base64')}`,
      capturedAt: new Date().toISOString(),
      byteLength: 7
    })
  } as unknown as DeviceRegistry;

  const mockDeviceMgr = {
    reconnectDevice: async () => ({ ok: true, message: 'Reconnected' }),
    executeConsoleCommand: async (_serial: string, cmd: string) => {
      if (cmd.includes('uiautomator')) return { stdout: '', stderr: '', exitCode: 0, durationMs: 5 };
      if (cmd.includes('_autolab_ui.xml')) {
        return {
          stdout: '<node text="Test iPhone" bounds="[10,20][110,120]" /><node text="Confirm passkey 654321" bounds="[50,50][150,150]" />',
          stderr: '',
          exitCode: 0,
          durationMs: 5
        };
      }
      if (cmd.includes('dumpsys bluetooth_manager')) {
        return {
          stdout: options.bonded === false
            ? 'enabled: true\nBonded devices:\n'
            : 'enabled: true\nBonded devices:\n  AA:BB:CC:DD:EE:FF Test iPhone\nmConnectionState: CONNECTED\n',
          stderr: '',
          exitCode: 0,
          durationMs: 5
        };
      }
      return { stdout: '1', stderr: '', exitCode: 0, durationMs: 3 };
    }
  } as unknown as AndroidDeviceManager;

  const mockScreen = {
    sendInput: async (_serial: string, payload: { type: string }) => {
      if (options.disconnectOnStep) {
        huOnline = false;
        throw new Error('Device disconnected during action');
      }
      if (payload.type === 'tap' && options.failTapAttempts && ++tapCount <= options.failTapAttempts) {
        return { ok: false, message: `Transient tap fail #${tapCount}` };
      }
      return { ok: true, message: `Sent ${payload.type}` };
    }
  } as unknown as AndroidScreenService;

  const mockApps = {
    listApps: async () => [{ packageName: 'com.android.settings', apkPath: '/system/app/Settings.apk', isSystem: true }],
    performAction: async (_s: string, pkg: string) => ({ ok: true, message: `Performed action on ${pkg}` })
  } as unknown as AndroidAppService;

  const mockDiag = {
    getDiagnostics: async () => ({
      deviceId: 'android:HU1',
      capturedAt: new Date().toISOString(),
      batteryLevel: 100,
      chargingState: 'AC',
      storageSummary: '10G',
      memoryTotalMb: 4096,
      memoryAvailableMb: 2048,
      cpuInfo: 'arm64',
      resolution: '1080x2400',
      foregroundApp: 'com.android.settings/.Settings',
      androidVersion: 'Android 14',
      buildFingerprint: 'fp',
      uptime: '1h 0m'
    })
  } as unknown as AndroidDiagnosticsService;

  const logcat = new AndroidLogcatService({ requireAdb: () => 'adb' } as unknown as AdbService, logger);
  logcat.startLogcat = () => ({ ok: true, message: 'Mock logcat started' });
  logcat.stopLogcat = () => ({ ok: true, message: 'Mock logcat stopped' });
  // Seed one log line into memory buffer
  const sampleLine = parseLogcatThreadtimeLine('12-04 09:30:00.000 100 100 I BluetoothBondStateMachine: BOND_BONDED Test iPhone', 'android:HU1');
  // @ts-expect-error accessing internal test seed cleanly
  logcat.appendToMemory('android:HU1', [sampleLine]);

  const iosAuto = new IOSAutomationService(logger, (async () => {
    throw new Error('WDA offline');
  }) as unknown as typeof fetch);

  const sessions = new DiagnosticSessionService({
    storage: diagStorage,
    registry: mockRegistry,
    android: {} as unknown as AndroidDeviceService,
    logcat,
    detector: new EventDetectionEngine(),
    crashes: new CrashAnrAnalyzer(),
    logger
  });

  const assertions = new AssertionEngine({
    registry: mockRegistry,
    deviceManager: mockDeviceMgr,
    apps: mockApps,
    diagnostics: mockDiag,
    logcat,
    carplay,
    iosAutomation: iosAuto
  });

  const dispatcher = new DeviceActionDispatcher({
    registry: mockRegistry,
    deviceManager: mockDeviceMgr,
    screen: mockScreen,
    files: {} as unknown as AndroidFileService,
    apps: mockApps,
    logcat,
    diagnostics: mockDiag,
    ios: { discoverDevices: async () => [iosDev] } as unknown as IOSDeviceService,
    iosScreen: { captureScreenshot: async () => { throw new Error('No DDI mounted'); } } as unknown as IOSScreenService,
    iosDiag: {
      startSyslog: async () => ({ ok: false, message: 'idevicesyslog not installed in test harness' }),
      stopSyslog: () => ({ ok: true, message: 'Stopped' })
    } as unknown as IOSDiagnosticsService,
    iosAutomation: iosAuto,
    carplay,
    sessions,
    evidenceCollector,
    manualService
  });

  const engine = new AutomationEngine({
    storage,
    registry: mockRegistry,
    dispatcher,
    assertions,
    evidenceCollector,
    manualService,
    carplay,
    logger
  });

  return { storage, diagStorage, engine, carplay, cleanup: () => { storage.close(); diagStorage.close(); } };
}

test('WorkflowParser validates versioned schema, rejects unknown actions, duplicate IDs & script injection, and migrates 0.9', () => {
  const parser = new WorkflowParser();

  for (const wf of BUILTIN_WORKFLOWS) {
    const res = parser.validateDefinition(wf);
    assert.equal(res.valid, true, `Builtin workflow ${wf.id} failed validation: ${res.errors.join(', ')}`);
  }

  const migrated = parser.parseAndValidateJson(
    JSON.stringify({
      schemaVersion: '0.9',
      name: 'Legacy Test',
      steps: [{ id: 's1', action: 'control.waitFixed', target: 'all', params: { delayMs: 10 } }]
    })
  );
  assert.equal(migrated.valid, true);
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.workflow?.schemaVersion, '1.0');

  const badAction = parser.validateDefinition({
    schemaVersion: '1.0',
    name: 'Invalid',
    steps: [{ id: 's1', action: 'unknown.hackAction', target: 'all' }]
  });
  assert.equal(badAction.valid, false);
  assert.match(badAction.errors[0], /unknown/i);

  const dupIds = parser.validateDefinition({
    schemaVersion: '1.0',
    name: 'Dup',
    steps: [
      { id: 'same', action: 'control.waitFixed', target: 'all' },
      { id: 'same', action: 'control.waitFixed', target: 'all' }
    ]
  });
  assert.equal(dupIds.valid, false);

  const scriptInjected = parser.validateDefinition({
    schemaVersion: '1.0',
    name: 'EvalAttempt',
    steps: [{ id: 's1', action: 'android.execShell', target: 'android', params: { command: 'eval("bad()")' } }]
  });
  assert.equal(scriptInjected.valid, false);
  assert.match(scriptInjected.errors[0], /prohibited/i);
});

test('AutomationEngine executes sequential, parallel, conditional, retry, assertions, and evidence collection', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-p5-seq-'));
  const h = makeHarness(tmp, { failTapAttempts: 2 });

  try {
    const wf: WorkflowDefinition = {
      schemaVersion: '1.0',
      id: 'wf-seq-test',
      suiteId: 'suite-hu-regression',
      name: 'Seq Parallel Retry Test',
      description: '',
      category: 'Test',
      tags: [],
      devices: {},
      variables: { customVar: 'hello' },
      steps: [
        { id: 's1', action: 'device.verifyConnected', target: 'android', assertions: [{ id: 'a1', type: 'deviceConnected', target: 'android', operator: 'true', expected: 'true' }] },
        { id: 's2', action: 'android.tap', target: 'android', params: { x: 10, y: 20 }, retries: 2, retryDelayMs: 20 },
        { id: 'p1', action: 'android.captureScreenshot', target: 'android', mode: 'parallel', parallelGroup: 'grp1', params: { label: 'p-shot' } },
        { id: 'p2', action: 'android.captureLogcat', target: 'android', mode: 'parallel', parallelGroup: 'grp1', params: { maxLines: 50 } },
        { id: 'c1', action: 'control.waitFixed', target: 'all', condition: { type: 'variableEquals', variable: 'customVar', expected: 'nope' }, params: { delayMs: 100 } },
        { id: 'v1', action: 'android.validateAppState', target: 'android', params: { packageName: 'com.android.settings', requireForeground: true } }
      ]
    };

    h.storage.saveWorkflow(wf);
    const initial = await h.engine.startWorkflowRun(wf.id);
    await waitForRunEnd(h.engine, initial.runId);

    const detail = h.engine.getExecutionDetail(initial.runId);
    assert.ok(detail);
    assert.equal(detail.status, 'PASSED');
    assert.equal(detail.retryCount, 2);
    assert.equal(detail.steps[1].attempts, 3);
    assert.equal(detail.steps[4].status, 'SKIPPED');
    assert.ok(detail.evidence.some((e) => e.kind === 'screenshot-android' && fs.existsSync(e.filePath ?? '')));
    assert.ok(detail.evidence.some((e) => e.kind === 'logcat-snippet' && fs.existsSync(e.filePath ?? '')));
    assert.equal(fs.existsSync(path.join(detail.artifactsDir, 'execution-report.json')), true);
  } finally {
    h.engine.cancel('Test cleanup');
    h.cleanup();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AutomationEngine handles timeouts, cancellation, device disconnection & unavailable assertions honestly', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-p5-err-'));

  try {
    // 1. Timeout
    const h1 = makeHarness(tmp);
    h1.storage.saveWorkflow({
      schemaVersion: '1.0',
      id: 'wf-timeout',
      suiteId: 'suite-hu-regression',
      name: 'Timeout Test',
      description: '',
      category: 'Test',
      tags: [],
      devices: {},
      variables: {},
      steps: [{ id: 't1', action: 'control.waitFixed', target: 'all', timeoutMs: 80, params: { delayMs: 2000 } }]
    });
    const runT = await h1.engine.startWorkflowRun('wf-timeout');
    await waitForRunEnd(h1.engine, runT.runId);
    assert.equal(h1.engine.getExecutionDetail(runT.runId)?.status, 'TIMED_OUT');

    // 2. Cancellation
    h1.storage.saveWorkflow({
      schemaVersion: '1.0',
      id: 'wf-cancel',
      suiteId: 'suite-hu-regression',
      name: 'Cancel Test',
      description: '',
      category: 'Test',
      tags: [],
      devices: {},
      variables: {},
      steps: [
        { id: 'c1', action: 'control.waitFixed', target: 'all', timeoutMs: 5000, params: { delayMs: 3000 } },
        { id: 'c2', action: 'device.verifyConnected', target: 'android' }
      ]
    });
    const runC = await h1.engine.startWorkflowRun('wf-cancel');
    setTimeout(() => h1.engine.cancel('Engineer aborted'), 60);
    await waitForRunEnd(h1.engine, runC.runId);
    const detC = h1.engine.getExecutionDetail(runC.runId);
    assert.equal(detC?.status, 'CANCELLED');
    assert.equal(detC?.steps[1].status, 'SKIPPED');

    // 3. Unavailable assertion must NOT pass (iOS WDA offline)
    h1.storage.saveWorkflow({
      schemaVersion: '1.0',
      id: 'wf-unavail-assert',
      suiteId: 'suite-hu-regression',
      name: 'Unavailable Assertion Test',
      description: '',
      category: 'Test',
      tags: [],
      devices: {},
      variables: {},
      steps: [
        {
          id: 'u1',
          action: 'control.waitFixed',
          target: 'ios',
          params: { delayMs: 10 },
          assertions: [{ id: 'au1', type: 'uiElementExists', target: 'ios', operator: 'true', expected: 'Settings' }]
        }
      ]
    });
    const runU = await h1.engine.startWorkflowRun('wf-unavail-assert');
    await waitForRunEnd(h1.engine, runU.runId);
    const detU = h1.engine.getExecutionDetail(runU.runId);
    assert.equal(detU?.status, 'FAILED');
    assert.equal(detU?.steps[0].assertions[0].unavailable, true);
    assert.equal(detU?.steps[0].assertions[0].passed, false);
    h1.cleanup();

    // 4. Device disconnect mid-run + startup recovery
    const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-p5-disc-'));
    const h2 = makeHarness(tmp2, { disconnectOnStep: true });
    h2.storage.saveWorkflow({
      schemaVersion: '1.0',
      id: 'wf-disc',
      suiteId: 'suite-hu-regression',
      name: 'Disconnect Test',
      description: '',
      category: 'Test',
      tags: [],
      devices: {},
      variables: {},
      steps: [{ id: 'd1', action: 'android.tap', target: 'android', params: { x: 1, y: 1 } }]
    });
    const runD = await h2.engine.startWorkflowRun('wf-disc');
    await waitForRunEnd(h2.engine, runD.runId);
    assert.equal(h2.engine.getExecutionDetail(runD.runId)?.status, 'FAILED');
    // Simulate active run saved on crash -> recoverInterruptedRuns
    h2.storage.saveExecutionRun({ ...h2.engine.getExecutionDetail(runD.runId)!, runId: 'run-crashed', status: 'RUNNING' });
    h2.cleanup();

    const restarted = new AutomationStorageService(path.join(tmp2, 'auto.sqlite'));
    assert.equal(restarted.getExecutionDetail('run-crashed')?.status, 'CANCELLED');
    restarted.close();
    fs.rmSync(tmp2, { recursive: true, force: true });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Bluetooth E2E pairing workflow & CarPlay scenario execute with manual intervention & real bond/state assertions', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-p5-btcp-'));
  const h = makeHarness(tmp, { bonded: true });

  try {
    // 1. End-to-End Bluetooth Pairing template (with manual gate confirmation)
    const btRun = await h.engine.startWorkflowRun('wf-builtin-bt-pairing', {
      variables: { bluetoothDeviceName: 'Test iPhone' }
    });

    try {
      const waitManual = async () => {
        for (let i = 0; i < 150; i++) {
          const cur = h.engine.getActiveExecution();
          if (cur?.status === 'WAITING' && cur.activeManualIntervention) {
            h.engine.resolveManualIntervention(true, 'Passkey 654321 confirmed on both screens');
            return;
          }
          if (cur && ['FAILED', 'CANCELLED', 'TIMED_OUT', 'PASSED'].includes(cur.status)) {
            throw new Error(`Workflow ended prematurely (${cur.status}): ${cur.failureReason ?? 'no reason'}`);
          }
          await new Promise((r) => setTimeout(r, 40));
        }
        const curEnd = h.engine.getActiveExecution();
      throw new Error(
        `Manual gate never triggered (step=${curEnd?.currentStepId}, status=${curEnd?.status}, steps=${curEnd?.steps.map((s) => `${s.stepId}:${s.status}`).join(',')})`
      );
      };
      await waitManual();
    } finally {
      await waitForRunEnd(h.engine, btRun.runId).catch(() => {});
    }

    const btDetail = h.engine.getExecutionDetail(btRun.runId);
    assert.equal(btDetail?.status, 'PASSED');
    assert.ok(btDetail?.evidence.some((e) => e.kind === 'manual-record'));
    assert.ok(btDetail?.evidence.some((e) => e.kind === 'bluetooth-state'));

    // 2. CarPlay Connection Scenario A template
    const cpRun = await h.engine.startWorkflowRun('wf-builtin-cp-connect');
    try {
      for (let i = 0; i < 150; i++) {
        const cur = h.engine.getActiveExecution();
        if (cur?.status === 'WAITING' && cur.activeManualIntervention) {
          h.carplay.setManualHint('CONNECTED', 'CarPlay started');
          h.engine.resolveManualIntervention(true, 'CarPlay initiated');
          break;
        }
        await new Promise((r) => setTimeout(r, 40));
      }
    } finally {
      await waitForRunEnd(h.engine, cpRun.runId).catch(() => {});
    }
    assert.equal(h.engine.getExecutionDetail(cpRun.runId)?.status, 'PASSED');
  } finally {
    h.engine.cancel('Test cleanup');
    await new Promise((r) => setTimeout(r, 20));
    h.cleanup();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
