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

---

## Documentation

- [Environment Analysis](docs/ENVIRONMENT_ANALYSIS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [iOS Integration & CarPlay Feasibility Analysis](docs/IOS_INTEGRATION_ANALYSIS.md)
- [Android Integration](docs/ANDROID_INTEGRATION.md)
- [ADB Setup Guide](docs/ADB_SETUP.md)
- [scrcpy Setup Guide](docs/SCRCPY_SETUP.md)
- [Phase 2 Test Results](docs/TEST_RESULTS.md)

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
