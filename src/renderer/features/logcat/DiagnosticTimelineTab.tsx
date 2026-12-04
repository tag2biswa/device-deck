import { Bookmark, Clock, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ManagedDevice } from '../../../shared/types/device';
import type { DiagnosticSessionSummary, DiagnosticTimelineItem, TimelineItemKind } from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
  loadedSession: DiagnosticSessionSummary | null;
  activeSession: DiagnosticSessionSummary | null;
  onJumpToLogEntry: (entryId: string) => void;
  onBanner: (msg: string) => void;
}

const KIND_BADGE: Record<TimelineItemKind, string> = {
  log: 'bg-slate-800 text-slate-300',
  'ios-syslog': 'bg-emerald-500/20 text-emerald-300',
  carplay: 'bg-sky-500/20 text-sky-300',
  'device-lifecycle': 'bg-indigo-500/20 text-indigo-300',
  bluetooth: 'bg-blue-500/20 text-blue-300',
  projection: 'bg-cyan-500/20 text-cyan-300',
  usb: 'bg-teal-500/20 text-teal-300',
  crash: 'bg-rose-500/20 text-rose-300',
  anr: 'bg-orange-500/20 text-orange-300',
  screenshot: 'bg-emerald-500/20 text-emerald-300',
  annotation: 'bg-amber-500/20 text-amber-300',
  automation: 'bg-violet-500/20 text-violet-300',
  'app-lifecycle': 'bg-fuchsia-500/20 text-fuchsia-300'
};

export function DiagnosticTimelineTab({
  androidDevice,
  loadedSession,
  activeSession,
  onJumpToLogEntry,
  onBanner
}: Props) {
  const targetSessionId = loadedSession?.id ?? activeSession?.id;
  const [items, setItems] = useState<DiagnosticTimelineItem[]>([]);
  const [kindFilter, setKindFilter] = useState<'ALL' | TimelineItemKind>('ALL');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [zoomFrom, setZoomFrom] = useState('');
  const [zoomTo, setZoomTo] = useState('');
  const [selectedItem, setSelectedItem] = useState<DiagnosticTimelineItem | null>(null);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteBookmarked, setNoteBookmarked] = useState(true);

  const loadTimeline = useCallback(async () => {
    const res = await getAutolabApi().getDiagnosticTimeline(targetSessionId);
    setItems(res);
  }, [targetSessionId]);

  useEffect(() => {
    let cancelled = false;
    void getAutolabApi()
      .getDiagnosticTimeline(targetSessionId)
      .then((res) => {
        if (!cancelled) setItems(res);
      });
    return () => {
      cancelled = true;
    };
  }, [targetSessionId]);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (kindFilter !== 'ALL' && item.kind !== kindFilter) return false;
      if (onlyBookmarked && !item.bookmarked) return false;
      if (zoomFrom.trim() && item.timestamp < zoomFrom.trim()) return false;
      if (zoomTo.trim() && item.timestamp > zoomTo.trim()) return false;
      return true;
    });
  }, [items, kindFilter, onlyBookmarked, zoomFrom, zoomTo]);

  const handleAddAnnotation = async () => {
    if (!noteTitle.trim() && !noteBody.trim()) return;
    try {
      await getAutolabApi().addSessionAnnotation({
        sessionId: targetSessionId,
        deviceId: androidDevice?.id,
        title: noteTitle.trim() || 'Manual Engineer Note',
        note: noteBody.trim(),
        bookmarked: noteBookmarked
      });
      setNoteTitle('');
      setNoteBody('');
      onBanner('Added timeline annotation.');
      await loadTimeline();
    } catch (err) {
      onBanner(err instanceof Error ? err.message : 'Start or load a session before adding annotations.');
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      {/* Controls & Time-Range Zoom */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-xs">
        <Clock className="h-4 w-4 text-cyan-400" />
        <span className="font-semibold text-slate-200">
          {loadedSession
            ? `Session Timeline: ${loadedSession.name}`
            : activeSession
              ? `Live Session Timeline: ${activeSession.name}`
              : 'Live Bench Timeline'}
        </span>

        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
          className="ml-auto rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
        >
          <option value="ALL">All Categories</option>
          <option value="carplay">CarPlay Lifecycle</option>
          <option value="ios-syslog">iOS Syslog</option>
          <option value="bluetooth">Bluetooth</option>
          <option value="projection">Projection (CarPlay / AA)</option>
          <option value="usb">USB</option>
          <option value="crash">Crashes</option>
          <option value="anr">ANRs</option>
          <option value="device-lifecycle">Device Connect/Disconnect</option>
          <option value="screenshot">Screenshots</option>
          <option value="annotation">Annotations</option>
          <option value="log">Error/Fatal Logs</option>
        </select>

        <input
          value={zoomFrom}
          onChange={(e) => setZoomFrom(e.target.value)}
          placeholder="Zoom From HH:MM:SS"
          className="w-36 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
        />
        <input
          value={zoomTo}
          onChange={(e) => setZoomTo(e.target.value)}
          placeholder="Zoom To HH:MM:SS"
          className="w-36 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
        />

        <label className="inline-flex items-center gap-1 text-slate-300">
          <input type="checkbox" checked={onlyBookmarked} onChange={(e) => setOnlyBookmarked(e.target.checked)} />
          Bookmarked Only
        </label>

        <button
          onClick={() => void loadTimeline()}
          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Main Split: Chronological Timeline + Inspector/Annotator */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Timeline has no matching events yet.
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedItem(item)}
                className={`cursor-pointer rounded-lg border p-2.5 transition ${
                  selectedItem?.id === item.id
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-slate-800 bg-slate-900/60 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-slate-400">{item.timestamp}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${KIND_BADGE[item.kind]}`}>
                      {item.kind}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-100">{item.title}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.bookmarked && <Bookmark className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                    {item.sourceEntryId && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onJumpToLogEntry(item.sourceEntryId!);
                        }}
                        className="rounded border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-[10px] text-blue-300 hover:bg-blue-500/20"
                      >
                        Jump to Log
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-slate-400 line-clamp-2">{item.detail}</p>
              </div>
            ))
          )}
        </div>

        <div className="flex flex-col gap-3">
          {/* Selected Timeline Item Inspector */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2 text-xs">
            <h3 className="font-bold uppercase tracking-wider text-slate-300">Event Details</h3>
            {selectedItem ? (
              <>
                <div className="font-semibold text-slate-100">{selectedItem.title}</div>
                <div className="font-mono text-[11px] text-slate-400">
                  {selectedItem.timestamp} · {selectedItem.deviceId} · {selectedItem.category}
                </div>
                <p className="whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-2 text-[11px] text-slate-300">
                  {selectedItem.detail}
                </p>
                {selectedItem.artifactPath && (
                  <div className="font-mono text-[10.5px] text-emerald-300 break-all">
                    Artifact: {selectedItem.artifactPath}
                  </div>
                )}
                {selectedItem.sourceEntryId && (
                  <button
                    onClick={() => onJumpToLogEntry(selectedItem.sourceEntryId!)}
                    className="rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Open & Highlight in Live Log Analyzer
                  </button>
                )}
              </>
            ) : (
              <div className="py-4 text-slate-500">Click a timeline event to inspect details or jump to source logs.</div>
            )}
          </div>

          {/* Add Manual Annotation */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2 text-xs">
            <h3 className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-300">
              <Plus className="h-3.5 w-3.5 text-amber-400" /> Add Annotation
            </h3>
            <input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Annotation title (e.g. CarPlay audio cut out on turn)"
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs"
            />
            <textarea
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              rows={3}
              placeholder="Engineer observations..."
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs"
            />
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-slate-300">
                <input
                  type="checkbox"
                  checked={noteBookmarked}
                  onChange={(e) => setNoteBookmarked(e.target.checked)}
                />
                Bookmark event
              </label>
              <button
                onClick={() => void handleAddAnnotation()}
                className="rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
              >
                Save Annotation
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
