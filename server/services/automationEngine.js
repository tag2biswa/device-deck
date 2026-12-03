import { EventEmitter } from 'node:events';

function interpolate(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`));
  }
  if (Array.isArray(value)) return value.map((v) => interpolate(v, vars));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = interpolate(v, vars);
    }
    return out;
  }
  return value;
}

function withTimeout(promise, ms, label) {
  if (!ms || ms <= 0) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Step "${label}" timed out after ${ms} ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export class AutomationEngine extends EventEmitter {
  constructor({ registry, storage, reports, logger }) {
    super();
    this.registry = registry;
    this.storage = storage;
    this.reports = reports;
    this.logger = logger;
    this.activeRuns = new Map();
  }

  async captureDeviceSnapshot(deviceId, runId, filename) {
    if (!deviceId) return null;
    const target = this.registry.resolveTarget(deviceId);
    const raw = await target.adapter.captureScreen(target.serial);
    const buf = Buffer.isBuffer(raw) ? raw : raw?.buffer;
    const isSvg = !Buffer.isBuffer(raw) && raw?.contentType === 'image/svg+xml';
    const actualName = isSvg ? filename.replace(/\.png$/i, '.svg') : filename;
    return this.reports.saveArtifactBuffer(runId, actualName, buf);
  }

  evaluateCondition(cond, vars) {
    if (!cond) return true;
    const resolved = interpolate(cond, vars);
    if (typeof resolved === 'boolean') return resolved;
    const str = String(resolved).trim();
    if (!str || str === 'false' || str === '0') return false;
    const eq = str.match(/^(.+?)\s*===\s*(.+)$/);
    if (eq) return eq[1].trim() === eq[2].trim();
    const neq = str.match(/^(.+?)\s*!==\s*(.+)$/);
    if (neq) return neq[1].trim() !== neq[2].trim();
    return true;
  }

  async runSingleAction(step, ctx) {
    const params = interpolate(step.params || {}, ctx.vars);
    const target = step.target;

    if (target === 'android') {
      if (!ctx.androidId) throw new Error('No Android Head Unit selected for this run.');
      const resolved = this.registry.resolveTarget(ctx.androidId);
      const adapter = resolved.adapter;
      const serial = resolved.serial;

      switch (step.action) {
        case 'verifyConnection': {
          const list = await this.registry.refreshDevices();
          const found = list.find((d) => d.id === ctx.androidId);
          if (!found || found.status !== 'online') {
            throw new Error(`Android device ${ctx.androidId} is ${found?.status || 'disconnected'}`);
          }
          return { connected: true, device: found.name, osVersion: found.osVersion };
        }
        case 'shell': {
          const out = await adapter.runShell(serial, params.command || 'echo ok');
          if (params.saveAs) ctx.vars[params.saveAs] = (out.stdout || '').trim();
          if (params.assertContains && !String(out.stdout || '').includes(params.assertContains)) {
            throw new Error(`Assertion failed: output did not contain "${params.assertContains}"`);
          }
          return out;
        }
        case 'tap':
          return adapter.sendInput(serial, { type: 'tap', x: Number(params.x || 0), y: Number(params.y || 0) });
        case 'swipe':
          return adapter.sendInput(serial, {
            type: 'swipe',
            x1: Number(params.x1 || 0),
            y1: Number(params.y1 || 0),
            x2: Number(params.x2 || 0),
            y2: Number(params.y2 || 0),
            duration: Number(params.duration || 260)
          });
        case 'inputText':
          return adapter.sendInput(serial, { type: 'text', text: params.text || '' });
        case 'key':
          return adapter.sendInput(serial, { type: 'key', key: params.key || 'KEYCODE_HOME' });
        case 'launchApp':
          return adapter.appAction(serial, params.packageName, 'launch');
        case 'validatePackage': {
          const apps = await adapter.listApps(serial, true);
          const match = apps.find((a) => a.packageName === params.packageName);
          if (!match) throw new Error(`Package ${params.packageName} is not installed`);
          return { installed: true, packageName: match.packageName };
        }
        case 'inspectUi': {
          const ui = await adapter.inspectUi(serial);
          return { captured: Boolean(ui.tree), rootClass: ui.tree?.className || null };
        }
        case 'waitForUiElement': {
          const deadline = Date.now() + Number(step.timeoutMs || 10000);
          while (Date.now() < deadline) {
            const node = await adapter.findUiNode(serial, params).catch(() => null);
            if (node) {
              if (params.tapOnFound && node.bounds) {
                await adapter.sendInput(serial, { type: 'tap', x: node.bounds.centerX, y: node.bounds.centerY });
              }
              return { found: true, text: node.text, resourceId: node.resourceId, bounds: node.bounds };
            }
            await new Promise((r) => setTimeout(r, 700));
          }
          throw new Error(`UI element not found: ${JSON.stringify(params)}`);
        }
        case 'screenshot': {
          const file = await this.captureDeviceSnapshot(ctx.androidId, ctx.runId, `step-${ctx.stepIndex}-android-${params.label || 'shot'}.png`);
          return { screenshotAndroid: file };
        }
        case 'verifyBluetoothState': {
          const bt = await adapter.getBluetoothStatus(serial);
          if (params.requireEnabled && !bt.enabled) {
            throw new Error(`Bluetooth is OFF on Android HU (state=${bt.state})`);
          }
          if (params.requireBondedOrConnected && bt.bondedDevices.length === 0 && bt.connectedDevices.length === 0) {
            throw new Error('No bonded or connected Bluetooth device found in `dumpsys bluetooth_manager`');
          }
          return bt;
        }
        default:
          throw new Error(`Unsupported Android automation action: ${step.action}`);
      }
    }

    if (target === 'ios') {
      if (!ctx.iosId) {
        if (params.allowOptional) {
          return { skipped: true, reason: 'No iPhone attached (optional step)' };
        }
        throw new Error('No iPhone / iOS device selected for this run.');
      }
      const resolved = this.registry.resolveTarget(ctx.iosId);
      const adapter = resolved.adapter;
      const serial = resolved.serial;

      switch (step.action) {
        case 'verifyConnection': {
          const list = await this.registry.refreshDevices();
          const found = list.find((d) => d.id === ctx.iosId);
          if (!found || found.status !== 'online') {
            throw new Error(`iOS device ${ctx.iosId} is ${found?.status || 'disconnected'}`);
          }
          return { connected: true, device: found.name, osVersion: found.osVersion, trustState: found.trustState };
        }
        case 'screenshot': {
          const file = await this.captureDeviceSnapshot(ctx.iosId, ctx.runId, `step-${ctx.stepIndex}-ios-${params.label || 'shot'}.png`);
          return { screenshotIos: file };
        }
        case 'launchApp':
          return adapter.appAction(serial, params.bundleId, 'launch');
        case 'wdaTap':
          return adapter.sendInput(serial, { type: 'tap', x: Number(params.x || 0), y: Number(params.y || 0) });
        default:
          throw new Error(`Unsupported iOS automation action: ${step.action}`);
      }
    }

    if (target === 'cross') {
      switch (step.action) {
        case 'wait':
          await new Promise((r) => setTimeout(r, Number(params.ms || 1000)));
          return { waitedMs: Number(params.ms || 1000) };
        case 'waitForBoth': {
          const list = await this.registry.refreshDevices();
          const a = list.find((d) => d.id === ctx.androidId && d.status === 'online');
          const i = list.find((d) => d.id === ctx.iosId && d.status === 'online');
          if (!a || !i) throw new Error(`Both devices must be online (android=${Boolean(a)}, ios=${Boolean(i)})`);
          return { android: a.name, ios: i.name };
        }
        case 'captureBothScreens': {
          const result = {};
          if (ctx.androidId) {
            try {
              result.screenshotAndroid = await this.captureDeviceSnapshot(ctx.androidId, ctx.runId, `step-${ctx.stepIndex}-android-${params.label || 'both'}.png`);
            } catch (err) {
              result.androidScreenshotError = err.message;
            }
          }
          if (ctx.iosId) {
            try {
              result.screenshotIos = await this.captureDeviceSnapshot(ctx.iosId, ctx.runId, `step-${ctx.stepIndex}-ios-${params.label || 'both'}.png`);
            } catch (err) {
              result.iosScreenshotError = err.message;
            }
          }
          return result;
        }
        case 'collectDiagnostics': {
          const events = this.storage.listDiagnosticEvents(120);
          return { eventCount: events.length, filter: params.filter || null };
        }
        case 'manualGate': {
          return await this.waitForManualGate(ctx.runId, step.id, params.instructions || step.title);
        }
        case 'parallel': {
          const branches = Array.isArray(step.branches) ? step.branches : [];
          const results = await Promise.all(branches.map((b) => this.runSingleAction(b, ctx)));
          return { branches: results };
        }
        default:
          throw new Error(`Unsupported cross-device action: ${step.action}`);
      }
    }

    throw new Error(`Unknown step target: ${target}`);
  }

  waitForManualGate(runId, stepId, instructions) {
    const runState = this.activeRuns.get(runId);
    if (!runState) throw new Error('Run no longer active');
    return new Promise((resolve, reject) => {
      runState.pendingGate = {
        stepId,
        instructions,
        resolve: (note) => {
          runState.pendingGate = null;
          resolve({ manualConfirmed: true, note: note || 'Confirmed by engineer' });
        },
        reject: (reason) => {
          runState.pendingGate = null;
          reject(new Error(reason || 'Manual step aborted by engineer'));
        }
      };
      this.emit('run-event', {
        type: 'manual-gate',
        runId,
        stepId,
        instructions
      });
    });
  }

  resolveManualGate(runId, approved, note = '') {
    const runState = this.activeRuns.get(runId);
    if (!runState?.pendingGate) {
      throw new Error('No pending manual intervention gate for this run.');
    }
    if (approved) {
      runState.pendingGate.resolve(note);
    } else {
      runState.pendingGate.reject(note || 'Marked failed during manual intervention');
    }
    return { ok: true };
  }

  abortRun(runId) {
    const runState = this.activeRuns.get(runId);
    if (!runState) return { aborted: false };
    runState.aborted = true;
    if (runState.pendingGate) {
      runState.pendingGate.reject('Workflow run aborted');
    }
    return { aborted: true };
  }

  async startWorkflow({ workflowId, workflowInline, androidId, iosId, parameters = {} }) {
    const workflow = workflowInline || this.storage.getWorkflow(workflowId);
    if (!workflow) throw new Error(`Workflow not found: ${workflowId}`);

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const startedAt = new Date().toISOString();
    const androidDevice = androidId ? this.registry.getDeviceById(androidId) : null;
    const iosDevice = iosId ? this.registry.getDeviceById(iosId) : null;
    const reportDir = this.reports.getRunDir(runId);

    this.storage.createTestRun({
      id: runId,
      workflowId: workflow.id || 'custom',
      workflowName: workflow.name,
      status: 'running',
      androidDevice,
      iosDevice,
      parameters: { ...workflow.parameters, ...parameters },
      startedAt,
      reportDir
    });

    const runState = { runId, aborted: false, pendingGate: null };
    this.activeRuns.set(runId, runState);

    this.storage.recordDiagnosticEvent({
      source: 'automation',
      category: 'workflow',
      level: 'I',
      message: `Started workflow "${workflow.name}" (${runId})`
    });

    // Run asynchronously so UI stays completely non-blocking
    this.executeRun(runId, workflow, {
      runId,
      androidId,
      iosId,
      vars: { ...workflow.parameters, ...parameters }
    }).catch((err) => {
      this.logger?.error('AutomationEngine', 'Unexpected run failure', { runId, error: err.message });
    });

    return { runId, status: 'running', startedAt };
  }

  async executeRun(runId, workflow, ctx) {
    const startedMs = Date.now();
    const steps = workflow.steps || [];
    let failed = false;
    let passedCount = 0;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const runState = this.activeRuns.get(runId);
      if (runState?.aborted) {
        failed = true;
        break;
      }

      const stepRowId = `${runId}-step-${i}`;
      const stepStart = new Date().toISOString();
      const stepStartMs = Date.now();
      ctx.stepIndex = i;

      if (!this.evaluateCondition(step.condition, ctx.vars)) {
        this.storage.upsertTestRunStep({
          id: stepRowId,
          runId,
          stepIndex: i,
          stepId: step.id,
          title: step.title,
          target: step.target,
          action: step.action,
          status: 'skipped',
          startedAt: stepStart,
          endedAt: new Date().toISOString(),
          durationMs: 0,
          output: { skippedReason: `Condition false: ${step.condition}` }
        });
        this.emit('run-event', { type: 'step-update', runId, stepIndex: i, status: 'skipped' });
        continue;
      }

      this.storage.upsertTestRunStep({
        id: stepRowId,
        runId,
        stepIndex: i,
        stepId: step.id,
        title: step.title,
        target: step.target,
        action: step.action,
        status: 'running',
        startedAt: stepStart
      });
      this.emit('run-event', { type: 'step-update', runId, stepIndex: i, status: 'running', title: step.title });

      const maxAttempts = Math.max(1, Number(step.retries || 0) + 1);
      let lastError = null;
      let output = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          output = await withTimeout(this.runSingleAction(step, ctx), Number(step.timeoutMs || 30000), step.title);
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 800));
          }
        }
      }

      const stepEnded = new Date().toISOString();
      const stepDur = Date.now() - stepStartMs;

      if (lastError) {
        failed = true;
        this.storage.upsertTestRunStep({
          id: stepRowId,
          runId,
          stepIndex: i,
          stepId: step.id,
          title: step.title,
          target: step.target,
          action: step.action,
          status: 'failed',
          startedAt: stepStart,
          endedAt: stepEnded,
          durationMs: stepDur,
          error: lastError.message
        });
        this.storage.recordDiagnosticEvent({
          source: 'automation',
          category: 'test-failure',
          level: 'E',
          message: `Step failed [${step.title}]: ${lastError.message}`
        });
        this.emit('run-event', { type: 'step-update', runId, stepIndex: i, status: 'failed', error: lastError.message });
        if (!step.continueOnError) break;
      } else {
        passedCount++;
        this.storage.upsertTestRunStep({
          id: stepRowId,
          runId,
          stepIndex: i,
          stepId: step.id,
          title: step.title,
          target: step.target,
          action: step.action,
          status: 'passed',
          startedAt: stepStart,
          endedAt: stepEnded,
          durationMs: stepDur,
          output,
          screenshotAndroid: output?.screenshotAndroid || null,
          screenshotIos: output?.screenshotIos || null
        });
        this.emit('run-event', { type: 'step-update', runId, stepIndex: i, status: 'passed', output });
      }
    }

    const finalStatus = this.activeRuns.get(runId)?.aborted ? 'aborted' : failed ? 'failed' : 'passed';
    const endedAt = new Date().toISOString();
    const durationMs = Date.now() - startedMs;

    this.storage.finishTestRun(runId, finalStatus, endedAt, durationMs, {
      totalSteps: steps.length,
      passedSteps: passedCount
    });
    this.activeRuns.delete(runId);

    const detail = this.storage.getTestRunDetail(runId);
    const recentEvents = this.storage.listDiagnosticEvents(250);
    const reportPaths = this.reports.generateReports(detail, recentEvents);

    this.storage.recordDiagnosticEvent({
      source: 'automation',
      category: 'workflow',
      level: finalStatus === 'passed' ? 'I' : 'E',
      message: `Finished workflow "${workflow.name}" with status=${finalStatus} (${durationMs}ms)`
    });

    this.emit('run-event', {
      type: 'run-finished',
      runId,
      status: finalStatus,
      durationMs,
      reportPaths
    });
  }
}
