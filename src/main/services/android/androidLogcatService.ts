import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import type { ActionResult, DiagnosticLogEntry } from '../../../shared/types/device';
import { parseLogcatThreadtimeLine } from '../adb/adbParsers';
import type { AdbService } from '../adb/adbService';
import type { StructuredLogger } from '../logging/structuredLogger';

interface LogcatSession {
  serial: string;
  deviceId: string;
  process: ChildProcess;
  timer: NodeJS.Timeout;
  queue: DiagnosticLogEntry[];
}

export class AndroidLogcatService extends EventEmitter {
  private readonly adb: AdbService;
  private readonly logger: StructuredLogger;
  private readonly sessions = new Map<string, LogcatSession>();

  constructor(adb: AdbService, logger: StructuredLogger) {
    super();
    this.adb = adb;
    this.logger = logger;
  }

  startLogcat(serial: string): ActionResult {
    const deviceId = `android:${serial}`;
    if (this.sessions.has(serial)) {
      return { ok: true, message: `Logcat already streaming for ${serial}` };
    }

    const adbBin = this.adb.requireAdb();
    const child = spawn(adbBin, ['-s', serial, 'logcat', '-v', 'threadtime', '-T', '200'], {
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const queue: DiagnosticLogEntry[] = [];
    let partial = '';

    const flush = () => {
      if (queue.length === 0) return;
      const batch = queue.splice(0, 150);
      this.emit('batch', { deviceId, entries: batch });
    };

    const timer = setInterval(flush, 120);
    const session: LogcatSession = { serial, deviceId, process: child, timer, queue };
    this.sessions.set(serial, session);

    child.stdout?.on('data', (chunk: Buffer) => {
      partial += chunk.toString('utf8');
      const lines = partial.split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        queue.push(parseLogcatThreadtimeLine(line, deviceId));
        if (queue.length > 2000) {
          queue.splice(0, queue.length - 2000);
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.emit('status', { deviceId, active: false, error: msg });
      }
    });

    child.on('close', () => {
      clearInterval(timer);
      flush();
      this.sessions.delete(serial);
      this.emit('status', { deviceId, active: false });
    });

    this.emit('status', { deviceId, active: true });
    this.logger.appendSystemLog('I', 'LogcatService', `Started live logcat stream for ${serial}`, deviceId);
    return { ok: true, message: `Started live Logcat for ${serial}` };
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
    await this.adb.runAdb(['-s', serial, 'logcat', '-c'], 6000);
    return { ok: true, message: 'Cleared device logcat ring buffer' };
  }

  cleanupAll(): void {
    for (const serial of Array.from(this.sessions.keys())) {
      this.stopLogcat(serial);
    }
  }
}
