import { Copy, Download, Pause, Play, Save, Trash2, Video } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTOMOTIVE_DOMAIN_LABELS,
  buildDomainFilterConfig,
  filterLogEntries
} from '../../../shared/diagnostics/logProfiles';
import type { DiagnosticLogEntry, DiagnosticLogLevel, ManagedDevice } from '../../../shared/types/device';
import type {
  AutomotiveProfileDomain,
  DiagnosticSessionSummary,
  DiagnosticSettingsConfig,
  LogBufferType,
  LogFilterConfig
} from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
  deviceLogs: DiagnosticLogEntry[];
  systemLogs: DiagnosticLogEntry[];
  streaming: boolean;
  paused: boolean;
  onTogglePause: () => void;
  onClearDeviceLogs: () => void;
  onClearSystemLogs: () => void;
  savedFilters: LogFilterConfig[];
  onFiltersChanged: (filters: LogFilterConfig[]) => void;
  activeSession: DiagnosticSessionSummary | null;
  loadedSession: DiagnosticSessionSummary | null;
  loadedSessionLogs: DiagnosticLogEntry[];
  onUnloadSession: () => void;
  settings: DiagnosticSettingsConfig;
  externalFilterRequest: Partial<LogFilterConfig> | null;
  jumpToEntryId: string | null;
  onBanner: (msg: string) => void;
  onStartQuickSession: () => void;
  onPauseSession: () => void;
  onResumeSession: () => void;
  onStopSession: () => void;
  onAttachScreenshot: () => void;
}

const BUFFERS: LogBufferType[] = ['main', 'system', 'events', 'crash', 'radio', 'kernel'];
const LEVELS: Array<'ALL' | DiagnosticLogLevel> = ['ALL', 'V', 'D', 'I', 'W', 'E', 'F'];
const DOMAINS: AutomotiveProfileDomain[] = [
  'bluetooth',
  'carplay',
  'android-auto',
  'automotive-framework',
  'system-diagnostics'
];

const LEVEL_COLORS: Record<DiagnosticLogLevel, string> = {
  V: 'text-slate-400',
  D: 'text-sky-400',
  I: 'text-emerald-400',
  W: 'text-amber-300',
  E: 'text-rose-400',
  F: 'text-rose-500 font-bold'
};

const ROW_HEIGHT = 26;

export function LiveLogAnalyzerTab({
  androidDevice,
  deviceLogs,
  systemLogs,
  streaming,
  paused,
  onTogglePause,
  onClearDeviceLogs,
  onClearSystemLogs,
  savedFilters,
  onFiltersChanged,
  activeSession,
  loadedSession,
  loadedSessionLogs,
  onUnloadSession,
  settings,
  externalFilterRequest,
  jumpToEntryId,
  onBanner,
  onStartQuickSession,
  onPauseSession,
  onResumeSession,
  onStopSession,
  onAttachScreenshot
}: Props) {
  const [logMode, setLogMode] = useState<'device' | 'workbench' | 'session'>(loadedSession ? 'session' : 'device');
  const [customBuffers, setCustomBuffers] = useState<LogBufferType[] | null>(null);
  const selectedBuffers = customBuffers ?? settings.defaultBuffers;
  const setSelectedBuffers = (updater: (prev: LogBufferType[]) => LogBufferType[]) => {
    setCustomBuffers((prev) => updater(prev ?? settings.defaultBuffers));
  };

  const [search, setSearch] = useState(externalFilterRequest?.search ?? '');
  const [regex, setRegex] = useState(externalFilterRequest?.regex ?? false);
  const [caseSensitive, setCaseSensitive] = useState(externalFilterRequest?.caseSensitive ?? false);
  const [pid, setPid] = useState(externalFilterRequest?.pid ?? '');
  const [tid, setTid] = useState(externalFilterRequest?.tid ?? '');
  const [packageName, setPackageName] = useState(externalFilterRequest?.packageName ?? '');
  const [tag, setTag] = useState(externalFilterRequest?.tag ?? '');
  const [minLevel, setMinLevel] = useState<'ALL' | DiagnosticLogLevel>(externalFilterRequest?.minLevel ?? 'ALL');
  const [timeFrom, setTimeFrom] = useState('');
  const [timeTo, setTimeTo] = useState('');
  const [activeDomain, setActiveDomain] = useState<string>(externalFilterRequest?.id ?? '');
  const [filterNameDraft, setFilterNameDraft] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  const [rawView, setRawView] = useState(false);
  const [autoScroll, setAutoScroll] = useState(!jumpToEntryId);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(460);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const rawBuffer =
    logMode === 'session' && loadedSession ? loadedSessionLogs : logMode === 'device' ? deviceLogs : systemLogs;

  const filteredLogs = useMemo(() => {
    return filterLogEntries(rawBuffer, {
      search,
      regex,
      caseSensitive,
      pid,
      tid,
      packageName,
      tag,
      minLevel,
      timeFrom,
      timeTo,
      buffers: logMode === 'device' ? selectedBuffers : undefined
    });
  }, [
    rawBuffer,
    search,
    regex,
    caseSensitive,
    pid,
    tid,
    packageName,
    tag,
    minLevel,
    timeFrom,
    timeTo,
    logMode,
    selectedBuffers
  ]);

  // Measure viewport & jump to requested entry
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setViewportHeight(el.clientHeight || 460);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!jumpToEntryId || !containerRef.current) return;
    const idx = filteredLogs.findIndex((e) => e.id === jumpToEntryId);
    if (idx >= 0) {
      const top = Math.max(0, idx * ROW_HEIGHT - 120);
      containerRef.current.scrollTop = top;
    }
  }, [jumpToEntryId, filteredLogs]);

  useEffect(() => {
    if (autoScroll && containerRef.current && !rawView) {
      const targetTop = Math.max(0, filteredLogs.length * ROW_HEIGHT - viewportHeight);
      containerRef.current.scrollTop = targetTop;
    }
  }, [filteredLogs.length, autoScroll, viewportHeight, rawView]);

  const totalHeight = filteredLogs.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 8);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + 16;
  const endIndex = Math.min(filteredLogs.length, startIndex + visibleCount);
  const visibleSlice = filteredLogs.slice(startIndex, endIndex);

  const toggleBuffer = (b: LogBufferType) => {
    setSelectedBuffers((prev) => {
      if (prev.includes(b)) {
        return prev.length > 1 ? prev.filter((x) => x !== b) : prev;
      }
      return [...prev, b];
    });
  };

  const applyDomainProfile = (domain: AutomotiveProfileDomain) => {
    const id = `domain-${domain}`;
    if (activeDomain === id) {
      setActiveDomain('');
      setSearch('');
      setRegex(false);
      return;
    }
    const cfg = buildDomainFilterConfig(domain, settings.carplayCustomTags);
    setActiveDomain(id);
    setSearch(cfg.search);
    setRegex(cfg.regex);
    setCaseSensitive(false);
  };

  const applySavedFilter = (cfg: LogFilterConfig) => {
    setActiveDomain(cfg.id);
    setSearch(cfg.search);
    setRegex(cfg.regex);
    setCaseSensitive(Boolean(cfg.caseSensitive));
    setPid(cfg.pid ?? '');
    setTid(cfg.tid ?? '');
    setPackageName(cfg.packageName ?? '');
    setTag(cfg.tag ?? '');
    setMinLevel(cfg.minLevel ?? 'ALL');
    setTimeFrom(cfg.timeFrom ?? '');
    setTimeTo(cfg.timeTo ?? '');
  };

  const handleSaveFilter = async () => {
    if (!filterNameDraft.trim()) return;
    const next: LogFilterConfig = {
      id: `filter-${Date.now()}`,
      name: filterNameDraft.trim(),
      search,
      regex,
      caseSensitive,
      pid: pid || undefined,
      tid: tid || undefined,
      packageName: packageName || undefined,
      tag: tag || undefined,
      minLevel,
      timeFrom: timeFrom || undefined,
      timeTo: timeTo || undefined,
      buffers: selectedBuffers
    };
    const updated = await getAutolabApi().saveLogFilter(next);
    onFiltersChanged(updated);
    setFilterNameDraft('');
    setShowSaveInput(false);
    onBanner(`Saved filter configuration "${next.name}".`);
  };

  const handleDeleteFilter = async (filterId: string) => {
    const updated = await getAutolabApi().deleteLogFilter(filterId);
    onFiltersChanged(updated);
  };

  const copySelected = async () => {
    const chosen = selectedIds.size > 0 ? filteredLogs.filter((l) => selectedIds.has(l.id)) : filteredLogs.slice(-200);
    const text = chosen.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n');
    await navigator.clipboard.writeText(text);
    onBanner(`Copied ${chosen.length} log line(s) to clipboard.`);
  };

  const exportLogs = async () => {
    const chosen = selectedIds.size > 0 ? filteredLogs.filter((l) => selectedIds.has(l.id)) : filteredLogs;
    const text = chosen.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n');
    const res = await getAutolabApi().exportTextFile(`autolab-logs-${Date.now()}.log`, text);
    if (res.message) onBanner(res.message);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2.5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-700">
          <button
            onClick={() => setLogMode('device')}
            className={`px-2.5 py-1 text-xs font-medium ${logMode === 'device' ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-300'}`}
          >
            Live HU ({deviceLogs.length})
          </button>
          <button
            onClick={() => setLogMode('workbench')}
            className={`px-2.5 py-1 text-xs font-medium ${logMode === 'workbench' ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-300'}`}
          >
            Workbench ({systemLogs.length})
          </button>
          {loadedSession && (
            <button
              onClick={() => setLogMode('session')}
              className={`px-2.5 py-1 text-xs font-medium ${logMode === 'session' ? 'bg-cyan-600 text-white' : 'bg-slate-900 text-cyan-300'}`}
            >
              Session: {loadedSession.name} ({loadedSessionLogs.length})
            </button>
          )}
        </div>

        {logMode === 'device' && (
          <button
            onClick={async () => {
              if (!androidDevice) return;
              if (streaming) {
                await getAutolabApi().stopLogcat(androidDevice.id);
              } else {
                await getAutolabApi().startLogcat(androidDevice.id, {
                  buffers: selectedBuffers,
                  maxMemoryLogs: settings.maxMemoryLogs
                });
              }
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
          onClick={onTogglePause}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
        >
          {paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-amber-300" />}
          {paused ? 'Resume' : 'Pause'}
        </button>

        <button
          onClick={async () => {
            if (logMode === 'device') {
              onClearDeviceLogs();
              if (androidDevice?.connectionState === 'online') {
                await getAutolabApi().clearDeviceLogcat(androidDevice.id).catch(() => {});
              }
            } else if (logMode === 'workbench') {
              onClearSystemLogs();
            } else {
              onUnloadSession();
              setLogMode('device');
            }
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
        >
          <Trash2 className="h-3.5 w-3.5" /> {logMode === 'session' ? 'Close Session View' : 'Clear'}
        </button>

        <button
          onClick={() => void copySelected()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
        >
          <Copy className="h-3.5 w-3.5" /> Copy ({selectedIds.size || '200'})
        </button>

        <button
          onClick={() => void exportLogs()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200"
        >
          <Download className="h-3.5 w-3.5" /> Export ({selectedIds.size || filteredLogs.length})
        </button>

        {/* Quick Diagnostic Session Controls */}
        <div className="ml-auto flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1">
          {!activeSession ? (
            <button
              onClick={onStartQuickSession}
              disabled={!androidDevice}
              className="inline-flex items-center gap-1 rounded bg-rose-600/90 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
            >
              <Video className="h-3 w-3" /> Record Session
            </button>
          ) : (
            <>
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
              <span className="max-w-[140px] truncate text-[11px] font-medium text-rose-200">
                {activeSession.name} ({activeSession.logCount})
              </span>
              {activeSession.status === 'recording' ? (
                <button onClick={onPauseSession} className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px]">
                  Pause
                </button>
              ) : (
                <button onClick={onResumeSession} className="rounded border border-emerald-600 px-1.5 py-0.5 text-[10px] text-emerald-300">
                  Resume
                </button>
              )}
              <button onClick={onAttachScreenshot} className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-cyan-300">
                +Shot
              </button>
              <button onClick={onStopSession} className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                Stop
              </button>
            </>
          )}
        </div>
      </div>

      {/* Multi-Buffer Selector & View Toggles */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Buffers:</span>
        {BUFFERS.map((buf) => {
          const active = selectedBuffers.includes(buf);
          return (
            <button
              key={buf}
              onClick={() => toggleBuffer(buf)}
              className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                active ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200' : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              {buf}
            </button>
          );
        })}

        <span className="ml-2 text-[11px] text-slate-400">
          Showing <strong className="text-slate-200">{filteredLogs.length}</strong> / {rawBuffer.length} lines
        </span>

        <label className="ml-auto inline-flex items-center gap-1 text-xs text-slate-300">
          <input type="checkbox" checked={rawView} onChange={(e) => setRawView(e.target.checked)} /> Raw
        </label>
        <label className="inline-flex items-center gap-1 text-xs text-slate-300">
          <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} /> Auto-scroll
        </label>
      </div>

      {/* Multi-condition Search & Filters */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 sm:grid-cols-4 lg:grid-cols-8">
        <div className="col-span-2 flex items-center gap-1.5">
          <input
            value={search}
            onChange={(e) => {
              setActiveDomain('');
              setSearch(e.target.value);
            }}
            placeholder="Keyword or regex..."
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
          />
          <label className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-300">
            <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} /> Regex
          </label>
          <label className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-300">
            <input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> Aa
          </label>
        </div>

        <input
          value={pid}
          onChange={(e) => setPid(e.target.value)}
          placeholder="PID"
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
        />
        <input
          value={tid}
          onChange={(e) => setTid(e.target.value)}
          placeholder="TID"
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
        />
        <input
          value={packageName}
          onChange={(e) => setPackageName(e.target.value)}
          placeholder="Package"
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
        />
        <input
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          placeholder="Tag"
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
        />
        <div className="flex gap-1">
          <input
            value={timeFrom}
            onChange={(e) => setTimeFrom(e.target.value)}
            placeholder="From HH:MM"
            className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]"
          />
          <input
            value={timeTo}
            onChange={(e) => setTimeTo(e.target.value)}
            placeholder="To HH:MM"
            className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]"
          />
        </div>
        <div className="flex gap-1">
          <select
            value={minLevel}
            onChange={(e) => setMinLevel(e.target.value as typeof minLevel)}
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
          >
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {l === 'ALL' ? 'All Levels' : `>= ${l}`}
              </option>
            ))}
          </select>
          <button
            onClick={() => setShowSaveInput((v) => !v)}
            title="Save Filter Preset"
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
          >
            <Save className="h-3 w-3" />
          </button>
        </div>
      </div>

      {showSaveInput && (
        <div className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-slate-900 px-3 py-1.5 text-xs">
          <input
            value={filterNameDraft}
            onChange={(e) => setFilterNameDraft(e.target.value)}
            placeholder="Filter configuration name (persisted to SQLite)..."
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
          />
          <button onClick={() => void handleSaveFilter()} className="rounded bg-blue-600 px-3 py-1 text-xs font-semibold text-white">
            Save Filter
          </button>
          <button onClick={() => setShowSaveInput(false)} className="rounded border border-slate-700 px-2 py-1 text-xs">
            Cancel
          </button>
        </div>
      )}

      {/* Domain Profile Chips & SQLite Saved Filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {DOMAINS.map((d) => {
          const id = `domain-${d}`;
          return (
            <button
              key={id}
              onClick={() => applyDomainProfile(d)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                activeDomain === id
                  ? 'border-blue-500 bg-blue-500/20 text-blue-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {AUTOMOTIVE_DOMAIN_LABELS[d]}
            </button>
          );
        })}

        {savedFilters.map((f) => (
          <span
            key={f.id}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] ${
              activeDomain === f.id
                ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-cyan-300'
            }`}
          >
            <button onClick={() => applySavedFilter(f)}>{f.name}</button>
            <button onClick={() => void handleDeleteFilter(f.id)} className="text-slate-500 hover:text-rose-400">
              ×
            </button>
          </span>
        ))}
      </div>

      {/* Virtualized Log Viewport */}
      <div
        ref={containerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          setScrollTop(el.scrollTop);
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          if (!atBottom && autoScroll) setAutoScroll(false);
        }}
        className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 font-mono text-[11.5px]"
      >
        {rawView ? (
          <pre className="p-3 text-slate-200 whitespace-pre-wrap">
            {filteredLogs
              .slice(-2000)
              .map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`)
              .join('\n')}
          </pre>
        ) : (
          <div className="min-w-[820px]">
            <div className="sticky top-0 z-10 grid grid-cols-[125px_58px_52px_52px_38px_150px_1fr] border-b border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[10.5px] font-semibold uppercase text-slate-400">
              <span>Time</span>
              <span>Buf</span>
              <span>PID</span>
              <span>TID</span>
              <span>Lvl</span>
              <span>Tag</span>
              <span>Message</span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No log entries match current buffers and filters.
              </div>
            ) : (
              <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
                <div
                  style={{
                    transform: `translateY(${startIndex * ROW_HEIGHT}px)`,
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 0
                  }}
                >
                  {visibleSlice.map((entry) => {
                    const isError =
                      entry.level === 'E' || entry.level === 'F' || /exception|fatal|anr/i.test(entry.message);
                    const isSelected = selectedIds.has(entry.id);
                    const isJumped = jumpToEntryId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        style={{ height: `${ROW_HEIGHT}px` }}
                        onClick={() => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(entry.id)) next.delete(entry.id);
                            else next.add(entry.id);
                            return next;
                          });
                        }}
                        className={`grid cursor-pointer grid-cols-[125px_58px_52px_52px_38px_150px_1fr] items-center border-b border-slate-900/70 px-2.5 ${
                          isJumped
                            ? 'bg-amber-500/25 ring-1 ring-amber-400'
                            : isSelected
                              ? 'bg-blue-500/20'
                              : isError
                                ? 'bg-rose-500/10'
                                : 'hover:bg-slate-900/70'
                        }`}
                      >
                        <span className="truncate text-slate-500">{entry.timestamp}</span>
                        <span className="truncate text-[10px] text-slate-500">{entry.buffer ?? 'main'}</span>
                        <span className="truncate text-slate-500">{entry.pid ?? '—'}</span>
                        <span className="truncate text-slate-500">{entry.tid ?? '—'}</span>
                        <span className={`font-semibold ${LEVEL_COLORS[entry.level]}`}>{entry.level}</span>
                        <span className="truncate pr-2 text-cyan-300" title={entry.tag}>
                          {entry.tag}
                        </span>
                        <span className="truncate text-slate-200" title={entry.message}>
                          {entry.message}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
