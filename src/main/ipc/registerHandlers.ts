import { BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import type {
  AndroidAppAction,
  AndroidInputPayload,
  ConnectWifiRequest,
  ScrcpyMirrorOptions
} from '../../shared/types/device';
import type { AndroidAppService } from '../services/android/androidAppService';
import type { AndroidDeviceManager } from '../services/android/androidDeviceManager';
import type { AndroidDiagnosticsService } from '../services/android/androidDiagnosticsService';
import type { AndroidFileService } from '../services/android/androidFileService';
import type { AndroidLogcatService } from '../services/android/androidLogcatService';
import type { AndroidScreenService } from '../services/android/androidScreenService';
import type { DeviceRegistry } from '../services/device/deviceRegistry';
import type { StructuredLogger } from '../services/logging/structuredLogger';
import type { ScrcpyService } from '../services/scrcpy/scrcpyService';

function resolveAndroidSerial(registry: DeviceRegistry, deviceId: string): string {
  const dev = registry.getDeviceById(deviceId);
  if (dev && dev.platform === 'android') {
    return dev.serial;
  }
  if (deviceId.startsWith('android:')) {
    return deviceId.slice('android:'.length);
  }
  throw new Error(`Android device not found: ${deviceId}`);
}

export function registerIpcHandlers(deps: {
  registry: DeviceRegistry;
  deviceManager: AndroidDeviceManager;
  scrcpy: ScrcpyService;
  screen: AndroidScreenService;
  files: AndroidFileService;
  apps: AndroidAppService;
  logcat: AndroidLogcatService;
  diagnostics: AndroidDiagnosticsService;
  logger: StructuredLogger;
}): void {
  const { registry, deviceManager, scrcpy, screen, files, apps, logcat, diagnostics, logger } = deps;

  ipcMain.handle(IPC_CHANNELS.GET_CAPABILITIES, () => registry.getEnvironmentCapabilities());
  ipcMain.handle(IPC_CHANNELS.LIST_DEVICES, () => registry.getDevices());
  ipcMain.handle(IPC_CHANNELS.REFRESH_DEVICES, () => registry.refreshAll());

  // ADB server & device management
  ipcMain.handle(IPC_CHANNELS.RESTART_ADB_SERVER, async () => {
    const res = await deviceManager.restartServer();
    await registry.refreshAll();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.CONNECT_ANDROID_WIFI, async (_event, req: ConnectWifiRequest) => {
    const res = await deviceManager.connectWifi(req?.hostPort ?? '');
    if (res.ok) await registry.refreshAll();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.PAIR_ANDROID_WIFI, async (_event, req: ConnectWifiRequest) => {
    const res = await deviceManager.pairWifi(req?.hostPort ?? '', req?.pairingCode ?? '');
    if (res.ok) await registry.refreshAll();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.DISCONNECT_ANDROID_WIFI, async (_event, hostPort: string) => {
    const res = await deviceManager.disconnectWifi(hostPort ?? '');
    await registry.refreshAll();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.RECONNECT_ANDROID_DEVICE, async (_event, deviceId: string) => {
    const serial = resolveAndroidSerial(registry, deviceId);
    const res = await deviceManager.reconnectDevice(serial);
    await registry.refreshAll();
    return res;
  });

  // Mirroring, recording & input
  ipcMain.handle(IPC_CHANNELS.CAPTURE_SCREENSHOT, (_event, deviceId: string) =>
    registry.captureScreenshot(deviceId)
  );

  ipcMain.handle(IPC_CHANNELS.SAVE_SCREENSHOT_AS, (_event, deviceId: string) =>
    screen.saveScreenshotWithDialog(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(
    IPC_CHANNELS.START_ANDROID_MIRROR,
    (_event, deviceId: string, options?: ScrcpyMirrorOptions) =>
      screen.startMirror(resolveAndroidSerial(registry, deviceId), options)
  );

  ipcMain.handle(IPC_CHANNELS.STOP_ANDROID_MIRROR, (_event, deviceId: string) =>
    screen.stopMirror(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(
    IPC_CHANNELS.START_ANDROID_RECORDING,
    (_event, deviceId: string, options?: ScrcpyMirrorOptions) =>
      screen.startRecordingWithDialog(resolveAndroidSerial(registry, deviceId), options)
  );

  ipcMain.handle(IPC_CHANNELS.STOP_ANDROID_RECORDING, (_event, deviceId: string) =>
    screen.stopRecording(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.SEND_ANDROID_INPUT, (_event, deviceId: string, payload: AndroidInputPayload) =>
    screen.sendInput(resolveAndroidSerial(registry, deviceId), payload)
  );

  // File Explorer
  ipcMain.handle(IPC_CHANNELS.GET_HOME_DIR, () => files.getHomeDir());
  ipcMain.handle(IPC_CHANNELS.LIST_LOCAL_DIR, (_event, dirPath: string) => files.listLocalDir(dirPath));
  ipcMain.handle(IPC_CHANNELS.PICK_LOCAL_FILES, async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
    return picked.canceled ? [] : picked.filePaths;
  });

  ipcMain.handle(IPC_CHANNELS.LIST_ANDROID_DIR, (_event, deviceId: string, remotePath: string) =>
    files.listRemoteDir(resolveAndroidSerial(registry, deviceId), remotePath)
  );

  ipcMain.handle(
    IPC_CHANNELS.PUSH_ANDROID_FILE,
    (_event, deviceId: string, localPath: string, remoteDir: string, overwrite?: boolean) =>
      files.pushFile(resolveAndroidSerial(registry, deviceId), localPath, remoteDir, overwrite)
  );

  ipcMain.handle(
    IPC_CHANNELS.PULL_ANDROID_FILE,
    (_event, deviceId: string, remotePath: string, localDir: string, overwrite?: boolean) =>
      files.pullFile(resolveAndroidSerial(registry, deviceId), remotePath, localDir, overwrite)
  );

  ipcMain.handle(IPC_CHANNELS.DELETE_ANDROID_PATH, (_event, deviceId: string, remotePath: string) =>
    files.deleteRemote(resolveAndroidSerial(registry, deviceId), remotePath)
  );

  ipcMain.handle(IPC_CHANNELS.MKDIR_ANDROID_PATH, (_event, deviceId: string, remotePath: string) =>
    files.mkdirRemote(resolveAndroidSerial(registry, deviceId), remotePath)
  );

  ipcMain.handle(IPC_CHANNELS.RENAME_ANDROID_PATH, (_event, deviceId: string, fromPath: string, toPath: string) =>
    files.renameRemote(resolveAndroidSerial(registry, deviceId), fromPath, toPath)
  );

  ipcMain.handle(IPC_CHANNELS.CANCEL_TRANSFER, (_event, transferId: string) => files.cancelTransfer(transferId));
  ipcMain.handle(IPC_CHANNELS.GET_TRANSFER_HISTORY, () => files.getTransferHistory());

  // Application Manager
  ipcMain.handle(IPC_CHANNELS.LIST_ANDROID_APPS, (_event, deviceId: string, includeSystem?: boolean) =>
    apps.listApps(resolveAndroidSerial(registry, deviceId), includeSystem)
  );

  ipcMain.handle(IPC_CHANNELS.GET_ANDROID_APP_VERSION, (_event, deviceId: string, packageName: string) =>
    apps.getAppVersion(resolveAndroidSerial(registry, deviceId), packageName)
  );

  ipcMain.handle(IPC_CHANNELS.PICK_APK_FILES, async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Android APK', extensions: ['apk'] }]
    });
    return picked.canceled ? [] : picked.filePaths;
  });

  ipcMain.handle(
    IPC_CHANNELS.INSTALL_ANDROID_APK,
    (_event, deviceId: string, apkPaths: string[], updateExisting?: boolean) =>
      apps.installApks(resolveAndroidSerial(registry, deviceId), apkPaths, updateExisting)
  );

  ipcMain.handle(
    IPC_CHANNELS.APP_ACTION_ANDROID,
    (_event, deviceId: string, packageName: string, action: AndroidAppAction) =>
      apps.performAction(resolveAndroidSerial(registry, deviceId), packageName, action)
  );

  ipcMain.handle(
    IPC_CHANNELS.EXTRACT_ANDROID_APK,
    (_event, deviceId: string, packageName: string, apkPath: string) =>
      apps.extractApkWithDialog(resolveAndroidSerial(registry, deviceId), packageName, apkPath)
  );

  // Live Logcat, Diagnostics & Console
  ipcMain.handle(IPC_CHANNELS.START_LOGCAT, (_event, deviceId: string) =>
    logcat.startLogcat(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.STOP_LOGCAT, (_event, deviceId: string) =>
    logcat.stopLogcat(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.CLEAR_DEVICE_LOGCAT, (_event, deviceId: string) =>
    logcat.clearDeviceLogcat(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.EXPORT_TEXT_FILE, async (_event, defaultName: string, content: string) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: defaultName || `autolab-export-${Date.now()}.txt`
    });
    if (picked.canceled || !picked.filePath) {
      return { ok: false, message: 'Export cancelled.' };
    }
    fs.writeFileSync(picked.filePath, content, 'utf8');
    return { ok: true, message: `Saved ${path.basename(picked.filePath)}`, outputPath: picked.filePath };
  });

  ipcMain.handle(IPC_CHANNELS.GET_ANDROID_DIAGNOSTICS, (_event, deviceId: string) =>
    diagnostics.getDiagnostics(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.EXEC_ANDROID_SHELL, (_event, deviceId: string, command: string) =>
    deviceManager.executeConsoleCommand(resolveAndroidSerial(registry, deviceId), command)
  );

  // Workbench events & logs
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
  logcat.on('batch', (batch) => broadcast(IPC_CHANNELS.EVENT_LOGCAT_BATCH, batch));
  logcat.on('status', (st) => broadcast(IPC_CHANNELS.EVENT_LOGCAT_STATUS, st));
  files.on('progress', (prog) => broadcast(IPC_CHANNELS.EVENT_TRANSFER_PROGRESS, prog));
}
