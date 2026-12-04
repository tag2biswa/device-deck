# AutoLab Workbench — Bluetooth Pairing Automation Guide

Template ID: `wf-builtin-bt-pairing` (**HU <-> iPhone Bluetooth Pairing (E2E)**).

## Key Safeguards

1. **No Fake Passkey Acceptance**: AutoLab uses `bluetooth.waitForPairingRequest` / UI hierarchy inspection to observe any 6-digit passkey displayed on the HU (`observedPasskey`), captures screenshots in parallel (HU + iPhone where supported), and enters a **Manual Intervention Gate (`manual.confirmPairing`)** displaying instructions for the engineer to confirm both screens.
2. **Real Bond vs. Connected Distinction**:
   - `bluetooth.verifyBonded` inspects `dumpsys bluetooth_manager` (`Bonded devices:`) and stores the full dump as an evidence artifact (`dumpsys-bluetooth.txt`).
   - `bluetooth.verifyConnected` checks active profile connection (`mConnectionState: CONNECTED` / `STATE_CONNECTED`) separately, so a paired-but-idle device does not falsely pass active profile assertions.
3. **Honest iOS Status**: When iOS screenshot capture or physical iPhone pairing verification is unavailable on the host, the condition is recorded explicitly as unavailable rather than skipped or treated as passed.
