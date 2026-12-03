import type { NavSectionId } from '../types/device';

export interface NavSectionMeta {
  id: NavSectionId;
  label: string;
  phase: 1 | 2;
  description: string;
}

export const NAV_SECTIONS: NavSectionMeta[] = [
  { id: 'dashboard', label: 'Dashboard', phase: 1, description: 'Bench status, active devices & recent events' },
  { id: 'workspace', label: 'Device Workspace', phase: 1, description: 'Side-by-side Android HU & iPhone workspace' },
  { id: 'devices', label: 'Device Manager', phase: 1, description: 'USB & Wi-Fi discovery and diagnostics' },
  { id: 'files', label: 'File Explorer', phase: 2, description: 'Planned in Phase 2 — ADB file push/pull browser' },
  { id: 'apps', label: 'Application Manager', phase: 2, description: 'Planned in Phase 2 — APK & IPA lifecycle' },
  { id: 'logs', label: 'Logcat & Diagnostics', phase: 1, description: 'Unified structured logs & device events' },
  { id: 'automation', label: 'Automation Studio', phase: 2, description: 'Planned in Phase 2 — Cross-device workflows' },
  { id: 'reports', label: 'Test Reports', phase: 2, description: 'Planned in Phase 2 — HTML/JSON artifact reports' },
  { id: 'settings', label: 'Settings', phase: 1, description: 'Toolchain status & environment configuration' }
];
