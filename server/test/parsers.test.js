import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createDeviceDeckServer, parseDeviceId } from '../index.js';
import { sanitizeRemotePath } from '../utils/exec.js';
import {
  parseAdbDevices,
  parseBounds,
  parseLogcatLine,
  parseLsOutput,
  parsePackages,
  parseSimctlDevices,
  parseUiAutomatorXml
} from '../utils/parsers.js';

test('parseAdbDevices handles USB, emulator, wireless, and unauthorized devices', () => {
  const sample = `List of devices attached
emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:1
R5CR123456A            device usb:1-1 product:o1q model:SM_G991B device:o1q transport_id:2
192.168.1.50:5555      offline transport_id:3
ABC999                 unauthorized transport_id:4
`;
  const devices = parseAdbDevices(sample);
  assert.equal(devices.length, 4);
  assert.equal(devices[0].kind, 'emulator');
  assert.equal(devices[1].kind, 'usb');
  assert.equal(devices[1].model, 'SM G991B');
  assert.equal(devices[2].kind, 'wireless');
  assert.equal(devices[2].adbState, 'offline');
  assert.equal(devices[3].adbState, 'unauthorized');
});

test('parseLsOutput sorts directories first and parses symlinks', () => {
  const sample = `total 32
drwxrwx--x 12 root sdcard_rw 4096 2026-01-10 12:34 .
drwxr-xr-x 20 root root      4096 2026-01-10 12:34 ..
-rw-rw----  1 u0_a1 media_rw 2048 2026-02-01 09:15 notes.txt
drwxrwx--x  4 root sdcard_rw 4096 2026-02-01 09:10 Download
lrwxrwxrwx  1 root root        21 2026-02-01 08:00 latest -> /sdcard/Download
`;
  const entries = parseLsOutput(sample, '/sdcard');
  assert.equal(entries.length, 3);
  assert.equal(entries[0].name, 'Download');
  assert.equal(entries[0].type, 'directory');
  assert.equal(entries[1].name, 'latest');
  assert.equal(entries[1].type, 'symlink');
  assert.equal(entries[1].symlinkTarget, '/sdcard/Download');
  assert.equal(entries[2].name, 'notes.txt');
  assert.equal(entries[2].size, 2048);
});

test('parsePackages extracts apk path and package name', () => {
  const sample = `package:/data/app/~~abc==/com.example.demo-xyz==/base.apk=com.example.demo
package:/system/priv-app/Settings/Settings.apk=com.android.settings
`;
  const list = parsePackages(sample, false);
  assert.equal(list.length, 2);
  assert.equal(list[0].packageName, 'com.android.settings');
  assert.equal(list[1].packageName, 'com.example.demo');
  assert.ok(list[1].apkPath.endsWith('base.apk'));
});

test('parseLogcatLine parses threadtime format', () => {
  const line = '12-03 23:50:12.345  1420  1499 W ActivityManager: Slow operation detected';
  const entry = parseLogcatLine(line);
  assert.equal(entry.level, 'W');
  assert.equal(entry.pid, '1420');
  assert.equal(entry.tag, 'ActivityManager');
  assert.equal(entry.message, 'Slow operation detected');
});

test('parseBounds and parseUiAutomatorXml build nested UI tree', () => {
  const b = parseBounds('[10,20][110,220]');
  assert.deepEqual(b, {
    left: 10,
    top: 20,
    right: 110,
    bottom: 220,
    width: 100,
    height: 200,
    centerX: 60,
    centerY: 120
  });

  const xml = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
  <hierarchy rotation="0">
    <node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.demo" content-desc="" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
      <node index="0" text="Sign In" resource-id="com.demo:id/login_btn" class="android.widget.Button" package="com.demo" content-desc="Login Button" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" bounds="[100,500][980,640]" />
    </node>
  </hierarchy>`;
  const tree = parseUiAutomatorXml(xml);
  assert.equal(tree.className, 'android.widget.FrameLayout');
  assert.equal(tree.children.length, 1);
  assert.equal(tree.children[0].text, 'Sign In');
  assert.equal(tree.children[0].clickable, true);
  assert.equal(tree.children[0].bounds.centerX, 540);
});

test('parseSimctlDevices parses booted and shutdown simulators', () => {
  const sample = {
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-18-2': [
        { udid: 'UDID-1', name: 'iPhone 16 Pro', state: 'Shutdown', isAvailable: true },
        { udid: 'UDID-2', name: 'iPad Air', state: 'Booted', isAvailable: true },
        { udid: 'UDID-3', name: 'Old', state: 'Shutdown', isAvailable: false }
      ]
    }
  };
  const devices = parseSimctlDevices(sample);
  assert.equal(devices.length, 2);
  assert.equal(devices[0].name, 'iPad Air');
  assert.equal(devices[0].status, 'online');
  assert.equal(devices[0].osVersion, 'iOS 18.2');
});

function invokeExpress(app, method, url) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = { host: '127.0.0.1' };
    req.socket = { remoteAddress: '127.0.0.1' };
    req.connection = req.socket;

    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    res.setHeader = (k, v) => {
      res.headers[k.toLowerCase()] = v;
    };
    res.getHeader = (k) => res.headers[k.toLowerCase()];
    res.removeHeader = (k) => {
      delete res.headers[k.toLowerCase()];
    };
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    const chunks = [];
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      resolve({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString('utf8')
      });
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
}

test('parseDeviceId, sanitizeRemotePath, and Express routes work cleanly', async () => {
  assert.deepEqual(parseDeviceId('android:emulator-5554'), { platform: 'android', serial: 'emulator-5554' });
  assert.throws(() => parseDeviceId('badid'));
  assert.equal(sanitizeRemotePath('sdcard/Download/../DCIM'), '/sdcard/DCIM');

  const { app } = createDeviceDeckServer({ adb: null, emulator: null, xcrun: null, idb: null, pymobiledevice3: null });

  const capRes = await invokeExpress(app, 'GET', '/api/capabilities');
  assert.equal(capRes.status, 200);
  const capBody = JSON.parse(capRes.body);
  assert.equal(capBody.android.adb, false);
  assert.equal(capBody.ios.simctl, false);

  const devRes = await invokeExpress(app, 'GET', '/api/devices');
  assert.equal(devRes.status, 200);
  const devBody = JSON.parse(devRes.body);
  assert.deepEqual(devBody.devices, []);
});
