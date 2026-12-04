import fs from 'node:fs';
import path from 'node:path';
import type { ActionResult, AndroidAppAction, AndroidAppItem } from '../../../shared/types/device';
import { parsePackageVersionDumpsys, parsePackagesListOutput } from '../adb/adbParsers';
import type { AdbService } from '../adb/adbService';
import type { StructuredLogger } from '../logging/structuredLogger';

export class AndroidAppService {
  private readonly adb: AdbService;
  private readonly logger: StructuredLogger;

  constructor(adb: AdbService, logger: StructuredLogger) {
    this.adb = adb;
    this.logger = logger;
  }

  private validatePkgName(pkg: string): string {
    const clean = pkg.trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
      throw new Error(`Invalid package identifier: ${pkg}`);
    }
    return clean;
  }

  async listApps(serial: string, includeSystem = false): Promise<AndroidAppItem[]> {
    const allArgs = includeSystem ? ['pm', 'list', 'packages', '-f'] : ['pm', 'list', 'packages', '-f', '-3'];
    const [allOut, sysOut] = await Promise.all([
      this.adb.runShellArgs(serial, allArgs, 15000),
      includeSystem ? this.adb.runShellArgs(serial, ['pm', 'list', 'packages', '-s'], 10000).catch(() => '') : Promise.resolve('')
    ]);

    const sysSet = new Set<string>();
    for (const line of sysOut.split(/\r?\n/)) {
      const m = line.trim().match(/^package:(.+)$/);
      if (m) sysSet.add(m[1].trim());
    }

    return parsePackagesListOutput(allOut, sysSet);
  }

  async getAppVersion(serial: string, packageName: string): Promise<{ versionName?: string; versionCode?: string }> {
    const pkg = this.validatePkgName(packageName);
    const out = await this.adb.runShellArgs(serial, ['dumpsys', 'package', pkg], 10000);
    return parsePackageVersionDumpsys(out);
  }

  async installApks(serial: string, apkPaths: string[], updateExisting = true): Promise<ActionResult> {
    if (!apkPaths.length) {
      return { ok: false, message: 'No APK files provided.' };
    }
    for (const p of apkPaths) {
      if (!fs.existsSync(p)) {
        return { ok: false, message: `APK file not found: ${p}` };
      }
    }

    const flags = updateExisting ? ['-r', '-t'] : ['-t'];
    const args =
      apkPaths.length === 1
        ? ['-s', serial, 'install', ...flags, apkPaths[0]]
        : ['-s', serial, 'install-multiple', ...flags, ...apkPaths];

    try {
      const { stdout, stderr } = await this.adb.runAdb(args, 180000);
      const msg = stdout.trim() || stderr.trim() || 'Installation succeeded';
      this.logger.appendSystemLog('I', 'AppManager', `Installed ${apkPaths.length} APK(s): ${msg}`, `android:${serial}`);
      return { ok: true, message: msg };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'APK installation failed';
      this.logger.appendSystemLog('E', 'AppManager', `Install failed: ${msg}`, `android:${serial}`);
      return { ok: false, message: msg };
    }
  }

  async performAction(serial: string, packageName: string, action: AndroidAppAction): Promise<ActionResult> {
    const pkg = this.validatePkgName(packageName);
    const deviceId = `android:${serial}`;

    try {
      switch (action) {
        case 'launch': {
          const out = await this.adb.runShellArgs(
            serial,
            ['monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1'],
            10000
          );
          this.logger.appendSystemLog('I', 'AppManager', `Launched ${pkg}`, deviceId);
          return { ok: true, message: out.trim() || `Launched ${pkg}` };
        }
        case 'force-stop': {
          await this.adb.runShellArgs(serial, ['am', 'force-stop', pkg], 8000);
          this.logger.appendSystemLog('I', 'AppManager', `Force-stopped ${pkg}`, deviceId);
          return { ok: true, message: `Force-stopped ${pkg}` };
        }
        case 'clear-data': {
          const out = await this.adb.runShellArgs(serial, ['pm', 'clear', pkg], 10000);
          this.logger.appendSystemLog('W', 'AppManager', `Cleared app data for ${pkg}: ${out.trim()}`, deviceId);
          return { ok: true, message: out.trim() || `Cleared data for ${pkg}` };
        }
        case 'uninstall': {
          const { stdout } = await this.adb.runAdb(['-s', serial, 'uninstall', pkg], 20000);
          this.logger.appendSystemLog('W', 'AppManager', `Uninstalled ${pkg}: ${stdout.trim()}`, deviceId);
          return { ok: true, message: stdout.trim() || `Uninstalled ${pkg}` };
        }
      }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : `Action ${action} failed` };
    }
  }

  async extractApkWithDialog(serial: string, packageName: string, apkPath: string): Promise<ActionResult> {
    const pkg = this.validatePkgName(packageName);
    if (!apkPath) {
      return { ok: false, message: 'No APK path available on device for this package.' };
    }

    const { BrowserWindow, dialog } = await import('electron');
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: `${pkg}.apk`,
      filters: [{ name: 'Android Package', extensions: ['apk'] }]
    });

    if (picked.canceled || !picked.filePath) {
      return { ok: false, message: 'APK extraction cancelled.' };
    }

    try {
      await this.adb.runAdb(['-s', serial, 'pull', apkPath, picked.filePath], 120000);
      return {
        ok: true,
        message: `Extracted ${pkg} APK to ${path.basename(picked.filePath)}`,
        outputPath: picked.filePath
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Failed to extract APK' };
    }
  }
}
