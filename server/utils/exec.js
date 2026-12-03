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

const COMMON_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.local/bin')];

export function findExecutable(name, extraPaths = []) {
  for (const candidate of extraPaths) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of [...pathDirs, ...COMMON_BIN_DIRS]) {
    const full = path.join(dir, name);
    if (fs.existsSync(full)) {
      return full;
    }
  }
  return null;
}

export function resolveTools(overrides = {}) {
  const adbExtras = [overrides.customAdbPath, ...ANDROID_SDK_CANDIDATES.map((sdk) => path.join(sdk, 'platform-tools', 'adb'))].filter(Boolean);
  const emulatorExtras = ANDROID_SDK_CANDIDATES.map((sdk) => path.join(sdk, 'emulator', 'emulator'));
  const scrcpyExtras = overrides.customScrcpyPath ? [overrides.customScrcpyPath] : [];

  return {
    adb: findExecutable('adb', adbExtras),
    emulator: findExecutable('emulator', emulatorExtras),
    scrcpy: findExecutable('scrcpy', scrcpyExtras),
    xcrun: findExecutable('xcrun', ['/usr/bin/xcrun']),
    idb: findExecutable('idb'),
    pymobiledevice3: findExecutable('pymobiledevice3'),
    idevice_id: findExecutable('idevice_id'),
    ideviceinfo: findExecutable('ideviceinfo'),
    idevicescreenshot: findExecutable('idevicescreenshot'),
    idevicesyslog: findExecutable('idevicesyslog'),
    idevicepair: findExecutable('idevicepair'),
    ideviceinstaller: findExecutable('ideviceinstaller'),
    ifuse: findExecutable('ifuse'),
    appium: findExecutable('appium')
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
