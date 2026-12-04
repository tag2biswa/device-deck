import { EventEmitter } from 'node:events';
import type {
  AutomationStatus,
  ExecutionRunSummary,
  StepExecutionResult,
  WorkflowDefinition,
  WorkflowExecutionState,
  WorkflowStep
} from '../../../shared/types/automation';
import type { ManagedDevice } from '../../../shared/types/device';
import type { CarPlayService } from '../carplay/carplayService';
import type { DeviceRegistry } from '../device/deviceRegistry';
import type { StructuredLogger } from '../logging/structuredLogger';
import type { AssertionEngine } from './assertionEngine';
import type { AutomationStorageService } from './automationStorage';
import type { DeviceActionDispatcher } from './deviceActionDispatcher';
import type { EvidenceCollector } from './evidenceCollector';
import {
  ConditionEvaluator,
  ManualInterventionService,
  RetryManager,
  TimeoutManager,
  VariableManager,
  WorkflowCancelledError,
  WorkflowTimeoutError
} from './executionHelpers';

export class AutomationEngine extends EventEmitter {
  private readonly storage: AutomationStorageService;
  private readonly registry: DeviceRegistry;
  private readonly dispatcher: DeviceActionDispatcher;
  private readonly assertions: AssertionEngine;
  private readonly evidenceCollector: EvidenceCollector;
  private readonly manualService: ManualInterventionService;
  private readonly carplay: CarPlayService;
  private readonly logger: StructuredLogger;

  private readonly conditionEval = new ConditionEvaluator();
  private readonly retryMgr = new RetryManager();
  private readonly timeoutMgr = new TimeoutManager();

  private activeRun: WorkflowExecutionState | null = null;
  private activeAbort: AbortController | null = null;
  private paused = false;
  private pauseWaiters: Array<() => void> = [];
  private lockedDevices = new Set<string>();

  constructor(deps: {
    storage: AutomationStorageService;
    registry: DeviceRegistry;
    dispatcher: DeviceActionDispatcher;
    assertions: AssertionEngine;
    evidenceCollector: EvidenceCollector;
    manualService: ManualInterventionService;
    carplay: CarPlayService;
    logger: StructuredLogger;
  }) {
    super();
    this.storage = deps.storage;
    this.registry = deps.registry;
    this.dispatcher = deps.dispatcher;
    this.assertions = deps.assertions;
    this.evidenceCollector = deps.evidenceCollector;
    this.manualService = deps.manualService;
    this.carplay = deps.carplay;
    this.logger = deps.logger;
  }

  getActiveExecution(): WorkflowExecutionState | null {
    return this.activeRun ? structuredClone(this.activeRun) : null;
  }

  private emitUpdate(): void {
    if (!this.activeRun) {
      this.emit('execution-updated', null);
      return;
    }
    this.activeRun.durationMs = Date.now() - new Date(this.activeRun.startedAt).getTime();
    this.storage.saveExecutionRun(this.activeRun);
    this.emit('execution-updated', structuredClone(this.activeRun));
  }

  private async waitIfPaused(signal: AbortSignal): Promise<void> {
    while (this.paused) {
      if (signal.aborted) throw new WorkflowCancelledError();
      await new Promise<void>((resolve) => {
        const timer = setInterval(() => {
          if (!this.paused || signal.aborted) {
            clearInterval(timer);
            resolve();
          }
        }, 120);
        this.pauseWaiters.push(() => {
          clearInterval(timer);
          resolve();
        });
      });
    }
  }

  pause(): WorkflowExecutionState | null {
    if (!this.activeRun || (this.activeRun.status !== 'RUNNING' && this.activeRun.status !== 'WAITING')) {
      return this.getActiveExecution();
    }
    this.paused = true;
    this.activeRun.status = 'PAUSED';
    this.emitUpdate();
    return this.getActiveExecution();
  }

  resume(): WorkflowExecutionState | null {
    if (!this.activeRun || this.activeRun.status !== 'PAUSED') {
      return this.getActiveExecution();
    }
    this.paused = false;
    this.activeRun.status = this.activeRun.activeManualIntervention ? 'WAITING' : 'RUNNING';
    while (this.pauseWaiters.length > 0) {
      const fn = this.pauseWaiters.shift();
      fn?.();
    }
    this.emitUpdate();
    return this.getActiveExecution();
  }

  cancel(reason = 'Cancelled by engineer'): WorkflowExecutionState | null {
    if (!this.activeRun) return null;
    this.paused = false;
    this.manualService.cancelPending(reason);
    this.activeAbort?.abort(new WorkflowCancelledError(reason));
    while (this.pauseWaiters.length > 0) {
      const fn = this.pauseWaiters.shift();
      fn?.();
    }
    return this.getActiveExecution();
  }

  resolveManualIntervention(confirmed: boolean, note?: string): WorkflowExecutionState | null {
    const req = this.manualService.resolvePending(confirmed, note);
    if (this.activeRun && req) {
      const stepRes = this.activeRun.steps.find((s) => s.stepId === req.stepId);
      if (stepRes) stepRes.manualIntervention = req;
      this.activeRun.activeManualIntervention = null;
      this.activeRun.status = this.paused ? 'PAUSED' : 'RUNNING';
      this.emitUpdate();
    }
    return this.getActiveExecution();
  }

  async startWorkflowRun(
    workflowId: string,
    overrides?: { androidDeviceId?: string; iosDeviceId?: string; variables?: Record<string, string> }
  ): Promise<WorkflowExecutionState> {
    if (this.activeRun && ['RUNNING', 'WAITING', 'PAUSED'].includes(this.activeRun.status)) {
      throw new Error(`Another workflow ("${this.activeRun.workflowName}") is already executing.`);
    }

    const workflow = this.storage.getWorkflow(workflowId);
    if (!workflow) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }

    const devices = await this.registry.refreshAll();
    const androidDev = this.pickTargetDevice(devices, 'android', overrides?.androidDeviceId ?? workflow.devices.android);
    const iosDev = this.pickTargetDevice(devices, 'ios', overrides?.iosDeviceId ?? workflow.devices.ios);

    const lockKeys = [androidDev?.id, iosDev?.id].filter((v): v is string => Boolean(v));
    for (const key of lockKeys) {
      if (this.lockedDevices.has(key)) {
        throw new Error(`Device ${key} is busy in another active automation step.`);
      }
    }
    lockKeys.forEach((k) => this.lockedDevices.add(k));

    const suite = this.storage.listSuites().find((s) => s.id === workflow.suiteId);
    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const runDir = this.evidenceCollector.getRunDir(runId);

    const vars = new VariableManager({
      ...workflow.variables,
      ...(overrides?.variables ?? {}),
      androidDeviceId: androidDev?.id ?? '',
      iosDeviceId: iosDev?.id ?? '',
      bluetoothDeviceName: overrides?.variables?.bluetoothDeviceName ?? workflow.variables.bluetoothDeviceName ?? iosDev?.name ?? 'iPhone'
    });

    const stepResults: StepExecutionResult[] = workflow.steps.map((s) => ({
      stepId: s.id,
      title: s.title || s.action,
      action: s.action,
      target: s.target,
      mode: s.mode ?? 'sequential',
      parallelGroup: s.parallelGroup,
      status: 'PENDING',
      attempts: 0,
      durationMs: 0,
      message: 'Pending',
      assertions: [],
      evidenceIds: []
    }));

    const state: WorkflowExecutionState = {
      runId,
      suiteId: workflow.suiteId,
      suiteName: suite?.name ?? 'Default Suite',
      workflowId: workflow.id,
      workflowName: workflow.name,
      status: 'RUNNING',
      startedAt: new Date().toISOString(),
      durationMs: 0,
      currentStepIndex: 0,
      totalSteps: workflow.steps.length,
      retryCount: 0,
      variables: vars.snapshot(),
      deviceSnapshots: {
        android: androidDev ?? null,
        ios: iosDev ?? null
      },
      activeManualIntervention: null,
      steps: stepResults,
      evidence: [],
      artifactsDir: runDir
    };

    this.activeRun = state;
    this.paused = false;
    const abortCtrl = new AbortController();
    this.activeAbort = abortCtrl;
    this.emitUpdate();

    // Execute workflow asynchronously without blocking IPC caller
    void this.executeInternal(workflow, state, vars, androidDev?.id ?? null, iosDev?.id ?? null, abortCtrl, lockKeys);

    return structuredClone(state);
  }

  private pickTargetDevice(
    devices: ManagedDevice[],
    platform: 'android' | 'ios',
    requestedId?: string
  ): ManagedDevice | undefined {
    if (requestedId && requestedId !== 'selected-device' && requestedId !== 'selected-iphone') {
      const exact = devices.find((d) => d.id === requestedId);
      if (exact) return exact;
    }
    return devices.find((d) => d.platform === platform && d.connectionState === 'online') ??
      devices.find((d) => d.platform === platform);
  }

  private async executeStepItem(
    step: WorkflowStep,
    index: number,
    state: WorkflowExecutionState,
    vars: VariableManager,
    androidDeviceId: string | null,
    iosDeviceId: string | null,
    signal: AbortSignal,
    previousStepPassed: boolean
  ): Promise<boolean> {
    const resItem = state.steps[index];
    resItem.startedAt = new Date().toISOString();
    resItem.status = 'RUNNING';
    state.currentStepIndex = index;
    state.currentStepId = step.id;
    state.currentTarget = step.target;
    this.emitUpdate();

    const stepStart = Date.now();

    try {
      const condRes = await this.conditionEval.evaluate(step.condition, {
        isDeviceOnline: async (t) => {
          const id = t === 'android' ? androidDeviceId : iosDeviceId;
          const d = id ? this.registry.getDeviceById(id) : undefined;
          return Boolean(d && d.connectionState === 'online');
        },
        isBluetoothEnabled: async () => {
          const d = androidDeviceId ? this.registry.getDeviceById(androidDeviceId) : undefined;
          if (!d) return false;
          const bt = await this.assertions.inspectBluetoothState(d.serial);
          return bt.enabled;
        },
        isBluetoothBonded: async (name) => {
          const d = androidDeviceId ? this.registry.getDeviceById(androidDeviceId) : undefined;
          if (!d) return false;
          const bt = await this.assertions.inspectBluetoothState(d.serial);
          return name ? bt.raw.toLowerCase().includes(name.toLowerCase()) : /Bonded devices:\s*\n\s*([0-9A-F]{2}:){5}/i.test(bt.raw);
        },
        getCarPlayState: () => this.carplay.getSnapshot().state,
        previousStepPassed,
        vars
      });

      if (!condRes.shouldRun) {
        resItem.status = 'SKIPPED';
        resItem.message = `Condition false: ${condRes.reason}`;
        resItem.endedAt = new Date().toISOString();
        resItem.durationMs = Date.now() - stepStart;
        this.emitUpdate();
        return true;
      }

      const evCountBefore = state.evidence.length;
      const { result, attempts } = await this.retryMgr.executeWithRetries(
        async () =>
          this.timeoutMgr.runWithTimeout(
            (stepSig) =>
              this.dispatcher.dispatch(step, {
                runId: state.runId,
                androidDeviceId,
                iosDeviceId,
                vars,
                signal: stepSig,
                evidence: state.evidence,
                onManualRequest: (req) => {
                  state.status = req ? 'WAITING' : 'RUNNING';
                  state.activeManualIntervention = req;
                  if (req) resItem.status = 'WAITING';
                  this.emitUpdate();
                }
              }),
            step.timeoutMs ?? 20000,
            signal,
            resItem.title
          ),
        step.retries ?? 0,
        step.retryDelayMs ?? 1000,
        signal,
        this.timeoutMgr
      );

      resItem.attempts = attempts;
      state.retryCount += Math.max(0, attempts - 1);
      resItem.message = result.message;
      resItem.output = result.output;
      resItem.evidenceIds = state.evidence.slice(evCountBefore).map((e) => e.id);

      if (step.saveOutputAs && result.output) {
        const primaryVal =
          result.output.stdout ??
          result.output.deviceId ??
          result.output.sessionId ??
          result.output.passkey ??
          JSON.stringify(result.output);
        vars.set(step.saveOutputAs, String(primaryVal));
        state.variables = vars.snapshot();
      }

      if (step.assertions && step.assertions.length > 0) {
        const aResults = await this.assertions.evaluateAll(step.assertions, {
          androidDeviceId,
          iosDeviceId,
          vars,
          lastCommandOutput: typeof result.output?.stdout === 'string' ? result.output.stdout : undefined,
          evidence: state.evidence
        });
        resItem.assertions = aResults;
        const failedA = aResults.find((a) => !a.passed);
        if (failedA) {
          throw new Error(`Assertion failed: ${failedA.message}`);
        }
      }

      resItem.status = 'PASSED';
      resItem.endedAt = new Date().toISOString();
      resItem.durationMs = Date.now() - stepStart;
      this.emitUpdate();
      return true;
    } catch (err) {
      const status: AutomationStatus =
        err instanceof WorkflowCancelledError
          ? 'CANCELLED'
          : err instanceof WorkflowTimeoutError
            ? 'TIMED_OUT'
            : 'FAILED';
      resItem.status = status;
      resItem.message = err instanceof Error ? err.message : 'Step execution error';
      resItem.endedAt = new Date().toISOString();
      resItem.durationMs = Date.now() - stepStart;
      resItem.attempts = Math.max(1, resItem.attempts);
      this.emitUpdate();
      return false;
    }
  }

  private async executeInternal(
    workflow: WorkflowDefinition,
    state: WorkflowExecutionState,
    vars: VariableManager,
    androidDeviceId: string | null,
    iosDeviceId: string | null,
    abortCtrl: AbortController,
    lockKeys: string[]
  ): Promise<void> {
    const overallMs = workflow.timeoutMs ?? 300_000;
    const overallTimer = setTimeout(() => {
      abortCtrl.abort(new WorkflowTimeoutError(`Workflow "${workflow.name}" exceeded ${overallMs}ms timeout`));
    }, overallMs);

    let prevPassed = true;

    try {
      let i = 0;
      while (i < workflow.steps.length) {
        await this.waitIfPaused(abortCtrl.signal);
        if (abortCtrl.signal.aborted) {
          throw abortCtrl.signal.reason ?? new WorkflowCancelledError();
        }

        const current = workflow.steps[i];
        if (current.mode === 'parallel' && current.parallelGroup) {
          const groupName = current.parallelGroup;
          const groupIndices: number[] = [];
          while (
            i < workflow.steps.length &&
            workflow.steps[i].mode === 'parallel' &&
            workflow.steps[i].parallelGroup === groupName
          ) {
            groupIndices.push(i);
            i += 1;
          }
          const outcomes = await Promise.all(
            groupIndices.map((idx) =>
              this.executeStepItem(
                workflow.steps[idx],
                idx,
                state,
                vars,
                androidDeviceId,
                iosDeviceId,
                abortCtrl.signal,
                prevPassed
              )
            )
          );
          prevPassed = outcomes.every(Boolean);
          if (!prevPassed) {
            const firstFail = groupIndices.map((idx) => state.steps[idx]).find((s) => s.status !== 'PASSED' && s.status !== 'SKIPPED');
            if (firstFail) throw new Error(firstFail.message);
          }
        } else {
          const ok = await this.executeStepItem(
            current,
            i,
            state,
            vars,
            androidDeviceId,
            iosDeviceId,
            abortCtrl.signal,
            prevPassed
          );
          prevPassed = ok;
          if (!ok) {
            const failStep = state.steps[i];
            if (failStep.status === 'TIMED_OUT') throw new WorkflowTimeoutError(failStep.message);
            if (failStep.status === 'CANCELLED') throw new WorkflowCancelledError(failStep.message);
            throw new Error(failStep.message);
          }
          i += 1;
        }
      }

      state.status = 'PASSED';
    } catch (err) {
      if (err instanceof WorkflowCancelledError) {
        state.status = 'CANCELLED';
        state.failureReason = err.message;
      } else if (err instanceof WorkflowTimeoutError) {
        state.status = 'TIMED_OUT';
        state.failureReason = err.message;
      } else {
        state.status = 'FAILED';
        state.failureReason = err instanceof Error ? err.message : 'Workflow failed';
      }
      // Mark remaining pending steps as SKIPPED
      for (const st of state.steps) {
        if (st.status === 'PENDING') {
          st.status = 'SKIPPED';
          st.message = 'Skipped after prior failure/cancellation';
        }
      }
    } finally {
      clearTimeout(overallTimer);
      lockKeys.forEach((k) => this.lockedDevices.delete(k));
      state.endedAt = new Date().toISOString();
      state.durationMs = Date.now() - new Date(state.startedAt).getTime();
      state.activeManualIntervention = null;
      const reportPath = this.evidenceCollector.saveExecutionReport(state);
      this.storage.saveExecutionRun(state, reportPath);
      this.logger.appendSystemLog(
        state.status === 'PASSED' ? 'I' : 'W',
        'AutomationEngine',
        `Workflow "${state.workflowName}" finished: ${state.status} (${state.durationMs}ms)`
      );
      this.activeAbort = null;
      this.paused = false;
      this.emitUpdate();
    }
  }

  listExecutionHistory(workflowId?: string): ExecutionRunSummary[] {
    return this.storage.listExecutionRuns(workflowId);
  }

  getExecutionDetail(runId: string): WorkflowExecutionState | null {
    return this.storage.getExecutionDetail(runId);
  }
}
