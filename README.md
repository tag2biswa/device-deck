# DeviceDeck

A visual, browser-based remote device and emulator cockpit for **Android (ADB / AVDs)** and **iOS (Simulators & physical devices)** — built so you can mirror screens, operate devices, push/pull files, inspect UI hierarchies, stream live logs, and install/manage apps without typing CLI commands.

## Features

- **Device Fleet & Emulator Management**
  - Auto-discovers connected Android USB, wireless (`adb connect` / `adb pair`), and AVD emulators.
  - Auto-discovers iOS Simulators (`xcrun simctl`) and physical iOS devices (`xcrun devicectl`).
  - One-click Start / Stop for Android AVDs and iOS Simulators.
- **Interactive Screen Mirror & Remote Control**
  - Live frame streaming over WebSocket with adjustable FPS (1–12 FPS) and Pause/Resume.
  - Click to tap, drag to swipe, long-press, text injection, deep-link/URL opener, rotation, and hardware keys (`Back`, `Home`, `Recents`, `Power`, `Vol +/-`).
  - **Visual UI Inspector Overlay** (Android): inspect bounding boxes, resource IDs, classes, text, and tap elements directly.
- **Visual File Explorer (Push / Pull)**
  - Browse device directories, drag-and-drop push files, 1-click pull/download, preview images & text files, create folders, rename, and delete.
- **Live Debugger & Controls**
  - Real-time Logcat (Android) and Simulator `log stream` (iOS) with severity filters, search, pause, clear, and `.txt` export.
  - Visual debug toggles: Layout Bounds, GPU Overdraw, Pointer Location, Dark Mode, Stay Awake, and Battery Level simulation.
- **App Manager**
  - Drag-and-drop `.apk` / `.app` installer, launch, force-stop, clear data, pull APK, inspect package info, and uninstall.

## Running Locally

```bash
npm install
npm run build
npm start
```

Then open **http://127.0.0.1:4310** in your browser.

For development with hot reload:

```bash
npm run dev
```

## Optional iOS Tooling Notes

- **iOS Simulators & Physical Devices**: Requires Xcode (`sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`) for `xcrun simctl` and `xcrun devicectl`.
- **Direct iOS Simulator Touch/Text Injection**: Install `fb-idb` (`brew tap facebook/fb && brew install idb-companion && pip3 install fb-idb`). Screenshot streaming, file browsing, logs, deep links, appearance toggles, and app management work directly via `xcrun simctl`.
