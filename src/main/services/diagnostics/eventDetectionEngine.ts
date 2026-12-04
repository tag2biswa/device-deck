import { EventEmitter } from 'node:events';
import { BUILTIN_EVENT_RULES } from '../../../shared/diagnostics/logProfiles';
import type { DiagnosticLogEntry } from '../../../shared/types/device';
import type { DetectedDiagnosticEvent, EventDetectionRule } from '../../../shared/types/diagnostics';

interface CompiledRule {
  rule: EventDetectionRule;
  regex: RegExp | null;
  needle: string;
}

export class EventDetectionEngine extends EventEmitter {
  private rules: EventDetectionRule[] = [...BUILTIN_EVENT_RULES];
  private compiled: CompiledRule[] = [];
  private recentByDevice = new Map<string, DiagnosticLogEntry[]>();
  private recentEvents: DetectedDiagnosticEvent[] = [];
  private maxEvents = 1500;
  private seq = 0;

  constructor(customRules: EventDetectionRule[] = []) {
    super();
    this.setRules([...BUILTIN_EVENT_RULES, ...customRules]);
  }

  setRules(rules: EventDetectionRule[]): void {
    const seen = new Map<string, EventDetectionRule>();
    for (const r of rules) {
      seen.set(r.id, r);
    }
    this.rules = Array.from(seen.values());
    this.compiled = this.rules
      .filter((r) => r.enabled)
      .map((rule) => {
        let regex: RegExp | null = null;
        if (rule.regex) {
          try {
            regex = new RegExp(rule.pattern, 'i');
          } catch {
            regex = null;
          }
        }
        return { rule, regex, needle: rule.pattern.toLowerCase() };
      });
  }

  getRules(): EventDetectionRule[] {
    return [...this.rules];
  }

  getRecentEvents(limit = 500): DetectedDiagnosticEvent[] {
    return this.recentEvents.slice(0, limit);
  }

  clearEvents(): void {
    this.recentEvents = [];
    this.recentByDevice.clear();
  }

  processBatch(entries: DiagnosticLogEntry[], sessionId?: string): DetectedDiagnosticEvent[] {
    if (entries.length === 0) return [];
    const detected: DetectedDiagnosticEvent[] = [];

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const ctx = this.recentByDevice.get(entry.deviceId) ?? [];
      ctx.push(entry);
      if (ctx.length > 12) ctx.shift();
      this.recentByDevice.set(entry.deviceId, ctx);

      for (const item of this.compiled) {
        const { rule, regex, needle } = item;
        if (rule.levels && rule.levels.length > 0 && !rule.levels.includes(entry.level)) continue;
        if (rule.tags && rule.tags.length > 0) {
          const lowerTag = entry.tag.toLowerCase();
          if (!rule.tags.some((t) => lowerTag.includes(t.toLowerCase()))) continue;
        }

        const matched = rule.regex
          ? Boolean(regex && (regex.test(entry.tag) || regex.test(entry.message)))
          : entry.tag.toLowerCase().includes(needle) || entry.message.toLowerCase().includes(needle);

        if (!matched) continue;

        const before = ctx.slice(Math.max(0, ctx.length - 4), ctx.length - 1);
        const after = entries.slice(i + 1, i + 4);
        const relatedLogEntries = [...before, ...after];

        const ev: DetectedDiagnosticEvent = {
          id: `evt-${Date.now()}-${++this.seq}`,
          sessionId,
          timestamp: entry.timestamp,
          deviceId: entry.deviceId,
          category: rule.category,
          severity: rule.severity,
          title: rule.name,
          sourceEntryId: entry.id,
          sourceLogEntry: entry,
          relatedLogEntries,
          ruleId: rule.id,
          ruleName: rule.name,
          explanation: `${rule.explanationTemplate} Matched tag="${entry.tag}" (${entry.level}). Note: log-pattern inference is not deterministic proof of root cause.`
        };

        detected.push(ev);
        this.recentEvents.unshift(ev);
        if (this.recentEvents.length > this.maxEvents) {
          this.recentEvents.length = this.maxEvents;
        }
        this.emit('detected', ev);
        // Stop on first matching rule per log line to prevent noisy duplicate alerts
        break;
      }
    }

    return detected;
  }
}
