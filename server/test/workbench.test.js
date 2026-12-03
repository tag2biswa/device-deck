import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDeviceDeckServer } from '../index.js';
import { StorageService } from '../services/storage.js';
import {
  parseBluetoothDumpsys,
  parseIdeviceInfo,
  parseIdeviceInstallerList,
  parseIdeviceSyslogLine
} from '../utils/parsers.js';

test('parseBluetoothDumpsys extracts state, adapter name, and bonded devices', () => {
  const sample = `
Bluetooth Status:
  State:         ON
  Address:       AA:BB:CC:DD:EE:FF
  Name:          AutoLab HU
Bonded devices: 2
    11:22:33:44:55:66(Public) => 11:22:33:44:55:66(Public) [BR/EDR] [0x240408] Tata Motors
        [BR/EDR UUIDs]: 0000110b-0000-1000-8000-00805f9b34fb
    AA:11:22:33:44:55 [LE] Biswa iPhone
`;
  const parsed = parseBluetoothDumpsys(sample);
  assert.equal(parsed.enabled, true);
  assert.equal(parsed.state, 'ON');
  assert.equal(parsed.adapterName, 'AutoLab HU');
  assert.equal(parsed.bondedDevices.length, 2);
  assert.equal(parsed.bondedDevices[0].name, 'Tata Motors');
  assert.equal(parsed.bondedDevices[1].name, 'Biswa iPhone');
});

test('iOS libimobiledevice parsers extract device info, apps, and syslog', () => {
  const info = parseIdeviceInfo('DeviceName: Test iPhone\nProductType: iPhone16,1\nProductVersion: 18.2\n');
  assert.equal(info.DeviceName, 'Test iPhone');
  assert.equal(info.ProductVersion, '18.2');

  const apps = parseIdeviceInstallerList('CFBundleIdentifier, CFBundleVersion, CFBundleDisplayName\ncom.example.carapp, "1.4.2", "CarApp"\n');
  assert.equal(apps.length, 1);
  assert.equal(apps[0].packageName, 'com.example.carapp');
  assert.equal(apps[0].version, '1.4.2');

  const log = parseIdeviceSyslogLine('Dec  4 00:10:02 iPhone bluetoothd[142] <Error>: Pairing timeout');
  assert.equal(log.level, 'E');
  assert.equal(log.tag, 'bluetoothd');
  assert.equal(log.pid, '142');
});

test('StorageService persists settings, filters, transfers, workflows, and test runs in SQLite', () => {
  const storage = new StorageService(':memory:');
  const initial = storage.getSettings();
  assert.equal(initial.simulatedMode, false);

  const updated = storage.updateSettings({ simulatedMode: true, scrcpyMaxSize: 1600 });
  assert.equal(updated.simulatedMode, true);
  assert.equal(updated.scrcpyMaxSize, 1600);

  const filters = storage.listLogFilters();
  assert.ok(filters.some((f) => f.name === 'Bluetooth'));
  const custom = storage.saveLogFilter({ name: 'MyCarFilter', platform: 'android', query: 'CarAudio', regex: false });
  assert.equal(custom.name, 'MyCarFilter');

  storage.recordTransfer({
    deviceId: 'android:123',
    deviceName: 'HU',
    direction: 'push',
    localPath: 'test.apk',
    remotePath: '/sdcard/test.apk',
    sizeBytes: 1024,
    status: 'success'
  });
  const transfers = storage.listTransferHistory(10);
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].remotePath, '/sdcard/test.apk');

  const workflows = storage.listWorkflows();
  assert.ok(workflows.some((w) => w.id === 'builtin-bt-pairing'));
  storage.close();
});

test('AutomationEngine executes workflow in Simulated Lab Mode and generates HTML & JSON reports', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-test-'));
  const ctx = createDeviceDeckServer(
    { adb: null, emulator: null, scrcpy: null, xcrun: null, idb: null, pymobiledevice3: null },
    { dbPath: ':memory:', artifactsDir: tmpDir }
  );

  try {
    // Simulated mode is OFF by default -> zero devices
    const realDevices = await ctx.registry.refreshDevices();
    assert.equal(realDevices.length, 0);

    // Enable explicit Simulated Lab Mode
    ctx.storage.updateSettings({ simulatedMode: true });
    const simDevices = await ctx.registry.refreshDevices();
    assert.equal(simDevices.length, 2);
    assert.ok(simDevices.every((d) => d.simulated === true));

    const wf = {
      id: 'test-sim-wf',
      name: 'Simulated Dual Check',
      description: 'Verifies sequential + conditional + parallel + reporting',
      parameters: { expectedFlag: 'yes' },
      steps: [
        { id: '1', title: 'Wait for both', target: 'cross', action: 'waitForBoth', params: {} },
        { id: '2', title: 'Capture both', target: 'cross', action: 'captureBothScreens', params: { label: 'init' } },
        { id: '3', title: 'Skipped branch', target: 'cross', action: 'wait', params: { ms: 10 }, condition: '{{expectedFlag}} === no' },
        {
          id: '4',
          title: 'Parallel check',
          target: 'cross',
          action: 'parallel',
          params: {},
          branches: [
            { id: '4a', title: 'HU Shell', target: 'android', action: 'shell', params: { command: 'echo ok', assertContains: 'ok' } },
            { id: '4b', title: 'Wait', target: 'cross', action: 'wait', params: { ms: 20 } }
          ]
        }
      ]
    };

    const { runId } = await ctx.automation.startWorkflow({
      workflowInline: wf,
      androidId: 'android:sim-hu-01',
      iosId: 'ios:sim-iphone-01'
    });

    // Wait for completion
    let detail = null;
    for (let i = 0; i < 30; i++) {
      detail = ctx.storage.getTestRunDetail(runId);
      if (detail && detail.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 80));
    }

    assert.equal(detail.status, 'passed');
    assert.equal(detail.steps.length, 4);
    assert.equal(detail.steps[2].status, 'skipped');

    const htmlReport = path.join(tmpDir, runId, 'report.html');
    const jsonReport = path.join(tmpDir, runId, 'report.json');
    assert.ok(fs.existsSync(htmlReport));
    assert.ok(fs.existsSync(jsonReport));
    assert.ok(fs.readFileSync(htmlReport, 'utf8').includes('Simulated Dual Check'));
  } finally {
    ctx.cleanup();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
