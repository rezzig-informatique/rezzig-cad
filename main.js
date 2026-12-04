// RezzigCAD - Electron main process
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function binPath(name) {
  const base = process.resourcesPath && process.resourcesPath !== process.cwd()
    ? process.resourcesPath : path.join(__dirname);
  return path.join(base, 'bin', process.platform === 'win32' ? name + '.exe' : name);
}
function dwg2dxfPath() { return binPath('dwg2dxf'); }
function dxf2dwgPath() { return binPath('dxf2dwg'); }

// Export DWG (AutoCAD R2000) via LibreDWG's dxf2dwg. Inserts are flattened
// by the renderer before saving because dxf2dwg does not write BLOCK defs.
function saveDwg(win, dxfText, ver) {
  return new Promise(async (resolve) => {
    const bin = dxf2dwgPath();
    if (!fs.existsSync(bin)) {
      resolve({ error: 'أداة dxf2dwg غير مرفقة في هذه النسخة. احفظ DXF بدلاً منه، أو استخدم نسخة مبنية بـ LibreDWG.' });
      return;
    }
    const r = await dialog.showSaveDialog(win, {
      title: 'تصدير DWG (AutoCAD R2000)',
      defaultPath: 'rezzig-cad.dwg',
      filters: [{ name: 'DWG (R2000)', extensions: ['dwg'] }]
    });
    if (r.canceled || !r.filePath) { resolve({ ok: false }); return; }
    const tmp = path.join(os.tmpdir(), 'rezzig-cad-export-' + Date.now() + '.dxf');
    try {
      fs.writeFileSync(tmp, dxfText, 'utf8');
      const args = ['-y', '-o', r.filePath];
      if (ver && /^r(2000|2004|2007|2010|2013|2018)$/.test(ver)) args.push('--as', ver);
      args.push(tmp);
      execFile(bin, args, (err, stdout, stderr) => {
        fs.unlink(tmp, () => {});
        if (err) resolve({ error: 'dxf2dwg failed: ' + (stderr || err.message) });
        else resolve({ ok: true, path: r.filePath });
      });
    } catch (e) { resolve({ error: e.message }); }
  });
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
        { label: 'تصدير DWG…', click: () => win.webContents.send('request-save-dwg') },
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
ipcMain.handle('save-dwg', (e, dxfText, ver) => saveDwg(BrowserWindow.fromWebContents(e.sender), dxfText, ver));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
