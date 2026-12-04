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
import type {
  CrashAnrRecord,
  DetectedDiagnosticEvent,
  DiagnosticSessionSummary,
  DiagnosticSettingsConfig,
  EventDetectionRule,
  LogFilterConfig,
  SessionComparisonResult,
  StartLogcatOptions
} from '../shared/types/diagnostics';
import type {
  TestSuite,
  WorkflowDefinition,
  WorkflowExecutionState
} from '../shared/types/automation';
import type {
  CarPlayConnectionState,
  CarPlayLifecycleSignal,
  CarPlayScenarioId,
  CarPlayStateSnapshot,
  IosAutomationActionRequest
} from '../shared/types/iosCarplay';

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

  startLogcat: (deviceId: string, options?: StartLogcatOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_LOGCAT, deviceId, options),
  stopLogcat: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.STOP_LOGCAT, deviceId),
  clearDeviceLogcat: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_DEVICE_LOGCAT, deviceId),
  getLogcatSnapshot: (deviceId?: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_LOGCAT_SNAPSHOT, deviceId),
  clearMemoryLogcat: (deviceId?: string) => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_MEMORY_LOGCAT, deviceId),
  exportTextFile: (defaultName: string, content: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_TEXT_FILE, defaultName, content),
  getAndroidDiagnostics: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_ANDROID_DIAGNOSTICS, deviceId),
  execAndroidShell: (deviceId: string, command: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXEC_ANDROID_SHELL, deviceId, command),

  listLogFilters: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_LOG_FILTERS),
  saveLogFilter: (filter: LogFilterConfig) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_LOG_FILTER, filter),
  deleteLogFilter: (filterId: string) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_LOG_FILTER, filterId),

  listDetectedEvents: (sessionId?: string) => ipcRenderer.invoke(IPC_CHANNELS.LIST_DETECTED_EVENTS, sessionId),
  clearDetectedEvents: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_DETECTED_EVENTS),
  listEventRules: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_EVENT_RULES),
  saveEventRule: (rule: EventDetectionRule) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_EVENT_RULE, rule),
  deleteEventRule: (ruleId: string) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_EVENT_RULE, ruleId),

  startDiagnosticSession: (deviceId: string, name: string, notes?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_DIAGNOSTIC_SESSION, deviceId, name, notes),
  pauseDiagnosticSession: () => ipcRenderer.invoke(IPC_CHANNELS.PAUSE_DIAGNOSTIC_SESSION),
  resumeDiagnosticSession: () => ipcRenderer.invoke(IPC_CHANNELS.RESUME_DIAGNOSTIC_SESSION),
  stopDiagnosticSession: () => ipcRenderer.invoke(IPC_CHANNELS.STOP_DIAGNOSTIC_SESSION),
  listDiagnosticSessions: (query?: string) => ipcRenderer.invoke(IPC_CHANNELS.LIST_DIAGNOSTIC_SESSIONS, query),
  getDiagnosticSession: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_DIAGNOSTIC_SESSION, sessionId),
  deleteDiagnosticSession: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_DIAGNOSTIC_SESSION, sessionId),
  attachSessionScreenshot: (deviceId: string, caption?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.ATTACH_SESSION_SCREENSHOT, deviceId, caption),
  addSessionAnnotation: (input) => ipcRenderer.invoke(IPC_CHANNELS.ADD_SESSION_ANNOTATION, input),
  toggleAnnotationBookmark: (annotationId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_ANNOTATION_BOOKMARK, annotationId),
  exportDiagnosticSession: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_DIAGNOSTIC_SESSION, sessionId),
  getDiagnosticTimeline: (sessionId?: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_DIAGNOSTIC_TIMELINE, sessionId),

  listCrashRecords: (sessionId?: string) => ipcRenderer.invoke(IPC_CHANNELS.LIST_CRASH_RECORDS, sessionId),
  importTombstoneFile: (deviceId?: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.IMPORT_TOMBSTONE_FILE, deviceId, sessionId),
  pullTombstonesFromDevice: (deviceId: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PULL_TOMBSTONES_FROM_DEVICE, deviceId, sessionId),
  exportCrashRecord: (crashId: string) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CRASH_RECORD, crashId),

  compareDiagnosticSessions: (baselineId: string, targetId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.COMPARE_DIAGNOSTIC_SESSIONS, baselineId, targetId),
  compareLogFiles: () => ipcRenderer.invoke(IPC_CHANNELS.COMPARE_LOG_FILES),
  exportComparisonReport: (comparison: SessionComparisonResult) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_COMPARISON_REPORT, comparison),

  getDiagnosticSettings: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DIAGNOSTIC_SETTINGS),
  updateDiagnosticSettings: (patch: Partial<DiagnosticSettingsConfig>) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DIAGNOSTIC_SETTINGS, patch),

  // Phase 4: iPhone, CarPlay & iOS Automation
  pairIosDevice: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.PAIR_IOS_DEVICE, deviceId),
  getIosScreenStatus: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_IOS_SCREEN_STATUS, deviceId),
  saveIosScreenshotAs: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_IOS_SCREENSHOT_AS, deviceId),
  startIosSyslog: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.START_IOS_SYSLOG, deviceId),
  stopIosSyslog: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.STOP_IOS_SYSLOG, deviceId),
  pullIosCrashReports: (deviceId: string) => ipcRenderer.invoke(IPC_CHANNELS.PULL_IOS_CRASH_REPORTS, deviceId),

  getCarPlayState: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CARPLAY_STATE),
  resetCarPlayState: () => ipcRenderer.invoke(IPC_CHANNELS.RESET_CARPLAY_STATE),
  setCarPlayManualHint: (state: CarPlayConnectionState, note?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_CARPLAY_MANUAL_HINT, state, note),
  listCarPlayScenarios: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_CARPLAY_SCENARIOS),
  runCarPlayScenario: (scenarioId: CarPlayScenarioId, androidDeviceId?: string, iosDeviceId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.RUN_CARPLAY_SCENARIO, scenarioId, androidDeviceId, iosDeviceId),

  getIosAutomationStatus: (wdaEndpoint?: string, appiumEndpoint?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_IOS_AUTOMATION_STATUS, wdaEndpoint, appiumEndpoint),
  configureIosAutomationEndpoints: (wdaEndpoint: string, appiumEndpoint: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONFIGURE_IOS_AUTOMATION_ENDPOINTS, wdaEndpoint, appiumEndpoint),
  executeIosAutomationAction: (req: IosAutomationActionRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXEC_IOS_AUTOMATION_ACTION, req),

  // Phase 5: Cross-Device Automation Engine & Studio
  listTestSuites: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_TEST_SUITES),
  saveTestSuite: (suite: TestSuite) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_TEST_SUITE, suite),
  deleteTestSuite: (suiteId: string) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_TEST_SUITE, suiteId),

  listWorkflows: (suiteId?: string, query?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_WORKFLOWS, suiteId, query),
  saveWorkflow: (workflow: WorkflowDefinition) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_WORKFLOW, workflow),
  duplicateWorkflow: (workflowId: string) => ipcRenderer.invoke(IPC_CHANNELS.DUPLICATE_WORKFLOW, workflowId),
  deleteWorkflow: (workflowId: string) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_WORKFLOW, workflowId),
  validateWorkflow: (rawJson: string) => ipcRenderer.invoke(IPC_CHANNELS.VALIDATE_WORKFLOW, rawJson),
  importWorkflowFile: () => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_WORKFLOW_FILE),
  exportWorkflowFile: (workflowId: string) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_WORKFLOW_FILE, workflowId),

  startWorkflowRun: (workflowId: string, overrides) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_WORKFLOW_RUN, workflowId, overrides),
  pauseWorkflowRun: () => ipcRenderer.invoke(IPC_CHANNELS.PAUSE_WORKFLOW_RUN),
  resumeWorkflowRun: () => ipcRenderer.invoke(IPC_CHANNELS.RESUME_WORKFLOW_RUN),
  cancelWorkflowRun: () => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_WORKFLOW_RUN),
  resolveManualIntervention: (confirmed: boolean, note?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESOLVE_MANUAL_INTERVENTION, confirmed, note),
  getActiveExecution: () => ipcRenderer.invoke(IPC_CHANNELS.GET_ACTIVE_EXECUTION),
  listExecutionHistory: (workflowId?: string) => ipcRenderer.invoke(IPC_CHANNELS.LIST_EXECUTION_HISTORY, workflowId),
  getExecutionDetail: (runId: string) => ipcRenderer.invoke(IPC_CHANNELS.GET_EXECUTION_DETAIL, runId),
  deleteExecutionRun: (runId: string) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_EXECUTION_RUN, runId),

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
  onTransferProgress: (cb) => subscribe<TransferProgressEvent>(IPC_CHANNELS.EVENT_TRANSFER_PROGRESS, cb),
  onDiagnosticEvent: (cb) => subscribe<DetectedDiagnosticEvent>(IPC_CHANNELS.EVENT_DIAGNOSTIC_EVENT, cb),
  onCrashDetected: (cb) => subscribe<CrashAnrRecord>(IPC_CHANNELS.EVENT_CRASH_DETECTED, cb),
  onSessionUpdated: (cb) => subscribe<DiagnosticSessionSummary | null>(IPC_CHANNELS.EVENT_SESSION_UPDATED, cb),
  onIosSyslogBatch: (cb) => subscribe<LogcatBatchEvent>(IPC_CHANNELS.EVENT_IOS_SYSLOG_BATCH, cb),
  onIosSyslogStatus: (cb) => subscribe<LogcatStatusEvent>(IPC_CHANNELS.EVENT_IOS_SYSLOG_STATUS, cb),
  onCarPlayStateUpdated: (cb) => subscribe<CarPlayStateSnapshot>(IPC_CHANNELS.EVENT_CARPLAY_STATE, cb),
  onCarPlaySignal: (cb) => subscribe<CarPlayLifecycleSignal>(IPC_CHANNELS.EVENT_CARPLAY_SIGNAL, cb),
  onExecutionUpdated: (cb) => subscribe<WorkflowExecutionState | null>(IPC_CHANNELS.EVENT_EXECUTION_UPDATED, cb)
};

contextBridge.exposeInMainWorld('autolab', api);
