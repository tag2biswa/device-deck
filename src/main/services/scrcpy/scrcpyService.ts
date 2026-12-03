import { spawn, type ChildProcess } from 'node:child_process';
import type { ActionResult, ScrcpyStatusInfo } from '../../../shared/types/device';
import { findExecutable, locateAdbBinary } from '../adb/adbLocator';
import { runBinary } from '../adb/processRunner';
import type { StructuredLogger } from '../logging/structuredLogger';

export class ScrcpyService {
  private readonly logger?: StructuredLogger;
  private readonly sessions = new Map<string, ChildProcess>();

  constructor(logger?: StructuredLogger) {
    this.logger = logger;
  }

  async detectScrcpy(): Promise<ScrcpyStatusInfo> {
    const bin = findExecutable('scrcpy');
    if (!bin) {
      return {
        available: false,
        executablePath: null,
        version: null,
        reason: 'scrcpy binary not found in PATH. Install with `brew install scrcpy` for live Android HU mirroring.'
      };
    }

    try {
      const { stdout } = await runBinary(bin, ['--version'], { timeoutMs: 4000 });
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0) ?? 'installed';
      return {
        available: true,
        executablePath: bin,
        version: firstLine.trim()
      };
    } catch (err) {
      return {
        available: false,
        executablePath: bin,
        version: null,
        reason: err instanceof Error ? err.message : 'Failed to inspect scrcpy version'
      };
    }
  }

  async startMirror(serial: string): Promise<ActionResult> {
    const bin = findExecutable('scrcpy');
    if (!bin) {
      return { ok: false, message: 'scrcpy binary not found.' };
    }
    if (this.sessions.has(serial)) {
      return { ok: true, message: `scrcpy mirror already active for ${serial}` };
    }

    const adbPath = locateAdbBinary();
    const env = { ...process.env };
    if (adbPath) {
      env.ADB = adbPath;
    }

    const child = spawn(bin, ['-s', serial, '--window-title', `AutoLab HU - ${serial}`], {
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    this.sessions.set(serial, child);
    this.logger?.appendSystemLog('I', 'ScrcpyService', `Started scrcpy mirror for ${serial}`, `android:${serial}`);

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.logger?.appendSystemLog('D', 'ScrcpyService', msg, `android:${serial}`);
      }
    });

    child.on('exit', (code) => {
      this.sessions.delete(serial);
      this.logger?.appendSystemLog(
        'I',
        'ScrcpyService',
        `scrcpy mirror exited for ${serial} (code=${code ?? 'null'})`,
        `android:${serial}`
      );
    });

    return { ok: true, message: `Launched live scrcpy mirror for ${serial}` };
  }

  async stopMirror(serial: string): Promise<ActionResult> {
    const child = this.sessions.get(serial);
    if (child && !child.killed) {
      child.kill('SIGTERM');
    }
    this.sessions.delete(serial);
    return { ok: true, message: `Stopped scrcpy mirror for ${serial}` };
  }

  cleanupAll(): void {
    for (const child of this.sessions.values()) {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    }
    this.sessions.clear();
  }
}
