# AutoLab Workbench — Automation Action Catalog

Defined canonically in [src/shared/automation/actionCatalog.ts](file:///Users/bmohanty/.gemini/antigravity/scratch/device-deck/src/shared/automation/actionCatalog.ts).

| Category | Registered Actions |
|---|---|
| **Device Management** | `device.verifyConnected`, `device.waitForConnection`, `device.reconnect`, `device.readMetadata` |
| **Android HU** | `android.launchApp`, `android.stopApp`, `android.tap`, `android.swipe`, `android.longPress`, `android.inputText`, `android.pressKey`, `android.openBluetoothSettings`, `android.execShell` *(confirmation guarded)*, `android.installApk`, `android.pushFile`, `android.pullFile`, `android.captureScreenshot`, `android.captureLogcat`, `android.waitForUiElement`, `android.validateAppState` |
| **iPhone** | `ios.verifyConnected`, `ios.readDeviceInfo`, `ios.launchApp`, `ios.xcuitestTap`, `ios.captureScreenshot`, `ios.validateUiState`, `ios.waitForUiCondition` |
| **CarPlay** | `carplay.verifyAvailability`, `carplay.waitForConnection`, `carplay.waitForDisconnection`, `carplay.validateState`, `carplay.captureProjectionScreenshot`, `carplay.collectLogs` |
| **Bluetooth** | `bluetooth.enable`, `bluetooth.startDiscovery`, `bluetooth.waitForDevice`, `bluetooth.selectDevice`, `bluetooth.waitForPairingRequest`, `bluetooth.validatePasskey`, `bluetooth.verifyBonded`, `bluetooth.verifyConnected`, `bluetooth.disconnect` |
| **Diagnostics** | `diagnostics.startSession`, `diagnostics.stopSession`, `diagnostics.addAnnotation`, `diagnostics.collectEvidence` |
| **Control & Manual** | `control.waitFixed`, `control.waitForLogPattern`, `manual.confirmAction`, `manual.confirmPairing` |
