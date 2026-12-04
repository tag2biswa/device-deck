import type { ActionResult, AdbStatusInfo, ManagedDevice, ShellCommandResult } from '../../../shared/types/device';
import type { AdbService } from '../adb/adbService';
import type { AndroidDeviceService } from './androidDeviceService';

export class AndroidDeviceManager {
  private readonly adb: AdbService;
  private readonly android: AndroidDeviceService;

  constructor(adb: AdbService, android: AndroidDeviceService) {
    this.adb = adb;
    this.android = android;
  }

  detectAdb(): Promise<AdbStatusInfo> {
    return this.adb.detectAdb();
  }

  startServer(): Promise<ActionResult> {
    return this.adb.startServer();
  }

  restartServer(): Promise<ActionResult> {
    return this.adb.restartServer();
  }

  discoverDevices(): Promise<ManagedDevice[]> {
    return this.android.discoverDevices();
  }

  connectWifi(hostPort: string): Promise<ActionResult> {
    return this.adb.connectWifi(hostPort);
  }

  pairWifi(hostPort: string, code: string): Promise<ActionResult> {
    return this.adb.pairWifi(hostPort, code);
  }

  disconnectWifi(hostPort: string): Promise<ActionResult> {
    return this.adb.disconnectWifi(hostPort);
  }

  reconnectDevice(serial: string): Promise<ActionResult> {
    return this.adb.reconnectDevice(serial);
  }

  executeConsoleCommand(serial: string, command: string): Promise<ShellCommandResult> {
    return this.adb.executeConsoleCommand(serial, command);
  }
}
