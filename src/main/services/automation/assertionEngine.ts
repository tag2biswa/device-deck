import fs from 'node:fs';
import type {
  AssertionOperator,
  AssertionResult,
  ExecutionEvidenceItem,
  StepAssertion
} from '../../../shared/types/automation';
import type { AndroidAppService } from '../android/androidAppService';
import type { AndroidDeviceManager } from '../android/androidDeviceManager';
import type { AndroidDiagnosticsService } from '../android/androidDiagnosticsService';
import type { AndroidLogcatService } from '../android/androidLogcatService';
import type { CarPlayService } from '../carplay/carplayService';
import type { DeviceRegistry } from '../device/deviceRegistry';
import type { IOSAutomationService } from '../ios/iosAutomationService';
import type { VariableManager } from './executionHelpers';

export interface AssertionContext {
  androidDeviceId: string | null;
  iosDeviceId: string | null;
  vars: VariableManager;
  lastCommandOutput?: string;
  evidence: ExecutionEvidenceItem[];
}

function compareValues(actual: string, expected: string, op: AssertionOperator): boolean {
  switch (op) {
    case 'true':
      return actual === 'true';
    case 'false':
      return actual === 'false';
    case 'equals':
      return actual === expected;
    case 'notEquals':
      return actual !== expected;
    case 'contains':
      return actual.toLowerCase().includes(expected.toLowerCase());
    case 'matchesRegex':
      try {
        return new RegExp(expected, 'i').test(actual);
      } catch {
        return false;
      }
  }
}

export class AssertionEngine {
  private readonly registry: DeviceRegistry;
  private readonly deviceManager: AndroidDeviceManager;
  private readonly apps: AndroidAppService;
  private readonly diagnostics: AndroidDiagnosticsService;
  private readonly logcat: AndroidLogcatService;
  private readonly carplay: CarPlayService;
  private readonly iosAutomation: IOSAutomationService;

  constructor(deps: {
    registry: DeviceRegistry;
    deviceManager: AndroidDeviceManager;
    apps: AndroidAppService;
    diagnostics: AndroidDiagnosticsService;
    logcat: AndroidLogcatService;
    carplay: CarPlayService;
    iosAutomation: IOSAutomationService;
  }) {
    this.registry = deps.registry;
    this.deviceManager = deps.deviceManager;
    this.apps = deps.apps;
    this.diagnostics = deps.diagnostics;
    this.logcat = deps.logcat;
    this.carplay = deps.carplay;
    this.iosAutomation = deps.iosAutomation;
  }

  private getSerial(deviceId: string | null): string | null {
    if (!deviceId) return null;
    const dev = this.registry.getDeviceById(deviceId);
    if (dev) return dev.serial;
    return deviceId.replace(/^(android|ios):/, '');
  }

  async inspectBluetoothState(serial: string): Promise<{ enabled: boolean; raw: string }> {
    const res = await this.deviceManager.executeConsoleCommand(serial, 'dumpsys bluetooth_manager');
    const raw = res.stdout;
    const enabled = /enabled:\s*true|state:\s*ON/i.test(raw);
    return { enabled, raw };
  }

  async evaluateAll(assertions: StepAssertion[], ctx: AssertionContext): Promise<AssertionResult[]> {
    const results: AssertionResult[] = [];
    for (const a of assertions) {
      results.push(await this.evaluateOne(a, ctx));
    }
    return results;
  }

  async evaluateOne(assertion: StepAssertion, ctx: AssertionContext): Promise<AssertionResult> {
    const expected = ctx.vars.interpolateString(assertion.expected ?? '');
    const subject = assertion.subject ? ctx.vars.interpolateString(assertion.subject) : '';

    try {
      switch (assertion.type) {
        case 'deviceConnected': {
          await this.registry.refreshAll();
          const devId = assertion.target === 'ios' ? ctx.iosDeviceId : ctx.androidDeviceId;
          const dev = devId ? this.registry.getDeviceById(devId) : undefined;
          const actual = String(Boolean(dev && dev.connectionState === 'online'));
          const passed = compareValues(actual, expected || 'true', assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected: expected || 'true',
            actual,
            passed,
            message: passed ? `Device connected (${dev?.name ?? devId})` : assertion.failureMessage || `Device not online (${dev?.connectionState ?? 'missing'})`
          };
        }

        case 'appInstalled': {
          const serial = this.getSerial(ctx.androidDeviceId);
          if (!serial) {
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: 'unavailable',
              passed: false,
              unavailable: true,
              message: 'Cannot verify app installation without an Android HU.'
            };
          }
          const installed = await this.apps.listApps(serial, true);
          const pkg = subject || expected;
          const found = installed.some((app) => app.packageName === pkg);
          const actual = String(found);
          const passed = compareValues(actual, assertion.operator === 'false' ? 'false' : 'true', assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected: pkg,
            actual,
            passed,
            message: passed ? `App ${pkg} installed check satisfied` : assertion.failureMessage || `App ${pkg} presence mismatch (actual=${actual})`
          };
        }

        case 'appRunning': {
          const serial = this.getSerial(ctx.androidDeviceId);
          if (!serial) {
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: 'unavailable',
              passed: false,
              unavailable: true,
              message: 'Android HU unavailable.'
            };
          }
          const snap = await this.diagnostics.getDiagnostics(serial);
          const actual = snap.foregroundApp ?? '';
          const passed = compareValues(actual, expected, assertion.operator === 'true' ? 'contains' : assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected,
            actual: actual || 'none',
            passed,
            message: passed ? `Foreground activity matched (${actual})` : assertion.failureMessage || `Foreground "${actual}" did not match "${expected}"`
          };
        }

        case 'bluetoothEnabled':
        case 'bluetoothBonded':
        case 'bluetoothConnected': {
          const serial = this.getSerial(ctx.androidDeviceId);
          if (!serial) {
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: 'unavailable',
              passed: false,
              unavailable: true,
              message: 'Android HU unavailable to verify Bluetooth state.'
            };
          }
          const { enabled, raw } = await this.inspectBluetoothState(serial);
          if (!raw.trim()) {
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: 'unavailable',
              passed: false,
              unavailable: true,
              message: 'dumpsys bluetooth_manager returned empty output.'
            };
          }
          if (assertion.type === 'bluetoothEnabled') {
            const actual = String(enabled);
            const passed = compareValues(actual, expected || 'true', assertion.operator);
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected: expected || 'true',
              actual,
              passed,
              message: passed ? `Bluetooth enabled=${actual}` : assertion.failureMessage || `Bluetooth enabled=${actual}`
            };
          }
          if (assertion.type === 'bluetoothBonded') {
            const bondedSection = raw.match(/Bonded devices:([\s\S]*?)(?:\n\s*\n|\nAdapterProperties|$)/i)?.[1] ?? raw;
            const hasBond = expected
              ? bondedSection.toLowerCase().includes(expected.toLowerCase())
              : /([0-9A-F]{2}:){5}[0-9A-F]{2}/i.test(bondedSection);
            const actual = String(hasBond);
            const passed = compareValues(actual, 'true', assertion.operator === 'equals' ? 'equals' : 'true');
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected: expected || 'any bonded device',
              actual,
              passed,
              message: passed
                ? `Bluetooth bond verified (${expected || 'bonded device present'})`
                : assertion.failureMessage || 'Target device is not in Android Bonded devices list.'
            };
          }
          // bluetoothConnected (distinguished strictly from bonded)
          const connected = /mConnectionState:\s*(CONNECTED|2)|STATE_CONNECTED|Profile.*connected:\s*\[?[1-9A-F]/i.test(raw);
          const actual = String(connected);
          const passed = compareValues(actual, expected || 'true', assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected: expected || 'true',
            actual,
            passed,
            message: passed ? `Bluetooth active profile connection=${actual}` : assertion.failureMessage || 'Bluetooth device may be bonded, but no active profile connection was observed.'
          };
        }

        case 'carplayConnected': {
          const snap = this.carplay.getSnapshot();
          const actual = snap.state;
          const targetState = expected || 'CONNECTED';
          const passed = compareValues(actual, targetState, assertion.operator === 'true' ? 'equals' : assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected: targetState,
            actual: `${actual} (${snap.evidenceMode})`,
            passed,
            message: passed
              ? `CarPlay state is ${actual} (${snap.evidenceMode})`
              : assertion.failureMessage || `CarPlay state was ${actual}, expected ${targetState}`
          };
        }

        case 'logPatternExists':
        case 'logPatternAbsent': {
          const logs = this.logcat.getMemoryLogs(ctx.androidDeviceId ?? undefined);
          if (logs.length === 0) {
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: 'no-logs-captured',
              passed: assertion.type === 'logPatternAbsent',
              unavailable: assertion.type === 'logPatternExists',
              message: assertion.type === 'logPatternExists' ? 'No captured Logcat entries to match against.' : 'No logs captured.'
            };
          }
          const re = new RegExp(expected, 'i');
          const match = logs.find((l) => re.test(l.tag) || re.test(l.message));
          const exists = Boolean(match);
          const passed = assertion.type === 'logPatternExists' ? exists : !exists;
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected,
            actual: match ? `${match.tag}: ${match.message.slice(0, 80)}` : 'not found',
            passed,
            evidenceRef: match?.id,
            message: passed
              ? `Log pattern check passed`
              : assertion.failureMessage || `Log pattern "${expected}" ${assertion.type === 'logPatternExists' ? 'not found' : 'unexpectedly present'}`
          };
        }

        case 'uiElementExists': {
          if (assertion.target === 'ios') {
            const st = await this.iosAutomation.getStatus();
            if (!st.wdaReachable && !st.appiumReachable) {
              return {
                id: assertion.id,
                type: assertion.type,
                operator: assertion.operator,
                expected,
                actual: 'unavailable',
                passed: false,
                unavailable: true,
                message: 'iPhone WDA/Appium unreachable; cannot verify iOS UI element.'
              };
            }
            const res = await this.iosAutomation.executeAction({
              scope: 'iphone-ui',
              action: 'validateTextPresent',
              deviceId: ctx.iosDeviceId ?? 'ios:unknown',
              expectedText: expected
            });
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: String(res.ok),
              passed: res.ok,
              message: res.message
            };
          }
          const serial = this.getSerial(ctx.androidDeviceId);
          if (!serial) {
            return {
              id: assertion.id,
              type: assertion.type,
              operator: assertion.operator,
              expected,
              actual: 'unavailable',
              passed: false,
              unavailable: true,
              message: 'Android HU unavailable.'
            };
          }
          await this.deviceManager.executeConsoleCommand(serial, 'uiautomator dump /sdcard/_autolab_ui.xml');
          const dumpRes = await this.deviceManager.executeConsoleCommand(serial, 'cat /sdcard/_autolab_ui.xml');
          const found = dumpRes.stdout.toLowerCase().includes(expected.toLowerCase());
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected,
            actual: String(found),
            passed: compareValues(String(found), 'true', assertion.operator === 'false' ? 'false' : 'equals'),
            message: found ? `HU UI contains "${expected}"` : assertion.failureMessage || `HU UI did not contain "${expected}"`
          };
        }

        case 'screenshotCaptured': {
          const shot = ctx.evidence.find((e) => e.kind === 'screenshot-android' || e.kind === 'screenshot-ios');
          const passed = Boolean(shot);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected: 'screenshot artifact',
            actual: shot ? shot.filePath ?? 'captured' : 'none',
            passed,
            evidenceRef: shot?.id,
            message: passed ? `Screenshot artifact verified (${shot?.summary})` : assertion.failureMessage || 'No screenshot artifact recorded'
          };
        }

        case 'fileExists': {
          const targetPath = subject || expected;
          const exists = targetPath ? fs.existsSync(targetPath) : false;
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected: targetPath,
            actual: String(exists),
            passed: compareValues(String(exists), 'true', assertion.operator === 'false' ? 'false' : 'equals'),
            message: exists ? `File exists: ${targetPath}` : assertion.failureMessage || `Missing file: ${targetPath}`
          };
        }

        case 'commandOutputMatches': {
          const actual = ctx.lastCommandOutput ?? ctx.vars.get('lastOutput') ?? '';
          const passed = compareValues(actual, expected, assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected,
            actual: actual.slice(0, 140),
            passed,
            message: passed ? 'Command output matched expectation' : assertion.failureMessage || `Output "${actual.slice(0, 80)}" failed "${expected}"`
          };
        }

        case 'variableEquals': {
          const actual = ctx.vars.get(subject) ?? '';
          const passed = compareValues(actual, expected, assertion.operator);
          return {
            id: assertion.id,
            type: assertion.type,
            operator: assertion.operator,
            expected,
            actual,
            passed,
            message: passed ? `Variable ${subject}="${actual}" passed` : assertion.failureMessage || `Variable ${subject} was "${actual}", expected "${expected}"`
          };
        }
      }
    } catch (err) {
      return {
        id: assertion.id,
        type: assertion.type,
        operator: assertion.operator,
        expected,
        actual: 'error',
        passed: false,
        unavailable: true,
        message: err instanceof Error ? err.message : 'Assertion evaluation failed'
      };
    }
  }
}
