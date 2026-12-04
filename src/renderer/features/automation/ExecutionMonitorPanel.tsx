import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  RotateCcw,
  Square,
  XCircle
} from 'lucide-react';
import { useState } from 'react';
import type { AutomationStatus, WorkflowExecutionState } from '../../../shared/types/automation';

interface Props {
  execution: WorkflowExecutionState | null;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onRetryFailed: (workflowId: string) => void;
  onResolveManual: (confirmed: boolean, note?: string) => void;
  onOpenWorkspace: () => void;
}

const STATUS_STYLE: Record<AutomationStatus, string> = {
  PENDING: 'border-slate-700 bg-slate-800 text-slate-300',
  RUNNING: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
  PASSED: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  FAILED: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  SKIPPED: 'border-slate-700 bg-slate-900 text-slate-500',
  WAITING: 'border-amber-500/50 bg-amber-500/20 text-amber-200',
  PAUSED: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  CANCELLED: 'border-slate-600 bg-slate-800 text-slate-300',
  TIMED_OUT: 'border-orange-500/40 bg-orange-500/15 text-orange-300'
};

export function ExecutionMonitorPanel({
  execution,
  onPause,
  onResume,
  onCancel,
  onRetryFailed,
  onResolveManual,
  onOpenWorkspace
}: Props) {
  const [manualNote, setManualNote] = useState('');

  if (!execution) {
    return (
      <div className="flex-1 rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-xs text-slate-500">
        No workflow execution selected or running. Choose a test case in Studio Builder and click <strong>Run Test</strong>.
      </div>
    );
  }

  const completedCount = execution.steps.filter((s) =>
    ['PASSED', 'FAILED', 'SKIPPED', 'CANCELLED', 'TIMED_OUT'].includes(s.status)
  ).length;
  const pct = execution.totalSteps > 0 ? Math.round((completedCount / execution.totalSteps) * 100) : 0;
  const isActive = ['RUNNING', 'WAITING', 'PAUSED'].includes(execution.status);
  const canRetry = ['FAILED', 'TIMED_OUT', 'CANCELLED'].includes(execution.status);

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3 overflow-y-auto text-xs">
      {/* Summary Header Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className={`rounded border px-2 py-0.5 font-mono text-[10.5px] font-bold ${STATUS_STYLE[execution.status]}`}>
                {execution.status}
              </span>
              <h2 className="text-sm font-bold text-slate-100">{execution.workflowName}</h2>
              <span className="text-[11px] text-slate-400">({execution.suiteName})</span>
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">
              Run: {execution.runId} · Started: {execution.startedAt.replace('T', ' ').slice(0, 19)} · Duration:{' '}
              {(execution.durationMs / 1000).toFixed(1)}s · Retries: {execution.retryCount} · Target:{' '}
              {execution.currentTarget ?? 'all'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isActive && execution.status !== 'PAUSED' && (
              <button
                onClick={onPause}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200"
              >
                <Pause className="h-3.5 w-3.5" /> Pause
              </button>
            )}
            {execution.status === 'PAUSED' && (
              <button
                onClick={onResume}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
              >
                <Play className="h-3.5 w-3.5" /> Resume
              </button>
            )}
            {isActive && (
              <button
                onClick={onCancel}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            )}
            {canRetry && (
              <button
                onClick={() => onRetryFailed(execution.workflowId)}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Retry Failed Test
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>
              Progress: {completedCount} / {execution.totalSteps} steps
            </span>
            <span>{pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all ${
                execution.status === 'FAILED' || execution.status === 'TIMED_OUT'
                  ? 'bg-rose-500'
                  : execution.status === 'PASSED'
                    ? 'bg-emerald-500'
                    : 'bg-blue-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {execution.failureReason && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-200">
            Failure Reason: {execution.failureReason}
          </div>
        )}
      </div>

      {/* Active Manual Intervention Panel */}
      {execution.activeManualIntervention && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <AlertTriangle className="h-5 w-5 text-amber-300" />
              <span>{execution.activeManualIntervention.title}</span>
            </div>
            <button
              onClick={onOpenWorkspace}
              className="rounded-lg border border-amber-400/50 bg-slate-900 px-2.5 py-1 text-xs text-amber-200 hover:bg-slate-800"
            >
              Inspect Devices in Workspace
            </button>
          </div>
          <p className="whitespace-pre-wrap rounded-lg border border-amber-500/30 bg-slate-950/70 p-3 text-slate-100">
            {execution.activeManualIntervention.instruction}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
              placeholder="Optional observation note (recorded in report)..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
            />
            <button
              onClick={() => {
                onResolveManual(true, manualNote);
                setManualNote('');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Confirm &amp; Resume
            </button>
            <button
              onClick={() => {
                onResolveManual(false, manualNote);
                setManualNote('');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-4 py-1.5 font-semibold text-white hover:bg-rose-500"
            >
              <XCircle className="h-3.5 w-3.5" /> Reject Step
            </button>
          </div>
        </div>
      )}

      {/* Steps Timeline & Evidence */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
          <h3 className="font-bold uppercase tracking-wider text-slate-300">Step Execution Trace</h3>
          {execution.steps.map((st, idx) => (
            <div key={st.stepId} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-slate-500">#{idx + 1}</span>
                  <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${STATUS_STYLE[st.status]}`}>
                    {st.status}
                  </span>
                  <span className="truncate font-semibold text-slate-100">{st.title}</span>
                  <span className="font-mono text-[10px] text-cyan-400">[{st.target}]</span>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-slate-400 shrink-0">
                  <Clock className="h-3 w-3" /> {st.durationMs}ms {st.attempts > 1 ? `(${st.attempts} tries)` : ''}
                </span>
              </div>
              <div className="text-[11px] text-slate-300">{st.message}</div>
              {st.assertions.length > 0 && (
                <div className="mt-1 space-y-1 border-t border-slate-800/80 pt-1">
                  {st.assertions.map((a) => (
                    <div
                      key={a.id}
                      className={`text-[10.5px] font-mono ${a.passed ? 'text-emerald-300' : 'text-rose-300'}`}
                    >
                      [{a.passed ? 'PASS' : a.unavailable ? 'UNAVAILABLE' : 'FAIL'}] {a.type}: {a.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
          <h3 className="font-bold uppercase tracking-wider text-slate-300">
            Collected Evidence ({execution.evidence.length})
          </h3>
          <div className="font-mono text-[10.5px] text-slate-400 break-all">
            Artifacts Folder: {execution.artifactsDir}
          </div>
          {execution.evidence.length === 0 ? (
            <div className="py-6 text-center text-slate-500">No step artifacts captured yet.</div>
          ) : (
            <div className="space-y-1.5">
              {execution.evidence.map((ev) => (
                <div key={ev.id} className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                      {ev.kind}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">{ev.stepId}</span>
                  </div>
                  <div className="mt-1 text-slate-200">{ev.summary}</div>
                  {ev.filePath && (
                    <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500" title={ev.filePath}>
                      {ev.filePath}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
