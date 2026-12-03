import { ArrowDown, ArrowUp, CheckCircle2, Play, Plus, Save, ShieldAlert, Square, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Device, TestRun, Workflow, WorkflowStep } from '../types';

interface Props {
  androidDevice: Device | null;
  iosDevice: Device | null;
  activeRunId: string | null;
  manualGate: { runId: string; stepId: string; instructions: string } | null;
  onRunStarted: (runId: string) => void;
  onGateResolved: () => void;
  onOpenReport: (runId: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const ACTION_PALETTE: Array<{ label: string; target: 'android' | 'ios' | 'cross'; action: string; defaultParams: Record<string, unknown> }> = [
  { label: 'Android: Verify Connection', target: 'android', action: 'verifyConnection', defaultParams: {} },
  { label: 'Android: Launch App', target: 'android', action: 'launchApp', defaultParams: { packageName: 'com.android.settings' } },
  { label: 'Android: Tap Coordinates', target: 'android', action: 'tap', defaultParams: { x: 540, y: 1200 } },
  { label: 'Android: Swipe', target: 'android', action: 'swipe', defaultParams: { x1: 500, y1: 1400, x2: 500, y2: 600, duration: 300 } },
  { label: 'Android: Input Text', target: 'android', action: 'inputText', defaultParams: { text: 'AutoLab' } },
  { label: 'Android: Press Key', target: 'android', action: 'key', defaultParams: { key: 'KEYCODE_HOME' } },
  { label: 'Android: ADB Shell + Assert', target: 'android', action: 'shell', defaultParams: { command: 'getprop ro.product.model', assertContains: '' } },
  { label: 'Android: Wait for UI Element', target: 'android', action: 'waitForUiElement', defaultParams: { text: 'Bluetooth', tapOnFound: false } },
  { label: 'Android: Validate Package', target: 'android', action: 'validatePackage', defaultParams: { packageName: 'com.android.settings' } },
  { label: 'Android: Verify Bluetooth State', target: 'android', action: 'verifyBluetoothState', defaultParams: { requireEnabled: true, requireBondedOrConnected: false } },
  { label: 'Android: Capture Screenshot', target: 'android', action: 'screenshot', defaultParams: { label: 'shot' } },
  { label: 'iPhone: Verify Connection', target: 'ios', action: 'verifyConnection', defaultParams: {} },
  { label: 'iPhone: Capture Screenshot', target: 'ios', action: 'screenshot', defaultParams: { label: 'ios-shot' } },
  { label: 'iPhone: WDA Launch App', target: 'ios', action: 'launchApp', defaultParams: { bundleId: 'com.apple.Preferences' } },
  { label: 'Cross: Wait for Both Devices', target: 'cross', action: 'waitForBoth', defaultParams: {} },
  { label: 'Cross: Capture Both Screens', target: 'cross', action: 'captureBothScreens', defaultParams: { label: 'sync' } },
  { label: 'Cross: Manual Intervention Gate', target: 'cross', action: 'manualGate', defaultParams: { instructions: 'Perform manual step on device, then click Continue & Verify.' } },
  { label: 'Cross: Wait (ms)', target: 'cross', action: 'wait', defaultParams: { ms: 1500 } }
];

export function AutomationStudio({
  androidDevice,
  iosDevice,
  activeRunId,
  manualGate,
  onRunStarted,
  onGateResolved,
  onOpenReport,
  onNotify
}: Props) {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<Workflow | null>(null);
  const [liveRun, setLiveRun] = useState<TestRun | null>(null);
  const [gateNote, setGateNote] = useState('');

  const loadWorkflows = async () => {
    const res = await api.getWorkflows();
    setWorkflows(res.workflows);
    if (!selectedId && res.workflows.length > 0) {
      setSelectedId(res.workflows[0].id);
      setDraft(structuredClone(res.workflows[0]));
    }
  };

  useEffect(() => {
    loadWorkflows();
  }, []);

  useEffect(() => {
    if (!activeRunId) return;
    const poll = setInterval(async () => {
      try {
        const res = await api.getRunDetail(activeRunId);
        setLiveRun(res.run);
        if (res.run.status !== 'running') {
          clearInterval(poll);
        }
      } catch {
        // ignore
      }
    }, 900);
    return () => clearInterval(poll);
  }, [activeRunId]);

  const selectWorkflow = (wf: Workflow) => {
    setSelectedId(wf.id);
    setDraft(structuredClone(wf));
  };

  const addBlock = (tpl: (typeof ACTION_PALETTE)[number]) => {
    if (!draft) return;
    const step: WorkflowStep = {
      id: `step-${Date.now().toString(36)}`,
      title: tpl.label,
      target: tpl.target,
      action: tpl.action,
      params: { ...tpl.defaultParams },
      timeoutMs: 15000,
      retries: 0
    };
    setDraft({ ...draft, steps: [...draft.steps, step] });
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    if (!draft) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draft.steps.length) return;
    const arr = [...draft.steps];
    const [item] = arr.splice(index, 1);
    arr.splice(nextIdx, 0, item);
    setDraft({ ...draft, steps: arr });
  };

  const handleSave = async () => {
    if (!draft) return;
    try {
      const payload = draft.isBuiltin
        ? { ...draft, id: undefined, name: `${draft.name} (Custom)`, isBuiltin: false }
        : draft;
      const res = await api.saveWorkflow(payload);
      onNotify(`Saved workflow "${res.workflow.name}"`);
      await loadWorkflows();
      selectWorkflow(res.workflow);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleRun = async () => {
    if (!draft) return;
    try {
      const res = await api.startRun({
        workflowInline: draft,
        androidId: androidDevice?.id || null,
        iosId: iosDevice?.id || null,
        parameters: draft.parameters
      });
      onRunStarted(res.runId);
      const detail = await api.getRunDetail(res.runId);
      setLiveRun(detail.run);
      onNotify(`Started automation run ${res.runId}`);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Automation Studio</h1>
          <div className="page-sub">Visual cross-device workflow builder with retries, timeouts, assertions, and manual iOS intervention gates</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-sm"
            onClick={() =>
              selectWorkflow({
                id: '',
                name: 'New Automotive Test Scenario',
                description: 'Custom dual-device workflow',
                parameters: {},
                steps: []
              })
            }
          >
            <Plus size={12} /> New Workflow
          </button>
          <button className="btn btn-sm" onClick={handleSave} disabled={!draft}>
            <Save size={12} /> Save
          </button>
          {liveRun?.status === 'running' ? (
            <button className="btn btn-sm btn-danger" onClick={() => api.abortRun(liveRun.id)}>
              <Square size={12} /> Abort Run
            </button>
          ) : (
            <button className="btn btn-sm btn-primary" onClick={handleRun} disabled={!draft || draft.steps.length === 0}>
              <Play size={12} /> Execute Workflow
            </button>
          )}
        </div>
      </div>

      {/* Manual Intervention Banner */}
      {manualGate && (
        <div className="panel-card" style={{ borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.12)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#fbbf24' }}>
            <ShieldAlert size={16} />
            Manual Intervention Required (Run {manualGate.runId})
          </div>
          <div>{manualGate.instructions}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Optional verification note (e.g. Passkey 482910 matched on iPhone)"
              value={gateNote}
              onChange={(e) => setGateNote(e.target.value)}
            />
            <button
              className="btn btn-sm btn-primary"
              onClick={async () => {
                await api.resolveManualGate(manualGate.runId, true, gateNote);
                setGateNote('');
                onGateResolved();
              }}
            >
              <CheckCircle2 size={13} /> Continue &amp; Verify
            </button>
            <button
              className="btn btn-sm btn-danger"
              onClick={async () => {
                await api.resolveManualGate(manualGate.runId, false, gateNote || 'Failed manual check');
                setGateNote('');
                onGateResolved();
              }}
            >
              <XCircle size={13} /> Mark Failed
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr 330px', gap: 14, minHeight: 0, flex: 1 }}>
        {/* Workflow List & Action Palette */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto' }}>
          <div className="panel-card">
            <strong style={{ display: 'block', marginBottom: 8 }}>Saved Workflows</strong>
            {workflows.map((wf) => (
              <div
                key={wf.id}
                className={`device-card ${selectedId === wf.id ? 'active' : ''}`}
                onClick={() => selectWorkflow(wf)}
              >
                <div style={{ fontWeight: 600 }}>{wf.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {wf.steps.length} steps {wf.isBuiltin ? '· Built-in' : ''}
                </div>
              </div>
            ))}
          </div>

          <div className="panel-card">
            <strong style={{ display: 'block', marginBottom: 8 }}>Add Action Block</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {ACTION_PALETTE.map((tpl) => (
                <button key={tpl.label} className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => addBlock(tpl)}>
                  <Plus size={11} /> {tpl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Center Sequence Editor */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
          {draft ? (
            <>
              <div className="grid-2">
                <input
                  className="input"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Workflow Name"
                />
                <input
                  className="input"
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder="Description"
                />
              </div>

              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Target Android HU: <b>{androidDevice?.name || 'None'}</b> · Target iPhone: <b>{iosDevice?.name || 'None'}</b>
              </div>

              {draft.steps.map((step, idx) => (
                <div key={step.id} className="device-card" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                      <span className="mono" style={{ color: '#38bdf8' }}>#{idx + 1}</span>
                      <input
                        className="input"
                        style={{ padding: '4px 8px' }}
                        value={step.title}
                        onChange={(e) => {
                          const steps = [...draft.steps];
                          steps[idx] = { ...step, title: e.target.value };
                          setDraft({ ...draft, steps });
                        }}
                      />
                      <span className="status-pill offline">{step.target}:{step.action}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button className="btn btn-sm btn-icon" onClick={() => moveStep(idx, -1)}><ArrowUp size={11} /></button>
                      <button className="btn btn-sm btn-icon" onClick={() => moveStep(idx, 1)}><ArrowDown size={11} /></button>
                      <button
                        className="btn btn-sm btn-icon btn-danger"
                        onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, i) => i !== idx) })}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                    <input
                      className="input mono"
                      style={{ flex: 1, fontSize: 11 }}
                      value={JSON.stringify(step.params)}
                      onChange={(e) => {
                        try {
                          const parsed = JSON.parse(e.target.value);
                          const steps = [...draft.steps];
                          steps[idx] = { ...step, params: parsed };
                          setDraft({ ...draft, steps });
                        } catch {
                          // allow editing until valid JSON
                        }
                      }}
                    />
                    <label style={{ fontSize: 11 }}>
                      Timeout(ms)
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: 78, marginLeft: 4, padding: '3px 6px' }}
                        value={step.timeoutMs || 15000}
                        onChange={(e) => {
                          const steps = [...draft.steps];
                          steps[idx] = { ...step, timeoutMs: Number(e.target.value) };
                          setDraft({ ...draft, steps });
                        }}
                      />
                    </label>
                    <label style={{ fontSize: 11 }}>
                      Retries
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: 52, marginLeft: 4, padding: '3px 6px' }}
                        value={step.retries || 0}
                        onChange={(e) => {
                          const steps = [...draft.steps];
                          steps[idx] = { ...step, retries: Number(e.target.value) };
                          setDraft({ ...draft, steps });
                        }}
                      />
                    </label>
                  </div>
                </div>
              ))}
            </>
          ) : null}
        </div>

        {/* Live Execution Monitor */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Live Execution</strong>
            {liveRun && <span className={`status-pill ${liveRun.status}`}>{liveRun.status}</span>}
          </div>

          {!liveRun ? (
            <div style={{ color: 'var(--text-muted)' }}>Click "Execute Workflow" to run against your connected Android HU and iPhone.</div>
          ) : (
            <>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Run: {liveRun.id} {liveRun.durationMs ? `· ${liveRun.durationMs} ms` : ''}
              </div>
              {(liveRun.steps || []).map((st) => (
                <div key={st.id} style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 12 }}>#{st.stepIndex + 1} {st.title}</span>
                    <span className={`status-pill ${st.status}`}>{st.status}</span>
                  </div>
                  {st.error && <div style={{ color: '#fca5a5', fontSize: 11, marginTop: 4 }}>{st.error}</div>}
                </div>
              ))}
              {liveRun.status !== 'running' && (
                <button className="btn btn-sm btn-primary" onClick={() => onOpenReport(liveRun.id)}>
                  View Full Report &amp; Artifacts
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
