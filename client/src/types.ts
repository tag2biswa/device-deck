export type Platform = 'android' | 'ios';

export type NavSection =
  | 'dashboard'
  | 'workspace'
  | 'devices'
  | 'files'
  | 'apps'
  | 'logs'
  | 'automation'
  | 'history'
  | 'settings';

export interface DeviceCapabilities {
  mirroring?: boolean;
  scrcpy?: boolean;
  screenshot?: boolean;
  recording?: boolean;
  touch?: boolean;
  xctest?: boolean;
  files?: boolean;
  apps?: boolean;
  logcat?: boolean;
  syslog?: boolean;
  uiInspector?: boolean;
  carplayLimitationNote?: string;
}

export interface Device {
  id: string;
  serial?: string;
  udid?: string;
  avdName?: string;
  platform: Platform;
  kind: 'emulator' | 'simulator' | 'usb' | 'wireless' | 'physical' | 'simulated' | 'error';
  connectionType?: string;
  simulated?: boolean;
  name: string;
  status: 'online' | 'offline' | 'unauthorized' | 'error';
  state: string;
  model?: string;
  manufacturer?: string;
  osVersion?: string;
  sdkVersion?: string;
  abi?: string;
  buildNumber?: string;
  resolution?: string;
  batteryLevel?: number | null;
  batteryCharging?: boolean;
  ipAddress?: string | null;
  bluetoothAddress?: string;
  paired?: boolean;
  trustState?: string;
  pairMessage?: string;
  scrcpyRunning?: boolean;
  recordingActive?: boolean;
  capabilities?: DeviceCapabilities;
}

export interface Capabilities {
  android: {
    adb: boolean;
    adbPath: string | null;
    emulator: boolean;
    emulatorPath: string | null;
    scrcpy: boolean;
    scrcpyPath: string | null;
  };
  ios: {
    xcrun: boolean;
    simctl: boolean;
    devicectl: boolean;
    idb: boolean;
    pymobiledevice3: boolean;
    libimobiledevice: boolean;
    ideviceScreenshot: boolean;
    ideviceSyslog: boolean;
    idevicePair: boolean;
    ideviceInstaller: boolean;
    ifuse: boolean;
    appium: boolean;
    wdaReachable: boolean;
    wdaEndpoint: string;
  };
  simulatedMode: boolean;
  host: {
    platform: string;
    arch: string;
    node: string;
  };
}

export interface WorkbenchSettings {
  simulatedMode: boolean;
  adbTimeoutMs: number;
  scrcpyMaxSize: number;
  scrcpyBitRate: string;
  scrcpyMaxFps: number;
  wdaEndpoint: string;
  appiumEndpoint: string;
  customAdbPath: string;
  customScrcpyPath: string;
  defaultAndroidSlot: string;
  defaultIosSlot: string;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'directory' | 'file' | 'symlink';
  symlinkTarget?: string | null;
  permissions: string;
  size: number;
  modified: string;
}

export interface FilePreview {
  kind: 'image' | 'text' | 'too-large';
  filename: string;
  size: number;
  mime?: string;
  dataUrl?: string;
  content?: string;
}

export interface TransferRecord {
  id: string;
  deviceId: string;
  deviceName: string;
  direction: 'push' | 'pull';
  localPath: string;
  remotePath: string;
  sizeBytes: number;
  status: string;
  error?: string | null;
  createdAt: string;
}

export interface LogEntry {
  timestamp: string;
  pid: string;
  tid: string;
  level: string;
  tag: string;
  message: string;
  raw: string;
}

export interface LogFilter {
  id: string;
  name: string;
  platform: 'all' | 'android' | 'ios';
  query: string;
  regex: boolean;
  levels: string[];
  tags: string[];
  isBuiltin?: boolean;
}

export interface DiagnosticEvent {
  id: string;
  timestamp: string;
  source: string;
  deviceId?: string | null;
  category: string;
  level: string;
  message: string;
  meta?: Record<string, unknown> | null;
}

export interface AppInfo {
  packageName: string;
  displayName?: string;
  version?: string;
  apkPath: string | null;
  isSystem: boolean;
}

export interface UiBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface UiNode {
  id: string;
  index?: number;
  text: string;
  resourceId: string;
  className: string;
  packageName: string;
  contentDesc: string;
  clickable: boolean;
  enabled: boolean;
  focusable: boolean;
  focused: boolean;
  scrollable: boolean;
  bounds: UiBounds | null;
  boundsRaw: string;
  children: UiNode[];
}

export interface BluetoothStatus {
  enabled: boolean;
  state: string;
  adapterName: string | null;
  address: string | null;
  bondedDevices: Array<{ address: string; name: string }>;
  connectedProfiles: Array<{ profile: string; detail: string }>;
  raw: string;
  simulated?: boolean;
}

export interface WorkflowStep {
  id: string;
  title: string;
  target: 'android' | 'ios' | 'cross';
  action: string;
  params: Record<string, unknown>;
  timeoutMs?: number;
  retries?: number;
  condition?: string;
  continueOnError?: boolean;
  branches?: WorkflowStep[];
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  steps: WorkflowStep[];
  isBuiltin?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TestRunStep {
  id: string;
  runId: string;
  stepIndex: number;
  stepId: string;
  title: string;
  target: string;
  action: string;
  status: 'running' | 'passed' | 'failed' | 'skipped';
  startedAt: string;
  endedAt?: string | null;
  durationMs: number;
  output?: Record<string, unknown> | null;
  error?: string | null;
  screenshotAndroid?: string | null;
  screenshotIos?: string | null;
}

export interface TestRun {
  id: string;
  workflowId: string;
  workflowName: string;
  status: 'running' | 'passed' | 'failed' | 'aborted';
  androidDevice?: Device | null;
  iosDevice?: Device | null;
  parameters?: Record<string, unknown>;
  startedAt: string;
  endedAt?: string | null;
  durationMs: number;
  summary?: { totalSteps: number; passedSteps: number } | null;
  reportDir?: string;
  steps?: TestRunStep[];
}
