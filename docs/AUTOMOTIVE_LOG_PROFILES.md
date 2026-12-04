# AutoLab Workbench — Automotive Log Profiles & Event Rules

Defined in [src/shared/diagnostics/logProfiles.ts](file:///Users/bmohanty/.gemini/antigravity/scratch/device-deck/src/shared/diagnostics/logProfiles.ts).

## 1. Domain Profiles

| Domain | Sub-Profiles | Target Services / Tags / Keywords |
|---|---|---|
| **Bluetooth** | Adapter/Manager/Stack; Discovery/Pairing/Bond/Auth; Profiles (HFP, A2DP, AVRCP, PBAP, MAP) | `BluetoothAdapter`, `BluetoothManager`, `BluetoothBondStateMachine`, `bt_stack`, `btif`, `bta_`, `HeadsetClient`, `A2dpSink`, `Avrcp`, `Pbap`, `MapClient` |
| **CarPlay** | Pairing/USB/Wi-Fi; Session/Audio/Display | Base `CarPlay`, `iAP2`, `MFi`, `CarLink`, `Projection`, `AirPlay`, `RTSP` **plus user-configurable OEM tags** from Diagnostic Settings (`carplayCustomTags`) |
| **Android Auto** | Projection Lifecycle & GAL; USB/Wi-Fi/BT/Audio/Nav/Media | `Gearhead`, `AndroidAuto`, `GAL`, `CAR.PROJECTION`, `CarProjection`, `GH.AUDIO`, `GH.NAV`, `GH.MEDIA`, `GH.WIFI`, `GH.USB` |
| **Automotive Framework** | CarService/CarPropertyService/VHAL; Audio/BT/Display HALs + Binder + SELinux | `CarService`, `CarPropertyService`, `VehicleHal`, `VHAL`, `IVehicle`, `AudioFlinger`, `AudioPolicy`, `SurfaceFlinger`, `Binder`, `SystemServer`, `avc: denied` |
| **System Diagnostics** | ANR/Java/Native/Tombstones; OOM/LMK/Boot/Permissions/AVC | `FATAL EXCEPTION`, `AndroidRuntime`, `ANR in`, `Input dispatching timed out`, `Fatal signal`, `tombstone`, `Watchdog`, `OutOfMemory`, `lowmemorykiller`, `lmkd`, `Permission Denial` |

## 2. Built-in Event Detection Rules (14 Patterns)

| Rule ID | Category | Severity | Pattern Focus |
|---|---|---|---|
| `bt-pairing-started` | `bluetooth` | `info` | `BOND_BONDING`, `createBond`, `SSP` request |
| `bt-pairing-completed` | `bluetooth` | `info` | `BOND_BONDED`, pairing complete |
| `bt-pairing-rejected` | `bluetooth` | `warning` | `BOND_NONE` reason, `AUTH_FAILED`, rejected/cancelled |
| `bt-device-disconnected` | `bluetooth` | `warning` | `ACL_DISCONNECTED`, `STATE_DISCONNECTED`, A2DP/HFP drop |
| `projection-started` | `projection` | `info` | CarPlay / AA / iAP2 session started / active |
| `projection-failed` | `projection` | `error` | CarPlay / AA / iAP2 failed / aborted / timeout / disconnect |
| `usb-attached` | `usb` | `info` | `USB_DEVICE_ATTACHED`, `UsbDeviceManager` attach |
| `usb-detached` | `usb` | `warning` | `USB_DEVICE_DETACHED`, USB disconnect |
| `app-crashed` | `crash` | `critical` | `FATAL EXCEPTION`, `Fatal signal <N>`, `Process: ... has died` |
| `anr-detected` | `anr` | `critical` | `ANR in`, `Application Not Responding`, input dispatch timeout |
| `binder-failure` | `binder` | `error` | `DeadObjectException`, `TransactionTooLargeException`, binder starvation |
| `selinux-denial` | `selinux` | `warning` | `avc: denied`, `SELinux ... denied` |
| `audio-route-changed` | `audio` | `info` | `AudioFocus`, `AudioPolicy`, `CarAudio`, `setForceUse`, routing changed |
| `gnss-failure` | `gnss` | `warning` | GNSS/GPS/LocationManager fail, timeout, unavailable, lost fix |

Custom rules created in the UI are persisted in SQLite (`custom_event_rules`) and hot-reloaded into `EventDetectionEngine`.
