import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { DiagnosticLogEntry } from '../../../shared/types/device';
import type { CrashAnrRecord, CrashKind } from '../../../shared/types/diagnostics';

interface ActiveTraceBuilder {
  kind: CrashKind;
  deviceId: string;
  sessionId?: string;
  packageName: string | null;
  processName: string | null;
  signalOrException: string;
  summary: string;
  lines: string[];
  firstTimestamp: string;
  sampleEntryId?: string;
  tag: string;
  pid?: string;
  idleTicks: number;
}

function normalizeSignature(
  kind: CrashKind,
  pkg: string | null,
  signalOrException: string,
  topFrame: string
): string {
  const cleanFrame = topFrame.replace(/:\d+\)?$/, '').trim().slice(0, 80);
  return `${kind}::${pkg || 'unknown'}::${signalOrException.slice(0, 60)}::${cleanFrame}`;
}

export class CrashAnrAnalyzer extends EventEmitter {
  private readonly recordsBySignature = new Map<string, CrashAnrRecord>();
  private readonly buildersByDevice = new Map<string, ActiveTraceBuilder>();
  private seq = 0;

  getRecords(sessionId?: string): CrashAnrRecord[] {
    const all = Array.from(this.recordsBySignature.values());
    const filtered = sessionId ? all.filter((r) => r.sessionId === sessionId) : all;
    return filtered.sort((a, b) => b.lastTimestamp.localeCompare(a.lastTimestamp));
  }

  getRecordById(id: string): CrashAnrRecord | null {
    for (const r of this.recordsBySignature.values()) {
      if (r.id === id) return r;
    }
    return null;
  }

  seedRecords(records: CrashAnrRecord[]): void {
    for (const r of records) {
      const existing = this.recordsBySignature.get(r.signature);
      if (!existing) {
        this.recordsBySignature.set(r.signature, r);
      }
    }
  }

  clear(): void {
    this.recordsBySignature.clear();
    this.buildersByDevice.clear();
  }

  private finalizeBuilder(deviceId: string): CrashAnrRecord | null {
    const b = this.buildersByDevice.get(deviceId);
    if (!b) return null;
    this.buildersByDevice.delete(deviceId);

    const stackTrace = b.lines.join('\n');
    const topFrame =
      b.lines.find((l) => /^\s*(at\s+|#\d+\s+pc)/.test(l)) ??
      b.lines[1] ??
      b.summary;
    const signature = normalizeSignature(b.kind, b.packageName, b.signalOrException, topFrame);
    const existing = this.recordsBySignature.get(signature);

    if (existing) {
      existing.occurrenceCount += 1;
      existing.lastTimestamp = b.firstTimestamp;
      if (stackTrace.length > existing.stackTrace.length) {
        existing.stackTrace = stackTrace;
      }
      this.emit('crash', existing);
      return existing;
    }

    const created: CrashAnrRecord = {
      id: `cr-${Date.now()}-${++this.seq}`,
      signature,
      kind: b.kind,
      packageName: b.packageName,
      processName: b.processName,
      signalOrException: b.signalOrException,
      summary: b.summary,
      stackTrace,
      firstTimestamp: b.firstTimestamp,
      lastTimestamp: b.firstTimestamp,
      occurrenceCount: 1,
      sessionId: b.sessionId,
      deviceId: b.deviceId,
      sampleEntryId: b.sampleEntryId
    };
    this.recordsBySignature.set(signature, created);
    this.emit('crash', created);
    return created;
  }

  processBatch(entries: DiagnosticLogEntry[], sessionId?: string): CrashAnrRecord[] {
    const produced: CrashAnrRecord[] = [];

    for (const entry of entries) {
      const active = this.buildersByDevice.get(entry.deviceId);

      // Check start triggers
      const javaStart = /FATAL EXCEPTION/i.test(entry.message);
      const anrStart = entry.message.match(/ANR in\s+([a-zA-Z0-9._-]+(?::[a-zA-Z0-9._-]+)?)/i);
      const nativeStart =
        /\*\*\* \*\*\* \*\*\* \*\*\* \*\*\* \*\*\*/.test(entry.message) ||
        /Fatal signal\s+\d+/i.test(entry.message);

      if (javaStart || anrStart || nativeStart) {
        if (active) {
          const done = this.finalizeBuilder(entry.deviceId);
          if (done) produced.push(done);
        }

        const kind: CrashKind = anrStart ? 'anr' : nativeStart ? 'native-crash' : 'java-crash';
        const procFromAnr = anrStart ? anrStart[1] : null;
        this.buildersByDevice.set(entry.deviceId, {
          kind,
          deviceId: entry.deviceId,
          sessionId,
          packageName: procFromAnr ? procFromAnr.split(':')[0] : entry.packageName ?? null,
          processName: procFromAnr,
          signalOrException: anrStart ? 'ANR Timeout' : nativeStart ? 'Native Fatal Signal' : 'Java FATAL EXCEPTION',
          summary: entry.message.slice(0, 180),
          lines: [entry.raw || `${entry.timestamp} ${entry.level}/${entry.tag}: ${entry.message}`],
          firstTimestamp: entry.timestamp,
          sampleEntryId: entry.id,
          tag: entry.tag,
          pid: entry.pid,
          idleTicks: 0
        });
        continue;
      }

      if (active) {
        const sameStream =
          entry.tag === active.tag ||
          entry.pid === active.pid ||
          entry.tag === 'AndroidRuntime' ||
          entry.tag === 'DEBUG' ||
          entry.tag === 'ActivityManager';

        if (sameStream && active.lines.length < 80) {
          active.lines.push(entry.raw || `${entry.timestamp} ${entry.level}/${entry.tag}: ${entry.message}`);
          const procMatch = entry.message.match(/Process:\s*([a-zA-Z0-9._-]+)(?:,\s*PID:\s*\d+)?/);
          if (procMatch) {
            active.processName = procMatch[1];
            active.packageName = procMatch[1].split(':')[0];
          }
          const sigMatch =
            entry.message.match(/^([a-zA-Z0-9_.]+(?:Exception|Error)(?::.*)?)$/) ??
            entry.message.match(/(Fatal signal\s+\d+\s+\([^)]+\))/);
          if (sigMatch && (active.signalOrException.startsWith('Java') || active.signalOrException.startsWith('Native'))) {
            active.signalOrException = sigMatch[1].slice(0, 120);
            active.summary = `${active.packageName ?? 'Process'}: ${active.signalOrException}`.slice(0, 180);
          }
          if (entry.message.startsWith('Reason:') && active.kind === 'anr') {
            active.summary = entry.message.slice(0, 180);
          }
          continue;
        }

        active.idleTicks += 1;
        if (active.idleTicks >= 3) {
          const done = this.finalizeBuilder(entry.deviceId);
          if (done) produced.push(done);
        }
      }
    }

    // Flush any pending multi-line trace builder cleanly at batch boundary
    for (const [deviceId, b] of Array.from(this.buildersByDevice.entries())) {
      if (b.lines.length >= 2) {
        const done = this.finalizeBuilder(deviceId);
        if (done) produced.push(done);
      }
    }

    return produced;
  }

  parseTombstoneText(
    rawText: string,
    sourceFile: string,
    deviceId = 'imported',
    sessionId?: string
  ): CrashAnrRecord {
    const lines = rawText.split(/\r?\n/);
    const pidLine = lines.find((l) => /pid:\s*\d+,\s*tid:\s*\d+/.test(l)) ?? '';
    const cmdLine = lines.find((l) => /^Cmdline:\s*/i.test(l)) ?? '';
    const sigLine = lines.find((l) => /^signal\s+\d+/i.test(l)) ?? 'Native Tombstone';
    const tsLine = lines.find((l) => /^Timestamp:\s*/i.test(l));

    let procName: string | null = null;
    const cmdMatch = cmdLine.match(/^Cmdline:\s*(.+)$/i);
    if (cmdMatch) {
      procName = cmdMatch[1].trim();
    } else {
      const pidNameMatch = pidLine.match(/>>>\s*([^<\s]+)\s*<<</);
      if (pidNameMatch) procName = pidNameMatch[1];
    }

    const pkg = procName && procName.includes('.') ? procName.split(':')[0] : procName;
    const topFrame = lines.find((l) => /^\s*#\d+\s+pc\s+/.test(l)) ?? sigLine;
    const timestamp = tsLine
      ? tsLine.replace(/^Timestamp:\s*/i, '').trim()
      : new Date().toISOString().slice(11, 23);

    const signature = normalizeSignature('tombstone', pkg, sigLine, topFrame);
    const existing = this.recordsBySignature.get(signature);
    if (existing) {
      existing.occurrenceCount += 1;
      existing.lastTimestamp = timestamp;
      this.emit('crash', existing);
      return existing;
    }

    const rec: CrashAnrRecord = {
      id: `tomb-${Date.now()}-${++this.seq}`,
      signature,
      kind: 'tombstone',
      packageName: pkg,
      processName: procName,
      signalOrException: sigLine.trim().slice(0, 120),
      summary: `${procName ?? path.basename(sourceFile)}: ${sigLine.trim()}`.slice(0, 180),
      stackTrace: lines.slice(0, 140).join('\n'),
      firstTimestamp: timestamp,
      lastTimestamp: timestamp,
      occurrenceCount: 1,
      sessionId,
      deviceId,
      sourceFile
    };
    this.recordsBySignature.set(signature, rec);
    this.emit('crash', rec);
    return rec;
  }

  formatCrashReport(record: CrashAnrRecord): string {
    return [
      `AutoLab Workbench Crash & ANR Report`,
      `====================================`,
      `ID:               ${record.id}`,
      `Kind:             ${record.kind}`,
      `Device:           ${record.deviceId}`,
      `Package/Process:  ${record.packageName ?? record.processName ?? 'Unknown'}`,
      `Signal/Exception: ${record.signalOrException}`,
      `Occurrences:      ${record.occurrenceCount}`,
      `First Seen:       ${record.firstTimestamp}`,
      `Last Seen:        ${record.lastTimestamp}`,
      record.sourceFile ? `Source File:      ${record.sourceFile}` : '',
      ``,
      `Stack Trace / Context:`,
      `----------------------`,
      record.stackTrace
    ]
      .filter(Boolean)
      .join('\n');
  }
}
