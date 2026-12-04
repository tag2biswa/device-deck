import type { DiagnosticLogEntry, DiagnosticLogLevel, ManagedDevice } from './device';

export type LogBufferType = 'main' | 'system' | 'events' | 'crash' | 'radio' | 'kernel';

export type AutomotiveProfileDomain =
  | 'bluetooth'
  | 'carplay'
  | 'android-auto'
  | 'automotive-framework'
  | 'system-diagnostics';

export interface LogFilterConfig {
  id: string;
  name: string;
  search: string;
  regex: boolean;
  caseSensitive?: boolean;
  pid?: string;
  tid?: string;
  packageName?: string;
  tag?: string;
  minLevel?: DiagnosticLogLevel | 'ALL';
  levels?: DiagnosticLogLevel[];
  buffers?: LogBufferType[];
  timeFrom?: string;
  timeTo?: string;
  profileDomain?: AutomotiveProfileDomain;
  builtin?: boolean;
}

export interface AutomotiveSubProfile {
  id: string;
  domain: AutomotiveProfileDomain;
  name: string;
  description: string;
  keywords: string[];
  tags: string[];
  regexPattern: string;
  defaultLevels?: DiagnosticLogLevel[];
}

export type DiagnosticEventCategory =
  | 'bluetooth'
  | 'projection'
  | 'usb'
  | 'crash'
  | 'anr'
  | 'binder'
  | 'selinux'
  | 'audio'
  | 'gnss'
  | 'device'
  | 'custom';

export type DiagnosticSeverity = 'info' | 'warning' | 'error' | 'critical';

export interface EventDetectionRule {
  id: string;
  name: string;
  category: DiagnosticEventCategory;
  severity: DiagnosticSeverity;
  pattern: string;
  regex: boolean;
  tags?: string[];
  levels?: DiagnosticLogLevel[];
  enabled: boolean;
  builtin?: boolean;
  explanationTemplate: string;
}

export interface DetectedDiagnosticEvent {
  id: string;
  sessionId?: string;
  timestamp: string;
  deviceId: string;
  category: DiagnosticEventCategory;
  severity: DiagnosticSeverity;
  title: string;
  sourceEntryId: string;
  sourceLogEntry: DiagnosticLogEntry;
  relatedLogEntries: DiagnosticLogEntry[];
  ruleId: string;
  ruleName: string;
  explanation: string;
  confidence?: 'low' | 'medium' | 'high';
  detectionMethod?: string;
  evidenceRef?: string;
}

export type CrashKind = 'java-crash' | 'anr' | 'native-crash' | 'tombstone';

export interface CrashAnrRecord {
  id: string;
  signature: string;
  kind: CrashKind;
  packageName: string | null;
  processName: string | null;
  signalOrException: string;
  summary: string;
  stackTrace: string;
  firstTimestamp: string;
  lastTimestamp: string;
  occurrenceCount: number;
  sessionId?: string;
  deviceId: string;
  sampleEntryId?: string;
  sourceFile?: string;
}

export type TimelineItemKind =
  | 'log'
  | 'ios-syslog'
  | 'carplay'
  | 'device-lifecycle'
  | 'bluetooth'
  | 'projection'
  | 'usb'
  | 'crash'
  | 'anr'
  | 'screenshot'
  | 'annotation'
  | 'automation'
  | 'app-lifecycle';

export interface DiagnosticTimelineItem {
  id: string;
  timestamp: string;
  kind: TimelineItemKind;
  category: string;
  severity: DiagnosticSeverity;
  deviceId: string;
  title: string;
  detail: string;
  sourceEntryId?: string;
  artifactPath?: string;
  bookmarked?: boolean;
  note?: string;
  sessionId?: string;
  confidence?: 'low' | 'medium' | 'high';
  detectionMethod?: string;
  evidenceRef?: string;
}

export interface DiagnosticAnnotation {
  id: string;
  sessionId: string;
  timestamp: string;
  deviceId?: string;
  title: string;
  note: string;
  bookmarked: boolean;
  linkedEventId?: string;
  linkedLogId?: string;
  artifactPath?: string;
}

export type DiagnosticSessionStatus = 'recording' | 'paused' | 'stopped' | 'recovered';

export interface DiagnosticSessionSummary {
  id: string;
  name: string;
  status: DiagnosticSessionStatus;
  startedAt: string;
  endedAt?: string;
  deviceId: string;
  deviceSerial: string;
  deviceName: string;
  logFilePath: string;
  logCount: number;
  eventCount: number;
  crashCount: number;
  screenshotCount: number;
  annotationCount: number;
  notes?: string;
}

export interface DiagnosticSessionDetail extends DiagnosticSessionSummary {
  deviceMetadata: ManagedDevice | null;
  events: DetectedDiagnosticEvent[];
  crashes: CrashAnrRecord[];
  annotations: DiagnosticAnnotation[];
  screenshots: Array<{
    id: string;
    timestamp: string;
    filePath: string;
    caption: string;
  }>;
  logs: DiagnosticLogEntry[];
}

export interface DiagnosticSettingsConfig {
  maxMemoryLogs: number;
  maxLogFileSizeMb: number;
  defaultBuffers: LogBufferType[];
  autoDetectEvents: boolean;
  autoAttachDeviceEvents: boolean;
  sessionRetentionDays: number;
  carplayCustomTags: string[];
}

export interface StartLogcatOptions {
  buffers?: LogBufferType[];
  tailLines?: number;
  maxMemoryLogs?: number;
}

export interface SessionComparisonDiffItem {
  signatureOrMessage: string;
  baselineCount: number;
  targetCount: number;
  sampleLine: string;
}

export interface SessionComparisonResult {
  baselineId: string;
  baselineName: string;
  targetId: string;
  targetName: string;
  baselineTotalLogs: number;
  targetTotalLogs: number;
  baselineDurationLabel: string;
  targetDurationLabel: string;
  levelCounts: Array<{
    level: DiagnosticLogLevel;
    baselineCount: number;
    targetCount: number;
    delta: number;
  }>;
  eventCategoryCounts: Array<{
    category: string;
    baselineCount: number;
    targetCount: number;
    delta: number;
  }>;
  keywordCounts: Array<{
    keyword: string;
    baselineCount: number;
    targetCount: number;
  }>;
  newErrorsInTarget: SessionComparisonDiffItem[];
  missingErrorsFromBaseline: SessionComparisonDiffItem[];
  correlationNotice: string;
}

export interface TombstoneImportResult {
  importedCount: number;
  records: CrashAnrRecord[];
  message: string;
}
