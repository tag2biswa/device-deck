import type {
  ExecutionEvidenceItem,
  ManualInterventionRequest,
  WorkflowStep
} from '../../../shared/types/automation';
import type { ManagedDevice } from '../../../shared/types/device';
import type { AndroidAppService } from '../android/androidAppService';
import type { AndroidDeviceManager } from '../android/androidDeviceManager';
import type { AndroidDiagnosticsService } from '../android/androidDiagnosticsService';
import type { AndroidFileService } from '../android/androidFileService';
import type { AndroidLogcatService } from '../android/androidLogcatService';
import type { AndroidScreenService } from '../android/androidScreenService';
import type { CarPlayService } from '../carplay/carplayService';
import type { DeviceRegistry } from '../device/deviceRegistry';
import type { DiagnosticSessionService } from '../diagnostics/diagnosticSessionService';
import type { IOSAutomationService } from '../ios/iosAutomationService';
import type { IOSDeviceService } from '../ios/iosDeviceService';
import type { IOSDiagnosticsService } from '../ios/iosDiagnosticsService';
import type { IOSScreenService } from '../ios/iosScreenService';
import type { EvidenceCollector } from './evidenceCollector';
import {
  type ManualInterventionService,
  TimeoutManager,
  type VariableManager,
  WorkflowCancelledError
} from './executionHelpers';

export interface DispatchContext {
  runId: string;
  androidDeviceId: string | null;
  iosDeviceId: string | null;
  vars: VariableManager;
  signal: AbortSignal;
  evidence: ExecutionEvidenceItem[];
  onManualRequest?: (req: ManualInterventionRequest | null) => void;
}

export interface DispatchOutcome {
  message: string;
  output?: Record<string, unknown>;
  skipped?: boolean;
}

function findUiBoundsCenter(xml: string, query: string): { x: number; y: number } | null {
  const lowerQ = query.toLowerCase();
  const nodeRe = /<node\b[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = nodeRe.exec(xml)) !== null) {
    const tag = match[0];
    if (!tag.toLowerCase().includes(lowerQ)) continue;
    const b = tag.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (b) {
      const x = Math.round((Number(b[1]) + Number(b[3])) / 2);
      const y = Math.round((Number(b[2]) + Number(b[4])) / 2);
      return { x, y };
    }
  }
  return null;
}

export class DeviceActionDispatcher {
  private readonly registry: DeviceRegistry;
  private readonly deviceManager: AndroidDeviceManager;
  private readonly screen: AndroidScreenService;
  private readonly files: AndroidFileService;
  private readonly apps: AndroidAppService;
  private readonly logcat: AndroidLogcatService;
  private readonly diagnostics: AndroidDiagnosticsService;
  private readonly ios: IOSDeviceService;
  private readonly iosScreen: IOSScreenService;
  private readonly iosDiag: IOSDiagnosticsService;
  private readonly iosAutomation: IOSAutomationService;
  private readonly carplay: CarPlayService;
  private readonly sessions: DiagnosticSessionService;
  private readonly evidenceCollector: EvidenceCollector;
  private readonly manualService: ManualInterventionService;
  private readonly timeoutMgr = new TimeoutManager();

  constructor(deps: {
    registry: DeviceRegistry;
    deviceManager: AndroidDeviceManager;
    screen: AndroidScreenService;
    files: AndroidFileService;
    apps: AndroidAppService;
    logcat: AndroidLogcatService;
    diagnostics: AndroidDiagnosticsService;
    ios: IOSDeviceService;
    iosScreen: IOSScreenService;
    iosDiag: IOSDiagnosticsService;
    iosAutomation: IOSAutomationService;
    carplay: CarPlayService;
    sessions: DiagnosticSessionService;
    evidenceCollector: EvidenceCollector;
    manualService: ManualInterventionService;
  }) {
    this.registry = deps.registry;
    this.deviceManager = deps.deviceManager;
    this.screen = deps.screen;
    this.files = deps.files;
    this.apps = deps.apps;
    this.logcat = deps.logcat;
    this.diagnostics = deps.diagnostics;
    this.ios = deps.ios;
    this.iosScreen = deps.iosScreen;
    this.iosDiag = deps.iosDiag;
    this.iosAutomation = deps.iosAutomation;
    this.carplay = deps.carplay;
    this.sessions = deps.sessions;
    this.evidenceCollector = deps.evidenceCollector;
    this.manualService = deps.manualService;
  }

  private resolveDevice(deviceId: string | null, platform: 'android' | 'ios'): ManagedDevice {
    const dev = deviceId ? this.registry.getDeviceById(deviceId) : undefined;
    if (!dev || dev.platform !== platform) {
      throw new Error(`Required ${platform.toUpperCase()} device is not connected/selected.`);
    }
    return dev;
  }

  async dispatch(step: WorkflowStep, ctx: DispatchContext): Promise<DispatchOutcome> {
    if (ctx.signal.aborted) throw new WorkflowCancelledError();
    const params = ctx.vars.resolveParams(step.params ?? {});
    const stepTimeout = step.timeoutMs ?? 20000;

    switch (step.action) {
      // --- Device Management ---
      case 'device.verifyConnected': {
        await this.registry.refreshAll();
        if (step.target === 'ios') {
          const dev = this.resolveDevice(ctx.iosDeviceId, 'ios');
          if (params.requirePaired && !dev.paired) {
            throw new Error(`iPhone ${dev.name} is connected but not trusted/paired.`);
          }
          return { message: `iPhone verified: ${dev.name} (${dev.connectionState})`, output: { deviceId: dev.id, paired: dev.paired } };
        }
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        if (dev.connectionState !== 'online') {
          throw new Error(`Android HU ${dev.name} state is "${dev.connectionState}", expected online.`);
        }
        return { message: `Android HU verified: ${dev.name} (${dev.serial})`, output: { deviceId: dev.id, serial: dev.serial } };
      }

      case 'device.waitForConnection': {
        const pollMs = Math.max(400, Number(params.pollIntervalMs ?? 1000));
        const deadline = Date.now() + stepTimeout;
        while (Date.now() < deadline) {
          if (ctx.signal.aborted) throw new WorkflowCancelledError();
          const list = await this.registry.refreshAll();
          const targetId = step.target === 'ios' ? ctx.iosDeviceId : ctx.androidDeviceId;
          const match = list.find(
            (d) => (targetId ? d.id === targetId : d.platform === step.target) && d.connectionState === 'online'
          );
          if (match) {
            return { message: `Device online: ${match.name}`, output: { deviceId: match.id } };
          }
          await this.timeoutMgr.delay(pollMs, ctx.signal);
        }
        throw new Error(`Timed out waiting for ${step.target} device connection.`);
      }

      case 'device.reconnect': {
        if (step.target === 'ios') {
          await this.ios.discoverDevices();
          await this.registry.refreshAll();
          return { message: 'Refreshed iOS device discovery.' };
        }
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.deviceManager.reconnectDevice(dev.serial);
        await this.registry.refreshAll();
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'device.readMetadata': {
        const dev = step.target === 'ios'
          ? this.resolveDevice(ctx.iosDeviceId, 'ios')
          : this.resolveDevice(ctx.androidDeviceId, 'android');
        return {
          message: `Read metadata for ${dev.name} (${dev.osVersion ?? 'Unknown OS'})`,
          output: { ...dev }
        };
      }

      // --- Android HU ---
      case 'android.launchApp': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.apps.performAction(dev.serial, String(params.packageName), 'launch');
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.stopApp': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.apps.performAction(dev.serial, String(params.packageName), 'force-stop');
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.tap': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.screen.sendInput(dev.serial, { type: 'tap', x: Number(params.x), y: Number(params.y) });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.swipe': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.screen.sendInput(dev.serial, {
          type: 'swipe',
          x1: Number(params.x1),
          y1: Number(params.y1),
          x2: Number(params.x2),
          y2: Number(params.y2),
          durationMs: Number(params.durationMs ?? 300)
        });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.longPress': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const x = Number(params.x ?? 500);
        const y = Number(params.y ?? 500);
        const res = await this.screen.sendInput(dev.serial, {
          type: 'swipe',
          x1: x,
          y1: y,
          x2: x,
          y2: y,
          durationMs: Number(params.durationMs ?? 900)
        });
        if (!res.ok) throw new Error(res.message);
        return { message: `Long press at (${x}, ${y})` };
      }

      case 'android.inputText': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.screen.sendInput(dev.serial, { type: 'text', text: String(params.text ?? '') });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.pressKey': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const key = String(params.key ?? 'KEYCODE_HOME') as Parameters<AndroidScreenService['sendInput']>[1] extends infer U
          ? U extends { type: 'key'; key: infer K }
            ? K
            : never
          : never;
        const res = await this.screen.sendInput(dev.serial, { type: 'key', key });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.openBluetoothSettings': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.deviceManager.executeConsoleCommand(
          dev.serial,
          'am start -a android.settings.BLUETOOTH_SETTINGS'
        );
        if (res.exitCode !== 0) throw new Error(res.stderr || 'Failed to open Bluetooth settings');
        return { message: 'Opened Android HU Bluetooth Settings' };
      }

      case 'android.execShell': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const cmd = String(params.command ?? '');
        if (!step.confirmedDestructive && /\b(rm|rmdir|mkfs|format|dd|reboot|wipe|pm\s+clear|uninstall)\b/i.test(cmd)) {
          const ans = await this.manualService.waitForConfirmation(
            ctx.runId,
            step.id,
            'Confirm Destructive Shell Command',
            `Allow execution of: adb shell ${cmd}?`,
            'android',
            ctx.signal,
            ctx.onManualRequest
          );
          if (!ans.confirmed) throw new Error('Destructive shell action rejected by engineer.');
        }
        const res = await this.deviceManager.executeConsoleCommand(dev.serial, cmd);
        ctx.vars.set('lastOutput', res.stdout.trim());
        if (res.exitCode !== 0) {
          throw new Error(res.stderr || `Shell exited with code ${res.exitCode}`);
        }
        return {
          message: `Executed shell command (${res.durationMs}ms)`,
          output: { stdout: res.stdout, exitCode: res.exitCode }
        };
      }

      case 'android.installApk': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.apps.installApks(dev.serial, [String(params.apkPath)], Boolean(params.updateExisting ?? true));
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.pushFile': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const res = await this.files.pushFile(
          dev.serial,
          String(params.localPath),
          String(params.remoteDir ?? '/sdcard/Download'),
          Boolean(params.overwrite)
        );
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'android.pullFile': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const localDir = String(params.localDir || '').trim() || this.evidenceCollector.getRunDir(ctx.runId);
        const res = await this.files.pullFile(dev.serial, String(params.remotePath), localDir, true);
        if (!res.ok) throw new Error(res.message);
        return { message: res.message, output: { outputPath: res.outputPath } };
      }

      case 'android.captureScreenshot': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const shot = await this.registry.captureScreenshot(dev.id);
        const ev = this.evidenceCollector.savePngBase64(
          ctx.runId,
          step.id,
          'screenshot-android',
          dev.id,
          shot.dataUrl,
          String(params.label || 'hu-screenshot')
        );
        ctx.evidence.push(ev);
        return { message: `Captured HU screenshot -> ${ev.summary}`, output: { filePath: ev.filePath } };
      }

      case 'android.captureLogcat': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        let entries = this.logcat.getMemoryLogs(dev.id);
        const filterStr = String(params.filterRegex ?? '').trim();
        if (filterStr) {
          const re = new RegExp(filterStr, 'i');
          entries = entries.filter((l) => re.test(l.tag) || re.test(l.message));
        }
        const slice = entries.slice(-Math.max(10, Number(params.maxLines ?? 250)));
        const ev = this.evidenceCollector.saveLogsSnippet(ctx.runId, step.id, 'logcat-snippet', dev.id, slice, 'logcat');
        ctx.evidence.push(ev);
        return { message: `Saved ${slice.length} logcat lines`, output: { count: slice.length, filePath: ev.filePath } };
      }

      case 'android.waitForUiElement': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const target = String(params.textOrId ?? '').trim();
        const deadline = Date.now() + stepTimeout;
        while (Date.now() < deadline) {
          if (ctx.signal.aborted) throw new WorkflowCancelledError();
          await this.deviceManager.executeConsoleCommand(dev.serial, 'uiautomator dump /sdcard/_autolab_ui.xml');
          const dump = await this.deviceManager.executeConsoleCommand(dev.serial, 'cat /sdcard/_autolab_ui.xml');
          const center = findUiBoundsCenter(dump.stdout, target);
          if (center) {
            ctx.vars.set('lastUiMatch', target);
            return { message: `Found HU UI element "${target}" at (${center.x}, ${center.y})`, output: center };
          }
          await this.timeoutMgr.delay(1000, ctx.signal);
        }
        throw new Error(`Timed out waiting for HU UI element "${target}".`);
      }

      case 'android.validateAppState': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const pkg = String(params.packageName);
        const list = await this.apps.listApps(dev.serial, true);
        const found = list.some((a) => a.packageName === pkg);
        if (!found) throw new Error(`Package ${pkg} is not installed.`);
        const snap = await this.diagnostics.getDiagnostics(dev.serial);
        if (params.requireForeground && !(snap.foregroundApp ?? '').includes(pkg)) {
          throw new Error(`Package ${pkg} is installed but foreground is "${snap.foregroundApp ?? 'none'}".`);
        }
        return { message: `Validated app ${pkg} (foreground: ${snap.foregroundApp ?? 'unknown'})`, output: { foregroundApp: snap.foregroundApp } };
      }

      // --- iPhone ---
      case 'ios.verifyConnected': {
        const list = await this.registry.refreshAll();
        const dev = ctx.iosDeviceId
          ? list.find((d) => d.id === ctx.iosDeviceId)
          : list.find((d) => d.platform === 'ios');
        if (!dev) {
          throw new Error('iPhone not detected on workstation (ensure USB attached & libimobiledevice installed).');
        }
        if (params.requireTrusted && !dev.paired) {
          throw new Error(`iPhone ${dev.name} is attached but not yet trusted/paired.`);
        }
        return { message: `iPhone verified: ${dev.name} (${dev.osVersion ?? 'iOS'})`, output: { deviceId: dev.id, paired: dev.paired } };
      }

      case 'ios.readDeviceInfo': {
        const dev = this.resolveDevice(ctx.iosDeviceId, 'ios');
        return { message: `iPhone: ${dev.name} (${dev.model}, ${dev.osVersion ?? 'Unknown'})`, output: { ...dev } };
      }

      case 'ios.launchApp': {
        const res = await this.iosAutomation.executeAction({
          scope: 'iphone-ui',
          action: 'launchApp',
          deviceId: ctx.iosDeviceId ?? 'ios:none',
          bundleId: String(params.bundleId ?? 'com.apple.Preferences')
        });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'ios.xcuitestTap': {
        const res = await this.iosAutomation.executeAction({
          scope: 'iphone-ui',
          action: 'tap',
          deviceId: ctx.iosDeviceId ?? 'ios:none',
          x: Number(params.x ?? 200),
          y: Number(params.y ?? 300)
        });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'ios.captureScreenshot': {
        const dev = ctx.iosDeviceId ? this.registry.getDeviceById(ctx.iosDeviceId) : undefined;
        if (!dev || dev.platform !== 'ios') {
          if (params.failIfUnsupported) throw new Error('iPhone unavailable for screenshot.');
          return { message: 'iPhone screenshot unavailable (no physical iPhone connected).' };
        }
        try {
          const shot = await this.iosScreen.captureScreenshot(dev.serial);
          const ev = this.evidenceCollector.savePngBase64(ctx.runId, step.id, 'screenshot-ios', dev.id, shot.dataUrl, 'iphone-shot');
          ctx.evidence.push(ev);
          return { message: `Captured iPhone screenshot (${ev.summary})`, output: { filePath: ev.filePath } };
        } catch (err) {
          if (params.failIfUnsupported) throw err;
          const ev = this.evidenceCollector.saveTextArtifact(
            ctx.runId,
            step.id,
            'screenshot-ios',
            dev.id,
            'ios-screenshot-unavailable.txt',
            err instanceof Error ? err.message : 'Screenshot unavailable',
            'iPhone screenshot unavailable on current tooling'
          );
          ctx.evidence.push(ev);
          return { message: `iOS screenshot unavailable (honestly recorded): ${err instanceof Error ? err.message : ''}` };
        }
      }

      case 'ios.validateUiState': {
        const res = await this.iosAutomation.executeAction({
          scope: 'iphone-ui',
          action: 'validateTextPresent',
          deviceId: ctx.iosDeviceId ?? 'ios:none',
          expectedText: String(params.expectedText ?? '')
        });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      case 'ios.waitForUiCondition': {
        const res = await this.iosAutomation.executeAction({
          scope: 'iphone-ui',
          action: 'waitForElement',
          deviceId: ctx.iosDeviceId ?? 'ios:none',
          using: 'name',
          value: String(params.elementName ?? ''),
          timeoutMs: stepTimeout
        });
        if (!res.ok) throw new Error(res.message);
        return { message: res.message };
      }

      // --- CarPlay ---
      case 'carplay.verifyAvailability': {
        const snap = this.carplay.getSnapshot();
        return {
          message: `CarPlay monitor active (current: ${snap.state}, ${snap.evidenceMode})`,
          output: { state: snap.state, transport: snap.transport, evidenceMode: snap.evidenceMode }
        };
      }

      case 'carplay.waitForConnection':
      case 'carplay.waitForDisconnection': {
        const desired = step.action === 'carplay.waitForConnection' ? 'CONNECTED' : 'DISCONNECTED';
        const deadline = Date.now() + stepTimeout;
        while (Date.now() < deadline) {
          if (ctx.signal.aborted) throw new WorkflowCancelledError();
          const snap = this.carplay.getSnapshot();
          if (snap.state === desired) {
            ctx.vars.set('carplayConnectedSince', snap.connectedSince ?? '');
            return { message: `CarPlay state reached ${desired} (${snap.evidenceMode})`, output: { ...snap } };
          }
          await this.timeoutMgr.delay(600, ctx.signal);
        }
        throw new Error(`Timed out waiting for CarPlay state ${desired} (current: ${this.carplay.getSnapshot().state}).`);
      }

      case 'carplay.validateState': {
        const expected = String(params.expectedState ?? 'CONNECTED');
        const snap = this.carplay.getSnapshot();
        if (snap.state !== expected) {
          throw new Error(`Expected CarPlay state ${expected}, but observed ${snap.state} (${snap.evidenceMode}).`);
        }
        return { message: `Validated CarPlay state ${snap.state} (${snap.evidenceMode})` };
      }

      case 'carplay.captureProjectionScreenshot': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const shot = await this.registry.captureScreenshot(dev.id);
        const ev = this.evidenceCollector.savePngBase64(
          ctx.runId,
          step.id,
          'screenshot-android',
          dev.id,
          shot.dataUrl,
          String(params.label || 'carplay-projection')
        );
        ctx.evidence.push(ev);
        return { message: `Captured HU CarPlay projection screenshot -> ${ev.summary}` };
      }

      case 'carplay.collectLogs': {
        const snap = this.carplay.getSnapshot();
        const ev = this.evidenceCollector.saveTextArtifact(
          ctx.runId,
          step.id,
          'carplay-state',
          ctx.androidDeviceId ?? undefined,
          'carplay-signals.json',
          JSON.stringify(snap, null, 2),
          `CarPlay state ${snap.state} (${snap.recentSignals.length} signals)`
        );
        ctx.evidence.push(ev);
        return { message: `Collected CarPlay state & ${snap.recentSignals.length} signal(s)` };
      }

      // --- Bluetooth ---
      case 'bluetooth.enable': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        await this.deviceManager.executeConsoleCommand(dev.serial, 'svc bluetooth enable');
        const st = await this.deviceManager.executeConsoleCommand(dev.serial, 'settings get global bluetooth_on');
        return { message: `Bluetooth enable command completed (bluetooth_on=${st.stdout.trim()})`, output: { bluetoothOn: st.stdout.trim() } };
      }

      case 'bluetooth.startDiscovery': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        await this.deviceManager.executeConsoleCommand(dev.serial, 'am start -a android.settings.BLUETOOTH_SETTINGS');
        await this.deviceManager.executeConsoleCommand(dev.serial, 'am start -a android.bluetooth.adapter.action.REQUEST_DISCOVERABLE');
        return { message: 'Opened HU Bluetooth settings & requested discovery/discoverable mode' };
      }

      case 'bluetooth.waitForDevice': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const needle = String(params.deviceName || 'iPhone').trim();
        const deadline = Date.now() + stepTimeout;
        while (Date.now() < deadline) {
          if (ctx.signal.aborted) throw new WorkflowCancelledError();
          await this.deviceManager.executeConsoleCommand(dev.serial, 'uiautomator dump /sdcard/_autolab_ui.xml');
          const dump = await this.deviceManager.executeConsoleCommand(dev.serial, 'cat /sdcard/_autolab_ui.xml');
          const mgr = await this.deviceManager.executeConsoleCommand(dev.serial, 'dumpsys bluetooth_manager');
          if (
            dump.stdout.toLowerCase().includes(needle.toLowerCase()) ||
            mgr.stdout.toLowerCase().includes(needle.toLowerCase())
          ) {
            return { message: `Found Bluetooth device "${needle}" on HU` };
          }
          await this.timeoutMgr.delay(1200, ctx.signal);
        }
        throw new Error(`Timed out waiting for Bluetooth device "${needle}" to appear.`);
      }

      case 'bluetooth.selectDevice': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const needle = String(params.deviceName || 'iPhone').trim();
        await this.deviceManager.executeConsoleCommand(dev.serial, 'uiautomator dump /sdcard/_autolab_ui.xml');
        const dump = await this.deviceManager.executeConsoleCommand(dev.serial, 'cat /sdcard/_autolab_ui.xml');
        const center = findUiBoundsCenter(dump.stdout, needle);
        if (!center) {
          throw new Error(`Could not locate "${needle}" on Android HU Bluetooth screen.`);
        }
        await this.screen.sendInput(dev.serial, { type: 'tap', x: center.x, y: center.y });
        return { message: `Selected "${needle}" at (${center.x}, ${center.y})` };
      }

      case 'bluetooth.waitForPairingRequest':
      case 'bluetooth.validatePasskey': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const deadline = Date.now() + Math.min(stepTimeout, 12000);
        while (Date.now() < deadline) {
          if (ctx.signal.aborted) throw new WorkflowCancelledError();
          await this.deviceManager.executeConsoleCommand(dev.serial, 'uiautomator dump /sdcard/_autolab_ui.xml');
          const dump = await this.deviceManager.executeConsoleCommand(dev.serial, 'cat /sdcard/_autolab_ui.xml');
          const passMatch = dump.stdout.match(/\b(\d{6})\b/);
          if (passMatch || /pair/i.test(dump.stdout)) {
            if (passMatch) ctx.vars.set('observedPasskey', passMatch[1]);
            return {
              message: passMatch ? `Observed 6-digit passkey: ${passMatch[1]}` : 'Pairing dialog observed on HU',
              output: { passkey: passMatch?.[1] }
            };
          }
          await this.timeoutMgr.delay(1000, ctx.signal);
        }
        throw new Error('Bluetooth pairing dialog / passkey did not appear before timeout.');
      }

      case 'bluetooth.verifyBonded': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const mgr = await this.deviceManager.executeConsoleCommand(dev.serial, 'dumpsys bluetooth_manager');
        const ev = this.evidenceCollector.saveTextArtifact(
          ctx.runId,
          step.id,
          'bluetooth-state',
          dev.id,
          'dumpsys-bluetooth.txt',
          mgr.stdout.slice(0, 20000),
          'Captured dumpsys bluetooth_manager'
        );
        ctx.evidence.push(ev);
        const bondedSection = mgr.stdout.match(/Bonded devices:([\s\S]*?)(?:\n\s*\n|\nAdapterProperties|$)/i)?.[1] ?? mgr.stdout;
        const name = String(params.deviceName ?? '').trim();
        const bonded = name
          ? bondedSection.toLowerCase().includes(name.toLowerCase())
          : /([0-9A-F]{2}:){5}[0-9A-F]{2}/i.test(bondedSection);
        if (!bonded) {
          throw new Error(`Bluetooth bond check failed: ${name || 'device'} not listed under Bonded devices.`);
        }
        return { message: `Bluetooth bonded state verified on HU (${name || 'MAC present'})` };
      }

      case 'bluetooth.verifyConnected': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        const mgr = await this.deviceManager.executeConsoleCommand(dev.serial, 'dumpsys bluetooth_manager');
        const connected = /mConnectionState:\s*(CONNECTED|2)|STATE_CONNECTED/i.test(mgr.stdout);
        if (!connected) {
          throw new Error('Bluetooth device may be bonded, but no active HFP/A2DP connection is established.');
        }
        return { message: 'Verified active Bluetooth profile connection on HU' };
      }

      case 'bluetooth.disconnect': {
        const dev = this.resolveDevice(ctx.androidDeviceId, 'android');
        await this.deviceManager.executeConsoleCommand(dev.serial, 'svc bluetooth disable');
        return { message: 'Disabled Bluetooth on HU cleanly' };
      }

      // --- Diagnostics ---
      case 'diagnostics.startSession': {
        const devId = ctx.androidDeviceId ?? 'android:bench';
        const sess = this.sessions.startSession(devId, String(params.sessionName || `Run ${ctx.runId}`));
        ctx.vars.set('diagnosticSessionId', sess.id);
        const iosDev = ctx.iosDeviceId ? this.registry.getDeviceById(ctx.iosDeviceId) : undefined;
        if (iosDev && iosDev.paired) {
          await this.iosDiag.startSyslog(iosDev.serial).catch(() => {});
        }
        return { message: `Started Diagnostic Session "${sess.name}"`, output: { sessionId: sess.id } };
      }

      case 'diagnostics.stopSession': {
        const iosDev = ctx.iosDeviceId ? this.registry.getDeviceById(ctx.iosDeviceId) : undefined;
        if (iosDev) {
          this.iosDiag.stopSyslog(iosDev.serial);
        }
        const stopped = this.sessions.stopSession();
        return { message: stopped ? `Stopped Diagnostic Session (${stopped.logCount} logs)` : 'No active diagnostic session' };
      }

      case 'diagnostics.addAnnotation': {
        const ann = this.sessions.addAnnotation({
          sessionId: ctx.vars.get('diagnosticSessionId'),
          deviceId: ctx.androidDeviceId ?? undefined,
          title: String(params.title || 'Workflow Note'),
          note: String(params.note || ''),
          bookmarked: true
        });
        return { message: `Saved annotation "${ann.title}"` };
      }

      case 'diagnostics.collectEvidence': {
        const dev = ctx.androidDeviceId ? this.registry.getDeviceById(ctx.androidDeviceId) : undefined;
        const diagSnap = dev && dev.connectionState === 'online' ? await this.diagnostics.getDiagnostics(dev.serial) : null;
        const cpSnap = this.carplay.getSnapshot();
        const ev = this.evidenceCollector.saveTextArtifact(
          ctx.runId,
          step.id,
          'report-json',
          dev?.id,
          'cross-device-evidence.json',
          JSON.stringify({ androidDiagnostics: diagSnap, carplay: cpSnap }, null, 2),
          'Collected HU diagnostics + CarPlay snapshot'
        );
        ctx.evidence.push(ev);
        return { message: 'Collected cross-device diagnostics evidence' };
      }

      // --- Control & Manual ---
      case 'control.waitFixed': {
        const ms = Math.max(0, Number(params.delayMs ?? 1500));
        await this.timeoutMgr.delay(ms, ctx.signal);
        return { message: `Waited ${ms}ms` };
      }

      case 'control.waitForLogPattern': {
        const pat = String(params.pattern ?? '').trim();
        const re = new RegExp(pat, 'i');
        const deadline = Date.now() + stepTimeout;
        while (Date.now() < deadline) {
          if (ctx.signal.aborted) throw new WorkflowCancelledError();
          const logs = this.logcat.getMemoryLogs(ctx.androidDeviceId ?? undefined);
          const match = logs.find((l) => re.test(l.tag) || re.test(l.message));
          if (match) {
            return { message: `Matched log pattern "${pat}" in [${match.tag}]`, output: { entryId: match.id } };
          }
          await this.timeoutMgr.delay(500, ctx.signal);
        }
        throw new Error(`Timed out waiting for log pattern "${pat}"`);
      }

      case 'manual.confirmAction':
      case 'manual.confirmPairing': {
        const passkey = ctx.vars.get('observedPasskey');
        const rawInstruction = String(params.instruction || step.description || 'Confirm action on device to continue.');
        const fullInstruction = passkey ? `${rawInstruction}\n\nObserved HU Passkey: ${passkey}` : rawInstruction;
        const ans = await this.manualService.waitForConfirmation(
          ctx.runId,
          step.id,
          String(params.title || step.title || 'Manual Intervention Required'),
          fullInstruction,
          step.target,
          ctx.signal,
          ctx.onManualRequest
        );
        const ev = this.evidenceCollector.saveTextArtifact(
          ctx.runId,
          step.id,
          'manual-record',
          step.target,
          'manual-intervention.json',
          JSON.stringify({ ...ans, instruction: fullInstruction, timestamp: new Date().toISOString() }, null, 2),
          `Manual gate ${ans.confirmed ? 'confirmed' : 'rejected'}`
        );
        ctx.evidence.push(ev);
        if (!ans.confirmed) {
          throw new Error(`Manual intervention rejected${ans.note ? `: ${ans.note}` : ''}`);
        }
        return { message: `Manual confirmation received${ans.note ? ` (${ans.note})` : ''}` };
      }

      default:
        throw new Error(`Unregistered action: ${step.action}`);
    }
  }
}
