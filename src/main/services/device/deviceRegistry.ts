import { EventEmitter } from 'node:events';
import type {
  DeviceLifecycleEvent,
  EnvironmentCapabilities,
  ManagedDevice,
  ScreenCaptureResult
} from '../../../shared/types/device';
import type {
  DeviceManagerService,
  FileTransferService,
  ScreenCaptureService
} from '../../../shared/types/services';
import type { AndroidDeviceService } from '../android/androidDeviceService';
import type { IOSDeviceService } from '../ios/iosDeviceService';
import type { IOSScreenService } from '../ios/iosScreenService';
import type { StructuredLogger } from '../logging/structuredLogger';
import type { ScrcpyService } from '../scrcpy/scrcpyService';

export class DeviceRegistry extends EventEmitter implements DeviceManagerService, ScreenCaptureService, FileTransferService {
  private readonly android: AndroidDeviceService;
  private readonly ios: IOSDeviceService;
  private readonly iosScreen?: IOSScreenService;
  private readonly scrcpy: ScrcpyService;
  private readonly logger: StructuredLogger;

  private devices: ManagedDevice[] = [];
  private events: DeviceLifecycleEvent[] = [];
  private pollTimer: NodeJS.Timeout | null = null;
  private refreshing = false;

  constructor(deps: {
    android: AndroidDeviceService;
    ios: IOSDeviceService;
    iosScreen?: IOSScreenService;
    scrcpy: ScrcpyService;
    logger: StructuredLogger;
  }) {
    super();
    this.android = deps.android;
    this.ios = deps.ios;
    this.iosScreen = deps.iosScreen;
    this.scrcpy = deps.scrcpy;
    this.logger = deps.logger;
  }

  getDevices(): ManagedDevice[] {
    return this.devices;
  }

  getDeviceById(deviceId: string): ManagedDevice | undefined {
    return this.devices.find((d) => d.id === deviceId);
  }

  getRecentEvents(limit = 100): DeviceLifecycleEvent[] {
    return this.events.slice(-Math.max(1, limit)).reverse();
  }

  async getEnvironmentCapabilities(): Promise<EnvironmentCapabilities> {
    const [adb, scrcpy, ios] = await Promise.all([
      this.android.detectAdb(),
      this.scrcpy.detectScrcpy(),
      this.ios.detectToolchain()
    ]);

    this.android.setScrcpyAvailable(scrcpy.available);

    return {
      os: `${process.platform} (${process.release.name})`,
      arch: process.arch,
      nodeVersion: process.version,
      electronVersion: process.versions.electron,
      adb,
      scrcpy,
      ios
    };
  }

  private recordLifecycle(
    kind: DeviceLifecycleEvent['kind'],
    device: ManagedDevice,
    message: string
  ): void {
    const ev: DeviceLifecycleEvent = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      kind,
      deviceId: device.id,
      deviceName: device.name,
      platform: device.platform,
      message
    };
    this.events.push(ev);
    if (this.events.length > 200) {
      this.events.shift();
    }

    const level = kind === 'error' ? 'E' : device.connectionState === 'unauthorized' ? 'W' : 'I';
    this.logger.appendSystemLog(level, 'DeviceRegistry', message, device.id);
    this.emit('lifecycle', ev);
  }

  async refreshAll(): Promise<ManagedDevice[]> {
    if (this.refreshing) {
      return this.devices;
    }
    this.refreshing = true;
    try {
      const [androidList, iosList] = await Promise.all([
        this.android.discoverDevices().catch((err) => {
          const msg = err instanceof Error ? err.message : 'Android discovery error';
          this.logger.appendSystemLog('E', 'AndroidADB', msg);
          return [] as ManagedDevice[];
        }),
        this.ios.discoverDevices().catch((err) => {
          const msg = err instanceof Error ? err.message : 'iOS discovery error';
          this.logger.appendSystemLog('W', 'iOSAdapter', msg);
          return [] as ManagedDevice[];
        })
      ]);

      const nextList = [...androidList, ...iosList];
      const prevMap = new Map(this.devices.map((d) => [d.id, d]));
      const nextMap = new Map(nextList.map((d) => [d.id, d]));

      for (const [id, dev] of nextMap) {
        const prev = prevMap.get(id);
        if (!prev) {
          this.recordLifecycle(
            'connected',
            dev,
            `Detected ${dev.platform.toUpperCase()} device: ${dev.name} (${dev.connectionType}, ${dev.connectionState})`
          );
        } else if (prev.connectionState !== dev.connectionState) {
          this.recordLifecycle(
            'state-changed',
            dev,
            `${dev.name} state changed: ${prev.connectionState} -> ${dev.connectionState}`
          );
        }
      }

      for (const [id, prev] of prevMap) {
        if (!nextMap.has(id)) {
          this.recordLifecycle('disconnected', prev, `Disconnected ${prev.platform.toUpperCase()} device: ${prev.name}`);
        }
      }

      this.devices = nextList;
      this.emit('devices', nextList);
      return nextList;
    } finally {
      this.refreshing = false;
    }
  }

  startMonitoring(intervalMs = 4000): void {
    if (this.pollTimer) return;
    this.logger.appendSystemLog('I', 'DeviceRegistry', `Started USB/Wi-Fi device monitor (${intervalMs}ms interval)`);
    void this.refreshAll();
    this.pollTimer = setInterval(() => {
      void this.refreshAll();
    }, intervalMs);
  }

  stopMonitoring(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
      this.logger.appendSystemLog('I', 'DeviceRegistry', 'Stopped device monitor');
    }
  }

  async captureScreenshot(deviceId: string): Promise<ScreenCaptureResult> {
    const dev = this.getDeviceById(deviceId);
    if (!dev) {
      throw new Error(`Device not found: ${deviceId}`);
    }
    if (dev.platform === 'ios') {
      if (!this.iosScreen) {
        throw new Error('iOS screen service is not initialized.');
      }
      const res = await this.iosScreen.captureScreenshot(dev.serial);
      this.logger.appendSystemLog('I', 'ScreenCapture', `Captured iOS PNG screenshot (${res.byteLength} bytes)`, deviceId);
      return res;
    }

    if (!dev.capabilities.screenCapture.supported) {
      throw new Error(dev.capabilities.screenCapture.reason ?? 'Screen capture is not supported for this device.');
    }

    const buf = await this.android.capturePngBuffer(dev.serial);
    this.logger.appendSystemLog('I', 'ScreenCapture', `Captured PNG screenshot (${buf.length} bytes)`, dev.id);
    return {
      deviceId: dev.id,
      mimeType: 'image/png',
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      capturedAt: new Date().toISOString(),
      byteLength: buf.length
    };
  }

  async isSupported(deviceId: string): Promise<boolean> {
    const dev = this.getDeviceById(deviceId);
    return Boolean(dev?.capabilities.fileTransfer.supported);
  }

  async listDirectory(deviceId: string): Promise<Array<{ name: string; path: string; isDirectory: boolean; sizeBytes: number }>> {
    const dev = this.getDeviceById(deviceId);
    if (!dev?.capabilities.fileTransfer.supported) {
      throw new Error(dev?.capabilities.fileTransfer.reason ?? 'File transfer not available.');
    }
    return [];
  }
}
