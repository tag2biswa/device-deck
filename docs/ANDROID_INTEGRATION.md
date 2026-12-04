# Phase 2: Android Head Unit Integration

## 1. Service Architecture

Phase 2 extends the Phase 1 Electron Main ↔ Preload IPC ↔ React Renderer architecture with dedicated Android services under `src/main/services/`:

- **`AdbService`** (`src/main/services/adb/adbService.ts`): Dynamic ADB locator, version verification, `start-server` / `kill-server` restart, TCP/IP `connect` / `pair` / `disconnect`, `reconnect`, safe `execFile` argument-array runner, and tokenized ADB shell execution for the Command Console.
- **`AndroidDeviceManager`** (`src/main/services/android/androidDeviceManager.ts`): Multi-device Android discovery (USB & Wi-Fi), metadata extraction (`manufacturer`, `model`, `osVersion`, `sdkVersion`, `buildFingerprint`, `resolution`), authorization/offline state tracking, and lifecycle monitoring.
- **`ScrcpyService`** (`src/main/services/scrcpy/scrcpyService.ts`) + **`ScrcpyStreamParser`** (`src/main/services/scrcpy/scrcpyStreamParser.ts`): Embedded `scrcpy-server` H.264 video streamer over `adb forward` TCP socket -> IPC -> Chromium WebCodecs `VideoDecoder` `<canvas>`, plus MP4 recording via `scrcpy --no-window --record` (with `adb shell screenrecord` fallback).
- **`AndroidScreenService`** (`src/main/services/android/androidScreenService.ts`): Screenshot capture, native Save-As PNG dialog, recording lifecycle, and physical-coordinate touch/swipe/scroll/long-press/key/text input.
- **`AndroidFileService`** (`src/main/services/android/androidFileService.ts`): Dual-panel local + Android HU filesystem browsing, `push`/`pull` with overwrite confirmation, progress events, transfer cancellation, `mkdir`, `rename`, protected-path delete guard, and transfer history.
- **`AndroidAppService`** (`src/main/services/android/androidAppService.ts`): Installed package listing (User/System), `dumpsys package` version lookup, single & split APK (`install-multiple`) installation, `launch`, `force-stop`, `clear-data`, `uninstall`, and APK extraction.
- **`AndroidLogcatService`** (`src/main/services/android/androidLogcatService.ts`): Batched `adb logcat -v threadtime` streaming (`120ms` flush interval, bounded queue), `logcat -c` clear, 14 automotive presets, regex/PID/tag/level/timestamp filters, custom saved filters, and TXT/LOG export.
- **`AndroidDiagnosticsService`** (`src/main/services/android/androidDiagnosticsService.ts`): On-demand battery, charging state, `/data` storage, `/proc/meminfo` RAM, CPU/ABI, resolution, foreground activity, Android version, build fingerprint, and uptime.

---

## 2. Security & Safety Controls

- Every CLI invocation uses `execFile` or `spawn` with explicit argument arrays—never shell string interpolation.
- Command Console rejects shell chaining metacharacters (`;`, `&`, `|`, `` ` ``, `$`, `<`, `>`) and prompts for confirmation on destructive operations (`rm`, `pm clear`, `uninstall`, `reboot`, `wipe`, `format`).
- File Explorer refuses deletion/renaming of protected root paths (`/`, `/sdcard`, `/data`, `/system`, `/vendor`, `/storage`) and prompts before overwriting existing files on either PC or Android HU.
- Application Manager requires explicit confirmation before `uninstall` or `clear-data`.
