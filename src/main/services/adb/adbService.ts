import { execFile } from 'node:child_process';
import type { ActionResult, AdbStatusInfo, ShellCommandResult } from '../../../shared/types/device';
import type { StructuredLogger } from '../logging/structuredLogger';
import { locateAdbBinary } from './adbLocator';
import { parseAdbVersionOutput } from './adbParsers';
import { runBinary, runBinaryBuffer } from './processRunner';

export function tokenizeSafeArgs(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (const ch of input.trim()) {
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }
    if ((ch === '"' || ch === "'") && !quote) {
      quote = ch;
      continue;
    }
    if (quote && ch === quote) {
      quote = null;
      continue;
    }
    if (!quote && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (quote) {
    throw new Error('Unclosed quote in command input.');
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export class AdbService {
  private readonly logger: StructuredLogger;

  constructor(logger: StructuredLogger) {
    this.logger = logger;
  }

  getAdbPath(): string | null {
    return locateAdbBinary();
  }

  requireAdb(): string {
    const bin = this.getAdbPath();
    if (!bin) {
      throw new Error('ADB executable not found. Install Android Platform Tools or configure ANDROID_HOME.');
    }
    return bin;
  }

  async detectAdb(): Promise<AdbStatusInfo> {
    const bin = this.getAdbPath();
    if (!bin) {
      return {
        available: false,
        executablePath: null,
        version: null,
        serverRunning: false,
        error: 'adb executable not found. Install Android Platform Tools or configure ANDROID_HOME.'
      };
    }
    try {
      const { stdout } = await runBinary(bin, ['version'], { timeoutMs: 5000 });
      return {
        available: true,
        executablePath: bin,
        version: parseAdbVersionOutput(stdout) ?? stdout.split(/\r?\n/)[0]?.trim() ?? 'detected',
        serverRunning: true
      };
    } catch (err) {
      return {
        available: false,
        executablePath: bin,
        version: null,
        serverRunning: false,
        error: err instanceof Error ? err.message : 'Failed to run adb version'
      };
    }
  }

  async startServer(): Promise<ActionResult> {
    const bin = this.requireAdb();
    await runBinary(bin, ['start-server'], { timeoutMs: 12000 });
    this.logger.appendSystemLog('I', 'AdbService', 'ADB server started/verified');
    return { ok: true, message: 'ADB server is running.' };
  }

  async restartServer(): Promise<ActionResult> {
    const bin = this.requireAdb();
    await runBinary(bin, ['kill-server'], { timeoutMs: 6000 }).catch(() => {});
    await runBinary(bin, ['start-server'], { timeoutMs: 15000 });
    this.logger.appendSystemLog('W', 'AdbService', 'Restarted ADB server');
    return { ok: true, message: 'ADB server restarted cleanly.' };
  }

  async runAdb(args: string[], timeoutMs = 15000): Promise<{ stdout: string; stderr: string }> {
    const bin = this.requireAdb();
    return runBinary(bin, args, { timeoutMs });
  }

  async runAdbBuffer(args: string[], timeoutMs = 15000): Promise<Buffer> {
    const bin = this.requireAdb();
    return runBinaryBuffer(bin, args, timeoutMs);
  }

  async runShellArgs(serial: string, args: string[], timeoutMs = 10000): Promise<string> {
    const { stdout } = await this.runAdb(['-s', serial, 'shell', ...args], timeoutMs);
    return stdout;
  }

  async connectWifi(hostPort: string): Promise<ActionResult> {
    const clean = hostPort.trim();
    if (!/^[a-zA-Z0-9._-]+(:\d{1,5})?$/.test(clean)) {
      return { ok: false, message: 'Invalid host:port format. Example: 192.168.1.42:5555' };
    }
    try {
      const { stdout } = await this.runAdb(['connect', clean], 10000);
      const msg = stdout.trim() || `Connected to ${clean}`;
      const ok = !/failed|unable|refused|cannot/i.test(msg);
      this.logger.appendSystemLog(ok ? 'I' : 'W', 'AdbService', msg, `android:${clean}`);
      return { ok, message: msg };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ADB connect failed';
      return { ok: false, message: msg };
    }
  }

  async pairWifi(hostPort: string, pairingCode: string): Promise<ActionResult> {
    const cleanHost = hostPort.trim();
    const cleanCode = pairingCode.trim();
    if (!cleanHost || !cleanCode) {
      return { ok: false, message: 'Both host:port and pairing code are required.' };
    }
    try {
      const { stdout } = await this.runAdb(['pair', cleanHost, cleanCode], 12000);
      const msg = stdout.trim() || `Paired with ${cleanHost}`;
      const ok = !/failed|error/i.test(msg);
      this.logger.appendSystemLog(ok ? 'I' : 'W', 'AdbService', msg, `android:${cleanHost}`);
      return { ok, message: msg };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'ADB pair failed' };
    }
  }

  async disconnectWifi(hostPort: string): Promise<ActionResult> {
    const clean = hostPort.trim();
    try {
      const args = clean ? ['disconnect', clean] : ['disconnect'];
      const { stdout } = await this.runAdb(args, 6000);
      const msg = stdout.trim() || `Disconnected ${clean}`;
      this.logger.appendSystemLog('I', 'AdbService', msg, `android:${clean}`);
      return { ok: true, message: msg };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'ADB disconnect failed' };
    }
  }

  async reconnectDevice(serial: string): Promise<ActionResult> {
    try {
      if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial)) {
        await this.runAdb(['disconnect', serial], 5000).catch(() => {});
        return await this.connectWifi(serial);
      }
      const { stdout } = await this.runAdb(['-s', serial, 'reconnect'], 8000);
      const msg = stdout.trim() || `Reconnected ${serial}`;
      this.logger.appendSystemLog('I', 'AdbService', msg, `android:${serial}`);
      return { ok: true, message: msg };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'ADB reconnect failed' };
    }
  }

  async executeConsoleCommand(serial: string, rawCommand: string): Promise<ShellCommandResult> {
    const tokens = tokenizeSafeArgs(rawCommand);
    if (tokens.length === 0) {
      throw new Error('Command cannot be empty.');
    }

    // Reject shell chaining metacharacters so untrusted input is never concatenated into shell pipelines
    for (const tok of tokens) {
      if (/[;&|`$<>]/.test(tok)) {
        throw new Error(`Disallowed shell metacharacter in argument "${tok}". Run a single permitted ADB command.`);
      }
    }

    const bin = this.requireAdb();
    const started = Date.now();
    const args = ['-s', serial, 'shell', ...tokens];

    return new Promise((resolve) => {
      execFile(
        bin,
        args,
        { timeout: 20000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', env: process.env },
        (error, stdout, stderr) => {
          const durationMs = Date.now() - started;
          if (error) {
            const exitCode = typeof error.code === 'number' ? error.code : 1;
            resolve({
              stdout: stdout || '',
              stderr: stderr || error.message,
              exitCode,
              durationMs
            });
            return;
          }
          resolve({
            stdout: stdout || '',
            stderr: stderr || '',
            exitCode: 0,
            durationMs
          });
        }
      );
    });
  }
}
