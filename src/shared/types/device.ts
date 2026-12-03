export type DevicePlatform = 'android' | 'ios';

export type ConnectionType = 'usb' | 'wifi' | 'emulator' | 'simulator' | 'unknown';

export type ConnectionState = 'online' | 'offline' | 'unauthorized' | 'unpaired' | 'error';

export type NavSectionId =
  | 'dashboard'
  | 'workspace'
  | 'devices'
  | 'files'
  | 'apps'
  | 'logs'
  | 'automation'
  | 'reports'
  | 'settings';

export interface CapabilityStatus {
  supported: boolean;
  reason?: string;
}

export interface DeviceCapabilities {
  discovery: CapabilityStatus;
  screenCapture: CapabilityStatus;
  liveMirroring: CapabilityStatus;
  touchControl: CapabilityStatus;
  fileTransfer: CapabilityStatus;
  appManagement: CapabilityStatus;
  logCollection: CapabilityStatus;
}

export interface ManagedDevice {
  id: string;
  platform: DevicePlatform;
  serial: string;
  name: string;
  model: string;
  manufacturer?: string;
  osVersion?: string;
  buildFingerprint?: string;
  buildNumber?: string;
  sdkVersion?: string;
  resolution?: string;
  connectionType: ConnectionType;
  connectionState: ConnectionState;
  rawState: string;
  paired?: boolean;
  trusted?: boolean;
  lastSeenAt: string;
  capabilities: DeviceCapabilities;
}

export interface AdbStatusInfo {
  available: boolean;
  executablePath: string | null;
  version: string | null;
  error?: string;
}

export interface ScrcpyStatusInfo {
  available: boolean;
  executablePath: string | null;
  version: string | null;
  reason?: string;
}

export interface IosToolchainStatus {
  platformSupported: boolean;
  xcrunAvailable: boolean;
  simctlAvailable: boolean;
  devicectlAvailable: boolean;
  ideviceIdAvailable: boolean;
  ideviceInfoAvailable: boolean;
  idevicePairAvailable: boolean;
  ideviceScreenshotAvailable: boolean;
  ideviceSyslogAvailable: boolean;
  missingTools: string[];
  limitationsSummary: string;
}

export interface EnvironmentCapabilities {
  os: string;
  arch: string;
  nodeVersion: string;
  electronVersion?: string;
  adb: AdbStatusInfo;
  scrcpy: ScrcpyStatusInfo;
  ios: IosToolchainStatus;
}

export type DiagnosticLogLevel = 'V' | 'D' | 'I' | 'W' | 'E' | 'F';

export interface DiagnosticLogEntry {
  id: string;
  timestamp: string;
  deviceId: string;
  deviceSource: 'android' | 'ios' | 'system';
  level: DiagnosticLogLevel;
  tag: string;
  pid?: string;
  message: string;
}

export interface DeviceLifecycleEvent {
  id: string;
  timestamp: string;
  kind: 'connected' | 'disconnected' | 'state-changed' | 'error';
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  message: string;
}

export interface ScreenCaptureResult {
  deviceId: string;
  mimeType: 'image/png';
  dataUrl: string;
  capturedAt: string;
  byteLength: number;
}

export interface VideoFramePacket {
  deviceId: string;
  codec: string;
  width: number;
  height: number;
  isConfig: boolean;
  isKeyFrame: boolean;
  timestampUs: number;
  data: Uint8Array;
}

export interface MirrorStatusEvent {
  deviceId: string;
  active: boolean;
  mode: 'scrcpy-h264' | 'stopped' | 'error';
  width?: number;
  height?: number;
  message?: string;
}

export type AndroidInputPayload =
  | { type: 'tap'; x: number; y: number }
  | { type: 'swipe'; x1: number; y1: number; x2: number; y2: number; durationMs?: number }
  | { type: 'key'; key: 'KEYCODE_BACK' | 'KEYCODE_HOME' | 'KEYCODE_APP_SWITCH' | 'KEYCODE_POWER' | 'KEYCODE_VOLUME_UP' | 'KEYCODE_VOLUME_DOWN' | 'KEYCODE_ENTER' | 'KEYCODE_DEL' }
  | { type: 'text'; text: string };

export interface ConnectWifiRequest {
  hostPort: string;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface AutolabSnapshot {
  devices: ManagedDevice[];
  capabilities: EnvironmentCapabilities;
  events: DeviceLifecycleEvent[];
  logs: DiagnosticLogEntry[];
  monitoringActive: boolean;
}

export interface AutolabDesktopApi {
  getCapabilities: () => Promise<EnvironmentCapabilities>;
  listDevices: () => Promise<ManagedDevice[]>;
  refreshDevices: () => Promise<ManagedDevice[]>;
  connectAndroidWifi: (req: ConnectWifiRequest) => Promise<ActionResult>;
  disconnectAndroidWifi: (hostPort: string) => Promise<ActionResult>;
  captureScreenshot: (deviceId: string) => Promise<ScreenCaptureResult>;
  startAndroidMirror: (deviceId: string) => Promise<ActionResult>;
  stopAndroidMirror: (deviceId: string) => Promise<ActionResult>;
  sendAndroidInput: (deviceId: string, payload: AndroidInputPayload) => Promise<ActionResult>;
  getRecentEvents: () => Promise<DeviceLifecycleEvent[]>;
  getRecentLogs: () => Promise<DiagnosticLogEntry[]>;
  clearLogs: () => Promise<void>;
  onDevicesUpdated: (cb: (devices: ManagedDevice[]) => void) => () => void;
  onDeviceEvent: (cb: (event: DeviceLifecycleEvent) => void) => () => void;
  onLogEntry: (cb: (entry: DiagnosticLogEntry) => void) => () => void;
  onVideoFrame: (cb: (packet: VideoFramePacket) => void) => () => void;
  onMirrorStatus: (cb: (status: MirrorStatusEvent) => void) => () => void;
}
