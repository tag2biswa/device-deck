import type {
  AppInfo,
  BluetoothStatus,
  Capabilities,
  Device,
  DiagnosticEvent,
  FileEntry,
  FilePreview,
  LogFilter,
  TestRun,
  TransferRecord,
  UiNode,
  WorkbenchSettings,
  Workflow
} from './types';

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
  getSettings: () => requestJson<{ settings: WorkbenchSettings }>('/api/settings'),
  updateSettings: (patch: Partial<WorkbenchSettings>) =>
    requestJson<{ settings: WorkbenchSettings }>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    }),

  getDevices: () => requestJson<{ devices: Device[]; simulatedMode: boolean }>('/api/devices'),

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

  pairIos: (udid: string) =>
    requestJson<{ output: string }>(`/api/ios/${enc(udid)}/pair`, { method: 'POST' }),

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

  getScreenshotUrl: (id: string) => `/api/devices/${enc(id)}/screenshot?t=${Date.now()}`,

  startScrcpy: (id: string, opts?: { maxSize?: number; bitRate?: string; maxFps?: number }) =>
    requestJson<{ running: boolean; pid?: number }>(`/api/devices/${enc(id)}/scrcpy/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts || {})
    }),

  stopScrcpy: (id: string) =>
    requestJson<{ running: boolean }>(`/api/devices/${enc(id)}/scrcpy/stop`, { method: 'POST' }),

  startRecording: (id: string, opts?: { bitRate?: string }) =>
    requestJson<{ recording: boolean; mode: string; filename: string }>(`/api/devices/${enc(id)}/record/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts || {})
    }),

  stopRecording: (id: string) =>
    requestJson<{ recording: boolean; filename: string; sizeBytes: number; downloadUrl: string }>(
      `/api/devices/${enc(id)}/record/stop`,
      { method: 'POST' }
    ),

  getBluetoothStatus: (id: string) => requestJson<BluetoothStatus>(`/api/devices/${enc(id)}/bluetooth`),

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

  getTransfers: (limit = 80) => requestJson<{ transfers: TransferRecord[] }>(`/api/transfers?limit=${limit}`),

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
    }),

  getLogFilters: () => requestJson<{ filters: LogFilter[] }>('/api/log-filters'),
  saveLogFilter: (filter: Partial<LogFilter>) =>
    requestJson<{ filter: LogFilter }>('/api/log-filters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(filter)
    }),
  deleteLogFilter: (id: string) => requestJson<{ deleted: string }>(`/api/log-filters/${enc(id)}`, { method: 'DELETE' }),

  getDiagnosticEvents: (limit = 200) => requestJson<{ events: DiagnosticEvent[] }>(`/api/diagnostics/events?limit=${limit}`),

  getWorkflows: () => requestJson<{ workflows: Workflow[] }>('/api/workflows'),
  saveWorkflow: (wf: Partial<Workflow>) =>
    requestJson<{ workflow: Workflow }>('/api/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(wf)
    }),
  deleteWorkflow: (id: string) => requestJson<{ deleted: string }>(`/api/workflows/${enc(id)}`, { method: 'DELETE' }),

  startRun: (payload: { workflowId?: string; workflowInline?: Workflow; androidId?: string | null; iosId?: string | null; parameters?: Record<string, unknown> }) =>
    requestJson<{ runId: string; status: string; startedAt: string }>('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  resolveManualGate: (runId: string, approved: boolean, note = '') =>
    requestJson<{ ok: boolean }>(`/api/runs/${enc(runId)}/gate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved, note })
    }),
  abortRun: (runId: string) => requestJson<{ aborted: boolean }>(`/api/runs/${enc(runId)}/abort`, { method: 'POST' }),
  getRuns: (limit = 50) => requestJson<{ runs: TestRun[] }>(`/api/runs?limit=${limit}`),
  getRunDetail: (runId: string) => requestJson<{ run: TestRun }>(`/api/runs/${enc(runId)}`),
  getArtifactUrl: (runId: string, filePath: string) => {
    const base = filePath.split('/').pop() || filePath;
    return `/api/runs/${enc(runId)}/artifact?file=${encodeURIComponent(base)}`;
  }
};
