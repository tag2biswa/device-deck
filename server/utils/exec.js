import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();

const ANDROID_SDK_CANDIDATES = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  path.join(HOME, 'Library/Android/sdk'),
  path.join(HOME, 'Android/Sdk'),
  '/usr/local/share/android-sdk'
].filter(Boolean);

function findExecutable(name, extraPaths = []) {
  for (const candidate of extraPaths) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const full = path.join(dir, name);
    if (fs.existsSync(full)) {
      return full;
    }
  }
  return null;
}

export function resolveTools() {
  const adbExtras = ANDROID_SDK_CANDIDATES.map((sdk) => path.join(sdk, 'platform-tools', 'adb'));
  const emulatorExtras = ANDROID_SDK_CANDIDATES.map((sdk) => path.join(sdk, 'emulator', 'emulator'));

  return {
    adb: findExecutable('adb', adbExtras),
    emulator: findExecutable('emulator', emulatorExtras),
    xcrun: findExecutable('xcrun', ['/usr/bin/xcrun']),
    idb: findExecutable('idb', [path.join(HOME, '.local/bin/idb'), '/opt/homebrew/bin/idb', '/usr/local/bin/idb']),
    pymobiledevice3: findExecutable('pymobiledevice3', [
      path.join(HOME, '.local/bin/pymobiledevice3'),
      '/opt/homebrew/bin/pymobiledevice3',
      '/usr/local/bin/pymobiledevice3'
    ])
  };
}

export function runExec(bin, args = [], options = {}) {
  const { timeout = 15000, maxBuffer = 16 * 1024 * 1024, encoding = 'utf8', env } = options;
  return new Promise((resolve, reject) => {
    if (!bin) {
      reject(new Error('Required CLI tool is not installed or not in PATH'));
      return;
    }
    execFile(bin, args, { timeout, maxBuffer, encoding, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
      if (error) {
        const detail = (stderr && stderr.toString().trim()) || (stdout && stdout.toString().trim()) || error.message;
        const err = new Error(detail);
        err.code = error.code;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

export async function runBuffer(bin, args = [], timeout = 10000) {
  const { stdout } = await runExec(bin, args, { timeout, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}

export function spawnProcess(bin, args = [], options = {}) {
  return spawn(bin, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...options.env },
    ...options
  });
}

export function quotePosix(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function sanitizeRemotePath(remotePath) {
  if (!remotePath || typeof remotePath !== 'string') return '/';
  const normalized = path.posix.normalize(remotePath.trim());
  if (!normalized.startsWith('/')) {
    return '/' + normalized;
  }
  return normalized;
}
