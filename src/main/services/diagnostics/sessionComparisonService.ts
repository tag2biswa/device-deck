import fs from 'node:fs';
import path from 'node:path';
import type { DiagnosticLogEntry, DiagnosticLogLevel } from '../../../shared/types/device';
import type {
  DetectedDiagnosticEvent,
  SessionComparisonDiffItem,
  SessionComparisonResult
} from '../../../shared/types/diagnostics';
import { parseLogcatThreadtimeLine } from '../adb/adbParsers';
import { EventDetectionEngine } from './eventDetectionEngine';

const LEVELS: DiagnosticLogLevel[] = ['V', 'D', 'I', 'W', 'E', 'F'];
const COMPARE_KEYWORDS = [
  'Bluetooth',
  'CarPlay',
  'AndroidAuto',
  'CarService',
  'ANR',
  'FATAL EXCEPTION',
  'Fatal signal',
  'Binder',
  'avc: denied',
  'AudioFocus'
];

function normalizeErrorKey(entry: DiagnosticLogEntry): string {
  const normalizedMsg = entry.message
    .replace(/\b0x[0-9a-fA-F]+\b/g, '0xADDR')
    .replace(/\b\d{3,}\b/g, 'N')
    .trim()
    .slice(0, 120);
  return `${entry.tag}: ${normalizedMsg}`;
}

export interface ComparisonInputDataset {
  id: string;
  name: string;
  logs: DiagnosticLogEntry[];
  events: DetectedDiagnosticEvent[];
}

export class SessionComparisonService {
  loadDatasetFromFile(filePath: string): ComparisonInputDataset {
    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const logs: DiagnosticLogEntry[] = [];

    for (const line of lines) {
      if (line.startsWith('{') && line.endsWith('}')) {
        try {
          logs.push(JSON.parse(line) as DiagnosticLogEntry);
          continue;
        } catch {
          // fall through to threadtime parser
        }
      }
      logs.push(parseLogcatThreadtimeLine(line, path.basename(filePath)));
    }

    const engine = new EventDetectionEngine();
    const events = engine.processBatch(logs);
    return {
      id: filePath,
      name: path.basename(filePath),
      logs,
      events
    };
  }

  compareDatasets(baseline: ComparisonInputDataset, target: ComparisonInputDataset): SessionComparisonResult {
    const countLevels = (logs: DiagnosticLogEntry[]) => {
      const map: Record<DiagnosticLogLevel, number> = { V: 0, D: 0, I: 0, W: 0, E: 0, F: 0 };
      for (const l of logs) map[l.level] += 1;
      return map;
    };

    const baseLevels = countLevels(baseline.logs);
    const targLevels = countLevels(target.logs);
    const levelCounts = LEVELS.map((level) => ({
      level,
      baselineCount: baseLevels[level],
      targetCount: targLevels[level],
      delta: targLevels[level] - baseLevels[level]
    }));

    const catMap = new Map<string, { b: number; t: number }>();
    for (const ev of baseline.events) {
      const item = catMap.get(ev.category) ?? { b: 0, t: 0 };
      item.b += 1;
      catMap.set(ev.category, item);
    }
    for (const ev of target.events) {
      const item = catMap.get(ev.category) ?? { b: 0, t: 0 };
      item.t += 1;
      catMap.set(ev.category, item);
    }
    const eventCategoryCounts = Array.from(catMap.entries())
      .map(([category, v]) => ({
        category,
        baselineCount: v.b,
        targetCount: v.t,
        delta: v.t - v.b
      }))
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

    const keywordCounts = COMPARE_KEYWORDS.map((keyword) => {
      const lower = keyword.toLowerCase();
      return {
        keyword,
        baselineCount: baseline.logs.filter(
          (l) => l.tag.toLowerCase().includes(lower) || l.message.toLowerCase().includes(lower)
        ).length,
        targetCount: target.logs.filter(
          (l) => l.tag.toLowerCase().includes(lower) || l.message.toLowerCase().includes(lower)
        ).length
      };
    });

    const collectErrors = (logs: DiagnosticLogEntry[]) => {
      const map = new Map<string, { count: number; sample: string }>();
      for (const l of logs) {
        if (l.level !== 'E' && l.level !== 'F') continue;
        const key = normalizeErrorKey(l);
        const cur = map.get(key) ?? { count: 0, sample: l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}` };
        cur.count += 1;
        map.set(key, cur);
      }
      return map;
    };

    const baseErrs = collectErrors(baseline.logs);
    const targErrs = collectErrors(target.logs);

    const newErrorsInTarget: SessionComparisonDiffItem[] = [];
    for (const [key, info] of targErrs.entries()) {
      const baseInfo = baseErrs.get(key);
      if (!baseInfo) {
        newErrorsInTarget.push({
          signatureOrMessage: key,
          baselineCount: 0,
          targetCount: info.count,
          sampleLine: info.sample
        });
      }
    }
    newErrorsInTarget.sort((a, b) => b.targetCount - a.targetCount);

    const missingErrorsFromBaseline: SessionComparisonDiffItem[] = [];
    for (const [key, info] of baseErrs.entries()) {
      const targInfo = targErrs.get(key);
      if (!targInfo) {
        missingErrorsFromBaseline.push({
          signatureOrMessage: key,
          baselineCount: info.count,
          targetCount: 0,
          sampleLine: info.sample
        });
      }
    }
    missingErrorsFromBaseline.sort((a, b) => b.baselineCount - a.baselineCount);

    const span = (logs: DiagnosticLogEntry[]) =>
      logs.length > 0 ? `${logs[0].timestamp} -> ${logs[logs.length - 1].timestamp}` : 'No logs';

    return {
      baselineId: baseline.id,
      baselineName: baseline.name,
      targetId: target.id,
      targetName: target.name,
      baselineTotalLogs: baseline.logs.length,
      targetTotalLogs: target.logs.length,
      baselineDurationLabel: span(baseline.logs),
      targetDurationLabel: span(target.logs),
      levelCounts,
      eventCategoryCounts,
      keywordCounts,
      newErrorsInTarget: newErrorsInTarget.slice(0, 60),
      missingErrorsFromBaseline: missingErrorsFromBaseline.slice(0, 60),
      correlationNotice:
        'Log differences and co-occurring timestamps highlight behavioral changes between captures, but correlation does not automatically establish causal root cause.'
    };
  }

  formatMarkdownReport(result: SessionComparisonResult): string {
    return [
      `# AutoLab Workbench — Log Comparison Report`,
      ``,
      `- **Baseline (A):** ${result.baselineName} (${result.baselineTotalLogs} logs, ${result.baselineDurationLabel})`,
      `- **Target (B):** ${result.targetName} (${result.targetTotalLogs} logs, ${result.targetDurationLabel})`,
      ``,
      `> ${result.correlationNotice}`,
      ``,
      `## Priority Level Comparison`,
      `| Level | Baseline | Target | Delta |`,
      `|---|---:|---:|---:|`,
      ...result.levelCounts.map((l) => `| ${l.level} | ${l.baselineCount} | ${l.targetCount} | ${l.delta >= 0 ? `+${l.delta}` : l.delta} |`),
      ``,
      `## Event Category Comparison`,
      result.eventCategoryCounts.length === 0
        ? '_No detected events in either dataset._'
        : [
            `| Category | Baseline | Target | Delta |`,
            `|---|---:|---:|---:|`,
            ...result.eventCategoryCounts.map((c) => `| ${c.category} | ${c.baselineCount} | ${c.targetCount} | ${c.delta >= 0 ? `+${c.delta}` : c.delta} |`)
          ].join('\n'),
      ``,
      `## Automotive Keyword Counts`,
      `| Keyword | Baseline | Target |`,
      `|---|---:|---:|`,
      ...result.keywordCounts.map((k) => `| ${k.keyword} | ${k.baselineCount} | ${k.targetCount} |`),
      ``,
      `## New Error Signatures in Target (${result.newErrorsInTarget.length})`,
      ...result.newErrorsInTarget.slice(0, 30).map((e) => `- \`(${e.targetCount}x)\` ${e.signatureOrMessage}`),
      ``,
      `## Errors Present Only in Baseline (${result.missingErrorsFromBaseline.length})`,
      ...result.missingErrorsFromBaseline.slice(0, 30).map((e) => `- \`(${e.baselineCount}x)\` ${e.signatureOrMessage}`)
    ].join('\n');
  }
}
