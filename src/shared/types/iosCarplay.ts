export type CarPlayConnectionState =
  | 'DISCONNECTED'
  | 'DEVICE_DETECTED'
  | 'CONNECTION_INITIATED'
  | 'AUTHENTICATION_PENDING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTING'
  | 'CONNECTION_FAILED'
  | 'UNKNOWN';

export type CarPlayTransportType = 'usb' | 'wireless' | 'unknown';
export type EvidenceConfidence = 'low' | 'medium' | 'high';

export interface CarPlayLifecycleSignal {
  id: string;
  timestamp: string;
  sourceDeviceId: string;
  fromState: CarPlayConnectionState;
  toState: CarPlayConnectionState;
  transport: CarPlayTransportType;
  evidenceMode: 'observed' | 'inferred';
  confidence: EvidenceConfidence;
  detectionMethod: string;
  description: string;
  evidenceRef?: string;
}

export interface CarPlayStateSnapshot {
  state: CarPlayConnectionState;
  transport: CarPlayTransportType;
  evidenceMode: 'observed' | 'inferred';
  confidence: EvidenceConfidence;
  detectionMethod: string;
  reason: string;
  androidDeviceId?: string;
  iosDeviceId?: string;
  connectedSince?: string;
  lastTransitionAt: string;
  failureReason?: string;
  recentSignals: CarPlayLifecycleSignal[];
}

export interface IosCrashReportItem {
  id: string;
  fileName: string;
  filePath: string;
  processName: string;
  timestamp: string;
  sizeBytes: number;
  preview: string;
}

export interface IosScreenVisualizationStatus {
  deviceId: string;
  screenshotMethod: 'wda' | 'idevicescreenshot' | 'simctl' | 'unavailable';
  liveMirrorMethod: 'unsupported';
  screenshotSupported: boolean;
  recordingSupported: boolean;
  reason: string;
}

export type IosAutomationScope = 'iphone-ui' | 'carplay-ui' | 'hu-carplay-display';

export interface IosAutomationStatus {
  wdaEndpoint: string;
  wdaReachable: boolean;
  appiumEndpoint: string;
  appiumReachable: boolean;
  activeSessionId: string | null;
  supportedActions: string[];
  unsupportedNotice: string;
}

export type IosAutomationActionRequest =
  | { scope: IosAutomationScope; action: 'launchApp'; deviceId: string; bundleId: string }
  | { scope: IosAutomationScope; action: 'findElements'; deviceId: string; using: 'name' | 'accessibility id' | 'xpath' | 'class chain'; value: string }
  | { scope: IosAutomationScope; action: 'tap'; deviceId: string; x: number; y: number }
  | { scope: IosAutomationScope; action: 'swipe'; deviceId: string; x1: number; y1: number; x2: number; y2: number; durationMs?: number }
  | { scope: IosAutomationScope; action: 'inputText'; deviceId: string; text: string }
  | { scope: IosAutomationScope; action: 'waitForElement'; deviceId: string; using: 'name' | 'accessibility id' | 'xpath'; value: string; timeoutMs?: number }
  | { scope: IosAutomationScope; action: 'screenshot'; deviceId: string }
  | { scope: IosAutomationScope; action: 'validateTextPresent'; deviceId: string; expectedText: string };

export interface IosAutomationActionResult {
  ok: boolean;
  scope: IosAutomationScope;
  action: string;
  message: string;
  requiresManualIntervention?: boolean;
  manualInstructions?: string;
  elements?: Array<{ elementId: string; label?: string; type?: string; rect?: string }>;
  screenshotDataUrl?: string;
}

export type CarPlayScenarioId =
  | 'scenario-a-detection'
  | 'scenario-b-connection'
  | 'scenario-c-reconnect'
  | 'scenario-d-failure';

export interface CarPlayScenarioDefinition {
  id: CarPlayScenarioId;
  title: string;
  description: string;
  prerequisites: string[];
  steps: string[];
}

export interface CarPlayScenarioStepResult {
  stepNumber: number;
  title: string;
  status: 'passed' | 'failed' | 'pending-manual' | 'blocked';
  timestamp: string;
  detail: string;
}

export interface CarPlayScenarioExecutionResult {
  runId: string;
  scenarioId: CarPlayScenarioId;
  title: string;
  status: 'completed' | 'awaiting-manual' | 'blocked' | 'failed';
  startedAt: string;
  completedAt?: string;
  sessionId?: string;
  androidDeviceId?: string;
  iosDeviceId?: string;
  carplayStateAtEnd: CarPlayConnectionState;
  steps: CarPlayScenarioStepResult[];
  summary: string;
}
