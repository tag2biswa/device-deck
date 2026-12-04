# AutoLab Workbench — Phase 3 Diagnostics Architecture

## 1. Overview

Phase 3 extends AutoLab Workbench's Phase 1/2 Electron architecture with an integrated diagnostics pipeline centered in the Main Process (`src/main/services/diagnostics/`) and exposed safely to the Renderer (`src/renderer/features/logcat/`) via typed IPC.

```text
adb logcat -b main,system,events,crash -v threadtime
   │
   ▼
AndroidLogcatService (100ms batched flush, bounded memory ring, buffer attribution)
   ├─► IPC push: EVENT_LOGCAT_BATCH ──► LiveLogAnalyzerTab (virtualized 26px row viewport)
   └─► DiagnosticSessionService.recordLogBatch()
         ├──► EventDetectionEngine (14 builtin rules + custom rules) ──► SQLite (detected_events)
         ├──► CrashAnrAnalyzer (Java, ANR, Native, Tombstone grouping) ──► SQLite (crash_records)
         └──► NDJSON Artifact Writer (fs.appendFileSync -> logcat.ndjson, bounded by MB limit)

DeviceRegistry ('lifecycle') ──► DiagnosticSessionService.recordDeviceLifecycle() ──► SQLite (timeline_annotations)
```

## 2. Core Design Choices

1. **Single Logcat Ingestion Path**: Extends `AndroidLogcatService` rather than spawning duplicate `adb logcat` readers. Tracks `--------- beginning of <buffer>` markers so each parsed `DiagnosticLogEntry` retains its buffer origin (`main`, `system`, `events`, `crash`, `radio`, `kernel`).
2. **Bounded Memory & Virtualized Rendering**: Main process keeps up to `maxMemoryLogs` (default `15,000`, configurable `1,000–100,000`). The UI `LiveLogAnalyzerTab` renders only visible `26px` rows inside the scroll viewport (`±8` overscan) so high-volume bursts remain responsive.
3. **Hybrid SQLite + NDJSON Persistence**: Built on Node/Electron native `node:sqlite` (`DatabaseSync` with WAL mode). Session metadata, events, crashes, annotations, screenshots, filters, rules, and settings live in `data/autolab-diagnostics.sqlite`, while raw log lines stream incrementally to `data/diagnostic-sessions/<sessionId>/logcat.ndjson`.
4. **Honest Inference Boundaries**:
   - Event detection rules label matches explicitly as heuristic log-pattern inferences (not deterministic causal proof).
   - Session comparison explicitly notes that temporal or error-count differences reflect correlation, not root-cause causation.
   - Tombstone retrieval handles permission-restricted production builds (`/data/tombstones` inaccessible) cleanly and provides local tombstone import.
5. **Interrupted Session Recovery**: On boot, `DiagnosticStorageService.recoverInterruptedSessions()` transitions leftover `recording`/`paused` sessions to `recovered` and reconciles line counts from their NDJSON files.
