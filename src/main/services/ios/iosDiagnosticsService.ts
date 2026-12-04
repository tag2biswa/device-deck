import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ActionResult, DiagnosticLogEntry, DiagnosticLogLevel } from '../../../shared/types/device';
import type { IosCrashReportItem } from '../../../shared/types/iosCarplay';
import { runBinary } from '../adb/processRunner';
import type { StructuredLogger } from '../logging/structuredLogger';
import { inspectIosToolchain } from './iosToolLocator';

interface SyslogSession {
  udid: string;
  deviceId: string;
  process: ChildProcess;
  timer: NodeJS.Timeout;
  queue: DiagnosticLogEntry[];
}

let iosSeq = 0;

export function parseIosSyslogLine(line: string, deviceId: string): DiagnosticLogEntry {
  // Classic idevicesyslog: "Dec  4 09:10:11 iPhone SpringBoard(CarPlay)[456] <Notice>: message"
  const m = line.match(
    /^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2})\s+\S+\s+([^(:[<\s]+)(?:\([^)]*\))?(?:\[(\d+)\])?\s*(?:<([^>]+)>)?\s*:\s?(.*)$/
  );
  if (m) {
    const rawLvl = (m[4] ?? 'Notice').toLowerCase();
    let level: DiagnosticLogLevel = 'I';
    if (rawLvl.includes('fault') || rawLvl.includes('critical') || rawLvl.includes('emergency')) level = 'F';
    else if (rawLvl.includes('err')) level = 'E';
    else if (rawLvl.includes('warn')) level = 'W';
    else if (rawLvl.includes('debug')) level = 'D';

    return {
      id: `ios-${Date.now()}-${++iosSeq}`,
      timestamp: m[1],
      deviceId,
      deviceSource: 'ios',
      level,
      tag: m[2],
      pid: m[3],
      message: m[5],
      raw: line
    };
  }

  return {
    id: `ios-${Date.now()}-${++iosSeq}`,
    timestamp: new Date().toISOString().slice(11, 23),
    deviceId,
    deviceSource: 'ios',
    level: /error|fault|fail/i.test(line) ? 'E' : 'I',
    tag: 'idevicesyslog',
    message: line,
    raw: line
  };
}

export class IOSDiagnosticsService extends EventEmitter {
  private readonly logger: StructuredLogger;
  private readonly sessions = new Map<string, SyslogSession>();

  constructor(logger: StructuredLogger) {
    super();
    this.logger = logger;
  }

  async startSyslog(udid: string): Promise<ActionResult> {
    const deviceId = `ios:${udid}`;
    if (this.sessions.has(udid)) {
      return { ok: true, message: `iOS syslog already streaming for ${udid}` };
    }

    const { tools } = await inspectIosToolchain();
    if (!tools.ideviceSyslog) {
      return {
        ok: false,
        message: 'idevicesyslog is not installed. Run `brew install libimobiledevice usbmuxd` on macOS.'
      };
    }

    const child = spawn(tools.ideviceSyslog, ['-u', udid], { stdio: ['ignore', 'pipe', 'pipe'] });
    const queue: DiagnosticLogEntry[] = [];
    let partial = '';

    const flush = () => {
      if (queue.length === 0) return;
      const batch = queue.splice(0, 200);
      this.emit('batch', { deviceId, entries: batch });
    };

    const timer = setInterval(flush, 120);
    this.sessions.set(udid, { udid, deviceId, process: child, timer, queue });

    child.stdout?.on('data', (chunk: Buffer) => {
      partial += chunk.toString('utf8');
      const lines = partial.split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        queue.push(parseIosSyslogLine(line, deviceId));
        if (queue.length > 3000) queue.splice(0, queue.length - 3000);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.logger.appendSystemLog('W', 'IOSSyslog', msg, deviceId);
        this.emit('status', { deviceId, active: false, error: msg });
      }
    });

    child.on('close', () => {
      clearInterval(timer);
      flush();
      this.sessions.delete(udid);
      this.emit('status', { deviceId, active: false });
    });

    this.emit('status', { deviceId, active: true });
    this.logger.appendSystemLog('I', 'IOSSyslog', `Started idevicesyslog stream for ${udid}`, deviceId);
    return { ok: true, message: `Started iOS syslog stream for ${udid}` };
  }

  stopSyslog(udid: string): ActionResult {
    const s = this.sessions.get(udid);
    if (!s) return { ok: true, message: 'iOS syslog already stopped' };
    clearInterval(s.timer);
    if (!s.process.killed) s.process.kill('SIGTERM');
    this.sessions.delete(udid);
    this.emit('status', { deviceId: s.deviceId, active: false });
    return { ok: true, message: `Stopped iOS syslog stream for ${udid}` };
  }

  async pullCrashReports(udid: string): Promise<{ ok: boolean; message: string; reports: IosCrashReportItem[] }> {
    const { tools } = await inspectIosToolchain();
    if (!tools.ideviceCrashReport) {
      return {
        ok: false,
        message: 'idevicecrashreport is unavailable (`brew install libimobiledevice`).',
        reports: []
      };
    }

    const outDir = path.join(os.tmpdir(), `autolab-ios-crash-${udid.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
    fs.mkdirSync(outDir, { recursive: true });
    try {
      await runBinary(tools.ideviceCrashReport, ['-u', udid, '-k', outDir], { timeoutMs: 15000 });
      const files = fs
        .readdirSync(outDir)
        .filter((f) => /\.(ips|crash|log)$/i.test(f))
        .slice(0, 25);

      const reports: IosCrashReportItem[] = files.map((fileName, idx) => {
        const filePath = path.join(outDir, fileName);
        const st = fs.statSync(filePath);
        const raw = fs.readFileSync(filePath, 'utf8').slice(0, 1200);
        const procMatch = raw.match(/"procName"\s*:\s*"([^"]+)"/) ?? raw.match(/^Process:\s*([^[\r\n]+)/m);
        return {
          id: `ios-cr-${idx}-${st.mtimeMs}`,
          fileName,
          filePath,
          processName: procMatch ? procMatch[1].trim() : fileName.split(/[-.]/)[0] || 'Unknown',
          timestamp: st.mtime.toISOString(),
          sizeBytes: st.size,
          preview: raw
        };
      });

      return {
        ok: true,
        message: reports.length > 0 ? `Collected ${reports.length} iOS crash report(s)` : 'No crash reports found on device.',
        reports
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to collect iOS crash reports',
        reports: []
      };
    }
  }

  cleanupAll(): void {
    for (const udid of Array.from(this.sessions.keys())) {
      this.stopSyslog(udid);
    }
  }
}
