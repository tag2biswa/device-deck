import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBuffer, runExec, sanitizeRemotePath, spawnProcess } from '../utils/exec.js';
import { parseSimctlDevices } from '../utils/parsers.js';

export class IosProvider {
  constructor(tools) {
    this.tools = tools;
    this._capCache = null;
  }

  async getCapabilities(force = false) {
    if (this._capCache && !force) return this._capCache;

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
      pymobiledevice3: Boolean(this.tools.pymobiledevice3)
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

  async listDevices() {
    const caps = await this.getCapabilities();
    const devices = [];

    if (caps.simctl) {
      try {
        const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'list', 'devices', '-j'], {
          timeout: 8000
        });
        devices.push(...parseSimctlDevices(stdout));
      } catch {
        // ignore simctl error
      }
    }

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
          if (!udid) continue;
          const tunnelState = dev?.connectionProperties?.tunnelState || '';
          const pairingState = dev?.connectionProperties?.pairingState || '';
          const online = tunnelState === 'connected' || pairingState === 'paired';
          devices.push({
            id: `ios:${udid}`,
            udid,
            platform: 'ios',
            kind: 'physical',
            name: dev?.deviceProperties?.name || dev?.hardwareProperties?.marketingName || 'iOS Device',
            model: dev?.hardwareProperties?.marketingName || dev?.hardwareProperties?.productType,
            osVersion: dev?.deviceProperties?.osVersionNumber
              ? `iOS ${dev.deviceProperties.osVersionNumber}`
              : undefined,
            status: online ? 'online' : 'offline',
            state: tunnelState || pairingState || 'available'
          });
        }
      } catch {
        // ignore devicectl failures
      } finally {
        fs.rmSync(tmpJson, { force: true });
      }
    }

    return devices;
  }

  async bootSimulator(udid) {
    const caps = await this.getCapabilities();
    if (!caps.simctl) throw new Error('xcrun simctl is not available. Select Xcode via xcode-select.');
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
    if (caps.simctl) {
      return runBuffer(this.tools.xcrun, ['simctl', 'io', udid, 'screenshot', '--type=png', '-'], 8000);
    }
    if (this.tools.idb) {
      const tmp = path.join(os.tmpdir(), `devicedeck-ios-cap-${Date.now()}.png`);
      try {
        await runExec(this.tools.idb, ['screenshot', '--udid', udid, tmp], { timeout: 8000 });
        return fs.readFileSync(tmp);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
    throw new Error('iOS screen capture requires Xcode (simctl) or idb.');
  }

  async sendInput(udid, payload) {
    const caps = await this.getCapabilities();
    const { type } = payload;

    if (type === 'openUrl') {
      if (!caps.simctl) throw new Error('xcrun simctl not available');
      await runExec(this.tools.xcrun, ['simctl', 'openurl', udid, String(payload.url || '')]);
      return { ok: true };
    }

    if (type === 'appearance') {
      if (!caps.simctl) throw new Error('xcrun simctl not available');
      const mode = payload.value ? 'dark' : 'light';
      await runExec(this.tools.xcrun, ['simctl', 'ui', udid, 'appearance', mode]);
      return { ok: true, mode };
    }

    if (this.tools.idb) {
      if (type === 'tap') {
        await runExec(this.tools.idb, [
          'ui',
          'tap',
          '--udid',
          udid,
          String(Math.round(payload.x)),
          String(Math.round(payload.y))
        ]);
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
        const buttonMap = {
          KEYCODE_HOME: 'HOME',
          KEYCODE_POWER: 'LOCK',
          KEYCODE_APP_SWITCH: 'SIRI'
        };
        const btn = buttonMap[payload.key];
        if (btn) {
          await runExec(this.tools.idb, ['ui', 'button', '--udid', udid, btn]);
          return { ok: true };
        }
      }
    }

    throw new Error(
      'Direct touch/text injection on iOS requires fb-idb (`brew install idb-companion && pip3 install fb-idb`). Deep Links and Dark Mode work directly via simctl.'
    );
  }

  async listFiles(udid, remotePath = '/') {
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
    const caps = await this.getCapabilities();
    if (!caps.simctl) return [];
    const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'listapps', udid], { timeout: 10000 });
    // simctl listapps outputs OpenStep plist; parse bundle IDs reliably via plutil -> json
    const tmpPlist = path.join(os.tmpdir(), `devicedeck-apps-${Date.now()}.plist`);
    try {
      fs.writeFileSync(tmpPlist, stdout);
      const { stdout: jsonOut } = await runExec('/usr/bin/plutil', ['-convert', 'json', '-o', '-', tmpPlist]);
      const parsed = JSON.parse(jsonOut);
      return Object.entries(parsed)
        .map(([bundleId, info]) => ({
          packageName: bundleId,
          displayName: info.CFBundleDisplayName || info.CFBundleName || bundleId,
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
    const caps = await this.getCapabilities();
    if (!caps.simctl) throw new Error('xcrun simctl not available');
    const { stdout } = await runExec(this.tools.xcrun, ['simctl', 'install', udid, localAppPath], {
      timeout: 120000
    });
    return { output: stdout.trim() || 'Installed app' };
  }

  async appAction(udid, bundleId, action) {
    const caps = await this.getCapabilities();
    if (!caps.simctl) throw new Error('xcrun simctl not available');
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
    if (!this.tools.xcrun) {
      onError('xcrun not available for iOS log streaming');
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
