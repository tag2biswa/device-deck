import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActionResult,
  DeviceLifecycleEvent,
  DiagnosticLogEntry,
  ManagedDevice
} from '../../../shared/types/device';
import type {
  DiagnosticAnnotation,
  DiagnosticSessionDetail,
  DiagnosticSessionSummary,
  DiagnosticTimelineItem
} from '../../../shared/types/diagnostics';
import type { CarPlayLifecycleSignal } from '../../../shared/types/iosCarplay';
import type { AndroidDeviceService } from '../android/androidDeviceService';
import type { AndroidLogcatService } from '../android/androidLogcatService';
import type { DeviceRegistry } from '../device/deviceRegistry';
import type { StructuredLogger } from '../logging/structuredLogger';
import type { CrashAnrAnalyzer } from './crashAnrAnalyzer';
import type { DiagnosticStorageService } from './diagnosticStorageService';
import type { EventDetectionEngine } from './eventDetectionEngine';

export class DiagnosticSessionService extends EventEmitter {
  private readonly storage: DiagnosticStorageService;
  private readonly registry: DeviceRegistry;
  private readonly android: AndroidDeviceService;
  private readonly logcat: AndroidLogcatService;
  private readonly detector: EventDetectionEngine;
  private readonly crashes: CrashAnrAnalyzer;
  private readonly logger: StructuredLogger;

  private activeSession: DiagnosticSessionSummary | null = null;
  private liveLifecycleEvents: DeviceLifecycleEvent[] = [];
  private liveCarPlaySignals: CarPlayLifecycleSignal[] = [];

  constructor(deps: {
    storage: DiagnosticStorageService;
    registry: DeviceRegistry;
    android: AndroidDeviceService;
    logcat: AndroidLogcatService;
    detector: EventDetectionEngine;
    crashes: CrashAnrAnalyzer;
    logger: StructuredLogger;
  }) {
    super();
    this.storage = deps.storage;
    this.registry = deps.registry;
    this.android = deps.android;
    this.logcat = deps.logcat;
    this.detector = deps.detector;
    this.crashes = deps.crashes;
    this.logger = deps.logger;

    // Seed crash analyzer with persisted records & recover any interrupted sessions
    const recovered = this.storage.recoverInterruptedSessions();
    if (recovered > 0) {
      this.logger.appendSystemLog('W', 'DiagnosticSession', `Recovered ${recovered} interrupted diagnostic session(s) on boot`);
    }
    this.crashes.seedRecords(this.storage.listCrashRecords());
  }

  getActiveSession(): DiagnosticSessionSummary | null {
    return this.activeSession ? { ...this.activeSession } : null;
  }

  recordLogBatch(deviceId: string, entries: DiagnosticLogEntry[]): void {
    if (this.storage.isClosed()) return;
    const settings = this.storage.getSettings();
    const isRecording = Boolean(this.activeSession && this.activeSession.status === 'recording');
    const sessionId =
      isRecording &&
      this.activeSession &&
      (this.activeSession.deviceId === deviceId || deviceId.startsWith('ios:'))
        ? this.activeSession.id
        : undefined;

    if (settings.autoDetectEvents) {
      const events = this.detector.processBatch(entries, sessionId);
      for (const ev of events) {
        if (sessionId) {
          this.storage.insertDetectedEvent(ev);
          if (this.activeSession) {
            this.activeSession.eventCount += 1;
          }
        }
      }
    }

    const foundCrashes = this.crashes.processBatch(entries, sessionId);
    for (const cr of foundCrashes) {
      if (sessionId) {
        this.storage.upsertCrashRecord({ ...cr, sessionId });
        if (this.activeSession) {
          this.activeSession.crashCount += 1;
        }
      }
    }

    if (sessionId && this.activeSession) {
      const maxBytes = settings.maxLogFileSizeMb * 1024 * 1024;
      let currentBytes: number;
      try {
        currentBytes = fs.existsSync(this.activeSession.logFilePath)
          ? fs.statSync(this.activeSession.logFilePath).size
          : 0;
      } catch {
        currentBytes = 0;
      }

      if (currentBytes < maxBytes) {
        const lines = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
        fs.appendFileSync(this.activeSession.logFilePath, lines, 'utf8');
        this.activeSession.logCount += entries.length;
      }

      this.storage.updateSession(this.activeSession);
      this.emit('session-updated', this.getActiveSession());
    }
  }

  recordDeviceLifecycle(ev: DeviceLifecycleEvent): void {
    this.liveLifecycleEvents.unshift(ev);
    if (this.liveLifecycleEvents.length > 500) this.liveLifecycleEvents.length = 500;

    if (!this.activeSession || this.activeSession.status !== 'recording') return;
    if (!this.storage.getSettings().autoAttachDeviceEvents) return;

    const ann: DiagnosticAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sessionId: this.activeSession.id,
      timestamp: ev.timestamp.slice(11, 23),
      deviceId: ev.deviceId,
      title: `Device ${ev.kind}: ${ev.deviceName}`,
      note: ev.message,
      bookmarked: ev.kind === 'disconnected' || ev.kind === 'error'
    };
    this.storage.insertAnnotation(ann);
    this.activeSession.annotationCount += 1;
    this.storage.updateSession(this.activeSession);
    this.emit('session-updated', this.getActiveSession());
  }

  recordCarPlaySignal(signal: CarPlayLifecycleSignal): void {
    this.liveCarPlaySignals.unshift(signal);
    if (this.liveCarPlaySignals.length > 300) this.liveCarPlaySignals.length = 300;

    if (!this.activeSession || this.activeSession.status !== 'recording') return;
    const ann: DiagnosticAnnotation = {
      id: `ann-cp-${signal.id}`,
      sessionId: this.activeSession.id,
      timestamp: signal.timestamp.slice(11, 23),
      deviceId: signal.sourceDeviceId,
      title: `CarPlay [${signal.evidenceMode}/${signal.confidence}]: ${signal.fromState} -> ${signal.toState}`,
      note: `${signal.description} (method: ${signal.detectionMethod})`,
      bookmarked: signal.toState === 'CONNECTED' || signal.toState === 'CONNECTION_FAILED',
      linkedLogId: signal.evidenceRef
    };
    this.storage.insertAnnotation(ann);
    this.activeSession.annotationCount += 1;
    this.storage.updateSession(this.activeSession);
    this.emit('session-updated', this.getActiveSession());
  }

  startSession(deviceId: string, name: string, notes?: string): DiagnosticSessionSummary {
    if (this.activeSession) {
      this.stopSession();
    }

    const dev: ManagedDevice | undefined = this.registry.getDeviceById(deviceId);
    const serial = dev?.serial ?? deviceId.replace(/^android:/, '');
    const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const folder = path.join(this.storage.sessionsDir, id);
    fs.mkdirSync(folder, { recursive: true });
    const logFilePath = path.join(folder, 'logcat.ndjson');
    fs.writeFileSync(logFilePath, '', 'utf8');

    const summary: DiagnosticSessionSummary = {
      id,
      name: name.trim() || `Diagnostic Session ${new Date().toLocaleTimeString()}`,
      status: 'recording',
      startedAt: new Date().toISOString(),
      deviceId,
      deviceSerial: serial,
      deviceName: dev?.name ?? serial,
      logFilePath,
      logCount: 0,
      eventCount: 0,
      crashCount: 0,
      screenshotCount: 0,
      annotationCount: 0,
      notes
    };

    this.storage.createSession(summary, dev ?? null);
    this.activeSession = summary;

    const settings = this.storage.getSettings();
    if (dev?.platform === 'android' && dev.connectionState === 'online') {
      try {
        this.logcat.startLogcat(serial, {
          buffers: settings.defaultBuffers,
          maxMemoryLogs: settings.maxMemoryLogs
        });
      } catch {
        // Ignore if adb isn't running yet
      }
    }

    this.logger.appendSystemLog('I', 'DiagnosticSession', `Started session "${summary.name}" (${id})`, deviceId);
    this.emit('session-updated', this.getActiveSession());
    return summary;
  }

  pauseSession(): DiagnosticSessionSummary | null {
    if (!this.activeSession || this.activeSession.status !== 'recording') return this.getActiveSession();
    this.activeSession.status = 'paused';
    this.storage.updateSession(this.activeSession);
    this.emit('session-updated', this.getActiveSession());
    return this.getActiveSession();
  }

  resumeSession(): DiagnosticSessionSummary | null {
    if (!this.activeSession || this.activeSession.status !== 'paused') return this.getActiveSession();
    this.activeSession.status = 'recording';
    this.storage.updateSession(this.activeSession);
    this.emit('session-updated', this.getActiveSession());
    return this.getActiveSession();
  }

  stopSession(): DiagnosticSessionSummary | null {
    if (!this.activeSession) return null;
    this.activeSession.status = 'stopped';
    this.activeSession.endedAt = new Date().toISOString();
    this.storage.updateSession(this.activeSession);

    const done = { ...this.activeSession };
    this.logger.appendSystemLog('I', 'DiagnosticSession', `Stopped session "${done.name}" (${done.logCount} logs)`, done.deviceId);
    this.activeSession = null;
    this.emit('session-updated', null);
    return done;
  }

  listSessions(query?: string): DiagnosticSessionSummary[] {
    return this.storage.listSessions(query);
  }

  readSessionLogs(logFilePath: string, limit = 15000): DiagnosticLogEntry[] {
    if (!logFilePath || !fs.existsSync(logFilePath)) return [];
    const raw = fs.readFileSync(logFilePath, 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    const sliced = lines.length > limit ? lines.slice(-limit) : lines;
    const entries: DiagnosticLogEntry[] = [];
    for (const line of sliced) {
      try {
        entries.push(JSON.parse(line) as DiagnosticLogEntry);
      } catch {
        // skip corrupted tail line
      }
    }
    return entries;
  }

  getSessionDetail(sessionId: string): DiagnosticSessionDetail | null {
    const row = this.storage.getSessionRow(sessionId);
    if (!row) return null;

    return {
      ...row.summary,
      deviceMetadata: row.metadata,
      events: this.storage.listDetectedEvents(sessionId),
      crashes: this.storage.listCrashRecords(sessionId),
      annotations: this.storage.listAnnotations(sessionId),
      screenshots: this.storage.listScreenshots(sessionId),
      logs: this.readSessionLogs(row.summary.logFilePath)
    };
  }

  deleteSession(sessionId: string): ActionResult {
    if (this.activeSession?.id === sessionId) {
      this.stopSession();
    }
    const row = this.storage.getSessionRow(sessionId);
    this.storage.deleteSession(sessionId);
    if (row?.summary.logFilePath) {
      const folder = path.dirname(row.summary.logFilePath);
      fs.rmSync(folder, { recursive: true, force: true });
    }
    return { ok: true, message: `Deleted session ${row?.summary.name ?? sessionId}` };
  }

  async attachScreenshot(deviceId: string, caption = 'Diagnostic Screenshot'): Promise<ActionResult> {
    const session = this.activeSession;
    if (!session) {
      return { ok: false, message: 'Start or resume a diagnostic session before attaching screenshots.' };
    }
    const serial = deviceId.replace(/^android:/, '');
    const buf = await this.android.capturePngBuffer(serial);
    const folder = path.join(path.dirname(session.logFilePath), 'screenshots');
    fs.mkdirSync(folder, { recursive: true });
    const filePath = path.join(folder, `shot-${Date.now()}.png`);
    fs.writeFileSync(filePath, buf);

    const shot = {
      id: `shot-${Date.now()}`,
      sessionId: session.id,
      timestamp: new Date().toISOString().slice(11, 23),
      filePath,
      caption
    };
    this.storage.insertScreenshot(shot);
    session.screenshotCount += 1;
    this.storage.updateSession(session);
    this.emit('session-updated', this.getActiveSession());

    return { ok: true, message: `Attached screenshot (${Math.round(buf.length / 1024)} KB) to session`, outputPath: filePath };
  }

  addAnnotation(input: {
    sessionId?: string;
    deviceId?: string;
    title: string;
    note: string;
    bookmarked?: boolean;
    linkedEventId?: string;
    linkedLogId?: string;
    timestamp?: string;
  }): DiagnosticAnnotation {
    let targetSessionId = input.sessionId ?? this.activeSession?.id;
    if (!targetSessionId) {
      const existing = this.storage.listSessions();
      targetSessionId = existing[0]?.id;
    }
    if (!targetSessionId) {
      throw new Error('Create or select a diagnostic session before saving annotations.');
    }

    const ann: DiagnosticAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sessionId: targetSessionId,
      timestamp: input.timestamp ?? new Date().toISOString().slice(11, 23),
      deviceId: input.deviceId,
      title: input.title.trim() || 'Engineer Note',
      note: input.note.trim(),
      bookmarked: Boolean(input.bookmarked),
      linkedEventId: input.linkedEventId,
      linkedLogId: input.linkedLogId
    };
    this.storage.insertAnnotation(ann);

    if (this.activeSession?.id === targetSessionId) {
      this.activeSession.annotationCount += 1;
      this.storage.updateSession(this.activeSession);
      this.emit('session-updated', this.getActiveSession());
    }
    return ann;
  }

  buildTimeline(sessionId?: string): DiagnosticTimelineItem[] {
    const items: DiagnosticTimelineItem[] = [];

    if (sessionId) {
      const detail = this.getSessionDetail(sessionId);
      if (!detail) return [];

      for (const ev of detail.events) {
        items.push({
          id: `tl-${ev.id}`,
          timestamp: ev.timestamp,
          kind:
            ev.category === 'bluetooth'
              ? 'bluetooth'
              : ev.category === 'projection'
                ? 'projection'
                : ev.category === 'usb'
                  ? 'usb'
                  : ev.category === 'crash'
                    ? 'crash'
                    : ev.category === 'anr'
                      ? 'anr'
                      : 'log',
          category: ev.category,
          severity: ev.severity,
          deviceId: ev.deviceId,
          title: ev.title,
          detail: ev.explanation,
          sourceEntryId: ev.sourceEntryId,
          sessionId,
          confidence: ev.confidence ?? 'medium',
          detectionMethod: ev.detectionMethod ?? ev.ruleId,
          evidenceRef: ev.evidenceRef ?? ev.sourceEntryId
        });
      }

      for (const cr of detail.crashes) {
        items.push({
          id: `tl-${cr.id}`,
          timestamp: cr.lastTimestamp,
          kind: cr.kind === 'anr' ? 'anr' : 'crash',
          category: cr.kind,
          severity: 'critical',
          deviceId: cr.deviceId,
          title: `${cr.kind.toUpperCase()}: ${cr.packageName ?? cr.processName ?? 'Process'}`,
          detail: cr.summary,
          sourceEntryId: cr.sampleEntryId,
          sessionId
        });
      }

      for (const shot of detail.screenshots) {
        items.push({
          id: `tl-${shot.id}`,
          timestamp: shot.timestamp,
          kind: 'screenshot',
          category: 'screenshot',
          severity: 'info',
          deviceId: detail.deviceId,
          title: shot.caption,
          detail: path.basename(shot.filePath),
          artifactPath: shot.filePath,
          sessionId
        });
      }

      for (const ann of detail.annotations) {
        const isCarPlay = ann.title.startsWith('CarPlay ');
        const isDevice = ann.title.startsWith('Device ');
        items.push({
          id: `tl-${ann.id}`,
          timestamp: ann.timestamp,
          kind: isCarPlay ? 'carplay' : isDevice ? 'device-lifecycle' : 'annotation',
          category: isCarPlay ? 'carplay' : isDevice ? 'device' : 'annotation',
          severity: ann.bookmarked ? 'warning' : 'info',
          deviceId: ann.deviceId ?? detail.deviceId,
          title: ann.title,
          detail: ann.note,
          sourceEntryId: ann.linkedLogId,
          bookmarked: ann.bookmarked,
          note: ann.note,
          sessionId
        });
      }

      for (const entry of detail.logs) {
        if (entry.level === 'E' || entry.level === 'F') {
          items.push({
            id: `tl-log-${entry.id}`,
            timestamp: entry.timestamp,
            kind: 'log',
            category: `log-${entry.level}`,
            severity: entry.level === 'F' ? 'critical' : 'error',
            deviceId: entry.deviceId,
            title: `[${entry.level}] ${entry.tag}`,
            detail: entry.message,
            sourceEntryId: entry.id,
            sessionId
          });
        }
      }
    } else {
      for (const ev of this.detector.getRecentEvents(400)) {
        items.push({
          id: `tl-${ev.id}`,
          timestamp: ev.timestamp,
          kind:
            ev.category === 'bluetooth'
              ? 'bluetooth'
              : ev.category === 'projection'
                ? 'projection'
                : ev.category === 'usb'
                  ? 'usb'
                  : ev.category === 'crash'
                    ? 'crash'
                    : ev.category === 'anr'
                      ? 'anr'
                      : 'log',
          category: ev.category,
          severity: ev.severity,
          deviceId: ev.deviceId,
          title: ev.title,
          detail: ev.explanation,
          sourceEntryId: ev.sourceEntryId
        });
      }

      for (const cr of this.crashes.getRecords()) {
        items.push({
          id: `tl-${cr.id}`,
          timestamp: cr.lastTimestamp,
          kind: cr.kind === 'anr' ? 'anr' : 'crash',
          category: cr.kind,
          severity: 'critical',
          deviceId: cr.deviceId,
          title: `${cr.kind.toUpperCase()}: ${cr.packageName ?? cr.processName ?? 'Process'}`,
          detail: cr.summary,
          sourceEntryId: cr.sampleEntryId
        });
      }

      for (const lc of this.liveLifecycleEvents) {
        items.push({
          id: `tl-${lc.id}`,
          timestamp: lc.timestamp.slice(11, 23),
          kind: 'device-lifecycle',
          category: 'device',
          severity: lc.kind === 'disconnected' || lc.kind === 'error' ? 'warning' : 'info',
          deviceId: lc.deviceId,
          title: `Device ${lc.kind}: ${lc.deviceName}`,
          detail: lc.message,
          detectionMethod: 'device-registry-poll',
          confidence: 'high'
        });
      }

      for (const cp of this.liveCarPlaySignals) {
        items.push({
          id: `tl-${cp.id}`,
          timestamp: cp.timestamp.slice(11, 23),
          kind: 'carplay',
          category: 'carplay',
          severity: cp.toState === 'CONNECTION_FAILED' ? 'error' : cp.toState === 'CONNECTED' ? 'info' : 'warning',
          deviceId: cp.sourceDeviceId,
          title: `CarPlay ${cp.fromState} -> ${cp.toState} (${cp.transport})`,
          detail: `${cp.description} · [${cp.evidenceMode}, confidence: ${cp.confidence}]`,
          sourceEntryId: cp.evidenceRef,
          confidence: cp.confidence,
          detectionMethod: cp.detectionMethod,
          evidenceRef: cp.evidenceRef
        });
      }

      for (const ann of this.storage.listAnnotations()) {
        items.push({
          id: `tl-${ann.id}`,
          timestamp: ann.timestamp,
          kind: 'annotation',
          category: 'annotation',
          severity: ann.bookmarked ? 'warning' : 'info',
          deviceId: ann.deviceId ?? 'workbench',
          title: ann.title,
          detail: ann.note,
          sourceEntryId: ann.linkedLogId,
          bookmarked: ann.bookmarked,
          note: ann.note,
          sessionId: ann.sessionId
        });
      }
    }

    items.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return items;
  }

  exportSessionBundleToDirectory(sessionId: string, targetDir: string): ActionResult {
    const detail = this.getSessionDetail(sessionId);
    if (!detail) {
      return { ok: false, message: `Session not found: ${sessionId}` };
    }

    fs.mkdirSync(targetDir, { recursive: true });
    const bundleMeta = {
      exportedAt: new Date().toISOString(),
      session: {
        id: detail.id,
        name: detail.name,
        status: detail.status,
        startedAt: detail.startedAt,
        endedAt: detail.endedAt,
        deviceId: detail.deviceId,
        deviceSerial: detail.deviceSerial,
        deviceName: detail.deviceName,
        deviceMetadata: detail.deviceMetadata,
        notes: detail.notes
      },
      summary: {
        logCount: detail.logCount,
        eventCount: detail.eventCount,
        crashCount: detail.crashCount,
        screenshotCount: detail.screenshotCount,
        annotationCount: detail.annotationCount
      },
      events: detail.events,
      crashes: detail.crashes,
      annotations: detail.annotations,
      screenshots: detail.screenshots
    };

    fs.writeFileSync(path.join(targetDir, 'session-bundle.json'), JSON.stringify(bundleMeta, null, 2), 'utf8');

    const rawText = detail.logs
      .map((l) => l.raw || `${l.timestamp} ${l.pid ?? '-'} ${l.tid ?? '-'} ${l.level} ${l.tag}: ${l.message}`)
      .join('\n');
    fs.writeFileSync(path.join(targetDir, 'logcat.log'), rawText, 'utf8');

    if (fs.existsSync(detail.logFilePath)) {
      fs.copyFileSync(detail.logFilePath, path.join(targetDir, 'logcat.ndjson'));
    }

    const shotsOut = path.join(targetDir, 'screenshots');
    for (const shot of detail.screenshots) {
      if (fs.existsSync(shot.filePath)) {
        fs.mkdirSync(shotsOut, { recursive: true });
        fs.copyFileSync(shot.filePath, path.join(shotsOut, path.basename(shot.filePath)));
      }
    }

    return {
      ok: true,
      message: `Exported complete diagnostic bundle to ${path.basename(targetDir)}`,
      outputPath: targetDir
    };
  }
}
