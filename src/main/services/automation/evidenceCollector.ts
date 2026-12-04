import fs from 'node:fs';
import path from 'node:path';
import type { DiagnosticLogEntry } from '../../../shared/types/device';
import type { ExecutionEvidenceItem, WorkflowExecutionState } from '../../../shared/types/automation';

export class EvidenceCollector {
  private readonly baseDir: string;
  private seq = 0;

  constructor(baseDir = path.join(process.cwd(), 'data', 'automation-runs')) {
    this.baseDir = baseDir;
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  getRunDir(runId: string): string {
    const dir = path.join(this.baseDir, runId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  savePngBase64(
    runId: string,
    stepId: string,
    kind: 'screenshot-android' | 'screenshot-ios',
    deviceId: string,
    dataUrl: string,
    label = 'screenshot'
  ): ExecutionEvidenceItem {
    const runDir = this.getRunDir(runId);
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(runDir, `${stepId}-${safeLabel}-${Date.now()}.png`);
    const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
    const buf = Buffer.from(base64, 'base64');
    fs.writeFileSync(filePath, buf);

    return {
      id: `evd-${Date.now()}-${++this.seq}`,
      runId,
      stepId,
      kind,
      deviceId,
      filePath,
      summary: `${label} (${Math.round(buf.length / 1024)} KB)`,
      timestamp: new Date().toISOString()
    };
  }

  saveLogsSnippet(
    runId: string,
    stepId: string,
    kind: 'logcat-snippet' | 'ios-syslog-snippet',
    deviceId: string | undefined,
    entries: DiagnosticLogEntry[],
    label = 'logs'
  ): ExecutionEvidenceItem {
    const runDir = this.getRunDir(runId);
    const filePath = path.join(runDir, `${stepId}-${label.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}.log`);
    const text = entries.map((e) => e.raw || `${e.timestamp} ${e.level}/${e.tag}: ${e.message}`).join('\n');
    fs.writeFileSync(filePath, text, 'utf8');

    return {
      id: `evd-${Date.now()}-${++this.seq}`,
      runId,
      stepId,
      kind,
      deviceId,
      filePath,
      summary: `${entries.length} log line(s) saved`,
      timestamp: new Date().toISOString()
    };
  }

  saveTextArtifact(
    runId: string,
    stepId: string,
    kind: ExecutionEvidenceItem['kind'],
    deviceId: string | undefined,
    fileName: string,
    content: string,
    summary: string
  ): ExecutionEvidenceItem {
    const runDir = this.getRunDir(runId);
    const filePath = path.join(runDir, `${stepId}-${fileName}`);
    fs.writeFileSync(filePath, content, 'utf8');

    return {
      id: `evd-${Date.now()}-${++this.seq}`,
      runId,
      stepId,
      kind,
      deviceId,
      filePath,
      summary,
      timestamp: new Date().toISOString()
    };
  }

  saveExecutionReport(state: WorkflowExecutionState): string {
    const runDir = this.getRunDir(state.runId);
    const reportPath = path.join(runDir, 'execution-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(state, null, 2), 'utf8');
    return reportPath;
  }

  removeRunArtifacts(runId: string): void {
    const runDir = path.join(this.baseDir, runId);
    fs.rmSync(runDir, { recursive: true, force: true });
  }
}
