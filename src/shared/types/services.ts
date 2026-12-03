import type {
  ActionResult,
  AdbStatusInfo,
  DiagnosticLogEntry,
  EnvironmentCapabilities,
  IosToolchainStatus,
  ManagedDevice,
  ScreenCaptureResult
} from './device';

export interface AndroidDeviceService {
  detectAdb(): Promise<AdbStatusInfo>;
  discoverDevices(): Promise<ManagedDevice[]>;
  connectWifi(hostPort: string): Promise<ActionResult>;
  disconnectWifi(hostPort: string): Promise<ActionResult>;
}

export interface IOSDeviceService {
  detectToolchain(): Promise<IosToolchainStatus>;
  discoverDevices(): Promise<ManagedDevice[]>;
}

export interface DeviceManagerService {
  refreshAll(): Promise<ManagedDevice[]>;
  getDevices(): ManagedDevice[];
  getDeviceById(deviceId: string): ManagedDevice | undefined;
  startMonitoring(intervalMs?: number): void;
  stopMonitoring(): void;
  getEnvironmentCapabilities(): Promise<EnvironmentCapabilities>;
}

export interface ScreenCaptureService {
  captureScreenshot(deviceId: string): Promise<ScreenCaptureResult>;
}

export interface FileTransferService {
  isSupported(deviceId: string): Promise<boolean>;
  listDirectory(deviceId: string, remotePath: string): Promise<Array<{ name: string; path: string; isDirectory: boolean; sizeBytes: number }>>;
}

export interface LogCollectionService {
  getRecentLogs(limit?: number): DiagnosticLogEntry[];
  clearLogs(): void;
  appendSystemLog(level: DiagnosticLogEntry['level'], tag: string, message: string, deviceId?: string): DiagnosticLogEntry;
}
