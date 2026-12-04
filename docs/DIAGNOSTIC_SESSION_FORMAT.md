# AutoLab Workbench — Diagnostic Session & Storage Format

## 1. Storage Layout

- **SQLite Database:** `data/autolab-diagnostics.sqlite` (WAL mode, managed by `node:sqlite` `DatabaseSync`)
- **Per-Session Artifact Folder:** `data/diagnostic-sessions/<sessionId>/`
  - `logcat.ndjson` — newline-delimited JSON objects (`DiagnosticLogEntry`) appended incrementally per logcat flush, capped by `maxLogFileSizeMb`
  - `screenshots/shot-<ts>.png` — PNG screenshots attached during the session

## 2. SQLite Schema (`DiagnosticStorageService`)

| Table | Purpose |
|---|---|
| `diagnostic_sessions` | Session ID, name, status (`recording` / `paused` / `stopped` / `recovered`), start/end ISO timestamps, device metadata JSON, artifact path, counters (`log_count`, `event_count`, `crash_count`, `screenshot_count`, `annotation_count`), notes |
| `detected_events` | Foreign-key indexed (`session_id`) rule matches storing rule metadata, heuristic explanation, source `DiagnosticLogEntry` JSON, and context window (`related_entries_json`) |
| `crash_records` | Deduplicated crash/ANR/tombstone signatures (`signature`), kind, package/process, signal/exception, stack trace, `first_timestamp`, `last_timestamp`, `occurrence_count` |
| `timeline_annotations` | User notes, bookmarks (`bookmarked`), device connect/disconnect lifecycle records, and linked log/event IDs |
| `session_screenshots` | Timestamped references to session PNG files |
| `saved_log_filters` | User-saved compound search/regex/PID/TID/tag/buffer filter presets |
| `custom_event_rules` | User-defined Event Detection rules |
| `diagnostic_settings` | Persisted engine config (`maxMemoryLogs`, `carplayCustomTags`, `defaultBuffers`, retention, etc.) |

## 3. Exported Bundle Directory Structure

`DiagnosticSessionService.exportSessionBundleToDirectory()` produces a portable directory:

```text
autolab-<sessionId>/
  ├── session-bundle.json   # Full metadata, summary counts, events, crashes, annotations, screenshot manifest
  ├── logcat.log            # Human-readable raw logcat lines
  ├── logcat.ndjson         # Structured NDJSON log entries for programmatic replay/comparison
  └── screenshots/          # Copied PNG captures attached to the session
```
