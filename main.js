// RezzigCAD - Electron main process
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function dwg2dxfPath() {
  const base = process.resourcesPath && process.resourcesPath !== process.cwd()
    ? process.resourcesPath : path.join(__dirname);
  return path.join(base, 'bin', process.platform === 'win32' ? 'dwg2dxf.exe' : 'dwg2dxf');
}

function convertDwg(filePath) {
  return new Promise((resolve, reject) => {
    const bin = dwg2dxfPath();
    if (!fs.existsSync(bin)) {
      reject(new Error('dwg2dxf binary not bundled. Open DXF files, or convert DWG with the free ODA File Converter.'));
      return;
    }
    const out = path.join(os.tmpdir(), 'rezzigcad-' + Date.now() + '.dxf');
    execFile(bin, ['-o', out, filePath], { timeout: 120000 }, (err) => {
      if (err) { reject(err); return; }
      fs.readFile(out, 'utf8', (e2, txt) => {
        fs.unlink(out, () => {});
        if (e2) reject(e2); else resolve(txt);
      });
    });
  });
}

async function openInto(win) {
  const r = await dialog.showOpenDialog(win, {
    title: 'فتح ملف',
    filters: [
      { name: 'CAD files', extensions: ['dxf', 'dwg', 'json'] },
      { name: 'DXF', extensions: ['dxf'] },
      { name: 'DWG (via LibreDWG converter)', extensions: ['dwg'] },
      { name: 'RezzigCAD project', extensions: ['json'] }
    ],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths.length) return;
  const p = r.filePaths[0];
  try {
    let txt;
    if (/\.dwg$/i.test(p)) txt = await convertDwg(p);
    else txt = fs.readFileSync(p, 'utf8');
    win.webContents.send('load-text', txt);
  } catch (e) {
    dialog.showErrorBox('RezzigCAD', 'Could not open file: ' + e.message);
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    backgroundColor: '#101216',
    title: 'RezzigCAD',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  const menu = Menu.buildFromTemplate([
    {
      label: 'ملف',
      submenu: [
        { label: 'فتح…', accelerator: 'CmdOrCtrl+O', click: () => openInto(win) },
        { type: 'separator' },
        { role: 'quit', label: 'خروج' }
      ]
    },
    { label: 'عرض', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] }
  ]);
  Menu.setApplicationMenu(menu);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

ipcMain.handle('open-file', (e) => openInto(BrowserWindow.fromWebContents(e.sender)));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
