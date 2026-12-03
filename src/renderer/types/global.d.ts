import type { AutolabDesktopApi } from '../../shared/types/device';

declare global {
  interface Window {
    autolab?: AutolabDesktopApi;
  }
}

export {};
