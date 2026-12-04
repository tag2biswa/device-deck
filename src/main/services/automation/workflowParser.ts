import { REGISTERED_ACTIONS } from '../../../shared/automation/actionCatalog';
import type {
  ActionDefinition,
  WorkflowDefinition,
  WorkflowStep,
  WorkflowValidationResult
} from '../../../shared/types/automation';

const KNOWN_ACTIONS = new Map<string, ActionDefinition>(REGISTERED_ACTIONS.map((a) => [a.action, a]));
const SUSPICIOUS_SCRIPT_RE = /\b(?:eval\s*\(|new\s+Function\b|require\s*\(|child_process\b|import\s*\()/i;

export class ActionRegistry {
  getAll(): ActionDefinition[] {
    return [...REGISTERED_ACTIONS];
  }

  get(actionName: string): ActionDefinition | undefined {
    return KNOWN_ACTIONS.get(actionName);
  }

  has(actionName: string): boolean {
    return KNOWN_ACTIONS.has(actionName);
  }
}

function containsUnsafeScript(value: unknown): boolean {
  if (typeof value === 'string') {
    return SUSPICIOUS_SCRIPT_RE.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(containsUnsafeScript);
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some(containsUnsafeScript);
  }
  return false;
}

export class WorkflowParser {
  private readonly registry: ActionRegistry;

  constructor(registry = new ActionRegistry()) {
    this.registry = registry;
  }

  parseAndValidateJson(rawJson: string): WorkflowValidationResult {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch (err) {
      return {
        valid: false,
        errors: [`Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`]
      };
    }
    return this.validateDefinition(parsed);
  }

  validateDefinition(input: unknown): WorkflowValidationResult {
    const errors: string[] = [];
    if (!input || typeof input !== 'object') {
      return { valid: false, errors: ['Workflow must be a JSON object.'] };
    }

    if (containsUnsafeScript(input)) {
      return {
        valid: false,
        errors: ['Rejected workflow: embedded script/code execution constructs are prohibited.']
      };
    }

    const raw = input as Record<string, unknown>;
    let migrated = false;

    const schemaVersion = raw.schemaVersion;
    if (!schemaVersion || schemaVersion === '0.9') {
      migrated = true;
    } else if (schemaVersion !== '1.0') {
      errors.push(`Unsupported schemaVersion "${String(schemaVersion)}". Expected "1.0".`);
    }

    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '';
    if (!name) errors.push('Workflow "name" is required.');

    const rawSteps = Array.isArray(raw.steps) ? raw.steps : null;
    if (!rawSteps || rawSteps.length === 0) {
      errors.push('Workflow must include at least one step.');
    }

    const seenIds = new Set<string>();
    const cleanSteps: WorkflowStep[] = [];

    if (rawSteps) {
      rawSteps.forEach((s, idx) => {
        if (!s || typeof s !== 'object') {
          errors.push(`Step #${idx + 1} is not an object.`);
          return;
        }
        const st = s as Record<string, unknown>;
        const id = typeof st.id === 'string' && st.id.trim() ? st.id.trim() : `step-${idx + 1}`;
        if (seenIds.has(id)) {
          errors.push(`Duplicate step ID "${id}". Step IDs must be unique.`);
        }
        seenIds.add(id);

        const action = typeof st.action === 'string' ? st.action.trim() : '';
        const def = this.registry.get(action);
        if (!action || !def) {
          errors.push(`Step "${id}" references unknown or unregistered action "${action}".`);
          return;
        }

        const params =
          st.params && typeof st.params === 'object' && !Array.isArray(st.params)
            ? (st.params as Record<string, string | number | boolean>)
            : {};

        for (const pSpec of def.params) {
          if (pSpec.required && (params[pSpec.name] === undefined || params[pSpec.name] === '')) {
            // Allow if step description/params provide fallback only for non-required
            errors.push(`Step "${id}" (${action}) is missing required parameter "${pSpec.name}".`);
          }
        }

        const target =
          st.target === 'android' || st.target === 'ios' || st.target === 'all'
            ? st.target
            : def.defaultTarget;

        cleanSteps.push({
          id,
          title: typeof st.title === 'string' && st.title.trim() ? st.title.trim() : def.label,
          action,
          target,
          mode: st.mode === 'parallel' ? 'parallel' : 'sequential',
          parallelGroup: typeof st.parallelGroup === 'string' && st.parallelGroup.trim() ? st.parallelGroup.trim() : undefined,
          params,
          timeoutMs: typeof st.timeoutMs === 'number' && st.timeoutMs > 0 ? st.timeoutMs : 20000,
          retries: typeof st.retries === 'number' && st.retries >= 0 ? Math.min(5, Math.floor(st.retries)) : 0,
          retryDelayMs: typeof st.retryDelayMs === 'number' && st.retryDelayMs >= 0 ? st.retryDelayMs : 1000,
          condition: st.condition as WorkflowStep['condition'],
          assertions: Array.isArray(st.assertions) ? (st.assertions as WorkflowStep['assertions']) : [],
          saveOutputAs: typeof st.saveOutputAs === 'string' && st.saveOutputAs.trim() ? st.saveOutputAs.trim() : undefined,
          description: typeof st.description === 'string' ? st.description : undefined,
          confirmedDestructive: Boolean(st.confirmedDestructive)
        });
      });
    }

    if (errors.length > 0) {
      return { valid: false, errors };
    }

    const now = new Date().toISOString();
    const devicesObj =
      raw.devices && typeof raw.devices === 'object'
        ? (raw.devices as { android?: string; ios?: string })
        : {};
    const varsObj =
      raw.variables && typeof raw.variables === 'object'
        ? Object.fromEntries(Object.entries(raw.variables as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')]))
        : {};

    const workflow: WorkflowDefinition = {
      schemaVersion: '1.0',
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `wf-${Date.now()}`,
      suiteId: typeof raw.suiteId === 'string' && raw.suiteId.trim() ? raw.suiteId.trim() : 'suite-default',
      name,
      description: typeof raw.description === 'string' ? raw.description : '',
      category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : 'General',
      tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t)) : [],
      isBuiltin: Boolean(raw.isBuiltin),
      devices: devicesObj,
      variables: varsObj,
      timeoutMs: typeof raw.timeoutMs === 'number' && raw.timeoutMs > 0 ? raw.timeoutMs : 300_000,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: now,
      steps: cleanSteps
    };

    return { valid: true, errors: [], migrated, workflow };
  }
}
