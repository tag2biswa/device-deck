# AutoLab Workbench — Phase 4: iOS Device Integration Guide

## 1. Architecture Summary

iOS device support runs independently from Android ADB inside `src/main/services/ios/`:

- `iosToolLocator.ts`: Dynamically checks `xcrun`, `simctl`, `devicectl`, `idevice_id`, `ideviceinfo`, `idevicepair`, `idevicescreenshot`, `idevicesyslog`, `idevicecrashreport`, and `appium`.
- `iosDeviceService.ts`: Discovers USB (`idevice_id -l`) and network (`idevice_id -n`) iPhones, validates pairing trust (`idevicepair validate`), parses device metadata (`DeviceName`, `ProductType`, `ProductVersion`, `BuildVersion`), and triggers `idevicepair pair`.
- `iosDiagnosticsService.ts`: Streams real `idevicesyslog` batches (attributed strictly to `ios:<udid>`) and pulls `.ips`/`.crash` logs via `idevicecrashreport`.
- `iosScreenService.ts`: Separates static on-demand screenshot capture (WebDriverAgent `/screenshot`, `simctl io screenshot`, or `idevicescreenshot` with Developer Disk Image) from headless live video mirroring (explicitly unsupported over USB).
- `iosAutomationService.ts`: Connects to user-configured WebDriverAgent (`:8100`) or Appium XCUITest (`:4723`) endpoints and enforces strict scope separation (`iphone-ui` vs unsupported `carplay-ui` vs `hu-carplay-display`).

## 2. Workstation Setup (macOS)

```bash
# Required for physical iPhone discovery, pairing/trust, screenshots & syslog:
brew install libimobiledevice usbmuxd

# Optional: Xcode & Apple Developer signing for devicectl / simctl / WebDriverAgentRunner
# Install Xcode from App Store, then:
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
```

## 3. Security & Trust Rules

- AutoLab never attempts to bypass Apple *"Trust This Computer"* passcodes or iOS app container sandboxing.
- Unpaired devices report `connectionState: 'unpaired'` and provide a **Pair / Trust** button plus manual confirmation guidance.
- Missing tools are explicitly surfaced in the UI (`IphoneCarPlayPage`, `DeviceWorkspacePage`, `SettingsPage`) with zero fake devices.
