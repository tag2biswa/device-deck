import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FolderPlus,
  GripVertical,
  History,
  Play,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  Workflow
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { REGISTERED_ACTIONS } from '../../../shared/automation/actionCatalog';
import type {
  ActionCategory,
  AssertionOperator,
  AssertionType,
  AutomationTarget,
  ExecutionRunSummary,
  StepAssertion,
  TestSuite,
  WorkflowDefinition,
  WorkflowExecutionState,
  WorkflowStep
} from '../../../shared/types/automation';
import type { ManagedDevice } from '../../../shared/types/device';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';
import { ExecutionMonitorPanel } from './ExecutionMonitorPanel';

interface Props {
  androidDevice: ManagedDevice | null;
  iosDevice: ManagedDevice | null;
  activeExecution: WorkflowExecutionState | null;
  onExecutionStateChange: (state: WorkflowExecutionState | null) => void;
  onOpenWorkspace: () => void;
}

const CATEGORY_LABELS: Record<ActionCategory, string> = {
  device: 'Device Mgmt',
  android: 'Android HU',
  iphone: 'iPhone',
  carplay: 'CarPlay',
  bluetooth: 'Bluetooth',
  diagnostics: 'Diagnostics',
  control: 'Control / Wait',
  manual: 'Manual Gate'
};

let uiSeq = 0;
function nextUiId(prefix: string): string {
  uiSeq += 1;
  return `${prefix}-${uiSeq}`;
}

export function AutomationStudioPage({
  androidDevice,
  iosDevice,
  activeExecution,
  onExecutionStateChange,
  onOpenWorkspace
}: Props) {
  const [subTab, setSubTab] = useState<'builder' | 'monitor' | 'history'>('builder');
  const [banner, setBanner] = useState<string | null>(null);

  // Suites, workflows, selection & editing draft
  const [suites, setSuites] = useState<TestSuite[]>([]);
  const [selectedSuiteId, setSelectedSuiteId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [draft, setDraft] = useState<WorkflowDefinition | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [paletteCategory, setPaletteCategory] = useState<ActionCategory>('android');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Suite creation modal inline
  const [newSuiteName, setNewSuiteName] = useState('');
  const [showNewSuite, setShowNewSuite] = useState(false);

  // Execution History
  const [history, setHistory] = useState<ExecutionRunSummary[]>([]);
  const [inspectedRun, setInspectedRun] = useState<WorkflowExecutionState | null>(null);

  const loadData = useCallback(async (suiteFilter = selectedSuiteId, q = searchQuery) => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();
    const [suiteList, wfList, hist] = await Promise.all([
      api.listTestSuites(),
      api.listWorkflows(suiteFilter, q),
      api.listExecutionHistory()
    ]);
    setSuites(suiteList);
    setWorkflows(wfList);
    setHistory(hist);
    setDraft((prev) => {
      if (prev && wfList.some((w) => w.id === prev.id)) return prev;
      return wfList[0] ? structuredClone(wfList[0]) : null;
    });
  }, [selectedSuiteId, searchQuery]);

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    let cancelled = false;
    const api = getAutolabApi();
    void Promise.all([api.listTestSuites(), api.listWorkflows('ALL', ''), api.listExecutionHistory()]).then(
      ([suiteList, wfList, hist]) => {
        if (cancelled) return;
        setSuites(suiteList);
        setWorkflows(wfList);
        setHistory(hist);
        if (wfList[0]) {
          setDraft(structuredClone(wfList[0]));
          setSelectedStepId(wfList[0].steps[0]?.id ?? null);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const displayedMonitorRun = inspectedRun ?? activeExecution;

  const selectedStep = useMemo(
    () => draft?.steps.find((s) => s.id === selectedStepId) ?? null,
    [draft, selectedStepId]
  );

  const paletteActions = useMemo(
    () => REGISTERED_ACTIONS.filter((a) => a.category === paletteCategory),
    [paletteCategory]
  );

  const createNewWorkflow = () => {
    const suiteId = selectedSuiteId !== 'ALL' ? selectedSuiteId : suites[0]?.id ?? 'suite-hu-regression';
    const wf: WorkflowDefinition = {
      schemaVersion: '1.0',
      id: `wf-${Date.now()}`,
      suiteId,
      name: 'New Cross-Device Test Case',
      description: 'Custom automation workflow',
      category: 'Custom',
      tags: ['custom'],
      isBuiltin: false,
      devices: { android: 'selected-device', ios: 'selected-iphone' },
      variables: { packageName: 'com.android.settings', bluetoothDeviceName: 'iPhone' },
      timeoutMs: 300_000,
      steps: [
        {
          id: `step-${Date.now()}`,
          title: 'Verify Android HU connected',
          action: 'device.verifyConnected',
          target: 'android',
          timeoutMs: 10000
        }
      ]
    };
    setDraft(wf);
    setSelectedStepId(wf.steps[0].id);
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    const res = await getAutolabApi().saveWorkflow(draft);
    if (!res.valid || !res.workflow) {
      setBanner(`Validation error: ${res.errors.join(' | ')}`);
      return;
    }
    setDraft(structuredClone(res.workflow));
    await loadData();
    setBanner(`Saved workflow "${res.workflow.name}".`);
  };

  const handleRunWorkflow = async (workflowId: string) => {
    try {
      if (draft && draft.id === workflowId) {
        const saved = await getAutolabApi().saveWorkflow(draft);
        if (!saved.valid) {
          setBanner(`Cannot run invalid workflow: ${saved.errors.join('; ')}`);
          return;
        }
      }
      setInspectedRun(null);
      const runState = await getAutolabApi().startWorkflowRun(workflowId, {
        androidDeviceId: androidDevice?.id,
        iosDeviceId: iosDevice?.id
      });
      onExecutionStateChange(runState);
      setSubTab('monitor');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to start workflow run');
    }
  };

  const addActionToDraft = (actionName: string) => {
    if (!draft) return;
    const def = REGISTERED_ACTIONS.find((a) => a.action === actionName);
    if (!def) return;
    const params: Record<string, string | number | boolean> = {};
    for (const p of def.params) {
      if (p.defaultValue !== undefined) params[p.name] = p.defaultValue;
    }
    const newStep: WorkflowStep = {
      id: nextUiId('step'),
      title: def.label,
      action: def.action,
      target: def.defaultTarget,
      mode: 'sequential',
      params,
      timeoutMs: 20000,
      retries: 0,
      assertions: []
    };
    setDraft({ ...draft, steps: [...draft.steps, newStep] });
    setSelectedStepId(newStep.id);
  };

  const reorderStep = (fromIdx: number, toIdx: number) => {
    if (!draft || fromIdx === toIdx || toIdx < 0 || toIdx >= draft.steps.length) return;
    const next = [...draft.steps];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDraft({ ...draft, steps: next });
  };

  const updateSelectedStep = (patch: Partial<WorkflowStep>) => {
    if (!draft || !selectedStepId) return;
    setDraft({
      ...draft,
      steps: draft.steps.map((s) => (s.id === selectedStepId ? { ...s, ...patch } : s))
    });
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-4 gap-3">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100">Automation Studio &amp; Execution Engine</h1>
          <p className="text-xs text-slate-400">
            Targets: HU={androidDevice?.name ?? 'None'} · iPhone={iosDevice?.name ?? 'None'} · Schema v1.0 (Zero arbitrary scripts)
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { id: 'builder', label: 'Studio Builder', icon: Workflow },
            { id: 'monitor', label: `Execution Monitor${activeExecution ? ` (${activeExecution.status})` : ''}`, icon: Play },
            { id: 'history', label: `History (${history.length})`, icon: History }
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setSubTab(t.id as typeof subTab);
                  if (t.id === 'history') void loadData();
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  subTab === t.id ? 'bg-blue-600 text-white' : 'border border-slate-800 bg-slate-900 text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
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

      {/* TAB 1: STUDIO BUILDER */}
      {subTab === 'builder' && (
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[260px_1fr_320px]">
          {/* Left Column: Suites & Test Cases */}
          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-3 gap-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold uppercase tracking-wider text-slate-300">Suites &amp; Tests</span>
              <div className="flex gap-1">
                <button
                  onClick={() => setShowNewSuite((v) => !v)}
                  title="New Test Suite"
                  className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={createNewWorkflow}
                  title="New Test Case"
                  className="rounded bg-blue-600 p-1 text-white hover:bg-blue-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {showNewSuite && (
              <div className="flex gap-1">
                <input
                  value={newSuiteName}
                  onChange={(e) => setNewSuiteName(e.target.value)}
                  placeholder="Suite name..."
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                />
                <button
                  onClick={async () => {
                    if (!newSuiteName.trim()) return;
                    const s: TestSuite = {
                      id: `suite-${Date.now()}`,
                      name: newSuiteName.trim(),
                      description: 'Custom test suite',
                      tags: ['custom'],
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString()
                    };
                    await getAutolabApi().saveTestSuite(s);
                    setNewSuiteName('');
                    setShowNewSuite(false);
                    await loadData(s.id, searchQuery);
                    setSelectedSuiteId(s.id);
                  }}
                  className="rounded bg-emerald-600 px-2 py-1 text-white"
                >
                  Add
                </button>
              </div>
            )}

            <select
              value={selectedSuiteId}
              onChange={(e) => {
                setSelectedSuiteId(e.target.value);
                void loadData(e.target.value, searchQuery);
              }}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
            >
              <option value="ALL">All Test Suites ({suites.length})</option>
              {suites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  void loadData(selectedSuiteId, e.target.value);
                }}
                placeholder="Search test cases / tags..."
                className="w-full rounded border border-slate-700 bg-slate-950 py-1.5 pl-7 pr-2 text-xs"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5">
              {workflows.map((wf) => (
                <div
                  key={wf.id}
                  onClick={() => {
                    setDraft(structuredClone(wf));
                    setSelectedStepId(wf.steps[0]?.id ?? null);
                  }}
                  className={`cursor-pointer rounded-lg border p-2 transition ${
                    draft?.id === wf.id ? 'border-blue-500 bg-blue-500/15' : 'border-slate-800 bg-slate-950 hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold text-slate-100">{wf.name}</span>
                    {wf.isBuiltin && (
                      <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-cyan-300">TEMPLATE</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-slate-400">
                    {wf.category} · {wf.steps.length} steps
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-1.5 border-t border-slate-800 pt-2">
              <button
                onClick={async () => {
                  const res = await getAutolabApi().importWorkflowFile();
                  if (res.valid && res.workflow) {
                    setDraft(structuredClone(res.workflow));
                    await loadData();
                    setBanner(`Imported workflow "${res.workflow.name}".`);
                  } else if (res.errors.length > 0) {
                    setBanner(res.errors.join('; '));
                  }
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-slate-700 bg-slate-800 py-1.5 hover:bg-slate-700"
              >
                <Upload className="h-3 w-3" /> Import
              </button>
              <button
                onClick={async () => {
                  if (!draft) return;
                  const res = await getAutolabApi().exportWorkflowFile(draft.id);
                  if (res.message) setBanner(res.message);
                }}
                disabled={!draft}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-slate-700 bg-slate-800 py-1.5 hover:bg-slate-700 disabled:opacity-40"
              >
                <Download className="h-3 w-3" /> Export
              </button>
            </div>
          </div>

          {/* Center Column: Workflow Canvas & Action Palette */}
          <div className="flex min-h-0 flex-col gap-3">
            {draft ? (
              <>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-bold text-slate-100"
                    />
                    <button
                      onClick={() => void handleSaveDraft()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <Save className="h-3.5 w-3.5" /> Save
                    </button>
                    <button
                      onClick={async () => {
                        const copy = await getAutolabApi().duplicateWorkflow(draft.id);
                        setDraft(structuredClone(copy));
                        await loadData();
                        setBanner(`Duplicated "${copy.name}".`);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-200"
                      title="Duplicate Test Case"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {!draft.isBuiltin && (
                      <button
                        onClick={async () => {
                          await getAutolabApi().deleteWorkflow(draft.id);
                          setDraft(null);
                          await loadData();
                          setBanner('Deleted workflow.');
                        }}
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300"
                        title="Delete Workflow"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => void handleRunWorkflow(draft.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500"
                    >
                      <Play className="h-3.5 w-3.5" /> Run Test
                    </button>
                  </div>
                  <input
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    placeholder="Test case description..."
                    className="w-full rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300"
                  />
                </div>

                {/* Action Palette Categories */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 space-y-2 text-xs">
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(CATEGORY_LABELS) as ActionCategory[]).map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setPaletteCategory(cat)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                          paletteCategory === cat ? 'bg-cyan-600 text-white' : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {paletteActions.map((act) => (
                      <button
                        key={act.action}
                        onClick={() => addActionToDraft(act.action)}
                        title={act.description}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 hover:border-blue-500"
                      >
                        <Plus className="h-3 w-3 text-cyan-400" /> {act.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Draggable Workflow Steps Canvas */}
                <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                  {draft.steps.map((st, idx) => (
                    <div
                      key={st.id}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx !== null) reorderStep(dragIdx, idx);
                        setDragIdx(null);
                      }}
                      onClick={() => setSelectedStepId(st.id)}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border p-2.5 text-xs transition ${
                        selectedStepId === st.id
                          ? 'border-blue-500 bg-blue-500/15'
                          : 'border-slate-800 bg-slate-900/70 hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-600" />
                        <span className="font-mono text-slate-500">#{idx + 1}</span>
                        <span className="truncate font-semibold text-slate-100">{st.title || st.action}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                          {st.action}
                        </span>
                        {st.mode === 'parallel' && (
                          <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-mono text-[10px] text-purple-300">
                            PARALLEL:{st.parallelGroup || 'g1'}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => reorderStep(idx, idx - 1)}
                          disabled={idx === 0}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => reorderStep(idx, idx + 1)}
                          disabled={idx === draft.steps.length - 1}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            const nextSteps = draft.steps.filter((s) => s.id !== st.id);
                            setDraft({ ...draft, steps: nextSteps });
                          }}
                          className="rounded p-1 text-rose-400 hover:bg-slate-800"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="m-auto text-xs text-slate-500">Select or create a test case.</div>
            )}
          </div>

          {/* Right Column: Step Parameters, Execution Controls, Assertions & Variables */}
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
            <h3 className="font-bold uppercase tracking-wider text-slate-300">Step &amp; Variable Inspector</h3>

            {selectedStep ? (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-slate-400">Step Title</span>
                  <input
                    value={selectedStep.title ?? ''}
                    onChange={(e) => updateSelectedStep({ title: e.target.value })}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-slate-400">Target</span>
                    <select
                      value={selectedStep.target}
                      onChange={(e) => updateSelectedStep({ target: e.target.value as AutomationTarget })}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1"
                    >
                      <option value="android">android</option>
                      <option value="ios">ios</option>
                      <option value="all">all</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Mode</span>
                    <select
                      value={selectedStep.mode ?? 'sequential'}
                      onChange={(e) => updateSelectedStep({ mode: e.target.value as 'sequential' | 'parallel' })}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1"
                    >
                      <option value="sequential">sequential</option>
                      <option value="parallel">parallel</option>
                    </select>
                  </label>
                </div>

                {selectedStep.mode === 'parallel' && (
                  <label className="block space-y-1">
                    <span className="text-slate-400">Parallel Group ID</span>
                    <input
                      value={selectedStep.parallelGroup ?? 'g1'}
                      onChange={(e) => updateSelectedStep({ parallelGroup: e.target.value })}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-slate-400">Timeout (ms)</span>
                    <input
                      type="number"
                      value={selectedStep.timeoutMs ?? 20000}
                      onChange={(e) => updateSelectedStep({ timeoutMs: Number(e.target.value) })}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Retries</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={selectedStep.retries ?? 0}
                      onChange={(e) => updateSelectedStep({ retries: Number(e.target.value) })}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                    />
                  </label>
                </div>

                {/* Typed Action Parameters */}
                {(() => {
                  const def = REGISTERED_ACTIONS.find((a) => a.action === selectedStep.action);
                  if (!def || def.params.length === 0) return null;
                  return (
                    <div className="space-y-2 border-t border-slate-800 pt-2">
                      <div className="font-semibold text-slate-300">Action Parameters</div>
                      {def.params.map((p) => {
                        const val = selectedStep.params?.[p.name] ?? p.defaultValue ?? '';
                        return (
                          <label key={p.name} className="block space-y-1">
                            <span className="text-[11px] text-slate-400">{p.label}</span>
                            {p.type === 'boolean' ? (
                              <input
                                type="checkbox"
                                checked={Boolean(val)}
                                onChange={(e) =>
                                  updateSelectedStep({
                                    params: { ...(selectedStep.params ?? {}), [p.name]: e.target.checked }
                                  })
                                }
                                className="ml-2"
                              />
                            ) : p.type === 'select' ? (
                              <select
                                value={String(val)}
                                onChange={(e) =>
                                  updateSelectedStep({
                                    params: { ...(selectedStep.params ?? {}), [p.name]: e.target.value }
                                  })
                                }
                                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1"
                              >
                                {p.options?.map((o) => (
                                  <option key={o} value={o}>
                                    {o}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={p.type === 'number' ? 'number' : 'text'}
                                value={String(val)}
                                placeholder={p.placeholder}
                                onChange={(e) =>
                                  updateSelectedStep({
                                    params: {
                                      ...(selectedStep.params ?? {}),
                                      [p.name]: p.type === 'number' ? Number(e.target.value) : e.target.value
                                    }
                                  })
                                }
                                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                              />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  );
                })()}

                {/* Assertions */}
                <div className="space-y-2 border-t border-slate-800 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-300">Assertions ({selectedStep.assertions?.length ?? 0})</span>
                    <button
                      onClick={() => {
                        const nextA: StepAssertion = {
                          id: nextUiId('as'),
                          type: 'deviceConnected',
                          operator: 'true',
                          expected: 'true'
                        };
                        updateSelectedStep({ assertions: [...(selectedStep.assertions ?? []), nextA] });
                      }}
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10.5px]"
                    >
                      + Assertion
                    </button>
                  </div>
                  {(selectedStep.assertions ?? []).map((a) => (
                    <div key={a.id} className="space-y-1 rounded border border-slate-800 bg-slate-950 p-2">
                      <select
                        value={a.type}
                        onChange={(e) =>
                          updateSelectedStep({
                            assertions: (selectedStep.assertions ?? []).map((x) =>
                              x.id === a.id ? { ...x, type: e.target.value as AssertionType } : x
                            )
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px]"
                      >
                        {[
                          'deviceConnected',
                          'appInstalled',
                          'appRunning',
                          'bluetoothEnabled',
                          'bluetoothBonded',
                          'bluetoothConnected',
                          'carplayConnected',
                          'logPatternExists',
                          'logPatternAbsent',
                          'uiElementExists',
                          'screenshotCaptured',
                          'fileExists',
                          'commandOutputMatches',
                          'variableEquals'
                        ].map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-1">
                        <select
                          value={a.operator}
                          onChange={(e) =>
                            updateSelectedStep({
                              assertions: (selectedStep.assertions ?? []).map((x) =>
                                x.id === a.id ? { ...x, operator: e.target.value as AssertionOperator } : x
                              )
                            })
                          }
                          className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px]"
                        >
                          <option value="true">true</option>
                          <option value="false">false</option>
                          <option value="equals">equals</option>
                          <option value="contains">contains</option>
                          <option value="matchesRegex">matchesRegex</option>
                        </select>
                        <input
                          value={a.expected}
                          onChange={(e) =>
                            updateSelectedStep({
                              assertions: (selectedStep.assertions ?? []).map((x) =>
                                x.id === a.id ? { ...x, expected: e.target.value } : x
                              )
                            })
                          }
                          placeholder="Expected"
                          className="flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-slate-500">Click any step to configure parameters, retries, timeouts, and assertions.</div>
            )}

            {/* Workflow Variables */}
            {draft && (
              <div className="mt-2 border-t border-slate-800 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase tracking-wider text-slate-300">Workflow Variables</span>
                  <button
                    onClick={() => {
                      const k = `var${Object.keys(draft.variables).length + 1}`;
                      setDraft({ ...draft, variables: { ...draft.variables, [k]: '' } });
                    }}
                    className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10.5px]"
                  >
                    + Var
                  </button>
                </div>
                {Object.entries(draft.variables).map(([k, v]) => (
                  <div key={k} className="flex gap-1">
                    <span className="w-28 truncate rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-cyan-300">
                      {k}
                    </span>
                    <input
                      value={v}
                      onChange={(e) => setDraft({ ...draft, variables: { ...draft.variables, [k]: e.target.value } })}
                      className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LIVE EXECUTION MONITOR */}
      {subTab === 'monitor' && (
        <ExecutionMonitorPanel
          execution={displayedMonitorRun}
          onPause={() => void getAutolabApi().pauseWorkflowRun()}
          onResume={() => void getAutolabApi().resumeWorkflowRun()}
          onCancel={() => void getAutolabApi().cancelWorkflowRun()}
          onRetryFailed={(wfId) => void handleRunWorkflow(wfId)}
          onResolveManual={(ok, note) => void getAutolabApi().resolveManualIntervention(ok, note)}
          onOpenWorkspace={onOpenWorkspace}
        />
      )}

      {/* TAB 3: EXECUTION HISTORY */}
      {subTab === 'history' && (
        <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/60 divide-y divide-slate-800/80 text-xs">
          {history.length === 0 ? (
            <div className="p-10 text-center text-slate-500">No workflow executions recorded in SQLite yet.</div>
          ) : (
            history.map((run) => (
              <div key={run.runId} className="flex flex-wrap items-center justify-between gap-3 p-3 hover:bg-slate-800/40">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                      {run.status}
                    </span>
                    <span className="font-bold text-slate-100">{run.workflowName}</span>
                    <span className="text-slate-400">({run.suiteName})</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    {run.startedAt.replace('T', ' ').slice(0, 19)} · {(run.durationMs / 1000).toFixed(1)}s · Steps:{' '}
                    {run.passedSteps}/{run.totalSteps} passed · Artifacts: {run.artifactsDir}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={async () => {
                      const detail = await getAutolabApi().getExecutionDetail(run.runId);
                      if (detail) {
                        setInspectedRun(detail);
                        setSubTab('monitor');
                      }
                    }}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
                  >
                    Inspect Run
                  </button>
                  <button
                    onClick={async () => {
                      await getAutolabApi().deleteExecutionRun(run.runId);
                      await loadData();
                    }}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
