import type { ManagedDevice } from '../../../shared/types/device';
import type {
  CarPlayScenarioDefinition,
  CarPlayScenarioExecutionResult,
  CarPlayScenarioId,
  CarPlayScenarioStepResult
} from '../../../shared/types/iosCarplay';
import type { DeviceRegistry } from '../device/deviceRegistry';
import type { DiagnosticSessionService } from '../diagnostics/diagnosticSessionService';
import type { IOSDiagnosticsService } from '../ios/iosDiagnosticsService';
import type { CarPlayService } from './carplayService';

export const CARPLAY_SCENARIOS: CarPlayScenarioDefinition[] = [
  {
    id: 'scenario-a-detection',
    title: 'Scenario A: iPhone Detection & Trust Validation',
    description: 'Detects physical USB/Wi-Fi iPhone, reads iOS metadata, validates pairing trust, and logs device attachment.',
    prerequisites: ['libimobiledevice installed (idevice_id, ideviceinfo, idevicepair)', 'Physical iPhone attached via USB'],
    steps: [
      'Refresh iOS & Android fleet discovery',
      'Identify connected Apple iPhone metadata (UDID, model, iOS version, build)',
      'Validate pairing / Trust This Computer status',
      'Record verification outcome into workbench events'
    ]
  },
  {
    id: 'scenario-b-connection',
    title: 'Scenario B: CarPlay Connection Monitoring',
    description: 'Starts a unified diagnostic session, monitors HU Logcat & iPhone syslog, and tracks CarPlay state transitions.',
    prerequisites: ['Online Android HU', 'Connected/Trusted iPhone', 'Physical USB or Wireless CarPlay pairing'],
    steps: [
      'Verify Android HU ADB connectivity',
      'Verify iPhone connectivity & start iPhone syslog where supported',
      'Start unified Diagnostic Session & multi-buffer HU Logcat',
      'Manual Gate: Initiate CarPlay connection on HU / iPhone',
      'Monitor CarPlay state machine transitions & capture evidence'
    ]
  },
  {
    id: 'scenario-c-reconnect',
    title: 'Scenario C: CarPlay Disconnect / Reconnect Recovery',
    description: 'Guides disconnect -> unplug detection -> reconnect -> session recovery timeline and summary export.',
    prerequisites: ['Active or paired Android HU + iPhone bench'],
    steps: [
      'Verify baseline HU & iPhone connectivity',
      'Start Diagnostic Session & capture pre-disconnect snapshot',
      'Manual Gate: Unplug iPhone USB (or disable Wireless CarPlay) and verify disconnection detection',
      'Manual Gate: Reconnect iPhone and observe CarPlay recovery'
    ]
  },
  {
    id: 'scenario-d-failure',
    title: 'Scenario D: CarPlay Failure Investigation',
    description: 'Captures CarPlay handshake/projection failure logs, Bluetooth/Wi-Fi errors, and exports diagnostic bundle.',
    prerequisites: ['Online Android HU (iPhone optional for HU-only failure logs)'],
    steps: [
      'Start Diagnostic Session with multi-buffer HU Logcat',
      'Monitor CarPlay, iAP2, Bluetooth & Projection failure signals',
      'Inspect detected events & error counts in Diagnostic Timeline',
      'Save diagnostic session for comparison or export bundle'
    ]
  }
];

export class CarPlayScenarioService {
  private readonly registry: DeviceRegistry;
  private readonly carplay: CarPlayService;
  private readonly sessions: DiagnosticSessionService;
  private readonly iosDiag: IOSDiagnosticsService;

  constructor(deps: {
    registry: DeviceRegistry;
    carplay: CarPlayService;
    sessions: DiagnosticSessionService;
    iosDiag: IOSDiagnosticsService;
  }) {
    this.registry = deps.registry;
    this.carplay = deps.carplay;
    this.sessions = deps.sessions;
    this.iosDiag = deps.iosDiag;
  }

  listScenarios(): CarPlayScenarioDefinition[] {
    return CARPLAY_SCENARIOS;
  }

  async runScenario(
    scenarioId: CarPlayScenarioId,
    androidDeviceId?: string,
    iosDeviceId?: string
  ): Promise<CarPlayScenarioExecutionResult> {
    const startedAt = new Date().toISOString();
    const runId = `cp-run-${Date.now()}`;
    const def = CARPLAY_SCENARIOS.find((s) => s.id === scenarioId);
    if (!def) {
      throw new Error(`Unknown CarPlay scenario: ${scenarioId}`);
    }

    const devices = await this.registry.refreshAll();
    const hu: ManagedDevice | undefined = androidDeviceId
      ? devices.find((d) => d.id === androidDeviceId)
      : devices.find((d) => d.platform === 'android' && d.connectionState === 'online');
    const iphone: ManagedDevice | undefined = iosDeviceId
      ? devices.find((d) => d.id === iosDeviceId)
      : devices.find((d) => d.platform === 'ios');

    const steps: CarPlayScenarioStepResult[] = [];
    const now = () => new Date().toISOString();

    if (scenarioId === 'scenario-a-detection') {
      const caps = await this.registry.getEnvironmentCapabilities();
      steps.push({
        stepNumber: 1,
        title: 'Check iOS Discovery Toolchain',
        status: caps.ios.ideviceIdAvailable ? 'passed' : 'blocked',
        timestamp: now(),
        detail: caps.ios.ideviceIdAvailable
          ? 'libimobiledevice tools available on host.'
          : `Missing host tools: ${caps.ios.missingTools.join(', ')}`
      });

      if (!iphone) {
        steps.push({
          stepNumber: 2,
          title: 'Detect Connected iPhone',
          status: caps.ios.ideviceIdAvailable ? 'failed' : 'blocked',
          timestamp: now(),
          detail: caps.ios.ideviceIdAvailable
            ? 'No physical iPhone detected via usbmuxd. Connect iPhone over USB and unlock.'
            : 'Cannot query physical iPhone without libimobiledevice.'
        });
        return {
          runId,
          scenarioId,
          title: def.title,
          status: 'blocked',
          startedAt,
          completedAt: now(),
          iosDeviceId: undefined,
          carplayStateAtEnd: this.carplay.getSnapshot().state,
          steps,
          summary: 'Blocked: Install libimobiledevice (`brew install libimobiledevice usbmuxd`) and attach an iPhone.'
        };
      }

      steps.push({
        stepNumber: 2,
        title: 'Retrieve iPhone Metadata',
        status: 'passed',
        timestamp: now(),
        detail: `${iphone.name} (${iphone.model}, ${iphone.osVersion ?? 'iOS unknown'}, serial ${iphone.serial})`
      });
      steps.push({
        stepNumber: 3,
        title: 'Validate Pairing / Trust State',
        status: iphone.paired ? 'passed' : 'pending-manual',
        timestamp: now(),
        detail: iphone.paired
          ? 'Device trust pairing validated.'
          : 'iPhone is not trusted yet. Tap "Trust This Computer" on iPhone screen.'
      });

      return {
        runId,
        scenarioId,
        title: def.title,
        status: iphone.paired ? 'completed' : 'awaiting-manual',
        startedAt,
        completedAt: now(),
        iosDeviceId: iphone.id,
        carplayStateAtEnd: this.carplay.getSnapshot().state,
        steps,
        summary: iphone.paired
          ? `Verified iPhone ${iphone.name} (${iphone.serial}) and validated pairing trust.`
          : `Detected ${iphone.name}, waiting for manual Trust confirmation on iPhone.`
      };
    }

    // Scenarios B, C, D start a real Diagnostic Session when an online HU exists
    steps.push({
      stepNumber: 1,
      title: 'Verify Android Head Unit ADB Connection',
      status: hu && hu.connectionState === 'online' ? 'passed' : 'blocked',
      timestamp: now(),
      detail: hu ? `${hu.name} (${hu.serial}, ${hu.connectionState})` : 'No online Android HU detected.'
    });

    if (scenarioId !== 'scenario-d-failure') {
      steps.push({
        stepNumber: 2,
        title: 'Verify iPhone Companion Connectivity',
        status: iphone ? (iphone.paired ? 'passed' : 'pending-manual') : 'blocked',
        timestamp: now(),
        detail: iphone
          ? `${iphone.name} (${iphone.connectionState})`
          : 'No physical iPhone detected on workstation.'
      });
    }

    let sessionId: string | undefined;
    if (hu && hu.connectionState === 'online') {
      const sess = this.sessions.startSession(hu.id, `${def.title} (${new Date().toLocaleTimeString()})`);
      sessionId = sess.id;
      steps.push({
        stepNumber: steps.length + 1,
        title: 'Start Diagnostic Session & Multi-Buffer HU Logcat',
        status: 'passed',
        timestamp: now(),
        detail: `Session ${sess.id} recording HU Logcat streams.`
      });

      if (iphone && iphone.paired) {
        const sysRes = await this.iosDiag.startSyslog(iphone.serial);
        steps.push({
          stepNumber: steps.length + 1,
          title: 'Start iPhone Syslog Stream',
          status: sysRes.ok ? 'passed' : 'failed',
          timestamp: now(),
          detail: sysRes.message
        });
      }
    }

    if (scenarioId === 'scenario-b-connection' || scenarioId === 'scenario-c-reconnect') {
      steps.push({
        stepNumber: steps.length + 1,
        title:
          scenarioId === 'scenario-b-connection'
            ? 'Manual Step: Initiate CarPlay Session on HU & iPhone'
            : 'Manual Step: Disconnect & Reconnect iPhone CarPlay Cable/Wi-Fi',
        status: 'pending-manual',
        timestamp: now(),
        detail:
          'Approve any iOS lock-screen / CarPlay prompts manually. CarPlayService monitors HU/iPhone logs and updates state in real time.'
      });
    }

    const blocked = steps.some((s) => s.status === 'blocked');
    const pendingManual = steps.some((s) => s.status === 'pending-manual');

    return {
      runId,
      scenarioId,
      title: def.title,
      status: blocked ? 'blocked' : pendingManual ? 'awaiting-manual' : 'completed',
      startedAt,
      sessionId,
      androidDeviceId: hu?.id,
      iosDeviceId: iphone?.id,
      carplayStateAtEnd: this.carplay.getSnapshot().state,
      steps,
      summary: blocked
        ? 'Scenario partially blocked by missing hardware/tools; available monitoring steps started.'
        : 'Diagnostic monitoring active. Follow manual CarPlay step and inspect Live CarPlay State & Timeline.'
    };
  }
}
