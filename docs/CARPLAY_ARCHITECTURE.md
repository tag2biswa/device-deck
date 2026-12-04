# AutoLab Workbench — Phase 4: CarPlay Monitoring Architecture

## 1. Separation of Connection Layers

AutoLab strictly separates three independent connection states in the Workspace header and `iPhone & CarPlay Center`:

1. **Android HU ↔ Workstation (`ADB`)** — managed by `AndroidDeviceService` / `DeviceRegistry`
2. **iPhone ↔ Workstation (`USB / usbmuxd / devicectl`)** — managed by `IOSDeviceService`
3. **iPhone ↔ Android HU (`CarPlay Session`)** — managed by `CarPlayService`

## 2. CarPlay Connection State Model (`src/shared/types/iosCarplay.ts`)

```text
DISCONNECTED
  └─► DEVICE_DETECTED (iPhone attached via USB or log trigger)
        └─► CONNECTION_INITIATED
              └─► AUTHENTICATION_PENDING (iAP2 / MFi / BT handover)
                    └─► CONNECTING
                          └─► CONNECTED (USB or Wireless)
                                └─► DISCONNECTING ──► DISCONNECTED
Any active state ──► CONNECTION_FAILED / UNKNOWN
```

## 3. Evidence Provenance & Honest Inference

Because stock USB connections do not expose a private Apple CarPlay IPC daemon socket, every state transition in `CarPlayService` carries explicit provenance fields:

- `evidenceMode`: `'observed'` (manual engineer confirmation or verified device attachment/detachment) vs `'inferred'` (derived from Android HU receiver logs, `Bluetooth`, `iAP2`, `CarPlay`, custom OEM tags, or iPhone `idevicesyslog` lines).
- `confidence`: `'low' | 'medium' | 'high'`.
- `detectionMethod`: e.g. `inferred-hu-log`, `inferred-ios-syslog`, `ios-usbmux-device-attached`, or `manual-engineer-confirmation`.
- **Clock Alignment Notice**: Timestamps from iOS `idevicesyslog` and Android `logcat` are local device clocks; Unified Timeline treats them chronologically without claiming sub-millisecond cross-device clock synchronization.
