import type {
  CrashAnrRecord,
  DetectedDiagnosticEvent,
  DiagnosticAnnotation,
  DiagnosticSessionDetail,
  DiagnosticSessionSummary,
  DiagnosticSettingsConfig,
  DiagnosticTimelineItem,
  EventDetectionRule,
  LogBufferType,
  LogFilterConfig,
  SessionComparisonResult,
  StartLogcatOptions,
  TombstoneImportResult
} from './diagnostics';

import type {
  ExecutionRunSummary,
  TestSuite,
  WorkflowDefinition,
  WorkflowExecutionState,
  WorkflowValidationResult
} from './automation';
import type {
  CarPlayLifecycleSignal,
  CarPlayScenarioDefinition,
  CarPlayScenarioExecutionResult,
  CarPlayScenarioId,
  CarPlayStateSnapshot,
  IosAutomationActionRequest,
  IosAutomationActionResult,
  IosAutomationStatus,
  IosCrashReportItem,
  IosScreenVisualizationStatus
} from './iosCarplay';

export type DevicePlatform = 'android' | 'ios';

export type ConnectionType = 'usb' | 'wifi' | 'emulator' | 'simulator' | 'unknown';

export type ConnectionState = 'online' | 'offline' | 'unauthorized' | 'unpaired' | 'error';

export type NavSectionId =
  | 'dashboard'
  | 'workspace'
  | 'devices'
  | 'iphone'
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
  serverRunning?: boolean;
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
  ideviceCrashReportAvailable?: boolean;
  appiumAvailable?: boolean;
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
  tid?: string;
  buffer?: LogBufferType;
  packageName?: string;
  raw?: string;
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

export interface ScrcpyMirrorOptions {
  maxSize?: number;
  videoBitRate?: number;
  maxFps?: number;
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
  mode: 'scrcpy-h264' | 'stopped' | 'disconnected' | 'error';
  width?: number;
  height?: number;
  message?: string;
}

export type AndroidInputPayload =
  | { type: 'tap'; x: number; y: number }
  | { type: 'swipe'; x1: number; y1: number; x2: number; y2: number; durationMs?: number }
  | {
      type: 'key';
      key:
        | 'KEYCODE_BACK'
        | 'KEYCODE_HOME'
        | 'KEYCODE_APP_SWITCH'
        | 'KEYCODE_POWER'
        | 'KEYCODE_VOLUME_UP'
        | 'KEYCODE_VOLUME_DOWN'
        | 'KEYCODE_ENTER'
        | 'KEYCODE_DEL';
    }
  | { type: 'text'; text: string };

export interface ConnectWifiRequest {
  hostPort: string;
  pairingCode?: string;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  outputPath?: string;
  exists?: boolean;
}

export interface FileEntryItem {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink?: boolean;
  symlinkTarget?: string | null;
  sizeBytes: number;
  modifiedAt: string;
  permissions?: string;
}

export interface TransferProgressEvent {
  transferId: string;
  deviceId: string;
  direction: 'push' | 'pull';
  fileName: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  percent: number;
  message?: string;
}

export interface TransferHistoryEntry {
  id: string;
  deviceId: string;
  direction: 'push' | 'pull';
  localPath: string;
  remotePath: string;
  sizeBytes: number;
  status: 'completed' | 'failed' | 'cancelled';
  error?: string;
  timestamp: string;
}

export interface AndroidAppItem {
  packageName: string;
  apkPath: string | null;
  isSystem: boolean;
  versionName?: string;
  versionCode?: string;
}

export type AndroidAppAction = 'launch' | 'force-stop' | 'clear-data' | 'uninstall';

export interface LogcatBatchEvent {
  deviceId: string;
  entries: DiagnosticLogEntry[];
}

export interface LogcatStatusEvent {
  deviceId: string;
  active: boolean;
  error?: string;
}

export interface AndroidDiagnosticsSnapshot {
  deviceId: string;
  capturedAt: string;
  batteryLevel: number | null;
  chargingState: string | null;
  storageSummary: string | null;
  memoryTotalMb: number | null;
  memoryAvailableMb: number | null;
  cpuInfo: string | null;
  resolution: string | null;
  foregroundApp: string | null;
  androidVersion: string | null;
  buildFingerprint: string | null;
  uptime: string | null;
}

export interface ShellCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export interface AutolabDesktopApi {
  getCapabilities: () => Promise<EnvironmentCapabilities>;
  listDevices: () => Promise<ManagedDevice[]>;
  refreshDevices: () => Promise<ManagedDevice[]>;

  restartAdbServer: () => Promise<ActionResult>;
  connectAndroidWifi: (req: ConnectWifiRequest) => Promise<ActionResult>;
  pairAndroidWifi: (req: ConnectWifiRequest) => Promise<ActionResult>;
  disconnectAndroidWifi: (hostPort: string) => Promise<ActionResult>;
  reconnectAndroidDevice: (deviceId: string) => Promise<ActionResult>;

  captureScreenshot: (deviceId: string) => Promise<ScreenCaptureResult>;
  saveScreenshotAs: (deviceId: string) => Promise<ActionResult>;
  startAndroidMirror: (deviceId: string, options?: ScrcpyMirrorOptions) => Promise<ActionResult>;
  stopAndroidMirror: (deviceId: string) => Promise<ActionResult>;
  startAndroidRecording: (deviceId: string, options?: ScrcpyMirrorOptions) => Promise<ActionResult>;
  stopAndroidRecording: (deviceId: string) => Promise<ActionResult>;
  sendAndroidInput: (deviceId: string, payload: AndroidInputPayload) => Promise<ActionResult>;

  getHomeDir: () => Promise<string>;
  listLocalDir: (dirPath: string) => Promise<{ path: string; entries: FileEntryItem[] }>;
  pickLocalFiles: () => Promise<string[]>;
  listAndroidDir: (deviceId: string, remotePath: string) => Promise<{ path: string; entries: FileEntryItem[] }>;
  pushAndroidFile: (
    deviceId: string,
    localPath: string,
    remoteDir: string,
    overwrite?: boolean
  ) => Promise<ActionResult>;
  pullAndroidFile: (
    deviceId: string,
    remotePath: string,
    localDir: string,
    overwrite?: boolean
  ) => Promise<ActionResult>;
  deleteAndroidPath: (deviceId: string, remotePath: string) => Promise<ActionResult>;
  mkdirAndroidPath: (deviceId: string, remotePath: string) => Promise<ActionResult>;
  renameAndroidPath: (deviceId: string, fromPath: string, toPath: string) => Promise<ActionResult>;
  cancelTransfer: (transferId: string) => Promise<ActionResult>;
  getTransferHistory: () => Promise<TransferHistoryEntry[]>;

  listAndroidApps: (deviceId: string, includeSystem?: boolean) => Promise<AndroidAppItem[]>;
  getAndroidAppVersion: (
    deviceId: string,
    packageName: string
  ) => Promise<{ versionName?: string; versionCode?: string }>;
  pickApkFiles: () => Promise<string[]>;
  installAndroidApk: (deviceId: string, apkPaths: string[], updateExisting?: boolean) => Promise<ActionResult>;
  appActionAndroid: (deviceId: string, packageName: string, action: AndroidAppAction) => Promise<ActionResult>;
  extractAndroidApk: (deviceId: string, packageName: string, apkPath: string) => Promise<ActionResult>;

  startLogcat: (deviceId: string, options?: StartLogcatOptions) => Promise<ActionResult>;
  stopLogcat: (deviceId: string) => Promise<ActionResult>;
  clearDeviceLogcat: (deviceId: string) => Promise<ActionResult>;
  getLogcatSnapshot: (deviceId?: string) => Promise<DiagnosticLogEntry[]>;
  clearMemoryLogcat: (deviceId?: string) => Promise<void>;
  exportTextFile: (defaultName: string, content: string) => Promise<ActionResult>;
  getAndroidDiagnostics: (deviceId: string) => Promise<AndroidDiagnosticsSnapshot>;
  execAndroidShell: (deviceId: string, command: string) => Promise<ShellCommandResult>;

  listLogFilters: () => Promise<LogFilterConfig[]>;
  saveLogFilter: (filter: LogFilterConfig) => Promise<LogFilterConfig[]>;
  deleteLogFilter: (filterId: string) => Promise<LogFilterConfig[]>;

  listDetectedEvents: (sessionId?: string) => Promise<DetectedDiagnosticEvent[]>;
  clearDetectedEvents: () => Promise<void>;
  listEventRules: () => Promise<EventDetectionRule[]>;
  saveEventRule: (rule: EventDetectionRule) => Promise<EventDetectionRule[]>;
  deleteEventRule: (ruleId: string) => Promise<EventDetectionRule[]>;

  startDiagnosticSession: (deviceId: string, name: string, notes?: string) => Promise<DiagnosticSessionSummary>;
  pauseDiagnosticSession: () => Promise<DiagnosticSessionSummary | null>;
  resumeDiagnosticSession: () => Promise<DiagnosticSessionSummary | null>;
  stopDiagnosticSession: () => Promise<DiagnosticSessionSummary | null>;
  listDiagnosticSessions: (query?: string) => Promise<DiagnosticSessionSummary[]>;
  getDiagnosticSession: (sessionId: string) => Promise<DiagnosticSessionDetail | null>;
  deleteDiagnosticSession: (sessionId: string) => Promise<ActionResult>;
  attachSessionScreenshot: (deviceId: string, caption?: string) => Promise<ActionResult>;
  addSessionAnnotation: (input: {
    sessionId?: string;
    deviceId?: string;
    title: string;
    note: string;
    bookmarked?: boolean;
    linkedEventId?: string;
    linkedLogId?: string;
    timestamp?: string;
  }) => Promise<DiagnosticAnnotation>;
  toggleAnnotationBookmark: (annotationId: string) => Promise<boolean>;
  exportDiagnosticSession: (sessionId: string) => Promise<ActionResult>;
  getDiagnosticTimeline: (sessionId?: string) => Promise<DiagnosticTimelineItem[]>;

  listCrashRecords: (sessionId?: string) => Promise<CrashAnrRecord[]>;
  importTombstoneFile: (deviceId?: string, sessionId?: string) => Promise<TombstoneImportResult>;
  pullTombstonesFromDevice: (deviceId: string, sessionId?: string) => Promise<TombstoneImportResult>;
  exportCrashRecord: (crashId: string) => Promise<ActionResult>;

  compareDiagnosticSessions: (baselineId: string, targetId: string) => Promise<SessionComparisonResult>;
  compareLogFiles: () => Promise<SessionComparisonResult | null>;
  exportComparisonReport: (comparison: SessionComparisonResult) => Promise<ActionResult>;

  getDiagnosticSettings: () => Promise<DiagnosticSettingsConfig>;
  updateDiagnosticSettings: (patch: Partial<DiagnosticSettingsConfig>) => Promise<DiagnosticSettingsConfig>;

  // Phase 4: iPhone, CarPlay & iOS Automation
  pairIosDevice: (deviceId: string) => Promise<ActionResult>;
  getIosScreenStatus: (deviceId: string) => Promise<IosScreenVisualizationStatus>;
  saveIosScreenshotAs: (deviceId: string) => Promise<ActionResult>;
  startIosSyslog: (deviceId: string) => Promise<ActionResult>;
  stopIosSyslog: (deviceId: string) => Promise<ActionResult>;
  pullIosCrashReports: (deviceId: string) => Promise<{ ok: boolean; message: string; reports: IosCrashReportItem[] }>;

  getCarPlayState: () => Promise<CarPlayStateSnapshot>;
  resetCarPlayState: () => Promise<CarPlayStateSnapshot>;
  setCarPlayManualHint: (state: CarPlayStateSnapshot['state'], note?: string) => Promise<CarPlayStateSnapshot>;
  listCarPlayScenarios: () => Promise<CarPlayScenarioDefinition[]>;
  runCarPlayScenario: (
    scenarioId: CarPlayScenarioId,
    androidDeviceId?: string,
    iosDeviceId?: string
  ) => Promise<CarPlayScenarioExecutionResult>;

  getIosAutomationStatus: (wdaEndpoint?: string, appiumEndpoint?: string) => Promise<IosAutomationStatus>;
  configureIosAutomationEndpoints: (wdaEndpoint: string, appiumEndpoint: string) => Promise<IosAutomationStatus>;
  executeIosAutomationAction: (req: IosAutomationActionRequest) => Promise<IosAutomationActionResult>;

  // Phase 5: Cross-Device Automation Engine & Studio
  listTestSuites: () => Promise<TestSuite[]>;
  saveTestSuite: (suite: TestSuite) => Promise<TestSuite[]>;
  deleteTestSuite: (suiteId: string) => Promise<ActionResult>;

  listWorkflows: (suiteId?: string, query?: string) => Promise<WorkflowDefinition[]>;
  saveWorkflow: (workflow: WorkflowDefinition) => Promise<WorkflowValidationResult>;
  duplicateWorkflow: (workflowId: string) => Promise<WorkflowDefinition>;
  deleteWorkflow: (workflowId: string) => Promise<ActionResult>;
  validateWorkflow: (rawJson: string) => Promise<WorkflowValidationResult>;
  importWorkflowFile: () => Promise<WorkflowValidationResult>;
  exportWorkflowFile: (workflowId: string) => Promise<ActionResult>;

  startWorkflowRun: (
    workflowId: string,
    overrides?: { androidDeviceId?: string; iosDeviceId?: string; variables?: Record<string, string> }
  ) => Promise<WorkflowExecutionState>;
  pauseWorkflowRun: () => Promise<WorkflowExecutionState | null>;
  resumeWorkflowRun: () => Promise<WorkflowExecutionState | null>;
  cancelWorkflowRun: () => Promise<WorkflowExecutionState | null>;
  resolveManualIntervention: (confirmed: boolean, note?: string) => Promise<WorkflowExecutionState | null>;
  getActiveExecution: () => Promise<WorkflowExecutionState | null>;
  listExecutionHistory: (workflowId?: string) => Promise<ExecutionRunSummary[]>;
  getExecutionDetail: (runId: string) => Promise<WorkflowExecutionState | null>;
  deleteExecutionRun: (runId: string) => Promise<ActionResult>;

  getRecentEvents: () => Promise<DeviceLifecycleEvent[]>;
  getRecentLogs: () => Promise<DiagnosticLogEntry[]>;
  clearLogs: () => Promise<void>;

  onDevicesUpdated: (cb: (devices: ManagedDevice[]) => void) => () => void;
  onDeviceEvent: (cb: (event: DeviceLifecycleEvent) => void) => () => void;
  onLogEntry: (cb: (entry: DiagnosticLogEntry) => void) => () => void;
  onVideoFrame: (cb: (packet: VideoFramePacket) => void) => () => void;
  onMirrorStatus: (cb: (status: MirrorStatusEvent) => void) => () => void;
  onLogcatBatch: (cb: (batch: LogcatBatchEvent) => void) => () => void;
  onLogcatStatus: (cb: (status: LogcatStatusEvent) => void) => () => void;
  onTransferProgress: (cb: (progress: TransferProgressEvent) => void) => () => void;
  onDiagnosticEvent: (cb: (event: DetectedDiagnosticEvent) => void) => () => void;
  onCrashDetected: (cb: (crash: CrashAnrRecord) => void) => () => void;
  onSessionUpdated: (cb: (session: DiagnosticSessionSummary | null) => void) => () => void;
  onIosSyslogBatch: (cb: (batch: LogcatBatchEvent) => void) => () => void;
  onIosSyslogStatus: (cb: (status: LogcatStatusEvent) => void) => () => void;
  onCarPlayStateUpdated: (cb: (snapshot: CarPlayStateSnapshot) => void) => () => void;
  onCarPlaySignal: (cb: (signal: CarPlayLifecycleSignal) => void) => () => void;
  onExecutionUpdated: (cb: (state: WorkflowExecutionState | null) => void) => () => void;
}
