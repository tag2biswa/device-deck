# AutoLab Workbench — Phase 4: iPhone & Apple CarPlay Technical Feasibility Investigation

**Assessment Date:** 2026-12-04  
**Workstation Audited:** macOS 13.7.8 (`x86_64`), Command Line Tools (`xcrun version 50`), Homebrew available (`/usr/local/bin/brew`), `libimobiledevice` not installed, full `Xcode.app` not installed, `appium` not installed, no physical iPhone connected at audit time.

---

## 1. Feasibility Classification Rubric

Every capability below is classified strictly as one of:
1. **Supported**
2. **Supported with limitations**
3. **Requires Apple-approved tooling or entitlement**
4. **Requires manual interaction**
5. **Not supported through public APIs**

---

## 2. Apple Device Protocols & Tooling Audit

| Mechanism / Capability | Classification | Technical Reality & AutoLab Behavior |
|---|---|---|
| **Apple USB Multiplexing (`usbmuxd` / `libimobiledevice`)** (`idevice_id -l` / `-n`, `ideviceinfo`) | **Supported with limitations** | Discovers USB and network-paired iPhones, reads UDID, `DeviceName`, `ProductType`, `ProductVersion`, `BuildVersion`, and connection transport once `libimobiledevice` + `usbmuxd` are installed. Does not require Xcode, but cannot inspect locked/untrusted metadata beyond basic pairing fields. |
| **Pairing & Trust Validation (`idevicepair validate` / `pair`)** | **Requires manual interaction** | Host can initiate `idevicepair pair` or validate trust, **but the user must unlock the iPhone and tap "Trust This Computer" + enter passcode physically on the iPhone**. Trust cannot be bypassed programmatically. |
| **Xcode Device Control (`xcrun devicectl`) & iOS Simulator (`xcrun simctl`)** | **Requires Apple-approved tooling or entitlement** | Full `Xcode.app` must be installed (`devicectl` / `simctl` are absent when only Command Line Tools are present). `devicectl` supports device discovery, pairing state, signed app launch/install; `simctl` manages local iOS Simulators only (not physical hardware). |
| **iOS Live System Logging (`idevicesyslog`)** | **Supported with limitations** | Streams real-time Unified Logging output for unlocked, trusted devices via `usbmuxd`. Sensitive/private OS fields may appear redacted (`<private>`), and protected kernel/security subsystems remain filtered unless an Apple mobileconfig logging profile is installed. |
| **iOS Crash Reports (`idevicecrashreport`)** | **Supported with limitations** | Pulls `.ips` / crash report files synced via CrashReporter over AFC when `libimobiledevice` is installed and device is trusted. Does not bypass third-party app container sandboxing. |
| **Physical iPhone Screenshot Capture (`idevicescreenshot`)** | **Supported with limitations** | Captures PNG screenshots over USB **only when the iPhone is trusted AND a matching Developer Disk Image (DDI) / developer service is mounted** (via Xcode or `ideviceimagemounter`/`pymobiledevice3` tunnel on iOS 17+). Falls back cleanly to WebDriverAgent `GET /screenshot` when a WDA session is active. |
| **XCTest / Appium XCUITest (WebDriverAgent HTTP API)** | **Requires Apple-approved tooling or entitlement** | Enables app launch, accessibility tree element lookup, tap, swipe, text input, element wait, and `GET /screenshot` — **only** when WebDriverAgentRunner is built/signed with a valid Apple Developer Team / provisioning profile and running on a trusted device with Developer Mode enabled. |
| **Live Headless Framebuffer Mirroring (scrcpy equivalent over USB)** | **Not supported through public APIs** | Apple provides no public headless framebuffer stream protocol equivalent to Android `scrcpy-server`. Live mirroring is therefore **never** faked; AutoLab treats live mirroring, single screenshot capture, and CarPlay display capture as distinct capabilities. (Only optional signed WDA MJPEG or user-authorized QuickTime/AVFoundation screen recording exists externally.) |
| **iOS Shell / Root Filesystem (`adb shell` equivalent)** | **Not supported through public APIs** | Stock iOS exposes no shell over USB and sandboxes all app containers. |

---

## 3. Apple CarPlay Development & Testing Requirements

| CarPlay Capability | Classification | Technical Reality & AutoLab Design |
|---|---|---|
| **CarPlay iOS App APIs (Audio, Navigation, EV, Messaging, Calling)** | **Requires Apple-approved tooling or entitlement** | Third-party iOS apps require an **Apple MFi / CarPlay Entitlement** approved per category in Apple Developer Portal to render templates on a CarPlay display. |
| **USB & Wireless CarPlay Physical Session Setup** | **Requires manual interaction** | Physical CarPlay requires USB MFi accessory handshake (CarPlay dongle/HU USB host port) or Bluetooth → Wi-Fi AP handover, plus manual iPhone lock-screen prompts (*"Allow CarPlay while locked"* / *"Enable Wireless CarPlay"*). |
| **CarPlay Session Lifecycle Observability (iPhone side)** | **Supported with limitations** | Stock/non-MFi workstation tooling does not expose a direct Apple CarPlay private daemon IPC socket (`AirPlayCarPlay` / `iAP2` state) over plain USB. `idevicesyslog` may show `CarPlay`, `iAP2`, `AirPlay`, `Bluetooth`, or `CoreAudio` hints depending on redaction. |
| **CarPlay Session Lifecycle Observability (Android Automotive HU side)** | **Supported with limitations** | On Android-based Head Units hosting a CarPlay receiver service/dongle app (e.g., CarLinkit/AutoKit/OEM `CarPlay`/`iAP2` HAL), ADB Logcat, `dumpsys bluetooth_manager`, USB host attach/detach, audio focus, and Wi-Fi AP/P2P state can be observed directly—subject to OEM tag naming. Therefore CarPlay connection states (`DEVICE_DETECTED`, `CONNECTING`, `CONNECTED`, `CONNECTION_FAILED`) combine direct HU/iPhone signals with **explicitly labeled inferred evidence**. |
| **CarPlay Display Remote UI Automation (XCUITest)** | **Not supported through public APIs** | Apple XCUITest targets the phone window tree; third-party XCUITest cannot tap/inject touch coordinates onto an external HU CarPlay display surface (`Screen` on HU), nor dismiss iOS Bluetooth/CarPlay OS security prompts. (HU-side touch coordinates can only target Android HU host views where permissible via ADB.) |
| **CarPlay Head Unit Display Capture** | **Supported with limitations** | Only observable from the **Android HU display** (`scrcpy` / `screencap` on the HU when CarPlay projection renders inside an Android HU window) — distinct from iPhone screen capture! |

---

## 4. Architectural Consequences for AutoLab Phase 4

1. **Strict Separation of 3 Independent Connections**:
   - Indicator 1: **Android HU ↔ Workstation (ADB)**
   - Indicator 2: **iPhone ↔ Workstation (USB / `usbmuxd` / `devicectl` / WDA)**
   - Indicator 3: **iPhone ↔ Android HU (CarPlay Session State — Observed vs Inferred)**
2. **Honest Evidence & Clock Notice**:
   - CarPlay state transitions record their detection method (`observed-hu-log`, `observed-ios-syslog`, `inferred-correlated`, or `manual-user-step`), confidence (`low` / `medium` / `high`), and evidence log reference.
   - Unified chronological timelines explicitly warn that iPhone and Android HU system clocks are independent unless clock offsets are measured and aligned.
3. **Resilient Degradation**:
   - On workstations without `libimobiledevice`, full `Xcode.app`, or an attached iPhone, `IOSDeviceService`, `CarPlayService`, and `IOSAutomationService` report accurate unavailable statuses and installation prerequisites without crashing or inventing simulated devices.
