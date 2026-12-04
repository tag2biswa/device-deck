import { BrowserWindow, app } from 'electron';
import path from 'node:path';
import type { AndroidLogcatService } from '../services/android/androidLogcatService';
import type { DeviceRegistry } from '../services/device/deviceRegistry';
import type { AutomationEngine } from '../services/automation/automationEngine';
import type { AutomationStorageService } from '../services/automation/automationStorage';
import type { DiagnosticSessionService } from '../services/diagnostics/diagnosticSessionService';
import type { DiagnosticStorageService } from '../services/diagnostics/diagnosticStorageService';
import type { IOSDiagnosticsService } from '../services/ios/iosDiagnosticsService';
import type { StructuredLogger } from '../services/logging/structuredLogger';
import type { ScrcpyService } from '../services/scrcpy/scrcpyService';

export class AppLifecycle {
  private readonly registry: DeviceRegistry;
  private readonly scrcpy: ScrcpyService;
  private readonly logcat: AndroidLogcatService;
  private readonly logger: StructuredLogger;
  private readonly sessions?: DiagnosticSessionService;
  private readonly storage?: DiagnosticStorageService;
  private readonly iosDiag?: IOSDiagnosticsService;
  private readonly automationEngine?: AutomationEngine;
  private readonly automationStorage?: AutomationStorageService;

  constructor(
    registry: DeviceRegistry,
    scrcpy: ScrcpyService,
    logcat: AndroidLogcatService,
    logger: StructuredLogger,
    sessions?: DiagnosticSessionService,
    storage?: DiagnosticStorageService,
    iosDiag?: IOSDiagnosticsService,
    automationEngine?: AutomationEngine,
    automationStorage?: AutomationStorageService
  ) {
    this.registry = registry;
    this.scrcpy = scrcpy;
    this.logcat = logcat;
    this.logger = logger;
    this.sessions = sessions;
    this.storage = storage;
    this.iosDiag = iosDiag;
    this.automationEngine = automationEngine;
    this.automationStorage = automationStorage;
  }

  private createMainWindow(): BrowserWindow {
    const preloadPath = path.resolve(__dirname, '../preload/index.cjs');
    const win = new BrowserWindow({
      width: 1540,
      height: 960,
      minWidth: 1140,
      minHeight: 720,
      title: 'AutoLab Workbench',
      backgroundColor: '#070b12',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    const devUrl = process.env.AUTOLAB_DEV_URL;
    if (devUrl) {
      void win.loadURL(devUrl);
    } else {
      const indexPath = path.resolve(__dirname, '../../dist/renderer/index.html');
      void win.loadFile(indexPath);
    }

    return win;
  }

  init(): void {
    void app.whenReady().then(() => {
      this.logger.appendSystemLog('I', 'AppLifecycle', 'AutoLab Workbench main process ready');
      this.createMainWindow();
      this.registry.startMonitoring(4000);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          this.createMainWindow();
        }
      });
    });

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') {
        app.quit();
      }
    });

    app.on('will-quit', () => {
      this.registry.stopMonitoring();
      this.scrcpy.cleanupAll();
      this.logcat.cleanupAll();
      this.iosDiag?.cleanupAll();
      this.automationEngine?.cancel('Application exiting');
      this.sessions?.stopSession();
      this.storage?.close();
      this.automationStorage?.close();
      this.logger.appendSystemLog('I', 'AppLifecycle', 'AutoLab Workbench shutting down');
    });
  }
}
