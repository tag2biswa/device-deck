import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_SETTINGS = {
  simulatedMode: false,
  adbTimeoutMs: 15000,
  scrcpyMaxSize: 1280,
  scrcpyBitRate: '8M',
  scrcpyMaxFps: 30,
  wdaEndpoint: 'http://127.0.0.1:8100',
  appiumEndpoint: 'http://127.0.0.1:4723',
  customAdbPath: '',
  customScrcpyPath: '',
  defaultAndroidSlot: '',
  defaultIosSlot: ''
};

export const BUILTIN_LOG_FILTERS = [
  { id: 'preset-automotive', name: 'Android Automotive', platform: 'android', query: 'Car|Vehicle|Automotive|EV|HVAC', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-car-service', name: 'Car Service', platform: 'android', query: 'CarService|ICar|CarAudio|CarPower|CarInput', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-bluetooth', name: 'Bluetooth', platform: 'all', query: 'Bluetooth|bt_|btif|bta_|BLE|A2DP|HFP|AVRC|CoreBluetooth', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-audio', name: 'Audio', platform: 'all', query: 'AudioFlinger|AudioPolicy|CarAudio|AVAudioSession|coreaudiod', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-media', name: 'Media', platform: 'all', query: 'MediaSession|MediaBrowser|MediaController|NowPlaying', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-projection', name: 'Projection / CarPlay / AA', platform: 'all', query: 'CarPlay|iAP2|Projection|Gearhead|AndroidAuto|GAL|CarLink', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-am', name: 'Activity Manager', platform: 'android', query: 'ActivityManager|ActivityTaskManager', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-sys', name: 'System Server', platform: 'android', query: 'SystemServer|Watchdog|ServiceManager', regex: true, levels: ['V', 'D', 'I', 'W', 'E', 'F'], tags: [] },
  { id: 'preset-anr', name: 'ANR', platform: 'android', query: 'ANR in|Application Not Responding|Input dispatching timed out', regex: true, levels: ['W', 'E', 'F'], tags: [] },
  { id: 'preset-crash', name: 'Crash & Exceptions', platform: 'all', query: 'FATAL EXCEPTION|AndroidRuntime|Exception|Crash|SIGABRT|SIGSEGV', regex: true, levels: ['E', 'F'], tags: [] },
  { id: 'preset-native', name: 'Native Crashes', platform: 'android', query: 'DEBUG\\s*:|tombstone|backtrace:|Fatal signal', regex: true, levels: ['E', 'F'], tags: [] }
];

export const BUILTIN_WORKFLOWS = [
  {
    id: 'builtin-bt-pairing',
    name: 'HU <-> iPhone Bluetooth Pairing',
    description: 'End-to-end cross-device Bluetooth discovery, passkey validation, manual iPhone confirmation gate, and bond state verification.',
    isBuiltin: true,
    parameters: {
      pairingWaitSec: 20,
      btSettingsAction: 'android.settings.BLUETOOTH_SETTINGS'
    },
    steps: [
      { id: 's1', title: 'Verify Android HU connection', target: 'android', action: 'verifyConnection', params: {}, timeoutMs: 8000, retries: 1 },
      { id: 's2', title: 'Verify iPhone connection (or manual pairing mode)', target: 'ios', action: 'verifyConnection', params: { allowOptional: false }, timeoutMs: 8000, retries: 0 },
      { id: 's3', title: 'Capture initial dual-device screenshots', target: 'cross', action: 'captureBothScreens', params: { label: 'initial' }, timeoutMs: 12000, retries: 0 },
      { id: 's4', title: 'Ensure Bluetooth is enabled on Android HU', target: 'android', action: 'shell', params: { command: 'svc bluetooth enable && settings get global bluetooth_on' }, timeoutMs: 10000, retries: 1 },
      { id: 's5', title: 'Open Bluetooth Settings on Android HU', target: 'android', action: 'shell', params: { command: 'am start -a android.settings.BLUETOOTH_SETTINGS' }, timeoutMs: 10000, retries: 1 },
      { id: 's6', title: 'Capture HU Bluetooth settings screen', target: 'android', action: 'screenshot', params: { label: 'bt-settings' }, timeoutMs: 8000, retries: 0 },
      { id: 's7', title: 'Manual Intervention: Initiate & Confirm Passkey on HU and iPhone', target: 'cross', action: 'manualGate', params: { instructions: 'On the Android HU screen, tap Pair new device and select the iPhone. Verify the 6-digit passkey matches on both devices, confirm on iPhone and HU, then click Continue & Verify.' }, timeoutMs: 180000, retries: 0 },
      { id: 's8', title: 'Verify Bluetooth bond / connection state on Android HU', target: 'android', action: 'verifyBluetoothState', params: { requireEnabled: true, requireBondedOrConnected: true }, timeoutMs: 15000, retries: 2 },
      { id: 's9', title: 'Capture final dual-device screenshots', target: 'cross', action: 'captureBothScreens', params: { label: 'final' }, timeoutMs: 12000, retries: 0 },
      { id: 's10', title: 'Collect Bluetooth diagnostic snapshot from both devices', target: 'cross', action: 'collectDiagnostics', params: { filter: 'Bluetooth' }, timeoutMs: 12000, retries: 0 }
    ]
  },
  {
    id: 'builtin-android-hu-smoke',
    name: 'Android HU Health & Projection Smoke Check',
    description: 'Verifies ADB connectivity, inspects UI hierarchy, checks Car/Bluetooth/Audio system services, and captures screenshot + logs.',
    isBuiltin: true,
    parameters: {
      packageToVerify: 'com.android.settings'
    },
    steps: [
      { id: 'a1', title: 'Verify Android HU connection', target: 'android', action: 'verifyConnection', params: {}, timeoutMs: 8000, retries: 1 },
      { id: 'a2', title: 'Capture baseline screenshot', target: 'android', action: 'screenshot', params: { label: 'baseline' }, timeoutMs: 8000, retries: 0 },
      { id: 'a3', title: 'Check Bluetooth & Audio service state', target: 'android', action: 'verifyBluetoothState', params: { requireEnabled: false, requireBondedOrConnected: false }, timeoutMs: 10000, retries: 0 },
      { id: 'a4', title: 'Validate Settings package presence', target: 'android', action: 'validatePackage', params: { packageName: '{{packageToVerify}}' }, timeoutMs: 10000, retries: 0 },
      { id: 'a5', title: 'Launch Settings & inspect UI hierarchy', target: 'android', action: 'launchApp', params: { packageName: '{{packageToVerify}}' }, timeoutMs: 10000, retries: 0 },
      { id: 'a6', title: 'Wait briefly for activity transition', target: 'cross', action: 'wait', params: { ms: 1200 }, timeoutMs: 5000, retries: 0 },
      { id: 'a7', title: 'Capture UI tree and final screenshot', target: 'android', action: 'inspectUi', params: {}, timeoutMs: 12000, retries: 1 },
      { id: 'a8', title: 'Capture final screenshot', target: 'android', action: 'screenshot', params: { label: 'settings-open' }, timeoutMs: 8000, retries: 0 }
    ]
  }
];

export class StorageService {
  constructor(dbPath) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.migrate();
    this.seedDefaults();
  }

  migrate() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS log_filters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'all',
        query TEXT NOT NULL DEFAULT '',
        regex INTEGER NOT NULL DEFAULT 0,
        levels TEXT NOT NULL DEFAULT '[]',
        tags TEXT NOT NULL DEFAULT '[]',
        is_builtin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transfer_history (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        device_name TEXT NOT NULL DEFAULT '',
        direction TEXT NOT NULL,
        local_path TEXT NOT NULL DEFAULT '',
        remote_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        parameters_json TEXT NOT NULL DEFAULT '{}',
        steps_json TEXT NOT NULL DEFAULT '[]',
        is_builtin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS test_runs (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL,
        workflow_name TEXT NOT NULL,
        status TEXT NOT NULL,
        android_device_json TEXT,
        ios_device_json TEXT,
        parameters_json TEXT,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        duration_ms INTEGER DEFAULT 0,
        summary_json TEXT,
        report_dir TEXT
      );

      CREATE TABLE IF NOT EXISTS test_run_steps (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        step_index INTEGER NOT NULL,
        step_id TEXT NOT NULL,
        title TEXT NOT NULL,
        target TEXT NOT NULL,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        duration_ms INTEGER DEFAULT 0,
        output_json TEXT,
        error TEXT,
        screenshot_android TEXT,
        screenshot_ios TEXT
      );

      CREATE TABLE IF NOT EXISTS diagnostic_events (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        source TEXT NOT NULL,
        device_id TEXT,
        category TEXT NOT NULL,
        level TEXT NOT NULL,
        message TEXT NOT NULL,
        meta_json TEXT
      );
    `);
  }

  seedDefaults() {
    const now = new Date().toISOString();

    const insertFilter = this.db.prepare(`
      INSERT OR IGNORE INTO log_filters (id, name, platform, query, regex, levels, tags, is_builtin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    for (const f of BUILTIN_LOG_FILTERS) {
      insertFilter.run(f.id, f.name, f.platform, f.query, f.regex ? 1 : 0, JSON.stringify(f.levels), JSON.stringify(f.tags), now);
    }

    const insertWorkflow = this.db.prepare(`
      INSERT OR IGNORE INTO workflows (id, name, description, parameters_json, steps_json, is_builtin, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const wf of BUILTIN_WORKFLOWS) {
      insertWorkflow.run(
        wf.id,
        wf.name,
        wf.description,
        JSON.stringify(wf.parameters || {}),
        JSON.stringify(wf.steps || []),
        now,
        now
      );
    }
  }

  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all();
    const merged = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      try {
        merged[row.key] = JSON.parse(row.value);
      } catch {
        merged[row.key] = row.value;
      }
    }
    return merged;
  }

  updateSettings(patch = {}) {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);
    for (const [k, v] of Object.entries(patch)) {
      if (k in DEFAULT_SETTINGS) {
        stmt.run(k, JSON.stringify(v), now);
      }
    }
    return this.getSettings();
  }

  listLogFilters() {
    return this.db
      .prepare('SELECT * FROM log_filters ORDER BY is_builtin DESC, name ASC')
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        platform: r.platform,
        query: r.query,
        regex: Boolean(r.regex),
        levels: JSON.parse(r.levels || '[]'),
        tags: JSON.parse(r.tags || '[]'),
        isBuiltin: Boolean(r.is_builtin),
        createdAt: r.created_at
      }));
  }

  saveLogFilter(filter) {
    const id = filter.id || `filter-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO log_filters (id, name, platform, query, regex, levels, tags, is_builtin, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          platform = excluded.platform,
          query = excluded.query,
          regex = excluded.regex,
          levels = excluded.levels,
          tags = excluded.tags
      `)
      .run(
        id,
        String(filter.name || 'Custom Filter'),
        String(filter.platform || 'all'),
        String(filter.query || ''),
        filter.regex ? 1 : 0,
        JSON.stringify(filter.levels || []),
        JSON.stringify(filter.tags || []),
        now
      );
    return this.listLogFilters().find((f) => f.id === id);
  }

  deleteLogFilter(id) {
    this.db.prepare('DELETE FROM log_filters WHERE id = ? AND is_builtin = 0').run(id);
    return { deleted: id };
  }

  recordTransfer(entry) {
    const id = entry.id || `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO transfer_history (id, device_id, device_name, direction, local_path, remote_path, size_bytes, status, error, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        entry.deviceId,
        entry.deviceName || '',
        entry.direction,
        entry.localPath || '',
        entry.remotePath,
        Number(entry.sizeBytes || 0),
        entry.status || 'success',
        entry.error || null,
        now
      );
    return id;
  }

  listTransferHistory(limit = 100) {
    return this.db
      .prepare('SELECT * FROM transfer_history ORDER BY created_at DESC LIMIT ?')
      .all(limit)
      .map((r) => ({
        id: r.id,
        deviceId: r.device_id,
        deviceName: r.device_name,
        direction: r.direction,
        localPath: r.local_path,
        remotePath: r.remote_path,
        sizeBytes: r.size_bytes,
        status: r.status,
        error: r.error,
        createdAt: r.created_at
      }));
  }

  listWorkflows() {
    return this.db
      .prepare('SELECT * FROM workflows ORDER BY is_builtin DESC, updated_at DESC')
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        parameters: JSON.parse(r.parameters_json || '{}'),
        steps: JSON.parse(r.steps_json || '[]'),
        isBuiltin: Boolean(r.is_builtin),
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }));
  }

  getWorkflow(id) {
    return this.listWorkflows().find((w) => w.id === id) || null;
  }

  saveWorkflow(wf) {
    const id = wf.id || `wf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO workflows (id, name, description, parameters_json, steps_json, is_builtin, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          parameters_json = excluded.parameters_json,
          steps_json = excluded.steps_json,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        String(wf.name || 'Untitled Workflow'),
        String(wf.description || ''),
        JSON.stringify(wf.parameters || {}),
        JSON.stringify(wf.steps || []),
        now,
        now
      );
    return this.getWorkflow(id);
  }

  deleteWorkflow(id) {
    this.db.prepare('DELETE FROM workflows WHERE id = ? AND is_builtin = 0').run(id);
    return { deleted: id };
  }

  createTestRun(run) {
    this.db
      .prepare(`
        INSERT INTO test_runs (id, workflow_id, workflow_name, status, android_device_json, ios_device_json, parameters_json, started_at, report_dir)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        run.id,
        run.workflowId,
        run.workflowName,
        run.status,
        JSON.stringify(run.androidDevice || null),
        JSON.stringify(run.iosDevice || null),
        JSON.stringify(run.parameters || {}),
        run.startedAt,
        run.reportDir || ''
      );
  }

  finishTestRun(id, status, endedAt, durationMs, summary) {
    this.db
      .prepare(`
        UPDATE test_runs
        SET status = ?, ended_at = ?, duration_ms = ?, summary_json = ?
        WHERE id = ?
      `)
      .run(status, endedAt, durationMs, JSON.stringify(summary || {}), id);
  }

  upsertTestRunStep(step) {
    this.db
      .prepare(`
        INSERT INTO test_run_steps (
          id, run_id, step_index, step_id, title, target, action, status,
          started_at, ended_at, duration_ms, output_json, error, screenshot_android, screenshot_ios
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          ended_at = excluded.ended_at,
          duration_ms = excluded.duration_ms,
          output_json = excluded.output_json,
          error = excluded.error,
          screenshot_android = COALESCE(excluded.screenshot_android, test_run_steps.screenshot_android),
          screenshot_ios = COALESCE(excluded.screenshot_ios, test_run_steps.screenshot_ios)
      `)
      .run(
        step.id,
        step.runId,
        step.stepIndex,
        step.stepId,
        step.title,
        step.target,
        step.action,
        step.status,
        step.startedAt,
        step.endedAt || null,
        step.durationMs || 0,
        JSON.stringify(step.output || null),
        step.error || null,
        step.screenshotAndroid || null,
        step.screenshotIos || null
      );
  }

  listTestRuns(limit = 50) {
    return this.db
      .prepare('SELECT * FROM test_runs ORDER BY started_at DESC LIMIT ?')
      .all(limit)
      .map((r) => ({
        id: r.id,
        workflowId: r.workflow_id,
        workflowName: r.workflow_name,
        status: r.status,
        androidDevice: JSON.parse(r.android_device_json || 'null'),
        iosDevice: JSON.parse(r.ios_device_json || 'null'),
        parameters: JSON.parse(r.parameters_json || '{}'),
        startedAt: r.started_at,
        endedAt: r.ended_at,
        durationMs: r.duration_ms,
        summary: JSON.parse(r.summary_json || 'null'),
        reportDir: r.report_dir
      }));
  }

  getTestRunDetail(runId) {
    const run = this.db.prepare('SELECT * FROM test_runs WHERE id = ?').get(runId);
    if (!run) return null;
    const steps = this.db
      .prepare('SELECT * FROM test_run_steps WHERE run_id = ? ORDER BY step_index ASC')
      .all(runId)
      .map((s) => ({
        id: s.id,
        runId: s.run_id,
        stepIndex: s.step_index,
        stepId: s.step_id,
        title: s.title,
        target: s.target,
        action: s.action,
        status: s.status,
        startedAt: s.started_at,
        endedAt: s.ended_at,
        durationMs: s.duration_ms,
        output: JSON.parse(s.output_json || 'null'),
        error: s.error,
        screenshotAndroid: s.screenshot_android,
        screenshotIos: s.screenshot_ios
      }));
    return {
      id: run.id,
      workflowId: run.workflow_id,
      workflowName: run.workflow_name,
      status: run.status,
      androidDevice: JSON.parse(run.android_device_json || 'null'),
      iosDevice: JSON.parse(run.ios_device_json || 'null'),
      parameters: JSON.parse(run.parameters_json || '{}'),
      startedAt: run.started_at,
      endedAt: run.ended_at,
      durationMs: run.duration_ms,
      summary: JSON.parse(run.summary_json || 'null'),
      reportDir: run.report_dir,
      steps
    };
  }

  recordDiagnosticEvent(ev) {
    const id = ev.id || `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const ts = ev.timestamp || new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO diagnostic_events (id, timestamp, source, device_id, category, level, message, meta_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        ts,
        ev.source || 'system',
        ev.deviceId || null,
        ev.category || 'general',
        ev.level || 'I',
        ev.message || '',
        JSON.stringify(ev.meta || null)
      );
    return { id, timestamp: ts, ...ev };
  }

  listDiagnosticEvents(limit = 200) {
    return this.db
      .prepare('SELECT * FROM diagnostic_events ORDER BY timestamp DESC LIMIT ?')
      .all(limit)
      .map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        source: r.source,
        deviceId: r.device_id,
        category: r.category,
        level: r.level,
        message: r.message,
        meta: JSON.parse(r.meta_json || 'null')
      }));
  }

  close() {
    this.db.close();
  }
}
