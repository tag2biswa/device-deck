import { EventEmitter } from 'node:events';

export class DeviceRegistry extends EventEmitter {
  constructor({ androidAdapter, iosAdapter, simulatedAdapter, storage, logger }) {
    super();
    this.android = androidAdapter;
    this.ios = iosAdapter;
    this.simulated = simulatedAdapter;
    this.storage = storage;
    this.logger = logger;
    this.lastSnapshot = new Map();
    this.devices = [];
    this.pollTimer = null;
    this.polling = false;
  }

  isSimulatedEnabled() {
    return Boolean(this.storage?.getSettings()?.simulatedMode);
  }

  async refreshDevices() {
    if (this.polling) return this.devices;
    this.polling = true;
    try {
      const [androidList, iosList, simList] = await Promise.all([
        this.android.listDevices().catch((err) => {
          this.logger?.warn('DeviceRegistry', 'Android listDevices failed', { error: err.message });
          return [];
        }),
        this.ios.listDevices().catch((err) => {
          this.logger?.warn('DeviceRegistry', 'iOS listDevices failed', { error: err.message });
          return [];
        }),
        this.isSimulatedEnabled() ? this.simulated.listDevices() : Promise.resolve([])
      ]);

      const nextList = [...androidList, ...iosList, ...simList];
      const nextMap = new Map(nextList.map((d) => [d.id, d]));

      // Detect arrivals, departures, and status changes
      for (const [id, dev] of nextMap.entries()) {
        const prev = this.lastSnapshot.get(id);
        if (!prev) {
          this.emitLifecycleEvent('connected', dev);
        } else if (prev.status !== dev.status) {
          this.emitLifecycleEvent('status-changed', dev, { previousStatus: prev.status });
        }
      }
      for (const [id, prev] of this.lastSnapshot.entries()) {
        if (!nextMap.has(id)) {
          this.emitLifecycleEvent('disconnected', prev);
        }
      }

      this.lastSnapshot = nextMap;
      this.devices = nextList;
      this.emit('devices', nextList);
      return nextList;
    } finally {
      this.polling = false;
    }
  }

  emitLifecycleEvent(kind, device, extra = {}) {
    const level = device.status === 'unauthorized' || device.status === 'error' ? 'W' : 'I';
    const message =
      kind === 'connected'
        ? `Device connected: ${device.name} (${device.platform} · ${device.status})`
        : kind === 'disconnected'
          ? `Device disconnected: ${device.name} (${device.platform})`
          : `Device ${device.name} status changed: ${extra.previousStatus} -> ${device.status}`;

    const ev = this.storage?.recordDiagnosticEvent({
      source: 'device-registry',
      deviceId: device.id,
      category: 'connection',
      level,
      message,
      meta: { kind, platform: device.platform, status: device.status, ...extra }
    });
    this.logger?.info('DeviceRegistry', message, { deviceId: device.id, kind });
    this.emit('event', ev || { kind, device, message, timestamp: new Date().toISOString() });
  }

  startMonitoring(intervalMs = 4500) {
    if (this.pollTimer) return;
    this.refreshDevices().catch(() => {});
    this.pollTimer = setInterval(() => {
      this.refreshDevices().catch(() => {});
    }, intervalMs);
  }

  stopMonitoring() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  getDeviceById(id) {
    return this.devices.find((d) => d.id === id) || null;
  }

  resolveTarget(rawId) {
    const str = decodeURIComponent(String(rawId || ''));
    const idx = str.indexOf(':');
    if (idx <= 0) {
      throw new Error(`Invalid device id: ${str}`);
    }
    const platform = str.slice(0, idx);
    const serial = str.slice(idx + 1);
    const known = this.getDeviceById(str);

    if (known?.simulated || serial.startsWith('sim-')) {
      if (!this.isSimulatedEnabled()) {
        throw new Error('Simulated Lab Mode is disabled in Settings.');
      }
      return { platform, serial, simulated: true, adapter: this.simulated, device: known };
    }
    if (platform === 'android') {
      return { platform, serial, simulated: false, adapter: this.android, device: known };
    }
    if (platform === 'ios') {
      return { platform, serial, simulated: false, adapter: this.ios, device: known };
    }
    throw new Error(`Unsupported platform: ${platform}`);
  }
}
