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
  parseBluetoothDumpsys,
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
  constructor(tools, options = {}) {
    this.tools = tools;
    this.recordingsDir = options.recordingsDir || path.join(os.tmpdir(), 'autolab-recordings');
    this.scrcpySessions = new Map();
    this.recordingSessions = new Map();
    this._avdCache = { at: 0, list: [] };
  }

  getCapabilities() {
    return {
      adb: Boolean(this.tools.adb),
      adbPath: this.tools.adb,
      emulator: Boolean(this.tools.emulator),
      emulatorPath: this.tools.emulator,
      scrcpy: Boolean(this.tools.scrcpy),
      scrcpyPath: this.tools.scrcpy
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
    if (Date.now() - this._avdCache.at < 30000) {
      return this._avdCache.list;
    }
    try {
      const { stdout } = await runExec(this.tools.emulator, ['-list-avds'], { timeout: 2500 });
      const list = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      this._avdCache = { at: Date.now(), list };
      return list;
    } catch {
      this._avdCache = { at: Date.now(), list: [] };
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

    const [model, manufacturer, androidVersion, sdkVersion, abi, buildNumber, wmSize, batteryRaw, ipRaw, avdNameRaw] =
      await Promise.all([
        safeShell(['getprop', 'ro.product.model']),
        safeShell(['getprop', 'ro.product.manufacturer']),
        safeShell(['getprop', 'ro.build.version.release']),
        safeShell(['getprop', 'ro.build.version.sdk']),
        safeShell(['getprop', 'ro.product.cpu.abi']),
        safeShell(['getprop', 'ro.build.display.id']),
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
      buildNumber: buildNumber || undefined,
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
              connectionType: d.kind,
              name: displayName,
              status: online ? 'online' : d.adbState === 'unauthorized' ? 'unauthorized' : 'offline',
              state: d.adbState,
              scrcpyRunning: this.scrcpySessions.has(d.serial),
              recordingActive: this.recordingSessions.has(d.serial),
              capabilities: {
                mirroring: online,
                scrcpy: Boolean(this.tools.scrcpy) && online,
                recording: online,
                touch: online,
                files: online,
                apps: online,
                logcat: online,
                uiInspector: online
              },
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
          connectionType: 'error',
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
        connectionType: 'emulator',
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

  async getBluetoothStatus(serial) {
    const adb = this.requireAdb();
    const [{ stdout: dumpOut }, { stdout: settingOut }] = await Promise.all([
      runExec(adb, ['-s', serial, 'shell', 'dumpsys', 'bluetooth_manager'], { timeout: 8000 }).catch(() => ({ stdout: '' })),
      runExec(adb, ['-s', serial, 'shell', 'settings', 'get', 'global', 'bluetooth_on'], { timeout: 4000 }).catch(() => ({ stdout: '' }))
    ]);
    const parsed = parseBluetoothDumpsys(dumpOut);
    if (settingOut.trim() === '1' && !parsed.enabled) {
      parsed.enabled = true;
    }
    return parsed;
  }

  async startScrcpy(serial, options = {}) {
    if (!this.tools.scrcpy) {
      throw new Error('scrcpy is not installed. Install it via `brew install scrcpy` or use built-in ADB frame streaming.');
    }
    if (this.scrcpySessions.has(serial)) {
      return { running: true, serial, pid: this.scrcpySessions.get(serial).pid };
    }
    const args = ['-s', serial, '--window-title', `AutoLab HU - ${serial}`];
    if (options.maxSize) args.push('--max-size', String(options.maxSize));
    if (options.bitRate) args.push('--video-bit-rate', String(options.bitRate));
    if (options.maxFps) args.push('--max-fps', String(options.maxFps));

    const child = spawnProcess(this.tools.scrcpy, args, { detached: false });
    this.scrcpySessions.set(serial, child);
    child.on('exit', () => {
      this.scrcpySessions.delete(serial);
    });
    return { running: true, serial, pid: child.pid, args };
  }

  async stopScrcpy(serial) {
    const child = this.scrcpySessions.get(serial);
    if (child && !child.killed) {
      child.kill('SIGTERM');
    }
    this.scrcpySessions.delete(serial);
    return { running: false, serial };
  }

  async startRecording(serial, options = {}) {
    if (this.recordingSessions.has(serial)) {
      throw new Error('A screen recording is already active for this device.');
    }
    fs.mkdirSync(this.recordingsDir, { recursive: true });
    const filename = `autolab-${serial.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}.mp4`;
    const localFile = path.join(this.recordingsDir, filename);

    if (this.tools.scrcpy) {
      const args = ['-s', serial, '--no-window', '--no-playback', '--record', localFile];
      if (options.maxSize) args.push('--max-size', String(options.maxSize));
      if (options.bitRate) args.push('--video-bit-rate', String(options.bitRate));
      const child = spawnProcess(this.tools.scrcpy, args);
      this.recordingSessions.set(serial, { mode: 'scrcpy', child, localFile, filename, startedAt: new Date().toISOString() });
      return { recording: true, mode: 'scrcpy', filename };
    }

    const adb = this.requireAdb();
    const remoteFile = `/sdcard/_autolab_rec_${Date.now()}.mp4`;
    const args = ['-s', serial, 'shell', 'screenrecord'];
    if (options.bitRate) {
      const bps = String(options.bitRate).endsWith('M')
        ? String(parseInt(options.bitRate, 10) * 1000000)
        : String(options.bitRate);
      args.push('--bit-rate', bps);
    }
    args.push(remoteFile);
    const child = spawnProcess(adb, args);
    this.recordingSessions.set(serial, { mode: 'adb', child, remoteFile, localFile, filename, startedAt: new Date().toISOString() });
    return { recording: true, mode: 'adb-screenrecord', filename };
  }

  async stopRecording(serial) {
    const rec = this.recordingSessions.get(serial);
    if (!rec) {
      throw new Error('No active screen recording for this device.');
    }
    this.recordingSessions.delete(serial);

    if (rec.mode === 'adb') {
      const adb = this.requireAdb();
      await runExec(adb, ['-s', serial, 'shell', 'pkill -2 screenrecord || true'], { timeout: 5000 }).catch(() => {});
      if (!rec.child.killed) {
        rec.child.kill('SIGINT');
      }
      await new Promise((r) => setTimeout(r, 1200));
      await runExec(adb, ['-s', serial, 'pull', rec.remoteFile, rec.localFile], { timeout: 30000 });
      await runExec(adb, ['-s', serial, 'shell', `rm -f ${quotePosix(rec.remoteFile)}`], { timeout: 5000 }).catch(() => {});
    } else {
      if (!rec.child.killed) {
        rec.child.kill('SIGINT');
      }
      await new Promise((r) => setTimeout(r, 900));
    }

    const size = fs.existsSync(rec.localFile) ? fs.statSync(rec.localFile).size : 0;
    return { recording: false, localFile: rec.localFile, filename: rec.filename, sizeBytes: size };
  }

  async findUiNode(serial, selector = {}) {
    const { tree } = await this.inspectUi(serial);
    if (!tree) return null;
    const textMatch = selector.text ? String(selector.text).toLowerCase() : null;
    const idMatch = selector.resourceId ? String(selector.resourceId).toLowerCase() : null;
    const descMatch = selector.contentDesc ? String(selector.contentDesc).toLowerCase() : null;

    const queue = [tree];
    while (queue.length > 0) {
      const node = queue.shift();
      const okText = !textMatch || (node.text || '').toLowerCase().includes(textMatch);
      const okId = !idMatch || (node.resourceId || '').toLowerCase().includes(idMatch);
      const okDesc = !descMatch || (node.contentDesc || '').toLowerCase().includes(descMatch);
      if ((textMatch || idMatch || descMatch) && okText && okId && okDesc) {
        return node;
      }
      if (Array.isArray(node.children)) {
        queue.push(...node.children);
      }
    }
    return null;
  }

  cleanup() {
    for (const child of this.scrcpySessions.values()) {
      if (child && !child.killed) child.kill('SIGTERM');
    }
    this.scrcpySessions.clear();
    for (const rec of this.recordingSessions.values()) {
      if (rec?.child && !rec.child.killed) rec.child.kill('SIGTERM');
    }
    this.recordingSessions.clear();
  }
}
