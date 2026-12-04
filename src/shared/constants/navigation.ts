import type { NavSectionId } from '../types/device';

export interface NavSectionMeta {
  id: NavSectionId;
  label: string;
  phase: 1 | 2 | 3 | 4 | 5;
  description: string;
}

export const NAV_SECTIONS: NavSectionMeta[] = [
  { id: 'dashboard', label: 'Dashboard', phase: 1, description: 'Bench status, active devices & recent events' },
  { id: 'workspace', label: 'Device Workspace', phase: 1, description: 'Side-by-side Android HU & iPhone workspace' },
  { id: 'devices', label: 'Device Manager', phase: 1, description: 'USB & Wi-Fi ADB discovery, server & reconnect controls' },
  { id: 'iphone', label: 'iPhone & CarPlay', phase: 4, description: 'iPhone discovery, syslog, screenshots, CarPlay & XCUITest' },
  { id: 'files', label: 'File Explorer', phase: 2, description: 'Dual-panel local & Android HU file browser' },
  { id: 'apps', label: 'Application Manager', phase: 2, description: 'APK / split APK install, launch, extract & uninstall' },
  {
    id: 'logs',
    label: 'Logcat & Diagnostics',
    phase: 3,
    description: 'Live Log Analyzer, Automotive Events, Timeline, Crashes, Sessions & Comparison'
  },
  {
    id: 'automation',
    label: 'Automation Studio',
    phase: 5,
    description: 'Cross-device workflows, Bluetooth pairing, CarPlay templates & live execution monitor'
  },
  { id: 'reports', label: 'Test Reports', phase: 2, description: 'Planned in Phase 6 — HTML/JSON artifact reports' },
  { id: 'settings', label: 'Settings', phase: 1, description: 'Toolchain status & environment configuration' }
];
