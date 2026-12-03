import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBuffer, runExec, sanitizeRemotePath, spawnProcess } from '../utils/exec.js';
import { parseIdeviceInfo, parseIdeviceInstallerList, parseIdeviceSyslogLine, parseSimctlDevices } from '../utils/parsers.js';

export class IosProvider {
  constructor(tools, options = {}) {
    this.tools = tools;
    this.getSettings = options.getSettings || (() => ({ wdaEndpoint: 'http://127.0.0.1:8100', appiumEndpoint: 'http://127.0.0.1:4723' }));
    this._capCache = null;
  }

  async checkWdaReachable(endpoint) {
    const base = (endpoint || '').replace(/\/+$/, '');
    if (!base) return { reachable: false };
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1200);
      const res = await fetch(`${base}/status`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) return { reachable: false };
      const data = await res.json().catch(() => ({}));
      return { reachable: true, sessionId: data?.sessionId || null, state: data?.value?.state || 'ready' };
    } catch {
      return { reachable: false };
    }
  }

  async getCapabilities(force = false) {
    const settings = this.getSettings();
    const wda = await this.checkWdaReachable(settings.wdaEndpoint);
    if (this._capCache && !force) {
      return { ...this._capCache, wdaReachable: wda.reachable, wdaEndpoint: settings.wdaEndpoint };
    }

    const checkXcrunTool = async (subtool, args = ['help']) => {
      if (!this.tools.xcrun) return false;
      try {
        await runExec(this.tools.xcrun, [subtool, ...args], { timeout: 3000 });
        return true;
      } catch {
        return false;
      }
    };

    const [simctl, devicectl] = await Promise.all([
      checkXcrunTool('simctl', ['help']),
      checkXcrunTool('devicectl', ['--version'])
    ]);

    this._capCache = {
      xcrun: Boolean(this.tools.xcrun),
      simctl,
      devicectl,
      idb: Boolean(this.tools.idb),
      pymobiledevice3: Boolean(this.tools.pymobiledevice3),
      libimobiledevice: Boolean(this.tools.idevice_id && this.tools.ideviceinfo),
      ideviceScreenshot: Boolean(this.tools.idevicescreenshot),
      ideviceSyslog: Boolean(this.tools.idevicesyslog),
      idevicePair: Boolean(this.tools.idevicepair),
      ideviceInstaller: Boolean(this.tools.ideviceinstaller),
      ifuse: Boolean(this.tools.ifuse),
      appium: Boolean(this.tools.appium),
      wdaReachable: wda.reachable,
      wdaEndpoint: settings.wdaEndpoint
    };
    return this._capCache;
  }

  getSimulatorDataRoot(udid) {
    if (!/^[A-F0-9-]{8,}$/i.test(udid)) {
      throw new Error('Invalid simulator UDID');
    }
    return path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices', udid, 'data');
  }

  resolveSafeSimulatorPath(udid, remotePath = '/') {
    const root = this.getSimulatorDataRoot(udid);
    if (!fs.existsSync(root)) {
      throw new Error('Simulator data directory not found on disk.');
    }
    const clean = sanitizeRemotePath(remotePath).replace(/^\/+/, '');
    const resolved = path.resolve(root, clean);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error('Path traversal blocked');
    }
    return { root, resolved, displayPath: '/' + clean };
  }

  async getPhysicalDeviceDiagnostics(udid) {
    let paired = false;
    let trustState = 'unknown';
    let pairMessage = '';
    if (this.tools.idevicepair) {
      try {
        const { stdout } = await runExec(this.tools.idevicepair, ['-u', udid, 'validate'], { timeout: 5000 });
        paired = stdout.toLowerCase().includes('validated pairing');
        trustState = paired ? 'trusted' : 'unpaired';
        pairMessage = stdout.trim();
      } catch (err) {
        paired = false;
        trustState = err.message.toLowerCase().includes('trust') ? 'trust-pending' : 'unpaired';
        pairMessage = err.message;
      }
    }

    let info = {};
    if (this.tools.ideviceinfo) {
      try {
        const { stdout } = await runExec(this.tools.ideviceinfo, ['-u', udid], { timeout: 5000 });
        info = parseIdeviceInfo(stdout);
      } catch {
        // Fallback to --simple if device is not yet paired
        try {
          const { stdout } = await runExec(this.tools.ideviceinfo, ['-u', udid, '-s'], { timeout: 4000 });
          info = parseIdeviceInfo(stdout);
        } catch {
          // ignore
        }
      }
    }

    return { paired, trustState, pairMessage, info };
  }

  async pairPhysicalDevice(udid) {
    if (!this.tools.idevicepair) {
      throw new Error('idevicepair is not installed. Install `libimobiledevice` via Homebrew.');
    }
    const { stdout } = await runExec(this.tools.idevicepair, ['-u', udid, 'pair'], { timeout: 10000 });
    return { output: stdout.trim() };
  }

  async listDevices() {
    const caps = await this.getCapabilities();
    const devices = [];
    const seenUdids = new Set();

    // 1. Physical iPhones via libimobiledevice (USB + network)
    if (this.tools.idevice_id) {
      const usbUdids = new Set();
      const netUdids = new Set();
      try {
        const { stdout } = await runExec(this.tools.idevice_id, ['-l'], { timeout: 4000 });
        stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((u) => usbUdids.add(u));
      } catch {
        // ignore
      }
      try {
        const { stdout } = await runExec(this.tools.idevice_id, ['-n'], { timeout: 4000 });
        stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((u) => netUdids.add(u));
      } catch {
        // ignore
      }

      const allUdids = new Set([...usbUdids, ...netUdids]);
      for (const udid of allUdids) {
        seenUdids.add(udid);
        const diag = await this.getPhysicalDeviceDiagnostics(udid);
        const connType = usbUdids.has(udid) ? 'usb' : 'wifi';
        const status = diag.paired ? 'online' : diag.trustState === 'trust-pending' ? 'unauthorized' : 'offline';
        devices.push({
          id: `ios:${udid}`,
          udid,
          serial: udid,
          platform: 'ios',
          kind: 'physical',
          connectionType: connType,
          name: diag.info.DeviceName || diag.info.ProductType || 'iPhone',
          model: diag.info.ProductType || diag.info.ModelNumber,
          osVersion: diag.info.ProductVersion ? `iOS ${diag.info.ProductVersion}` : undefined,
          buildNumber: diag.info.BuildVersion,
          bluetoothAddress: diag.info.BluetoothAddress,
          ipAddress: diag.info.WiFiAddress || null,
          paired: diag.paired,
          trustState: diag.trustState,
          pairMessage: diag.pairMessage,
          status,
          state: diag.paired ? 'paired' : diag.trustState,
          capabilities: {
            mirroring: caps.wdaReachable,
            screenshot: Boolean(this.tools.idevicescreenshot || caps.wdaReachable),
            recording: false,
            touch: Boolean(caps.wdaReachable),
            xctest: Boolean(caps.wdaReachable),
            files: Boolean(this.tools.ifuse),
            apps: Boolean(this.tools.ideviceinstaller),
            syslog: Boolean(this.tools.idevicesyslog),
            carplayLimitationNote:
              'Physical iPhone CarPlay UI cannot be remotely clicked over USB; WDA/XCTest only controls signed apps, and system/Bluetooth/CarPlay prompts require manual interaction.'
          }
        });
      }
    }

    // 2. Physical iPhones via Apple devicectl (Xcode 15+)
    if (caps.devicectl) {
      const tmpJson = path.join(os.tmpdir(), `devicedeck-ios-${Date.now()}.json`);
      try {
        await runExec(this.tools.xcrun, ['devicectl', 'list', 'devices', '--json-output', tmpJson], {
          timeout: 8000
        });
        const raw = JSON.parse(fs.readFileSync(tmpJson, 'utf8'));
        const list = raw?.result?.devices || [];
        for (const dev of list) {
          const udid = dev?.hardwareProperties?.udid || dev?.identifier;
          if (!udid || seenUdids.has(udid)) continue;
          seenUdids.add(udid);
          const tunnelState = dev?.connectionProperties?.tunnelState || '';
          const pairingState = dev?.connectionProperties?.pairingState || '';
          const online = tunnelState === 'connected' || pairingState === 'paired';
          devices.push({
            id: `ios:${udid}`,
            udid,
            serial: udid,
            platform: 'ios',
            kind: 'physical',
            connectionType: dev?.connectionProperties?.transportType || 'usb',
            name: dev?.deviceProperties?.name || dev?.hardwareProperties?.marketingName || 'iOS Device',
            model: dev?.hardwareProperties?.marketingName || dev?.hardwareProperties?.productType,
            osVersion: dev?.deviceProperties?.osVersionNumber
              ? `iOS ${dev.deviceProperties.osVersionNumber}`
              : undefined,
            paired: pairingState === 'paired',
            trustState: pairingState === 'paired' ? 'trusted' : pairingState || 'unknown',
            status: online ? 'online' : 'offline',
            state: tunnelState || pairingState || 'available',
            capabilities: {
              mirroring: caps.wdaReachable,
              screenshot: Boolean(this.tools.idevicescreenshot || caps.wdaReachable),
              recording: false,
              touch: Boolean(caps.wdaReachable),
              xctest: Boolean(caps.wdaReachable),
              files: false,
              apps: true,
              syslog: Boolean(this.tools.idevicesyslog),
              carplayLimitationNote: 'Xcode devicectl connected; live framebuffer & CarPlay touch remain iOS-restricted.'
            }
          });
        }
      } catch {
        // ignore devicectl failures
      } finally {
        fs.rmSync(tmpJson, { force: true });
      }
    }

    // 3. iOS Simulators via xcrun simctl
    if (caps.simctl) {
      try {
        const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'list', 'devices', '-j'], {
          timeout: 8000
        });
        const sims = parseSimctlDevices(stdout).map((s) => ({
          ...s,
          connectionType: 'simulator',
          paired: true,
          trustState: 'simulator',
          capabilities: {
            mirroring: s.status === 'online',
            screenshot: s.status === 'online',
            recording: false,
            touch: Boolean(this.tools.idb) && s.status === 'online',
            xctest: caps.wdaReachable,
            files: true,
            apps: s.status === 'online',
            syslog: s.status === 'online',
            carplayLimitationNote: this.tools.idb
              ? 'Simulator touch enabled via fb-idb.'
              : 'Simulator screenshots & logs active; install fb-idb for touch injection.'
          }
        }));
        devices.push(...sims);
      } catch {
        // ignore simctl error
      }
    }

    return devices;
  }

  async bootSimulator(udid) {
    const caps = await this.getCapabilities();
    if (!caps.simctl) throw new Error('xcrun simctl is not available. Select full Xcode via xcode-select.');
    await runExec(this.tools.xcrun, ['simctl', 'boot', udid], { timeout: 30000 });
    return { booted: true, udid };
  }

  async shutdownSimulator(udid) {
    const caps = await this.getCapabilities();
    if (!caps.simctl) throw new Error('xcrun simctl is not available.');
    await runExec(this.tools.xcrun, ['simctl', 'shutdown', udid], { timeout: 15000 });
    return { shutdown: true, udid };
  }

  async captureScreen(udid) {
    const caps = await this.getCapabilities();

    // 1. If WDA is reachable, try WDA /screenshot
    if (caps.wdaReachable && caps.wdaEndpoint) {
      try {
        const res = await fetch(`${caps.wdaEndpoint.replace(/\/+$/, '')}/screenshot`);
        if (res.ok) {
          const json = await res.json();
          if (json?.value) {
            return Buffer.from(json.value, 'base64');
          }
        }
      } catch {
        // fallback below
      }
    }

    // 2. Physical iPhone screenshot via libimobiledevice idevicescreenshot
    if (this.tools.idevicescreenshot) {
      const tmp = path.join(os.tmpdir(), `autolab-ios-${Date.now()}.png`);
      try {
        await runExec(this.tools.idevicescreenshot, ['-u', udid, tmp], { timeout: 8000 });
        return fs.readFileSync(tmp);
      } catch (err) {
        if (!caps.simctl) {
          throw new Error(
            `Physical iPhone screenshot failed (${err.message}). Ensure Developer Disk Image / Developer Mode is enabled on iOS, or start WebDriverAgent.`
          );
        }
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }

    // 3. Simulator via simctl
    if (caps.simctl) {
      return runBuffer(this.tools.xcrun, ['simctl', 'io', udid, 'screenshot', '--type=png', '-'], 8000);
    }

    // 4. Optional fb-idb
    if (this.tools.idb) {
      const tmp = path.join(os.tmpdir(), `devicedeck-ios-cap-${Date.now()}.png`);
      try {
        await runExec(this.tools.idb, ['screenshot', '--udid', udid, tmp], { timeout: 8000 });
        return fs.readFileSync(tmp);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }

    throw new Error(
      'iPhone screen capture is unavailable on this host: install `libimobiledevice` (`idevicescreenshot`), configure WebDriverAgent/Appium, or install Xcode for Simulator.'
    );
  }

  async wdaRequest(method, route, body) {
    const settings = this.getSettings();
    const base = (settings.wdaEndpoint || '').replace(/\/+$/, '');
    if (!base) throw new Error('WebDriverAgent endpoint is not configured in Settings.');
    const res = await fetch(`${base}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.value?.message || `WDA request failed (${res.status})`);
    }
    return data;
  }

  async sendInput(udid, payload) {
    const caps = await this.getCapabilities();
    const { type } = payload;

    // Optional WDA / XCTest path for physical iOS
    if (caps.wdaReachable) {
      if (type === 'tap') {
        const status = await this.wdaRequest('GET', '/status');
        const sid = status.sessionId;
        if (!sid) throw new Error('WDA is reachable, but no active XCTest session is started.');
        await this.wdaRequest('POST', `/session/${sid}/wda/tap/0`, { x: Math.round(payload.x), y: Math.round(payload.y) });
        return { ok: true, via: 'wda' };
      }
      if (type === 'key' && payload.key === 'KEYCODE_HOME') {
        await this.wdaRequest('POST', '/wda/homescreen', {});
        return { ok: true, via: 'wda' };
      }
      if (type === 'launchApp' && payload.bundleId) {
        const res = await this.wdaRequest('POST', '/session', {
          capabilities: { alwaysMatch: { bundleId: payload.bundleId } }
        });
        return { ok: true, via: 'wda', sessionId: res.sessionId };
      }
    }

    if (type === 'openUrl') {
      if (!caps.simctl) throw new Error('Deep link URL launch requires Xcode simctl or a WDA session on physical iOS.');
      await runExec(this.tools.xcrun, ['simctl', 'openurl', udid, String(payload.url || '')]);
      return { ok: true };
    }

    if (type === 'appearance') {
      if (!caps.simctl) throw new Error('Appearance toggle via CLI is only supported on iOS Simulators.');
      const mode = payload.value ? 'dark' : 'light';
      await runExec(this.tools.xcrun, ['simctl', 'ui', udid, 'appearance', mode]);
      return { ok: true, mode };
    }

    if (this.tools.idb) {
      if (type === 'tap') {
        await runExec(this.tools.idb, ['ui', 'tap', '--udid', udid, String(Math.round(payload.x)), String(Math.round(payload.y))]);
        return { ok: true };
      }
      if (type === 'swipe') {
        await runExec(this.tools.idb, [
          'ui',
          'swipe',
          '--udid',
          udid,
          String(Math.round(payload.x1)),
          String(Math.round(payload.y1)),
          String(Math.round(payload.x2)),
          String(Math.round(payload.y2))
        ]);
        return { ok: true };
      }
      if (type === 'text') {
        await runExec(this.tools.idb, ['ui', 'text', '--udid', udid, String(payload.text || '')]);
        return { ok: true };
      }
      if (type === 'key') {
        const buttonMap = { KEYCODE_HOME: 'HOME', KEYCODE_POWER: 'LOCK', KEYCODE_APP_SWITCH: 'SIRI' };
        const btn = buttonMap[payload.key];
        if (btn) {
          await runExec(this.tools.idb, ['ui', 'button', '--udid', udid, btn]);
          return { ok: true };
        }
      }
    }

    throw new Error(
      'Remote touch/text injection on physical iPhone is restricted by iOS unless WebDriverAgent (XCTest) is active. Use manual interaction on the iPhone or configure WDA in Settings.'
    );
  }

  async listFiles(udid, remotePath = '/') {
    const caps = await this.getCapabilities();
    if (!caps.simctl && !this.tools.ifuse) {
      throw new Error('iOS filesystem browsing is only supported for Simulators or physical iPhones with `ifuse` app document sharing.');
    }
    const { root, resolved, displayPath } = this.resolveSafeSimulatorPath(udid, remotePath);
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      throw new Error('Target path is not a directory');
    }
    const items = fs.readdirSync(resolved, { withFileTypes: true });
    const entries = items
      .filter((entry) => !entry.name.startsWith('.DS_Store'))
      .map((entry) => {
        const full = path.join(resolved, entry.name);
        let size = 0;
        let modified = '';
        try {
          const st = fs.lstatSync(full);
          size = st.size;
          modified = st.mtime.toISOString().slice(0, 16).replace('T', ' ');
        } catch {
          // ignore
        }
        const rel = '/' + path.relative(root, full).split(path.sep).join('/');
        return {
          name: entry.name,
          path: rel,
          type: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file',
          permissions: entry.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--',
          size,
          modified
        };
      });

    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { path: displayPath, entries };
  }

  async pushFile(udid, localPath, remoteDir = '/', filename) {
    const { resolved } = this.resolveSafeSimulatorPath(udid, remoteDir);
    const cleanName = path.basename(filename || path.basename(localPath));
    const dest = path.join(resolved, cleanName);
    fs.copyFileSync(localPath, dest);
    return { path: path.posix.join(sanitizeRemotePath(remoteDir), cleanName), output: 'Copied to simulator filesystem' };
  }

  async pullFileToTemp(udid, remotePath) {
    const { resolved } = this.resolveSafeSimulatorPath(udid, remotePath);
    if (!fs.existsSync(resolved)) {
      throw new Error('File not found on simulator');
    }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devicedeck-ios-pull-'));
    const filename = path.basename(resolved);
    const localDest = path.join(tmpDir, filename);
    fs.copyFileSync(resolved, localDest);
    return { tmpDir, localDest, filename };
  }

  async mkdir(udid, remotePath) {
    const { resolved, displayPath } = this.resolveSafeSimulatorPath(udid, remotePath);
    fs.mkdirSync(resolved, { recursive: true });
    return { path: displayPath };
  }

  async deleteFile(udid, remotePath) {
    const { root, resolved, displayPath } = this.resolveSafeSimulatorPath(udid, remotePath);
    if (resolved === root) throw new Error('Refusing to delete simulator root');
    fs.rmSync(resolved, { recursive: true, force: true });
    return { deleted: displayPath };
  }

  async renameFile(udid, fromPath, toPath) {
    const src = this.resolveSafeSimulatorPath(udid, fromPath);
    const dst = this.resolveSafeSimulatorPath(udid, toPath);
    fs.renameSync(src.resolved, dst.resolved);
    return { from: src.displayPath, to: dst.displayPath };
  }

  async listApps(udid) {
    if (this.tools.ideviceinstaller) {
      try {
        const { stdout } = await runExec(this.tools.ideviceinstaller, ['-u', udid, '-l'], { timeout: 10000 });
        const list = parseIdeviceInstallerList(stdout);
        if (list.length > 0) return list;
      } catch {
        // fallback to simctl
      }
    }

    const caps = await this.getCapabilities();
    if (!caps.simctl) return [];
    const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'listapps', udid], { timeout: 10000 });
    const tmpPlist = path.join(os.tmpdir(), `devicedeck-apps-${Date.now()}.plist`);
    try {
      fs.writeFileSync(tmpPlist, stdout);
      const { stdout: jsonOut } = await runExec('/usr/bin/plutil', ['-convert', 'json', '-o', '-', tmpPlist]);
      const parsed = JSON.parse(jsonOut);
      return Object.entries(parsed)
        .map(([bundleId, info]) => ({
          packageName: bundleId,
          displayName: info.CFBundleDisplayName || info.CFBundleName || bundleId,
          version: info.CFBundleShortVersionString || info.CFBundleVersion || undefined,
          apkPath: info.DataContainer || info.Path || null,
          isSystem: info.ApplicationType === 'System'
        }))
        .sort((a, b) => a.packageName.localeCompare(b.packageName));
    } catch {
      return [];
    } finally {
      fs.rmSync(tmpPlist, { force: true });
    }
  }

  async installApp(udid, localAppPath) {
    if (this.tools.ideviceinstaller && localAppPath.endsWith('.ipa')) {
      const { stdout } = await runExec(this.tools.ideviceinstaller, ['-u', udid, '-i', localAppPath], {
        timeout: 120000
      });
      return { output: stdout.trim() || 'Installed IPA via ideviceinstaller' };
    }
    const caps = await this.getCapabilities();
    if (!caps.simctl) throw new Error('App installation requires `ideviceinstaller` (.ipa) or Xcode `simctl` (.app).');
    const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'install', udid, localAppPath], {
      timeout: 120000
    });
    return { output: stdout.trim() || 'Installed app' };
  }

  async appAction(udid, bundleId, action) {
    const caps = await this.getCapabilities();
    if (action === 'launch' && caps.wdaReachable) {
      const res = await this.sendInput(udid, { type: 'launchApp', bundleId });
      return res;
    }
    if (action === 'uninstall' && this.tools.ideviceinstaller) {
      const { stdout } = await runExec(this.tools.ideviceinstaller, ['-u', udid, '-U', bundleId], { timeout: 20000 });
      return { output: stdout.trim() || 'Uninstalled' };
    }
    if (!caps.simctl) {
      throw new Error(`iOS app action "${action}" on physical iPhone requires WebDriverAgent (launch) or ideviceinstaller (uninstall).`);
    }
    if (action === 'launch') {
      const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'launch', udid, bundleId]);
      return { output: stdout.trim() };
    }
    if (action === 'force-stop') {
      await runExec(this.tools.xcrun, ['simctl', 'terminate', udid, bundleId]);
      return { ok: true };
    }
    if (action === 'uninstall') {
      await runExec(this.tools.xcrun, ['simctl', 'uninstall', udid, bundleId]);
      return { ok: true };
    }
    throw new Error(`Unsupported iOS app action: ${action}`);
  }

  spawnLogs(udid, onLine, onError, onClose) {
    // 1. Physical iPhone via idevicesyslog
    if (this.tools.idevicesyslog) {
      const child = spawnProcess(this.tools.idevicesyslog, ['-u', udid]);
      let buffer = '';
      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) onLine(parseIdeviceSyslogLine(line));
        }
      });
      child.stderr.on('data', (chunk) => {
        const msg = chunk.toString('utf8').trim();
        if (msg) onError(msg);
      });
      child.on('close', (code) => onClose(code));
      return child;
    }

    // 2. Simulator via xcrun simctl spawn log stream
    if (!this.tools.xcrun) {
      onError('iOS log streaming requires `libimobiledevice` (`idevicesyslog`) for physical iPhone or full Xcode (`xcrun simctl`) for Simulator.');
      onClose(1);
      return null;
    }
    const child = spawnProcess(this.tools.xcrun, ['simctl', 'spawn', udid, 'log', 'stream', '--style', 'compact']);
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        onLine({
          timestamp: line.slice(0, 19),
          pid: '',
          tid: '',
          level: line.includes(' Error ') || line.includes(' Fault ') ? 'E' : 'I',
          tag: 'simctl',
          message: line,
          raw: line
        });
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
