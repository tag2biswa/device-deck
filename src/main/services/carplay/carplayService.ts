import { EventEmitter } from 'node:events';
import { buildCarplayFilterPattern } from '../../../shared/diagnostics/logProfiles';
import type { DeviceLifecycleEvent, DiagnosticLogEntry } from '../../../shared/types/device';
import type {
  CarPlayConnectionState,
  CarPlayLifecycleSignal,
  CarPlayStateSnapshot,
  CarPlayTransportType,
  EvidenceConfidence
} from '../../../shared/types/iosCarplay';
import type { StructuredLogger } from '../logging/structuredLogger';

export class CarPlayService extends EventEmitter {
  private readonly logger: StructuredLogger;
  private customTags: string[] = [];
  private snapshot: CarPlayStateSnapshot = {
    state: 'DISCONNECTED',
    transport: 'unknown',
    evidenceMode: 'inferred',
    confidence: 'low',
    detectionMethod: 'initial-idle',
    reason: 'No active CarPlay session signals observed.',
    lastTransitionAt: new Date().toISOString(),
    recentSignals: []
  };
  private seq = 0;

  constructor(logger: StructuredLogger, customTags: string[] = []) {
    super();
    this.logger = logger;
    this.customTags = customTags;
  }

  setCustomTags(tags: string[]): void {
    this.customTags = [...tags];
  }

  getSnapshot(): CarPlayStateSnapshot {
    return {
      ...this.snapshot,
      recentSignals: [...this.snapshot.recentSignals]
    };
  }

  resetState(): CarPlayStateSnapshot {
    this.snapshot = {
      state: 'DISCONNECTED',
      transport: 'unknown',
      evidenceMode: 'inferred',
      confidence: 'medium',
      detectionMethod: 'manual-reset',
      reason: 'CarPlay session monitor reset by engineer.',
      lastTransitionAt: new Date().toISOString(),
      recentSignals: []
    };
    this.emit('state', this.getSnapshot());
    return this.getSnapshot();
  }

  setManualHint(state: CarPlayConnectionState, note?: string): CarPlayStateSnapshot {
    return this.transition(
      state,
      this.snapshot.transport,
      'observed',
      'high',
      'manual-engineer-confirmation',
      'workbench:manual',
      note?.trim() || `Engineer confirmed CarPlay state: ${state}`
    );
  }

  private transition(
    toState: CarPlayConnectionState,
    transport: CarPlayTransportType,
    evidenceMode: 'observed' | 'inferred',
    confidence: EvidenceConfidence,
    detectionMethod: string,
    sourceDeviceId: string,
    description: string,
    evidenceRef?: string
  ): CarPlayStateSnapshot {
    const now = new Date().toISOString();
    const fromState = this.snapshot.state;

    const signal: CarPlayLifecycleSignal = {
      id: `cp-sig-${Date.now()}-${++this.seq}`,
      timestamp: now,
      sourceDeviceId,
      fromState,
      toState,
      transport,
      evidenceMode,
      confidence,
      detectionMethod,
      description,
      evidenceRef
    };

    const nextTransport = transport !== 'unknown' ? transport : this.snapshot.transport;
    const recentSignals = [signal, ...this.snapshot.recentSignals].slice(0, 80);

    this.snapshot = {
      ...this.snapshot,
      state: toState,
      transport: toState === 'DISCONNECTED' ? 'unknown' : nextTransport,
      evidenceMode,
      confidence,
      detectionMethod,
      reason: description,
      connectedSince:
        toState === 'CONNECTED'
          ? (this.snapshot.connectedSince ?? now)
          : toState === 'DISCONNECTED' || toState === 'CONNECTION_FAILED'
            ? undefined
            : this.snapshot.connectedSince,
      lastTransitionAt: now,
      failureReason: toState === 'CONNECTION_FAILED' ? description : undefined,
      recentSignals
    };

    if (sourceDeviceId.startsWith('android:')) {
      this.snapshot.androidDeviceId = sourceDeviceId;
    } else if (sourceDeviceId.startsWith('ios:')) {
      this.snapshot.iosDeviceId = sourceDeviceId;
    }

    this.logger.appendSystemLog(
      toState === 'CONNECTION_FAILED' ? 'E' : toState === 'CONNECTED' ? 'I' : 'D',
      'CarPlayService',
      `[${evidenceMode}/${confidence}] ${fromState} -> ${toState} (${nextTransport}): ${description}`,
      sourceDeviceId
    );

    this.emit('signal', signal);
    this.emit('state', this.getSnapshot());
    return this.getSnapshot();
  }

  processDeviceLifecycle(ev: DeviceLifecycleEvent): void {
    if (ev.platform === 'ios' && ev.kind === 'connected') {
      if (this.snapshot.state === 'DISCONNECTED' || this.snapshot.state === 'UNKNOWN') {
        this.transition(
          'DEVICE_DETECTED',
          'unknown',
          'observed',
          'medium',
          'ios-usbmux-device-attached',
          ev.deviceId,
          `iPhone attached (${ev.deviceName}); awaiting CarPlay handshake signals.`
        );
      }
      return;
    }

    if (ev.kind === 'disconnected') {
      if (this.snapshot.iosDeviceId === ev.deviceId || this.snapshot.androidDeviceId === ev.deviceId) {
        if (this.snapshot.state !== 'DISCONNECTED') {
          this.transition(
            'DISCONNECTED',
            'unknown',
            'inferred',
            'medium',
            `${ev.platform}-device-disconnected`,
            ev.deviceId,
            `${ev.platform.toUpperCase()} device disconnected during active monitoring (${ev.deviceName}).`
          );
        }
      }
    }
  }

  processLogBatch(deviceId: string, entries: DiagnosticLogEntry[]): void {
    if (entries.length === 0) return;

    const cpPattern = buildCarplayFilterPattern(this.customTags);
    let cpRegex: RegExp;
    try {
      cpRegex = new RegExp(cpPattern, 'i');
    } catch {
      cpRegex = /CarPlay|iAP2|MFi|CarLink|AirPlay/i;
    }

    const methodPrefix = deviceId.startsWith('ios:') ? 'inferred-ios-syslog' : 'inferred-hu-log';

    for (const entry of entries) {
      const text = `${entry.tag} ${entry.message}`;
      const isCarPlaySignal = cpRegex.test(text) || /0x05ac|apple.*carplay|com\.apple\.carplay/i.test(text);
      if (!isCarPlaySignal) continue;

      const transport: CarPlayTransportType =
        /wireless|wifi|p2p|5ghz|softap|wlan/i.test(text)
          ? 'wireless'
          : /usb|gadget|accessory|iap2.*hid|ncm/i.test(text)
            ? 'usb'
            : 'unknown';

      if (/fail|error|abort|timeout|rejected|handshake.*error|auth.*fail/i.test(text)) {
        this.transition(
          'CONNECTION_FAILED',
          transport,
          'inferred',
          'medium',
          methodPrefix,
          deviceId,
          `Failure signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      } else if (/disconnecting|teardown|stopping.*session|closing.*carplay/i.test(text)) {
        this.transition(
          'DISCONNECTING',
          transport,
          'inferred',
          'medium',
          methodPrefix,
          deviceId,
          `Teardown signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      } else if (/disconnected|session.*ended|stopped|carplay.*off/i.test(text)) {
        this.transition(
          'DISCONNECTED',
          transport,
          'inferred',
          'medium',
          methodPrefix,
          deviceId,
          `Disconnected signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      } else if (/connected|session.*active|projection.*started|video.*stream.*start|rtsp.*play/i.test(text)) {
        this.transition(
          'CONNECTED',
          transport,
          'inferred',
          'medium',
          methodPrefix,
          deviceId,
          `Connected signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      } else if (/auth|challenge|certificate|mfi.*verify|trust|iap2.*ident/i.test(text)) {
        this.transition(
          'AUTHENTICATION_PENDING',
          transport,
          'inferred',
          'medium',
          methodPrefix,
          deviceId,
          `MFi / CarPlay auth signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      } else if (/connecting|negotiating|handover|bt.*wifi|starting.*projection/i.test(text)) {
        this.transition(
          'CONNECTING',
          transport,
          'inferred',
          'low',
          methodPrefix,
          deviceId,
          `Negotiating signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      } else if (/initiat|request|start|detected/i.test(text)) {
        this.transition(
          'CONNECTION_INITIATED',
          transport,
          'inferred',
          'low',
          methodPrefix,
          deviceId,
          `Initiation signal in [${entry.tag}]: ${entry.message.slice(0, 140)}`,
          entry.id
        );
      }
    }
  }
}
