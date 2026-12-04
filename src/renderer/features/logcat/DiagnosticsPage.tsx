import {
  Activity,
  Copy,
  Download,
  Pause,
  Play,
  RefreshCw,
  Save,
  Terminal,
  Trash2
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AndroidDiagnosticsSnapshot,
  DiagnosticLogEntry,
  DiagnosticLogLevel,
  ManagedDevice,
  ShellCommandResult
} from '../../../shared/types/device';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
  systemLogs: DiagnosticLogEntry[];
  onClearSystemLogs: () => void;
}

interface LogPresetFilter {
  id: string;
  name: string;
  query: string;
  regex: boolean;
  builtin?: boolean;
}

const BUILTIN_PRESETS: LogPresetFilter[] = [
  { id: 'bluetooth', name: 'Bluetooth', query: 'Bluetooth|bt_|btif|bta_|BLE|A2DP|HFP|AVRCP', regex: true, builtin: true },
  { id: 'car-service', name: 'Car Service', query: 'CarService|ICar|CarAudio|CarPower|CarInput', regex: true, builtin: true },
  { id: 'automotive', name: 'Android Automotive', query: 'Car|Vehicle|Automotive|EV|HVAC', regex: true, builtin: true },
  { id: 'audio', name: 'Audio', query: 'AudioFlinger|AudioPolicy|CarAudio|AudioTrack|audio_hw', regex: true, builtin: true },
  { id: 'media', name: 'Media', query: 'MediaSession|MediaBrowser|MediaController|MediaCodec', regex: true, builtin: true },
  { id: 'android-auto', name: 'Android Auto', query: 'Gearhead|AndroidAuto|GAL|CarProjection', regex: true, builtin: true },
  { id: 'carplay', name: 'CarPlay integration', query: 'CarPlay|iAP2|Projection|CarLink', regex: true, builtin: true },
  { id: 'gnss', name: 'GNSS / Location', query: 'Gnss|Gps|LocationManager|FusedLocation', regex: true, builtin: true },
  { id: 'connectivity', name: 'Connectivity', query: 'ConnectivityService|WifiStateMachine|NetworkAgent|Telephony', regex: true, builtin: true },
  { id: 'am', name: 'Activity Manager', query: 'ActivityManager|ActivityTaskManager', regex: true, builtin: true },
  { id: 'sys-server', name: 'System Server', query: 'SystemServer|Watchdog|ServiceManager', regex: true, builtin: true },
  { id: 'anr', name: 'ANR', query: 'ANR in|Application Not Responding|Input dispatching timed out', regex: true, builtin: true },
  { id: 'app-crash', name: 'Application Crash', query: 'FATAL EXCEPTION|AndroidRuntime|Process:.*died', regex: true, builtin: true },
  { id: 'native-crash', name: 'Native Crash', query: 'DEBUG\\s*:|tombstone|backtrace:|Fatal signal', regex: true, builtin: true }
];

const DESTRUCTIVE_RE = /\b(rm|rmdir|mkfs|format|dd|reboot|wipe|pm\s+clear|uninstall)\b/i;

const LEVELS: Array<'ALL' | DiagnosticLogLevel> = ['ALL', 'V', 'D', 'I', 'W', 'E', 'F'];

const LEVEL_COLORS: Record<DiagnosticLogLevel, string> = {
  V: 'text-slate-400',
  D: 'text-sky-400',
  I: 'text-emerald-400',
  W: 'text-amber-300',
  E: 'text-rose-400',
  F: 'text-rose-500 font-bold'
};

export function DiagnosticsPage({ androidDevice, systemLogs, onClearSystemLogs }: Props) {
  const [subTab, setSubTab] = useState<'logcat' | 'diagnostics' | 'console'>('logcat');

  // Logcat state
  const [logMode, setLogMode] = useState<'device' | 'workbench'>('device');
  const [streaming, setStreaming] = useState(false);
  const [paused, setPaused] = useState(false);
  const [rawView, setRawView] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [deviceLogs, setDeviceLogs] = useState<DiagnosticLogEntry[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [search, setSearch] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [pidFilter, setPidFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [timeFilter, setTimeFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | DiagnosticLogLevel>('ALL');
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [customPresets, setCustomPresets] = useState<LogPresetFilter[]>(() => {
    try {
      const saved = localStorage.getItem('autolab_custom_log_filters');
      return saved ? (JSON.parse(saved) as LogPresetFilter[]) : [];
    } catch {
      return [];
    }
  });

  // Diagnostics state
  const [diag, setDiag] = useState<AndroidDiagnosticsSnapshot | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);

  // Console state
  const [cmdInput, setCmdInput] = useState('getprop ro.product.model');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [consoleLog, setConsoleLog] = useState<Array<{ cmd: string; res: ShellCommandResult }>>([]);
  const [runningCmd, setRunningCmd] = useState(false);
  const [confirmCmd, setConfirmCmd] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const activeAndroidId = androidDevice?.id ?? null;

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();

    const unsubBatch = api.onLogcatBatch((batch) => {
      if (pausedRef.current) return;
      if (activeAndroidId && batch.deviceId !== activeAndroidId) return;
      setDeviceLogs((prev) => {
        const next = [...prev, ...batch.entries];
        return next.length > 2500 ? next.slice(-2500) : next;
      });
    });

    const unsubStatus = api.onLogcatStatus((st) => {
      if (activeAndroidId && st.deviceId !== activeAndroidId) return;
      setStreaming(st.active);
      if (st.error) setBanner(st.error);
    });

    return () => {
      unsubBatch();
      unsubStatus();
    };
  }, [activeAndroidId]);

  useEffect(() => {
    if (autoScroll && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [deviceLogs, systemLogs, autoScroll]);

  const activeBuffer = logMode === 'device' ? deviceLogs : systemLogs;

  const filteredLogs = useMemo(() => {
    if (rawView) return activeBuffer;
    let re: RegExp | null = null;
    if (search.trim() && useRegex) {
      try {
        re = new RegExp(search.trim(), 'i');
      } catch {
        re = null;
      }
    }
    const q = search.trim().toLowerCase();
    const pidQ = pidFilter.trim();
    const tagQ = tagFilter.trim().toLowerCase();
    const tsQ = timeFilter.trim();

    return activeBuffer.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (pidQ && !(entry.pid ?? '').includes(pidQ)) return false;
      if (tagQ && !entry.tag.toLowerCase().includes(tagQ)) return false;
      if (tsQ && !entry.timestamp.includes(tsQ)) return false;
      if (!q) return true;
      if (re) return re.test(entry.tag) || re.test(entry.message) || re.test(entry.raw ?? '');
      return entry.tag.toLowerCase().includes(q) || entry.message.toLowerCase().includes(q);
    });
  }, [activeBuffer, rawView, levelFilter, pidFilter, tagFilter, timeFilter, search, useRegex]);

  const togglePreset = (p: LogPresetFilter) => {
    if (activePresetId === p.id) {
      setActivePresetId('');
      setSearch('');
      setUseRegex(false);
    } else {
      setActivePresetId(p.id);
      setSearch(p.query);
      setUseRegex(p.regex);
    }
  };

  const saveCustomFilter = () => {
    const name = window.prompt('Filter preset name:');
    if (!name?.trim()) return;
    const next: LogPresetFilter = {
      id: `custom-${Date.now()}`,
      name: name.trim(),
      query: search,
      regex: useRegex
    };
    const updated = [...customPresets, next];
    setCustomPresets(updated);
    try {
      localStorage.setItem('autolab_custom_log_filters', JSON.stringify(updated));
    } catch {
      // ignore storage failure
    }
    setActivePresetId(next.id);
  };

  const copySelectedOrFiltered = async () => {
    const chosen =
      selectedIds.size > 0 ? filteredLogs.filter((l) => selectedIds.has(l.id)) : filteredLogs.slice(-100);
    const text = chosen.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n');
    await navigator.clipboard.writeText(text);
    setBanner(`Copied ${chosen.length} log line(s) to clipboard.`);
  };

  const exportLogs = async () => {
    const text = filteredLogs.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n');
    const res = await getAutolabApi().exportTextFile(`autolab-logcat-${Date.now()}.log`, text);
    if (res.message) setBanner(res.message);
  };

  const refreshDiagnostics = useCallback(async () => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    setLoadingDiag(true);
    try {
      const snap = await getAutolabApi().getAndroidDiagnostics(androidDevice.id);
      setDiag(snap);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to fetch diagnostics');
    } finally {
      setLoadingDiag(false);
    }
  }, [androidDevice]);

  useEffect(() => {
    if (subTab === 'diagnostics' && androidDevice?.connectionState === 'online') {
      void refreshDiagnostics();
    }
  }, [subTab, androidDevice?.id, androidDevice?.connectionState, refreshDiagnostics]);

  const executeShell = async (cmd: string, bypassConfirm = false) => {
    if (!androidDevice || androidDevice.connectionState !== 'online' || !cmd.trim()) return;
    if (!bypassConfirm && DESTRUCTIVE_RE.test(cmd)) {
      setConfirmCmd(cmd);
      return;
    }
    setRunningCmd(true);
    try {
      const res = await getAutolabApi().execAndroidShell(androidDevice.id, cmd);
      setConsoleLog((prev) => [...prev, { cmd, res }]);
      setCmdHistory((prev) => [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 40));
      setHistoryIdx(-1);
    } catch (err) {
      setConsoleLog((prev) => [
        ...prev,
        {
          cmd,
          res: {
            stdout: '',
            stderr: err instanceof Error ? err.message : 'Command execution failed',
            exitCode: 1,
            durationMs: 0
          }
        }
      ]);
    } finally {
      setRunningCmd(false);
    }
  };

  const allPresets = [...BUILTIN_PRESETS, ...customPresets];

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-4 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100">Logcat, Diagnostics &amp; Command Console</h1>
          <p className="text-xs text-slate-400">
            Target HU: {androidDevice ? `${androidDevice.name} (${androidDevice.serial})` : 'None connected'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSubTab('logcat')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              subTab === 'logcat' ? 'bg-blue-600 text-white' : 'border border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" /> Live Logcat
          </button>
          <button
            onClick={() => setSubTab('diagnostics')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              subTab === 'diagnostics' ? 'bg-blue-600 text-white' : 'border border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            <Activity className="h-3.5 w-3.5" /> Device Diagnostics
          </button>
          <button
            onClick={() => setSubTab('console')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              subTab === 'console' ? 'bg-blue-600 text-white' : 'border border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" /> ADB Console
          </button>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs text-blue-200">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* SUB-TAB 1: LIVE LOGCAT */}
      {subTab === 'logcat' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-700">
              <button
                onClick={() => setLogMode('device')}
                className={`px-2.5 py-1 text-xs font-medium ${logMode === 'device' ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-300'}`}
              >
                Android Logcat ({deviceLogs.length})
              </button>
              <button
                onClick={() => setLogMode('workbench')}
                className={`px-2.5 py-1 text-xs font-medium ${logMode === 'workbench' ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-300'}`}
              >
                Workbench Events ({systemLogs.length})
              </button>
            </div>

            {logMode === 'device' && (
              <button
                onClick={async () => {
                  if (!androidDevice) return;
                  if (streaming) await getAutolabApi().stopLogcat(androidDevice.id);
                  else await getAutolabApi().startLogcat(androidDevice.id);
                }}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${
                  streaming ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                }`}
              >
                {streaming ? 'Stop Stream' : 'Start Logcat'}
              </button>
            )}

            <button
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
            >
              {paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-amber-300" />}
              {paused ? 'Resume' : 'Pause'}
            </button>

            <button
              onClick={async () => {
                if (logMode === 'device') {
                  setDeviceLogs([]);
                  if (androidDevice?.connectionState === 'online') {
                    await getAutolabApi().clearDeviceLogcat(androidDevice.id).catch(() => {});
                  }
                } else {
                  onClearSystemLogs();
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>

            <button
              onClick={() => void copySelectedOrFiltered()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
            >
              <Copy className="h-3.5 w-3.5" /> Copy ({selectedIds.size || 'last 100'})
            </button>

            <button
              onClick={() => void exportLogs()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
            >
              <Download className="h-3.5 w-3.5" /> Export
            </button>

            <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-slate-300">
              <input type="checkbox" checked={rawView} onChange={(e) => setRawView(e.target.checked)} /> Raw
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
              <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} /> Auto-scroll
            </label>
          </div>

          {/* Search & Granular Filters */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search message, tag, or regex..."
              className="min-w-[180px] flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
            />
            <label className="inline-flex items-center gap-1 text-xs text-slate-300">
              <input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} /> Regex
            </label>
            <input
              value={pidFilter}
              onChange={(e) => setPidFilter(e.target.value)}
              placeholder="PID"
              className="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
            />
            <input
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              placeholder="Tag / Package"
              className="w-32 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
            />
            <input
              value={timeFilter}
              onChange={(e) => setTimeFilter(e.target.value)}
              placeholder="Time HH:MM"
              className="w-28 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
            />
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as typeof levelFilter)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
            >
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l === 'ALL' ? 'All Levels' : `Level ${l}`}
                </option>
              ))}
            </select>
            <button
              onClick={saveCustomFilter}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs hover:bg-slate-700"
            >
              <Save className="h-3 w-3" /> Save Filter
            </button>
          </div>

          {/* 14 Automotive Presets + Custom Filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            {allPresets.map((p) => (
              <button
                key={p.id}
                onClick={() => togglePreset(p)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                  activePresetId === p.id
                    ? 'border-blue-500 bg-blue-500/20 text-blue-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>

          {/* Log Table */}
          <div ref={logBoxRef} className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 font-mono text-[11.5px]">
            {rawView ? (
              <pre className="p-3 text-slate-200 whitespace-pre-wrap">
                {filteredLogs.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n')}
              </pre>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[10.5px] uppercase text-slate-400">
                  <tr>
                    <th className="w-28 px-2.5 py-1.5">Time</th>
                    <th className="w-16 px-2 py-1.5">PID</th>
                    <th className="w-10 px-2 py-1.5">Lvl</th>
                    <th className="w-36 px-2 py-1.5">Tag</th>
                    <th className="px-2.5 py-1.5">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900">
                  {filteredLogs.map((entry) => {
                    const isError = entry.level === 'E' || entry.level === 'F' || /exception|fatal|anr/i.test(entry.message);
                    const isSelected = selectedIds.has(entry.id);
                    return (
                      <tr
                        key={entry.id}
                        onClick={() => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(entry.id)) next.delete(entry.id);
                            else next.add(entry.id);
                            return next;
                          });
                        }}
                        className={`cursor-pointer ${
                          isSelected ? 'bg-blue-500/20' : isError ? 'bg-rose-500/10' : 'hover:bg-slate-900/70'
                        }`}
                      >
                        <td className="px-2.5 py-1 text-slate-500">{entry.timestamp}</td>
                        <td className="px-2 py-1 text-slate-500">{entry.pid ?? '—'}</td>
                        <td className={`px-2 py-1 font-semibold ${LEVEL_COLORS[entry.level]}`}>{entry.level}</td>
                        <td className="max-w-[150px] truncate px-2 py-1 text-cyan-300" title={entry.tag}>
                          {entry.tag}
                        </td>
                        <td className="px-2.5 py-1 text-slate-200 break-all">{entry.message}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* SUB-TAB 2: DEVICE DIAGNOSTICS */}
      {subTab === 'diagnostics' && (
        <div className="flex-1 overflow-y-auto space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">
              {diag ? `Last refreshed: ${diag.capturedAt.slice(11, 19)}` : 'Fetch live hardware & OS diagnostics'}
            </span>
            <button
              onClick={() => void refreshDiagnostics()}
              disabled={loadingDiag || !androidDevice || androidDevice.connectionState !== 'online'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDiag ? 'animate-spin' : ''}`} />
              Refresh Diagnostics
            </button>
          </div>

          {!androidDevice || androidDevice.connectionState !== 'online' ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-500">
              Connect an online Android Head Unit to inspect diagnostics.
            </div>
          ) : diag ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { label: 'Battery Level', value: diag.batteryLevel !== null ? `${diag.batteryLevel}%` : 'Unavailable' },
                { label: 'Charging State', value: diag.chargingState ?? 'Unavailable' },
                { label: 'Storage (/data)', value: diag.storageSummary ?? 'Unavailable' },
                {
                  label: 'Memory (RAM)',
                  value:
                    diag.memoryTotalMb !== null
                      ? `${diag.memoryAvailableMb ?? '—'} MB free / ${diag.memoryTotalMb} MB total`
                      : 'Unavailable'
                },
                { label: 'CPU / ABI', value: diag.cpuInfo ?? 'Unavailable' },
                { label: 'Display Resolution', value: diag.resolution ?? 'Unavailable' },
                { label: 'Foreground Activity', value: diag.foregroundApp ?? 'Unavailable' },
                { label: 'Android Version', value: diag.androidVersion ?? 'Unavailable' },
                { label: 'Uptime', value: diag.uptime ?? 'Unavailable' },
                { label: 'Build Fingerprint', value: diag.buildFingerprint ?? 'Unavailable', full: true }
              ].map((item) => (
                <div
                  key={item.label}
                  className={`rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 ${item.full ? 'sm:col-span-2 lg:col-span-3' : ''}`}
                >
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">{item.label}</div>
                  <div className="mt-1 font-mono text-xs text-slate-100 break-all">{item.value}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* SUB-TAB 3: ADB COMMAND CONSOLE */}
      {subTab === 'console' && (
        <div className="flex flex-1 min-h-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2 text-xs">
            <span>
              Executing against target:{' '}
              <strong className="font-mono text-blue-300">
                {androidDevice ? `${androidDevice.name} (${androidDevice.serial})` : 'None'}
              </strong>
            </span>
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  const text = consoleLog.map((c) => `$ adb shell ${c.cmd}\n[exit ${c.res.exitCode}]\n${c.res.stdout}${c.res.stderr}`).join('\n\n');
                  await navigator.clipboard.writeText(text);
                  setBanner('Copied console output.');
                }}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1"
              >
                <Copy className="h-3 w-3" /> Copy
              </button>
              <button
                onClick={async () => {
                  const text = consoleLog.map((c) => `$ adb shell ${c.cmd}\n[exit ${c.res.exitCode}]\n${c.res.stdout}${c.res.stderr}`).join('\n\n');
                  const res = await getAutolabApi().exportTextFile(`adb-console-${Date.now()}.txt`, text);
                  if (res.message) setBanner(res.message);
                }}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1"
              >
                <Download className="h-3 w-3" /> Save
              </button>
              <button
                onClick={() => setConsoleLog([])}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1"
              >
                <Trash2 className="h-3 w-3" /> Clear
              </button>
            </div>
          </div>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void executeShell(cmdInput);
            }}
          >
            <input
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
                  e.preventDefault();
                  const next = Math.min(cmdHistory.length - 1, historyIdx + 1);
                  setHistoryIdx(next);
                  setCmdInput(cmdHistory[next]);
                } else if (e.key === 'ArrowDown' && historyIdx >= 0) {
                  e.preventDefault();
                  const next = historyIdx - 1;
                  setHistoryIdx(next);
                  setCmdInput(next >= 0 ? cmdHistory[next] : '');
                }
              }}
              placeholder="Enter ADB shell command (no shell chaining; e.g. dumpsys bluetooth_manager)"
              disabled={!androidDevice || androidDevice.connectionState !== 'online'}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={!androidDevice || androidDevice.connectionState !== 'online' || runningCmd}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
            >
              {runningCmd ? 'Running...' : 'Execute'}
            </button>
          </form>

          <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs space-y-3">
            {consoleLog.length === 0 ? (
              <div className="text-slate-500">Enter any permitted single ADB shell command above (Up/Down arrows cycle history).</div>
            ) : (
              consoleLog.map((item, idx) => (
                <div key={idx} className="border-b border-slate-900 pb-3">
                  <div className="flex items-center justify-between text-sky-300">
                    <span>$ adb shell {item.cmd}</span>
                    <span className={item.res.exitCode === 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      exit {item.res.exitCode} · {item.res.durationMs}ms
                    </span>
                  </div>
                  {item.res.stdout && <pre className="mt-1 whitespace-pre-wrap text-slate-200">{item.res.stdout}</pre>}
                  {item.res.stderr && <pre className="mt-1 whitespace-pre-wrap text-rose-300">{item.res.stderr}</pre>}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Destructive Command Confirmation */}
      {confirmCmd && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-500/40 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-amber-300">Confirm Potentially Destructive Command</h3>
            <p className="font-mono text-xs text-slate-200">adb shell {confirmCmd}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmCmd(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={() => {
                  const c = confirmCmd;
                  setConfirmCmd(null);
                  void executeShell(c, true);
                }}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Execute Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
