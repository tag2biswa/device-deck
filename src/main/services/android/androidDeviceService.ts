import type {
  ActionResult,
  AdbStatusInfo,
  DeviceCapabilities,
  ManagedDevice
} from '../../../shared/types/device';
import type { AndroidDeviceService as IAndroidDeviceService } from '../../../shared/types/services';
import { locateAdbBinary } from '../adb/adbLocator';
import { parseAdbDevicesOutput, parseAdbVersionOutput, parseWmSizeOutput } from '../adb/adbParsers';
import { runBinary, runBinaryBuffer } from '../adb/processRunner';
import type { StructuredLogger } from '../logging/structuredLogger';

export class AndroidDeviceService implements IAndroidDeviceService {
  private readonly logger: StructuredLogger;
  private scrcpyAvailable = false;

  constructor(logger: StructuredLogger) {
    this.logger = logger;
  }

  setScrcpyAvailable(available: boolean): void {
    this.scrcpyAvailable = available;
  }

  async detectAdb(): Promise<AdbStatusInfo> {
    const bin = locateAdbBinary();
    if (!bin) {
      return {
        available: false,
        executablePath: null,
        version: null,
        error: 'adb executable not found. Install Android Platform Tools or configure ANDROID_HOME.'
      };
    }

    try {
      const { stdout } = await runBinary(bin, ['version'], { timeoutMs: 5000 });
      return {
        available: true,
        executablePath: bin,
        version: parseAdbVersionOutput(stdout) ?? stdout.split(/\r?\n/)[0]?.trim() ?? 'detected'
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to execute adb version';
      return {
        available: false,
        executablePath: bin,
        version: null,
        error: message
      };
    }
  }

  private async getShellProp(adbBin: string, serial: string, args: string[]): Promise<string> {
    try {
      const { stdout } = await runBinary(adbBin, ['-s', serial, 'shell', ...args], { timeoutMs: 4500 });
      return stdout.trim();
    } catch {
      return '';
    }
  }

  private buildCapabilities(isOnline: boolean): DeviceCapabilities {
    if (!isOnline) {
      const reason = 'Device is not authorized or online over ADB.';
      return {
        discovery: { supported: true },
        screenCapture: { supported: false, reason },
        liveMirroring: { supported: false, reason },
        touchControl: { supported: false, reason },
        fileTransfer: { supported: false, reason },
        appManagement: { supported: false, reason },
        logCollection: { supported: false, reason }
      };
    }

    return {
      discovery: { supported: true },
      screenCapture: { supported: true },
      liveMirroring: this.scrcpyAvailable
        ? { supported: true, reason: 'scrcpy detected (streaming activation scheduled in Phase 2)' }
        : { supported: false, reason: 'scrcpy is not installed; Phase 1 uses on-demand ADB screenshot capture.' },
      touchControl: { supported: true, reason: 'Available via ADB input in Phase 2' },
      fileTransfer: { supported: true, reason: 'Available via ADB push/pull in Phase 2' },
      appManagement: { supported: true, reason: 'Available via ADB pm/install in Phase 2' },
      logCollection: { supported: true, reason: 'ADB logcat supported' }
    };
  }

  async discoverDevices(): Promise<ManagedDevice[]> {
    const adbBin = locateAdbBinary();
    if (!adbBin) {
      return [];
    }

    const { stdout } = await runBinary(adbBin, ['devices', '-l'], { timeoutMs: 6000 });
    const parsed = parseAdbDevicesOutput(stdout);
    const now = new Date().toISOString();

    return Promise.all(
      parsed.map(async (item): Promise<ManagedDevice> => {
        const isOnline = item.connectionState === 'online';
        let model = item.model ?? item.serial;
        let manufacturer = '';
        let osVersion = '';
        let sdkVersion = '';
        let buildFingerprint = '';
        let buildNumber = '';
        let resolution: string | undefined;

        if (isOnline) {
          const [m, mfg, rel, sdk, fp, disp, wm] = await Promise.all([
            this.getShellProp(adbBin, item.serial, ['getprop', 'ro.product.model']),
            this.getShellProp(adbBin, item.serial, ['getprop', 'ro.product.manufacturer']),
            this.getShellProp(adbBin, item.serial, ['getprop', 'ro.build.version.release']),
            this.getShellProp(adbBin, item.serial, ['getprop', 'ro.build.version.sdk']),
            this.getShellProp(adbBin, item.serial, ['getprop', 'ro.build.fingerprint']),
            this.getShellProp(adbBin, item.serial, ['getprop', 'ro.build.display.id']),
            this.getShellProp(adbBin, item.serial, ['wm', 'size'])
          ]);

          if (m) model = m;
          manufacturer = mfg;
          osVersion = rel ? `Android ${rel}` : '';
          sdkVersion = sdk;
          buildFingerprint = fp;
          buildNumber = disp;
          resolution = parseWmSizeOutput(wm);
        }

        const displayName = [manufacturer, model].filter(Boolean).join(' ') || item.serial;

        return {
          id: `android:${item.serial}`,
          platform: 'android',
          serial: item.serial,
          name: displayName,
          model,
          manufacturer: manufacturer || undefined,
          osVersion: osVersion || undefined,
          buildFingerprint: buildFingerprint || undefined,
          buildNumber: buildNumber || undefined,
          sdkVersion: sdkVersion || undefined,
          resolution,
          connectionType: item.connectionType,
          connectionState: item.connectionState,
          rawState: item.rawState,
          lastSeenAt: now,
          capabilities: this.buildCapabilities(isOnline)
        };
      })
    );
  }

  async connectWifi(hostPort: string): Promise<ActionResult> {
    const clean = hostPort.trim();
    if (!/^[a-zA-Z0-9._-]+(:\d{1,5})?$/.test(clean)) {
      return { ok: false, message: 'Invalid host:port format. Example: 192.168.1.42:5555' };
    }
    const adbBin = locateAdbBinary();
    if (!adbBin) {
      return { ok: false, message: 'ADB binary not found on workstation.' };
    }
    try {
      const { stdout } = await runBinary(adbBin, ['connect', clean], { timeoutMs: 10000 });
      const msg = stdout.trim() || `Connected to ${clean}`;
      const ok = !/failed|unable|refused/i.test(msg);
      this.logger.appendSystemLog(ok ? 'I' : 'W', 'AndroidADB', msg, `android:${clean}`);
      return { ok, message: msg };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ADB connect failed';
      this.logger.appendSystemLog('E', 'AndroidADB', message, `android:${clean}`);
      return { ok: false, message };
    }
  }

  async disconnectWifi(hostPort: string): Promise<ActionResult> {
    const clean = hostPort.trim();
    const adbBin = locateAdbBinary();
    if (!adbBin) {
      return { ok: false, message: 'ADB binary not found on workstation.' };
    }
    try {
      const args = clean ? ['disconnect', clean] : ['disconnect'];
      const { stdout } = await runBinary(adbBin, args, { timeoutMs: 6000 });
      const msg = stdout.trim() || `Disconnected ${clean}`;
      this.logger.appendSystemLog('I', 'AndroidADB', msg, `android:${clean}`);
      return { ok: true, message: msg };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ADB disconnect failed';
      return { ok: false, message };
    }
  }

  async capturePngBuffer(serial: string): Promise<Buffer> {
    const adbBin = locateAdbBinary();
    if (!adbBin) {
      throw new Error('ADB executable not found.');
    }
    return runBinaryBuffer(adbBin, ['-s', serial, 'exec-out', 'screencap', '-p'], 8000);
  }
}
