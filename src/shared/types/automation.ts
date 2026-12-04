import type { ManagedDevice } from './device';

export type AutomationTarget = 'android' | 'ios' | 'all';

export type AutomationStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'PASSED'
  | 'FAILED'
  | 'SKIPPED'
  | 'WAITING'
  | 'PAUSED'
  | 'CANCELLED'
  | 'TIMED_OUT';

export type ActionCategory =
  | 'device'
  | 'android'
  | 'iphone'
  | 'carplay'
  | 'bluetooth'
  | 'diagnostics'
  | 'control'
  | 'manual';

export interface ActionParamSpec {
  name: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'select';
  required?: boolean;
  defaultValue?: string | number | boolean;
  placeholder?: string;
  options?: string[];
}

export interface ActionDefinition {
  action: string;
  category: ActionCategory;
  label: string;
  description: string;
  defaultTarget: AutomationTarget;
  destructive?: boolean;
  requiresManual?: boolean;
  params: ActionParamSpec[];
}

export interface StepCondition {
  type:
    | 'always'
    | 'deviceOnline'
    | 'bluetoothEnabled'
    | 'bluetoothBonded'
    | 'carplayState'
    | 'variableEquals'
    | 'variableContains'
    | 'previousStepPassed'
    | 'uiElementExists';
  target?: 'android' | 'ios';
  variable?: string;
  expected?: string;
  negate?: boolean;
}

export type AssertionType =
  | 'deviceConnected'
  | 'appInstalled'
  | 'appRunning'
  | 'bluetoothEnabled'
  | 'bluetoothBonded'
  | 'bluetoothConnected'
  | 'carplayConnected'
  | 'logPatternExists'
  | 'logPatternAbsent'
  | 'uiElementExists'
  | 'screenshotCaptured'
  | 'fileExists'
  | 'commandOutputMatches'
  | 'variableEquals';

export type AssertionOperator = 'equals' | 'notEquals' | 'contains' | 'matchesRegex' | 'true' | 'false';

export interface StepAssertion {
  id: string;
  type: AssertionType;
  target?: AutomationTarget;
  operator: AssertionOperator;
  expected: string;
  subject?: string;
  timeoutMs?: number;
  failureMessage?: string;
}

export interface AssertionResult {
  id: string;
  type: AssertionType;
  operator: AssertionOperator;
  expected: string;
  actual: string;
  passed: boolean;
  unavailable?: boolean;
  message: string;
  evidenceRef?: string;
}

export interface WorkflowStep {
  id: string;
  title?: string;
  action: string;
  target: AutomationTarget;
  mode?: 'sequential' | 'parallel';
  parallelGroup?: string;
  params?: Record<string, string | number | boolean>;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  condition?: StepCondition;
  assertions?: StepAssertion[];
  saveOutputAs?: string;
  description?: string;
  confirmedDestructive?: boolean;
}

export interface WorkflowDefinition {
  schemaVersion: '1.0';
  id: string;
  suiteId: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  isBuiltin?: boolean;
  devices: {
    android?: string;
    ios?: string;
  };
  variables: Record<string, string>;
  timeoutMs?: number;
  createdAt?: string;
  updatedAt?: string;
  steps: WorkflowStep[];
}

export interface TestSuite {
  id: string;
  name: string;
  description: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ManualInterventionRequest {
  runId: string;
  stepId: string;
  title: string;
  instruction: string;
  target: AutomationTarget;
  requestedAt: string;
  status: 'waiting' | 'confirmed' | 'rejected';
  resolvedAt?: string;
  note?: string;
}

export interface ExecutionEvidenceItem {
  id: string;
  runId: string;
  stepId: string;
  kind:
    | 'screenshot-android'
    | 'screenshot-ios'
    | 'logcat-snippet'
    | 'ios-syslog-snippet'
    | 'bluetooth-state'
    | 'carplay-state'
    | 'manual-record'
    | 'report-json';
  deviceId?: string;
  filePath?: string;
  summary: string;
  timestamp: string;
}

export interface StepExecutionResult {
  stepId: string;
  title: string;
  action: string;
  target: AutomationTarget;
  mode: 'sequential' | 'parallel';
  parallelGroup?: string;
  status: AutomationStatus;
  attempts: number;
  startedAt?: string;
  endedAt?: string;
  durationMs: number;
  output?: Record<string, unknown>;
  message: string;
  assertions: AssertionResult[];
  evidenceIds: string[];
  manualIntervention?: ManualInterventionRequest;
}

export interface WorkflowExecutionState {
  runId: string;
  suiteId: string;
  suiteName: string;
  workflowId: string;
  workflowName: string;
  status: AutomationStatus;
  startedAt: string;
  endedAt?: string;
  durationMs: number;
  currentStepIndex: number;
  totalSteps: number;
  currentStepId?: string;
  currentTarget?: AutomationTarget;
  retryCount: number;
  failureReason?: string;
  variables: Record<string, string>;
  deviceSnapshots: {
    android: ManagedDevice | null;
    ios: ManagedDevice | null;
  };
  activeManualIntervention: ManualInterventionRequest | null;
  steps: StepExecutionResult[];
  evidence: ExecutionEvidenceItem[];
  artifactsDir: string;
}

export interface ExecutionRunSummary {
  runId: string;
  suiteId: string;
  suiteName: string;
  workflowId: string;
  workflowName: string;
  status: AutomationStatus;
  startedAt: string;
  endedAt?: string;
  durationMs: number;
  passedSteps: number;
  failedSteps: number;
  totalSteps: number;
  retryCount: number;
  failureReason?: string;
  artifactsDir: string;
  reportJsonPath?: string;
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: string[];
  migrated?: boolean;
  workflow?: WorkflowDefinition;
}
