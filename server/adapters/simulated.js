/**
 * SimulatedLabAdapter
 * -------------------
 * Strictly isolated simulated devices for offline UI / workflow layout testing.
 * ONLY active when Settings -> simulatedMode is explicitly enabled.
 * All devices and outputs are explicitly tagged `simulated: true`.
 */

import { parseUiAutomatorXml } from '../utils/parsers.js';

function makePngPlaceholder(width, height, title, subtitle) {
  // Minimal valid 1x1 PNG fallback is avoided in favor of SVG->no, wait: captureScreen returns PNG or SVG?
  // Note: <img> renders SVG data cleanly if Content-Type matches, OR we can generate a minimal valid PNG buffer.
  // Actually, keeping a tiny valid PNG header or SVG? Server sends image/png or image/svg+xml.
  // Let's generate a clean uncompressed PNG via zlib so <img src="blob:..."> with image/png works everywhere!
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="100%" stop-color="#1e293b"/>
        </linearGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#bg)"/>
      <rect x="24" y="24" width="${width - 48}" height="52" rx="12" fill="#f59e0b" fill-opacity="0.18" stroke="#f59e0b"/>
      <text x="44" y="56" fill="#fbbf24" font-family="sans-serif" font-size="22" font-weight="bold">SIMULATED DEVICE — NOT REAL HARDWARE</text>
      <text x="${width / 2}" y="${height / 2 - 20}" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="38" font-weight="bold">${title}</text>
      <text x="${width / 2}" y="${height / 2 + 28}" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="22">${subtitle}</text>
      <text x="${width / 2}" y="${height - 42}" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="18">${new Date().toISOString()}</text>
    </svg>`,
    'utf8'
  );
}

export class SimulatedLabAdapter {
  constructor() {
    this.btEnabled = true;
    this.btBonded = false;
    this.lastAction = 'Idle';
  }

  async listDevices() {
    return [
      {
        id: 'android:sim-hu-01',
        serial: 'sim-hu-01',
        platform: 'android',
        kind: 'simulated',
        simulated: true,
        name: '[SIM] Automotive IVI Head Unit',
        model: 'AutoLab-IVI-Sim',
        manufacturer: 'SimulatedLab',
        osVersion: 'Android Automotive 14',
        sdkVersion: '34',
        abi: 'arm64-v8a',
        resolution: '1920x1080',
        buildNumber: 'SIM.IVI.2026',
        connectionType: 'simulated',
        status: 'online',
        state: 'simulated',
        capabilities: {
          mirroring: true,
          touch: true,
          files: true,
          apps: true,
          logcat: true,
          uiInspector: true,
          recording: false
        }
      },
      {
        id: 'ios:sim-iphone-01',
        udid: 'sim-iphone-01',
        serial: 'sim-iphone-01',
        platform: 'ios',
        kind: 'simulated',
        simulated: true,
        name: '[SIM] iPhone 16 Pro (CarPlay)',
        model: 'iPhone17,1',
        osVersion: 'iOS 18.2',
        resolution: '1179x2556',
        connectionType: 'simulated',
        paired: true,
        trusted: true,
        status: 'online',
        state: 'simulated',
        capabilities: {
          mirroring: true,
          screenshot: true,
          recording: false,
          touch: false,
          xctest: false,
          files: false,
          apps: true,
          syslog: true,
          carplayRestrictionNote: 'Simulated lab mode: touch injection disabled to match physical iOS USB behavior.'
        }
      }
    ];
  }

  async captureScreen(serial) {
    if (serial === 'sim-hu-01') {
      return {
        buffer: makePngPlaceholder(1280, 720, 'Simulated Android Automotive HU', `BT: ${this.btEnabled ? 'ON' : 'OFF'} | Bonded: ${this.btBonded ? 'YES' : 'NO'} | ${this.lastAction}`),
        contentType: 'image/svg+xml'
      };
    }
    return {
      buffer: makePngPlaceholder(540, 1170, 'Simulated iPhone', `CarPlay Standby | BT Bonded: ${this.btBonded ? 'YES' : 'NO'}`),
      contentType: 'image/svg+xml'
    };
  }

  async sendInput(serial, payload) {
    this.lastAction = `${payload.type} @ ${new Date().toLocaleTimeString()}`;
    return { ok: true, simulated: true, serial, payload };
  }

  async runShell(_serial, command) {
    if (command.includes('svc bluetooth enable')) {
      this.btEnabled = true;
      return { stdout: '1', stderr: '', simulated: true };
    }
    return { stdout: `[simulated] executed: ${command}`, stderr: '', simulated: true };
  }

  async getBluetoothStatus() {
    return {
      enabled: this.btEnabled,
      bondedDevices: this.btBonded ? [{ name: '[SIM] iPhone 16 Pro', address: '00:11:22:33:44:55' }] : [],
      connectedDevices: this.btBonded ? [{ name: '[SIM] iPhone 16 Pro', state: 'CONNECTED' }] : [],
      raw: `[SIMULATED] Bluetooth ${this.btEnabled ? 'ON' : 'OFF'} | Bonded=${this.btBonded}`,
      simulated: true
    };
  }

  async inspectUi() {
    const xml = `<hierarchy rotation="0"><node index="0" text="Simulated IVI Home" resource-id="com.autolab.sim:id/root" class="android.widget.FrameLayout" package="com.autolab.sim" clickable="false" enabled="true" bounds="[0,0][1280,720]"><node index="0" text="Pair Bluetooth Device" resource-id="com.autolab.sim:id/pair_btn" class="android.widget.Button" package="com.autolab.sim" clickable="true" enabled="true" bounds="[80,140][440,220]" /></node></hierarchy>`;
    return { xml, tree: parseUiAutomatorXml(xml), simulated: true };
  }
}
