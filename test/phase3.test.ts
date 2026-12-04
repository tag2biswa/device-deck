import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseLogcatThreadtimeLine } from '../src/main/services/adb/adbParsers.ts';
import type { AdbService } from '../src/main/services/adb/adbService.ts';
import type { AndroidDeviceService } from '../src/main/services/android/androidDeviceService.ts';
import { AndroidLogcatService } from '../src/main/services/android/androidLogcatService.ts';
import type { DeviceRegistry } from '../src/main/services/device/deviceRegistry.ts';
import { CrashAnrAnalyzer } from '../src/main/services/diagnostics/crashAnrAnalyzer.ts';
import { DiagnosticSessionService } from '../src/main/services/diagnostics/diagnosticSessionService.ts';
import { DiagnosticStorageService } from '../src/main/services/diagnostics/diagnosticStorageService.ts';
import { EventDetectionEngine } from '../src/main/services/diagnostics/eventDetectionEngine.ts';
import { SessionComparisonService } from '../src/main/services/diagnostics/sessionComparisonService.ts';
import { StructuredLogger } from '../src/main/services/logging/structuredLogger.ts';
import { buildCarplayFilterPattern, filterLogEntries } from '../src/shared/diagnostics/logProfiles.ts';
import type { DiagnosticLogEntry, ManagedDevice } from '../src/shared/types/device.ts';

function makeTempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-phase3-'));
}

function makeMockDevice(): ManagedDevice {
  return {
    id: 'android:TESTHU01',
    platform: 'android',
    serial: 'TESTHU01',
    name: 'Automotive Test HU',
    model: 'Pixel 6a',
    osVersion: '17',
    sdkVersion: '37',
    resolution: '1080x2400',
    connectionType: 'usb',
    connectionState: 'online',
    rawState: 'device',
    lastSeenAt: new Date().toISOString(),
    capabilities: {
      discovery: { supported: true },
      screenCapture: { supported: true },
      liveMirroring: { supported: true },
      touchControl: { supported: true },
      fileTransfer: { supported: true },
      appManagement: { supported: true },
      logCollection: { supported: true }
    }
  };
}

test('Multi-condition log filtering, regex search, and configurable CarPlay OEM tags', () => {
  const rawLines = [
    parseLogcatThreadtimeLine('12-04 08:30:01.100  1200  1201 D OemCarPlayService: CarPlay session start requested', 'android:1', 'main'),
    parseLogcatThreadtimeLine('12-04 08:30:02.200  1200  1205 E BluetoothAdapter: ACL_DISCONNECTED reason=0x13', 'android:1', 'system'),
    parseLogcatThreadtimeLine('12-04 08:30:03.300  2100  2105 W CarService: VehicleHal property timeout in com.android.car', 'android:1', 'events'),
    parseLogcatThreadtimeLine('12-04 08:30:04.400  2100  2105 I CarService: binder ok', 'android:1', 'main')
  ];

  const compound = filterLogEntries(rawLines, {
    search: 'VehicleHal|CarPlay',
    regex: true,
    pid: '2100',
    minLevel: 'W',
    packageName: 'com.android.car',
    timeFrom: '12-04 08:30:03',
    timeTo: '12-04 08:30:04'
  });
  assert.equal(compound.length, 1);
  assert.equal(compound[0].tag, 'CarService');

  const caseSensitive = filterLogEntries(rawLines, { search: 'carplay', regex: false, caseSensitive: true });
  assert.equal(caseSensitive.length, 0);

  const cpPattern = buildCarplayFilterPattern(['OemCarPlayService', 'AppleProjectionHal']);
  assert.match(cpPattern, /OemCarPlayService/);
  assert.match(cpPattern, /AppleProjectionHal/);
});

test('High-volume Logcat parsing & filtering throughput (15,000 lines)', () => {
  const startParse = performance.now();
  const entries: DiagnosticLogEntry[] = [];
  for (let i = 0; i < 15000; i++) {
    const tag = i % 50 === 0 ? 'BluetoothManager' : i % 75 === 0 ? 'CarAudio' : 'SystemUI';
    const lvl = i % 100 === 0 ? 'E' : 'I';
    entries.push(
      parseLogcatThreadtimeLine(
        `12-04 08:40:${String(i % 60).padStart(2, '0')}.${String(i % 1000).padStart(3, '0')}  1500  1520 ${lvl} ${tag}: Frame metric sample #${i}`,
        'android:PERF',
        i % 4 === 0 ? 'system' : 'main'
      )
    );
  }
  const parseMs = performance.now() - startParse;

  const startFilter = performance.now();
  const matched = filterLogEntries(entries, {
    search: 'Bluetooth|CarAudio',
    regex: true,
    minLevel: 'E',
    buffers: ['system', 'main']
  });
  const filterMs = performance.now() - startFilter;

  assert.ok(matched.length > 0);
  assert.ok(parseMs < 2000, `Expected 15k parse under 2000ms, got ${parseMs.toFixed(1)}ms`);
  assert.ok(filterMs < 500, `Expected 15k filter under 500ms, got ${filterMs.toFixed(1)}ms`);
});

test('EventDetectionEngine detects Bluetooth, Projection, USB, Binder, SELinux, Audio, GNSS, and Crash patterns with explanation', () => {
  const detector = new EventDetectionEngine();
  const sample: DiagnosticLogEntry[] = [
    parseLogcatThreadtimeLine('12-04 08:31:00.001  900  901 I BluetoothBondStateMachine: BOND_BONDING for iPhone', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:02.001  900  901 W BluetoothBondStateMachine: pairing failed BOND_NONE reason=AUTH_FAILED', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:04.001  910  912 I CarProjection: AndroidAuto session started', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:05.001  910  912 I UsbDeviceManager: USB_DEVICE_ATTACHED vid=0x05ac', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:06.001  500  501 E libbinder: DeadObjectException during transact', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:07.001  100  100 W auditd: type=1400 audit(0.0:9): avc: denied { read }', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:08.001  800  810 I CarAudio: AudioFocus granted for NAVIGATION', 'android:1'),
    parseLogcatThreadtimeLine('12-04 08:31:09.001  700  710 W GnssLocationProvider: Gnss timeout lost fix', 'android:1')
  ];

  const events = detector.processBatch(sample, 'sess-unit');
  const ruleIds = new Set(events.map((e) => e.ruleId));

  assert.equal(ruleIds.has('bt-pairing-started'), true);
  assert.equal(ruleIds.has('bt-pairing-rejected'), true);
  assert.equal(ruleIds.has('projection-started'), true);
  assert.equal(ruleIds.has('usb-attached'), true);
  assert.equal(ruleIds.has('binder-failure'), true);
  assert.equal(ruleIds.has('selinux-denial'), true);
  assert.equal(ruleIds.has('audio-route-changed'), true);
  assert.equal(ruleIds.has('gnss-failure'), true);

  for (const ev of events) {
    assert.match(ev.explanation, /not deterministic proof/i);
  }
});

test('CrashAnrAnalyzer extracts & groups Java crashes, ANRs, and native Tombstones', () => {
  const analyzer = new CrashAnrAnalyzer();

  const javaAndAnrLogs: DiagnosticLogEntry[] = [
    parseLogcatThreadtimeLine('12-04 08:32:00.100  4200  4200 E AndroidRuntime: FATAL EXCEPTION: main', 'android:1', 'crash'),
    parseLogcatThreadtimeLine('12-04 08:32:00.101  4200  4200 E AndroidRuntime: Process: com.example.nav, PID: 4200', 'android:1', 'crash'),
    parseLogcatThreadtimeLine('12-04 08:32:00.102  4200  4200 E AndroidRuntime: java.lang.NullPointerException: Null nav route', 'android:1', 'crash'),
    parseLogcatThreadtimeLine('12-04 08:32:00.103  4200  4200 E AndroidRuntime: \tat com.example.nav.MapActivity.onCreate(MapActivity.java:42)', 'android:1', 'crash'),
    parseLogcatThreadtimeLine('12-04 08:33:00.100  1100  1150 E ActivityManager: ANR in com.example.media (com.example.media/.MainActivity)', 'android:1', 'system'),
    parseLogcatThreadtimeLine('12-04 08:33:00.101  1100  1150 E ActivityManager: Reason: Input dispatching timed out', 'android:1', 'system')
  ];

  // Trigger batch twice to test signature deduplication
  analyzer.processBatch(javaAndAnrLogs, 'sess-1');
  analyzer.processBatch(javaAndAnrLogs.slice(0, 4), 'sess-1');

  const tombstoneSample = `*** *** *** *** *** *** *** *** *** *** *** *** *** *** *** ***
Timestamp: 2026-12-04 08:34:10+0530
pid: 5512, tid: 5520, name: carplayd  >>> /vendor/bin/carplayd <<<
signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0
    #00 pc 0000000000018a2c  /vendor/lib64/libcarplay.so
`;
  const tomb = analyzer.parseTombstoneText(tombstoneSample, 'tombstone_00', 'android:1', 'sess-1');

  const records = analyzer.getRecords();
  assert.equal(records.length, 3);
  const javaRec = records.find((r) => r.kind === 'java-crash');
  assert.equal(javaRec?.packageName, 'com.example.nav');
  assert.equal(javaRec?.occurrenceCount, 2);
  const anrRec = records.find((r) => r.kind === 'anr');
  assert.equal(anrRec?.packageName, 'com.example.media');
  assert.equal(tomb.kind, 'tombstone');
  assert.equal(tomb.processName, '/vendor/bin/carplayd');
});

test('DiagnosticSessionService persists sessions in SQLite, supports recovery, timeline, bundle export, disconnect & comparison', () => {
  const dir = makeTempWorkspace();
  const dbPath = path.join(dir, 'diag.sqlite');
  const sessionsDir = path.join(dir, 'sessions');

  try {
    const logger = new StructuredLogger();
    const storage = new DiagnosticStorageService({ dbPath, sessionsDir });
    const detector = new EventDetectionEngine();
    const crashes = new CrashAnrAnalyzer();
    const mockDevice = makeMockDevice();
    const mockRegistry = {
      getDeviceById: (id: string) => (id === mockDevice.id ? mockDevice : undefined)
    } as unknown as DeviceRegistry;
    const mockAndroid = {} as unknown as AndroidDeviceService;
    const mockAdb = { requireAdb: () => 'adb' } as unknown as AdbService;
    const logcat = new AndroidLogcatService(mockAdb, logger);

    const svc = new DiagnosticSessionService({
      storage,
      registry: mockRegistry,
      android: mockAndroid,
      logcat,
      detector,
      crashes,
      logger
    });

    // Session A: healthy baseline
    const sessA = svc.startSession(mockDevice.id, 'Baseline BT Connect');
    svc.recordLogBatch(mockDevice.id, [
      parseLogcatThreadtimeLine('12-04 08:35:00.100  900  901 I BluetoothBondStateMachine: BOND_BONDED ok', mockDevice.id),
      parseLogcatThreadtimeLine('12-04 08:35:01.100  900  901 I CarService: VehicleHal initialized', mockDevice.id)
    ]);
    svc.pauseSession();
    assert.equal(svc.getActiveSession()?.status, 'paused');
    svc.resumeSession();
    assert.equal(svc.getActiveSession()?.status, 'recording');
    svc.stopSession();

    // Session B: regression with disconnect & new error
    const sessB = svc.startSession(mockDevice.id, 'After APK Install Regression');
    svc.recordLogBatch(mockDevice.id, [
      parseLogcatThreadtimeLine('12-04 08:36:00.100  900  901 W BluetoothAdapter: pairing rejected AUTH_FAILED', mockDevice.id),
      parseLogcatThreadtimeLine('12-04 08:36:01.100  900  901 E CarProjection: CarPlay session aborted with error -5', mockDevice.id)
    ]);
    svc.addAnnotation({
      sessionId: sessB.id,
      deviceId: mockDevice.id,
      title: 'Observed black CarPlay screen',
      note: 'HU remained unresponsive for 5s',
      bookmarked: true
    });
    svc.recordDeviceLifecycle({
      id: 'lc-disc-1',
      timestamp: '2026-12-04T08:36:05.000Z',
      kind: 'disconnected',
      deviceId: mockDevice.id,
      deviceName: mockDevice.name,
      platform: 'android',
      message: 'USB cable unplugged during capture'
    });
    // Simulate unexpected app crash before stopSession -> test recovery on next boot
    storage.close();

    const recoveredStorage = new DiagnosticStorageService({ dbPath, sessionsDir });
    const recoveredCount = recoveredStorage.recoverInterruptedSessions();
    assert.equal(recoveredCount, 1);

    const recoveredSvc = new DiagnosticSessionService({
      storage: recoveredStorage,
      registry: mockRegistry,
      android: mockAndroid,
      logcat,
      detector,
      crashes,
      logger
    });

    const detailA = recoveredSvc.getSessionDetail(sessA.id);
    const detailB = recoveredSvc.getSessionDetail(sessB.id);
    assert.ok(detailA && detailB);
    assert.equal(detailB.status, 'recovered');
    assert.equal(detailB.logs.length, 2);
    assert.ok(detailB.annotations.some((a) => /disconnected/i.test(a.title)));

    // Timeline check
    const timeline = recoveredSvc.buildTimeline(sessB.id);
    assert.ok(timeline.some((t) => t.kind === 'annotation' && t.bookmarked));
    assert.ok(timeline.some((t) => t.kind === 'device-lifecycle'));

    // Bundle export check
    const exportDir = path.join(dir, 'exported-bundle');
    const expRes = recoveredSvc.exportSessionBundleToDirectory(sessB.id, exportDir);
    assert.equal(expRes.ok, true);
    assert.equal(fs.existsSync(path.join(exportDir, 'session-bundle.json')), true);
    assert.equal(fs.existsSync(path.join(exportDir, 'logcat.log')), true);

    // Session Comparison check
    const compSvc = new SessionComparisonService();
    const diff = compSvc.compareDatasets(
      { id: detailA.id, name: detailA.name, logs: detailA.logs, events: detailA.events },
      { id: detailB.id, name: detailB.name, logs: detailB.logs, events: detailB.events }
    );
    assert.equal(diff.newErrorsInTarget.length, 1);
    assert.match(diff.newErrorsInTarget[0].signatureOrMessage, /CarProjection/);
    assert.match(diff.correlationNotice, /does not automatically establish causal/i);

    recoveredStorage.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
