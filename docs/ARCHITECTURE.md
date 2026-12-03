# AutoLab Workbench — Phase 1 Desktop Architecture

## 1. Architectural Overview

AutoLab Workbench is an **Electron + React + TypeScript + Tailwind CSS** desktop application designed with strict process isolation between native device operations (Main Process) and presentation (Renderer Process).

```text
+-------------------------------------------------------------------+
|                     Renderer Process (src/renderer)               |
|  React 19 + TypeScript (strict) + Tailwind CSS                    |
|  Pages: Dashboard | Device Workspace | Device Manager | Files     |
|         Apps | Logcat & Diagnostics | Automation | Reports | Sets |
|  UI ONLY — zero Node.js or child_process access                   |
+-------------------------------------------------------------------+
                 |  window.autolab (Typed IPC Contract)
                 v
+-------------------------------------------------------------------+
|                      Preload Bridge (src/preload)                 |
|  contextIsolation: true, nodeIntegration: false                   |
|  Exposes strictly typed invoke() + subscribe() channels           |
+-------------------------------------------------------------------+
                 |  ipcMain / webContents.send
                 v
+-------------------------------------------------------------------+
|                      Main Process (src/main)                      |
|                                                                   |
|  ipc/        -> Typed IPC handlers delegating to services         |
|  lifecycle/  -> App boot, window management, graceful cleanup     |
|  services/                                                        |
|    ├── device/     DeviceRegistry & DeviceManagerService          |
|    ├── adb/        Safe child_process.execFile wrapper & locator  |
|    ├── android/    AndroidDeviceService (ADB discovery/props/shot)|
|    ├── scrcpy/     Scrcpy availability & Phase 2 sidecar stub     |
|    ├── ios/        IOSDeviceService (tool detection & discovery)  |
|    └── logging/    Structured application LogCollectionService    |
+-------------------------------------------------------------------+
```

---

## 2. Directory Structure

```text
src/
  main/
    index.ts                       # Electron app entrypoint
    lifecycle/
      appLifecycle.ts              # Startup, BrowserWindow creation, cleanup
    ipc/
      registerHandlers.ts          # IPC handler registration & event forwarding
    services/
      adb/
        adbLocator.ts              # Cross-platform dynamic ADB binary discovery
        processRunner.ts           # Safe execFile/spawn argument-array helpers
        adbParsers.ts              # Pure ADB & prop output parsers
      android/
        androidDeviceService.ts    # AndroidDeviceService implementation
      scrcpy/
        scrcpyService.ts           # scrcpy binary detection & capability probe
      ios/
        iosToolLocator.ts          # libimobiledevice / xcrun / appium detector
        iosDeviceService.ts        # IOSDeviceService implementation
      device/
        deviceRegistry.ts          # DeviceManagerService & fleet event monitor
      logging/
        structuredLogger.ts        # Structured logger + diagnostic event ring
  preload/
    index.ts                       # Context-isolated typed IPC bridge
  renderer/
    index.html
    main.tsx
    App.tsx                        # Main shell + 9-section navigation
    styles/index.css               # Tailwind CSS entry & dark lab theme
    components/                    # Reusable UI badges, status cards, layout
    pages/                         # Top-level route views
    features/                      # Domain UI modules (dashboard, workspace, etc.)
    hooks/                         # useAutolabState, IPC subscription hooks
    services/                      # Typed frontend IPC wrapper
  shared/
    types/
      device.ts                    # Device, Capabilities, Log, IPC contracts
      services.ts                  # Typed service interfaces
    constants/
      ipcChannels.ts               # Canonical IPC channel names
      navigation.ts                # Navigation sections
```

---

## 3. Core Design Decisions

1. **Direct Electron IPC over Local HTTP Loopback**: Native operations (`adb`, `idevice_id`, `xcrun`, `scrcpy`) execute asynchronously inside the Electron Main Process and communicate with the React UI strictly over typed `ipcRenderer.invoke` / `ipcMain.handle` channels and push event listeners. This eliminates open localhost ports in Phase 1 and keeps the attack surface minimal.
2. **Safe Process Execution**: Every binary invocation uses `execFile(bin, args)` with argument arrays—never `exec()` or shell string concatenation—preventing command injection and quoting failures.
3. **Zero Hardcoded Paths**: `adbLocator` and `iosToolLocator` inspect `ANDROID_HOME`, `ANDROID_SDK_ROOT`, OS-standard SDK directories, and `PATH`, plus optional user overrides.
4. **Independent Android & iOS Adapters**: `AndroidDeviceService` and `IOSDeviceService` implement clean TypeScript interfaces and register into `DeviceManagerService` independently. If iOS tools or physical iPhones are absent, the Android bench remains 100% operational.
5. **Honest Capability & Unavailable States**: Missing binaries (`scrcpy`, `libimobiledevice`, `xcrun simctl`) and absent hardware are surfaced explicitly in the UI without fake mirroring or simulated connections disguised as hardware.
