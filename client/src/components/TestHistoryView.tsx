import { Download, ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { TestRun } from '../types';

interface Props {
  selectedRunId: string | null;
  onSelectRunId: (id: string | null) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function TestHistoryView({ selectedRunId, onSelectRunId, onNotify }: Props) {
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [detail, setDetail] = useState<TestRun | null>(null);

  const loadRuns = async () => {
    try {
      const res = await api.getRuns(60);
      setRuns(res.runs);
      const targetId = selectedRunId || res.runs[0]?.id;
      if (targetId) {
        const d = await api.getRunDetail(targetId);
        setDetail(d.run);
      }
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  useEffect(() => {
    loadRuns();
  }, [selectedRunId]);

  const selectRun = async (id: string) => {
    onSelectRunId(id);
    try {
      const d = await api.getRunDetail(id);
      setDetail(d.run);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Test Execution History &amp; Reports</h1>
          <div className="page-sub">Inspect past automation runs, step screenshots, logs, and export self-contained HTML / JSON reports</div>
        </div>
        <button className="btn btn-sm" onClick={loadRuns}>
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 14, flex: 1, minHeight: 0 }}>
        <div className="panel-card" style={{ overflow: 'auto' }}>
          {runs.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>No test executions recorded yet.</div>
          ) : (
            runs.map((r) => (
              <div
                key={r.id}
                className={`device-card ${detail?.id === r.id ? 'active' : ''}`}
                onClick={() => selectRun(r.id)}
              >
                <div className="device-card-top">
                  <strong style={{ fontSize: 12.5 }}>{r.workflowName}</strong>
                  <span className={`status-pill ${r.status}`}>{r.status}</span>
                </div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {r.startedAt.slice(0, 19).replace('T', ' ')} · {r.durationMs || 0} ms
                </div>
              </div>
            ))
          )}
        </div>

        <div className="panel-card" style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!detail ? (
            <div style={{ color: 'var(--text-muted)' }}>Select an execution on the left to inspect its report.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16 }}>{detail.workflowName}</h2>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {detail.id} · {detail.durationMs || 0} ms · Android: {detail.androidDevice?.name || 'None'} · iPhone: {detail.iosDevice?.name || 'None'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <a className="btn btn-sm btn-primary" href={`/api/runs/${encodeURIComponent(detail.id)}/report.html`} target="_blank" rel="noreferrer">
                    <ExternalLink size={12} /> Open HTML Report
                  </a>
                  <a className="btn btn-sm" href={`/api/runs/${encodeURIComponent(detail.id)}/report.json`} download>
                    <Download size={12} /> Export JSON
                  </a>
                </div>
              </div>

              {(detail.steps || []).map((st) => (
                <div key={st.id} style={{ padding: 10, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span>
                      <span className="mono" style={{ color: '#38bdf8', marginRight: 6 }}>#{st.stepIndex + 1}</span>
                      <strong>{st.title}</strong>
                      <span className="status-pill offline" style={{ marginLeft: 8 }}>{st.target}:{st.action}</span>
                    </span>
                    <span className={`status-pill ${st.status}`}>{st.status} ({st.durationMs}ms)</span>
                  </div>
                  {st.error && (
                    <div style={{ marginTop: 6, padding: '6px 8px', borderRadius: 6, background: 'var(--red-soft)', color: '#fecaca' }}>
                      {st.error}
                    </div>
                  )}
                  {(st.screenshotAndroid || st.screenshotIos) && (
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
                      {st.screenshotAndroid && (
                        <div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>Android HU Screenshot</div>
                          <img
                            src={api.getArtifactUrl(detail.id, st.screenshotAndroid)}
                            alt="Android step"
                            style={{ maxHeight: 220, borderRadius: 6, border: '1px solid var(--border)' }}
                          />
                        </div>
                      )}
                      {st.screenshotIos && (
                        <div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>iPhone Screenshot</div>
                          <img
                            src={api.getArtifactUrl(detail.id, st.screenshotIos)}
                            alt="iPhone step"
                            style={{ maxHeight: 220, borderRadius: 6, border: '1px solid var(--border)' }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
