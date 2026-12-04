import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ActionResult,
  FileEntryItem,
  TransferHistoryEntry,
  TransferProgressEvent
} from '../../../shared/types/device';
import { parseAndroidLsOutput, sanitizeAndroidPath } from '../adb/adbParsers';
import type { AdbService } from '../adb/adbService';
import type { StructuredLogger } from '../logging/structuredLogger';

const PROTECTED_ANDROID_PATHS = new Set(['/', '/sdcard', '/data', '/system', '/vendor', '/storage']);

function quoteRemotePath(remotePath: string): string {
  return `'${remotePath.replace(/'/g, `'\\''`)}'`;
}

interface ActiveTransfer {
  id: string;
  deviceId: string;
  direction: 'push' | 'pull';
  fileName: string;
  process: ChildProcess;
  cancelled: boolean;
}

export class AndroidFileService extends EventEmitter {
  private readonly adb: AdbService;
  private readonly logger: StructuredLogger;
  private readonly activeTransfers = new Map<string, ActiveTransfer>();
  private readonly history: TransferHistoryEntry[] = [];

  constructor(adb: AdbService, logger: StructuredLogger) {
    super();
    this.adb = adb;
    this.logger = logger;
  }

  getHomeDir(): string {
    return os.homedir();
  }

  getTransferHistory(): TransferHistoryEntry[] {
    return [...this.history].reverse();
  }

  listLocalDir(rawDir?: string): { path: string; entries: FileEntryItem[] } {
    const targetDir = path.resolve(rawDir || os.homedir());
    const stat = fs.statSync(targetDir);
    if (!stat.isDirectory()) {
      throw new Error(`Not a directory: ${targetDir}`);
    }

    const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
    const entries: FileEntryItem[] = [];

    for (const d of dirents) {
      if (d.name === '.DS_Store') continue;
      const fullPath = path.join(targetDir, d.name);
      let sizeBytes = 0;
      let modifiedAt = '';
      let isDirectory = d.isDirectory();
      try {
        const st = fs.statSync(fullPath);
        isDirectory = st.isDirectory();
        sizeBytes = st.size;
        modifiedAt = st.mtime.toISOString().slice(0, 16).replace('T', ' ');
      } catch {
        // skip unreadable metadata
      }
      entries.push({
        name: d.name,
        path: fullPath,
        isDirectory,
        isSymlink: d.isSymbolicLink(),
        sizeBytes,
        modifiedAt
      });
    }

    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { path: targetDir, entries };
  }

  async listRemoteDir(serial: string, rawPath = '/sdcard'): Promise<{ path: string; entries: FileEntryItem[] }> {
    const targetPath = sanitizeAndroidPath(rawPath);
    // Append trailing slash so symlinked roots like /sdcard dereference to directory contents
    const lsTarget = targetPath === '/' ? '/' : `${targetPath}/`;
    const out = await this.adb.runShellArgs(serial, ['ls', '-la', quoteRemotePath(lsTarget)], 12000);
    return {
      path: targetPath,
      entries: parseAndroidLsOutput(out, targetPath)
    };
  }

  private async remoteExists(serial: string, remoteFile: string): Promise<boolean> {
    try {
      const out = await this.adb.runShellArgs(serial, ['ls', '-d', quoteRemotePath(remoteFile)], 5000);
      return out.trim().length > 0 && !/no such file/i.test(out);
    } catch {
      return false;
    }
  }

  private emitProgress(ev: TransferProgressEvent): void {
    this.emit('progress', ev);
  }

  private recordHistory(entry: TransferHistoryEntry): void {
    this.history.push(entry);
    if (this.history.length > 200) this.history.shift();
  }

  private runTransferProcess(
    transferId: string,
    deviceId: string,
    direction: 'push' | 'pull',
    fileName: string,
    args: string[]
  ): Promise<string> {
    const adbBin = this.adb.requireAdb();
    return new Promise((resolve, reject) => {
      const child = spawn(adbBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const active: ActiveTransfer = {
        id: transferId,
        deviceId,
        direction,
        fileName,
        process: child,
        cancelled: false
      };
      this.activeTransfers.set(transferId, active);

      this.emitProgress({
        transferId,
        deviceId,
        direction,
        fileName,
        status: 'running',
        percent: 10
      });

      let stdout = '';
      let stderr = '';

      const parsePct = (txt: string) => {
        const matches = [...txt.matchAll(/\[\s*(\d+)%\]/g)];
        if (matches.length > 0) {
          const pct = Number(matches[matches.length - 1][1]);
          this.emitProgress({ transferId, deviceId, direction, fileName, status: 'running', percent: pct });
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        const str = chunk.toString('utf8');
        stdout += str;
        parsePct(str);
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        const str = chunk.toString('utf8');
        stderr += str;
        parsePct(str);
      });

      child.on('close', (code) => {
        this.activeTransfers.delete(transferId);
        if (active.cancelled) {
          this.emitProgress({ transferId, deviceId, direction, fileName, status: 'cancelled', percent: 0 });
          reject(new Error('Transfer cancelled by user'));
          return;
        }
        if (code !== 0) {
          const msg = stderr.trim() || stdout.trim() || `ADB transfer failed (exit ${code})`;
          this.emitProgress({ transferId, deviceId, direction, fileName, status: 'failed', percent: 0, message: msg });
          reject(new Error(msg));
          return;
        }
        this.emitProgress({ transferId, deviceId, direction, fileName, status: 'completed', percent: 100 });
        resolve(stdout.trim() || stderr.trim());
      });
    });
  }

  async pushFile(
    serial: string,
    localPath: string,
    remoteDir: string,
    overwrite = false
  ): Promise<ActionResult> {
    if (!fs.existsSync(localPath)) {
      return { ok: false, message: `Local file not found: ${localPath}` };
    }
    const stat = fs.statSync(localPath);
    const cleanDir = sanitizeAndroidPath(remoteDir || '/sdcard');
    const fileName = path.basename(localPath);
    const remoteDest = cleanDir === '/' ? `/${fileName}` : `${cleanDir}/${fileName}`;
    const deviceId = `android:${serial}`;

    if (!overwrite && (await this.remoteExists(serial, remoteDest))) {
      return {
        ok: false,
        exists: true,
        message: `Destination already exists on Android HU: ${remoteDest}`
      };
    }

    const transferId = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const output = await this.runTransferProcess(transferId, deviceId, 'push', fileName, [
        '-s',
        serial,
        'push',
        localPath,
        remoteDest
      ]);
      this.recordHistory({
        id: transferId,
        deviceId,
        direction: 'push',
        localPath,
        remotePath: remoteDest,
        sizeBytes: stat.size,
        status: 'completed',
        timestamp: new Date().toISOString()
      });
      this.logger.appendSystemLog('I', 'FileTransfer', `Pushed ${fileName} -> ${remoteDest}`, deviceId);
      return { ok: true, message: output || `Uploaded ${fileName} to ${remoteDest}`, outputPath: remoteDest };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      this.recordHistory({
        id: transferId,
        deviceId,
        direction: 'push',
        localPath,
        remotePath: remoteDest,
        sizeBytes: stat.size,
        status: /cancelled/i.test(msg) ? 'cancelled' : 'failed',
        error: msg,
        timestamp: new Date().toISOString()
      });
      return { ok: false, message: msg };
    }
  }

  async pullFile(
    serial: string,
    remotePath: string,
    localDir: string,
    overwrite = false
  ): Promise<ActionResult> {
    const cleanRemote = sanitizeAndroidPath(remotePath);
    const fileName = path.posix.basename(cleanRemote);
    const resolvedDir = path.resolve(localDir || os.homedir());
    const localDest = path.join(resolvedDir, fileName);
    const deviceId = `android:${serial}`;

    if (!overwrite && fs.existsSync(localDest)) {
      return {
        ok: false,
        exists: true,
        message: `Local file already exists: ${localDest}`
      };
    }

    const transferId = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const output = await this.runTransferProcess(transferId, deviceId, 'pull', fileName, [
        '-s',
        serial,
        'pull',
        cleanRemote,
        localDest
      ]);
      const sizeBytes = fs.existsSync(localDest) ? fs.statSync(localDest).size : 0;
      this.recordHistory({
        id: transferId,
        deviceId,
        direction: 'pull',
        localPath: localDest,
        remotePath: cleanRemote,
        sizeBytes,
        status: 'completed',
        timestamp: new Date().toISOString()
      });
      this.logger.appendSystemLog('I', 'FileTransfer', `Pulled ${cleanRemote} -> ${localDest}`, deviceId);
      return { ok: true, message: output || `Downloaded ${fileName} to ${resolvedDir}`, outputPath: localDest };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download failed';
      this.recordHistory({
        id: transferId,
        deviceId,
        direction: 'pull',
        localPath: localDest,
        remotePath: cleanRemote,
        sizeBytes: 0,
        status: /cancelled/i.test(msg) ? 'cancelled' : 'failed',
        error: msg,
        timestamp: new Date().toISOString()
      });
      return { ok: false, message: msg };
    }
  }

  cancelTransfer(transferId: string): ActionResult {
    const active = this.activeTransfers.get(transferId);
    if (!active) {
      return { ok: false, message: 'Transfer already completed or not found.' };
    }
    active.cancelled = true;
    if (!active.process.killed) {
      active.process.kill('SIGTERM');
    }
    return { ok: true, message: `Cancelling transfer ${active.fileName}...` };
  }

  async deleteRemote(serial: string, remotePath: string): Promise<ActionResult> {
    const clean = sanitizeAndroidPath(remotePath);
    if (PROTECTED_ANDROID_PATHS.has(clean)) {
      return { ok: false, message: `Refusing to delete protected system path: ${clean}` };
    }
    await this.adb.runShellArgs(serial, ['rm', '-rf', quoteRemotePath(clean)], 10000);
    this.logger.appendSystemLog('W', 'FileTransfer', `Deleted remote path ${clean}`, `android:${serial}`);
    return { ok: true, message: `Deleted ${clean}` };
  }

  async mkdirRemote(serial: string, remotePath: string): Promise<ActionResult> {
    const clean = sanitizeAndroidPath(remotePath);
    await this.adb.runShellArgs(serial, ['mkdir', '-p', quoteRemotePath(clean)], 8000);
    return { ok: true, message: `Created directory ${clean}`, outputPath: clean };
  }

  async renameRemote(serial: string, fromPath: string, toPath: string): Promise<ActionResult> {
    const src = sanitizeAndroidPath(fromPath);
    const dst = sanitizeAndroidPath(toPath);
    if (PROTECTED_ANDROID_PATHS.has(src)) {
      return { ok: false, message: `Refusing to rename protected path: ${src}` };
    }
    await this.adb.runShellArgs(serial, ['mv', quoteRemotePath(src), quoteRemotePath(dst)], 8000);
    return { ok: true, message: `Renamed ${path.posix.basename(src)} -> ${path.posix.basename(dst)}` };
  }
}
