const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
  openFile: () => ipcRenderer.invoke('open-file'),
  onLoadText: (cb) => ipcRenderer.on('load-text', (e, txt) => cb(txt))
});
