# AutoLab Workbench — Feature Status Matrix

Last Updated: 2026-12-04

## Phase 1: Architecture & Desktop Foundation — COMPLETE
- [x] Electron + React 19 + TypeScript + Tailwind CSS desktop shell (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- [x] Dynamic ADB detection, USB & Wi-Fi discovery, device capability reporting
- [x] iOS toolchain capability probe (`libimobiledevice`, `xcrun`) with honest non-simulated fallback
- [x] `DeviceRegistry` arrival/departure monitoring & `StructuredLogger`

## Phase 2: Android Head Unit Deep Integration — COMPLETE
- [x] ADB Device Manager (USB/Wi-Fi pair, connect, disconnect, reconnect, server restart, copy serial)
- [x] Embedded `scrcpy 5.0.1` H.264 WebCodecs `<canvas>` live mirroring, input injection, PNG screenshots, MP4 recording
- [x] Dual-panel File Explorer (Local PC ↔ Android HU, `/sdcard/` symlink dereference, quoted remote paths, overwrite guard, cancel, history)
- [x] Application Manager (User/System/All packages, single/split APK install, launch, force-stop, clear-data, extract, uninstall)
- [x] Device Hardware Diagnostics & Safe ADB Command Console

## Phase 3: Advanced Diagnostics & Unified Log Analyzer — COMPLETE
- [x] Multi-buffer Logcat engine (`main`, `system`, `events`, `crash`, `radio`, `kernel`) with bounded memory ring
- [x] Compound filtering (keyword, regex, case-sensitivity, PID, TID, package, tag, min priority, time range, buffer) & SQLite filter presets
- [x] Virtualized log viewport (`LiveLogAnalyzerTab`) capable of 15,000+ lines smoothly
- [x] Automotive Log Profiles (Bluetooth, configurable OEM CarPlay, Android Auto, Automotive Framework, System Diagnostics)
- [x] Configurable Event Detection Engine (14 builtin rules + SQLite custom rules + heuristic explanations)
- [x] Crash & ANR Analyzer (Java crashes, ANRs, native crashes, tombstone importer + safe `/data/tombstones` pull)
- [x] Unified Diagnostic Timeline (events, crashes, device lifecycle, screenshots, annotations, bookmarks, jump-to-log)
- [x] SQLite (`node:sqlite`) + NDJSON Diagnostic Session Recording, Crash Recovery & Portable Bundle Export
- [x] Session & External Log Comparison Tool (priority/event/keyword deltas, new/missing errors, non-causation notice)
- [x] Diagnostic Settings Panel (memory caps, artifact size limits, retention, default buffers, CarPlay OEM tags)

## Phase 4: iPhone & Apple CarPlay Integration — CODE COMPLETE (Pending Physical iPhone / MFi CarPlay Hardware Verification)
- [x] Technical feasibility classification (`docs/IOS_CARPLAY_FEASIBILITY.md`)
- [x] `IOSDeviceService` multi-device USB/Wi-Fi discovery, metadata, trust validation & interactive pairing helper (`idevicepair`)
- [x] `IOSDiagnosticsService` live `idevicesyslog` streaming (`ios:<udid>` provenance) & `idevicecrashreport` extraction
- [x] `IOSScreenService` static PNG screenshot path (WDA / `idevicescreenshot` + DDI / `simctl`) separated from unsupported USB live mirroring
- [x] `CarPlayService` 9-state lifecycle state machine (`observed` vs `inferred` evidence, USB/Wireless transport, custom OEM tags)
- [x] Dual-Device Workspace upgraded with 3 independent connection pills (`HU ADB`, `iPhone USB`, `CarPlay`)
- [x] `IphoneCarPlayPage` (iPhone Manager, CarPlay Monitor, Scenarios A–D runner, iOS Automation Foundation via WDA/Appium, Syslog & Crashes)
- [x] `IOSAutomationService` with strict scope separation (`iphone-ui` vs unsupported `carplay-ui` vs `hu-carplay-display`)

## Phase 5: Cross-Device Automation Engine — COMPLETE (Android HU E2E Verified; Full Dual-Device Pending iPhone)
- [x] Standalone Main-Process `AutomationEngine` + `ActionRegistry` (50+ typed actions) + `DeviceActionDispatcher` (delegating strictly via device adapters)
- [x] `WorkflowParser` versioned JSON schema (`1.0`, `0.9` migration, unique step IDs, script/eval rejection)
- [x] Sequential, Parallel (`parallelGroup`), Conditional (`ConditionEvaluator`), Retry (`RetryManager`), Timeout (`TimeoutManager`), Variables & Manual Intervention (`ManualInterventionService`) execution modes
- [x] 14-type `AssertionEngine` ensuring unavailable checks never report as passing
- [x] Built-in HU ↔ iPhone Bluetooth Pairing (`wf-builtin-bt-pairing`), CarPlay Scenarios A–D templates, and HU Smoke workflow (`wf-builtin-hu-smoke`)
- [x] Visual **Automation Studio** (Suites/Test Cases CRUD, Search, Drag-and-Drop reordering, Action Palette, Step/Assertion/Variable editor, JSON Import/Export, Live Execution Monitor surviving tab switches, and SQLite Execution History + artifact folders)

## Remaining Future Phases (Not Started)
- [ ] **Phase 6**: Unified HTML / JSON Test Execution Reports & Summary Dashboards
