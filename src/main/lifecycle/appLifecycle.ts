import { BrowserWindow, app } from 'electron';
import path from 'node:path';
import type { DeviceRegistry } from '../services/device/deviceRegistry';
import type { StructuredLogger } from '../services/logging/structuredLogger';
import type { ScrcpyService } from '../services/scrcpy/scrcpyService';

export class AppLifecycle {
  private readonly registry: DeviceRegistry;
  private readonly scrcpy: ScrcpyService;
  private readonly logger: StructuredLogger;

  constructor(registry: DeviceRegistry, scrcpy: ScrcpyService, logger: StructuredLogger) {
    this.registry = registry;
    this.scrcpy = scrcpy;
    this.logger = logger;
  }

  private createMainWindow(): BrowserWindow {
    const preloadPath = path.resolve(__dirname, '../preload/index.cjs');
    const win = new BrowserWindow({
      width: 1500,
      height: 940,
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
      this.logger.appendSystemLog('I', 'AppLifecycle', 'AutoLab Workbench shutting down');
    });
  }
}
