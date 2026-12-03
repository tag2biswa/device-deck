import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import multer from 'multer';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { AndroidProvider } from './providers/android.js';
import { IosProvider } from './providers/ios.js';
import { resolveTools } from './utils/exec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devicedeck-upload-'));
const upload = multer({ dest: uploadDir, limits: { fileSize: 512 * 1024 * 1024 } });

export function parseDeviceId(rawId) {
  const str = decodeURIComponent(String(rawId || ''));
  const idx = str.indexOf(':');
  if (idx <= 0) {
    throw new Error(`Invalid device id: ${str}`);
  }
  const platform = str.slice(0, idx);
  const rest = str.slice(idx + 1);
  if (platform !== 'android' && platform !== 'ios') {
    throw new Error(`Unsupported platform: ${platform}`);
  }
  return { platform, serial: rest };
}

function asyncRoute(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function createDeviceDeckServer(customTools = null) {
  const tools = customTools || resolveTools();
  const android = new AndroidProvider(tools);
  const ios = new IosProvider(tools);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  app.get(
    '/api/capabilities',
    asyncRoute(async (_req, res) => {
      const iosCaps = await ios.getCapabilities();
      res.json({
        android: android.getCapabilities(),
        ios: iosCaps,
        host: {
          platform: process.platform,
          arch: process.arch,
          node: process.version
        }
      });
    })
  );

  app.get(
    '/api/devices',
    asyncRoute(async (_req, res) => {
      const [androidDevices, iosDevices] = await Promise.all([android.listDevices(), ios.listDevices()]);
      res.json({ devices: [...androidDevices, ...iosDevices] });
    })
  );

  app.post(
    '/api/android/connect',
    asyncRoute(async (req, res) => {
      const { hostPort } = req.body || {};
      if (!hostPort) return res.status(400).json({ error: 'hostPort is required (e.g. 192.168.1.42:5555)' });
      res.json(await android.connectWireless(hostPort));
    })
  );

  app.post(
    '/api/android/pair',
    asyncRoute(async (req, res) => {
      const { hostPort, code } = req.body || {};
      if (!hostPort || !code) return res.status(400).json({ error: 'hostPort and pairing code are required' });
      res.json(await android.pairWireless(hostPort, code));
    })
  );

  app.post(
    '/api/android/disconnect',
    asyncRoute(async (req, res) => {
      const { hostPort } = req.body || {};
      res.json(await android.disconnectWireless(hostPort));
    })
  );

  app.post(
    '/api/devices/:id/start',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      if (platform === 'android') {
        const avdName = serial.startsWith('avd:') ? serial.slice(4) : serial;
        return res.json(await android.startEmulator(avdName, req.body || {}));
      }
      return res.json(await ios.bootSimulator(serial));
    })
  );

  app.post(
    '/api/devices/:id/stop',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      if (platform === 'android') {
        return res.json(await android.stopEmulator(serial));
      }
      return res.json(await ios.shutdownSimulator(serial));
    })
  );

  app.get(
    '/api/devices/:id/screenshot',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const buf = platform === 'android' ? await android.captureScreen(serial) : await ios.captureScreen(serial);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
    })
  );

  app.post(
    '/api/devices/:id/input',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const result =
        platform === 'android' ? await android.sendInput(serial, req.body) : await ios.sendInput(serial, req.body);
      res.json(result);
    })
  );

  app.get(
    '/api/devices/:id/files',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const defaultPath = platform === 'android' ? '/sdcard' : '/';
      const targetPath = String(req.query.path || defaultPath);
      const result =
        platform === 'android' ? await android.listFiles(serial, targetPath) : await ios.listFiles(serial, targetPath);
      res.json(result);
    })
  );

  app.post(
    '/api/devices/:id/files/push',
    upload.array('files', 20),
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const targetDir = String(req.body?.dir || (platform === 'android' ? '/sdcard' : '/'));
      const uploaded = req.files || [];
      if (!uploaded.length) return res.status(400).json({ error: 'No files uploaded' });

      const results = [];
      try {
        for (const file of uploaded) {
          const item =
            platform === 'android'
              ? await android.pushFile(serial, file.path, targetDir, file.originalname)
              : await ios.pushFile(serial, file.path, targetDir, file.originalname);
          results.push(item);
        }
        res.json({ pushed: results });
      } finally {
        for (const file of uploaded) {
          fs.rmSync(file.path, { force: true });
        }
      }
    })
  );

  app.get(
    '/api/devices/:id/files/pull',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const remotePath = String(req.query.path || '');
      if (!remotePath) return res.status(400).json({ error: 'path query parameter is required' });

      const { tmpDir, localDest, filename } =
        platform === 'android' ? await android.pullFileToTemp(serial, remotePath) : await ios.pullFileToTemp(serial, remotePath);

      res.download(localDest, filename, () => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      });
    })
  );

  app.get(
    '/api/devices/:id/files/preview',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const remotePath = String(req.query.path || '');
      if (!remotePath) return res.status(400).json({ error: 'path query parameter is required' });

      const { tmpDir, localDest, filename } =
        platform === 'android' ? await android.pullFileToTemp(serial, remotePath) : await ios.pullFileToTemp(serial, remotePath);

      try {
        const stat = fs.statSync(localDest);
        const ext = path.extname(filename).toLowerCase();
        const isImage = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext);
        if (stat.size > 2 * 1024 * 1024) {
          return res.json({ kind: 'too-large', size: stat.size, filename });
        }
        if (isImage) {
          const b64 = fs.readFileSync(localDest).toString('base64');
          const mime = ext === '.svg' ? 'image/svg+xml' : `image/${ext === '.jpg' ? 'jpeg' : ext.slice(1)}`;
          return res.json({ kind: 'image', mime, dataUrl: `data:${mime};base64,${b64}`, size: stat.size, filename });
        }
        const text = fs.readFileSync(localDest, 'utf8');
        return res.json({ kind: 'text', content: text, size: stat.size, filename });
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    })
  );

  app.post(
    '/api/devices/:id/files/mkdir',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const { path: targetPath } = req.body || {};
      if (!targetPath) return res.status(400).json({ error: 'path is required' });
      const result = platform === 'android' ? await android.mkdir(serial, targetPath) : await ios.mkdir(serial, targetPath);
      res.json(result);
    })
  );

  app.post(
    '/api/devices/:id/files/rename',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const { from, to } = req.body || {};
      if (!from || !to) return res.status(400).json({ error: 'from and to are required' });
      const result =
        platform === 'android' ? await android.renameFile(serial, from, to) : await ios.renameFile(serial, from, to);
      res.json(result);
    })
  );

  app.delete(
    '/api/devices/:id/files',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const targetPath = String(req.query.path || req.body?.path || '');
      if (!targetPath) return res.status(400).json({ error: 'path is required' });
      const result =
        platform === 'android' ? await android.deleteFile(serial, targetPath) : await ios.deleteFile(serial, targetPath);
      res.json(result);
    })
  );

  app.get(
    '/api/devices/:id/apps',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const includeSystem = req.query.system === 'true';
      const apps =
        platform === 'android' ? await android.listApps(serial, includeSystem) : await ios.listApps(serial);
      res.json({ apps });
    })
  );

  app.post(
    '/api/devices/:id/apps/install',
    upload.single('package'),
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      if (!req.file) return res.status(400).json({ error: 'Package file is required' });
      const ext = path.extname(req.file.originalname) || (platform === 'android' ? '.apk' : '.app');
      const renamed = req.file.path + ext;
      fs.renameSync(req.file.path, renamed);
      try {
        const result =
          platform === 'android' ? await android.installApk(serial, renamed) : await ios.installApp(serial, renamed);
        res.json(result);
      } finally {
        fs.rmSync(renamed, { force: true });
      }
    })
  );

  app.post(
    '/api/devices/:id/apps/:pkg/action',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const pkg = req.params.pkg;
      const { action } = req.body || {};
      const result =
        platform === 'android'
          ? await android.appAction(serial, pkg, action)
          : await ios.appAction(serial, pkg, action);
      res.json(result);
    })
  );

  app.get(
    '/api/devices/:id/ui',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      if (platform !== 'android') {
        return res.status(400).json({ error: 'UI hierarchy inspection is currently supported on Android devices.' });
      }
      res.json(await android.inspectUi(serial));
    })
  );

  app.post(
    '/api/devices/:id/debug',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const { toggle, value } = req.body || {};
      if (platform === 'android') {
        return res.json(await android.applyDebugToggle(serial, toggle, value));
      }
      if (toggle === 'darkMode') {
        return res.json(await ios.sendInput(serial, { type: 'appearance', value }));
      }
      return res.status(400).json({ error: `Debug toggle "${toggle}" is not supported on iOS.` });
    })
  );

  app.post(
    '/api/devices/:id/shell',
    asyncRoute(async (req, res) => {
      const { platform, serial } = parseDeviceId(req.params.id);
      const { command } = req.body || {};
      if (!command) return res.status(400).json({ error: 'command is required' });
      if (platform !== 'android') {
        return res.status(400).json({ error: 'Interactive device shell is only supported for Android ADB devices.' });
      }
      res.json(await android.runShell(serial, command));
    })
  );

  // Serve built client in production
  const distDir = path.resolve(__dirname, '../dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    res.status(400).json({ error: err?.message || 'Unexpected server error' });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/ws/stream' || url.pathname === '/ws/logs') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, url);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, _req, url) => {
    const deviceId = url.searchParams.get('id');
    let parsed;
    try {
      parsed = parseDeviceId(deviceId);
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', error: err.message }));
      ws.close();
      return;
    }

    if (url.pathname === '/ws/stream') {
      let fps = Math.max(1, Math.min(15, Number(url.searchParams.get('fps') || 4)));
      let paused = false;
      let active = true;
      let timer = null;

      ws.on('message', (msg) => {
        try {
          const data = JSON.parse(msg.toString());
          if (typeof data.paused === 'boolean') paused = data.paused;
          if (typeof data.fps === 'number') fps = Math.max(1, Math.min(15, data.fps));
        } catch {
          // ignore malformed control message
        }
      });

      const tick = async () => {
        if (!active || ws.readyState !== ws.OPEN) return;
        const started = Date.now();
        if (!paused) {
          try {
            const buf =
              parsed.platform === 'android'
                ? await android.captureScreen(parsed.serial)
                : await ios.captureScreen(parsed.serial);
            if (active && ws.readyState === ws.OPEN && buf?.length) {
              ws.send(buf);
            }
          } catch (err) {
            if (active && ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify({ type: 'error', error: err.message }));
            }
          }
        }
        if (!active || ws.readyState !== ws.OPEN) return;
        const intervalMs = Math.round(1000 / fps);
        const waitMs = Math.max(50, intervalMs - (Date.now() - started));
        timer = setTimeout(tick, waitMs);
      };

      tick();

      ws.on('close', () => {
        active = false;
        if (timer) clearTimeout(timer);
      });
      return;
    }

    if (url.pathname === '/ws/logs') {
      const sendJson = (payload) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(payload));
        }
      };

      const child =
        parsed.platform === 'android'
          ? android.spawnLogcat(
              parsed.serial,
              (entry) => sendJson({ type: 'log', entry }),
              (error) => sendJson({ type: 'error', error }),
              (code) => sendJson({ type: 'closed', code })
            )
          : ios.spawnLogs(
              parsed.serial,
              (entry) => sendJson({ type: 'log', entry }),
              (error) => sendJson({ type: 'error', error }),
              (code) => sendJson({ type: 'closed', code })
            );

      ws.on('close', () => {
        if (child && !child.killed) {
          child.kill('SIGTERM');
        }
      });
    }
  });

  return { app, server, android, ios };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4310);
  const { server } = createDeviceDeckServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`DeviceDeck server listening on http://127.0.0.1:${port}`);
  });
}
