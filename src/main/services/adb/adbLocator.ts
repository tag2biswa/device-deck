import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function findExecutable(name: string, extraCandidates: string[] = []): string | null {
  const ext = process.platform === 'win32' && !name.endsWith('.exe') ? '.exe' : '';
  const targetName = `${name}${ext}`;

  for (const candidate of extraCandidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  const envPathDirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const standardDirs =
    process.platform === 'win32'
      ? []
      : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', path.join(os.homedir(), '.local', 'bin')];

  for (const dir of [...envPathDirs, ...standardDirs]) {
    const fullPath = path.join(dir, targetName);
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }

  return null;
}

export function locateAdbBinary(): string | null {
  const home = os.homedir();
  const sdkRoots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(home, 'Library', 'Android', 'sdk'),
    path.join(home, 'Android', 'Sdk'),
    path.join(home, 'AppData', 'Local', 'Android', 'Sdk'),
    '/usr/local/share/android-sdk'
  ].filter((p): p is string => Boolean(p));

  const binaryName = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const candidates = sdkRoots.map((sdk) => path.join(sdk, 'platform-tools', binaryName));

  return findExecutable('adb', candidates);
}
