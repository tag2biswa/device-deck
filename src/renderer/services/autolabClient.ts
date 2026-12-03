import type { AutolabDesktopApi } from '../../shared/types/device';

export function getAutolabApi(): AutolabDesktopApi {
  if (!window.autolab) {
    throw new Error('AutoLab Electron IPC bridge is unavailable. Launch the application via Electron (`npm run start`).');
  }
  return window.autolab;
}

export function hasAutolabBridge(): boolean {
  return Boolean(window.autolab);
}
