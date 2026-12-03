import { BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import type { ConnectWifiRequest } from '../../shared/types/device';
import type { AndroidDeviceService } from '../services/android/androidDeviceService';
import type { DeviceRegistry } from '../services/device/deviceRegistry';
import type { StructuredLogger } from '../services/logging/structuredLogger';

export function registerIpcHandlers(deps: {
  registry: DeviceRegistry;
  android: AndroidDeviceService;
  logger: StructuredLogger;
}): void {
  const { registry, android, logger } = deps;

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
}
