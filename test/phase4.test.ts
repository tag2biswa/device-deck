import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseLogcatThreadtimeLine } from '../src/main/services/adb/adbParsers.ts';
import type { AdbService } from '../src/main/services/adb/adbService.ts';
import type { AndroidDeviceService } from '../src/main/services/android/androidDeviceService.ts';
import { AndroidLogcatService } from '../src/main/services/android/androidLogcatService.ts';
import { CarPlayScenarioService } from '../src/main/services/carplay/carplayScenarioService.ts';
import { CarPlayService } from '../src/main/services/carplay/carplayService.ts';
import type { DeviceRegistry } from '../src/main/services/device/deviceRegistry.ts';
import { CrashAnrAnalyzer } from '../src/main/services/diagnostics/crashAnrAnalyzer.ts';
import { DiagnosticSessionService } from '../src/main/services/diagnostics/diagnosticSessionService.ts';
import { DiagnosticStorageService } from '../src/main/services/diagnostics/diagnosticStorageService.ts';
import { EventDetectionEngine } from '../src/main/services/diagnostics/eventDetectionEngine.ts';
import { IOSAutomationService } from '../src/main/services/ios/iosAutomationService.ts';
import { parseIdeviceKeyValues } from '../src/main/services/ios/iosDeviceService.ts';
import { IOSDiagnosticsService, parseIosSyslogLine } from '../src/main/services/ios/iosDiagnosticsService.ts';
import { StructuredLogger } from '../src/main/services/logging/structuredLogger.ts';
import type { ManagedDevice } from '../src/shared/types/device.ts';

test('iOS metadata & syslog parsers preserve device identity without fabricating fields', () => {
  const info = parseIdeviceKeyValues('DeviceName: Test iPhone\nProductType: iPhone15,2\nProductVersion: 17.5.1\nBuildVersion: 21F90\n');
  assert.equal(info.DeviceName, 'Test iPhone');
  assert.equal(info.ProductVersion, '17.5.1');

  const log = parseIosSyslogLine(
    'Dec  4 09:15:20 iPhone SpringBoard(CarPlay)[412] <Error>: CarPlay session failed timeout',
    'ios:00008120-TEST'
  );
  assert.equal(log.deviceSource, 'ios');
  assert.equal(log.deviceId, 'ios:00008120-TEST');
  assert.equal(log.level, 'E');
  assert.equal(log.pid, '412');
  assert.equal(log.tag, 'SpringBoard');
});

test('CarPlayService tracks observed & inferred states across USB, Wireless, Custom OEM tags, and disconnects', () => {
  const logger = new StructuredLogger();
  const cp = new CarPlayService(logger, ['MyOemCarPlayHal']);

  assert.equal(cp.getSnapshot().state, 'DISCONNECTED');

  cp.processDeviceLifecycle({
    id: 'ev-ios-1',
    timestamp: new Date().toISOString(),
    kind: 'connected',
    deviceId: 'ios:UDID1',
    deviceName: 'Engineer iPhone',
    platform: 'ios',
    message: 'Connected'
  });
  assert.equal(cp.getSnapshot().state, 'DEVICE_DETECTED');
  assert.equal(cp.getSnapshot().evidenceMode, 'observed');

  cp.processLogBatch('android:HU1', [
    parseLogcatThreadtimeLine('12-04 09:20:01.000 500 500 I MyOemCarPlayHal: CarPlay wireless wifi initiation request', 'android:HU1'),
    parseLogcatThreadtimeLine('12-04 09:20:02.000 500 500 I iAP2: MFi auth challenge sent over usb', 'android:HU1'),
    parseLogcatThreadtimeLine('12-04 09:20:03.000 500 500 I CarPlay: negotiating projection handover', 'android:HU1'),
    parseLogcatThreadtimeLine('12-04 09:20:04.000 500 500 I CarPlay: RTSP projection started connected', 'android:HU1')
  ]);
  const snap = cp.getSnapshot();
  assert.equal(snap.state, 'CONNECTED');
  assert.equal(snap.evidenceMode, 'inferred');
  assert.ok(snap.connectedSince);

  cp.processLogBatch('ios:UDID1', [
    parseIosSyslogLine('Dec  4 09:20:10 iPhone WirelessCarPlay[99] <Error>: CarPlay handshake failed timeout', 'ios:UDID1')
  ]);
  assert.equal(cp.getSnapshot().state, 'CONNECTION_FAILED');

  // Disconnect cleanup transition
  cp.processDeviceLifecycle({
    id: 'ev-ios-2',
    timestamp: new Date().toISOString(),
    kind: 'disconnected',
    deviceId: 'ios:UDID1',
    deviceName: 'Engineer iPhone',
    platform: 'ios',
    message: 'Disconnected'
  });
  assert.equal(cp.getSnapshot().state, 'DISCONNECTED');
});

test('IOSAutomationService strictly separates iphone-ui vs carplay-ui and executes WDA protocol cleanly', async () => {
  const logger = new StructuredLogger();
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('http://127.0.0.1:4723')) {
      throw new Error('Appium offline');
    }
    const mk = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

    if (url.endsWith('/status')) return mk({ value: { ready: true } });
    if (url.endsWith('/session') && init?.method === 'POST') return mk({ sessionId: 'wda-sess-42' });
    if (url.endsWith('/session/wda-sess-42/wda/tap/0')) return mk({ value: null });
    if (url.endsWith('/screenshot')) return mk({ value: Buffer.from('PNGMOCK').toString('base64') });
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const auto = new IOSAutomationService(logger, mockFetch);

  // CarPlay UI scope must always refuse and give manual instructions
  const cpRes = await auto.executeAction({
    scope: 'carplay-ui',
    action: 'tap',
    deviceId: 'ios:1',
    x: 100,
    y: 200
  });
  assert.equal(cpRes.ok, false);
  assert.equal(cpRes.requiresManualIntervention, true);

  auto.configureEndpoints('http://127.0.0.1:8100', 'http://127.0.0.1:4723');
  const st = await auto.getStatus();
  assert.equal(st.wdaReachable, true);
  assert.equal(st.appiumReachable, false);

  const launchRes = await auto.executeAction({
    scope: 'iphone-ui',
    action: 'launchApp',
    deviceId: 'ios:1',
    bundleId: 'com.apple.Preferences'
  });
  assert.equal(launchRes.ok, true);

  const tapRes = await auto.executeAction({
    scope: 'iphone-ui',
    action: 'tap',
    deviceId: 'ios:1',
    x: 150,
    y: 300
  });
  assert.equal(tapRes.ok, true);

  const shotRes = await auto.executeAction({
    scope: 'iphone-ui',
    action: 'screenshot',
    deviceId: 'ios:1'
  });
  assert.equal(shotRes.ok, true);
  assert.match(shotRes.screenshotDataUrl ?? '', /^data:image\/png;base64,/);
});

test('CarPlayScenarioService & unified diagnostics integrate CarPlay transitions honestly when hardware is absent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-phase4-'));
  try {
    const logger = new StructuredLogger();
    const storage = new DiagnosticStorageService({
      dbPath: path.join(dir, 'p4.sqlite'),
      sessionsDir: path.join(dir, 'sess')
    });
    const detector = new EventDetectionEngine();
    const crashes = new CrashAnrAnalyzer();
    const carplay = new CarPlayService(logger);
    const mockHu: ManagedDevice = {
      id: 'android:HU',
      platform: 'android',
      serial: 'HU',
      name: 'Android HU',
      model: 'IVI',
      connectionType: 'usb',
      connectionState: 'offline',
      rawState: 'offline',
      lastSeenAt: new Date().toISOString(),
      capabilities: {
        discovery: { supported: true },
        screenCapture: { supported: false },
        liveMirroring: { supported: false },
        touchControl: { supported: false },
        fileTransfer: { supported: false },
        appManagement: { supported: false },
        logCollection: { supported: false }
      }
    };
    const mockRegistry = {
      refreshAll: async () => [mockHu],
      getDeviceById: () => mockHu,
      getEnvironmentCapabilities: async () => ({
        os: 'darwin',
        arch: 'x64',
        nodeVersion: process.version,
        adb: { available: true, executablePath: 'adb', version: '36.0' },
        scrcpy: { available: false, executablePath: null, version: null },
        ios: {
          platformSupported: true,
          xcrunAvailable: true,
          simctlAvailable: false,
          devicectlAvailable: false,
          ideviceIdAvailable: false,
          ideviceInfoAvailable: false,
          idevicePairAvailable: false,
          ideviceScreenshotAvailable: false,
          ideviceSyslogAvailable: false,
          missingTools: ['libimobiledevice (idevice_id / ideviceinfo)'],
          limitationsSummary: 'Restricted'
        }
      })
    } as unknown as DeviceRegistry;

    const sessions = new DiagnosticSessionService({
      storage,
      registry: mockRegistry,
      android: {} as unknown as AndroidDeviceService,
      logcat: new AndroidLogcatService({ requireAdb: () => 'adb' } as unknown as AdbService, logger),
      detector,
      crashes,
      logger
    });

    const scenarioSvc = new CarPlayScenarioService({
      registry: mockRegistry,
      carplay,
      sessions,
      iosDiag: new IOSDiagnosticsService(logger)
    });

    const runA = await scenarioSvc.runScenario('scenario-a-detection');
    assert.equal(runA.status, 'blocked');
    assert.match(runA.summary, /libimobiledevice/i);

    const runB = await scenarioSvc.runScenario('scenario-b-connection');
    assert.equal(runB.status, 'blocked');

    // Feed live CarPlay transition into timeline
    carplay.on('signal', (sig) => sessions.recordCarPlaySignal(sig));
    carplay.setManualHint('CONNECTED', 'Verified manually by bench engineer');
    const timeline = sessions.buildTimeline();
    assert.ok(timeline.some((t) => t.kind === 'carplay' && t.detectionMethod === 'manual-engineer-confirmation'));

    storage.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
