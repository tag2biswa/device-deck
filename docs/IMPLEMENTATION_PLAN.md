# AutoLab Workbench — Phased Implementation Plan

## Phase 1: Architecture & Desktop Foundation (Current)
- [x] Inspect workstation environment (`docs/ENVIRONMENT_ANALYSIS.md`)
- [x] Finalize Electron + React + TypeScript + Tailwind architecture (`docs/ARCHITECTURE.md`)
- [x] Document iOS/CarPlay feasibility and restrictions (`docs/IOS_INTEGRATION_ANALYSIS.md`)
- [ ] Configure strict TypeScript (`tsconfig.json`, `tsconfig.main.json`), Vite + Tailwind CSS, and ESLint
- [ ] Implement `src/shared` typed domain models, IPC channel contracts, and service interfaces (`AndroidDeviceService`, `IOSDeviceService`, `DeviceManagerService`, `ScreenCaptureService`, `FileTransferService`, `LogCollectionService`)
- [ ] Implement `src/main` services: dynamic `adb` discovery & version check, safe async process runner, real USB/Wi-Fi Android device discovery + hot-plug polling, iOS tool detection + capability reporting, structured logger
- [ ] Implement secure `src/preload` (`contextIsolation: true`, `nodeIntegration: false`) and Electron lifecycle
- [ ] Implement `src/renderer` 9-section engineering UI (Dashboard, Dual-Device Workspace, Device Manager, Diagnostics, plus clean Phase 2 placeholders for File Explorer, App Manager, Automation Studio, Test Reports, Settings)
- [ ] Add unit tests for parsers, device registry, and ADB/iOS capability detection; verify ESLint, TypeScript, production build, and live Electron launch

## Phase 2: Android Head Unit Deep Integration
- Integrate `scrcpy` sidecar (H.264 stream / low-latency window, resolution & bitrate controls, recording) with ADB screencap fallback
- Full mouse/keyboard touch, swipe, keyevent, and text injection from the Android HU panel
- Graphical File Explorer (browse, drag-and-drop push, pull, mkdir, delete, rename, transfer queue)
- Application Manager (package list with version metadata, APK install/update, launch, force-stop, clear data, pull APK, uninstall)
- Live Logcat streaming with automotive presets, regex/PID/package/tag filtering, and export

## Phase 3: iPhone & CarPlay Integration
- Physical iPhone USB discovery via `libimobiledevice` (`idevice_id`, `ideviceinfo`, `idevicepair` trust/pairing)
- Supported screenshot path (`idevicescreenshot` / WebDriverAgent `/screenshot` / `simctl`)
- Live iOS syslog (`idevicesyslog`)
- Optional WebDriverAgent / Appium XCUITest bridge for supported UI automation

## Phase 4: Dual-Device Sync & Unified Diagnostics
- Resizable, swappable side-by-side workspace with synchronized dual-screen capture
- Unified timestamp-correlated Android + iPhone + bench lifecycle log timeline
- Bluetooth bond & profile state diagnostics (`dumpsys bluetooth_manager`)

## Phase 5: Automation Studio & Cross-Device Workflow Engine
- Visual drag/reorder workflow builder (sequential, parallel, conditional, retries, timeouts, assertions, variables)
- Built-in HU ↔ iPhone Bluetooth Pairing scenario with interactive Manual Intervention Gates

## Phase 6: SQLite Persistence & HTML/JSON Test Reporting
- Enable local `node:sqlite` storage for test runs, step artifacts, custom log filters, and settings
- Exportable self-contained HTML & JSON test execution reports
