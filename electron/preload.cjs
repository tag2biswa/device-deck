const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('autolabDesktop', {
  isElectron: true,
  getMeta: () => ipcRenderer.invoke('autolab:get-meta'),
  saveDialog: (opts) => ipcRenderer.invoke('autolab:save-dialog', opts),
  openPath: (targetPath) => ipcRenderer.invoke('autolab:open-path', targetPath),
  toggleFullscreen: () => ipcRenderer.invoke('autolab:toggle-fullscreen')
});
