import type { AutomationTarget, ManualInterventionRequest, StepCondition } from '../../../shared/types/automation';

export class WorkflowTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowTimeoutError';
  }
}

export class WorkflowCancelledError extends Error {
  constructor(message = 'Workflow execution cancelled by user') {
    super(message);
    this.name = 'WorkflowCancelledError';
  }
}

export class VariableManager {
  private readonly vars = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) {
      this.vars.set(k, v);
    }
  }

  set(key: string, value: string): void {
    this.vars.set(key, value);
  }

  get(key: string): string | undefined {
    return this.vars.get(key);
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.vars.entries());
  }

  interpolateString(input: string): string {
    return input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
      return this.vars.get(key) ?? '';
    });
  }

  resolveParams(params: Record<string, string | number | boolean> = {}): Record<string, string | number | boolean> {
    const out: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(params)) {
      out[k] = typeof v === 'string' ? this.interpolateString(v) : v;
    }
    return out;
  }
}

export class TimeoutManager {
  async runWithTimeout<T>(
    task: (signal: AbortSignal) => Promise<T>,
    timeoutMs: number,
    parentSignal?: AbortSignal,
    label = 'Step execution'
  ): Promise<T> {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort(parentSignal?.reason ?? new WorkflowCancelledError());

    if (parentSignal?.aborted) {
      throw new WorkflowCancelledError();
    }
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });

    let timer: NodeJS.Timeout | null = null;
    try {
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new WorkflowTimeoutError(`${label} timed out after ${timeoutMs}ms`);
          controller.abort(err);
          reject(err);
        }, timeoutMs);
      });

      return await Promise.race([task(controller.signal), timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    }
  }

  async delay(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new WorkflowCancelledError();
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new WorkflowCancelledError());
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, Math.max(0, ms));
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
}

export class RetryManager {
  async executeWithRetries<T>(
    fn: (attempt: number) => Promise<T>,
    retries: number,
    retryDelayMs: number,
    signal?: AbortSignal,
    timeoutMgr = new TimeoutManager()
  ): Promise<{ result: T; attempts: number }> {
    const maxAttempts = 1 + Math.max(0, retries);
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) throw new WorkflowCancelledError();
      try {
        const result = await fn(attempt);
        return { result, attempts: attempt };
      } catch (err) {
        if (err instanceof WorkflowCancelledError || err instanceof WorkflowTimeoutError) {
          throw err;
        }
        lastError = err;
        if (attempt < maxAttempts) {
          await timeoutMgr.delay(retryDelayMs, signal);
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Step execution failed after retries');
  }
}

export class ManualInterventionService {
  private pending: {
    request: ManualInterventionRequest;
    resolve: (res: { confirmed: boolean; note?: string }) => void;
    reject: (err: Error) => void;
  } | null = null;

  getActiveRequest(): ManualInterventionRequest | null {
    return this.pending ? { ...this.pending.request } : null;
  }

  async waitForConfirmation(
    runId: string,
    stepId: string,
    title: string,
    instruction: string,
    target: AutomationTarget,
    signal?: AbortSignal,
    onRequestChanged?: (req: ManualInterventionRequest | null) => void
  ): Promise<{ confirmed: boolean; note?: string }> {
    if (signal?.aborted) throw new WorkflowCancelledError();

    const req: ManualInterventionRequest = {
      runId,
      stepId,
      title,
      instruction,
      target,
      requestedAt: new Date().toISOString(),
      status: 'waiting'
    };

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        this.pending = null;
        onRequestChanged?.(null);
        reject(new WorkflowCancelledError('Cancelled while awaiting manual intervention'));
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      this.pending = {
        request: req,
        resolve: (res) => {
          signal?.removeEventListener('abort', onAbort);
          this.pending = null;
          onRequestChanged?.(null);
          resolve(res);
        },
        reject: (err) => {
          signal?.removeEventListener('abort', onAbort);
          this.pending = null;
          onRequestChanged?.(null);
          reject(err);
        }
      };

      onRequestChanged?.(req);
    });
  }

  resolvePending(confirmed: boolean, note?: string): ManualInterventionRequest | null {
    if (!this.pending) return null;
    const req: ManualInterventionRequest = {
      ...this.pending.request,
      status: confirmed ? 'confirmed' : 'rejected',
      resolvedAt: new Date().toISOString(),
      note
    };
    this.pending.resolve({ confirmed, note });
    return req;
  }

  cancelPending(reason = 'Cancelled'): void {
    if (this.pending) {
      this.pending.reject(new WorkflowCancelledError(reason));
    }
  }
}

export interface ConditionContext {
  isDeviceOnline: (target: 'android' | 'ios') => Promise<boolean>;
  isBluetoothEnabled: () => Promise<boolean>;
  isBluetoothBonded: (name?: string) => Promise<boolean>;
  getCarPlayState: () => string;
  previousStepPassed: boolean;
  vars: VariableManager;
}

export class ConditionEvaluator {
  async evaluate(condition: StepCondition | undefined, ctx: ConditionContext): Promise<{ shouldRun: boolean; reason: string }> {
    if (!condition || condition.type === 'always') {
      return { shouldRun: true, reason: 'Unconditional step' };
    }

    let rawResult = true;
    let explanation = '';

    switch (condition.type) {
      case 'deviceOnline': {
        const tgt = condition.target ?? 'android';
        rawResult = await ctx.isDeviceOnline(tgt);
        explanation = `deviceOnline(${tgt})=${rawResult}`;
        break;
      }
      case 'bluetoothEnabled': {
        rawResult = await ctx.isBluetoothEnabled();
        explanation = `bluetoothEnabled=${rawResult}`;
        break;
      }
      case 'bluetoothBonded': {
        rawResult = await ctx.isBluetoothBonded(condition.expected);
        explanation = `bluetoothBonded=${rawResult}`;
        break;
      }
      case 'carplayState': {
        const current = ctx.getCarPlayState();
        rawResult = current === (condition.expected ?? 'CONNECTED');
        explanation = `carplayState(${current} === ${condition.expected ?? 'CONNECTED'})`;
        break;
      }
      case 'variableEquals': {
        const val = ctx.vars.get(condition.variable ?? '') ?? '';
        rawResult = val === (condition.expected ?? '');
        explanation = `var(${condition.variable})="${val}" === "${condition.expected ?? ''}"`;
        break;
      }
      case 'variableContains': {
        const val = ctx.vars.get(condition.variable ?? '') ?? '';
        rawResult = val.includes(condition.expected ?? '');
        explanation = `var(${condition.variable}) contains "${condition.expected ?? ''}"`;
        break;
      }
      case 'previousStepPassed': {
        rawResult = ctx.previousStepPassed;
        explanation = `previousStepPassed=${rawResult}`;
        break;
      }
      case 'uiElementExists': {
        rawResult = Boolean(ctx.vars.get('lastUiMatch'));
        explanation = `uiElementExists=${rawResult}`;
        break;
      }
    }

    const finalRun = condition.negate ? !rawResult : rawResult;
    return {
      shouldRun: finalRun,
      reason: condition.negate ? `NOT (${explanation})` : explanation
    };
  }
}
