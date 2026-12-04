# AutoLab Workbench — Phase 5 Cross-Device Automation Architecture

## 1. Overview

The Automation Engine (`src/main/services/automation/`) executes multi-device test workflows completely inside the Electron Main Process—independent of the React UI—and delegates all hardware operations exclusively through existing device service adapters (`DeviceRegistry`, `AndroidDeviceManager`, `AndroidScreenService`, `AndroidFileService`, `AndroidAppService`, `AndroidLogcatService`, `AndroidDiagnosticsService`, `IOSDeviceService`, `IOSScreenService`, `IOSDiagnosticsService`, `IOSAutomationService`, `CarPlayService`, `DiagnosticSessionService`). The engine never invokes `adb` or `idevice_*` directly.

```text
WorkflowDefinition (v1.0 JSON)
  │
  ▼
WorkflowParser ──► validates schemaVersion, unique IDs, registered actions (no eval/scripts)
  │
  ▼
AutomationEngine (async background runner, per-device locking)
  ├── VariableManager       (template interpolation {{var}} + saveOutputAs bindings)
  ├── ConditionEvaluator    (declarative checks: deviceOnline, btEnabled, btBonded, carplayState, vars)
  ├── RetryManager          (transient failure retries + retryDelayMs)
  ├── TimeoutManager        (AbortController per-step & workflow-wide timeouts)
  ├── ManualInterventionSvc (pauses run as WAITING, surfaces instruction, awaits Confirm/Reject)
  ├── DeviceActionDispatcher──► Existing Android / iOS / CarPlay / Diagnostics Adapters
  ├── AssertionEngine       (evaluates 14 assertion types; unavailable never treated as PASS)
  ├── EvidenceCollector     (writes PNG screenshots, logs, BT/CarPlay state, report.json to disk)
  └── AutomationStorageSvc  (node:sqlite WAL for suites, workflows, run summaries, startup recovery)
```

## 2. Concurrency, State Survival & Safety Guarantees

- **UI Independence & Navigation Survival**: `AutomationEngine` emits `EVENT_EXECUTION_UPDATED` IPC broadcasts and returns the current run via `GET_ACTIVE_EXECUTION`, so switching tabs (`Device Workspace`, `Logcat`, etc.) never interrupts execution or dismisses manual intervention gates.
- **Per-Device Locking**: Target devices (`android:<serial>`, `ios:<udid>`) are locked for active workflow runs to avoid conflicting ADB/iOS operations.
- **Startup Crash Recovery**: `AutomationStorageService.recoverInterruptedRuns()` marks leftover `RUNNING`/`WAITING`/`PAUSED` executions as `CANCELLED` on boot.
- **Destructive Command Confirmation**: Unconfirmed destructive shell operations trigger `ManualInterventionService` before execution.
