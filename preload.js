const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
  openFile: () => ipcRenderer.invoke('open-file'),
  saveDwg: (dxfText, ver) => ipcRenderer.invoke('save-dwg', dxfText, ver),
  onLoadText: (cb) => ipcRenderer.on('load-text', (e, txt) => cb(txt)),
  onRequestSaveDwg: (cb) => ipcRenderer.on('request-save-dwg', () => cb())
});
