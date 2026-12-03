import { Download, Pause, Play, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DiagnosticLogEntry, DiagnosticLogLevel } from '../../../shared/types/device';

interface Props {
  logs: DiagnosticLogEntry[];
  onClearLogs: () => void;
}

const LEVELS: Array<'ALL' | DiagnosticLogLevel> = ['ALL', 'V', 'D', 'I', 'W', 'E', 'F'];

const LEVEL_COLORS: Record<DiagnosticLogLevel, string> = {
  V: 'text-slate-400',
  D: 'text-sky-400',
  I: 'text-emerald-400',
  W: 'text-amber-300',
  E: 'text-rose-400',
  F: 'text-rose-500 font-bold'
};

export function DiagnosticsPage({ logs, onClearLogs }: Props) {
  const [paused, setPaused] = useState(false);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'android' | 'ios' | 'system'>('all');
  const [levelFilter, setLevelFilter] = useState<'ALL' | DiagnosticLogLevel>('ALL');
  const [frozenLogs, setFrozenLogs] = useState<DiagnosticLogEntry[] | null>(null);

  const activeLogs = paused && frozenLogs ? frozenLogs : logs;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeLogs.filter((entry) => {
      if (sourceFilter !== 'all' && entry.deviceSource !== sourceFilter) return false;
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (!q) return true;
      return (
        entry.tag.toLowerCase().includes(q) ||
        entry.message.toLowerCase().includes(q) ||
        entry.deviceId.toLowerCase().includes(q)
      );
    });
  }, [activeLogs, sourceFilter, levelFilter, search]);

  const togglePause = () => {
    if (!paused) {
      setFrozenLogs(logs);
      setPaused(true);
    } else {
      setFrozenLogs(null);
      setPaused(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-5 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">Logcat &amp; Diagnostics</h1>
          <p className="text-xs text-slate-400">
            Structured workbench &amp; device lifecycle log viewer (live ADB Logcat streaming scheduled in Phase 2)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={togglePause}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-amber-300" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            onClick={() => {
              setFrozenLogs(null);
              onClearLogs();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
          <button
            disabled
            title="Log export will be enabled in Phase 2/6"
            className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export (Phase 2)
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tag, device ID, or message..."
          className="min-w-[200px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-blue-500"
        />
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="all">All Sources</option>
          <option value="android">Android</option>
          <option value="ios">iPhone / iOS</option>
          <option value="system">System</option>
        </select>
        <select
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value as typeof levelFilter)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        >
          {LEVELS.map((lvl) => (
            <option key={lvl} value={lvl}>
              {lvl === 'ALL' ? 'All Levels' : `Level ${lvl}`}
            </option>
          ))}
        </select>
      </div>

      {/* Log Stream Table */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 font-mono text-[11.5px]">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="w-28 px-3 py-2">Timestamp</th>
              <th className="w-24 px-3 py-2">Source</th>
              <th className="w-14 px-3 py-2">Lvl</th>
              <th className="w-36 px-3 py-2">Tag</th>
              <th className="px-3 py-2">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No log entries match the active filters.
                </td>
              </tr>
            ) : (
              filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-900/70">
                  <td className="px-3 py-1.5 text-slate-500">{entry.timestamp.slice(11, 23)}</td>
                  <td className="px-3 py-1.5 uppercase text-slate-400">{entry.deviceSource}</td>
                  <td className={`px-3 py-1.5 font-semibold ${LEVEL_COLORS[entry.level]}`}>{entry.level}</td>
                  <td className="truncate px-3 py-1.5 text-cyan-300">{entry.tag}</td>
                  <td className="px-3 py-1.5 text-slate-200">{entry.message}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
