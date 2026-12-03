import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyAdbConnection,
  mapAdbState,
  parseAdbDevicesOutput,
  parseAdbVersionOutput,
  parseWmSizeOutput
} from '../src/main/services/adb/adbParsers.ts';
import { DeviceRegistry } from '../src/main/services/device/deviceRegistry.ts';
import { IOSDeviceService } from '../src/main/services/ios/iosDeviceService.ts';
import { StructuredLogger } from '../src/main/services/logging/structuredLogger.ts';
import { ScrcpyService } from '../src/main/services/scrcpy/scrcpyService.ts';
import { ScrcpyStreamParser } from '../src/main/services/scrcpy/scrcpyStreamParser.ts';
import type { ManagedDevice } from '../src/shared/types/device.ts';

test('ADB parsers classify USB, Wi-Fi, emulator, and authorization states', () => {
  const sample = `List of devices attached
31121JEGR09028         device usb:20-1 product:bluejay model:Pixel_6a device:bluejay transport_id:1
192.168.1.42:5555      offline transport_id:2
emulator-5554          device product:sdk_car model:Automotive_HU
ABC999                 unauthorized transport_id:4
`;
  const parsed = parseAdbDevicesOutput(sample);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].connectionType, 'usb');
  assert.equal(parsed[0].connectionState, 'online');
  assert.equal(parsed[0].model, 'Pixel 6a');
  assert.equal(parsed[1].connectionType, 'wifi');
  assert.equal(parsed[1].connectionState, 'offline');
  assert.equal(parsed[2].connectionType, 'emulator');
  assert.equal(parsed[3].connectionState, 'unauthorized');

  assert.equal(classifyAdbConnection('10.0.0.5:5555'), 'wifi');
  assert.equal(mapAdbState('device'), 'online');
  assert.equal(parseAdbVersionOutput('Android Debug Bridge version 1.0.41\nVersion 36.0.2-14143358'), '36.0.2-14143358');
  assert.equal(parseWmSizeOutput('Physical size: 1080x2400'), '1080x2400');
});

test('StructuredLogger records entries and filters cleanly', () => {
  const logger = new StructuredLogger(5);
  logger.appendSystemLog('I', 'TestTag', 'First message', 'android:123');
  logger.appendSystemLog('W', 'IosTag', 'Second message', 'ios:456');

  const logs = logger.getRecentLogs(10);
  assert.equal(logs.length, 2);
  assert.equal(logs[0].deviceSource, 'android');
  assert.equal(logs[1].deviceSource, 'ios');

  logger.clearLogs();
  assert.equal(logger.getRecentLogs().length, 0);
});

test('IOSDeviceService reports capabilities honestly without faking devices', async () => {
  const ios = new IOSDeviceService();
  const status = await ios.detectToolchain();
  assert.equal(typeof status.platformSupported, 'boolean');
  assert.ok(status.limitationsSummary.includes('iOS'));
});

test('DeviceRegistry tracks connection and disconnection events across refreshes', async () => {
  const logger = new StructuredLogger(50);
  let androidBatch: ManagedDevice[] = [];

  const mockAndroid = {
    detectAdb: async () => ({ available: false, executablePath: null, version: null }),
    setScrcpyAvailable: () => {},
    discoverDevices: async () => androidBatch,
    connectWifi: async () => ({ ok: false, message: 'mock' }),
    disconnectWifi: async () => ({ ok: false, message: 'mock' }),
    capturePngBuffer: async () => Buffer.alloc(0)
  };

  const mockIos = {
    detectToolchain: async () => new IOSDeviceService().detectToolchain(),
    discoverDevices: async () => []
  };

  const registry = new DeviceRegistry({
    android: mockAndroid as never,
    ios: mockIos as never,
    scrcpy: new ScrcpyService(),
    logger
  });

  // 1. Starts cleanly with 0 devices
  const empty = await registry.refreshAll();
  assert.equal(empty.length, 0);

  // 2. Device arrives
  androidBatch = [
    {
      id: 'android:HU-01',
      platform: 'android',
      serial: 'HU-01',
      name: 'IVI Bench',
      model: 'IVI Bench',
      connectionType: 'usb',
      connectionState: 'online',
      rawState: 'device',
      lastSeenAt: new Date().toISOString(),
      capabilities: {
        discovery: { supported: true },
        screenCapture: { supported: true },
        liveMirroring: { supported: false },
        touchControl: { supported: true },
        fileTransfer: { supported: true },
        appManagement: { supported: true },
        logCollection: { supported: true }
      }
    }
  ];
  const arrived = await registry.refreshAll();
  assert.equal(arrived.length, 1);
  assert.equal(registry.getRecentEvents()[0].kind, 'connected');

  // 3. Device disconnects
  androidBatch = [];
  const gone = await registry.refreshAll();
  assert.equal(gone.length, 0);
  assert.equal(registry.getRecentEvents()[0].kind, 'disconnected');
});

test('ScrcpyStreamParser decodes 81-byte header and split H.264 config/keyframe packets', () => {
  const parser = new ScrcpyStreamParser();
  const header = Buffer.alloc(81);
  header[0] = 0x00;
  header.write('Pixel 6a', 1, 'utf8');
  header.write('h264', 65, 'ascii');
  header.writeUInt32BE(0x80000000, 69);
  header.writeUInt32BE(432, 73);
  header.writeUInt32BE(960, 77);

  const spsPayload = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x1f]);
  const pkt0Meta = Buffer.alloc(12);
  pkt0Meta.writeBigUInt64BE(0x4000000000000000n, 0);
  pkt0Meta.writeUInt32BE(spsPayload.length, 8);

  const idrPayload = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65, 0xb8, 0x4f, 0x0f]);
  const pkt1Meta = Buffer.alloc(12);
  pkt1Meta.writeBigUInt64BE(123456n, 0);
  pkt1Meta.writeUInt32BE(idrPayload.length, 8);

  const fullStream = Buffer.concat([header, pkt0Meta, spsPayload, pkt1Meta, idrPayload]);

  // Feed in two partial chunks to verify framing resilience
  const first = parser.push(fullStream.subarray(0, 95));
  assert.equal(first.length, 0);
  const second = parser.push(fullStream.subarray(95));
  assert.equal(second.length, 2);
  assert.equal(parser.deviceName, 'Pixel 6a');
  assert.equal(parser.width, 432);
  assert.equal(parser.height, 960);
  assert.equal(second[0].isConfig, true);
  assert.equal(second[0].isKeyFrame, false);
  assert.equal(second[1].isConfig, false);
  assert.equal(second[1].isKeyFrame, true);
});
