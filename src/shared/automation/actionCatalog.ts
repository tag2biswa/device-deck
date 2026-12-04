import type { ActionDefinition } from '../types/automation';

export const REGISTERED_ACTIONS: ActionDefinition[] = [
  // Device Management
  {
    action: 'device.verifyConnected',
    category: 'device',
    label: 'Verify Device Connected',
    description: 'Verifies target Android HU or iPhone is currently online/paired via DeviceRegistry.',
    defaultTarget: 'android',
    params: [{ name: 'requirePaired', label: 'Require Paired (iOS)', type: 'boolean', defaultValue: false }]
  },
  {
    action: 'device.waitForConnection',
    category: 'device',
    label: 'Wait for Device',
    description: 'Polls DeviceRegistry until the target device reports online/connected.',
    defaultTarget: 'android',
    params: [{ name: 'pollIntervalMs', label: 'Poll Interval (ms)', type: 'number', defaultValue: 1000 }]
  },
  {
    action: 'device.reconnect',
    category: 'device',
    label: 'Reconnect Device',
    description: 'Invokes AndroidDeviceManager.reconnectDevice or refreshes iOS fleet discovery.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'device.readMetadata',
    category: 'device',
    label: 'Read Device Metadata',
    description: 'Reads live model, serial/UDID, OS version, SDK, and capabilities into step output.',
    defaultTarget: 'android',
    params: []
  },

  // Android HU
  {
    action: 'android.launchApp',
    category: 'android',
    label: 'Launch Android App',
    description: 'Launches package on Android HU using AndroidAppService.',
    defaultTarget: 'android',
    params: [{ name: 'packageName', label: 'Package Name', type: 'string', required: true, placeholder: 'com.android.settings' }]
  },
  {
    action: 'android.stopApp',
    category: 'android',
    label: 'Force-Stop Android App',
    description: 'Stops package on Android HU using AndroidAppService.',
    defaultTarget: 'android',
    params: [{ name: 'packageName', label: 'Package Name', type: 'string', required: true, placeholder: 'com.example.app' }]
  },
  {
    action: 'android.tap',
    category: 'android',
    label: 'Tap Coordinates',
    description: 'Sends tap input through AndroidScreenService.',
    defaultTarget: 'android',
    params: [
      { name: 'x', label: 'X', type: 'number', required: true, defaultValue: 500 },
      { name: 'y', label: 'Y', type: 'number', required: true, defaultValue: 500 }
    ]
  },
  {
    action: 'android.swipe',
    category: 'android',
    label: 'Swipe Gesture',
    description: 'Sends swipe gesture through AndroidScreenService.',
    defaultTarget: 'android',
    params: [
      { name: 'x1', label: 'X1', type: 'number', defaultValue: 500 },
      { name: 'y1', label: 'Y1', type: 'number', defaultValue: 1400 },
      { name: 'x2', label: 'X2', type: 'number', defaultValue: 500 },
      { name: 'y2', label: 'Y2', type: 'number', defaultValue: 400 },
      { name: 'durationMs', label: 'Duration (ms)', type: 'number', defaultValue: 300 }
    ]
  },
  {
    action: 'android.longPress',
    category: 'android',
    label: 'Long Press Coordinates',
    description: 'Performs sustained press at (x, y) via AndroidScreenService swipe hold.',
    defaultTarget: 'android',
    params: [
      { name: 'x', label: 'X', type: 'number', defaultValue: 500 },
      { name: 'y', label: 'Y', type: 'number', defaultValue: 500 },
      { name: 'durationMs', label: 'Hold Duration (ms)', type: 'number', defaultValue: 900 }
    ]
  },
  {
    action: 'android.inputText',
    category: 'android',
    label: 'Input Text',
    description: 'Types text string into focused Android input field.',
    defaultTarget: 'android',
    params: [{ name: 'text', label: 'Text', type: 'string', required: true, placeholder: 'AutoLab' }]
  },
  {
    action: 'android.pressKey',
    category: 'android',
    label: 'Press Hardware Key',
    description: 'Sends Android keyevent (HOME, BACK, APP_SWITCH, ENTER, etc.).',
    defaultTarget: 'android',
    params: [
      {
        name: 'key',
        label: 'Keycode',
        type: 'select',
        defaultValue: 'KEYCODE_HOME',
        options: [
          'KEYCODE_HOME',
          'KEYCODE_BACK',
          'KEYCODE_APP_SWITCH',
          'KEYCODE_ENTER',
          'KEYCODE_DEL',
          'KEYCODE_VOLUME_UP',
          'KEYCODE_VOLUME_DOWN',
          'KEYCODE_POWER'
        ]
      }
    ]
  },
  {
    action: 'android.openBluetoothSettings',
    category: 'android',
    label: 'Open Bluetooth Settings',
    description: 'Opens android.settings.BLUETOOTH_SETTINGS activity on the HU via approved command.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'android.execShell',
    category: 'android',
    label: 'Execute Safe Shell Command',
    description: 'Runs a tokenized single ADB shell command through AndroidDeviceManager (no chaining).',
    defaultTarget: 'android',
    destructive: true,
    params: [{ name: 'command', label: 'Shell Command', type: 'string', required: true, placeholder: 'dumpsys bluetooth_manager' }]
  },
  {
    action: 'android.installApk',
    category: 'android',
    label: 'Install APK',
    description: 'Installs APK onto HU via AndroidAppService.',
    defaultTarget: 'android',
    params: [
      { name: 'apkPath', label: 'Local APK Path', type: 'string', required: true, placeholder: '{{apkPath}}' },
      { name: 'updateExisting', label: 'Replace Existing (-r)', type: 'boolean', defaultValue: true }
    ]
  },
  {
    action: 'android.pushFile',
    category: 'android',
    label: 'Push File to HU',
    description: 'Uploads a local file to remote Android directory via AndroidFileService.',
    defaultTarget: 'android',
    params: [
      { name: 'localPath', label: 'Local File Path', type: 'string', required: true },
      { name: 'remoteDir', label: 'Remote Directory', type: 'string', defaultValue: '/sdcard/Download' },
      { name: 'overwrite', label: 'Overwrite if exists', type: 'boolean', defaultValue: false }
    ]
  },
  {
    action: 'android.pullFile',
    category: 'android',
    label: 'Pull File from HU',
    description: 'Downloads remote Android file to execution artifacts directory via AndroidFileService.',
    defaultTarget: 'android',
    params: [
      { name: 'remotePath', label: 'Remote File Path', type: 'string', required: true },
      { name: 'localDir', label: 'Local Directory (blank = run folder)', type: 'string', defaultValue: '' }
    ]
  },
  {
    action: 'android.captureScreenshot',
    category: 'android',
    label: 'Capture HU Screenshot',
    description: 'Captures PNG screenshot through DeviceRegistry and saves artifact to execution folder.',
    defaultTarget: 'android',
    params: [{ name: 'label', label: 'Label', type: 'string', defaultValue: 'hu-shot' }]
  },
  {
    action: 'android.captureLogcat',
    category: 'android',
    label: 'Capture Logcat Snapshot',
    description: 'Saves current bounded AndroidLogcatService buffer (optionally filtered) as execution artifact.',
    defaultTarget: 'android',
    params: [
      { name: 'filterRegex', label: 'Filter Regex (optional)', type: 'string', defaultValue: '' },
      { name: 'maxLines', label: 'Max Lines', type: 'number', defaultValue: 250 }
    ]
  },
  {
    action: 'android.waitForUiElement',
    category: 'android',
    label: 'Wait for UI Text/Element',
    description: 'Dumps HU UI hierarchy (`uiautomator dump`) via AndroidDeviceManager until text/resource-id appears.',
    defaultTarget: 'android',
    params: [{ name: 'textOrId', label: 'Text or Resource ID', type: 'string', required: true, placeholder: 'Pair new device' }]
  },
  {
    action: 'android.validateAppState',
    category: 'android',
    label: 'Validate App State',
    description: 'Checks whether package is installed and inspects foreground activity via AndroidAppService & Diagnostics.',
    defaultTarget: 'android',
    params: [
      { name: 'packageName', label: 'Package Name', type: 'string', required: true },
      { name: 'requireForeground', label: 'Must be Foreground', type: 'boolean', defaultValue: false }
    ]
  },

  // iPhone
  {
    action: 'ios.verifyConnected',
    category: 'iphone',
    label: 'Verify iPhone Connected',
    description: 'Verifies iPhone presence and trust state via IOSDeviceService.',
    defaultTarget: 'ios',
    params: [{ name: 'requireTrusted', label: 'Require Trusted', type: 'boolean', defaultValue: true }]
  },
  {
    action: 'ios.readDeviceInfo',
    category: 'iphone',
    label: 'Read iPhone Metadata',
    description: 'Reads UDID, model, iOS version, build version, and trust state.',
    defaultTarget: 'ios',
    params: []
  },
  {
    action: 'ios.launchApp',
    category: 'iphone',
    label: 'Launch iPhone App (XCUITest)',
    description: 'Launches iOS bundleId via IOSAutomationService (requires reachable WDA/Appium).',
    defaultTarget: 'ios',
    params: [{ name: 'bundleId', label: 'Bundle ID', type: 'string', defaultValue: 'com.apple.Preferences' }]
  },
  {
    action: 'ios.xcuitestTap',
    category: 'iphone',
    label: 'iPhone Tap (WDA/XCUITest)',
    description: 'Taps coordinates inside normal iPhone UI via IOSAutomationService.',
    defaultTarget: 'ios',
    params: [
      { name: 'x', label: 'X', type: 'number', defaultValue: 200 },
      { name: 'y', label: 'Y', type: 'number', defaultValue: 300 }
    ]
  },
  {
    action: 'ios.captureScreenshot',
    category: 'iphone',
    label: 'Capture iPhone Screenshot',
    description: 'Captures static iPhone screenshot via IOSScreenService (WDA / DDI / simctl); records unavailable if unsupported.',
    defaultTarget: 'ios',
    params: [{ name: 'failIfUnsupported', label: 'Fail Step if Unsupported', type: 'boolean', defaultValue: false }]
  },
  {
    action: 'ios.validateUiState',
    category: 'iphone',
    label: 'Validate iPhone UI Text (WDA)',
    description: 'Validates expected text in iPhone XCUITest accessibility hierarchy.',
    defaultTarget: 'ios',
    params: [{ name: 'expectedText', label: 'Expected Text', type: 'string', required: true }]
  },
  {
    action: 'ios.waitForUiCondition',
    category: 'iphone',
    label: 'Wait for iPhone UI Element (WDA)',
    description: 'Waits for accessibility name/label via IOSAutomationService.',
    defaultTarget: 'ios',
    params: [{ name: 'elementName', label: 'Element Name', type: 'string', required: true }]
  },

  // CarPlay
  {
    action: 'carplay.verifyAvailability',
    category: 'carplay',
    label: 'Verify CarPlay Monitoring Ready',
    description: 'Checks CarPlayService availability plus Android HU / iPhone bench prerequisites.',
    defaultTarget: 'all',
    params: []
  },
  {
    action: 'carplay.waitForConnection',
    category: 'carplay',
    label: 'Wait for CarPlay Connected',
    description: 'Monitors CarPlayService state until CONNECTED (observed or inferred).',
    defaultTarget: 'all',
    params: []
  },
  {
    action: 'carplay.waitForDisconnection',
    category: 'carplay',
    label: 'Wait for CarPlay Disconnected',
    description: 'Monitors CarPlayService state until DISCONNECTED.',
    defaultTarget: 'all',
    params: []
  },
  {
    action: 'carplay.validateState',
    category: 'carplay',
    label: 'Validate CarPlay Session State',
    description: 'Checks current CarPlayService state matches expected state.',
    defaultTarget: 'all',
    params: [
      {
        name: 'expectedState',
        label: 'Expected State',
        type: 'select',
        defaultValue: 'CONNECTED',
        options: ['CONNECTED', 'DISCONNECTED', 'CONNECTING', 'DEVICE_DETECTED', 'CONNECTION_FAILED']
      }
    ]
  },
  {
    action: 'carplay.captureProjectionScreenshot',
    category: 'carplay',
    label: 'Capture HU CarPlay Projection Screenshot',
    description: 'Captures Android HU screen artifact showing projected CarPlay receiver view.',
    defaultTarget: 'android',
    params: [{ name: 'label', label: 'Label', type: 'string', defaultValue: 'carplay-hu-projection' }]
  },
  {
    action: 'carplay.collectLogs',
    category: 'carplay',
    label: 'Collect CarPlay Logs & Signals',
    description: 'Exports matching CarPlay/iAP2/Audio/Projection logs and CarPlayLifecycleSignals.',
    defaultTarget: 'all',
    params: []
  },

  // Bluetooth
  {
    action: 'bluetooth.enable',
    category: 'bluetooth',
    label: 'Enable Bluetooth (HU)',
    description: 'Enables Bluetooth adapter on Android HU (`svc bluetooth enable`) via AndroidDeviceManager.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'bluetooth.startDiscovery',
    category: 'bluetooth',
    label: 'Start Bluetooth Discovery / Pairing UI',
    description: 'Opens HU Bluetooth settings and triggers scan/discovery intent where permitted.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'bluetooth.waitForDevice',
    category: 'bluetooth',
    label: 'Wait for Bluetooth Device in Scan/Logs',
    description: 'Searches `dumpsys bluetooth_manager` & logcat for target Bluetooth device name.',
    defaultTarget: 'android',
    params: [{ name: 'deviceName', label: 'BT Device Name', type: 'string', defaultValue: '{{bluetoothDeviceName}}' }]
  },
  {
    action: 'bluetooth.selectDevice',
    category: 'bluetooth',
    label: 'Select Bluetooth Device (HU UI Tap)',
    description: 'Inspects HU UI XML (`uiautomator dump`) for device name and taps matching bounds if found.',
    defaultTarget: 'android',
    params: [{ name: 'deviceName', label: 'BT Device Name', type: 'string', defaultValue: '{{bluetoothDeviceName}}' }]
  },
  {
    action: 'bluetooth.waitForPairingRequest',
    category: 'bluetooth',
    label: 'Wait for Pairing Request & Passkey',
    description: 'Polls HU logcat and UI hierarchy for Bluetooth pairing dialog / passkey.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'bluetooth.validatePasskey',
    category: 'bluetooth',
    label: 'Observe Pairing Passkey',
    description: 'Extracts observable 6-digit passkey from HU UI/logcat into runtime variable `observedPasskey`.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'bluetooth.verifyBonded',
    category: 'bluetooth',
    label: 'Verify Bluetooth Bonded State',
    description: 'Checks `dumpsys bluetooth_manager` Bonded devices list on Android HU (real verification, not UI click).',
    defaultTarget: 'android',
    params: [{ name: 'deviceName', label: 'Expected Device Name (optional)', type: 'string', defaultValue: '' }]
  },
  {
    action: 'bluetooth.verifyConnected',
    category: 'bluetooth',
    label: 'Verify Bluetooth Profile Connected',
    description: 'Checks active HFP/A2DP/GATT profile connection in `dumpsys bluetooth_manager`.',
    defaultTarget: 'android',
    params: []
  },
  {
    action: 'bluetooth.disconnect',
    category: 'bluetooth',
    label: 'Toggle/Disconnect Bluetooth',
    description: 'Disables or resets HU Bluetooth connection cleanly when requested.',
    defaultTarget: 'android',
    destructive: true,
    params: []
  },

  // Diagnostics
  {
    action: 'diagnostics.startSession',
    category: 'diagnostics',
    label: 'Start Diagnostic Session',
    description: 'Starts a Phase 3 Diagnostic Session & multi-buffer HU Logcat capture.',
    defaultTarget: 'all',
    params: [{ name: 'sessionName', label: 'Session Name', type: 'string', defaultValue: 'Automation Capture' }]
  },
  {
    action: 'diagnostics.stopSession',
    category: 'diagnostics',
    label: 'Stop Diagnostic Session',
    description: 'Stops active Phase 3 Diagnostic Session cleanly.',
    defaultTarget: 'all',
    params: []
  },
  {
    action: 'diagnostics.addAnnotation',
    category: 'diagnostics',
    label: 'Add Diagnostic Annotation',
    description: 'Writes timestamped bookmark/note into active Diagnostic Session.',
    defaultTarget: 'all',
    params: [
      { name: 'title', label: 'Title', type: 'string', required: true },
      { name: 'note', label: 'Note', type: 'string', defaultValue: '' }
    ]
  },
  {
    action: 'diagnostics.collectEvidence',
    category: 'diagnostics',
    label: 'Collect Cross-Device Evidence Bundle',
    description: 'Snapshots HU diagnostics, CarPlay state, recent logs, and Bluetooth dumpsys into run folder.',
    defaultTarget: 'all',
    params: []
  },

  // Control / Wait / Manual Intervention
  {
    action: 'control.waitFixed',
    category: 'control',
    label: 'Fixed Delay Wait',
    description: 'Waits for configured milliseconds cleanly with cancellation support.',
    defaultTarget: 'all',
    params: [{ name: 'delayMs', label: 'Delay (ms)', type: 'number', defaultValue: 1500 }]
  },
  {
    action: 'control.waitForLogPattern',
    category: 'control',
    label: 'Wait for Log Pattern',
    description: 'Monitors Android Logcat buffer until regex matches.',
    defaultTarget: 'android',
    params: [{ name: 'pattern', label: 'Regex Pattern', type: 'string', required: true, defaultValue: '{{expectedLogPattern}}' }]
  },
  {
    action: 'manual.confirmAction',
    category: 'manual',
    label: 'Manual Intervention Gate',
    description: 'Pauses workflow, surfaces instruction banner & relevant device context, and waits for engineer confirmation.',
    defaultTarget: 'all',
    requiresManual: true,
    params: [
      { name: 'title', label: 'Prompt Title', type: 'string', defaultValue: 'Manual Confirmation Required' },
      { name: 'instruction', label: 'Engineer Instruction', type: 'string', required: true }
    ]
  },
  {
    action: 'manual.confirmPairing',
    category: 'manual',
    label: 'Manual Bluetooth Pairing Passkey Gate',
    description: 'Displays observed HU passkey and pauses until engineer confirms matching pairing on iPhone & HU.',
    defaultTarget: 'all',
    requiresManual: true,
    params: [
      {
        name: 'instruction',
        label: 'Instruction',
        type: 'string',
        defaultValue: 'Verify matching 6-digit Bluetooth passkey on iPhone & HU, tap Pair on both devices, then click Confirm & Resume.'
      }
    ]
  }
];
