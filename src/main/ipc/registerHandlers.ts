import { BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import type { AndroidInputPayload, ConnectWifiRequest } from '../../shared/types/device';
import type { AndroidDeviceService } from '../services/android/androidDeviceService';
import type { DeviceRegistry } from '../services/device/deviceRegistry';
import type { StructuredLogger } from '../services/logging/structuredLogger';
import type { ScrcpyService } from '../services/scrcpy/scrcpyService';

export function registerIpcHandlers(deps: {
  registry: DeviceRegistry;
  android: AndroidDeviceService;
  scrcpy: ScrcpyService;
  logger: StructuredLogger;
}): void {
  const { registry, android, scrcpy, logger } = deps;

  ipcMain.handle(IPC_CHANNELS.GET_CAPABILITIES, () => registry.getEnvironmentCapabilities());
  ipcMain.handle(IPC_CHANNELS.LIST_DEVICES, () => registry.getDevices());
  ipcMain.handle(IPC_CHANNELS.REFRESH_DEVICES, () => registry.refreshAll());

  ipcMain.handle(IPC_CHANNELS.CONNECT_ANDROID_WIFI, async (_event, req: ConnectWifiRequest) => {
    const res = await android.connectWifi(req?.hostPort ?? '');
    if (res.ok) {
      await registry.refreshAll();
    }
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.DISCONNECT_ANDROID_WIFI, async (_event, hostPort: string) => {
    const res = await android.disconnectWifi(hostPort ?? '');
    await registry.refreshAll();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.CAPTURE_SCREENSHOT, (_event, deviceId: string) =>
    registry.captureScreenshot(deviceId)
  );

  ipcMain.handle(IPC_CHANNELS.START_ANDROID_MIRROR, (_event, deviceId: string) => {
    const dev = registry.getDeviceById(deviceId);
    if (!dev || dev.platform !== 'android') {
      return { ok: false, message: 'Android device not found.' };
    }
    return scrcpy.startMirror(dev.serial);
  });

  ipcMain.handle(IPC_CHANNELS.STOP_ANDROID_MIRROR, (_event, deviceId: string) => {
    const dev = registry.getDeviceById(deviceId);
    if (!dev || dev.platform !== 'android') {
      return { ok: false, message: 'Android device not found.' };
    }
    return scrcpy.stopMirror(dev.serial);
  });

  ipcMain.handle(IPC_CHANNELS.SEND_ANDROID_INPUT, (_event, deviceId: string, payload: AndroidInputPayload) => {
    const dev = registry.getDeviceById(deviceId);
    if (!dev || dev.platform !== 'android') {
      return { ok: false, message: 'Android device not found.' };
    }
    return android.sendInput(dev.serial, payload);
  });

  ipcMain.handle(IPC_CHANNELS.GET_RECENT_EVENTS, () => registry.getRecentEvents(100));
  ipcMain.handle(IPC_CHANNELS.GET_RECENT_LOGS, () => logger.getRecentLogs(300));
  ipcMain.handle(IPC_CHANNELS.CLEAR_LOGS, () => {
    logger.clearLogs();
  });

  const broadcast = (channel: string, payload: unknown): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  };

  registry.on('devices', (devices) => broadcast(IPC_CHANNELS.EVENT_DEVICES_UPDATED, devices));
  registry.on('lifecycle', (ev) => broadcast(IPC_CHANNELS.EVENT_DEVICE_LIFECYCLE, ev));
  logger.on('log', (entry) => broadcast(IPC_CHANNELS.EVENT_LOG_ENTRY, entry));
  scrcpy.on('frame', (pkt) => broadcast(IPC_CHANNELS.EVENT_VIDEO_FRAME, pkt));
  scrcpy.on('status', (st) => broadcast(IPC_CHANNELS.EVENT_MIRROR_STATUS, st));
}
