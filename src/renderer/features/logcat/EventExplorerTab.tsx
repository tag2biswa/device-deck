import { AlertTriangle, Plus, Radio, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  AUTOMOTIVE_DOMAIN_LABELS,
  AUTOMOTIVE_SUB_PROFILES,
  buildCarplayFilterPattern
} from '../../../shared/diagnostics/logProfiles';
import type {
  AutomotiveProfileDomain,
  DetectedDiagnosticEvent,
  DiagnosticEventCategory,
  DiagnosticSeverity,
  DiagnosticSettingsConfig,
  EventDetectionRule,
  LogFilterConfig
} from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  events: DetectedDiagnosticEvent[];
  rules: EventDetectionRule[];
  settings: DiagnosticSettingsConfig;
  onRulesChanged: (next: EventDetectionRule[]) => void;
  onClearEvents: () => void;
  onApplyProfileToAnalyzer: (filter: Partial<LogFilterConfig>) => void;
  onJumpToLogEntry: (entryId: string) => void;
  onBanner: (msg: string) => void;
}

const SEVERITY_STYLES: Record<DiagnosticSeverity, string> = {
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  critical: 'border-rose-500 bg-rose-600/20 text-rose-200 font-bold'
};

export function EventExplorerTab({
  events,
  rules,
  settings,
  onRulesChanged,
  onClearEvents,
  onApplyProfileToAnalyzer,
  onJumpToLogEntry,
  onBanner
}: Props) {
  const [selectedDomain, setSelectedDomain] = useState<AutomotiveProfileDomain>('bluetooth');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DiagnosticEventCategory>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | DiagnosticSeverity>('ALL');
  const [selectedEvent, setSelectedEvent] = useState<DetectedDiagnosticEvent | null>(null);
  const [showRuleForm, setShowRuleForm] = useState(false);

  // Custom rule draft
  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState<DiagnosticEventCategory>('custom');
  const [ruleSeverity, setRuleSeverity] = useState<DiagnosticSeverity>('warning');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleRegex, setRuleRegex] = useState(true);

  const subProfiles = useMemo(
    () => AUTOMOTIVE_SUB_PROFILES.filter((p) => p.domain === selectedDomain),
    [selectedDomain]
  );

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (categoryFilter !== 'ALL' && ev.category !== categoryFilter) return false;
      if (severityFilter !== 'ALL' && ev.severity !== severityFilter) return false;
      return true;
    });
  }, [events, categoryFilter, severityFilter]);

  const handleToggleRule = async (rule: EventDetectionRule) => {
    const next = await getAutolabApi().saveEventRule({ ...rule, enabled: !rule.enabled });
    onRulesChanged(next);
  };

  const handleAddRule = async () => {
    if (!ruleName.trim() || !rulePattern.trim()) return;
    const newRule: EventDetectionRule = {
      id: `custom-rule-${Date.now()}`,
      name: ruleName.trim(),
      category: ruleCategory,
      severity: ruleSeverity,
      pattern: rulePattern.trim(),
      regex: ruleRegex,
      enabled: true,
      builtin: false,
      explanationTemplate: `Matched custom rule "${ruleName.trim()}"`
    };
    const next = await getAutolabApi().saveEventRule(newRule);
    onRulesChanged(next);
    setRuleName('');
    setRulePattern('');
    setShowRuleForm(false);
    onBanner(`Added event detection rule "${newRule.name}".`);
  };

  const handleDeleteRule = async (id: string) => {
    const next = await getAutolabApi().deleteEventRule(id);
    onRulesChanged(next);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3 overflow-y-auto">
      {/* Automotive Diagnostic Profiles Matrix */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Automotive Log Analyzer Profiles
            </h2>
            <p className="text-[11px] text-slate-400">
              Launch pre-configured domain profiles in Live Log Analyzer. CarPlay tags are configurable in Settings.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(AUTOMOTIVE_DOMAIN_LABELS) as AutomotiveProfileDomain[]).map((dom) => (
              <button
                key={dom}
                onClick={() => setSelectedDomain(dom)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                  selectedDomain === dom ? 'bg-blue-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'
                }`}
              >
                {AUTOMOTIVE_DOMAIN_LABELS[dom]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {subProfiles.map((sp) => (
            <div key={sp.id} className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/90 p-2.5">
              <div>
                <div className="text-xs font-semibold text-slate-100">{sp.name}</div>
                <p className="mt-0.5 text-[11px] text-slate-400">{sp.description}</p>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[10px] text-cyan-400" title={sp.regexPattern}>
                  {sp.tags.slice(0, 3).join(', ')}
                </span>
                <button
                  onClick={() => {
                    const query =
                      sp.domain === 'carplay' && settings.carplayCustomTags.length > 0
                        ? `${sp.regexPattern}|${buildCarplayFilterPattern(settings.carplayCustomTags)}`
                        : sp.regexPattern;
                    onApplyProfileToAnalyzer({ id: sp.id, search: query, regex: true, caseSensitive: false });
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-blue-600/80 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                >
                  <Search className="h-3 w-3" /> Analyze
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Event Stream + Context Inspector */}
      <div className="grid flex-1 min-h-[280px] grid-cols-1 gap-3 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 px-3 py-2">
            <Radio className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-semibold text-slate-100">Detected Events ({filteredEvents.length})</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
              className="ml-auto rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
            >
              <option value="ALL">All Categories</option>
              <option value="bluetooth">Bluetooth</option>
              <option value="projection">Projection</option>
              <option value="usb">USB</option>
              <option value="crash">Crash</option>
              <option value="anr">ANR</option>
              <option value="binder">Binder</option>
              <option value="selinux">SELinux</option>
              <option value="audio">Audio</option>
              <option value="gnss">GNSS</option>
              <option value="custom">Custom</option>
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as typeof severityFilter)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
            >
              <option value="ALL">All Severities</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="error">Error</option>
              <option value="critical">Critical</option>
            </select>
            <button onClick={onClearEvents} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]">
              Clear
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
            {filteredEvents.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No automotive or diagnostic events detected yet. Start Logcat or load a recorded session.
              </div>
            ) : (
              filteredEvents.map((ev) => (
                <button
                  key={ev.id}
                  onClick={() => setSelectedEvent(ev)}
                  className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left transition ${
                    selectedEvent?.id === ev.id ? 'bg-blue-500/15' : 'hover:bg-slate-800/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${SEVERITY_STYLES[ev.severity]}`}>
                        {ev.severity}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{ev.category}</span>
                      <span className="truncate text-xs font-semibold text-slate-100">{ev.title}</span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                      [{ev.sourceLogEntry.tag}] {ev.sourceLogEntry.message}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10.5px] text-slate-500">{ev.timestamp}</span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Selected Event Explanation & Rule Configuration */}
        <div className="flex min-h-0 flex-col gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Event Context & Explanation</h3>
            {selectedEvent ? (
              <>
                <div className="text-xs font-semibold text-slate-100">{selectedEvent.title}</div>
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-[11px] text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{selectedEvent.explanation}</span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Rule: <span className="font-mono text-cyan-300">{selectedEvent.ruleId}</span> · Timestamp:{' '}
                  <span className="font-mono">{selectedEvent.timestamp}</span>
                </div>
                <button
                  onClick={() => onJumpToLogEntry(selectedEvent.sourceEntryId)}
                  className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  Jump to Source Log Entry
                </button>
                <div className="max-h-36 overflow-y-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[10.5px] text-slate-300 space-y-1">
                  <div className="text-slate-500">Surrounding Log Context:</div>
                  {[...selectedEvent.relatedLogEntries, selectedEvent.sourceLogEntry].map((l, idx) => (
                    <div key={`${l.id}-${idx}`} className={l.id === selectedEvent.sourceEntryId ? 'text-amber-300 font-semibold' : ''}>
                      {l.timestamp} {l.level}/{l.tag}: {l.message}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500">
                Select any detected event to inspect pattern explanation and surrounding log context.
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Detection Rules ({rules.length})</h3>
              <button
                onClick={() => setShowRuleForm((v) => !v)}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                <Plus className="h-3 w-3" /> Add Rule
              </button>
            </div>

            {showRuleForm && (
              <div className="mb-2 space-y-1.5 rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs">
                <input
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Rule Name"
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1"
                />
                <div className="flex gap-1.5">
                  <select
                    value={ruleCategory}
                    onChange={(e) => setRuleCategory(e.target.value as DiagnosticEventCategory)}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px]"
                  >
                    <option value="custom">Custom</option>
                    <option value="bluetooth">Bluetooth</option>
                    <option value="projection">Projection</option>
                    <option value="usb">USB</option>
                    <option value="audio">Audio</option>
                    <option value="gnss">GNSS</option>
                  </select>
                  <select
                    value={ruleSeverity}
                    onChange={(e) => setRuleSeverity(e.target.value as DiagnosticSeverity)}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px]"
                  >
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="error">Error</option>
                    <option value="critical">Critical</option>
                  </select>
                  <label className="inline-flex items-center gap-1 text-[11px]">
                    <input type="checkbox" checked={ruleRegex} onChange={(e) => setRuleRegex(e.target.checked)} /> Regex
                  </label>
                </div>
                <input
                  value={rulePattern}
                  onChange={(e) => setRulePattern(e.target.value)}
                  placeholder="Pattern (e.g. CarPlayDaemon.*timeout)"
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono"
                />
                <button onClick={() => void handleAddRule()} className="rounded bg-blue-600 px-3 py-1 font-semibold text-white">
                  Save Rule
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-1 text-[11px]">
              {rules.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1">
                  <label className="flex items-center gap-2 truncate">
                    <input type="checkbox" checked={r.enabled} onChange={() => void handleToggleRule(r)} />
                    <span className="truncate font-medium text-slate-200">{r.name}</span>
                  </label>
                  {!r.builtin && (
                    <button onClick={() => void handleDeleteRule(r.id)} className="text-rose-400 hover:text-rose-300">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
