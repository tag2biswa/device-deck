import type { IosToolchainStatus } from '../../../shared/types/device';
import { findExecutable } from '../adb/adbLocator';
import { runBinary } from '../adb/processRunner';

export interface ResolvedIosTools {
  xcrun: string | null;
  ideviceId: string | null;
  ideviceInfo: string | null;
  idevicePair: string | null;
  ideviceScreenshot: string | null;
  ideviceSyslog: string | null;
  ideviceCrashReport: string | null;
  appium: string | null;
}

export function locateIosTools(): ResolvedIosTools {
  return {
    xcrun: findExecutable('xcrun', ['/usr/bin/xcrun']),
    ideviceId: findExecutable('idevice_id'),
    ideviceInfo: findExecutable('ideviceinfo'),
    idevicePair: findExecutable('idevicepair'),
    ideviceScreenshot: findExecutable('idevicescreenshot'),
    ideviceSyslog: findExecutable('idevicesyslog'),
    ideviceCrashReport: findExecutable('idevicecrashreport'),
    appium: findExecutable('appium')
  };
}

async function checkXcrunSubtool(xcrunBin: string | null, args: string[]): Promise<boolean> {
  if (!xcrunBin) return false;
  try {
    await runBinary(xcrunBin, args, { timeoutMs: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function inspectIosToolchain(): Promise<{ status: IosToolchainStatus; tools: ResolvedIosTools }> {
  const tools = locateIosTools();
  const platformSupported = process.platform === 'darwin';

  const [simctlAvailable, devicectlAvailable] = await Promise.all([
    checkXcrunSubtool(tools.xcrun, ['simctl', 'help']),
    checkXcrunSubtool(tools.xcrun, ['devicectl', '--version'])
  ]);

  const missingTools: string[] = [];
  if (!tools.ideviceId || !tools.ideviceInfo) missingTools.push('libimobiledevice (idevice_id / ideviceinfo)');
  if (!tools.idevicePair) missingTools.push('idevicepair');
  if (!tools.ideviceScreenshot) missingTools.push('idevicescreenshot');
  if (!tools.ideviceSyslog) missingTools.push('idevicesyslog');
  if (!tools.ideviceCrashReport) missingTools.push('idevicecrashreport');
  if (platformSupported && !simctlAvailable && !devicectlAvailable) {
    missingTools.push('Full Xcode.app (xcrun simctl / devicectl)');
  }

  const limitationsSummary =
    'Apple iOS enforces device pairing/trust, sandboxing, and MFi/CarPlay entitlements. USB headless framebuffer mirroring is not exposed publicly; UI automation requires signed WebDriverAgent/XCTest, and CarPlay projection UI cannot be controlled by third-party XCUITest.';

  return {
    tools,
    status: {
      platformSupported,
      xcrunAvailable: Boolean(tools.xcrun),
      simctlAvailable,
      devicectlAvailable,
      ideviceIdAvailable: Boolean(tools.ideviceId),
      ideviceInfoAvailable: Boolean(tools.ideviceInfo),
      idevicePairAvailable: Boolean(tools.idevicePair),
      ideviceScreenshotAvailable: Boolean(tools.ideviceScreenshot),
      ideviceSyslogAvailable: Boolean(tools.ideviceSyslog),
      ideviceCrashReportAvailable: Boolean(tools.ideviceCrashReport),
      appiumAvailable: Boolean(tools.appium),
      missingTools,
      limitationsSummary
    }
  };
}
