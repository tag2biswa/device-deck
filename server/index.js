import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import multer from 'multer';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { SimulatedLabAdapter } from './adapters/simulated.js';
import { AndroidProvider } from './providers/android.js';
import { IosProvider } from './providers/ios.js';
import { AutomationEngine } from './services/automationEngine.js';
import { DeviceRegistry } from './services/deviceRegistry.js';
import { LoggerService } from './services/logger.js';
import { ReportService } from './services/reportService.js';
import { StorageService } from './services/storage.js';
import { resolveTools } from './utils/exec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-upload-'));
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

export function createDeviceDeckServer(customTools = null, options = {}) {
  const dataRoot = options.dataDir || process.env.AUTOLAB_DATA_DIR || path.resolve(__dirname, '../data');
  const dbPath = options.dbPath || path.join(dataRoot, 'autolab.sqlite');
  const artifactsRoot = options.artifactsDir || path.join(dataRoot, 'artifacts');
  const recordingsDir = path.join(dataRoot, 'recordings');

  const logger = new LoggerService({ logFile: options.dbPath === ':memory:' ? null : path.join(dataRoot, 'autolab.log') });
  const storage = new StorageService(dbPath);
  const reports = new ReportService(artifactsRoot);

  const settings = storage.getSettings();
  let tools = customTools || resolveTools(settings);
  const android = new AndroidProvider(tools, { recordingsDir });
  const ios = new IosProvider(tools, { getSettings: () => storage.getSettings() });
  const simulated = new SimulatedLabAdapter();
  const registry = new DeviceRegistry({
    androidAdapter: android,
    iosAdapter: ios,
    simulatedAdapter: simulated,
    storage,
    logger
  });
  const automation = new AutomationEngine({ registry, storage, reports, logger });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '8mb' }));

  app.get(
    '/api/capabilities',
    asyncRoute(async (_req, res) => {
      const iosCaps = await ios.getCapabilities();
      const curSettings = storage.getSettings();
      res.json({
        android: android.getCapabilities(),
        ios: iosCaps,
        simulatedMode: curSettings.simulatedMode,
        host: {
          platform: process.platform,
          arch: process.arch,
          node: process.version
        }
      });
    })
  );

  app.get('/api/settings', (_req, res) => {
    res.json({ settings: storage.getSettings() });
  });

  app.put('/api/settings', (req, res) => {
    const next = storage.updateSettings(req.body || {});
    if (!customTools) {
      tools = resolveTools(next);
      android.tools = tools;
      ios.tools = tools;
      ios._capCache = null;
    }
    logger.info('Settings', 'Updated workbench settings', { simulatedMode: next.simulatedMode });
    res.json({ settings: next });
  });

  app.get(
    '/api/devices',
    asyncRoute(async (_req, res) => {
      const devices = await registry.refreshDevices();
      res.json({ devices, simulatedMode: registry.isSimulatedEnabled() });
    })
  );

  app.post(
    '/api/android/connect',
    asyncRoute(async (req, res) => {
      const { hostPort } = req.body || {};
      if (!hostPort) return res.status(400).json({ error: 'hostPort is required (e.g. 192.168.1.42:5555)' });
      const out = await android.connectWireless(hostPort);
      await registry.refreshDevices();
      res.json(out);
    })
  );

  app.post(
    '/api/android/pair',
    asyncRoute(async (req, res) => {
      const { hostPort, code } = req.body || {};
      if (!hostPort || !code) return res.status(400).json({ error: 'hostPort and pairing code are required' });
      const out = await android.pairWireless(hostPort, code);
      await registry.refreshDevices();
      res.json(out);
    })
  );

  app.post(
    '/api/android/disconnect',
    asyncRoute(async (req, res) => {
      const { hostPort } = req.body || {};
      const out = await android.disconnectWireless(hostPort);
      await registry.refreshDevices();
      res.json(out);
    })
  );

  app.post(
    '/api/ios/:udid/pair',
    asyncRoute(async (req, res) => {
      const result = await ios.pairPhysicalDevice(req.params.udid);
      await registry.refreshDevices();
      res.json(result);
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
      const target = registry.resolveTarget(req.params.id);
      const raw = await target.adapter.captureScreen(target.serial);
      const buf = Buffer.isBuffer(raw) ? raw : raw.buffer;
      const contentType = !Buffer.isBuffer(raw) && raw.contentType ? raw.contentType : 'image/png';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
    })
  );

  app.post(
    '/api/devices/:id/scrcpy/start',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (target.platform !== 'android' || target.simulated) {
        return res.status(400).json({ error: 'scrcpy is only available for real Android ADB devices.' });
      }
      const cur = storage.getSettings();
      const out = await android.startScrcpy(target.serial, {
        maxSize: req.body?.maxSize ?? cur.scrcpyMaxSize,
        bitRate: req.body?.bitRate ?? cur.scrcpyBitRate,
        maxFps: req.body?.maxFps ?? cur.scrcpyMaxFps
      });
      res.json(out);
    })
  );

  app.post(
    '/api/devices/:id/scrcpy/stop',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      res.json(await android.stopScrcpy(target.serial));
    })
  );

  app.post(
    '/api/devices/:id/record/start',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (target.platform !== 'android' || target.simulated) {
        return res.status(400).json({ error: 'Screen recording is currently supported on real Android devices.' });
      }
      const cur = storage.getSettings();
      const out = await android.startRecording(target.serial, {
        maxSize: req.body?.maxSize ?? cur.scrcpyMaxSize,
        bitRate: req.body?.bitRate ?? cur.scrcpyBitRate
      });
      res.json(out);
    })
  );

  app.post(
    '/api/devices/:id/record/stop',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const out = await android.stopRecording(target.serial);
      res.json({ ...out, downloadUrl: `/api/recordings/${encodeURIComponent(out.filename)}` });
    })
  );

  app.get('/api/recordings/:filename', (req, res) => {
    const safe = path.basename(req.params.filename);
    const full = path.join(recordingsDir, safe);
    if (!fs.existsSync(full)) return res.status(404).json({ error: 'Recording not found' });
    res.download(full, safe);
  });

  app.get(
    '/api/devices/:id/bluetooth',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (target.platform !== 'android') {
        return res.status(400).json({ error: 'Bluetooth dumpsys inspection is currently supported on Android devices.' });
      }
      res.json(await target.adapter.getBluetoothStatus(target.serial));
    })
  );

  app.post(
    '/api/devices/:id/input',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const result = await target.adapter.sendInput(target.serial, req.body);
      res.json(result);
    })
  );

  app.get(
    '/api/devices/:id/files',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (target.simulated) return res.json({ path: '/sdcard', entries: [] });
      const defaultPath = target.platform === 'android' ? '/sdcard' : '/';
      const targetPath = String(req.query.path || defaultPath);
      const result = await target.adapter.listFiles(target.serial, targetPath);
      res.json(result);
    })
  );

  app.post(
    '/api/devices/:id/files/push',
    upload.array('files', 20),
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const targetDir = String(req.body?.dir || (target.platform === 'android' ? '/sdcard' : '/'));
      const uploaded = req.files || [];
      if (!uploaded.length) return res.status(400).json({ error: 'No files uploaded' });

      const results = [];
      try {
        for (const file of uploaded) {
          try {
            const item = await target.adapter.pushFile(target.serial, file.path, targetDir, file.originalname);
            storage.recordTransfer({
              deviceId: req.params.id,
              deviceName: target.device?.name || target.serial,
              direction: 'push',
              localPath: file.originalname,
              remotePath: item.path,
              sizeBytes: file.size,
              status: 'success'
            });
            results.push(item);
          } catch (err) {
            storage.recordTransfer({
              deviceId: req.params.id,
              deviceName: target.device?.name || target.serial,
              direction: 'push',
              localPath: file.originalname,
              remotePath: targetDir,
              sizeBytes: file.size,
              status: 'error',
              error: err.message
            });
            throw err;
          }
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
      const target = registry.resolveTarget(req.params.id);
      const remotePath = String(req.query.path || '');
      if (!remotePath) return res.status(400).json({ error: 'path query parameter is required' });

      const { tmpDir, localDest, filename } = await target.adapter.pullFileToTemp(target.serial, remotePath);
      const sizeBytes = fs.existsSync(localDest) ? fs.statSync(localDest).size : 0;
      storage.recordTransfer({
        deviceId: req.params.id,
        deviceName: target.device?.name || target.serial,
        direction: 'pull',
        localPath: filename,
        remotePath,
        sizeBytes,
        status: 'success'
      });

      res.download(localDest, filename, () => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      });
    })
  );

  app.get(
    '/api/devices/:id/files/preview',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const remotePath = String(req.query.path || '');
      if (!remotePath) return res.status(400).json({ error: 'path query parameter is required' });

      const { tmpDir, localDest, filename } = await target.adapter.pullFileToTemp(target.serial, remotePath);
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
      const target = registry.resolveTarget(req.params.id);
      const { path: targetPath } = req.body || {};
      if (!targetPath) return res.status(400).json({ error: 'path is required' });
      res.json(await target.adapter.mkdir(target.serial, targetPath));
    })
  );

  app.post(
    '/api/devices/:id/files/rename',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const { from, to } = req.body || {};
      if (!from || !to) return res.status(400).json({ error: 'from and to are required' });
      res.json(await target.adapter.renameFile(target.serial, from, to));
    })
  );

  app.delete(
    '/api/devices/:id/files',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const targetPath = String(req.query.path || req.body?.path || '');
      if (!targetPath) return res.status(400).json({ error: 'path is required' });
      res.json(await target.adapter.deleteFile(target.serial, targetPath));
    })
  );

  app.get('/api/transfers', (req, res) => {
    const limit = Number(req.query.limit || 100);
    res.json({ transfers: storage.listTransferHistory(limit) });
  });

  app.get(
    '/api/devices/:id/apps',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (target.simulated) return res.json({ apps: [] });
      const includeSystem = req.query.system === 'true';
      const apps =
        target.platform === 'android'
          ? await android.listApps(target.serial, includeSystem)
          : await ios.listApps(target.serial);
      res.json({ apps });
    })
  );

  app.post(
    '/api/devices/:id/apps/install',
    upload.single('package'),
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (!req.file) return res.status(400).json({ error: 'Package file is required' });
      const ext = path.extname(req.file.originalname) || (target.platform === 'android' ? '.apk' : '.app');
      const renamed = req.file.path + ext;
      fs.renameSync(req.file.path, renamed);
      try {
        const result =
          target.platform === 'android'
            ? await android.installApk(target.serial, renamed)
            : await ios.installApp(target.serial, renamed);
        res.json(result);
      } finally {
        fs.rmSync(renamed, { force: true });
      }
    })
  );

  app.post(
    '/api/devices/:id/apps/:pkg/action',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const pkg = req.params.pkg;
      const { action } = req.body || {};
      const result =
        target.platform === 'android'
          ? await android.appAction(target.serial, pkg, action)
          : await ios.appAction(target.serial, pkg, action);
      res.json(result);
    })
  );

  app.get(
    '/api/devices/:id/ui',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      if (target.platform !== 'android') {
        return res.status(400).json({ error: 'UI hierarchy inspection is currently supported on Android devices.' });
      }
      res.json(await target.adapter.inspectUi(target.serial));
    })
  );

  app.post(
    '/api/devices/:id/debug',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const { toggle, value } = req.body || {};
      if (target.platform === 'android') {
        return res.json(await android.applyDebugToggle(target.serial, toggle, value));
      }
      if (toggle === 'darkMode') {
        return res.json(await ios.sendInput(target.serial, { type: 'appearance', value }));
      }
      return res.status(400).json({ error: `Debug toggle "${toggle}" is not supported on iOS.` });
    })
  );

  app.post(
    '/api/devices/:id/shell',
    asyncRoute(async (req, res) => {
      const target = registry.resolveTarget(req.params.id);
      const { command } = req.body || {};
      if (!command) return res.status(400).json({ error: 'command is required' });
      if (target.platform !== 'android') {
        return res.status(400).json({ error: 'Interactive device shell is only supported for Android ADB devices.' });
      }
      res.json(await target.adapter.runShell(target.serial, command));
    })
  );

  // Log filters & diagnostics
  app.get('/api/log-filters', (_req, res) => {
    res.json({ filters: storage.listLogFilters() });
  });

  app.post('/api/log-filters', (req, res) => {
    res.json({ filter: storage.saveLogFilter(req.body || {}) });
  });

  app.delete('/api/log-filters/:id', (req, res) => {
    res.json(storage.deleteLogFilter(req.params.id));
  });

  app.get('/api/diagnostics/events', (req, res) => {
    res.json({ events: storage.listDiagnosticEvents(Number(req.query.limit || 200)) });
  });

  app.get('/api/diagnostics/app-logs', (req, res) => {
    res.json({ logs: logger.getRecent(Number(req.query.limit || 200)) });
  });

  // Workflows & Automation Runs
  app.get('/api/workflows', (_req, res) => {
    res.json({ workflows: storage.listWorkflows() });
  });

  app.post('/api/workflows', (req, res) => {
    res.json({ workflow: storage.saveWorkflow(req.body || {}) });
  });

  app.delete('/api/workflows/:id', (req, res) => {
    res.json(storage.deleteWorkflow(req.params.id));
  });

  app.post(
    '/api/runs',
    asyncRoute(async (req, res) => {
      const { workflowId, workflowInline, androidId, iosId, parameters } = req.body || {};
      const run = await automation.startWorkflow({ workflowId, workflowInline, androidId, iosId, parameters });
      res.json(run);
    })
  );

  app.post('/api/runs/:runId/gate', (req, res) => {
    const { approved, note } = req.body || {};
    res.json(automation.resolveManualGate(req.params.runId, Boolean(approved), note));
  });

  app.post('/api/runs/:runId/abort', (req, res) => {
    res.json(automation.abortRun(req.params.runId));
  });

  app.get('/api/runs', (req, res) => {
    res.json({ runs: storage.listTestRuns(Number(req.query.limit || 50)) });
  });

  app.get('/api/runs/:runId', (req, res) => {
    const detail = storage.getTestRunDetail(req.params.runId);
    if (!detail) return res.status(404).json({ error: 'Run not found' });
    res.json({ run: detail });
  });

  app.get('/api/runs/:runId/report.html', (req, res) => {
    const file = path.join(reports.getRunDir(req.params.runId), 'report.html');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'HTML report not found' });
    res.sendFile(file);
  });

  app.get('/api/runs/:runId/report.json', (req, res) => {
    const file = path.join(reports.getRunDir(req.params.runId), 'report.json');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'JSON report not found' });
    res.download(file, `${req.params.runId}-report.json`);
  });

  app.get('/api/runs/:runId/artifact', (req, res) => {
    const fileParam = String(req.query.file || '');
    const safe = path.basename(fileParam);
    const full = path.join(reports.getRunDir(req.params.runId), safe);
    if (!fs.existsSync(full)) return res.status(404).json({ error: 'Artifact not found' });
    res.sendFile(full);
  });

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
  const eventClients = new Set();

  const broadcastEvent = (payload) => {
    const data = JSON.stringify(payload);
    for (const client of eventClients) {
      if (client.readyState === client.OPEN) {
        client.send(data);
      }
    }
  };

  registry.on('event', (ev) => broadcastEvent({ type: 'device-event', event: ev }));
  registry.on('devices', (devices) => broadcastEvent({ type: 'devices', devices }));
  automation.on('run-event', (ev) => broadcastEvent({ type: 'automation', ...ev }));
  logger.on('entry', (entry) => broadcastEvent({ type: 'app-log', entry }));

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/ws/stream' || url.pathname === '/ws/logs' || url.pathname === '/ws/events') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, url);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, _req, url) => {
    if (url.pathname === '/ws/events') {
      eventClients.add(ws);
      ws.on('close', () => eventClients.delete(ws));
      return;
    }

    const deviceId = url.searchParams.get('id');
    let resolved;
    try {
      resolved = registry.resolveTarget(deviceId);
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
            const raw = await resolved.adapter.captureScreen(resolved.serial);
            const buf = Buffer.isBuffer(raw) ? raw : raw?.buffer;
            const isSvg = !Buffer.isBuffer(raw) && raw?.contentType === 'image/svg+xml';
            if (active && ws.readyState === ws.OPEN && buf?.length) {
              if (isSvg) {
                ws.send(JSON.stringify({ type: 'svg-frame', svg: buf.toString('utf8') }));
              } else {
                ws.send(buf);
              }
            }
          } catch (err) {
            if (active && ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify({ type: 'error', error: err.message }));
            }
          }
        }
        if (!active || ws.readyState !== ws.OPEN) return;
        const intervalMs = Math.round(1000 / fps);
        const waitMs = Math.max(80, intervalMs - (Date.now() - started));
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
      if (resolved.simulated) {
        ws.send(JSON.stringify({ type: 'log', entry: { timestamp: new Date().toISOString().slice(11, 23), pid: '0', tid: '0', level: 'I', tag: 'SimulatedLab', message: 'Simulated log stream active (no real hardware attached)', raw: 'Simulated log stream active' } }));
        return;
      }

      const sendJson = (payload) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(payload));
        }
      };

      const child =
        resolved.platform === 'android'
          ? android.spawnLogcat(
              resolved.serial,
              (entry) => sendJson({ type: 'log', entry }),
              (error) => sendJson({ type: 'error', error }),
              (code) => sendJson({ type: 'closed', code })
            )
          : ios.spawnLogs(
              resolved.serial,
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

  const cleanup = () => {
    registry.stopMonitoring();
    android.cleanup();
    storage.close();
  };

  return { app, server, android, ios, registry, storage, automation, reports, logger, cleanup };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT ?? 4310);
  const { server, registry, cleanup } = createDeviceDeckServer();
  registry.startMonitoring(4500);
  server.listen(port, '127.0.0.1', () => {
    const addr = server.address();
    const url = `http://127.0.0.1:${addr.port}`;
    console.log(`AUTOLAB_READY=${url}`);
    console.log(`AutoLab Workbench server listening on ${url}`);
  });
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
}
