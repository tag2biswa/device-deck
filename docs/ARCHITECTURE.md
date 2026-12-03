# AutoLab Workbench — Architecture & Technical Design

> **Evolution Note:** AutoLab Workbench builds on the existing `DeviceDeck` baseline in this repository (`server/providers/android.js`, `server/providers/ios.js`, `server/utils/parsers.js`, and the React + Vite client), preserving all working ADB/iOS capabilities while introducing an Electron desktop shell, replaceable device adapters, SQLite persistence, a Dual-Device Workspace, Unified Diagnostics, Automation Studio, and HTML/JSON test reporting.

---

## 1. Workstation Audit & Current Environment

Observed on the development host (`macOS 13.7.8`, Node `v24.22.0`, npm `11.19.1`):

| Component | Status | Notes |
|---|---|---|
| Node.js (`node:sqlite` built-in) | Available (`v24.22.0`) | `DatabaseSync` available natively with zero native C++ addon builds |
| Android Platform Tools (`adb`) | Available | `/Users/bmohanty/Library/Android/sdk/platform-tools/adb` |
| Android Emulator (`emulator`) | Available | Binary present; 0 AVDs configured |
| Connected Android Hardware | **Pixel 6a** (`31121JEGR09028`) | Android 17 (`CP3A.261005.002.A1`), `1080x2400`, USB ADB active |
| `scrcpy` | Not installed | Install via `brew install scrcpy`; workbench supports `scrcpy` when present + ADB frame/record fallback |
| `xcode-select` | CommandLineTools only | Full `Xcode.app` not installed, so `xcrun simctl` / `devicectl` are unavailable |
| `libimobiledevice` (`idevice_id`, `ideviceinfo`, `idevicescreenshot`, `idevicesyslog`, `idevicepair`) | Not installed | Install via `brew install libimobiledevice` for physical iPhone USB support |
| Appium / WebDriverAgent (XCTest) | Not installed | Optional HTTP WebDriverAgent/Appium endpoint configurable in Settings |
| Connected iPhone Hardware | None currently attached | Adapter handles absent devices and missing binaries gracefully |

---

## 2. Layered System Architecture

```text
+-----------------------------------------------------------------------------+
|                        Electron Desktop Shell (electron/)                   |
|  - Main process: BrowserWindow, backend lifecycle, native dialogs, cleanup  |
|  - Preload bridge: safe IPC for version, native save/open dialogs, reveal   |
+-----------------------------------------------------------------------------+
                                      |  HTTP + WebSocket (127.0.0.1:4310)
                                      v
+-----------------------------------------------------------------------------+
|                       React + TypeScript UI (client/)                       |
|  9 Sections: Dashboard | Device Workspace | Device Manager | File Explorer  |
|  App Manager | Logcat & Diagnostics | Automation Studio | History | Settings|
+-----------------------------------------------------------------------------+
                                      |
                                      v
+-----------------------------------------------------------------------------+
|                    Modular Node.js Backend (server/)                        |
|                                                                             |
|  API & WS Gateway (server/index.js + routes)                                |
|   ├── DeviceRegistry        (USB/Wi-Fi polling, connect/disconnect events)    |
|   ├── StorageService        (node:sqlite: settings, filters, workflows,     |
|   │                          runs, steps, transfer_history)                 |
|   ├── LoggerService         (structured app logs + unified event bus)       |
|   ├── AutomationEngine      (sequential/parallel/conditional, retry,        |
|   │                          timeout, assertions, manual-gate pause/resume) |
|   └── ReportService         (self-contained HTML + JSON artifact reports)   |
|                                                                             |
|  Replaceable Device Adapter Layer (server/adapters/)                        |
|   ├── DeviceAdapter         (capability contract & uniform result types)    |
|   ├── AndroidAdbAdapter     (ADB + scrcpy sidecar + UIAutomator + dumpsys)  |
|   ├── IosDeviceAdapter      (libimobiledevice + simctl/devicectl + WDA/XCT) |
|   └── SimulatedLabAdapter   (strictly isolated, opt-in via Settings only)   |
+-----------------------------------------------------------------------------+
```

### Key Architectural Principles
1. **Replaceable Device Adapters**: The UI and Automation Engine communicate exclusively through normalized device models, capability flags, and adapter operations. Swapping ADB frame streaming for `scrcpy`, or adding `pymobiledevice3` / `Appium` behind `IosDeviceAdapter`, requires zero UI rewrites.
2. **Strict Real vs. Simulated Separation**:
   - Real hardware mode never fabricates devices, screenshots, logs, or test passes.
   - Simulated Lab Mode is **off by default**, explicitly labeled `SIMULATED`, stored separately, and only runs when enabled in Settings for offline UI/workflow development.
3. **Graceful Degradation & Honest Capabilities**: Every adapter publishes a structured `capabilities` object per device and host tool. Unsupported operations return clear, actionable errors and render disabled/annotated controls in the UI.
4. **Offline-First Persistence**: All state (workflows, custom Logcat filters, transfer history, execution runs, step artifacts, settings) lives locally in SQLite (`data/autolab.sqlite`) and `artifacts/<runId>/`.

---

## 3. iPhone / Apple CarPlay Constraints & Integration Strategy

iOS enforces strict security boundaries that differ fundamentally from Android ADB:

| Capability | Android HU (ADB) | Physical iPhone (`libimobiledevice` / `devicectl`) | iPhone + WebDriverAgent / Appium (XCTest) | iOS Simulator (`xcrun simctl`, macOS + Xcode) |
|---|---|---|---|---|
| USB Discovery & Metadata | Full (`adb devices -l`, `getprop`) | Full (`idevice_id`, `ideviceinfo`, `devicectl`) | Full | Full (`simctl list`) |
| Pairing / Trust Status | ADB RSA auth detection | Explicit (`idevicepair validate`) | Requires trusted host | N/A |
| Live Screen Mirroring | `scrcpy` or ADB `screencap` stream | **Restricted**: no raw headless framebuffer over USB without QuickTime/ScreenCaptureKit or WDA MJPEG | MJPEG stream (port 9100) when WDA is running | `simctl io screenshot` stream |
| Screenshot Capture | Full (`adb exec-out screencap -p`) | Supported (`idevicescreenshot` with Developer Disk Image mounted, or WDA `/screenshot`) | Supported (`/screenshot`) | Supported (`simctl io screenshot`) |
| Screen Recording | Supported (`adb shell screenrecord` / `scrcpy --record`) | Not available headlessly via USB CLI (requires macOS QuickTime / ReplayKit) | External/WDA only | Supported (`simctl io recordVideo`) |
| Touch / Swipe / Text Injection | Full (`adb shell input`) | **Not supported** over plain USB (`libimobiledevice` has no UI touch injection) | Supported via signed WDA/Appium XCTest session (active app scope; system/CarPlay restrictions apply) | Supported via `fb-idb` |
| File System Access | Full ADB push/pull/browse | **Sandboxed**: app Documents via `afc`/`ifuse` (`--documents`) for file-sharing apps only; no root FS | Same sandbox restriction | Full simulator data container |
| App Management | Full (`pm`, `install`, `uninstall`, `clear`, pull APK) | List/install/uninstall via `ideviceinstaller` / `devicectl` (no arbitrary clear-data or IPA pull) | Launch/terminate via WDA/Appium | `simctl install/launch/terminate` |
| Live System Logs | Full (`adb logcat -v threadtime`) | Supported (`idevicesyslog` over USB) | Via `idevicesyslog` | `simctl spawn log stream` |
| CarPlay Projection UI | HU side observable via Android ADB/UIAutomator/Logcat | CarPlay external display UI is rendered by iOS CarPlay framework and **cannot be directly touched/inspected over USB** | Not exposed to third-party XCUITest | CarPlay Simulator in Xcode Extra Tools (manual) |

### How AutoLab Handles iOS Honestly
1. **Explicit Capability Matrix**: Each iPhone panel shows live tool/session readiness (`libimobiledevice`, `trust/pairing`, `Developer Disk Image / screenshot`, `idevicesyslog`, `WDA/Appium XCTest`).
2. **Real Screen Visualization Paths**:
   - **Path A (WDA / Appium MJPEG)**: When a WebDriverAgent endpoint is configured and reachable, stream live MJPEG frames or high-rate `/screenshot` snapshots.
   - **Path B (`idevicescreenshot` / `simctl`)**: Live polling or on-demand high-resolution screenshots over USB when Developer Disk Image / `simctl` is available.
   - **Path C (Honest Fallback Card)**: When neither screen source is active (e.g., untrusted device, missing `libimobiledevice`, or missing DDI/WDA), display device identity, pairing/trust diagnostics, connection health, and clear remediation steps — never fake mirroring.
3. **Manual Intervention Gates**: Cross-device workflows (such as confirming a Bluetooth passkey or tapping Trust/CarPlay prompts on an iPhone without WDA) automatically pause at an interactive **Manual Intervention** prompt in the Dual-Device Workspace / Automation Studio, letting the engineer confirm on the physical iPhone and click **Continue & Verify** while the engine validates the resulting state via Android `dumpsys bluetooth_manager` and logs.

---

## 4. Database Schema (`node:sqlite` -> `data/autolab.sqlite`)

- `settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)`
- `log_filters (id TEXT PRIMARY KEY, name TEXT, platform TEXT, query TEXT, regex INTEGER, levels TEXT, tags TEXT, created_at TEXT)`
- `transfer_history (id TEXT PRIMARY KEY, device_id TEXT, direction TEXT, local_path TEXT, remote_path TEXT, size_bytes INTEGER, status TEXT, error TEXT, created_at TEXT)`
- `workflows (id TEXT PRIMARY KEY, name TEXT, description TEXT, parameters_json TEXT, steps_json TEXT, is_builtin INTEGER, created_at TEXT, updated_at TEXT)`
- `test_runs (id TEXT PRIMARY KEY, workflow_id TEXT, workflow_name TEXT, status TEXT, android_device_json TEXT, ios_device_json TEXT, started_at TEXT, ended_at TEXT, duration_ms INTEGER, summary_json TEXT, report_dir TEXT)`
- `test_run_steps (id TEXT PRIMARY KEY, run_id TEXT, step_index INTEGER, step_id TEXT, title TEXT, target TEXT, action TEXT, status TEXT, started_at TEXT, ended_at TEXT, duration_ms INTEGER, output_json TEXT, error TEXT, screenshot_android TEXT, screenshot_ios TEXT)`

---

## 5. External Dependencies & Installation (macOS)

```bash
# 1. Android Platform Tools (already installed on this host via Android SDK)
brew install --cask android-platform-tools   # if adb is not already in PATH

# 2. scrcpy for low-latency H.264 Android HU mirroring & recording
brew install scrcpy

# 3. libimobiledevice for physical iPhone USB discovery, pairing, screenshots & syslog
brew install libimobiledevice usbmuxd

# 4. Optional: Appium + XCUITest / WebDriverAgent for iOS UI automation
npm install -g appium
appium driver install xcuitest
```

---

## 6. Phased Implementation Plan

1. **Phase 1 — Architecture, Electron Shell, SQLite, & UI Foundation**: Electron main/preload + Express/WS backend, `node:sqlite` storage, structured logger, `DeviceAdapter` abstraction, 9-section AutoLab Workbench UI shell.
2. **Phase 2 — Android HU Integration**: Enhanced `AndroidAdbAdapter` (`adb` + `scrcpy` detection/launch/record + `adb shell screenrecord`, `dumpsys` Bluetooth/Car status, package version extraction, transfer history), verified against real **Pixel 6a** (`31121JEGR09028`).
3. **Phase 3 — iPhone & CarPlay Adapter**: `IosDeviceAdapter` combining `libimobiledevice`, `xcrun simctl/devicectl`, and optional WDA/Appium XCTest client with explicit pairing/trust diagnostics and capability reporting.
4. **Phase 4 — Dual-Device Workspace & Unified Diagnostics**: Side-by-side resizable/rearrangeable Android HU + iPhone panels, independent scaling & fullscreen, synchronized screenshot capture, unified timestamp-correlated diagnostic stream, presets & custom SQLite filters.
5. **Phase 5 — Automation Studio & Cross-Device Workflow Engine**: Visual block editor (sequential/parallel/conditional, retries, timeouts, assertions, variables), prebuilt **HU ↔ iPhone Bluetooth Pairing** workflow, live execution & manual intervention gates.
6. **Phase 6 — Test Reporting, Stabilization & Verification**: Self-contained HTML & JSON report exporter with embedded screenshots and correlated logs, unit + adapter integration tests, real-device Pixel 6a verification, and full setup documentation.
