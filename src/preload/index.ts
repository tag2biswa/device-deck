import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/constants/ipcChannels';
import type {
  AndroidInputPayload,
  AutolabDesktopApi,
  ConnectWifiRequest,
  DeviceLifecycleEvent,
  DiagnosticLogEntry,
  ManagedDevice,
  MirrorStatusEvent,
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
  connectAndroidWifi: (req: ConnectWifiRequest) => ipcRenderer.invoke(IPC_CHANNELS.CONNECT_ANDROID_WIFI, req),
  disconnectAndroidWifi: (hostPort: string) => ipcRenderer.invoke(IPC_CHANNELS.DISCONNECT_ANDROID_WIFI, hostPort),
  captureScreenshot: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_SCREENSHOT, deviceId),
  startAndroidMirror: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.START_ANDROID_MIRROR, deviceId),
  stopAndroidMirror: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.STOP_ANDROID_MIRROR, deviceId),
  sendAndroidInput: (deviceId: string, payload: AndroidInputPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SEND_ANDROID_INPUT, deviceId, payload),
  getRecentEvents: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_EVENTS),
  getRecentLogs: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_LOGS),
  clearLogs: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_LOGS),
  onDevicesUpdated: (cb) => subscribe<ManagedDevice[]>(IPC_CHANNELS.EVENT_DEVICES_UPDATED, cb),
  onDeviceEvent: (cb) => subscribe<DeviceLifecycleEvent>(IPC_CHANNELS.EVENT_DEVICE_LIFECYCLE, cb),
  onLogEntry: (cb) => subscribe<DiagnosticLogEntry>(IPC_CHANNELS.EVENT_LOG_ENTRY, cb),
  onVideoFrame: (cb) => subscribe<VideoFramePacket>(IPC_CHANNELS.EVENT_VIDEO_FRAME, cb),
  onMirrorStatus: (cb) => subscribe<MirrorStatusEvent>(IPC_CHANNELS.EVENT_MIRROR_STATUS, cb)
};

contextBridge.exposeInMainWorld('autolab', api);
