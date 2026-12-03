import type { DeviceCapabilities, IosToolchainStatus, ManagedDevice } from '../../../shared/types/device';
import type { IOSDeviceService as IIOSDeviceService } from '../../../shared/types/services';
import { runBinary } from '../adb/processRunner';
import { inspectIosToolchain } from './iosToolLocator';

function parseIdeviceKeyValues(raw: string): Record<string, string> {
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

  private buildCapabilities(status: IosToolchainStatus, paired: boolean): DeviceCapabilities {
    return {
      discovery: { supported: status.ideviceIdAvailable || status.devicectlAvailable },
      screenCapture: status.ideviceScreenshotAvailable && paired
        ? { supported: true }
        : {
            supported: false,
            reason: !status.ideviceScreenshotAvailable
              ? 'idevicescreenshot not installed (`brew install libimobiledevice`).'
              : 'Device must be trusted/paired with Developer Disk Image mounted.'
          },
      liveMirroring: {
        supported: false,
        reason: 'iOS does not allow raw headless framebuffer streaming over USB without WebDriverAgent or QuickTime capture.'
      },
      touchControl: {
        supported: false,
        reason: 'iOS restricts remote touch injection over USB; requires a signed WebDriverAgent / XCTest session (CarPlay & OS alerts remain restricted).'
      },
      fileTransfer: {
        supported: false,
        reason: 'iOS filesystem is sandboxed; only app-shared Documents are accessible via AFC/ifuse.'
      },
      appManagement: {
        supported: false,
        reason: 'Requires ideviceinstaller or Xcode devicectl in a later phase.'
      },
      logCollection: status.ideviceSyslogAvailable && paired
        ? { supported: true }
        : { supported: false, reason: 'idevicesyslog unavailable or iPhone not yet paired.' }
    };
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
      // ignore if usbmuxd has no devices
    }

    try {
      const { stdout } = await runBinary(tools.ideviceId, ['-n'], { timeoutMs: 4000 });
      stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((u) => wifiSet.add(u));
    } catch {
      // ignore
    }

    const allUdids = Array.from(new Set([...usbSet, ...wifiSet]));
    const now = new Date().toISOString();

    return Promise.all(
      allUdids.map(async (udid): Promise<ManagedDevice> => {
        let paired = false;
        if (tools.idevicePair) {
          try {
            const { stdout } = await runBinary(tools.idevicePair, ['-u', udid, 'validate'], { timeoutMs: 4000 });
            paired = stdout.toLowerCase().includes('validated pairing');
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
          model: info.ProductType || info.ModelNumber || 'iPhone',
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
