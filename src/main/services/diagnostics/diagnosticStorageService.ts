import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DiagnosticLogEntry, ManagedDevice } from '../../../shared/types/device';
import type {
  CrashAnrRecord,
  DetectedDiagnosticEvent,
  DiagnosticAnnotation,
  DiagnosticSessionSummary,
  DiagnosticSettingsConfig,
  EventDetectionRule,
  LogFilterConfig
} from '../../../shared/types/diagnostics';

export const DEFAULT_DIAGNOSTIC_SETTINGS: DiagnosticSettingsConfig = {
  maxMemoryLogs: 15000,
  maxLogFileSizeMb: 50,
  defaultBuffers: ['main', 'system', 'events', 'crash'],
  autoDetectEvents: true,
  autoAttachDeviceEvents: true,
  sessionRetentionDays: 30,
  carplayCustomTags: []
};

export class DiagnosticStorageService {
  private readonly db: DatabaseSync;
  private closed = false;
  readonly dbPath: string;
  readonly sessionsDir: string;

  constructor(options: { dbPath?: string; sessionsDir?: string } = {}) {
    this.dbPath = options.dbPath ?? path.join(process.cwd(), 'data', 'autolab-diagnostics.sqlite');
    this.sessionsDir = options.sessionsDir ?? path.join(process.cwd(), 'data', 'diagnostic-sessions');

    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    fs.mkdirSync(this.sessionsDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS diagnostic_sessions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        device_id TEXT NOT NULL,
        device_serial TEXT NOT NULL,
        device_name TEXT NOT NULL,
        device_metadata_json TEXT,
        log_file_path TEXT NOT NULL,
        log_count INTEGER NOT NULL DEFAULT 0,
        event_count INTEGER NOT NULL DEFAULT 0,
        crash_count INTEGER NOT NULL DEFAULT 0,
        screenshot_count INTEGER NOT NULL DEFAULT 0,
        annotation_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT
      );

      CREATE TABLE IF NOT EXISTS detected_events (
        id TEXT PRIMARY KEY,
        session_id TEXT,
        timestamp TEXT NOT NULL,
        device_id TEXT NOT NULL,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        explanation TEXT NOT NULL,
        source_entry_id TEXT NOT NULL,
        source_entry_json TEXT NOT NULL,
        related_entries_json TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES diagnostic_sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_events_session ON detected_events(session_id);
      CREATE INDEX IF NOT EXISTS idx_events_category ON detected_events(category);

      CREATE TABLE IF NOT EXISTS crash_records (
        id TEXT PRIMARY KEY,
        session_id TEXT,
        signature TEXT NOT NULL,
        kind TEXT NOT NULL,
        package_name TEXT,
        process_name TEXT,
        signal_or_exception TEXT NOT NULL,
        summary TEXT NOT NULL,
        stack_trace TEXT NOT NULL,
        first_timestamp TEXT NOT NULL,
        last_timestamp TEXT NOT NULL,
        occurrence_count INTEGER NOT NULL DEFAULT 1,
        device_id TEXT NOT NULL,
        sample_entry_id TEXT,
        source_file TEXT,
        FOREIGN KEY (session_id) REFERENCES diagnostic_sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_crash_session ON crash_records(session_id);
      CREATE INDEX IF NOT EXISTS idx_crash_sig ON crash_records(signature);

      CREATE TABLE IF NOT EXISTS timeline_annotations (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        device_id TEXT,
        title TEXT NOT NULL,
        note TEXT NOT NULL,
        bookmarked INTEGER NOT NULL DEFAULT 0,
        linked_event_id TEXT,
        linked_log_id TEXT,
        artifact_path TEXT,
        FOREIGN KEY (session_id) REFERENCES diagnostic_sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ann_session ON timeline_annotations(session_id);

      CREATE TABLE IF NOT EXISTS session_screenshots (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        file_path TEXT NOT NULL,
        caption TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES diagnostic_sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS saved_log_filters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        config_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS custom_event_rules (
        id TEXT PRIMARY KEY,
        config_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS diagnostic_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);
  }

  isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  recoverInterruptedSessions(): number {
    const rows = this.db
      .prepare(`SELECT id, log_file_path FROM diagnostic_sessions WHERE status IN ('recording', 'paused')`)
      .all() as Array<{ id: string; log_file_path: string }>;

    if (rows.length === 0) return 0;

    const now = new Date().toISOString();
    const updateStmt = this.db.prepare(
      `UPDATE diagnostic_sessions SET status = 'recovered', ended_at = COALESCE(ended_at, ?), log_count = ? WHERE id = ?`
    );

    for (const row of rows) {
      let count = 0;
      if (row.log_file_path && fs.existsSync(row.log_file_path)) {
        const content = fs.readFileSync(row.log_file_path, 'utf8');
        count = content.split('\n').filter((l) => l.trim().length > 0).length;
      }
      updateStmt.run(now, count, row.id);
    }
    return rows.length;
  }

  createSession(summary: DiagnosticSessionSummary, metadata: ManagedDevice | null): void {
    this.db
      .prepare(
        `INSERT INTO diagnostic_sessions
        (id, name, status, started_at, ended_at, device_id, device_serial, device_name, device_metadata_json, log_file_path, log_count, event_count, crash_count, screenshot_count, annotation_count, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        summary.id,
        summary.name,
        summary.status,
        summary.startedAt,
        summary.endedAt ?? null,
        summary.deviceId,
        summary.deviceSerial,
        summary.deviceName,
        metadata ? JSON.stringify(metadata) : null,
        summary.logFilePath,
        summary.logCount,
        summary.eventCount,
        summary.crashCount,
        summary.screenshotCount,
        summary.annotationCount,
        summary.notes ?? null
      );
  }

  updateSession(summary: DiagnosticSessionSummary): void {
    this.db
      .prepare(
        `UPDATE diagnostic_sessions
         SET name = ?, status = ?, ended_at = ?, log_count = ?, event_count = ?, crash_count = ?, screenshot_count = ?, annotation_count = ?, notes = ?
         WHERE id = ?`
      )
      .run(
        summary.name,
        summary.status,
        summary.endedAt ?? null,
        summary.logCount,
        summary.eventCount,
        summary.crashCount,
        summary.screenshotCount,
        summary.annotationCount,
        summary.notes ?? null,
        summary.id
      );
  }

  listSessions(query?: string): DiagnosticSessionSummary[] {
    const rows = (
      query?.trim()
        ? this.db
            .prepare(
              `SELECT * FROM diagnostic_sessions
               WHERE name LIKE ? OR device_serial LIKE ? OR device_name LIKE ? OR COALESCE(notes, '') LIKE ?
               ORDER BY started_at DESC`
            )
            .all(`%${query.trim()}%`, `%${query.trim()}%`, `%${query.trim()}%`, `%${query.trim()}%`)
        : this.db.prepare(`SELECT * FROM diagnostic_sessions ORDER BY started_at DESC`).all()
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      status: String(r.status) as DiagnosticSessionSummary['status'],
      startedAt: String(r.started_at),
      endedAt: r.ended_at ? String(r.ended_at) : undefined,
      deviceId: String(r.device_id),
      deviceSerial: String(r.device_serial),
      deviceName: String(r.device_name),
      logFilePath: String(r.log_file_path),
      logCount: Number(r.log_count ?? 0),
      eventCount: Number(r.event_count ?? 0),
      crashCount: Number(r.crash_count ?? 0),
      screenshotCount: Number(r.screenshot_count ?? 0),
      annotationCount: Number(r.annotation_count ?? 0),
      notes: r.notes ? String(r.notes) : undefined
    }));
  }

  getSessionRow(sessionId: string): { summary: DiagnosticSessionSummary; metadata: ManagedDevice | null } | null {
    const r = this.db
      .prepare(`SELECT * FROM diagnostic_sessions WHERE id = ?`)
      .get(sessionId) as Record<string, unknown> | undefined;
    if (!r) return null;

    let metadata: ManagedDevice | null = null;
    if (r.device_metadata_json) {
      try {
        metadata = JSON.parse(String(r.device_metadata_json)) as ManagedDevice;
      } catch {
        metadata = null;
      }
    }

    return {
      summary: {
        id: String(r.id),
        name: String(r.name),
        status: String(r.status) as DiagnosticSessionSummary['status'],
        startedAt: String(r.started_at),
        endedAt: r.ended_at ? String(r.ended_at) : undefined,
        deviceId: String(r.device_id),
        deviceSerial: String(r.device_serial),
        deviceName: String(r.device_name),
        logFilePath: String(r.log_file_path),
        logCount: Number(r.log_count ?? 0),
        eventCount: Number(r.event_count ?? 0),
        crashCount: Number(r.crash_count ?? 0),
        screenshotCount: Number(r.screenshot_count ?? 0),
        annotationCount: Number(r.annotation_count ?? 0),
        notes: r.notes ? String(r.notes) : undefined
      },
      metadata
    };
  }

  deleteSession(sessionId: string): void {
    this.db.prepare(`DELETE FROM diagnostic_sessions WHERE id = ?`).run(sessionId);
  }

  insertDetectedEvent(ev: DetectedDiagnosticEvent): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO detected_events
        (id, session_id, timestamp, device_id, category, severity, title, rule_id, rule_name, explanation, source_entry_id, source_entry_json, related_entries_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ev.id,
        ev.sessionId ?? null,
        ev.timestamp,
        ev.deviceId,
        ev.category,
        ev.severity,
        ev.title,
        ev.ruleId,
        ev.ruleName,
        ev.explanation,
        ev.sourceEntryId,
        JSON.stringify(ev.sourceLogEntry),
        JSON.stringify(ev.relatedLogEntries)
      );
  }

  listDetectedEvents(sessionId?: string, limit = 1000): DetectedDiagnosticEvent[] {
    const rows = (
      sessionId
        ? this.db
            .prepare(`SELECT * FROM detected_events WHERE session_id = ? ORDER BY rowid DESC LIMIT ?`)
            .all(sessionId, limit)
        : this.db.prepare(`SELECT * FROM detected_events ORDER BY rowid DESC LIMIT ?`).all(limit)
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      sessionId: r.session_id ? String(r.session_id) : undefined,
      timestamp: String(r.timestamp),
      deviceId: String(r.device_id),
      category: String(r.category) as DetectedDiagnosticEvent['category'],
      severity: String(r.severity) as DetectedDiagnosticEvent['severity'],
      title: String(r.title),
      ruleId: String(r.rule_id),
      ruleName: String(r.rule_name),
      explanation: String(r.explanation),
      sourceEntryId: String(r.source_entry_id),
      sourceLogEntry: JSON.parse(String(r.source_entry_json)) as DiagnosticLogEntry,
      relatedLogEntries: JSON.parse(String(r.related_entries_json)) as DiagnosticLogEntry[]
    }));
  }

  upsertCrashRecord(rec: CrashAnrRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO crash_records
        (id, session_id, signature, kind, package_name, process_name, signal_or_exception, summary, stack_trace, first_timestamp, last_timestamp, occurrence_count, device_id, sample_entry_id, source_file)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.sessionId ?? null,
        rec.signature,
        rec.kind,
        rec.packageName,
        rec.processName,
        rec.signalOrException,
        rec.summary,
        rec.stackTrace,
        rec.firstTimestamp,
        rec.lastTimestamp,
        rec.occurrenceCount,
        rec.deviceId,
        rec.sampleEntryId ?? null,
        rec.sourceFile ?? null
      );
  }

  listCrashRecords(sessionId?: string): CrashAnrRecord[] {
    const rows = (
      sessionId
        ? this.db.prepare(`SELECT * FROM crash_records WHERE session_id = ? ORDER BY last_timestamp DESC`).all(sessionId)
        : this.db.prepare(`SELECT * FROM crash_records ORDER BY last_timestamp DESC`).all()
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      sessionId: r.session_id ? String(r.session_id) : undefined,
      signature: String(r.signature),
      kind: String(r.kind) as CrashAnrRecord['kind'],
      packageName: r.package_name ? String(r.package_name) : null,
      processName: r.process_name ? String(r.process_name) : null,
      signalOrException: String(r.signal_or_exception),
      summary: String(r.summary),
      stackTrace: String(r.stack_trace),
      firstTimestamp: String(r.first_timestamp),
      lastTimestamp: String(r.last_timestamp),
      occurrenceCount: Number(r.occurrence_count ?? 1),
      deviceId: String(r.device_id),
      sampleEntryId: r.sample_entry_id ? String(r.sample_entry_id) : undefined,
      sourceFile: r.source_file ? String(r.source_file) : undefined
    }));
  }

  insertAnnotation(ann: DiagnosticAnnotation): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO timeline_annotations
        (id, session_id, timestamp, device_id, title, note, bookmarked, linked_event_id, linked_log_id, artifact_path)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ann.id,
        ann.sessionId,
        ann.timestamp,
        ann.deviceId ?? null,
        ann.title,
        ann.note,
        ann.bookmarked ? 1 : 0,
        ann.linkedEventId ?? null,
        ann.linkedLogId ?? null,
        ann.artifactPath ?? null
      );
  }

  listAnnotations(sessionId?: string): DiagnosticAnnotation[] {
    const rows = (
      sessionId
        ? this.db.prepare(`SELECT * FROM timeline_annotations WHERE session_id = ? ORDER BY timestamp ASC`).all(sessionId)
        : this.db.prepare(`SELECT * FROM timeline_annotations ORDER BY timestamp ASC`).all()
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      timestamp: String(r.timestamp),
      deviceId: r.device_id ? String(r.device_id) : undefined,
      title: String(r.title),
      note: String(r.note),
      bookmarked: Number(r.bookmarked) === 1,
      linkedEventId: r.linked_event_id ? String(r.linked_event_id) : undefined,
      linkedLogId: r.linked_log_id ? String(r.linked_log_id) : undefined,
      artifactPath: r.artifact_path ? String(r.artifact_path) : undefined
    }));
  }

  toggleAnnotationBookmark(annotationId: string): boolean {
    const row = this.db
      .prepare(`SELECT bookmarked FROM timeline_annotations WHERE id = ?`)
      .get(annotationId) as { bookmarked: number } | undefined;
    if (!row) return false;
    const next = row.bookmarked === 1 ? 0 : 1;
    this.db.prepare(`UPDATE timeline_annotations SET bookmarked = ? WHERE id = ?`).run(next, annotationId);
    return next === 1;
  }

  insertScreenshot(item: { id: string; sessionId: string; timestamp: string; filePath: string; caption: string }): void {
    this.db
      .prepare(`INSERT INTO session_screenshots (id, session_id, timestamp, file_path, caption) VALUES (?, ?, ?, ?, ?)`)
      .run(item.id, item.sessionId, item.timestamp, item.filePath, item.caption);
  }

  listScreenshots(sessionId: string): Array<{ id: string; timestamp: string; filePath: string; caption: string }> {
    const rows = this.db
      .prepare(`SELECT id, timestamp, file_path, caption FROM session_screenshots WHERE session_id = ? ORDER BY timestamp ASC`)
      .all(sessionId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      timestamp: String(r.timestamp),
      filePath: String(r.file_path),
      caption: String(r.caption)
    }));
  }

  listFilters(): LogFilterConfig[] {
    const rows = this.db
      .prepare(`SELECT config_json FROM saved_log_filters ORDER BY created_at DESC`)
      .all() as Array<{ config_json: string }>;
    return rows.map((r) => JSON.parse(r.config_json) as LogFilterConfig);
  }

  saveFilter(filter: LogFilterConfig): LogFilterConfig[] {
    this.db
      .prepare(`INSERT OR REPLACE INTO saved_log_filters (id, name, config_json, created_at) VALUES (?, ?, ?, ?)`)
      .run(filter.id, filter.name, JSON.stringify(filter), new Date().toISOString());
    return this.listFilters();
  }

  deleteFilter(filterId: string): LogFilterConfig[] {
    this.db.prepare(`DELETE FROM saved_log_filters WHERE id = ?`).run(filterId);
    return this.listFilters();
  }

  listCustomEventRules(): EventDetectionRule[] {
    const rows = this.db
      .prepare(`SELECT config_json FROM custom_event_rules`)
      .all() as Array<{ config_json: string }>;
    return rows.map((r) => JSON.parse(r.config_json) as EventDetectionRule);
  }

  saveCustomEventRule(rule: EventDetectionRule): void {
    this.db
      .prepare(`INSERT OR REPLACE INTO custom_event_rules (id, config_json) VALUES (?, ?)`)
      .run(rule.id, JSON.stringify(rule));
  }

  deleteCustomEventRule(ruleId: string): void {
    this.db.prepare(`DELETE FROM custom_event_rules WHERE id = ?`).run(ruleId);
  }

  getSettings(): DiagnosticSettingsConfig {
    const row = this.db
      .prepare(`SELECT value_json FROM diagnostic_settings WHERE key = 'settings'`)
      .get() as { value_json: string } | undefined;
    if (!row) return { ...DEFAULT_DIAGNOSTIC_SETTINGS };
    try {
      return { ...DEFAULT_DIAGNOSTIC_SETTINGS, ...(JSON.parse(row.value_json) as Partial<DiagnosticSettingsConfig>) };
    } catch {
      return { ...DEFAULT_DIAGNOSTIC_SETTINGS };
    }
  }

  updateSettings(patch: Partial<DiagnosticSettingsConfig>): DiagnosticSettingsConfig {
    const next = { ...this.getSettings(), ...patch };
    this.db
      .prepare(`INSERT OR REPLACE INTO diagnostic_settings (key, value_json) VALUES ('settings', ?)`)
      .run(JSON.stringify(next));
    return next;
  }
}
