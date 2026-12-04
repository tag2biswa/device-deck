import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ExecutionRunSummary,
  TestSuite,
  WorkflowDefinition,
  WorkflowExecutionState
} from '../../../shared/types/automation';
import { BUILTIN_SUITES, BUILTIN_WORKFLOWS } from './builtinWorkflows';

export class AutomationStorageService {
  private readonly db: DatabaseSync;
  readonly dbPath: string;

  constructor(dbPath = path.join(process.cwd(), 'data', 'autolab-automation.sqlite')) {
    this.dbPath = dbPath;
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.initSchema();
    this.seedDefaults();
    this.recoverInterruptedRuns();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS test_suites (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        suite_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        is_builtin INTEGER NOT NULL DEFAULT 0,
        definition_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (suite_id) REFERENCES test_suites(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS execution_runs (
        run_id TEXT PRIMARY KEY,
        suite_id TEXT NOT NULL,
        suite_name TEXT NOT NULL,
        workflow_id TEXT NOT NULL,
        workflow_name TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        passed_steps INTEGER NOT NULL DEFAULT 0,
        failed_steps INTEGER NOT NULL DEFAULT 0,
        total_steps INTEGER NOT NULL DEFAULT 0,
        retry_count INTEGER NOT NULL DEFAULT 0,
        failure_reason TEXT,
        artifacts_dir TEXT NOT NULL,
        report_json_path TEXT,
        details_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_runs_started ON execution_runs(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_runs_workflow ON execution_runs(workflow_id);
    `);
  }

  private seedDefaults(): void {
    const suiteCount = this.db.prepare(`SELECT COUNT(*) as c FROM test_suites`).get() as { c: number };
    if (suiteCount.c === 0) {
      for (const s of BUILTIN_SUITES) {
        this.saveSuite(s);
      }
    }
    for (const wf of BUILTIN_WORKFLOWS) {
      const existing = this.db.prepare(`SELECT id FROM workflows WHERE id = ?`).get(wf.id);
      if (!existing) {
        this.saveWorkflow(wf);
      }
    }
  }

  recoverInterruptedRuns(): number {
    const active = this.db
      .prepare(`SELECT run_id, details_json FROM execution_runs WHERE status IN ('RUNNING', 'WAITING', 'PAUSED')`)
      .all() as Array<{ run_id: string; details_json: string }>;

    if (active.length === 0) return 0;
    const now = new Date().toISOString();

    for (const row of active) {
      try {
        const detail = JSON.parse(row.details_json) as WorkflowExecutionState;
        detail.status = 'CANCELLED';
        detail.endedAt = now;
        detail.failureReason = 'Application exited before workflow completion (recovered on startup).';
        detail.activeManualIntervention = null;
        for (const st of detail.steps) {
          if (st.status === 'RUNNING' || st.status === 'WAITING' || st.status === 'PAUSED') {
            st.status = 'CANCELLED';
            st.message = 'Interrupted by application restart';
          }
        }
        this.saveExecutionRun(detail, undefined);
      } catch {
        this.db
          .prepare(`UPDATE execution_runs SET status = 'CANCELLED', ended_at = ? WHERE run_id = ?`)
          .run(now, row.run_id);
      }
    }
    return active.length;
  }

  close(): void {
    this.db.close();
  }

  listSuites(): TestSuite[] {
    const rows = this.db.prepare(`SELECT * FROM test_suites ORDER BY name ASC`).all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      tags: JSON.parse(String(r.tags_json)) as string[],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    }));
  }

  saveSuite(suite: TestSuite): TestSuite[] {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO test_suites (id, name, description, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        suite.id || `suite-${Date.now()}`,
        suite.name.trim() || 'Untitled Suite',
        suite.description ?? '',
        JSON.stringify(suite.tags ?? []),
        suite.createdAt || now,
        now
      );
    return this.listSuites();
  }

  deleteSuite(suiteId: string): void {
    this.db.prepare(`DELETE FROM test_suites WHERE id = ?`).run(suiteId);
  }

  listWorkflows(suiteId?: string, query?: string): WorkflowDefinition[] {
    let sql = `SELECT definition_json FROM workflows`;
    const params: string[] = [];
    const clauses: string[] = [];

    if (suiteId && suiteId !== 'ALL') {
      clauses.push(`suite_id = ?`);
      params.push(suiteId);
    }
    if (query?.trim()) {
      clauses.push(`(name LIKE ? OR description LIKE ? OR tags_json LIKE ? OR category LIKE ?)`);
      const q = `%${query.trim()}%`;
      params.push(q, q, q, q);
    }
    if (clauses.length > 0) {
      sql += ` WHERE ${clauses.join(' AND ')}`;
    }
    sql += ` ORDER BY is_builtin DESC, updated_at DESC`;

    const rows = this.db.prepare(sql).all(...params) as Array<{ definition_json: string }>;
    return rows.map((r) => JSON.parse(r.definition_json) as WorkflowDefinition);
  }

  getWorkflow(workflowId: string): WorkflowDefinition | null {
    const row = this.db
      .prepare(`SELECT definition_json FROM workflows WHERE id = ?`)
      .get(workflowId) as { definition_json: string } | undefined;
    return row ? (JSON.parse(row.definition_json) as WorkflowDefinition) : null;
  }

  saveWorkflow(wf: WorkflowDefinition): WorkflowDefinition {
    const now = new Date().toISOString();
    const clean: WorkflowDefinition = {
      ...wf,
      schemaVersion: '1.0',
      updatedAt: now,
      createdAt: wf.createdAt ?? now
    };
    this.db
      .prepare(
        `INSERT OR REPLACE INTO workflows
        (id, suite_id, name, description, category, tags_json, is_builtin, definition_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        clean.id,
        clean.suiteId,
        clean.name,
        clean.description ?? '',
        clean.category ?? 'General',
        JSON.stringify(clean.tags ?? []),
        clean.isBuiltin ? 1 : 0,
        JSON.stringify(clean),
        now
      );
    return clean;
  }

  duplicateWorkflow(workflowId: string): WorkflowDefinition {
    const orig = this.getWorkflow(workflowId);
    if (!orig) throw new Error(`Workflow not found: ${workflowId}`);
    const copy: WorkflowDefinition = {
      ...structuredClone(orig),
      id: `wf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${orig.name} (Copy)`,
      isBuiltin: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    return this.saveWorkflow(copy);
  }

  deleteWorkflow(workflowId: string): void {
    this.db.prepare(`DELETE FROM workflows WHERE id = ?`).run(workflowId);
  }

  saveExecutionRun(state: WorkflowExecutionState, reportPath?: string): void {
    const passedSteps = state.steps.filter((s) => s.status === 'PASSED').length;
    const failedSteps = state.steps.filter((s) => ['FAILED', 'TIMED_OUT', 'CANCELLED'].includes(s.status)).length;
    const summaryDetail = {
      ...state,
      // Keep bulky step outputs trimmed in SQLite; full JSON is saved to execution-report.json outside DB
      steps: state.steps.map((s) => ({ ...s, output: undefined }))
    };

    this.db
      .prepare(
        `INSERT OR REPLACE INTO execution_runs
        (run_id, suite_id, suite_name, workflow_id, workflow_name, status, started_at, ended_at, duration_ms, passed_steps, failed_steps, total_steps, retry_count, failure_reason, artifacts_dir, report_json_path, details_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        state.runId,
        state.suiteId,
        state.suiteName,
        state.workflowId,
        state.workflowName,
        state.status,
        state.startedAt,
        state.endedAt ?? null,
        state.durationMs,
        passedSteps,
        failedSteps,
        state.totalSteps,
        state.retryCount,
        state.failureReason ?? null,
        state.artifactsDir,
        reportPath ?? null,
        JSON.stringify(summaryDetail)
      );
  }

  listExecutionRuns(workflowId?: string): ExecutionRunSummary[] {
    const rows = (
      workflowId
        ? this.db
            .prepare(`SELECT * FROM execution_runs WHERE workflow_id = ? ORDER BY started_at DESC LIMIT 200`)
            .all(workflowId)
        : this.db.prepare(`SELECT * FROM execution_runs ORDER BY started_at DESC LIMIT 200`).all()
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      runId: String(r.run_id),
      suiteId: String(r.suite_id),
      suiteName: String(r.suite_name),
      workflowId: String(r.workflow_id),
      workflowName: String(r.workflow_name),
      status: String(r.status) as ExecutionRunSummary['status'],
      startedAt: String(r.started_at),
      endedAt: r.ended_at ? String(r.ended_at) : undefined,
      durationMs: Number(r.duration_ms ?? 0),
      passedSteps: Number(r.passed_steps ?? 0),
      failedSteps: Number(r.failed_steps ?? 0),
      totalSteps: Number(r.total_steps ?? 0),
      retryCount: Number(r.retry_count ?? 0),
      failureReason: r.failure_reason ? String(r.failure_reason) : undefined,
      artifactsDir: String(r.artifacts_dir),
      reportJsonPath: r.report_json_path ? String(r.report_json_path) : undefined
    }));
  }

  getExecutionDetail(runId: string): WorkflowExecutionState | null {
    const row = this.db
      .prepare(`SELECT details_json, report_json_path FROM execution_runs WHERE run_id = ?`)
      .get(runId) as { details_json: string; report_json_path: string | null } | undefined;
    if (!row) return null;
    if (row.report_json_path && fs.existsSync(row.report_json_path)) {
      try {
        return JSON.parse(fs.readFileSync(row.report_json_path, 'utf8')) as WorkflowExecutionState;
      } catch {
        // fallback to DB summary
      }
    }
    return JSON.parse(row.details_json) as WorkflowExecutionState;
  }

  deleteExecutionRun(runId: string): void {
    this.db.prepare(`DELETE FROM execution_runs WHERE run_id = ?`).run(runId);
  }
}
