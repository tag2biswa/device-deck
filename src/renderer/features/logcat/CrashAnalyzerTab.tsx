import { AlertOctagon, Download, FileUp, FolderDown, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ManagedDevice } from '../../../shared/types/device';
import type { CrashAnrRecord, CrashKind, DiagnosticSessionSummary } from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
  crashes: CrashAnrRecord[];
  activeSession: DiagnosticSessionSummary | null;
  loadedSession: DiagnosticSessionSummary | null;
  onRefreshCrashes: () => Promise<void>;
  onJumpToLogEntry: (entryId: string) => void;
  onBanner: (msg: string) => void;
}

const KIND_STYLE: Record<CrashKind, string> = {
  'java-crash': 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  anr: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  'native-crash': 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  tombstone: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300'
};

export function CrashAnalyzerTab({
  androidDevice,
  crashes,
  activeSession,
  loadedSession,
  onRefreshCrashes,
  onJumpToLogEntry,
  onBanner
}: Props) {
  const [kindFilter, setKindFilter] = useState<'ALL' | CrashKind>('ALL');
  const [selected, setSelected] = useState<CrashAnrRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const sessionId = loadedSession?.id ?? activeSession?.id;
  const visible = crashes.filter((c) => (kindFilter === 'ALL' ? true : c.kind === kindFilter));

  const javaCount = crashes.filter((c) => c.kind === 'java-crash').length;
  const anrCount = crashes.filter((c) => c.kind === 'anr').length;
  const nativeCount = crashes.filter((c) => c.kind === 'native-crash' || c.kind === 'tombstone').length;

  const handleImportTombstone = async () => {
    setBusy(true);
    try {
      const res = await getAutolabApi().importTombstoneFile(androidDevice?.id, sessionId);
      onBanner(res.message);
      await onRefreshCrashes();
      if (res.records[0]) setSelected(res.records[0]);
    } finally {
      setBusy(false);
    }
  };

  const handlePullTombstones = async () => {
    if (!androidDevice) return;
    setBusy(true);
    try {
      const res = await getAutolabApi().pullTombstonesFromDevice(androidDevice.id, sessionId);
      onBanner(res.message);
      await onRefreshCrashes();
      if (res.records[0]) setSelected(res.records[0]);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (rec: CrashAnrRecord) => {
    const res = await getAutolabApi().exportCrashRecord(rec.id);
    if (res.message) onBanner(res.message);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      {/* KPI Strip + Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
          Signatures: <strong className="text-slate-100">{crashes.length}</strong>
        </div>
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
          Java Crashes: <strong>{javaCount}</strong>
        </div>
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          ANRs: <strong>{anrCount}</strong>
        </div>
        <div className="rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-1.5 text-xs text-purple-200">
          Native / Tombstones: <strong>{nativeCount}</strong>
        </div>

        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
          className="ml-auto rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Crash Types</option>
          <option value="java-crash">Java Crashes</option>
          <option value="anr">ANR</option>
          <option value="native-crash">Native Crashes</option>
          <option value="tombstone">Imported Tombstones</option>
        </select>

        <button
          onClick={() => void handleImportTombstone()}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          <FileUp className="h-3.5 w-3.5" /> Import Tombstone
        </button>

        <button
          onClick={() => void handlePullTombstones()}
          disabled={busy || !androidDevice || androidDevice.connectionState !== 'online'}
          title="Reads /data/tombstones when device build permissions allow"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
        >
          <FolderDown className="h-3.5 w-3.5" /> Pull Device Tombstones
        </button>

        <button
          onClick={() => void onRefreshCrashes()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Grouped Signature Table & Stack Trace Viewer */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1.15fr_1.25fr]">
        <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/60 divide-y divide-slate-800/80">
          {visible.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No crashes, ANRs, or native crash tombstones recorded yet.
            </div>
          ) : (
            visible.map((cr) => (
              <button
                key={cr.id}
                onClick={() => setSelected(cr)}
                className={`flex w-full items-start justify-between gap-2 p-3 text-left transition ${
                  selected?.id === cr.id ? 'bg-blue-500/15' : 'hover:bg-slate-800/50'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${KIND_STYLE[cr.kind]}`}>
                      {cr.kind}
                    </span>
                    <span className="truncate text-xs font-bold text-slate-100">
                      {cr.packageName ?? cr.processName ?? 'Unknown Package'}
                    </span>
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                      {cr.occurrenceCount}×
                    </span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-rose-300">{cr.signalOrException}</div>
                  <div className="text-[10.5px] text-slate-400">
                    First: {cr.firstTimestamp} · Last: {cr.lastTimestamp}
                  </div>
                </div>
                <AlertOctagon className="h-4 w-4 shrink-0 text-rose-400" />
              </button>
            ))
          )}
        </div>

        <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-950 p-3">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <div>
                  <div className="text-xs font-bold text-slate-100">
                    {selected.packageName ?? selected.processName ?? 'Process'} · {selected.signalOrException}
                  </div>
                  <div className="font-mono text-[10.5px] text-slate-400">
                    Signature: {selected.signature}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {selected.sampleEntryId && (
                    <button
                      onClick={() => onJumpToLogEntry(selected.sampleEntryId!)}
                      className="rounded border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-xs text-blue-300"
                    >
                      Jump to Log
                    </button>
                  )}
                  <button
                    onClick={() => void handleExport(selected)}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Export
                  </button>
                </div>
              </div>
              <pre className="mt-2 flex-1 overflow-auto font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                {selected.stackTrace}
              </pre>
            </>
          ) : (
            <div className="m-auto text-center text-xs text-slate-500">
              Select a crash or ANR signature to inspect its extracted stack trace and occurrence timestamps.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
