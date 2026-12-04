import { Camera, FolderOpen, Pause, Play, Search, Square, Trash2, Video } from 'lucide-react';
import { useState } from 'react';
import type { ManagedDevice } from '../../../shared/types/device';
import type { DiagnosticSessionSummary } from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
  sessions: DiagnosticSessionSummary[];
  activeSession: DiagnosticSessionSummary | null;
  loadedSession: DiagnosticSessionSummary | null;
  onRefreshSessions: (query?: string) => Promise<void>;
  onLoadSession: (sessionId: string) => Promise<void>;
  onUnloadSession: () => void;
  onBanner: (msg: string) => void;
}

const STATUS_BADGE: Record<DiagnosticSessionSummary['status'], string> = {
  recording: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  paused: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  stopped: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  recovered: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
};

export function DiagnosticSessionsTab({
  androidDevice,
  sessions,
  activeSession,
  loadedSession,
  onRefreshSessions,
  onLoadSession,
  onUnloadSession,
  onBanner
}: Props) {
  const [nameInput, setNameInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<DiagnosticSessionSummary | null>(null);

  const handleStart = async () => {
    const devId = androidDevice?.id ?? 'android:offline-bench';
    const created = await getAutolabApi().startDiagnosticSession(
      devId,
      nameInput.trim() || `Bench Session ${new Date().toLocaleTimeString()}`,
      notesInput.trim() || undefined
    );
    setNameInput('');
    setNotesInput('');
    onBanner(`Started diagnostic session "${created.name}".`);
    await onRefreshSessions(searchQuery);
  };

  const handleExport = async (sessionId: string) => {
    const res = await getAutolabApi().exportDiagnosticSession(sessionId);
    if (res.message) onBanner(res.message);
  };

  const handleDelete = async (sess: DiagnosticSessionSummary) => {
    const res = await getAutolabApi().deleteDiagnosticSession(sess.id);
    if (loadedSession?.id === sess.id) onUnloadSession();
    setConfirmDelete(null);
    onBanner(res.message);
    await onRefreshSessions(searchQuery);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      {/* Start / Active Session Recorder Panel */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-2.5">
        {activeSession ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
                Active Session: {activeSession.name} ({activeSession.status.toUpperCase()})
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                Device: {activeSession.deviceName} · Logs: {activeSession.logCount} · Events:{' '}
                {activeSession.eventCount} · Crashes: {activeSession.crashCount} · Shots: {activeSession.screenshotCount}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeSession.status === 'recording' ? (
                <button
                  onClick={() => void getAutolabApi().pauseDiagnosticSession()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200"
                >
                  <Pause className="h-3.5 w-3.5" /> Pause
                </button>
              ) : (
                <button
                  onClick={() => void getAutolabApi().resumeDiagnosticSession()}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                >
                  <Play className="h-3.5 w-3.5" /> Resume
                </button>
              )}
              <button
                onClick={async () => {
                  if (!androidDevice) return;
                  const res = await getAutolabApi().attachSessionScreenshot(androidDevice.id, 'Captured during diagnostic session');
                  onBanner(res.message);
                }}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" /> Attach Screenshot
              </button>
              <button
                onClick={async () => {
                  await getAutolabApi().stopDiagnosticSession();
                  await onRefreshSessions(searchQuery);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <Square className="h-3.5 w-3.5" /> Stop & Save Session
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.2fr_1.4fr_auto]">
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Session name (e.g. CarPlay BT Handover Failure Repro)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
            />
            <input
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              placeholder="Optional notes (build version, scenario, HU setup)..."
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
            />
            <button
              onClick={() => void handleStart()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
            >
              <Video className="h-3.5 w-3.5" /> Start Diagnostic Session
            </button>
          </div>
        )}
      </div>

      {/* Search Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
          <input
            value={searchQuery}
            onChange={(e) => {
              const q = e.target.value;
              setSearchQuery(q);
              void onRefreshSessions(q);
            }}
            placeholder="Search saved SQLite sessions by name, serial, device, or notes..."
            className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
        {loadedSession && (
          <button
            onClick={onUnloadSession}
            className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-200"
          >
            Unload "{loadedSession.name}"
          </button>
        )}
      </div>

      {/* Saved Sessions Table */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/60 divide-y divide-slate-800/80">
        {sessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No recorded diagnostic sessions found in SQLite yet.
          </div>
        ) : (
          sessions.map((s) => {
            const isLoaded = loadedSession?.id === s.id;
            return (
              <div
                key={s.id}
                className={`flex flex-wrap items-center justify-between gap-3 p-3 text-xs ${
                  isLoaded ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${STATUS_BADGE[s.status]}`}>
                      {s.status}
                    </span>
                    <span className="font-bold text-slate-100">{s.name}</span>
                    <span className="font-mono text-[10.5px] text-slate-400">
                      {s.deviceName} ({s.deviceSerial})
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    Started: {s.startedAt.replace('T', ' ').slice(0, 19)} · Logs: {s.logCount} · Events: {s.eventCount}{' '}
                    · Crashes: {s.crashCount} · Shots: {s.screenshotCount} · Notes: {s.annotationCount}
                  </div>
                  {s.notes && <div className="text-[11px] text-slate-300">{s.notes}</div>}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => void onLoadSession(s.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    <FolderOpen className="h-3.5 w-3.5" /> {isLoaded ? 'Loaded' : 'Load Session'}
                  </button>
                  <button
                    onClick={() => void handleExport(s.id)}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    Export Bundle
                  </button>
                  <button
                    onClick={() => setConfirmDelete(s)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-500/40 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-rose-300">Delete Diagnostic Session</h3>
            <p className="text-xs text-slate-300">
              Permanently remove session <strong>{confirmDelete.name}</strong> and its raw logcat &amp; screenshot
              artifacts from disk?
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={() => void handleDelete(confirmDelete)}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Delete Session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
