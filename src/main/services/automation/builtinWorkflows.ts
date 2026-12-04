import type { TestSuite, WorkflowDefinition } from '../../../shared/types/automation';

const NOW = '2026-12-04T00:00:00.000Z';

export const BUILTIN_SUITES: TestSuite[] = [
  {
    id: 'suite-bluetooth',
    name: 'Bluetooth Cross-Device Suite',
    description: 'Android HU <-> iPhone Bluetooth discovery, passkey validation, bonding, and profile checks.',
    tags: ['bluetooth', 'cross-device', 'hu'],
    createdAt: NOW,
    updatedAt: NOW
  },
  {
    id: 'suite-carplay',
    name: 'Apple CarPlay Scenarios',
    description: 'CarPlay connection, disconnect/reconnect recovery, cycle stability, and projection audio routing.',
    tags: ['carplay', 'ios', 'projection'],
    createdAt: NOW,
    updatedAt: NOW
  },
  {
    id: 'suite-hu-regression',
    name: 'Android HU Regression & Smoke',
    description: 'Single-device Android Automotive Head Unit sanity, diagnostics, UI & logcat validation.',
    tags: ['android', 'hu', 'smoke'],
    createdAt: NOW,
    updatedAt: NOW
  }
];

export const BUILTIN_WORKFLOWS: WorkflowDefinition[] = [
  {
    schemaVersion: '1.0',
    id: 'wf-builtin-bt-pairing',
    suiteId: 'suite-bluetooth',
    name: 'HU <-> iPhone Bluetooth Pairing (E2E)',
    description:
      'End-to-end Android HU + iPhone Bluetooth pairing workflow with diagnostics, passkey observation, manual gate, bond/profile checks, and evidence collection.',
    category: 'Bluetooth',
    tags: ['bluetooth', 'pairing', 'e2e', 'cross-device'],
    isBuiltin: true,
    devices: { android: 'selected-device', ios: 'selected-iphone' },
    variables: {
      bluetoothDeviceName: 'iPhone',
      expectedLogPattern: 'BOND_BONDED|BluetoothBondStateMachine'
    },
    timeoutMs: 300_000,
    steps: [
      {
        id: 'bt-1',
        title: 'Verify Android HU connected',
        action: 'device.verifyConnected',
        target: 'android',
        timeoutMs: 10000
      },
      {
        id: 'bt-2',
        title: 'Verify iPhone detected (where attached)',
        action: 'ios.verifyConnected',
        target: 'ios',
        params: { requireTrusted: true },
        timeoutMs: 10000
      },
      {
        id: 'bt-3',
        title: 'Enable Bluetooth on HU',
        action: 'bluetooth.enable',
        target: 'android',
        timeoutMs: 12000
      },
      {
        id: 'bt-4',
        title: 'Start Diagnostic Session & Multi-Buffer Logcat',
        action: 'diagnostics.startSession',
        target: 'all',
        params: { sessionName: 'Bluetooth Pairing E2E Capture' }
      },
      {
        id: 'bt-5',
        title: 'Capture Initial HU Screenshot',
        action: 'android.captureScreenshot',
        target: 'android',
        params: { label: 'bt-initial' }
      },
      {
        id: 'bt-6',
        title: 'Open Bluetooth Settings & Discovery on HU',
        action: 'bluetooth.startDiscovery',
        target: 'android',
        timeoutMs: 12000
      },
      {
        id: 'bt-7',
        title: 'Wait for iPhone in HU Scan/Logs',
        action: 'bluetooth.waitForDevice',
        target: 'android',
        params: { deviceName: '{{bluetoothDeviceName}}' },
        timeoutMs: 25000,
        retries: 1
      },
      {
        id: 'bt-8',
        title: 'Select iPhone on HU',
        action: 'bluetooth.selectDevice',
        target: 'android',
        params: { deviceName: '{{bluetoothDeviceName}}' },
        timeoutMs: 15000
      },
      {
        id: 'bt-9',
        title: 'Observe Pairing Request & 6-Digit Passkey',
        action: 'bluetooth.waitForPairingRequest',
        target: 'android',
        timeoutMs: 15000
      },
      {
        id: 'bt-10',
        title: 'Capture Pairing Dialog Screenshots (Parallel)',
        action: 'android.captureScreenshot',
        target: 'android',
        mode: 'parallel',
        parallelGroup: 'pairing-shots',
        params: { label: 'bt-pairing-dialog' }
      },
      {
        id: 'bt-11',
        title: 'Capture iPhone Screenshot if Supported (Parallel)',
        action: 'ios.captureScreenshot',
        target: 'ios',
        mode: 'parallel',
        parallelGroup: 'pairing-shots',
        params: { failIfUnsupported: false }
      },
      {
        id: 'bt-12',
        title: 'Confirm Matching Passkey on HU & iPhone',
        action: 'manual.confirmPairing',
        target: 'all',
        params: {
          instruction:
            'Confirm the 6-digit passkey matches on both the Android HU and iPhone, accept Pair on both devices, then click Confirm & Resume.'
        },
        timeoutMs: 180000
      },
      {
        id: 'bt-13',
        title: 'Verify HU Bluetooth Bonded State',
        action: 'bluetooth.verifyBonded',
        target: 'android',
        params: { deviceName: '{{bluetoothDeviceName}}' },
        timeoutMs: 20000,
        retries: 2,
        assertions: [
          {
            id: 'assert-bonded',
            type: 'bluetoothBonded',
            target: 'android',
            operator: 'true',
            expected: '{{bluetoothDeviceName}}',
            failureMessage: 'Android HU Bonded devices list did not include target device.'
          }
        ]
      },
      {
        id: 'bt-14',
        title: 'Verify Active Bluetooth Connection Profile',
        action: 'bluetooth.verifyConnected',
        target: 'android',
        timeoutMs: 15000
      },
      {
        id: 'bt-15',
        title: 'Collect Cross-Device Logs & Final HU Screenshot',
        action: 'android.captureLogcat',
        target: 'android',
        params: { filterRegex: 'Bluetooth|bt_|BOND_', maxLines: 400 }
      },
      {
        id: 'bt-16',
        title: 'Capture Final HU Screenshot',
        action: 'android.captureScreenshot',
        target: 'android',
        params: { label: 'bt-final-bonded' }
      },
      {
        id: 'bt-17',
        title: 'Stop Diagnostic Session',
        action: 'diagnostics.stopSession',
        target: 'all'
      }
    ]
  },
  {
    schemaVersion: '1.0',
    id: 'wf-builtin-cp-connect',
    suiteId: 'suite-carplay',
    name: 'CarPlay Scenario A: Connection & Evidence',
    description: 'Verifies HU & iPhone, monitors CarPlay handshake, validates CONNECTED state, captures HU projection screenshot & logs.',
    category: 'CarPlay',
    tags: ['carplay', 'connection', 'template'],
    isBuiltin: true,
    devices: { android: 'selected-device', ios: 'selected-iphone' },
    variables: {},
    steps: [
      { id: 'cpa-1', action: 'device.verifyConnected', target: 'android', title: 'Verify Android HU connected' },
      { id: 'cpa-2', action: 'ios.verifyConnected', target: 'ios', title: 'Verify iPhone connected', params: { requireTrusted: true } },
      { id: 'cpa-3', action: 'diagnostics.startSession', target: 'all', title: 'Start Diagnostic Session', params: { sessionName: 'CarPlay Scenario A' } },
      {
        id: 'cpa-4',
        action: 'manual.confirmAction',
        target: 'all',
        title: 'Initiate CarPlay Connection',
        params: {
          title: 'Initiate CarPlay Connection',
          instruction: 'Connect USB/Wireless CarPlay between the iPhone and HU and approve any lock-screen Allow CarPlay prompt.'
        },
        timeoutMs: 120000
      },
      { id: 'cpa-5', action: 'carplay.waitForConnection', target: 'all', title: 'Wait for CarPlay Connected State', timeoutMs: 30000 },
      { id: 'cpa-6', action: 'carplay.captureProjectionScreenshot', target: 'android', title: 'Capture HU CarPlay Projection Screenshot', params: { label: 'carplay-connected' } },
      { id: 'cpa-7', action: 'carplay.collectLogs', target: 'all', title: 'Collect CarPlay Logs & Signals' },
      { id: 'cpa-8', action: 'diagnostics.stopSession', target: 'all', title: 'Stop Diagnostic Session' }
    ]
  },
  {
    schemaVersion: '1.0',
    id: 'wf-builtin-cp-reconnect',
    suiteId: 'suite-carplay',
    name: 'CarPlay Scenario B: Disconnect & Reconnect',
    description: 'Establishes baseline CarPlay session, prompts disconnect/unplug, waits for DISCONNECTED, then validates reconnection.',
    category: 'CarPlay',
    tags: ['carplay', 'reconnect', 'template'],
    isBuiltin: true,
    devices: { android: 'selected-device', ios: 'selected-iphone' },
    variables: {},
    steps: [
      { id: 'cpb-1', action: 'device.verifyConnected', target: 'android', title: 'Verify HU online' },
      { id: 'cpb-2', action: 'diagnostics.startSession', target: 'all', title: 'Start Reconnect Session', params: { sessionName: 'CarPlay Disconnect/Reconnect' } },
      { id: 'cpb-3', action: 'carplay.captureProjectionScreenshot', target: 'android', title: 'Capture Baseline Screenshot', params: { label: 'cp-baseline' } },
      {
        id: 'cpb-4',
        action: 'manual.confirmAction',
        target: 'all',
        title: 'Disconnect CarPlay Cable/Wi-Fi',
        params: { title: 'Disconnect CarPlay', instruction: 'Unplug iPhone USB or disable Wireless CarPlay on HU, then click Confirm.' },
        timeoutMs: 120000
      },
      { id: 'cpb-5', action: 'carplay.waitForDisconnection', target: 'all', title: 'Observe CarPlay Disconnection', timeoutMs: 25000 },
      {
        id: 'cpb-6',
        action: 'manual.confirmAction',
        target: 'all',
        title: 'Reconnect CarPlay',
        params: { title: 'Reconnect CarPlay', instruction: 'Reconnect iPhone to HU and wait for CarPlay projection to resume, then click Confirm.' },
        timeoutMs: 120000
      },
      { id: 'cpb-7', action: 'carplay.waitForConnection', target: 'all', title: 'Validate CarPlay Recovery', timeoutMs: 30000 },
      { id: 'cpb-8', action: 'carplay.collectLogs', target: 'all', title: 'Collect Recovery Signals & Logs' },
      { id: 'cpb-9', action: 'diagnostics.stopSession', target: 'all', title: 'Stop Session' }
    ]
  },
  {
    schemaVersion: '1.0',
    id: 'wf-builtin-cp-stability',
    suiteId: 'suite-carplay',
    name: 'CarPlay Scenario C: Repeated Stability Cycles',
    description: 'Runs repeated connect/disconnect verification cycles tracking timings and failures.',
    category: 'CarPlay',
    tags: ['carplay', 'stability', 'cycles'],
    isBuiltin: true,
    devices: { android: 'selected-device', ios: 'selected-iphone' },
    variables: {},
    steps: [
      { id: 'cpc-1', action: 'device.verifyConnected', target: 'android', title: 'Verify HU Online' },
      { id: 'cpc-2', action: 'diagnostics.startSession', target: 'all', title: 'Start Stability Diagnostics', params: { sessionName: 'CarPlay Stability Cycles' } },
      { id: 'cpc-3', action: 'manual.confirmAction', target: 'all', title: 'Cycle 1 Connect', params: { title: 'Cycle 1', instruction: 'Perform CarPlay Cycle 1 connect & confirm once projection appears.' }, timeoutMs: 120000 },
      { id: 'cpc-4', action: 'carplay.waitForConnection', target: 'all', title: 'Verify Cycle 1 Connected', timeoutMs: 30000 },
      { id: 'cpc-5', action: 'manual.confirmAction', target: 'all', title: 'Cycle 1 Disconnect & Cycle 2 Reconnect', params: { title: 'Cycle 2', instruction: 'Disconnect and reconnect CarPlay once more, then confirm.' }, timeoutMs: 120000 },
      { id: 'cpc-6', action: 'carplay.waitForConnection', target: 'all', title: 'Verify Cycle 2 Connected', timeoutMs: 30000 },
      { id: 'cpc-7', action: 'diagnostics.collectEvidence', target: 'all', title: 'Collect Stability Evidence' },
      { id: 'cpc-8', action: 'diagnostics.stopSession', target: 'all', title: 'Stop Session' }
    ]
  },
  {
    schemaVersion: '1.0',
    id: 'wf-builtin-cp-audio',
    suiteId: 'suite-carplay',
    name: 'CarPlay Scenario D: Projection Audio Routing',
    description: 'Monitors Android AudioPolicy/CarAudio focus & route logs during active CarPlay audio playback.',
    category: 'CarPlay',
    tags: ['carplay', 'audio', 'routing'],
    isBuiltin: true,
    devices: { android: 'selected-device', ios: 'selected-iphone' },
    variables: { expectedLogPattern: 'AudioFocus|CarAudio|AudioPolicy|setForceUse' },
    steps: [
      { id: 'cpd-1', action: 'device.verifyConnected', target: 'android', title: 'Verify HU Online' },
      { id: 'cpd-2', action: 'diagnostics.startSession', target: 'all', title: 'Start Audio Diagnostics', params: { sessionName: 'CarPlay Projection Audio' } },
      { id: 'cpd-3', action: 'carplay.validateState', target: 'all', title: 'Validate CarPlay Session Active', params: { expectedState: 'CONNECTED' } },
      { id: 'cpd-4', action: 'control.waitForLogPattern', target: 'android', title: 'Monitor Audio Routing Logs', params: { pattern: '{{expectedLogPattern}}' }, timeoutMs: 30000 },
      { id: 'cpd-5', action: 'android.captureLogcat', target: 'android', title: 'Save Audio Routing Snippet', params: { filterRegex: 'AudioFocus|CarAudio|AudioPolicy|CarPlay', maxLines: 300 } },
      { id: 'cpd-6', action: 'diagnostics.stopSession', target: 'all', title: 'Stop Session' }
    ]
  },
  {
    schemaVersion: '1.0',
    id: 'wf-builtin-hu-smoke',
    suiteId: 'suite-hu-regression',
    name: 'Android HU Health, Bluetooth & Screenshot Smoke',
    description: 'Single-device real HU workflow: verifies ADB online, captures diagnostics, enables Bluetooth check, takes screenshot & logs.',
    category: 'Android HU',
    tags: ['android', 'hu', 'smoke'],
    isBuiltin: true,
    devices: { android: 'selected-device' },
    variables: { packageName: 'com.android.settings' },
    steps: [
      {
        id: 'hu-1',
        action: 'device.verifyConnected',
        target: 'android',
        title: 'Verify Android HU Online',
        assertions: [{ id: 'a-hu-1', type: 'deviceConnected', target: 'android', operator: 'true', expected: 'true' }]
      },
      { id: 'hu-2', action: 'device.readMetadata', target: 'android', title: 'Read HU Device Metadata', saveOutputAs: 'huMetadata' },
      { id: 'hu-3', action: 'diagnostics.startSession', target: 'all', title: 'Start HU Smoke Session', params: { sessionName: 'HU Smoke Automated Capture' } },
      { id: 'hu-4', action: 'android.launchApp', target: 'android', title: 'Launch Settings on HU', params: { packageName: '{{packageName}}' } },
      { id: 'hu-5', action: 'control.waitFixed', target: 'all', title: 'Wait for UI Settle', params: { delayMs: 1200 } },
      {
        id: 'hu-6',
        action: 'android.captureScreenshot',
        target: 'android',
        title: 'Capture Settings Screenshot',
        params: { label: 'hu-settings' },
        assertions: [{ id: 'a-hu-shot', type: 'screenshotCaptured', operator: 'true', expected: 'true' }]
      },
      { id: 'hu-7', action: 'android.captureLogcat', target: 'android', title: 'Save Logcat Evidence', params: { filterRegex: 'Bluetooth|CarService|ActivityManager', maxLines: 200 } },
      { id: 'hu-8', action: 'diagnostics.collectEvidence', target: 'all', title: 'Collect HU Diagnostics Snapshot' },
      { id: 'hu-9', action: 'diagnostics.stopSession', target: 'all', title: 'Stop Diagnostic Session' }
    ]
  }
];
