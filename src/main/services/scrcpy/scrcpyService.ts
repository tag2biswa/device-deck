import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type {
  ActionResult,
  MirrorStatusEvent,
  ScrcpyMirrorOptions,
  ScrcpyStatusInfo,
  VideoFramePacket
} from '../../../shared/types/device';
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

interface ActiveRecordingSession {
  serial: string;
  deviceId: string;
  mode: 'scrcpy' | 'adb';
  process: ChildProcess;
  localFile: string;
  remoteFile?: string;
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
  private readonly recordings = new Map<string, ActiveRecordingSession>();

  constructor(logger?: StructuredLogger) {
    super();
    this.logger = logger;
  }

  private resolveScrcpyServerJar(): { serverJar: string | null } {
    const bin = findExecutable('scrcpy');
    if (bin) {
      const realDir = path.dirname(fs.realpathSync(bin));
      const candidate = path.join(realDir, 'scrcpy-server');
      if (fs.existsSync(candidate)) {
        return { serverJar: candidate };
      }
      const shareCandidate = path.resolve(realDir, '../share/scrcpy/scrcpy-server');
      if (fs.existsSync(shareCandidate)) {
        return { serverJar: shareCandidate };
      }
    }
    return { serverJar: null };
  }

  async detectScrcpy(): Promise<ScrcpyStatusInfo> {
    const bin = findExecutable('scrcpy');
    if (!bin) {
      return {
        available: false,
        executablePath: null,
        version: null,
        reason: 'scrcpy binary not found in PATH. Install scrcpy for live Android HU mirroring.'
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

  async startMirror(serial: string, options: ScrcpyMirrorOptions = {}): Promise<ActionResult> {
    const deviceId = `android:${serial}`;
    if (this.sessions.has(serial)) {
      await this.stopMirror(serial);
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

    const maxSize = Math.max(480, Math.min(1920, Number(options.maxSize ?? 1080)));
    const videoBitRate = Math.max(500_000, Math.min(20_000_000, Number(options.videoBitRate ?? 4_000_000)));
    const maxFps = Math.max(5, Math.min(60, Number(options.maxFps ?? 30)));

    const remoteJar = '/data/local/tmp/autolab-scrcpy-server.jar';
    const scid = Math.floor(Math.random() * 0x7fffffff)
      .toString(16)
      .padStart(8, '0');
    const port = await reserveFreePort();

    await runBinary(adbBin, ['-s', serial, 'push', serverJar, remoteJar], { timeoutMs: 12000 });
    await runBinary(adbBin, ['-s', serial, 'forward', `tcp:${port}`, `localabstract:scrcpy_${scid}`], {
      timeoutMs: 6000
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
        `max_size=${maxSize}`,
        `max_fps=${maxFps}`,
        `video_bit_rate=${videoBitRate}`,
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
    this.logger?.appendSystemLog(
      'I',
      'ScrcpyStream',
      `Starting embedded H.264 stream (maxSize=${maxSize}, bitrate=${Math.round(videoBitRate / 1_000_000)}M, fps=${maxFps})`,
      deviceId
    );

    child.stdout?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) this.logger?.appendSystemLog('D', 'ScrcpyStream', msg, deviceId);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) this.logger?.appendSystemLog('W', 'ScrcpyStream', msg, deviceId);
    });

    child.on('exit', () => {
      if (!session.stopped) {
        void this.stopMirror(serial, 'disconnected');
      }
    });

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
              message: `Streaming ${parser.width}x${parser.height} @ ${maxFps}fps`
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
          void this.stopMirror(serial, 'error');
        }
      });

      const scheduleRetry = () => {
        if (session.stopped || announced || bytesReceived > 0) return;
        if (attempt < 15) {
          setTimeout(() => connectWithRetry(attempt + 1), 250);
        } else {
          this.emitStatus({ deviceId, active: false, mode: 'error', message: 'Timed out waiting for scrcpy video socket' });
          void this.stopMirror(serial, 'error');
        }
      };

      sock.on('close', () => {
        if (bytesReceived === 0 && !announced && !session.stopped) {
          scheduleRetry();
        } else if (announced && !session.stopped) {
          void this.stopMirror(serial, 'disconnected');
        }
      });

      sock.on('error', () => {
        sock.destroy();
      });
    };

    setTimeout(() => connectWithRetry(0), 350);
    return { ok: true, message: `Embedded scrcpy stream started for ${serial}` };
  }

  async stopMirror(serial: string, mode: 'stopped' | 'disconnected' | 'error' = 'stopped'): Promise<ActionResult> {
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

    this.emitStatus({
      deviceId: session.deviceId,
      active: false,
      mode,
      message: mode === 'disconnected' ? 'Device disconnected — stream stopped' : undefined
    });
    this.logger?.appendSystemLog('I', 'ScrcpyStream', `Mirror ended (${mode}) for ${serial}`, session.deviceId);
    return { ok: true, message: `Stopped embedded scrcpy mirror for ${serial}` };
  }

  async startRecording(serial: string, savePath: string, options: ScrcpyMirrorOptions = {}): Promise<ActionResult> {
    const deviceId = `android:${serial}`;
    if (this.recordings.has(serial)) {
      return { ok: false, message: 'A screen recording is already in progress for this device.' };
    }

    const scrcpyBin = findExecutable('scrcpy');
    const adbBin = locateAdbBinary();
    if (!adbBin) {
      return { ok: false, message: 'ADB executable not found.' };
    }

    fs.mkdirSync(path.dirname(savePath), { recursive: true });

    if (scrcpyBin) {
      const env = { ...process.env, ADB: adbBin };
      const maxSize = Math.max(480, Math.min(1920, Number(options.maxSize ?? 1080)));
      const bitRate = Math.max(500_000, Math.min(20_000_000, Number(options.videoBitRate ?? 4_000_000)));
      const child = spawn(
        scrcpyBin,
        [
          '-s',
          serial,
          '--no-window',
          '--no-playback',
          '--no-audio',
          `--max-size=${maxSize}`,
          `--video-bit-rate=${bitRate}`,
          '--record',
          savePath
        ],
        { env, stdio: ['ignore', 'pipe', 'pipe'] }
      );
      this.recordings.set(serial, { serial, deviceId, mode: 'scrcpy', process: child, localFile: savePath });
      this.logger?.appendSystemLog('I', 'ScrcpyRecord', `Started MP4 recording -> ${savePath}`, deviceId);
      return { ok: true, message: `Recording via scrcpy to ${path.basename(savePath)}`, outputPath: savePath };
    }

    const remoteFile = `/sdcard/_autolab_rec_${Date.now()}.mp4`;
    const child = spawn(adbBin, ['-s', serial, 'shell', 'screenrecord', remoteFile], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
    this.recordings.set(serial, { serial, deviceId, mode: 'adb', process: child, localFile: savePath, remoteFile });
    this.logger?.appendSystemLog('I', 'AdbRecord', `Started adb screenrecord -> ${remoteFile}`, deviceId);
    return { ok: true, message: 'Recording via adb screenrecord', outputPath: savePath };
  }

  async stopRecording(serial: string): Promise<ActionResult> {
    const rec = this.recordings.get(serial);
    if (!rec) {
      return { ok: false, message: 'No active recording for this device.' };
    }
    this.recordings.delete(serial);

    const adbBin = locateAdbBinary();

    if (rec.mode === 'adb' && adbBin && rec.remoteFile) {
      await runBinary(adbBin, ['-s', serial, 'shell', 'pkill', '-2', 'screenrecord'], { timeoutMs: 4000 }).catch(() => {});
      if (!rec.process.killed) rec.process.kill('SIGINT');
      await new Promise((r) => setTimeout(r, 1200));
      await runBinary(adbBin, ['-s', serial, 'pull', rec.remoteFile, rec.localFile], { timeoutMs: 30000 });
      await runBinary(adbBin, ['-s', serial, 'shell', 'rm', '-f', rec.remoteFile], { timeoutMs: 4000 }).catch(() => {});
    } else {
      if (!rec.process.killed) rec.process.kill('SIGINT');
      await new Promise((r) => setTimeout(r, 1000));
    }

    const exists = fs.existsSync(rec.localFile);
    const size = exists ? fs.statSync(rec.localFile).size : 0;
    this.logger?.appendSystemLog('I', 'Recording', `Saved recording (${size} bytes) -> ${rec.localFile}`, rec.deviceId);
    return {
      ok: exists && size > 0,
      message: exists ? `Saved recording (${Math.round(size / 1024)} KB) to ${rec.localFile}` : 'Recording file was empty.',
      outputPath: rec.localFile
    };
  }

  getDefaultRecordingPath(serial: string): string {
    const safe = serial.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(os.homedir(), 'Downloads', `autolab-${safe}-${Date.now()}.mp4`);
  }

  cleanupAll(): void {
    for (const serial of Array.from(this.sessions.keys())) {
      void this.stopMirror(serial);
    }
    for (const rec of this.recordings.values()) {
      if (!rec.process.killed) rec.process.kill('SIGINT');
    }
    this.recordings.clear();
  }
}
