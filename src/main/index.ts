import { registerIpcHandlers } from './ipc/registerHandlers';
import { AppLifecycle } from './lifecycle/appLifecycle';
import { AdbService } from './services/adb/adbService';
import { AndroidAppService } from './services/android/androidAppService';
import { AndroidDeviceManager } from './services/android/androidDeviceManager';
import { AndroidDeviceService } from './services/android/androidDeviceService';
import { AndroidDiagnosticsService } from './services/android/androidDiagnosticsService';
import { AndroidFileService } from './services/android/androidFileService';
import { AndroidLogcatService } from './services/android/androidLogcatService';
import { AndroidScreenService } from './services/android/androidScreenService';
import { AssertionEngine } from './services/automation/assertionEngine';
import { AutomationEngine } from './services/automation/automationEngine';
import { AutomationStorageService } from './services/automation/automationStorage';
import { DeviceActionDispatcher } from './services/automation/deviceActionDispatcher';
import { EvidenceCollector } from './services/automation/evidenceCollector';
import { ManualInterventionService } from './services/automation/executionHelpers';
import { WorkflowParser } from './services/automation/workflowParser';
import { CarPlayScenarioService } from './services/carplay/carplayScenarioService';
import { CarPlayService } from './services/carplay/carplayService';
import { DeviceRegistry } from './services/device/deviceRegistry';
import { CrashAnrAnalyzer } from './services/diagnostics/crashAnrAnalyzer';
import { DiagnosticSessionService } from './services/diagnostics/diagnosticSessionService';
import { DiagnosticStorageService } from './services/diagnostics/diagnosticStorageService';
import { EventDetectionEngine } from './services/diagnostics/eventDetectionEngine';
import { SessionComparisonService } from './services/diagnostics/sessionComparisonService';
import { IOSAutomationService } from './services/ios/iosAutomationService';
import { IOSDeviceService } from './services/ios/iosDeviceService';
import { IOSDiagnosticsService } from './services/ios/iosDiagnosticsService';
import { IOSScreenService } from './services/ios/iosScreenService';
import { StructuredLogger } from './services/logging/structuredLogger';
import { ScrcpyService } from './services/scrcpy/scrcpyService';

const logger = new StructuredLogger(1000);
const adb = new AdbService(logger);
const android = new AndroidDeviceService(logger);
const deviceManager = new AndroidDeviceManager(adb, android);
const ios = new IOSDeviceService();
const iosScreen = new IOSScreenService();
const iosDiag = new IOSDiagnosticsService(logger);
const iosAutomation = new IOSAutomationService(logger);
const scrcpy = new ScrcpyService(logger);
const screen = new AndroidScreenService(android, scrcpy);
const files = new AndroidFileService(adb, logger);
const apps = new AndroidAppService(adb, logger);
const logcat = new AndroidLogcatService(adb, logger);
const diagnostics = new AndroidDiagnosticsService(adb);
const registry = new DeviceRegistry({ android, ios, iosScreen, scrcpy, logger });

// Phase 3 & Phase 4 Diagnostics, Events, CarPlay, Sessions & Comparison
const storage = new DiagnosticStorageService();
const settings = storage.getSettings();
logcat.setMaxMemoryLogs(settings.maxMemoryLogs);

const detector = new EventDetectionEngine(storage.listCustomEventRules());
const crashes = new CrashAnrAnalyzer();
const carplay = new CarPlayService(logger, settings.carplayCustomTags);
const sessions = new DiagnosticSessionService({
  storage,
  registry,
  android,
  logcat,
  detector,
  crashes,
  logger
});
const comparison = new SessionComparisonService();
const carplayScenarios = new CarPlayScenarioService({
  registry,
  carplay,
  sessions,
  iosDiag
});

// Phase 5 Cross-Device Automation Engine
const automationStorage = new AutomationStorageService();
const workflowParser = new WorkflowParser();
const evidenceCollector = new EvidenceCollector();
const manualService = new ManualInterventionService();
const assertionEngine = new AssertionEngine({
  registry,
  deviceManager,
  apps,
  diagnostics,
  logcat,
  carplay,
  iosAutomation
});
const actionDispatcher = new DeviceActionDispatcher({
  registry,
  deviceManager,
  screen,
  files,
  apps,
  logcat,
  diagnostics,
  ios,
  iosScreen,
  iosDiag,
  iosAutomation,
  carplay,
  sessions,
  evidenceCollector,
  manualService
});
const automationEngine = new AutomationEngine({
  storage: automationStorage,
  registry,
  dispatcher: actionDispatcher,
  assertions: assertionEngine,
  evidenceCollector,
  manualService,
  carplay,
  logger
});

logcat.on('batch', (batch) => {
  sessions.recordLogBatch(batch.deviceId, batch.entries);
  carplay.processLogBatch(batch.deviceId, batch.entries);
});

iosDiag.on('batch', (batch: { deviceId: string; entries: import('../shared/types/device').DiagnosticLogEntry[] }) => {
  sessions.recordLogBatch(batch.deviceId, batch.entries);
  carplay.processLogBatch(batch.deviceId, batch.entries);
});

carplay.on('signal', (sig) => {
  sessions.recordCarPlaySignal(sig);
});

registry.on('lifecycle', (ev) => {
  sessions.recordDeviceLifecycle(ev);
  carplay.processDeviceLifecycle(ev);
  if (ev.platform === 'android' && ev.kind === 'disconnected') {
    const serial = ev.deviceId.replace(/^android:/, '');
    void scrcpy.stopMirror(serial, 'disconnected');
    logcat.stopLogcat(serial);
  }
  if (ev.platform === 'ios' && ev.kind === 'disconnected') {
    const udid = ev.deviceId.replace(/^ios:/, '');
    iosDiag.stopSyslog(udid);
  }
});

registerIpcHandlers({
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
});

const lifecycle = new AppLifecycle(
  registry,
  scrcpy,
  logcat,
  logger,
  sessions,
  storage,
  iosDiag,
  automationEngine,
  automationStorage
);
lifecycle.init();
