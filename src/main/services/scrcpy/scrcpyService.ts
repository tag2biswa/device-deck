import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { ActionResult, MirrorStatusEvent, ScrcpyStatusInfo, VideoFramePacket } from '../../../shared/types/device';
import { findExecutable, locateAdbBinary } from '../adb/adbLocator';
import { runBinary } from '../adb/processRunner';
import type { StructuredLogger } from '../logging/structuredLogger';
import { ScrcpyStreamParser } from './scrcpyStreamParser';

interface ActiveMirrorSession {
  serial: string;
  deviceId: string;
  port: number;
  adbBin: string;
  process: ChildProcess;
  socket: net.Socket | null;
  stopped: boolean;
}

function reserveFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 27183;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

export class ScrcpyService extends EventEmitter {
  private readonly logger?: StructuredLogger;
  private readonly sessions = new Map<string, ActiveMirrorSession>();

  constructor(logger?: StructuredLogger) {
    super();
    this.logger = logger;
  }

  private resolveScrcpyServerJar(): { serverJar: string | null; version: string } {
    const bin = findExecutable('scrcpy');
    if (bin) {
      const realDir = path.dirname(fs.realpathSync(bin));
      const candidate = path.join(realDir, 'scrcpy-server');
      if (fs.existsSync(candidate)) {
        return { serverJar: candidate, version: '5.0.1' };
      }
      const shareCandidate = path.resolve(realDir, '../share/scrcpy/scrcpy-server');
      if (fs.existsSync(shareCandidate)) {
        return { serverJar: shareCandidate, version: '5.0.1' };
      }
    }
    return { serverJar: null, version: '5.0.1' };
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

  private emitStatus(status: MirrorStatusEvent): void {
    this.emit('status', status);
  }

  async startMirror(serial: string): Promise<ActionResult> {
    const deviceId = `android:${serial}`;
    if (this.sessions.has(serial)) {
      return { ok: true, message: `Embedded mirror already active for ${serial}` };
    }

    const adbBin = locateAdbBinary();
    if (!adbBin) {
      return { ok: false, message: 'ADB executable not found.' };
    }

    const caps = await this.detectScrcpy();
    const versionMatch = caps.version?.match(/(\d+\.\d+(?:\.\d+)?)/);
    const serverVersion = versionMatch ? versionMatch[1] : '5.0.1';
    const { serverJar } = this.resolveScrcpyServerJar();

    if (!serverJar) {
      return { ok: false, message: 'scrcpy-server binary not found alongside scrcpy installation.' };
    }

    const remoteJar = '/data/local/tmp/autolab-scrcpy-server.jar';
    const scid = Math.floor(Math.random() * 0x7fffffff)
      .toString(16)
      .padStart(8, '0');
    const port = await reserveFreePort();

    await runBinary(adbBin, ['-s', serial, 'push', serverJar, remoteJar], { timeoutMs: 10000 });
    await runBinary(adbBin, ['-s', serial, 'forward', `tcp:${port}`, `localabstract:scrcpy_${scid}`], {
      timeoutMs: 5000
    });

    const child = spawn(
      adbBin,
      [
        '-s',
        serial,
        'shell',
        `CLASSPATH=${remoteJar}`,
        'app_process',
        '/',
        'com.genymobile.scrcpy.Server',
        serverVersion,
        `scid=${scid}`,
        'tunnel_forward=true',
        'audio=false',
        'control=false',
        'max_size=1080',
        'max_fps=30',
        'video_bit_rate=4000000',
        'log_level=info'
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const session: ActiveMirrorSession = {
      serial,
      deviceId,
      port,
      adbBin,
      process: child,
      socket: null,
      stopped: false
    };
    this.sessions.set(serial, session);
    this.logger?.appendSystemLog('I', 'ScrcpyStream', `Starting embedded scrcpy H.264 stream on port ${port}`, deviceId);

    child.stdout?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.logger?.appendSystemLog('D', 'ScrcpyStream', msg, deviceId);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.logger?.appendSystemLog('W', 'ScrcpyStream', msg, deviceId);
      }
    });

    child.on('exit', () => {
      if (!session.stopped) {
        void this.stopMirror(serial);
      }
    });

    // Connect TCP socket with retry on BOTH error and premature EOF (before server binds abstract socket)
    let announced = false;

    const connectWithRetry = (attempt: number): void => {
      if (session.stopped || announced) return;
      const sock = net.connect(port, '127.0.0.1');
      session.socket = sock;
      const parser = new ScrcpyStreamParser();
      let bytesReceived = 0;

      sock.on('data', (chunk: Buffer) => {
        if (session.stopped) return;
        bytesReceived += chunk.length;
        try {
          const packets = parser.push(chunk);
          if (!announced && parser.width > 0 && parser.height > 0) {
            announced = true;
            this.emitStatus({
              deviceId,
              active: true,
              mode: 'scrcpy-h264',
              width: parser.width,
              height: parser.height,
              message: `Streaming ${parser.width}x${parser.height} H.264`
            });
          }
          for (const pkt of packets) {
            const out: VideoFramePacket = {
              deviceId,
              codec: pkt.codec,
              width: pkt.width,
              height: pkt.height,
              isConfig: pkt.isConfig,
              isKeyFrame: pkt.isKeyFrame,
              timestampUs: pkt.timestampUs,
              data: pkt.data
            };
            this.emit('frame', out);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Stream parse error';
          this.logger?.appendSystemLog('E', 'ScrcpyStream', msg, deviceId);
          this.emitStatus({ deviceId, active: false, mode: 'error', message: msg });
          void this.stopMirror(serial);
        }
      });

      const scheduleRetry = () => {
        if (session.stopped || announced || bytesReceived > 0) return;
        if (attempt < 15) {
          setTimeout(() => connectWithRetry(attempt + 1), 250);
        } else {
          this.emitStatus({ deviceId, active: false, mode: 'error', message: 'Timed out waiting for scrcpy video socket' });
          void this.stopMirror(serial);
        }
      };

      sock.on('close', () => {
        if (bytesReceived === 0 && !announced && !session.stopped) {
          scheduleRetry();
        }
      });

      sock.on('error', () => {
        sock.destroy();
      });
    };

    setTimeout(() => connectWithRetry(0), 350);
    return { ok: true, message: `Embedded scrcpy stream started for ${serial}` };
  }

  async stopMirror(serial: string): Promise<ActionResult> {
    const session = this.sessions.get(serial);
    if (!session) {
      return { ok: true, message: `Mirror not active for ${serial}` };
    }
    session.stopped = true;
    this.sessions.delete(serial);

    if (session.socket && !session.socket.destroyed) {
      session.socket.destroy();
    }
    if (!session.process.killed) {
      session.process.kill('SIGTERM');
    }
    await runBinary(session.adbBin, ['-s', serial, 'forward', '--remove', `tcp:${session.port}`], {
      timeoutMs: 3000
    }).catch(() => {});

    this.emitStatus({ deviceId: session.deviceId, active: false, mode: 'stopped' });
    this.logger?.appendSystemLog('I', 'ScrcpyStream', `Stopped embedded scrcpy stream for ${serial}`, session.deviceId);
    return { ok: true, message: `Stopped embedded scrcpy mirror for ${serial}` };
  }

  cleanupAll(): void {
    for (const serial of Array.from(this.sessions.keys())) {
      void this.stopMirror(serial);
    }
  }
}
