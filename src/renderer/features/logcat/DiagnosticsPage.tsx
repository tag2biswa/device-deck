import {
  Activity,
  AlertOctagon,
  Clock,
  Copy,
  Download,
  FileDiff,
  FolderArchive,
  Radio,
  RefreshCw,
  Sliders,
  Terminal,
  Trash2
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AndroidDiagnosticsSnapshot,
  DiagnosticLogEntry,
  ManagedDevice,
  ShellCommandResult
} from '../../../shared/types/device';
import type {
  CrashAnrRecord,
  DetectedDiagnosticEvent,
  DiagnosticSessionSummary,
  DiagnosticSettingsConfig,
  EventDetectionRule,
  LogFilterConfig
} from '../../../shared/types/diagnostics';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';
import { CrashAnalyzerTab } from './CrashAnalyzerTab';
import { DiagnosticSessionsTab } from './DiagnosticSessionsTab';
import { DiagnosticSettingsTab } from './DiagnosticSettingsTab';
import { DiagnosticTimelineTab } from './DiagnosticTimelineTab';
import { EventExplorerTab } from './EventExplorerTab';
import { LiveLogAnalyzerTab } from './LiveLogAnalyzerTab';
import { LogComparisonTab } from './LogComparisonTab';

interface Props {
  androidDevice: ManagedDevice | null;
  systemLogs: DiagnosticLogEntry[];
  onClearSystemLogs: () => void;
}

type DiagnosticsSubTab =
  | 'logcat'
  | 'events'
  | 'timeline'
  | 'crashes'
  | 'sessions'
  | 'compare'
  | 'settings'
  | 'diagnostics'
  | 'console';

const DESTRUCTIVE_RE = /\b(rm|rmdir|mkfs|format|dd|reboot|wipe|pm\s+clear|uninstall)\b/i;

const DEFAULT_SETTINGS: DiagnosticSettingsConfig = {
  maxMemoryLogs: 15000,
  maxLogFileSizeMb: 50,
  defaultBuffers: ['main', 'system', 'events', 'crash'],
  autoDetectEvents: true,
  autoAttachDeviceEvents: true,
  sessionRetentionDays: 30,
  carplayCustomTags: []
};

export function DiagnosticsPage({ androidDevice, systemLogs, onClearSystemLogs }: Props) {
  const [subTab, setSubTab] = useState<DiagnosticsSubTab>('logcat');
  const [banner, setBanner] = useState<string | null>(null);

  // Live Logcat state
  const [streaming, setStreaming] = useState(false);
  const [paused, setPaused] = useState(false);
  const [deviceLogs, setDeviceLogs] = useState<DiagnosticLogEntry[]>([]);
  const [savedFilters, setSavedFilters] = useState<LogFilterConfig[]>([]);
  const [settings, setSettings] = useState<DiagnosticSettingsConfig>(DEFAULT_SETTINGS);

  // Events, Crashes, Sessions
  const [detectedEvents, setDetectedEvents] = useState<DetectedDiagnosticEvent[]>([]);
  const [eventRules, setEventRules] = useState<EventDetectionRule[]>([]);
  const [crashes, setCrashes] = useState<CrashAnrRecord[]>([]);
  const [sessions, setSessions] = useState<DiagnosticSessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<DiagnosticSessionSummary | null>(null);
  const [loadedSession, setLoadedSession] = useState<DiagnosticSessionSummary | null>(null);
  const [loadedSessionLogs, setLoadedSessionLogs] = useState<DiagnosticLogEntry[]>([]);

  // Cross-tab navigation hooks
  const [externalFilterRequest, setExternalFilterRequest] = useState<Partial<LogFilterConfig> | null>(null);
  const [jumpToEntryId, setJumpToEntryId] = useState<string | null>(null);

  // Phase 2 Hardware Diagnostics & ADB Console state
  const [diag, setDiag] = useState<AndroidDiagnosticsSnapshot | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [cmdInput, setCmdInput] = useState('getprop ro.product.model');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [consoleLog, setConsoleLog] = useState<Array<{ cmd: string; res: ShellCommandResult }>>([]);
  const [runningCmd, setRunningCmd] = useState(false);
  const [confirmCmd, setConfirmCmd] = useState<string | null>(null);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const maxLogsRef = useRef(settings.maxMemoryLogs);
  maxLogsRef.current = settings.maxMemoryLogs;
  const activeAndroidId = androidDevice?.id ?? null;

  const refreshSessions = useCallback(async (query?: string) => {
    if (!hasAutolabBridge()) return;
    const list = await getAutolabApi().listDiagnosticSessions(query);
    setSessions(list);
  }, []);

  const refreshCrashes = useCallback(async () => {
    if (!hasAutolabBridge()) return;
    const list = await getAutolabApi().listCrashRecords(loadedSession?.id);
    setCrashes(list);
  }, [loadedSession?.id]);

  // Initial load from main process & SQLite
  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();

    void Promise.all([
      api.getLogcatSnapshot(),
      api.listLogFilters(),
      api.getDiagnosticSettings(),
      api.listDetectedEvents(),
      api.listEventRules(),
      api.listCrashRecords(),
      api.listDiagnosticSessions()
    ]).then(([snap, filters, cfg, evts, rules, crList, sessList]) => {
      setDeviceLogs(snap);
      setSavedFilters(filters);
      setSettings(cfg);
      setDetectedEvents(evts);
      setEventRules(rules);
      setCrashes(crList);
      setSessions(sessList);
    });
  }, []);

  // Live IPC subscriptions
  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();

    const unsubBatch = api.onLogcatBatch((batch) => {
      if (pausedRef.current) return;
      if (activeAndroidId && batch.deviceId !== activeAndroidId) return;
      setDeviceLogs((prev) => {
        const limit = maxLogsRef.current;
        const next = [...prev, ...batch.entries];
        return next.length > limit ? next.slice(-limit) : next;
      });
    });

    const unsubStatus = api.onLogcatStatus((st) => {
      if (activeAndroidId && st.deviceId !== activeAndroidId) return;
      setStreaming(st.active);
      if (st.error) setBanner(st.error);
    });

    const unsubEvent = api.onDiagnosticEvent((ev) => {
      setDetectedEvents((prev) => [ev, ...prev].slice(0, 800));
    });

    const unsubCrash = api.onCrashDetected((cr) => {
      setCrashes((prev) => {
        const rest = prev.filter((p) => p.signature !== cr.signature);
        return [cr, ...rest];
      });
    });

    const unsubSess = api.onSessionUpdated((sess) => {
      setActiveSession(sess);
    });

    return () => {
      unsubBatch();
      unsubStatus();
      unsubEvent();
      unsubCrash();
      unsubSess();
    };
  }, [activeAndroidId]);

  const loadSession = async (sessionId: string) => {
    const detail = await getAutolabApi().getDiagnosticSession(sessionId);
    if (!detail) {
      setBanner('Failed to load session.');
      return;
    }
    setLoadedSession(detail);
    setLoadedSessionLogs(detail.logs);
    setDetectedEvents(detail.events);
    setCrashes(detail.crashes);
    setSubTab('logcat');
    setBanner(`Loaded session "${detail.name}" (${detail.logs.length} logs, ${detail.events.length} events).`);
  };

  const unloadSession = () => {
    setLoadedSession(null);
    setLoadedSessionLogs([]);
    void Promise.all([
      getAutolabApi().listDetectedEvents(),
      getAutolabApi().listCrashRecords()
    ]).then(([evts, crList]) => {
      setDetectedEvents(evts);
      setCrashes(crList);
    });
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

  const TABS: Array<{ id: DiagnosticsSubTab; label: string; icon: typeof Terminal; badge?: number }> = [
    { id: 'logcat', label: 'Live Log Analyzer', icon: Terminal },
    { id: 'events', label: 'Event Explorer', icon: Radio, badge: detectedEvents.length },
    { id: 'timeline', label: 'Timeline', icon: Clock },
    { id: 'crashes', label: 'Crash & ANR', icon: AlertOctagon, badge: crashes.length },
    { id: 'sessions', label: 'Sessions', icon: FolderArchive, badge: sessions.length },
    { id: 'compare', label: 'Compare Logs', icon: FileDiff },
    { id: 'settings', label: 'Diag Settings', icon: Sliders },
    { id: 'diagnostics', label: 'HU Hardware', icon: Activity },
    { id: 'console', label: 'ADB Console', icon: Terminal }
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-4 gap-3">
      {/* Header & Unified Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100">Unified Diagnostics &amp; Log Analyzer</h1>
          <p className="text-xs text-slate-400">
            Target HU: {androidDevice ? `${androidDevice.name} (${androidDevice.serial})` : 'None connected'}
            {activeSession ? ` · Recording: ${activeSession.name}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white shadow'
                    : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="rounded-full bg-slate-950/60 px-1.5 py-0.5 text-[10px]">{t.badge}</span>
                )}
              </button>
            );
          })}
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

      {/* 1. Live Log Analyzer */}
      {subTab === 'logcat' && (
        <LiveLogAnalyzerTab
          key={`${loadedSession?.id ?? 'live'}-${externalFilterRequest?.id ?? ''}-${jumpToEntryId ?? ''}`}
          androidDevice={androidDevice}
          deviceLogs={deviceLogs}
          systemLogs={systemLogs}
          streaming={streaming}
          paused={paused}
          onTogglePause={() => setPaused((p) => !p)}
          onClearDeviceLogs={() => setDeviceLogs([])}
          onClearSystemLogs={onClearSystemLogs}
          savedFilters={savedFilters}
          onFiltersChanged={setSavedFilters}
          activeSession={activeSession}
          loadedSession={loadedSession}
          loadedSessionLogs={loadedSessionLogs}
          onUnloadSession={unloadSession}
          settings={settings}
          externalFilterRequest={externalFilterRequest}
          jumpToEntryId={jumpToEntryId}
          onBanner={setBanner}
          onStartQuickSession={async () => {
            const devId = androidDevice?.id ?? 'android:offline-bench';
            const created = await getAutolabApi().startDiagnosticSession(
              devId,
              `Quick Capture ${new Date().toLocaleTimeString()}`
            );
            setBanner(`Recording session "${created.name}".`);
            await refreshSessions();
          }}
          onPauseSession={() => void getAutolabApi().pauseDiagnosticSession()}
          onResumeSession={() => void getAutolabApi().resumeDiagnosticSession()}
          onStopSession={async () => {
            await getAutolabApi().stopDiagnosticSession();
            await refreshSessions();
          }}
          onAttachScreenshot={async () => {
            if (!androidDevice) return;
            const res = await getAutolabApi().attachSessionScreenshot(androidDevice.id);
            setBanner(res.message);
          }}
        />
      )}

      {/* 2. Automotive Event Explorer */}
      {subTab === 'events' && (
        <EventExplorerTab
          events={detectedEvents}
          rules={eventRules}
          settings={settings}
          onRulesChanged={setEventRules}
          onClearEvents={async () => {
            await getAutolabApi().clearDetectedEvents();
            setDetectedEvents([]);
          }}
          onApplyProfileToAnalyzer={(filter) => {
            setExternalFilterRequest({ ...filter });
            setSubTab('logcat');
          }}
          onJumpToLogEntry={(entryId) => {
            setJumpToEntryId(entryId);
            setSubTab('logcat');
          }}
          onBanner={setBanner}
        />
      )}

      {/* 3. Diagnostic Timeline */}
      {subTab === 'timeline' && (
        <DiagnosticTimelineTab
          androidDevice={androidDevice}
          loadedSession={loadedSession}
          activeSession={activeSession}
          onJumpToLogEntry={(entryId) => {
            setJumpToEntryId(entryId);
            setSubTab('logcat');
          }}
          onBanner={setBanner}
        />
      )}

      {/* 4. Crash & ANR Analyzer */}
      {subTab === 'crashes' && (
        <CrashAnalyzerTab
          androidDevice={androidDevice}
          crashes={crashes}
          activeSession={activeSession}
          loadedSession={loadedSession}
          onRefreshCrashes={refreshCrashes}
          onJumpToLogEntry={(entryId) => {
            setJumpToEntryId(entryId);
            setSubTab('logcat');
          }}
          onBanner={setBanner}
        />
      )}

      {/* 5. Diagnostic Sessions */}
      {subTab === 'sessions' && (
        <DiagnosticSessionsTab
          androidDevice={androidDevice}
          sessions={sessions}
          activeSession={activeSession}
          loadedSession={loadedSession}
          onRefreshSessions={refreshSessions}
          onLoadSession={loadSession}
          onUnloadSession={unloadSession}
          onBanner={setBanner}
        />
      )}

      {/* 6. Log Comparison */}
      {subTab === 'compare' && <LogComparisonTab sessions={sessions} onBanner={setBanner} />}

      {/* 7. Diagnostic Settings */}
      {subTab === 'settings' && (
        <DiagnosticSettingsTab
          key={JSON.stringify(settings)}
          settings={settings}
          onUpdated={setSettings}
          onBanner={setBanner}
        />
      )}

      {/* 8. Device Hardware Diagnostics (Phase 2 Preserved) */}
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

      {/* 9. ADB Command Console (Phase 2 Preserved) */}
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
