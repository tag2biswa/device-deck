import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/constants/ipcChannels';
import type {
  AndroidAppAction,
  AndroidInputPayload,
  AutolabDesktopApi,
  ConnectWifiRequest,
  DeviceLifecycleEvent,
  DiagnosticLogEntry,
  LogcatBatchEvent,
  LogcatStatusEvent,
  ManagedDevice,
  MirrorStatusEvent,
  ScrcpyMirrorOptions,
  TransferProgressEvent,
  VideoFramePacket
} from '../shared/types/device';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: AutolabDesktopApi = {
  getCapabilities: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CAPABILITIES),
  listDevices: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_DEVICES),
  refreshDevices: () => ipcRenderer.invoke(IPC_CHANNELS.REFRESH_DEVICES),

  restartAdbServer: () => ipcRenderer.invoke(IPC_CHANNELS.RESTART_ADB_SERVER),
  connectAndroidWifi: (req: ConnectWifiRequest) => ipcRenderer.invoke(IPC_CHANNELS.CONNECT_ANDROID_WIFI, req),
  pairAndroidWifi: (req: ConnectWifiRequest) => ipcRenderer.invoke(IPC_CHANNELS.PAIR_ANDROID_WIFI, req),
  disconnectAndroidWifi: (hostPort: string) => ipcRenderer.invoke(IPC_CHANNELS.DISCONNECT_ANDROID_WIFI, hostPort),
  reconnectAndroidDevice: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.RECONNECT_ANDROID_DEVICE, deviceId),

  captureScreenshot: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_SCREENSHOT, deviceId),
  saveScreenshotAs: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_SCREENSHOT_AS, deviceId),
  startAndroidMirror: (deviceId: string, options?: ScrcpyMirrorOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_ANDROID_MIRROR, deviceId, options),
  stopAndroidMirror: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.STOP_ANDROID_MIRROR, deviceId),
  startAndroidRecording: (deviceId: string, options?: ScrcpyMirrorOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_ANDROID_RECORDING, deviceId, options),
  stopAndroidRecording: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.STOP_ANDROID_RECORDING, deviceId),
  sendAndroidInput: (deviceId: string, payload: AndroidInputPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SEND_ANDROID_INPUT, deviceId, payload),

  getHomeDir: () => ipcRenderer.invoke(IPC_CHANNELS.GET_HOME_DIR),
  listLocalDir: (dirPath: string) => ipcRenderer.invoke(IPC_CHANNELS.LIST_LOCAL_DIR, dirPath),
  pickLocalFiles: () => ipcRenderer.invoke(IPC_CHANNELS.PICK_LOCAL_FILES),
  listAndroidDir: (deviceId: string, remotePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_ANDROID_DIR, deviceId, remotePath),
  pushAndroidFile: (deviceId: string, localPath: string, remoteDir: string, overwrite?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.PUSH_ANDROID_FILE, deviceId, localPath, remoteDir, overwrite),
  pullAndroidFile: (deviceId: string, remotePath: string, localDir: string, overwrite?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.PULL_ANDROID_FILE, deviceId, remotePath, localDir, overwrite),
  deleteAndroidPath: (deviceId: string, remotePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_ANDROID_PATH, deviceId, remotePath),
  mkdirAndroidPath: (deviceId: string, remotePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MKDIR_ANDROID_PATH, deviceId, remotePath),
  renameAndroidPath: (deviceId: string, fromPath: string, toPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.RENAME_ANDROID_PATH, deviceId, fromPath, toPath),
  cancelTransfer: (transferId: string) => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_TRANSFER, transferId),
  getTransferHistory: () => ipcRenderer.invoke(IPC_CHANNELS.GET_TRANSFER_HISTORY),

  listAndroidApps: (deviceId: string, includeSystem?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_ANDROID_APPS, deviceId, includeSystem),
  getAndroidAppVersion: (deviceId: string, packageName: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_ANDROID_APP_VERSION, deviceId, packageName),
  pickApkFiles: () => ipcRenderer.invoke(IPC_CHANNELS.PICK_APK_FILES),
  installAndroidApk: (deviceId: string, apkPaths: string[], updateExisting?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.INSTALL_ANDROID_APK, deviceId, apkPaths, updateExisting),
  appActionAndroid: (deviceId: string, packageName: string, action: AndroidAppAction) =>
    ipcRenderer.invoke(IPC_CHANNELS.APP_ACTION_ANDROID, deviceId, packageName, action),
  extractAndroidApk: (deviceId: string, packageName: string, apkPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXTRACT_ANDROID_APK, deviceId, packageName, apkPath),

  startLogcat: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.START_LOGCAT, deviceId),
  stopLogcat: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.STOP_LOGCAT, deviceId),
  clearDeviceLogcat: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_DEVICE_LOGCAT, deviceId),
  exportTextFile: (defaultName: string, content: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_TEXT_FILE, defaultName, content),
  getAndroidDiagnostics: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_ANDROID_DIAGNOSTICS, deviceId),
  execAndroidShell: (deviceId: string, command: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXEC_ANDROID_SHELL, deviceId, command),

  getRecentEvents: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_EVENTS),
  getRecentLogs: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_LOGS),
  clearLogs: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_LOGS),

  onDevicesUpdated: (cb) => subscribe<ManagedDevice[]>(IPC_CHANNELS.EVENT_DEVICES_UPDATED, cb),
  onDeviceEvent: (cb) => subscribe<DeviceLifecycleEvent>(IPC_CHANNELS.EVENT_DEVICE_LIFECYCLE, cb),
  onLogEntry: (cb) => subscribe<DiagnosticLogEntry>(IPC_CHANNELS.EVENT_LOG_ENTRY, cb),
  onVideoFrame: (cb) => subscribe<VideoFramePacket>(IPC_CHANNELS.EVENT_VIDEO_FRAME, cb),
  onMirrorStatus: (cb) => subscribe<MirrorStatusEvent>(IPC_CHANNELS.EVENT_MIRROR_STATUS, cb),
  onLogcatBatch: (cb) => subscribe<LogcatBatchEvent>(IPC_CHANNELS.EVENT_LOGCAT_BATCH, cb),
  onLogcatStatus: (cb) => subscribe<LogcatStatusEvent>(IPC_CHANNELS.EVENT_LOGCAT_STATUS, cb),
  onTransferProgress: (cb) => subscribe<TransferProgressEvent>(IPC_CHANNELS.EVENT_TRANSFER_PROGRESS, cb)
};

contextBridge.exposeInMainWorld('autolab', api);
