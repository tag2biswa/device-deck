import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  quotePosix,
  runBuffer,
  runExec,
  sanitizeRemotePath,
  spawnProcess
} from '../utils/exec.js';
import {
  parseAdbDevices,
  parseLogcatLine,
  parseLsOutput,
  parsePackages,
  parseUiAutomatorXml
} from '../utils/parsers.js';

function escapeAdbInputText(text) {
  // adb shell input text expects spaces as %s and special shell chars escaped
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/ /g, '%s')
    .replace(/([()<>|;&$"'`*?~])/g, '\\$1');
}

export class AndroidProvider {
  constructor(tools) {
    this.tools = tools;
  }

  getCapabilities() {
    return {
      adb: Boolean(this.tools.adb),
      adbPath: this.tools.adb,
      emulator: Boolean(this.tools.emulator),
      emulatorPath: this.tools.emulator
    };
  }

  requireAdb() {
    if (!this.tools.adb) {
      throw new Error('adb not found. Install Android platform-tools or set ANDROID_HOME.');
    }
    return this.tools.adb;
  }

  async listAvds() {
    if (!this.tools.emulator) return [];
    try {
      const { stdout } = await runExec(this.tools.emulator, ['-list-avds'], { timeout: 6000 });
      return stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  async getDeviceProps(serial) {
    const adb = this.requireAdb();
    const safeShell = async (args) => {
      try {
        const { stdout } = await runExec(adb, ['-s', serial, 'shell', ...args], { timeout: 4000 });
        return stdout.trim();
      } catch {
        return '';
      }
    };

    const [model, manufacturer, androidVersion, sdkVersion, abi, wmSize, batteryRaw, ipRaw, avdNameRaw] =
      await Promise.all([
        safeShell(['getprop', 'ro.product.model']),
        safeShell(['getprop', 'ro.product.manufacturer']),
        safeShell(['getprop', 'ro.build.version.release']),
        safeShell(['getprop', 'ro.build.version.sdk']),
        safeShell(['getprop', 'ro.product.cpu.abi']),
        safeShell(['wm', 'size']),
        safeShell(['dumpsys', 'battery']),
        safeShell(['ip', '-f', 'inet', 'addr', 'show', 'wlan0']),
        serial.startsWith('emulator-') ? safeShell(['getprop', 'ro.boot.qemu.avd_name']) : Promise.resolve('')
      ]);

    let resolution = null;
    const sizeMatch = wmSize.match(/Physical size:\s*(\d+x\d+)/) || wmSize.match(/Override size:\s*(\d+x\d+)/);
    if (sizeMatch) resolution = sizeMatch[1];

    let batteryLevel = null;
    let batteryCharging = false;
    const lvlMatch = batteryRaw.match(/level:\s*(\d+)/);
    if (lvlMatch) batteryLevel = Number(lvlMatch[1]);
    if (/AC powered:\s*true|USB powered:\s*true|Wireless powered:\s*true/.test(batteryRaw)) {
      batteryCharging = true;
    }

    let ipAddress = null;
    const ipMatch = ipRaw.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);
    if (ipMatch) ipAddress = ipMatch[1];

    return {
      model: model || undefined,
      manufacturer: manufacturer || undefined,
      osVersion: androidVersion ? `Android ${androidVersion}` : undefined,
      sdkVersion: sdkVersion || undefined,
      abi: abi || undefined,
      resolution,
      batteryLevel,
      batteryCharging,
      ipAddress,
      avdName: avdNameRaw || undefined
    };
  }

  async listDevices() {
    const devices = [];
    const runningAvds = new Set();

    if (this.tools.adb) {
      try {
        const { stdout } = await runExec(this.tools.adb, ['devices', '-l'], { timeout: 6000 });
        const parsed = parseAdbDevices(stdout);
        const enriched = await Promise.all(
          parsed.map(async (d) => {
            const online = d.adbState === 'device';
            const props = online ? await this.getDeviceProps(d.serial) : {};
            if (props.avdName) runningAvds.add(props.avdName);
            const displayName =
              props.avdName?.replace(/_/g, ' ') ||
              [props.manufacturer, props.model || d.model].filter(Boolean).join(' ') ||
              d.serial;
            return {
              id: `android:${d.serial}`,
              serial: d.serial,
              platform: 'android',
              kind: d.kind,
              name: displayName,
              status: online ? 'online' : d.adbState === 'unauthorized' ? 'unauthorized' : 'offline',
              state: d.adbState,
              ...props
            };
          })
        );
        devices.push(...enriched);
      } catch (err) {
        devices.push({
          id: 'android:error',
          serial: 'adb-error',
          platform: 'android',
          kind: 'error',
          name: 'ADB Daemon Unavailable',
          status: 'error',
          state: err.message
        });
      }
    }

    const avds = await this.listAvds();
    for (const avd of avds) {
      if (runningAvds.has(avd)) continue;
      devices.push({
        id: `android:avd:${avd}`,
        serial: avd,
        avdName: avd,
        platform: 'android',
        kind: 'emulator',
        name: avd.replace(/_/g, ' '),
        status: 'offline',
        state: 'stopped'
      });
    }

    return devices;
  }

  async startEmulator(avdName, options = {}) {
    if (!this.tools.emulator) {
      throw new Error('Android emulator binary not found.');
    }
    const args = ['-avd', avdName];
    if (options.coldBoot) args.push('-no-snapshot-load');
    if (options.wipeData) args.push('-wipe-data');

    const child = spawnProcess(this.tools.emulator, args, {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
    return { started: true, avdName, pid: child.pid };
  }

  async stopEmulator(serial) {
    const adb = this.requireAdb();
    await runExec(adb, ['-s', serial, 'emu', 'kill'], { timeout: 8000 });
    return { stopped: true, serial };
  }

  async connectWireless(hostPort) {
    const adb = this.requireAdb();
    const { stdout } = await runExec(adb, ['connect', hostPort.trim()], { timeout: 10000 });
    return { output: stdout.trim() };
  }

  async pairWireless(hostPort, code) {
    const adb = this.requireAdb();
    const { stdout } = await runExec(adb, ['pair', hostPort.trim(), code.trim()], { timeout: 10000 });
    return { output: stdout.trim() };
  }

  async disconnectWireless(hostPort) {
    const adb = this.requireAdb();
    const args = hostPort ? ['disconnect', hostPort.trim()] : ['disconnect'];
    const { stdout } = await runExec(adb, args, { timeout: 6000 });
    return { output: stdout.trim() };
  }

  async captureScreen(serial) {
    const adb = this.requireAdb();
    return runBuffer(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], 8000);
  }

  async sendInput(serial, payload) {
    const adb = this.requireAdb();
    const { type } = payload;

    if (type === 'tap') {
      const x = Math.round(Number(payload.x));
      const y = Math.round(Number(payload.y));
      await runExec(adb, ['-s', serial, 'shell', 'input', 'tap', String(x), String(y)]);
      return { ok: true };
    }

    if (type === 'swipe') {
      const x1 = Math.round(Number(payload.x1));
      const y1 = Math.round(Number(payload.y1));
      const x2 = Math.round(Number(payload.x2));
      const y2 = Math.round(Number(payload.y2));
      const duration = Math.max(50, Math.min(3000, Math.round(Number(payload.duration || 260))));
      await runExec(adb, [
        '-s',
        serial,
        'shell',
        'input',
        'swipe',
        String(x1),
        String(y1),
        String(x2),
        String(y2),
        String(duration)
      ]);
      return { ok: true };
    }

    if (type === 'key') {
      const key = String(payload.key || '').trim();
      if (!/^[A-Z0-9_]+$/.test(key)) {
        throw new Error('Invalid keycode');
      }
      await runExec(adb, ['-s', serial, 'shell', 'input', 'keyevent', key]);
      return { ok: true };
    }

    if (type === 'text') {
      const text = String(payload.text || '');
      if (!text) return { ok: true };
      const escaped = escapeAdbInputText(text);
      await runExec(adb, ['-s', serial, 'shell', 'input', 'text', escaped]);
      return { ok: true };
    }

    if (type === 'rotate') {
      const rotation = Number(payload.rotation ?? 0) % 4;
      await runExec(adb, [
        '-s',
        serial,
        'shell',
        `settings put system accelerometer_rotation 0 && settings put system user_rotation ${rotation}`
      ]);
      return { ok: true };
    }

    if (type === 'openUrl') {
      const url = String(payload.url || '').trim();
      if (!url) throw new Error('URL is required');
      await runExec(adb, ['-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', quotePosix(url)]);
      return { ok: true };
    }

    throw new Error(`Unsupported input type: ${type}`);
  }

  async listFiles(serial, rawPath = '/sdcard') {
    const adb = this.requireAdb();
    const targetPath = sanitizeRemotePath(rawPath);
    const { stdout } = await runExec(
      adb,
      ['-s', serial, 'shell', `ls -la ${quotePosix(targetPath)}`],
      { timeout: 10000 }
    );
    return {
      path: targetPath,
      entries: parseLsOutput(stdout, targetPath)
    };
  }

  async pushFile(serial, localPath, remoteDir, filename) {
    const adb = this.requireAdb();
    const cleanDir = sanitizeRemotePath(remoteDir || '/sdcard');
    const cleanName = path.posix.basename(filename || path.basename(localPath));
    const dest = cleanDir === '/' ? `/${cleanName}` : `${cleanDir}/${cleanName}`;
    const { stdout } = await runExec(adb, ['-s', serial, 'push', localPath, dest], { timeout: 120000 });
    return { path: dest, output: stdout.trim() };
  }

  async pullFileToTemp(serial, remotePath) {
    const adb = this.requireAdb();
    const cleanRemote = sanitizeRemotePath(remotePath);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devicedeck-pull-'));
    const filename = path.posix.basename(cleanRemote) || 'file';
    const localDest = path.join(tmpDir, filename);
    await runExec(adb, ['-s', serial, 'pull', cleanRemote, localDest], { timeout: 120000 });
    return { tmpDir, localDest, filename };
  }

  async mkdir(serial, remotePath) {
    const adb = this.requireAdb();
    const cleanRemote = sanitizeRemotePath(remotePath);
    await runExec(adb, ['-s', serial, 'shell', `mkdir -p ${quotePosix(cleanRemote)}`]);
    return { path: cleanRemote };
  }

  async deleteFile(serial, remotePath) {
    const adb = this.requireAdb();
    const cleanRemote = sanitizeRemotePath(remotePath);
    if (cleanRemote === '/' || cleanRemote === '/sdcard' || cleanRemote === '/data') {
      throw new Error(`Refusing to delete protected root path: ${cleanRemote}`);
    }
    await runExec(adb, ['-s', serial, 'shell', `rm -rf ${quotePosix(cleanRemote)}`]);
    return { deleted: cleanRemote };
  }

  async renameFile(serial, fromPath, toPath) {
    const adb = this.requireAdb();
    const src = sanitizeRemotePath(fromPath);
    const dst = sanitizeRemotePath(toPath);
    await runExec(adb, ['-s', serial, 'shell', `mv ${quotePosix(src)} ${quotePosix(dst)}`]);
    return { from: src, to: dst };
  }

  async listApps(serial, includeSystem = false) {
    const adb = this.requireAdb();
    const args = ['-s', serial, 'shell', 'pm', 'list', 'packages', '-f'];
    if (!includeSystem) args.push('-3');
    const { stdout } = await runExec(adb, args, { timeout: 12000 });
    return parsePackages(stdout, includeSystem);
  }

  async installApk(serial, localApkPath) {
    const adb = this.requireAdb();
    const { stdout } = await runExec(adb, ['-s', serial, 'install', '-r', '-t', localApkPath], {
      timeout: 120000
    });
    return { output: stdout.trim() };
  }

  async appAction(serial, packageName, action) {
    const adb = this.requireAdb();
    if (!/^[a-zA-Z0-9._-]+$/.test(packageName)) {
      throw new Error('Invalid package name');
    }
    if (action === 'launch') {
      const { stdout } = await runExec(adb, [
        '-s',
        serial,
        'shell',
        'monkey',
        '-p',
        packageName,
        '-c',
        'android.intent.category.LAUNCHER',
        '1'
      ]);
      return { output: stdout.trim() };
    }
    if (action === 'force-stop') {
      await runExec(adb, ['-s', serial, 'shell', 'am', 'force-stop', packageName]);
      return { ok: true };
    }
    if (action === 'clear-data') {
      const { stdout } = await runExec(adb, ['-s', serial, 'shell', 'pm', 'clear', packageName]);
      return { output: stdout.trim() };
    }
    if (action === 'uninstall') {
      const { stdout } = await runExec(adb, ['-s', serial, 'uninstall', packageName]);
      return { output: stdout.trim() };
    }
    if (action === 'info') {
      const { stdout } = await runExec(adb, ['-s', serial, 'shell', `dumpsys package ${packageName} | head -n 80`]);
      return { output: stdout };
    }
    throw new Error(`Unsupported app action: ${action}`);
  }

  async inspectUi(serial) {
    const adb = this.requireAdb();
    const dumpPath = '/data/local/tmp/_devicedeck_ui.xml';
    await runExec(adb, ['-s', serial, 'shell', `uiautomator dump ${dumpPath}`], { timeout: 12000 });
    const { stdout } = await runExec(adb, ['-s', serial, 'exec-out', 'cat', dumpPath], { timeout: 8000 });
    return {
      xml: stdout,
      tree: parseUiAutomatorXml(stdout)
    };
  }

  async applyDebugToggle(serial, toggle, value) {
    const adb = this.requireAdb();
    const pokeProps = 'service call activity 1599295570 >/dev/null 2>&1 || true';

    switch (toggle) {
      case 'layoutBounds': {
        const flag = value ? 'true' : 'false';
        await runExec(adb, ['-s', serial, 'shell', `setprop debug.layout ${flag} && ${pokeProps}`]);
        return { toggle, value: Boolean(value) };
      }
      case 'gpuOverdraw': {
        const flag = value ? 'show' : 'false';
        await runExec(adb, ['-s', serial, 'shell', `setprop debug.hwui.overdraw ${flag} && ${pokeProps}`]);
        return { toggle, value: Boolean(value) };
      }
      case 'pointerLocation': {
        const flag = value ? '1' : '0';
        await runExec(adb, ['-s', serial, 'shell', `settings put system pointer_location ${flag}`]);
        return { toggle, value: Boolean(value) };
      }
      case 'darkMode': {
        const mode = value ? 'yes' : 'no';
        await runExec(adb, ['-s', serial, 'shell', `cmd uimode night ${mode}`]);
        return { toggle, value: Boolean(value) };
      }
      case 'stayAwake': {
        const mode = value ? 'usb' : 'false';
        await runExec(adb, ['-s', serial, 'shell', `svc power stayon ${mode}`]);
        return { toggle, value: Boolean(value) };
      }
      case 'batteryLevel': {
        const lvl = Math.max(0, Math.min(100, Math.round(Number(value))));
        await runExec(adb, ['-s', serial, 'shell', `dumpsys battery set level ${lvl}`]);
        return { toggle, value: lvl };
      }
      case 'batteryReset': {
        await runExec(adb, ['-s', serial, 'shell', 'dumpsys battery reset']);
        return { toggle, value: true };
      }
      case 'clearLogcat': {
        await runExec(adb, ['-s', serial, 'logcat', '-c']);
        return { toggle, value: true };
      }
      default:
        throw new Error(`Unknown debug toggle: ${toggle}`);
    }
  }

  async runShell(serial, command) {
    const adb = this.requireAdb();
    const { stdout, stderr } = await runExec(adb, ['-s', serial, 'shell', command], { timeout: 20000 });
    return { stdout, stderr };
  }

  spawnLogcat(serial, onLine, onError, onClose) {
    const adb = this.requireAdb();
    const child = spawnProcess(adb, ['-s', serial, 'logcat', '-v', 'threadtime', '-T', '120']);
    let buffer = '';

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) {
          onLine(parseLogcatLine(line));
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) onError(msg);
    });

    child.on('close', (code) => onClose(code));
    return child;
  }
}
