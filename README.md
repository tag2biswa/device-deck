# AutoLab Workbench

**Automotive Dual-Device Automation & Debugging Workbench** for **Android Automotive / IVI Head Units** and **Apple iPhone / CarPlay** testing.

> **One screen. Two devices. One automation workflow.**

---

## Phase 1 Foundation Features

- **Electron + React + TypeScript + Tailwind CSS Desktop Architecture**:
  - **Main Process (`src/main/`)**: Async ADB/iOS/scrcpy execution, `DeviceRegistry` connection/disconnection monitoring, and structured logging.
  - **Preload Bridge (`src/preload/`)**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strictly typed `window.autolab` IPC bridge.
  - **Renderer (`src/renderer/`)**: UI-only React 19 + Tailwind CSS v4 workbench with 9 navigation sections (`Dashboard`, `Device Workspace`, `Device Manager`, `File Explorer`, `Application Manager`, `Logcat & Diagnostics`, `Automation Studio` [P5], `Test Reports` [P6], `Settings`).
- **Android Connectivity Foundation**: Dynamic `adb` discovery (no hardcoded paths), `adb version` check, USB & Wi-Fi device discovery (`serial`, `model`, `osVersion`, `sdkVersion`, `buildFingerprint`, `resolution`), Wi-Fi connect/disconnect, connection/disconnection monitoring, and on-demand real ADB PNG screenshot capture.
- **iOS Integration Foundation**: Honest detection of `libimobiledevice` (`idevice_id`, `ideviceinfo`, `idevicepair`, `idevicescreenshot`, `idevicesyslog`) and Xcode tools (`xcrun`, `simctl`, `devicectl`), explicit unsupported capability reporting, and zero fake iPhone mirroring.

## Phase 2: Android Head Unit Integration Features

- **ADB Device Manager**: ADB version check, server restart, multi-device USB + TCP/IP discovery, Wi-Fi pairing/connection/disconnect/reconnect, serial copy, and disconnect preservation with reconnect banner.
- **Embedded Live Android Mirroring**: Embedded `scrcpy` H.264 stream rendered inside an Electron `<canvas>` via WebCodecs `VideoDecoder`, configurable resolution/bitrate/FPS, PNG screenshot + Save As, MP4 screen recording, fullscreen modal, touch tap/swipe/long-press, scroll gestures, and keyboard input.
- **Dual-Panel Android File Explorer**: Side-by-side Local PC and Android HU filesystem browsing, upload/download, overwrite confirmation, transfer progress with cancellation, transfer history, mkdir, rename, confirmed delete, and drag-and-drop uploads.
- **APK & Application Manager**: List User/System/All packages, on-demand version inspection, single and split APK installation (`install-multiple`), update (`-r`), launch, force-stop, confirmed clear-data/uninstall, and APK extraction.
- **Logcat, Diagnostics & ADB Command Console**: Batched real-time `logcat -v threadtime` streaming with 14 automotive presets, regex/PID/tag/level filters, saved custom filters, raw view, export, device diagnostics snapshot, and tokenized ADB Command Console with chaining rejection and destructive command confirmation.

## Phase 3: Advanced Diagnostics & Unified Log Analyzer Features

- **Multi-Buffer Logcat Engine & Virtualized Analyzer**: Streams `main`, `system`, `events`, `crash`, `radio`, and `kernel` buffers with bounded memory retention, compound regex/case-sensitive/PID/TID/package/tag/priority/time filters, SQLite preset persistence, and virtualized 26px viewport rendering.
- **Automotive Profiles & Event Detection Engine**: Profiles for Bluetooth, CarPlay (configurable OEM tags), Android Auto, Automotive Framework (`CarService`, `VHAL`, HALs, Binder, SELinux), and System Diagnostics, plus 14 built-in + custom SQLite-persisted heuristic event rules.
- **Diagnostic Sessions, Timeline, Crash/ANR & Log Comparison**: SQLite (`node:sqlite`) + NDJSON session recording with crash recovery and portable bundle export, chronological timeline with annotations/bookmarks/jump-to-log, Java/ANR/Native/Tombstone crash analyzer, and side-by-side session/file log comparison.

---

## Documentation

- [Feature Status Matrix](FEATURE_STATUS.md)
- [Environment Analysis](docs/ENVIRONMENT_ANALYSIS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [iOS Integration & CarPlay Feasibility Analysis](docs/IOS_INTEGRATION_ANALYSIS.md)
- [Android Integration](docs/ANDROID_INTEGRATION.md)
- [ADB Setup Guide](docs/ADB_SETUP.md)
- [scrcpy Setup Guide](docs/SCRCPY_SETUP.md)
- [Phase 2 Test Results](docs/TEST_RESULTS.md)
- [Phase 3 Diagnostics Architecture](docs/DIAGNOSTICS_ARCHITECTURE.md)
- [Automotive Log Profiles & Event Rules](docs/AUTOMOTIVE_LOG_PROFILES.md)
- [Diagnostic Session & Storage Format](docs/DIAGNOSTIC_SESSION_FORMAT.md)
- [Phase 3 Test Results](docs/PHASE3_TEST_RESULTS.md)
- [Phase 4 iOS & CarPlay Feasibility](docs/IOS_CARPLAY_FEASIBILITY.md)
- [Phase 4 iOS Device Integration](docs/IOS_DEVICE_INTEGRATION.md)
- [Phase 4 CarPlay Architecture](docs/CARPLAY_ARCHITECTURE.md)
- [Phase 4 CarPlay Test Scenarios](docs/CARPLAY_TEST_SCENARIOS.md)
- [Phase 4 Test Results](docs/PHASE4_TEST_RESULTS.md)
- [Phase 5 Automation Architecture](docs/AUTOMATION_ARCHITECTURE.md)
- [Workflow JSON Schema v1.0](docs/WORKFLOW_SCHEMA.md)
- [Automation Action Catalog](docs/AUTOMATION_ACTION_CATALOG.md)
- [Bluetooth Pairing Automation](docs/BLUETOOTH_AUTOMATION.md)
- [CarPlay Automation Templates](docs/CARPLAY_AUTOMATION.md)
- [Phase 5 Test Results](docs/PHASE5_TEST_RESULTS.md)

---

## Setup, Build & Run

```bash
cd /Users/bmohanty/.gemini/antigravity/scratch/device-deck
npm install
npm run lint
npm run build
npm test
npm start
```

For hot-reload development:

```bash
npm run dev
```

### Optional Workstation Tools (macOS)

```bash
# Live Android HU mirroring & recording (Phase 2)
brew install scrcpy

# Physical iPhone USB discovery, pairing/trust, screenshots & syslog (Phase 3)
brew install libimobiledevice usbmuxd
```
