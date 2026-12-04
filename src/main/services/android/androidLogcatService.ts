import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import type { ActionResult, DiagnosticLogEntry } from '../../../shared/types/device';
import type { LogBufferType, StartLogcatOptions } from '../../../shared/types/diagnostics';
import { parseLogcatThreadtimeLine } from '../adb/adbParsers';
import type { AdbService } from '../adb/adbService';
import type { StructuredLogger } from '../logging/structuredLogger';

interface LogcatSession {
  serial: string;
  deviceId: string;
  buffers: LogBufferType[];
  process: ChildProcess;
  timer: NodeJS.Timeout;
  queue: DiagnosticLogEntry[];
}

const VALID_BUFFERS = new Set<LogBufferType>(['main', 'system', 'events', 'crash', 'radio', 'kernel']);

export class AndroidLogcatService extends EventEmitter {
  private readonly adb: AdbService;
  private readonly logger: StructuredLogger;
  private readonly sessions = new Map<string, LogcatSession>();
  private readonly memoryBuffers = new Map<string, DiagnosticLogEntry[]>();
  private maxMemoryLogs = 15000;

  constructor(adb: AdbService, logger: StructuredLogger) {
    super();
    this.adb = adb;
    this.logger = logger;
  }

  setMaxMemoryLogs(limit: number): void {
    this.maxMemoryLogs = Math.max(1000, Math.min(100_000, Math.floor(limit)));
    for (const [deviceId, list] of this.memoryBuffers.entries()) {
      if (list.length > this.maxMemoryLogs) {
        this.memoryBuffers.set(deviceId, list.slice(-this.maxMemoryLogs));
      }
    }
  }

  getMaxMemoryLogs(): number {
    return this.maxMemoryLogs;
  }

  getMemoryLogs(deviceId?: string): DiagnosticLogEntry[] {
    if (deviceId) {
      return [...(this.memoryBuffers.get(deviceId) ?? [])];
    }
    const merged: DiagnosticLogEntry[] = [];
    for (const entries of this.memoryBuffers.values()) {
      merged.push(...entries);
    }
    return merged.slice(-this.maxMemoryLogs);
  }

  clearMemoryLogs(deviceId?: string): void {
    if (deviceId) {
      this.memoryBuffers.delete(deviceId);
    } else {
      this.memoryBuffers.clear();
    }
  }

  private appendToMemory(deviceId: string, entries: DiagnosticLogEntry[]): void {
    if (entries.length === 0) return;
    const existing = this.memoryBuffers.get(deviceId) ?? [];
    existing.push(...entries);
    if (existing.length > this.maxMemoryLogs) {
      existing.splice(0, existing.length - this.maxMemoryLogs);
    }
    this.memoryBuffers.set(deviceId, existing);
  }

  startLogcat(serial: string, options: StartLogcatOptions = {}): ActionResult {
    const deviceId = `android:${serial}`;
    const requestedBuffers = (options.buffers && options.buffers.length > 0
      ? options.buffers
      : (['main', 'system', 'events', 'crash'] as LogBufferType[])
    ).filter((b) => VALID_BUFFERS.has(b));
    const buffers: LogBufferType[] = requestedBuffers.length > 0 ? requestedBuffers : ['main'];

    if (options.maxMemoryLogs) {
      this.setMaxMemoryLogs(options.maxMemoryLogs);
    }

    const existing = this.sessions.get(serial);
    if (existing) {
      const sameBuffers = existing.buffers.join(',') === buffers.join(',');
      if (sameBuffers) {
        return { ok: true, message: `Logcat already streaming [${buffers.join(',')}] for ${serial}` };
      }
      this.stopLogcat(serial);
    }

    const tailLines = Math.max(50, Math.min(2000, Number(options.tailLines ?? 300)));
    const adbBin = this.adb.requireAdb();
    const args = ['-s', serial, 'logcat', '-b', buffers.join(','), '-v', 'threadtime', '-T', String(tailLines)];
    const child = spawn(adbBin, args, {
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const queue: DiagnosticLogEntry[] = [];
    let partial = '';
    let currentBuffer: LogBufferType = buffers[0] ?? 'main';

    const flush = () => {
      if (queue.length === 0) return;
      const batch = queue.splice(0, 250);
      this.appendToMemory(deviceId, batch);
      this.emit('batch', { deviceId, entries: batch });
    };

    const timer = setInterval(flush, 100);
    const session: LogcatSession = { serial, deviceId, buffers, process: child, timer, queue };
    this.sessions.set(serial, session);

    child.stdout?.on('data', (chunk: Buffer) => {
      partial += chunk.toString('utf8');
      const lines = partial.split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const bufHeader = trimmed.match(/^-+\s+beginning of\s+([a-z]+)/i);
        if (bufHeader) {
          const detected = bufHeader[1].toLowerCase() as LogBufferType;
          if (VALID_BUFFERS.has(detected)) {
            currentBuffer = detected;
          }
          continue;
        }

        queue.push(parseLogcatThreadtimeLine(line, deviceId, currentBuffer));
        if (queue.length > 4000) {
          queue.splice(0, queue.length - 4000);
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.logger.appendSystemLog('W', 'LogcatService', msg, deviceId);
        this.emit('status', { deviceId, active: false, error: msg });
      }
    });

    child.on('error', (err) => {
      clearInterval(timer);
      this.sessions.delete(serial);
      this.logger.appendSystemLog('E', 'LogcatService', err.message, deviceId);
      this.emit('status', { deviceId, active: false, error: err.message });
    });

    child.on('close', () => {
      clearInterval(timer);
      flush();
      this.sessions.delete(serial);
      this.emit('status', { deviceId, active: false });
    });

    this.emit('status', { deviceId, active: true });
    this.logger.appendSystemLog(
      'I',
      'LogcatService',
      `Started multi-buffer logcat [${buffers.join(',')}] for ${serial}`,
      deviceId
    );
    return { ok: true, message: `Started Logcat [${buffers.join(',')}] for ${serial}` };
  }

  stopLogcat(serial: string): ActionResult {
    const session = this.sessions.get(serial);
    if (!session) {
      return { ok: true, message: 'Logcat already stopped' };
    }
    clearInterval(session.timer);
    if (!session.process.killed) {
      session.process.kill('SIGTERM');
    }
    this.sessions.delete(serial);
    this.emit('status', { deviceId: session.deviceId, active: false });
    return { ok: true, message: `Stopped Logcat for ${serial}` };
  }

  async clearDeviceLogcat(serial: string): Promise<ActionResult> {
    await this.adb.runAdb(['-s', serial, 'logcat', '-b', 'all', '-c'], 6000);
    this.clearMemoryLogs(`android:${serial}`);
    return { ok: true, message: 'Cleared device logcat ring buffers and memory cache' };
  }

  cleanupAll(): void {
    for (const serial of Array.from(this.sessions.keys())) {
      this.stopLogcat(serial);
    }
  }
}
