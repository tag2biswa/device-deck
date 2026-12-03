import type { AppInfo, Capabilities, Device, FileEntry, FilePreview, UiNode } from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

const enc = (id: string) => encodeURIComponent(id);

export const api = {
  getCapabilities: () => requestJson<Capabilities>('/api/capabilities'),
  getDevices: () => requestJson<{ devices: Device[] }>('/api/devices'),

  connectWireless: (hostPort: string) =>
    requestJson<{ output: string }>('/api/android/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostPort })
    }),

  pairWireless: (hostPort: string, code: string) =>
    requestJson<{ output: string }>('/api/android/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostPort, code })
    }),

  startDevice: (id: string, opts?: { coldBoot?: boolean }) =>
    requestJson<{ started?: boolean; booted?: boolean }>(`/api/devices/${enc(id)}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts || {})
    }),

  stopDevice: (id: string) =>
    requestJson<{ stopped?: boolean; shutdown?: boolean }>(`/api/devices/${enc(id)}/stop`, {
      method: 'POST'
    }),

  sendInput: (id: string, payload: Record<string, unknown>) =>
    requestJson<{ ok: boolean }>(`/api/devices/${enc(id)}/input`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),

  listFiles: (id: string, path: string) =>
    requestJson<{ path: string; entries: FileEntry[] }>(
      `/api/devices/${enc(id)}/files?path=${encodeURIComponent(path)}`
    ),

  pushFiles: async (id: string, dir: string, files: FileList | File[]) => {
    const form = new FormData();
    form.append('dir', dir);
    Array.from(files).forEach((f) => form.append('files', f));
    return requestJson<{ pushed: Array<{ path: string; output: string }> }>(
      `/api/devices/${enc(id)}/files/push`,
      { method: 'POST', body: form }
    );
  },

  getPullUrl: (id: string, path: string) =>
    `/api/devices/${enc(id)}/files/pull?path=${encodeURIComponent(path)}`,

  previewFile: (id: string, path: string) =>
    requestJson<FilePreview>(`/api/devices/${enc(id)}/files/preview?path=${encodeURIComponent(path)}`),

  mkdir: (id: string, path: string) =>
    requestJson<{ path: string }>(`/api/devices/${enc(id)}/files/mkdir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path })
    }),

  renameFile: (id: string, from: string, to: string) =>
    requestJson<{ from: string; to: string }>(`/api/devices/${enc(id)}/files/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to })
    }),

  deleteFile: (id: string, path: string) =>
    requestJson<{ deleted: string }>(
      `/api/devices/${enc(id)}/files?path=${encodeURIComponent(path)}`,
      { method: 'DELETE' }
    ),

  listApps: (id: string, includeSystem = false) =>
    requestJson<{ apps: AppInfo[] }>(`/api/devices/${enc(id)}/apps?system=${includeSystem}`),

  installApp: async (id: string, file: File) => {
    const form = new FormData();
    form.append('package', file);
    return requestJson<{ output: string }>(`/api/devices/${enc(id)}/apps/install`, {
      method: 'POST',
      body: form
    });
  },

  appAction: (id: string, pkg: string, action: 'launch' | 'force-stop' | 'clear-data' | 'uninstall' | 'info') =>
    requestJson<{ ok?: boolean; output?: string }>(`/api/devices/${enc(id)}/apps/${encodeURIComponent(pkg)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    }),

  inspectUi: (id: string) => requestJson<{ xml: string; tree: UiNode | null }>(`/api/devices/${enc(id)}/ui`),

  applyDebugToggle: (id: string, toggle: string, value: unknown) =>
    requestJson<{ toggle: string; value: unknown }>(`/api/devices/${enc(id)}/debug`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toggle, value })
    }),

  runShell: (id: string, command: string) =>
    requestJson<{ stdout: string; stderr: string }>(`/api/devices/${enc(id)}/shell`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command })
    })
};
