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
import { DeviceRegistry } from './services/device/deviceRegistry';
import { CrashAnrAnalyzer } from './services/diagnostics/crashAnrAnalyzer';
import { DiagnosticSessionService } from './services/diagnostics/diagnosticSessionService';
import { DiagnosticStorageService } from './services/diagnostics/diagnosticStorageService';
import { EventDetectionEngine } from './services/diagnostics/eventDetectionEngine';
import { SessionComparisonService } from './services/diagnostics/sessionComparisonService';
import { IOSDeviceService } from './services/ios/iosDeviceService';
import { StructuredLogger } from './services/logging/structuredLogger';
import { ScrcpyService } from './services/scrcpy/scrcpyService';

const logger = new StructuredLogger(1000);
const adb = new AdbService(logger);
const android = new AndroidDeviceService(logger);
const deviceManager = new AndroidDeviceManager(adb, android);
const ios = new IOSDeviceService();
const scrcpy = new ScrcpyService(logger);
const screen = new AndroidScreenService(android, scrcpy);
const files = new AndroidFileService(adb, logger);
const apps = new AndroidAppService(adb, logger);
const logcat = new AndroidLogcatService(adb, logger);
const diagnostics = new AndroidDiagnosticsService(adb);
const registry = new DeviceRegistry({ android, ios, scrcpy, logger });

// Phase 3 Diagnostics, Events, Sessions & Comparison
const storage = new DiagnosticStorageService();
const settings = storage.getSettings();
logcat.setMaxMemoryLogs(settings.maxMemoryLogs);

const detector = new EventDetectionEngine(storage.listCustomEventRules());
const crashes = new CrashAnrAnalyzer();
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

logcat.on('batch', (batch) => {
  sessions.recordLogBatch(batch.deviceId, batch.entries);
});

registry.on('lifecycle', (ev) => {
  sessions.recordDeviceLifecycle(ev);
  if (ev.platform === 'android' && ev.kind === 'disconnected') {
    const serial = ev.deviceId.replace(/^android:/, '');
    void scrcpy.stopMirror(serial, 'disconnected');
    logcat.stopLogcat(serial);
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
  logger
});

const lifecycle = new AppLifecycle(registry, scrcpy, logcat, logger, sessions, storage);
lifecycle.init();
