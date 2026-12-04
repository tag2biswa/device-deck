import type { ActionResult, DeviceCapabilities, IosToolchainStatus, ManagedDevice } from '../../../shared/types/device';
import type { IOSDeviceService as IIOSDeviceService } from '../../../shared/types/services';
import { runBinary } from '../adb/processRunner';
import { inspectIosToolchain } from './iosToolLocator';

export function parseIdeviceKeyValues(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

export class IOSDeviceService implements IIOSDeviceService {
  async detectToolchain(): Promise<IosToolchainStatus> {
    const { status } = await inspectIosToolchain();
    return status;
  }

  private buildCapabilities(status: IosToolchainStatus, paired: boolean, wdaReachable = false): DeviceCapabilities {
    const screenshotSupported = (status.ideviceScreenshotAvailable && paired) || wdaReachable;
    return {
      discovery: {
        supported: status.ideviceIdAvailable || status.devicectlAvailable,
        reason:
          status.ideviceIdAvailable || status.devicectlAvailable
            ? undefined
            : 'Install libimobiledevice (`brew install libimobiledevice usbmuxd`) or full Xcode.'
      },
      screenCapture: screenshotSupported
        ? { supported: true }
        : {
            supported: false,
            reason: !status.ideviceScreenshotAvailable && !wdaReachable
              ? 'Requires WebDriverAgent `/screenshot` or `idevicescreenshot` with a mounted Developer Disk Image.'
              : 'Device must be unlocked and trusted/paired with Developer Disk Image mounted.'
          },
      liveMirroring: {
        supported: false,
        reason: 'Live USB headless mirroring is not supported through Apple public APIs (unlike Android scrcpy).'
      },
      touchControl: wdaReachable
        ? {
            supported: true,
            reason: 'Scoped to normal iPhone apps via active WebDriverAgent session (CarPlay & OS prompts excluded).'
          }
        : {
            supported: false,
            reason: 'Requires a signed WebDriverAgent / Appium XCUITest session (CarPlay & OS alerts remain restricted).'
          },
      fileTransfer: {
        supported: false,
        reason: 'iOS filesystem is sandboxed; only UIFileSharingEnabled app containers are accessible via AFC/ifuse.'
      },
      appManagement: status.devicectlAvailable
        ? { supported: true }
        : {
            supported: false,
            reason: 'Requires Xcode `devicectl` or `ideviceinstaller` + signed IPA provisioning.'
          },
      logCollection: status.ideviceSyslogAvailable && paired
        ? { supported: true }
        : {
            supported: false,
            reason: !status.ideviceSyslogAvailable
              ? 'idevicesyslog unavailable (`brew install libimobiledevice`).'
              : 'iPhone must be trusted/paired for syslog streaming.'
          }
    };
  }

  async pairDevice(udid: string): Promise<ActionResult> {
    const { tools } = await inspectIosToolchain();
    if (!tools.idevicePair) {
      return {
        ok: false,
        message: 'idevicepair is not installed. Run `brew install libimobiledevice usbmuxd` on macOS.'
      };
    }

    try {
      const { stdout } = await runBinary(tools.idevicePair, ['-u', udid, 'pair'], { timeoutMs: 8000 });
      const msg = stdout.trim() || `Pairing validated for ${udid}`;
      return { ok: true, message: msg };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pairing failed';
      return {
        ok: false,
        message: `${msg}. Unlock your iPhone and tap "Trust This Computer" when prompted.`
      };
    }
  }

  async discoverDevices(): Promise<ManagedDevice[]> {
    const { status, tools } = await inspectIosToolchain();
    if (!tools.ideviceId) {
      return [];
    }

    const usbSet = new Set<string>();
    const wifiSet = new Set<string>();

    try {
      const { stdout } = await runBinary(tools.ideviceId, ['-l'], { timeoutMs: 4000 });
      stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((u) => usbSet.add(u));
    } catch {
      // usbmuxd not running or no USB device attached
    }

    try {
      const { stdout } = await runBinary(tools.ideviceId, ['-n'], { timeoutMs: 4000 });
      stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((u) => wifiSet.add(u));
    } catch {
      // ignore network lookup error
    }

    const allUdids = Array.from(new Set([...usbSet, ...wifiSet]));
    const now = new Date().toISOString();

    return Promise.all(
      allUdids.map(async (udid): Promise<ManagedDevice> => {
        let paired = false;
        if (tools.idevicePair) {
          try {
            const { stdout } = await runBinary(tools.idevicePair, ['-u', udid, 'validate'], { timeoutMs: 4000 });
            paired = stdout.toLowerCase().includes('validated pairing') || stdout.toLowerCase().includes('success');
          } catch {
            paired = false;
          }
        }

        let info: Record<string, string> = {};
        if (tools.ideviceInfo) {
          try {
            const { stdout } = await runBinary(tools.ideviceInfo, ['-u', udid], { timeoutMs: 4000 });
            info = parseIdeviceKeyValues(stdout);
          } catch {
            try {
              const { stdout } = await runBinary(tools.ideviceInfo, ['-u', udid, '-s'], { timeoutMs: 4000 });
              info = parseIdeviceKeyValues(stdout);
            } catch {
              info = {};
            }
          }
        }

        const connType = usbSet.has(udid) ? 'usb' : wifiSet.has(udid) ? 'wifi' : 'unknown';

        return {
          id: `ios:${udid}`,
          platform: 'ios',
          serial: udid,
          name: info.DeviceName || info.ProductType || 'Apple iPhone',
          model: info.ProductType || info.HardwareModel || info.ModelNumber || 'iPhone',
          manufacturer: 'Apple',
          osVersion: info.ProductVersion ? `iOS ${info.ProductVersion}` : undefined,
          buildNumber: info.BuildVersion,
          connectionType: connType,
          connectionState: paired ? 'online' : 'unpaired',
          rawState: paired ? 'paired' : 'unpaired',
          paired,
          trusted: paired,
          lastSeenAt: now,
          capabilities: this.buildCapabilities(status, paired)
        };
      })
    );
  }
}
