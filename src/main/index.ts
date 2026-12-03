import { registerIpcHandlers } from './ipc/registerHandlers';
import { AppLifecycle } from './lifecycle/appLifecycle';
import { AndroidDeviceService } from './services/android/androidDeviceService';
import { DeviceRegistry } from './services/device/deviceRegistry';
import { IOSDeviceService } from './services/ios/iosDeviceService';
import { StructuredLogger } from './services/logging/structuredLogger';
import { ScrcpyService } from './services/scrcpy/scrcpyService';

const logger = new StructuredLogger(1000);
const android = new AndroidDeviceService(logger);
const ios = new IOSDeviceService();
const scrcpy = new ScrcpyService();
const registry = new DeviceRegistry({ android, ios, scrcpy, logger });

registerIpcHandlers({ registry, android, logger });

const lifecycle = new AppLifecycle(registry, logger);
lifecycle.init();
