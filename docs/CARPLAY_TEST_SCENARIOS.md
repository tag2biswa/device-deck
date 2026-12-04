# AutoLab Workbench — CarPlay Test Scenarios

Implemented in [src/main/services/carplay/carplayScenarioService.ts](file:///Users/bmohanty/.gemini/antigravity/scratch/device-deck/src/main/services/carplay/carplayScenarioService.ts) and runnable from **iPhone & CarPlay → Test Scenarios**.

| Scenario | Objective | Automated Steps | Manual Intervention Gates |
|---|---|---|---|
| **Scenario A: iPhone Detection** | Detect physical iPhone, read UDID/model/iOS version, validate pairing | Refresh fleet, query `IOSDeviceService`, check trust state | Tap *"Trust This Computer"* + passcode on iPhone if unpaired |
| **Scenario B: CarPlay Connection Monitoring** | Capture HU + iPhone telemetry during CarPlay session start | Verify HU + iPhone, start Diagnostic Session & HU Logcat + iOS syslog | Initiate CarPlay connection on HU/iPhone & approve lock-screen prompt |
| **Scenario C: Disconnect / Reconnect** | Verify disconnect cleanup & CarPlay recovery | Start baseline session + monitor device lifecycle transitions | Unplug & replug USB cable (or toggle Wireless CarPlay) |
| **Scenario D: Failure Investigation** | Capture handshake/projection/BT failures without requiring iPhone | Start HU Logcat + Event Detection (`Bluetooth`, `Projection`, `CarPlay`), group errors | Inspect timeline & export portable session bundle |
