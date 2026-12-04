import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  parseAndroidLsOutput,
  parseBatteryDumpsys,
  parseForegroundActivity,
  parseLogcatThreadtimeLine,
  parseMeminfoMb,
  parsePackageVersionDumpsys,
  parsePackagesListOutput,
  sanitizeAndroidPath
} from '../src/main/services/adb/adbParsers.ts';
import { AdbService, tokenizeSafeArgs } from '../src/main/services/adb/adbService.ts';
import { AndroidFileService } from '../src/main/services/android/androidFileService.ts';
import { StructuredLogger } from '../src/main/services/logging/structuredLogger.ts';

test('tokenizeSafeArgs splits quoted arguments and rejects unclosed quotes', () => {
  assert.deepEqual(tokenizeSafeArgs('dumpsys package "com.example.app"'), ['dumpsys', 'package', 'com.example.app']);
  assert.throws(() => tokenizeSafeArgs('echo "unterminated'));
});

test('AdbService blocks shell chaining metacharacters in console commands', async () => {
  const adb = new AdbService(new StructuredLogger());
  await assert.rejects(() => adb.executeConsoleCommand('123', 'ls; rm -rf /'), /Disallowed shell metacharacter/);
});

test('Phase 2 ADB parsers handle ls, packages, dumpsys version, logcat, and diagnostics', () => {
  assert.equal(sanitizeAndroidPath('sdcard/Download/../DCIM'), '/sdcard/DCIM');

  const lsSample = `total 12
drwxrwx--x 2 root sdcard_rw 4096 2026-12-04 01:10 Download
-rw-rw---- 1 u0_a1 media_rw 512 2026-12-04 01:12 test.json
`;
  const entries = parseAndroidLsOutput(lsSample, '/sdcard');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].isDirectory, true);
  assert.equal(entries[1].sizeBytes, 512);

  const pkgs = parsePackagesListOutput(
    'package:/data/app/base.apk=com.example.demo\npackage:/system/app/Car/Car.apk=com.android.car\n',
    new Set(['com.android.car'])
  );
  assert.equal(pkgs.length, 2);
  assert.equal(pkgs[0].isSystem, true);
  assert.equal(pkgs[1].isSystem, false);

  const ver = parsePackageVersionDumpsys('versionCode=4201 minSdk=30 targetSdk=35\nversionName=4.2.1-auto\n');
  assert.equal(ver.versionCode, '4201');
  assert.equal(ver.versionName, '4.2.1-auto');

  const lc = parseLogcatThreadtimeLine('12-04 01:40:12.111  1024  2048 E CarService: Audio focus lost', 'android:123');
  assert.equal(lc.level, 'E');
  assert.equal(lc.pid, '1024');
  assert.equal(lc.tag, 'CarService');

  const mem = parseMeminfoMb('MemTotal:        6144000 kB\nMemAvailable:    2048000 kB\n');
  assert.equal(mem.totalMb, 6000);
  assert.equal(mem.availableMb, 2000);

  const bat = parseBatteryDumpsys('  USB powered: true\n  level: 78\n');
  assert.equal(bat.level, 78);
  assert.equal(bat.chargingState, 'USB Charging');

  const fg = parseForegroundActivity('topResumedActivity=ActivityRecord{abc u0 com.android.settings/.Settings t12}');
  assert.equal(fg, 'com.android.settings/.Settings');
});

test('AndroidFileService lists local directories and protects system paths', async () => {
  const logger = new StructuredLogger();
  const adb = new AdbService(logger);
  const files = new AndroidFileService(adb, logger);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-fs-'));
  try {
    fs.writeFileSync(path.join(tmp, 'sample.json'), '{"ok":true}');
    const listed = files.listLocalDir(tmp);
    assert.equal(listed.entries.length, 1);
    assert.equal(listed.entries[0].name, 'sample.json');

    const delRes = await files.deleteRemote('123', '/sdcard');
    assert.equal(delRes.ok, false);
    assert.match(delRes.message, /protected system path/i);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AndroidFileService appends trailing slash for /sdcard symlink and quotes spaces in paths', async () => {
  const capturedCalls: string[][] = [];
  const mockAdb = {
    runShellArgs: async (_serial: string, args: string[]) => {
      capturedCalls.push(args);
      return 'drwxr-xr-x 2 root root 4096 2026-12-04 08:20 Download\n';
    }
  } as unknown as AdbService;

  const files = new AndroidFileService(mockAdb, new StructuredLogger());
  const sdcard = await files.listRemoteDir('123', '/sdcard');
  assert.equal(sdcard.path, '/sdcard');
  assert.equal(sdcard.entries[0]?.name, 'Download');
  assert.deepEqual(capturedCalls[0], ['ls', '-la', "'/sdcard/'"]);

  await files.mkdirRemote('123', '/sdcard/My Test Folder');
  assert.deepEqual(capturedCalls[1], ['mkdir', '-p', "'/sdcard/My Test Folder'"]);
});
