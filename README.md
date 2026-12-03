# AutoLab Workbench

**Automotive Dual-Device Automation & Debugging Workbench** for **Android Automotive / IVI Head Units** and **Apple iPhone / CarPlay** testing.

> **One screen. Two devices. One automation workflow.**

---

## Phase 1 Foundation Features

- **Electron + React + TypeScript + Tailwind CSS Desktop Architecture**:
  - **Main Process (`src/main/`)**: Async ADB/iOS/scrcpy execution, `DeviceRegistry` connection/disconnection monitoring, and structured logging.
  - **Preload Bridge (`src/preload/`)**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strictly typed `window.autolab` IPC bridge.
  - **Renderer (`src/renderer/`)**: UI-only React 19 + Tailwind CSS v4 workbench with 9 navigation sections (`Dashboard`, `Device Workspace`, `Device Manager`, `File Explorer` [P2], `Application Manager` [P2], `Logcat & Diagnostics`, `Automation Studio` [P5], `Test Reports` [P6], `Settings`).
- **Android Connectivity Foundation**: Dynamic `adb` discovery (no hardcoded paths), `adb version` check, USB & Wi-Fi device discovery (`serial`, `model`, `osVersion`, `sdkVersion`, `buildFingerprint`, `resolution`), Wi-Fi connect/disconnect, connection/disconnection monitoring, and on-demand real ADB PNG screenshot capture.
- **iOS Integration Foundation**: Honest detection of `libimobiledevice` (`idevice_id`, `ideviceinfo`, `idevicepair`, `idevicescreenshot`, `idevicesyslog`) and Xcode tools (`xcrun`, `simctl`, `devicectl`), explicit unsupported capability reporting, and zero fake iPhone mirroring.

---

## Documentation

- [Environment Analysis](docs/ENVIRONMENT_ANALYSIS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [iOS Integration & CarPlay Feasibility Analysis](docs/IOS_INTEGRATION_ANALYSIS.md)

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
