# AutoLab Workbench

**Automotive Dual-Device Automation & Debugging Workbench** for **Android Automotive / IVI Head Units** and **Apple iPhone / CarPlay** testing — built with Electron, React, TypeScript, Node.js, and SQLite (`node:sqlite`).

> **One screen. Two devices. One automation workflow.**

---

## Key Capabilities

- **9 Integrated Engineering Sections**:
  1. **Dashboard** — Bench pair health, host toolchain readiness (`adb`, `scrcpy`, `libimobiledevice`, `xcrun`, WebDriverAgent), and recent test runs.
  2. **Device Workspace** — Side-by-side resizable & swappable **Android Head Unit** + **iPhone / CarPlay** cockpit with independent screen scaling, full-screen view, PNG screenshots, MP4 screen recording (`scrcpy` or `adb screenrecord`), native `scrcpy` launch, touch/swipe/text/key/URL controls, and UI hierarchy overlay.
  3. **Device Manager** — USB & ADB-over-Wi-Fi connection/pairing, Android AVD management, physical iPhone trust/pairing diagnostics (`idevicepair`), and an explicitly isolated **Simulated Lab Mode** for offline UI/workflow work.
  4. **File Explorer** — Directory navigation, drag-and-drop push, 1-click pull, image/text preview, folder creation, rename, delete, transfer progress, and SQLite-backed transfer history.
  5. **Application Manager** — Installed app listing (User/System), APK/IPA/`.app` drag-and-drop install, launch, force-stop, clear data, pull APK, package info, and uninstall.
  6. **Logcat & Diagnostics** — Live Android Logcat and iOS Syslog (`idevicesyslog` / `simctl`), regex/PID/tag/level/timestamp filters, automotive presets (Android Automotive, Car Service, Bluetooth, Audio, Media, Projection/CarPlay/AA, ANR, Crash, Native), custom SQLite-saved filters, unified bench events, Android debug toggles, and TXT/JSON/CSV export.
  7. **Automation Studio** — Visual block builder with sequential, parallel, and conditional steps, retries, timeouts, assertions, parameter interpolation, built-in **HU <-> iPhone Bluetooth Pairing** workflow, and interactive **Manual Intervention Gates** for OS-restricted iOS actions.
  8. **Test Execution History** — SQLite-backed run records with step timeline, captured screenshots, correlated logs, and self-contained **HTML** & **JSON** report export.
  9. **Settings** — Custom binary paths, `scrcpy` bitrate/size defaults, timeouts, WebDriverAgent/Appium XCTest endpoints, and Simulated Lab Mode switch.

---

## Quick Start

```bash
npm install
npm run build
npm test
```

### Launch Desktop Application (Electron)
```bash
npm run electron
```

### Launch Development Mode (Hot Reload)
```bash
npm run dev           # Browser UI at http://127.0.0.1:5173 (backend on :4310)
npm run electron:dev  # Electron shell connected to Vite + Node backend
```

### Launch Standalone Web Server
```bash
npm start             # Serves built UI + API on http://127.0.0.1:4310
```

---

## External Dependencies (macOS)

- **Android Platform Tools (`adb`)**: Required for Android HU discovery, mirroring fallback, file transfer, APK management, UIAutomator, and Logcat.
- **`scrcpy`** *(Recommended for low-latency Android HU mirroring & recording)*:
  ```bash
  brew install scrcpy
  ```
- **`libimobiledevice`** *(Required for physical iPhone USB discovery, pairing/trust, screenshots, app listing, and `idevicesyslog`)*:
  ```bash
  brew install libimobiledevice usbmuxd
  ```
- **Xcode / WebDriverAgent / Appium XCUITest** *(Optional for iOS Simulators & XCTest UI automation)*:
  - Install full Xcode from the App Store and run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` for `simctl`/`devicectl`.
  - Configure a running WebDriverAgent / Appium endpoint in **Settings** for XCTest app launch and screenshot/tap automation.

---

## Architecture & iOS Limitations

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the complete system architecture, SQLite schema, adapter interfaces, and explicit documentation of Apple iOS / CarPlay security restrictions.
