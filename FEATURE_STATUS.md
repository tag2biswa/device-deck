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
- [x] Dual-panel File Explorer (Local PC ↔ Android HU, symlink `/sdcard/` resolution, quoted remote paths, overwrite guard, cancel, history)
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

## Remaining Future Phases (Not Started)
- [ ] **Phase 4 / iPhone & CarPlay Companion Deepening**: Physical iPhone live syslog (`idevicesyslog`), screenshots, and dual-device synced capture
- [ ] **Phase 5**: Cross-device Automation Studio & Manual Intervention Gates
- [ ] **Phase 6**: Unified HTML / JSON Test Execution Reports
