import { AlertTriangle, Download, FileDiff, FolderSearch } from 'lucide-react';
import { useState } from 'react';
import type { DiagnosticSessionSummary, SessionComparisonResult } from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  sessions: DiagnosticSessionSummary[];
  onBanner: (msg: string) => void;
}

export function LogComparisonTab({ sessions, onBanner }: Props) {
  const [baselineId, setBaselineId] = useState(sessions[1]?.id ?? sessions[0]?.id ?? '');
  const [targetId, setTargetId] = useState(sessions[0]?.id ?? '');
  const [result, setResult] = useState<SessionComparisonResult | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCompareSessions = async () => {
    if (!baselineId || !targetId) return;
    setBusy(true);
    try {
      const res = await getAutolabApi().compareDiagnosticSessions(baselineId, targetId);
      setResult(res);
    } catch (err) {
      onBanner(err instanceof Error ? err.message : 'Comparison failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCompareFiles = async () => {
    setBusy(true);
    try {
      const res = await getAutolabApi().compareLogFiles();
      if (res) setResult(res);
    } catch (err) {
      onBanner(err instanceof Error ? err.message : 'File comparison failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3 overflow-y-auto">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400">Baseline (A):</span>
          <select
            value={baselineId}
            onChange={(e) => setBaselineId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">Select session A...</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.logCount} logs)
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-slate-400">Target (B):</span>
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
          >
            <option value="">Select session B...</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.logCount} logs)
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={() => void handleCompareSessions()}
          disabled={busy || !baselineId || !targetId}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
        >
          <FileDiff className="h-3.5 w-3.5" /> Compare Sessions
        </button>

        <button
          onClick={() => void handleCompareFiles()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700"
        >
          <FolderSearch className="h-3.5 w-3.5" /> Compare External Log Files
        </button>

        {result && (
          <button
            onClick={async () => {
              const r = await getAutolabApi().exportComparisonReport(result);
              if (r.message) onBanner(r.message);
            }}
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200"
          >
            <Download className="h-3.5 w-3.5" /> Export Markdown
          </button>
        )}
      </div>

      {!result ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-xs text-slate-500">
          Select two recorded Diagnostic Sessions (e.g., before/after APK install or successful vs failed Bluetooth pairing), or compare two external logcat files.
        </div>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{result.correlationNotice}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] uppercase text-slate-400">Baseline (A): {result.baselineName}</div>
              <div className="mt-1 font-mono text-slate-100">
                {result.baselineTotalLogs} logs · {result.baselineDurationLabel}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] uppercase text-slate-400">Target (B): {result.targetName}</div>
              <div className="mt-1 font-mono text-slate-100">
                {result.targetTotalLogs} logs · {result.targetDurationLabel}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {/* Level Deltas */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <h3 className="mb-2 font-bold uppercase text-slate-300">Priority Level Counts</h3>
              <table className="w-full font-mono text-[11px]">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th>Lvl</th>
                    <th>A</th>
                    <th>B</th>
                    <th>Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {result.levelCounts.map((l) => (
                    <tr key={l.level}>
                      <td className="py-1 font-bold">{l.level}</td>
                      <td>{l.baselineCount}</td>
                      <td>{l.targetCount}</td>
                      <td className={l.delta > 0 ? 'text-amber-300' : l.delta < 0 ? 'text-emerald-300' : 'text-slate-500'}>
                        {l.delta > 0 ? `+${l.delta}` : l.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Event Deltas */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <h3 className="mb-2 font-bold uppercase text-slate-300">Event Category Diff</h3>
              {result.eventCategoryCounts.length === 0 ? (
                <div className="text-slate-500">No detected events in either dataset.</div>
              ) : (
                <table className="w-full font-mono text-[11px]">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th>Category</th>
                      <th>A</th>
                      <th>B</th>
                      <th>Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {result.eventCategoryCounts.map((c) => (
                      <tr key={c.category}>
                        <td className="py-1">{c.category}</td>
                        <td>{c.baselineCount}</td>
                        <td>{c.targetCount}</td>
                        <td className={c.delta > 0 ? 'text-rose-300' : c.delta < 0 ? 'text-emerald-300' : 'text-slate-500'}>
                          {c.delta > 0 ? `+${c.delta}` : c.delta}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Automotive Keywords */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <h3 className="mb-2 font-bold uppercase text-slate-300">Automotive Keywords</h3>
              <table className="w-full font-mono text-[11px]">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th>Keyword</th>
                    <th>A</th>
                    <th>B</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {result.keywordCounts.map((k) => (
                    <tr key={k.keyword}>
                      <td className="py-1 text-cyan-300">{k.keyword}</td>
                      <td>{k.baselineCount}</td>
                      <td>{k.targetCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-rose-500/30 bg-slate-900/60 p-3">
              <h3 className="mb-2 font-bold uppercase text-rose-300">
                New Error Signatures in Target B ({result.newErrorsInTarget.length})
              </h3>
              <div className="max-h-56 overflow-y-auto space-y-1.5 font-mono text-[11px]">
                {result.newErrorsInTarget.map((e, i) => (
                  <div key={i} className="rounded border border-slate-800 bg-slate-950 p-2">
                    <span className="text-rose-300">({e.targetCount}×)</span> {e.signatureOrMessage}
                  </div>
                ))}
                {result.newErrorsInTarget.length === 0 && (
                  <div className="text-slate-500">No newly introduced E/F error signatures.</div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-slate-900/60 p-3">
              <h3 className="mb-2 font-bold uppercase text-emerald-300">
                Errors Present Only in Baseline A ({result.missingErrorsFromBaseline.length})
              </h3>
              <div className="max-h-56 overflow-y-auto space-y-1.5 font-mono text-[11px]">
                {result.missingErrorsFromBaseline.map((e, i) => (
                  <div key={i} className="rounded border border-slate-800 bg-slate-950 p-2">
                    <span className="text-emerald-300">({e.baselineCount}×)</span> {e.signatureOrMessage}
                  </div>
                ))}
                {result.missingErrorsFromBaseline.length === 0 && (
                  <div className="text-slate-500">All baseline errors also appear in Target B.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
