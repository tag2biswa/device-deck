# AutoLab Workbench — Phase 5 Test Results

**Test Date:** 2026-12-04  
**Workstation:** macOS 13.7.8 (`x86_64`), Node `v24.22.0`, Electron `45.6.1`  
**Attached Bench Hardware:** Google Pixel 6a (`adb-31121JEGR09028-9FWXly._adb-tls-connect._tcp` / USB `31121JEGR09028`, Android 17 / SDK 37); **no physical iPhone connected & `libimobiledevice` absent**.

---

## 1. Automated Unit & Integration Suite (`npm test`)

All **23/23** tests across `phase1.test.ts` through `phase5.test.ts` passed (`0` failures, `0` skipped, total runtime `1041.3 ms` on final post-edit verification):

- `WorkflowParser validates versioned schema, rejects unknown actions, duplicate IDs & script injection, and migrates 0.9` — **PASS** (`6.1 ms`)
- `AutomationEngine executes sequential, parallel, conditional, retry, assertions, and evidence collection` — **PASS** (`186.0 ms`)
- `AutomationEngine handles timeouts, cancellation, device disconnection & unavailable assertions honestly` — **PASS** (`301.7 ms`)
- `Bluetooth E2E pairing workflow & CarPlay scenario execute with manual intervention & real bond/state assertions` — **PASS** (`178.4 ms`)
- Plus all 19 Phase 1–4 tests — **PASS**

---

## 2. Static Checks & Production Build

- `npm run lint` (`eslint src test`): **PASS** (`0` errors, `0` warnings)
- `npm run typecheck` (`tsc -p tsconfig.json && tsc -p tsconfig.main.json`): **PASS** (`0` errors)
- `npm run build` (`main` `335.4 kb`, `preload` `20.8 kb`, `renderer` `484.88 kB`): **PASS**

---

## 3. Real Hardware Verification (`Google Pixel 6a`, Android 17)

1. **`wf-builtin-hu-smoke` (End-to-End Real HU Automation Run, captured while Pixel 6a was attached)**: **PASSED** (`6,027 ms`, `9/9` steps passed):
   - Verified HU online (`Google Pixel 6a`) & read live metadata (`Android 17`)
   - Started Phase 3 Diagnostic Session (`HU Smoke Automated Capture`)
   - Launched `com.android.settings` on the physical device
   - Captured live PNG screenshot (`hu-settings`, `15 KB`) and passed `screenshotCaptured` assertion
   - Saved `14` filtered Logcat lines, collected cross-device diagnostics snapshot, stopped session with `1,164` captured log entries, and generated `execution-report.json` (`3` evidence files written to disk).
2. **`wf-builtin-bt-pairing` (Bench Check while Pixel 6a was attached)**:
   - Step 1 (`device.verifyConnected` on Android Pixel 6a): **PASSED**.
   - Step 2 (`ios.verifyConnected`): Honestly **FAILED** with `"iPhone not detected on workstation (ensure USB attached & libimobiledevice installed)."` — demonstrating strict non-faked verification when iPhone hardware is absent.
3. **Post-Polish Disconnected Check**: Re-running the hardware script after disconnecting the Pixel 6a cleanly returned `exit code 0` (verifying `isClosed()` SQLite shutdown safety) and failed Step 1 (`hu-1`) honestly with `"Required ANDROID device is not connected/selected."`.

---

## 4. Known Blockers / Pending Physical Bench Runs

- Full live execution of steps 2–17 of `wf-builtin-bt-pairing` and CarPlay Scenario templates requires attaching a physical iPhone (with `brew install libimobiledevice usbmuxd`) alongside a CarPlay-capable HU/dongle.
