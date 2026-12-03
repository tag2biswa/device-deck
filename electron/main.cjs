const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');

let mainWindow = null;
let serverProc = null;
let serverUrl = process.env.AUTOLAB_DEV_URL || null;

function startBackendServer() {
  if (serverUrl) {
    return Promise.resolve(serverUrl);
  }

  return new Promise((resolve, reject) => {
    const serverEntry = path.resolve(__dirname, '../server/index.js');
    const dataDir = path.join(app.getPath('userData'), 'autolab-data');
    const port = process.env.PORT || '0';

    serverProc = spawn(process.env.AUTOLAB_NODE_BIN || 'node', [serverEntry], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: port,
        AUTOLAB_DATA_DIR: dataDir
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let resolved = false;
    let stderrBuf = '';

    serverProc.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      const match = text.match(/AUTOLAB_READY=(http:\/\/[^\s]+)/);
      if (match && !resolved) {
        resolved = true;
        serverUrl = match[1];
        resolve(serverUrl);
      }
    });

    serverProc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    serverProc.on('exit', (code) => {
      if (!resolved) {
        reject(new Error(`AutoLab backend exited early (${code}): ${stderrBuf}`));
      }
    });

    setTimeout(() => {
      if (!resolved) {
        reject(new Error(`Timed out waiting for AutoLab backend: ${stderrBuf}`));
      }
    }, 15000);
  });
}

function createWindow(targetUrl) {
  mainWindow = new BrowserWindow({
    width: 1560,
    height: 980,
    minWidth: 1180,
    minHeight: 740,
    title: 'AutoLab Workbench',
    backgroundColor: '#090d14',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('autolab:get-meta', () => ({
  isElectron: true,
  platform: process.platform,
  electronVersion: process.versions.electron,
  nodeVersion: process.versions.node,
  appVersion: app.getVersion(),
  serverUrl
}));

ipcMain.handle('autolab:save-dialog', async (_event, opts = {}) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: opts.defaultPath || 'autolab-export.txt',
    filters: opts.filters || undefined
  });
  return result.canceled ? null : result.filePath;
});

ipcMain.handle('autolab:open-path', async (_event, targetPath) => {
  if (!targetPath) return false;
  await shell.openPath(targetPath);
  return true;
});

ipcMain.handle('autolab:toggle-fullscreen', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

app.whenReady().then(async () => {
  try {
    const url = await startBackendServer();
    createWindow(url);
  } catch (err) {
    dialog.showErrorBox('AutoLab Workbench Startup Error', err.message || String(err));
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverUrl) {
      createWindow(serverUrl);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill('SIGTERM');
  }
});
