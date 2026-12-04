import { BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import { BUILTIN_EVENT_RULES } from '../../shared/diagnostics/logProfiles';
import type {
  AndroidAppAction,
  AndroidInputPayload,
  ConnectWifiRequest,
  ScrcpyMirrorOptions
} from '../../shared/types/device';
import type {
  DiagnosticSettingsConfig,
  EventDetectionRule,
  LogFilterConfig,
  SessionComparisonResult,
  StartLogcatOptions
} from '../../shared/types/diagnostics';
import type {
  CarPlayConnectionState,
  CarPlayScenarioId,
  IosAutomationActionRequest
} from '../../shared/types/iosCarplay';
import type { TestSuite, WorkflowDefinition } from '../../shared/types/automation';
import type { AdbService } from '../services/adb/adbService';
import type { AndroidAppService } from '../services/android/androidAppService';
import type { AndroidDeviceManager } from '../services/android/androidDeviceManager';
import type { AndroidDiagnosticsService } from '../services/android/androidDiagnosticsService';
import type { AndroidFileService } from '../services/android/androidFileService';
import type { AndroidLogcatService } from '../services/android/androidLogcatService';
import type { AndroidScreenService } from '../services/android/androidScreenService';
import type { AutomationEngine } from '../services/automation/automationEngine';
import type { AutomationStorageService } from '../services/automation/automationStorage';
import type { EvidenceCollector } from '../services/automation/evidenceCollector';
import type { WorkflowParser } from '../services/automation/workflowParser';
import type { CarPlayScenarioService } from '../services/carplay/carplayScenarioService';
import type { CarPlayService } from '../services/carplay/carplayService';
import type { DeviceRegistry } from '../services/device/deviceRegistry';
import type { CrashAnrAnalyzer } from '../services/diagnostics/crashAnrAnalyzer';
import type { DiagnosticSessionService } from '../services/diagnostics/diagnosticSessionService';
import type { DiagnosticStorageService } from '../services/diagnostics/diagnosticStorageService';
import type { EventDetectionEngine } from '../services/diagnostics/eventDetectionEngine';
import type { SessionComparisonService } from '../services/diagnostics/sessionComparisonService';
import type { IOSAutomationService } from '../services/ios/iosAutomationService';
import type { IOSDeviceService } from '../services/ios/iosDeviceService';
import type { IOSDiagnosticsService } from '../services/ios/iosDiagnosticsService';
import type { IOSScreenService } from '../services/ios/iosScreenService';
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

function resolveIosUdid(registry: DeviceRegistry, deviceId: string): string {
  const dev = registry.getDeviceById(deviceId);
  if (dev && dev.platform === 'ios') {
    return dev.serial;
  }
  if (deviceId.startsWith('ios:')) {
    return deviceId.slice('ios:'.length);
  }
  throw new Error(`iOS device not found: ${deviceId}`);
}

export function registerIpcHandlers(deps: {
  registry: DeviceRegistry;
  deviceManager: AndroidDeviceManager;
  adb: AdbService;
  scrcpy: ScrcpyService;
  screen: AndroidScreenService;
  files: AndroidFileService;
  apps: AndroidAppService;
  logcat: AndroidLogcatService;
  diagnostics: AndroidDiagnosticsService;
  storage: DiagnosticStorageService;
  detector: EventDetectionEngine;
  crashes: CrashAnrAnalyzer;
  sessions: DiagnosticSessionService;
  comparison: SessionComparisonService;
  ios: IOSDeviceService;
  iosScreen: IOSScreenService;
  iosDiag: IOSDiagnosticsService;
  iosAutomation: IOSAutomationService;
  carplay: CarPlayService;
  carplayScenarios: CarPlayScenarioService;
  automationStorage: AutomationStorageService;
  automationEngine: AutomationEngine;
  workflowParser: WorkflowParser;
  evidenceCollector: EvidenceCollector;
  logger: StructuredLogger;
}): void {
  const {
    registry,
    deviceManager,
    adb,
    scrcpy,
    screen,
    files,
    apps,
    logcat,
    diagnostics,
    storage,
    detector,
    crashes,
    sessions,
    comparison,
    ios,
    iosScreen,
    iosDiag,
    iosAutomation,
    carplay,
    carplayScenarios,
    automationStorage,
    automationEngine,
    workflowParser,
    evidenceCollector,
    logger
  } = deps;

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
  ipcMain.handle(IPC_CHANNELS.START_LOGCAT, (_event, deviceId: string, options?: StartLogcatOptions) =>
    logcat.startLogcat(resolveAndroidSerial(registry, deviceId), options)
  );

  ipcMain.handle(IPC_CHANNELS.STOP_LOGCAT, (_event, deviceId: string) =>
    logcat.stopLogcat(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.CLEAR_DEVICE_LOGCAT, (_event, deviceId: string) =>
    logcat.clearDeviceLogcat(resolveAndroidSerial(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.GET_LOGCAT_SNAPSHOT, (_event, deviceId?: string) => logcat.getMemoryLogs(deviceId));

  ipcMain.handle(IPC_CHANNELS.CLEAR_MEMORY_LOGCAT, (_event, deviceId?: string) => {
    logcat.clearMemoryLogs(deviceId);
  });

  // Saved Log Filters
  ipcMain.handle(IPC_CHANNELS.LIST_LOG_FILTERS, () => storage.listFilters());
  ipcMain.handle(IPC_CHANNELS.SAVE_LOG_FILTER, (_event, filter: LogFilterConfig) => storage.saveFilter(filter));
  ipcMain.handle(IPC_CHANNELS.DELETE_LOG_FILTER, (_event, filterId: string) => storage.deleteFilter(filterId));

  // Event Detection Engine
  ipcMain.handle(IPC_CHANNELS.LIST_DETECTED_EVENTS, (_event, sessionId?: string) =>
    sessionId ? storage.listDetectedEvents(sessionId) : detector.getRecentEvents(800)
  );
  ipcMain.handle(IPC_CHANNELS.CLEAR_DETECTED_EVENTS, () => {
    detector.clearEvents();
  });
  ipcMain.handle(IPC_CHANNELS.LIST_EVENT_RULES, () => detector.getRules());
  ipcMain.handle(IPC_CHANNELS.SAVE_EVENT_RULE, (_event, rule: EventDetectionRule) => {
    storage.saveCustomEventRule(rule);
    detector.setRules([...BUILTIN_EVENT_RULES, ...storage.listCustomEventRules()]);
    return detector.getRules();
  });
  ipcMain.handle(IPC_CHANNELS.DELETE_EVENT_RULE, (_event, ruleId: string) => {
    storage.deleteCustomEventRule(ruleId);
    detector.setRules([...BUILTIN_EVENT_RULES, ...storage.listCustomEventRules()]);
    return detector.getRules();
  });

  // Diagnostic Sessions & Timeline
  ipcMain.handle(
    IPC_CHANNELS.START_DIAGNOSTIC_SESSION,
    (_event, deviceId: string, name: string, notes?: string) => sessions.startSession(deviceId, name, notes)
  );
  ipcMain.handle(IPC_CHANNELS.PAUSE_DIAGNOSTIC_SESSION, () => sessions.pauseSession());
  ipcMain.handle(IPC_CHANNELS.RESUME_DIAGNOSTIC_SESSION, () => sessions.resumeSession());
  ipcMain.handle(IPC_CHANNELS.STOP_DIAGNOSTIC_SESSION, () => sessions.stopSession());
  ipcMain.handle(IPC_CHANNELS.LIST_DIAGNOSTIC_SESSIONS, (_event, query?: string) => sessions.listSessions(query));
  ipcMain.handle(IPC_CHANNELS.GET_DIAGNOSTIC_SESSION, (_event, sessionId: string) =>
    sessions.getSessionDetail(sessionId)
  );
  ipcMain.handle(IPC_CHANNELS.DELETE_DIAGNOSTIC_SESSION, (_event, sessionId: string) =>
    sessions.deleteSession(sessionId)
  );
  ipcMain.handle(IPC_CHANNELS.ATTACH_SESSION_SCREENSHOT, (_event, deviceId: string, caption?: string) =>
    sessions.attachScreenshot(deviceId, caption)
  );
  ipcMain.handle(
    IPC_CHANNELS.ADD_SESSION_ANNOTATION,
    (
      _event,
      input: {
        sessionId?: string;
        deviceId?: string;
        title: string;
        note: string;
        bookmarked?: boolean;
        linkedEventId?: string;
        linkedLogId?: string;
        timestamp?: string;
      }
    ) => sessions.addAnnotation(input)
  );
  ipcMain.handle(IPC_CHANNELS.TOGGLE_ANNOTATION_BOOKMARK, (_event, annotationId: string) =>
    storage.toggleAnnotationBookmark(annotationId)
  );
  ipcMain.handle(IPC_CHANNELS.EXPORT_DIAGNOSTIC_SESSION, async (_event, sessionId: string) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, {
      title: 'Choose Directory to Export Diagnostic Bundle',
      properties: ['openDirectory', 'createDirectory']
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { ok: false, message: 'Session bundle export cancelled.' };
    }
    const targetDir = path.join(picked.filePaths[0], `autolab-${sessionId}`);
    return sessions.exportSessionBundleToDirectory(sessionId, targetDir);
  });
  ipcMain.handle(IPC_CHANNELS.GET_DIAGNOSTIC_TIMELINE, (_event, sessionId?: string) =>
    sessions.buildTimeline(sessionId)
  );

  // Crash & ANR Analyzer + Tombstones
  ipcMain.handle(IPC_CHANNELS.LIST_CRASH_RECORDS, (_event, sessionId?: string) =>
    sessionId ? storage.listCrashRecords(sessionId) : crashes.getRecords()
  );
  ipcMain.handle(IPC_CHANNELS.IMPORT_TOMBSTONE_FILE, async (_event, deviceId?: string, sessionId?: string) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, {
      title: 'Import Android Tombstone File(s)',
      properties: ['openFile', 'multiSelections']
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { importedCount: 0, records: [], message: 'Tombstone import cancelled.' };
    }
    const imported = picked.filePaths.map((fp) => {
      const raw = fs.readFileSync(fp, 'utf8');
      const rec = crashes.parseTombstoneText(raw, fp, deviceId ?? 'imported', sessionId);
      if (sessionId) storage.upsertCrashRecord({ ...rec, sessionId });
      return rec;
    });
    return {
      importedCount: imported.length,
      records: imported,
      message: `Imported ${imported.length} tombstone file(s).`
    };
  });
  ipcMain.handle(IPC_CHANNELS.PULL_TOMBSTONES_FROM_DEVICE, async (_event, deviceId: string, sessionId?: string) => {
    const serial = resolveAndroidSerial(registry, deviceId);
    try {
      const listing = await adb.runShellArgs(serial, ['ls', '-1t', '/data/tombstones'], 6000);
      const filesList = listing
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith('tombstone_'))
        .slice(0, 3);
      if (filesList.length === 0) {
        return {
          importedCount: 0,
          records: [],
          message: 'No tombstone files found or /data/tombstones is restricted on this production build.'
        };
      }
      const imported = [];
      for (const name of filesList) {
        try {
          const content = await adb.runShellArgs(serial, ['head', '-n', '180', `/data/tombstones/${name}`], 8000);
          if (!content.trim() || /permission denied/i.test(content)) continue;
          const rec = crashes.parseTombstoneText(content, `/data/tombstones/${name}`, deviceId, sessionId);
          if (sessionId) storage.upsertCrashRecord({ ...rec, sessionId });
          imported.push(rec);
        } catch {
          // ignore restricted entry
        }
      }
      return {
        importedCount: imported.length,
        records: imported,
        message:
          imported.length > 0
            ? `Imported ${imported.length} tombstone(s) from ${serial}.`
            : 'Tombstones were not readable on this device build (/data/tombstones restricted).'
      };
    } catch {
      return {
        importedCount: 0,
        records: [],
        message: '/data/tombstones is not accessible on non-rooted/production builds. Export a bugreport or import a tombstone file locally.'
      };
    }
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_CRASH_RECORD, async (_event, crashId: string) => {
    const rec = crashes.getRecordById(crashId);
    if (!rec) return { ok: false, message: 'Crash record not found.' };
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: `crash-${rec.id}.txt`
    });
    if (picked.canceled || !picked.filePath) return { ok: false, message: 'Export cancelled.' };
    fs.writeFileSync(picked.filePath, crashes.formatCrashReport(rec), 'utf8');
    return { ok: true, message: `Exported ${path.basename(picked.filePath)}`, outputPath: picked.filePath };
  });

  // Session & Log Comparison
  ipcMain.handle(IPC_CHANNELS.COMPARE_DIAGNOSTIC_SESSIONS, (_event, baselineId: string, targetId: string) => {
    const a = sessions.getSessionDetail(baselineId);
    const b = sessions.getSessionDetail(targetId);
    if (!a || !b) throw new Error('Both baseline and target sessions must exist to compare.');
    return comparison.compareDatasets(
      { id: a.id, name: a.name, logs: a.logs, events: a.events },
      { id: b.id, name: b.name, logs: b.logs, events: b.events }
    );
  });
  ipcMain.handle(IPC_CHANNELS.COMPARE_LOG_FILES, async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const pickedA = await dialog.showOpenDialog(win, {
      title: 'Select Baseline (A) Log File (.log, .txt, .ndjson)',
      properties: ['openFile']
    });
    if (pickedA.canceled || pickedA.filePaths.length === 0) return null;
    const pickedB = await dialog.showOpenDialog(win, {
      title: 'Select Target (B) Log File (.log, .txt, .ndjson)',
      properties: ['openFile']
    });
    if (pickedB.canceled || pickedB.filePaths.length === 0) return null;
    const dsA = comparison.loadDatasetFromFile(pickedA.filePaths[0]);
    const dsB = comparison.loadDatasetFromFile(pickedB.filePaths[0]);
    return comparison.compareDatasets(dsA, dsB);
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_COMPARISON_REPORT, async (_event, result: SessionComparisonResult) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: `autolab-comparison-${Date.now()}.md`,
      filters: [{ name: 'Markdown Report', extensions: ['md'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, message: 'Export cancelled.' };
    fs.writeFileSync(picked.filePath, comparison.formatMarkdownReport(result), 'utf8');
    return { ok: true, message: `Saved comparison report ${path.basename(picked.filePath)}`, outputPath: picked.filePath };
  });

  // Diagnostic Settings
  ipcMain.handle(IPC_CHANNELS.GET_DIAGNOSTIC_SETTINGS, () => storage.getSettings());
  ipcMain.handle(IPC_CHANNELS.UPDATE_DIAGNOSTIC_SETTINGS, (_event, patch: Partial<DiagnosticSettingsConfig>) => {
    const next = storage.updateSettings(patch);
    logcat.setMaxMemoryLogs(next.maxMemoryLogs);
    carplay.setCustomTags(next.carplayCustomTags);
    return next;
  });

  // Phase 4: iPhone, CarPlay & iOS Automation
  ipcMain.handle(IPC_CHANNELS.PAIR_IOS_DEVICE, async (_event, deviceId: string) => {
    const udid = resolveIosUdid(registry, deviceId);
    const res = await ios.pairDevice(udid);
    await registry.refreshAll();
    return res;
  });
  ipcMain.handle(IPC_CHANNELS.GET_IOS_SCREEN_STATUS, (_event, deviceId: string) => {
    const dev = registry.getDeviceById(deviceId);
    return iosScreen.getVisualizationStatus(deviceId, Boolean(dev?.paired), dev?.connectionType);
  });
  ipcMain.handle(IPC_CHANNELS.SAVE_IOS_SCREENSHOT_AS, (_event, deviceId: string) =>
    iosScreen.saveScreenshotWithDialog(resolveIosUdid(registry, deviceId))
  );
  ipcMain.handle(IPC_CHANNELS.START_IOS_SYSLOG, (_event, deviceId: string) =>
    iosDiag.startSyslog(resolveIosUdid(registry, deviceId))
  );
  ipcMain.handle(IPC_CHANNELS.STOP_IOS_SYSLOG, (_event, deviceId: string) =>
    iosDiag.stopSyslog(resolveIosUdid(registry, deviceId))
  );
  ipcMain.handle(IPC_CHANNELS.PULL_IOS_CRASH_REPORTS, (_event, deviceId: string) =>
    iosDiag.pullCrashReports(resolveIosUdid(registry, deviceId))
  );

  ipcMain.handle(IPC_CHANNELS.GET_CARPLAY_STATE, () => carplay.getSnapshot());
  ipcMain.handle(IPC_CHANNELS.RESET_CARPLAY_STATE, () => carplay.resetState());
  ipcMain.handle(IPC_CHANNELS.SET_CARPLAY_MANUAL_HINT, (_event, state: CarPlayConnectionState, note?: string) =>
    carplay.setManualHint(state, note)
  );
  ipcMain.handle(IPC_CHANNELS.LIST_CARPLAY_SCENARIOS, () => carplayScenarios.listScenarios());
  ipcMain.handle(
    IPC_CHANNELS.RUN_CARPLAY_SCENARIO,
    (_event, scenarioId: CarPlayScenarioId, androidDeviceId?: string, iosDeviceId?: string) =>
      carplayScenarios.runScenario(scenarioId, androidDeviceId, iosDeviceId)
  );

  ipcMain.handle(IPC_CHANNELS.GET_IOS_AUTOMATION_STATUS, (_event, wdaEndpoint?: string, appiumEndpoint?: string) => {
    if (wdaEndpoint || appiumEndpoint) {
      iosAutomation.configureEndpoints(wdaEndpoint ?? 'http://127.0.0.1:8100', appiumEndpoint ?? 'http://127.0.0.1:4723');
      if (wdaEndpoint) iosScreen.setWdaEndpoint(wdaEndpoint);
    }
    return iosAutomation.getStatus();
  });
  ipcMain.handle(
    IPC_CHANNELS.CONFIGURE_IOS_AUTOMATION_ENDPOINTS,
    (_event, wdaEndpoint: string, appiumEndpoint: string) => {
      iosAutomation.configureEndpoints(wdaEndpoint, appiumEndpoint);
      iosScreen.setWdaEndpoint(wdaEndpoint);
      return iosAutomation.getStatus();
    }
  );
  ipcMain.handle(IPC_CHANNELS.EXEC_IOS_AUTOMATION_ACTION, (_event, req: IosAutomationActionRequest) =>
    iosAutomation.executeAction(req)
  );

  // Phase 5: Cross-Device Automation Engine & Studio
  ipcMain.handle(IPC_CHANNELS.LIST_TEST_SUITES, () => automationStorage.listSuites());
  ipcMain.handle(IPC_CHANNELS.SAVE_TEST_SUITE, (_event, suite: TestSuite) => automationStorage.saveSuite(suite));
  ipcMain.handle(IPC_CHANNELS.DELETE_TEST_SUITE, (_event, suiteId: string) => {
    automationStorage.deleteSuite(suiteId);
    return { ok: true, message: `Deleted test suite ${suiteId}` };
  });

  ipcMain.handle(IPC_CHANNELS.LIST_WORKFLOWS, (_event, suiteId?: string, query?: string) =>
    automationStorage.listWorkflows(suiteId, query)
  );
  ipcMain.handle(IPC_CHANNELS.SAVE_WORKFLOW, (_event, workflow: WorkflowDefinition) => {
    const validated = workflowParser.validateDefinition(workflow);
    if (validated.valid && validated.workflow) {
      automationStorage.saveWorkflow(validated.workflow);
    }
    return validated;
  });
  ipcMain.handle(IPC_CHANNELS.DUPLICATE_WORKFLOW, (_event, workflowId: string) =>
    automationStorage.duplicateWorkflow(workflowId)
  );
  ipcMain.handle(IPC_CHANNELS.DELETE_WORKFLOW, (_event, workflowId: string) => {
    automationStorage.deleteWorkflow(workflowId);
    return { ok: true, message: `Deleted workflow ${workflowId}` };
  });
  ipcMain.handle(IPC_CHANNELS.VALIDATE_WORKFLOW, (_event, rawJson: string) =>
    workflowParser.parseAndValidateJson(rawJson)
  );
  ipcMain.handle(IPC_CHANNELS.IMPORT_WORKFLOW_FILE, async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, {
      title: 'Import AutoLab Workflow JSON',
      properties: ['openFile'],
      filters: [{ name: 'Workflow JSON', extensions: ['json'] }]
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { valid: false, errors: ['Import cancelled.'] };
    }
    const raw = fs.readFileSync(picked.filePaths[0], 'utf8');
    const res = workflowParser.parseAndValidateJson(raw);
    if (res.valid && res.workflow) {
      res.workflow.id = `wf-imp-${Date.now()}`;
      res.workflow.isBuiltin = false;
      res.workflow = automationStorage.saveWorkflow(res.workflow);
    }
    return res;
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_WORKFLOW_FILE, async (_event, workflowId: string) => {
    const wf = automationStorage.getWorkflow(workflowId);
    if (!wf) return { ok: false, message: 'Workflow not found.' };
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: `${wf.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.autolab-workflow.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, message: 'Export cancelled.' };
    fs.writeFileSync(picked.filePath, JSON.stringify(wf, null, 2), 'utf8');
    return { ok: true, message: `Exported workflow to ${path.basename(picked.filePath)}`, outputPath: picked.filePath };
  });

  ipcMain.handle(
    IPC_CHANNELS.START_WORKFLOW_RUN,
    (_event, workflowId: string, overrides?: { androidDeviceId?: string; iosDeviceId?: string; variables?: Record<string, string> }) =>
      automationEngine.startWorkflowRun(workflowId, overrides)
  );
  ipcMain.handle(IPC_CHANNELS.PAUSE_WORKFLOW_RUN, () => automationEngine.pause());
  ipcMain.handle(IPC_CHANNELS.RESUME_WORKFLOW_RUN, () => automationEngine.resume());
  ipcMain.handle(IPC_CHANNELS.CANCEL_WORKFLOW_RUN, () => automationEngine.cancel());
  ipcMain.handle(IPC_CHANNELS.RESOLVE_MANUAL_INTERVENTION, (_event, confirmed: boolean, note?: string) =>
    automationEngine.resolveManualIntervention(confirmed, note)
  );
  ipcMain.handle(IPC_CHANNELS.GET_ACTIVE_EXECUTION, () => automationEngine.getActiveExecution());
  ipcMain.handle(IPC_CHANNELS.LIST_EXECUTION_HISTORY, (_event, workflowId?: string) =>
    automationEngine.listExecutionHistory(workflowId)
  );
  ipcMain.handle(IPC_CHANNELS.GET_EXECUTION_DETAIL, (_event, runId: string) =>
    automationEngine.getExecutionDetail(runId)
  );
  ipcMain.handle(IPC_CHANNELS.DELETE_EXECUTION_RUN, (_event, runId: string) => {
    automationStorage.deleteExecutionRun(runId);
    evidenceCollector.removeRunArtifacts(runId);
    return { ok: true, message: `Deleted execution run ${runId}` };
  });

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
  detector.on('detected', (ev) => broadcast(IPC_CHANNELS.EVENT_DIAGNOSTIC_EVENT, ev));
  crashes.on('crash', (cr) => broadcast(IPC_CHANNELS.EVENT_CRASH_DETECTED, cr));
  sessions.on('session-updated', (s) => broadcast(IPC_CHANNELS.EVENT_SESSION_UPDATED, s));
  iosDiag.on('batch', (batch) => broadcast(IPC_CHANNELS.EVENT_IOS_SYSLOG_BATCH, batch));
  iosDiag.on('status', (st) => broadcast(IPC_CHANNELS.EVENT_IOS_SYSLOG_STATUS, st));
  carplay.on('state', (snap) => broadcast(IPC_CHANNELS.EVENT_CARPLAY_STATE, snap));
  carplay.on('signal', (sig) => broadcast(IPC_CHANNELS.EVENT_CARPLAY_SIGNAL, sig));
  automationEngine.on('execution-updated', (execState) => broadcast(IPC_CHANNELS.EVENT_EXECUTION_UPDATED, execState));
}
