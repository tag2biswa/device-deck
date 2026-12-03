export type Platform = 'android' | 'ios';

export interface Device {
  id: string;
  serial?: string;
  udid?: string;
  avdName?: string;
  platform: Platform;
  kind: 'emulator' | 'simulator' | 'usb' | 'wireless' | 'physical' | 'error';
  name: string;
  status: 'online' | 'offline' | 'unauthorized' | 'error';
  state: string;
  model?: string;
  manufacturer?: string;
  osVersion?: string;
  sdkVersion?: string;
  abi?: string;
  resolution?: string;
  batteryLevel?: number | null;
  batteryCharging?: boolean;
  ipAddress?: string | null;
}

export interface Capabilities {
  android: {
    adb: boolean;
    adbPath: string | null;
    emulator: boolean;
    emulatorPath: string | null;
  };
  ios: {
    xcrun: boolean;
    simctl: boolean;
    devicectl: boolean;
    idb: boolean;
    pymobiledevice3: boolean;
  };
  host: {
    platform: string;
    arch: string;
    node: string;
  };
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'directory' | 'file' | 'symlink';
  symlinkTarget?: string | null;
  permissions: string;
  size: number;
  modified: string;
}

export interface FilePreview {
  kind: 'image' | 'text' | 'too-large';
  filename: string;
  size: number;
  mime?: string;
  dataUrl?: string;
  content?: string;
}

export interface LogEntry {
  timestamp: string;
  pid: string;
  tid: string;
  level: string;
  tag: string;
  message: string;
  raw: string;
}

export interface AppInfo {
  packageName: string;
  displayName?: string;
  apkPath: string | null;
  isSystem: boolean;
}

export interface UiBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface UiNode {
  id: string;
  index?: number;
  text: string;
  resourceId: string;
  className: string;
  packageName: string;
  contentDesc: string;
  clickable: boolean;
  enabled: boolean;
  focusable: boolean;
  focused: boolean;
  scrollable: boolean;
  bounds: UiBounds | null;
  boundsRaw: string;
  children: UiNode[];
}
