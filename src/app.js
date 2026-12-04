/* RezzigCAD - app.js : 2D CAD canvas app (own code, MIT). */
(function () {
'use strict';

/* ---------- state ---------- */
function newDoc() {
  return { layers: { '0': { name: '0', color: 7, visible: true } }, blocks: {}, entities: [], skipped: {}, paper: 0, header: { insunits: 4 }, xrefs: {} };
}
let doc = newDoc();
let sel = new Set();
let view = { scale: 20, ox: 500, oy: 350 };
let tool = 'select';
let pending = [];
let offsetDist = null, filletR = null;
let mpSrc = null;
function dimStyle() { doc.dimstyle = doc.dimstyle || { h: 2.5, asz: 2.5, ext: 0.625, dec: 2 }; return doc.dimstyle; }
function textStyle() { doc.textstyle = doc.textstyle || { font: 'Tahoma', h: 2.5 }; return doc.textstyle; }
let paperMode = false;
function layouts() { if (!doc.layouts) doc.layouts = [{ name: 'الورقة 1', entities: doc.paperEntities || [] }]; return doc.layouts; }
let activeLayout = 0;
let view3d = false;
let view3dAng = { az: -Math.PI / 4, el: Math.atan(1 / Math.sqrt(2)) };
let view3dZoom = 1;
let orbit = null;
let insertBlock = null;
let clipboard = [];
let peditMode = null;
let divBlock = null;
let chamferD = null;
let lastPoint = null;
let mouse = { sx: 0, sy: 0, wx: 0, wy: 0 };
let snapPt = null;
let dynOn = true;
let polarOn = true;
let gripDrag = null; // {e, grip}
let lengthenLen = null, divN = null, measD = null;
let revSrc = null, stretchSel = null;
let ortho = false, gridOn = true, snapOn = true, lwtOn = true;
let undoStack = [];
let redoStack = [];
let textH = 2.5;
let drag = null;
let selBox = null;
let activeLayer = '0';
let dpr = 1;

const canvas = document.getElementById('cv');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const statusTextEl = document.getElementById('status-text') || statusEl;
const layersEl = document.getElementById('layers');
const toastEl = document.getElementById('toast');

const PALETTE = [1, 2, 3, 4, 5, 6, 8, 9]; /* ACI choices */

function resize() {
  dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  draw();
}
window.addEventListener('resize', resize);

/* ---------- geometry helpers ---------- */
const w2sX = wx => wx * view.scale + view.ox;
const w2sY = wy => -wy * view.scale + view.oy;
function s2w(sx, sy) { return [(sx - view.ox) / view.scale, -(sy - view.oy) / view.scale]; }

function layerOf(e) { return doc.layers[e.layer] || doc.layers['0']; }
function isVisible(e) { const l = layerOf(e); return !l || l.visible !== false; }
function colorOf(e, layerOverride) {
  if (e.color != null && e.color !== 256) { const c = DXF.aciToHex(e.color); if (c) return c; }
  const l = layerOverride || layerOf(e);
  if (l) { const c = DXF.aciToHex(l.color); if (c) return c; }
  return '#e8e8e8';
}

function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx, cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}
function angNorm(a) { while (a < 0) a += Math.PI * 2; while (a >= Math.PI * 2) a -= Math.PI * 2; return a; }
function angInSweep(a, a0, a1) { /* ccw sweep a0->a1 */
  a = angNorm(a); a0 = angNorm(a0); a1 = angNorm(a1);
  if (a1 < a0) a1 += Math.PI * 2;
  if (a < a0) a += Math.PI * 2;
  return a <= a1 + 1e-9;
}
function arcPoints(cx, cy, r, a0, a1, ccw, n) {
  const pts = [];
  let sweep = ccw ? (a1 - a0) : (a0 - a1);
  while (sweep < 0) sweep += Math.PI * 2;
  if (sweep === 0) sweep = Math.PI * 2;
  for (let j = 0; j <= n; j++) {
    const a = ccw ? a0 + sweep * j / n : a0 - sweep * j / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}
function flatPolyline(e, perArc) {
  const out = [];
  const pts = e.points, n = pts.length;
  const segs = e.closed ? n : n - 1;
  for (let j = 0; j < segs; j++) {
    const p1 = pts[j], p2 = pts[(j + 1) % n];
    const b = (e.bulges || [])[j] || 0;
    if (b) {
      const arc = DXF.segArc(p1, p2, b);
      if (arc) {
        const ap = arcPoints(arc.cx, arc.cy, arc.r, arc.a0, arc.a1, arc.ccw, perArc || 8);
        for (let k = (j === 0 ? 0 : 1); k < ap.length; k++) out.push(ap[k]);
        continue;
      }
    }
    if (j === 0) out.push(p1);
    out.push(p2);
  }
  return out;
}
function ellipsePts(e, n) {
  const rx = Math.hypot(e.mx, e.my), rot = Math.atan2(e.my, e.mx);
  const ry = rx * (e.ratio || 1);
  let sweep = e.a1 - e.a0;
  if (Math.abs(sweep - Math.PI * 2) < 1e-9 || sweep === 0) sweep = Math.PI * 2;
  const pts = [];
  const closed = Math.abs(Math.abs(sweep) - Math.PI * 2) < 1e-6;
  const nn = closed ? (n || 72) : Math.max(8, Math.round((n || 72) * Math.abs(sweep) / (Math.PI * 2)));
  for (let j = 0; j <= nn; j++) {
    const t = e.a0 + sweep * j / nn;
    const x = rx * Math.cos(t), y = ry * Math.sin(t);
    pts.push([e.cx + x * Math.cos(rot) - y * Math.sin(rot), e.cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return pts;
}

/* ---------- entity transforms (own drawings) ---------- */
function translateEntity(e, dx, dy) {
  switch (e.type) {
    case 'line': e.x1 += dx; e.x2 += dx; e.y1 += dy; e.y2 += dy; break;
    case 'circle': case 'arc': case 'ellipse': e.cx += dx; e.cy += dy; break;
    case 'polyline': e.points.forEach(p => { p[0] += dx; p[1] += dy; }); break;
    case 'text': case 'point': case 'insert': e.x += dx; e.y += dy; break;
    case 'solid': case 'face': e.pts.forEach(p => { p[0] += dx; p[1] += dy; }); break;
  }
}
function rotateEntity(e, cx, cy, ang) {
  const R = (x, y) => {
    const dx = x - cx, dy = y - cy;
    return [cx + dx * Math.cos(ang) - dy * Math.sin(ang), cy + dx * Math.sin(ang) + dy * Math.cos(ang)];
  };
  switch (e.type) {
    case 'line': { const a = R(e.x1, e.y1), b = R(e.x2, e.y2); e.x1 = a[0]; e.y1 = a[1]; e.x2 = b[0]; e.y2 = b[1]; break; }
    case 'circle': { const a = R(e.cx, e.cy); e.cx = a[0]; e.cy = a[1]; break; }
    case 'arc': { const a = R(e.cx, e.cy); e.cx = a[0]; e.cy = a[1]; e.a0 += ang; e.a1 += ang; break; }
    case 'ellipse': {
      const a = R(e.cx, e.cy); e.cx = a[0]; e.cy = a[1];
      const m = R(e.cx + e.mx, e.cy + e.my); e.mx = m[0] - e.cx; e.my = m[1] - e.cy;
      break;
    }
    case 'polyline': e.points = e.points.map(p => R(p[0], p[1])); break;
    case 'text': { const a = R(e.x, e.y); e.x = a[0]; e.y = a[1]; e.rot = (e.rot || 0) + ang; break; }
    case 'point': { const a = R(e.x, e.y); e.x = a[0]; e.y = a[1]; break; }
    case 'insert': { const a = R(e.x, e.y); e.x = a[0]; e.y = a[1]; e.rot = (e.rot || 0) + ang; break; }
    case 'solid': case 'face': e.pts = e.pts.map(p => { const q = R(p[0], p[1]); return p.length > 2 ? [q[0], q[1], p[2]] : q; }); break;
  }
}
function cloneEntity(e) { return JSON.parse(JSON.stringify(e)); }

/* ---------- history ---------- */
function pushHistory() {
  markIndexDirty();
  undoStack.push(JSON.stringify({ entities: doc.entities, layers: doc.layers, blocks: doc.blocks, xrefs: doc.xrefs || {}, paperEntities: doc.paperEntities || [], header: doc.header || {} }));
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
}
function undo() {
  const s = undoStack.pop();
  if (!s) { toast('لا شيء للتراجع عنه'); return; }
  redoStack.push(JSON.stringify({ entities: doc.entities, layers: doc.layers, blocks: doc.blocks, xrefs: doc.xrefs || {}, paperEntities: doc.paperEntities || [], header: doc.header || {} }));
  const o = JSON.parse(s);
  doc.entities = o.entities; doc.layers = o.layers; doc.blocks = o.blocks || {};
  doc.xrefs = o.xrefs || {}; doc.paperEntities = o.paperEntities || []; doc.header = o.header || { insunits: 4 };
  sel.clear(); refreshLayers(); draw();
}
function redo() {
  const s = redoStack.pop();
  if (!s) { toast('لا شيء لإعادته'); return; }
  undoStack.push(JSON.stringify({ entities: doc.entities, layers: doc.layers, blocks: doc.blocks, xrefs: doc.xrefs || {}, paperEntities: doc.paperEntities || [], header: doc.header || {} }));
  const o = JSON.parse(s);
  doc.entities = o.entities; doc.layers = o.layers; doc.blocks = o.blocks || {};
  doc.xrefs = o.xrefs || {}; doc.paperEntities = o.paperEntities || []; doc.header = o.header || { insunits: 4 };
  sel.clear(); refreshLayers(); draw();
}

/* ---------- drawing ---------- */
/* ---------- linetypes & lineweights ---------- */
const LT_PATTERNS = {
  DASHED: [1.25, -0.625], HIDDEN: [0.625, -0.3125], CENTER: [3.125, -0.625, 0.625, -0.625],
  DASHDOT: [1.25, -0.625, 0, -0.625], DOT: [0, -0.625], PHANTOM: [3.125, -0.625, 0.625, -0.625, 0, -0.625]
};
const LT_NAMES = ['CONTINUOUS', 'DASHED', 'HIDDEN', 'CENTER', 'DASHDOT', 'DOT', 'PHANTOM'];
function ltOf(e, layerOverride) {
  const lt = e.linetype || ((layerOverride || layerOf(e) || {}).linetype);
  return lt && lt !== 'BYLAYER' ? lt.toUpperCase() : 'CONTINUOUS';
}
function lwPx(e, layerOverride) {
  if (!lwtOn) return 1;
  let lw = e.linewt;
  if (lw == null) lw = (layerOverride || layerOf(e) || {}).linewt;
  if (lw == null || lw < 0) return 0;
  return Math.max(1, lw / 100 * view.scale);
}
function styleStroke(e, col, selected) {
  if (selected) { strokePath(col, 2.5, null); return; }
  let lts = (doc.header && doc.header.ltscale) || 1;
  if (e.ltscale) lts *= e.ltscale;
  const pat = (doc.linetypes && doc.linetypes[ltOf(e)]) || LT_PATTERNS[ltOf(e)];
  const px = lwPx(e) || 1.5;
  strokePath(col, px, pat ? pat.map(d => (d <= 0 ? Math.max(-d * lts * view.scale, 0.01) : d * lts * view.scale)) : null);
}

/* ---------- linetype/lineweight end ---------- */
function setXform() {
  ctx.setTransform(dpr * view.scale, 0, 0, -dpr * view.scale, dpr * view.ox, dpr * view.oy);
}
function strokePath(col, lw, dash) {
  ctx.strokeStyle = col;
  ctx.lineWidth = (lw || 1.5) / view.scale;
  ctx.setLineDash(dash ? dash.map(d => d / view.scale) : []);
  ctx.stroke();
  ctx.setLineDash([]);
}
function drawEntity(e, selected, layerOverride, depth) {
  const col = selected ? '#39c5ff' : colorOf(e, layerOverride);
  ctx.beginPath();
  switch (e.type) {
    case 'line':
      ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2);
      styleStroke(e, col, selected);
      break;
    case 'circle':
      ctx.arc(e.cx, e.cy, e.r, 0, Math.PI * 2, false);
      styleStroke(e, col, selected);
      break;
    case 'arc':
      ctx.arc(e.cx, e.cy, e.r, e.a0, e.a1, false);
      styleStroke(e, col, selected);
      break;
    case 'polyline': {
      const fp = flatPolyline(e, 12);
      if (!fp.length) break;
      ctx.moveTo(fp[0][0], fp[0][1]);
      for (let j = 1; j < fp.length; j++) ctx.lineTo(fp[j][0], fp[j][1]);
      styleStroke(e, col, selected);
      break;
    }
    case 'ellipse':
      ctx.ellipse(e.cx, e.cy, Math.hypot(e.mx, e.my), Math.hypot(e.mx, e.my) * (e.ratio || 1),
        Math.atan2(e.my, e.mx), e.a0, e.a1, false);
      styleStroke(e, col, selected);
      break;
    case 'text': {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.rot || 0);
      ctx.scale(1, -1);
      ctx.fillStyle = col;
      ctx.font = (e.h || 2.5) + "px '" + (textStyle().font || 'Tahoma') + "', Tahoma, Arial, sans-serif";
      ctx.textBaseline = 'alphabetic';
      const lines = (e.str || '').split('\n');
      for (let j = 0; j < lines.length; j++) ctx.fillText(lines[j], 0, -j * (e.h || 2.5) * 1.25);
      ctx.restore();
      if (selected) {
        ctx.beginPath();
        ctx.arc(e.x, e.y, 3 / view.scale, 0, Math.PI * 2);
        ctx.fillStyle = '#39c5ff'; ctx.fill();
      }
      break;
    }
    case 'point': {
      const s = 5 / view.scale;
      ctx.moveTo(e.x - s, e.y); ctx.lineTo(e.x + s, e.y);
      ctx.moveTo(e.x, e.y - s); ctx.lineTo(e.x, e.y + s);
      strokePath(col, 1.5);
      break;
    }
    case 'solid': case 'face': {
      ctx.moveTo(e.pts[0][0], e.pts[0][1]);
      for (let j = 1; j < e.pts.length; j++) ctx.lineTo(e.pts[j][0], e.pts[j][1]);
      ctx.closePath();
      ctx.fillStyle = col; ctx.globalAlpha = selected ? 0.9 : 0.75; ctx.fill(); ctx.globalAlpha = 1;
      if (selected) strokePath('#39c5ff', 2);
      break;
    }
    case 'hatch': {
      const fc = e.fillColor != null ? (DXF.aciToHex(e.fillColor) || col) : col;
      for (const lp of e.loops) {
        ctx.beginPath();
        if (lp.poly) {
          const fp = flatPolyline({ points: lp.pts, bulges: lp.bulges, closed: lp.closed }, 8);
          if (fp.length < 2) continue;
          ctx.moveTo(fp[0][0], fp[0][1]);
          for (let j = 1; j < fp.length; j++) ctx.lineTo(fp[j][0], fp[j][1]);
          ctx.closePath();
        } else {
          let started = false;
          for (const ed of lp.edges) {
            if (ed.t === 1 && ed.x != null && ed.x2 != null) {
              if (!started) { ctx.moveTo(ed.x, ed.y); started = true; } else ctx.lineTo(ed.x, ed.y);
              ctx.lineTo(ed.x2, ed.y2);
            } else if (ed.t === 2 && ed.r != null) {
              const a0 = (ed.a0 || 0) * Math.PI / 180, a1 = (ed.a1 || 0) * Math.PI / 180;
              const ap = arcPoints(ed.x || 0, ed.y || 0, ed.r, a0, a1, ed.ccw !== false, 10);
              for (const pt of ap) { if (!started) { ctx.moveTo(pt[0], pt[1]); started = true; } else ctx.lineTo(pt[0], pt[1]); }
            }
          }
          ctx.closePath();
        }
        ctx.strokeStyle = fc; ctx.lineWidth = 1 / view.scale; ctx.stroke();
        if (e.solid) {
          ctx.fillStyle = fc;
          ctx.globalAlpha = 0.55;
          ctx.fill();
          ctx.globalAlpha = 1;
        } else {
          /* approximate pattern hatch with straight lines at the pattern angle */
          ctx.save();
          ctx.clip();
          const ang = (e.angle || 45) * Math.PI / 180;
          const spacing = Math.max(e.scale || 1, 5 / view.scale);
          let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
          const addP = p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
          if (lp.poly) lp.pts.forEach(addP);
          else lp.edges.forEach(ed => { if (ed.x != null) { addP([ed.x, ed.y]); if (ed.x2 != null) addP([ed.x2, ed.y2]); } });
          const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          const diag = Math.hypot(x1 - x0, y1 - y0) / 2 + spacing;
          const dx = Math.cos(ang), dy = Math.sin(ang);
          const px = -dy, py = dx;
          ctx.beginPath();
          for (let o = -diag; o <= diag; o += spacing) {
            ctx.moveTo(cx + px * o - dx * diag, cy + py * o - dy * diag);
            ctx.lineTo(cx + px * o + dx * diag, cy + py * o + dy * diag);
          }
          ctx.globalAlpha = 0.7;
          ctx.strokeStyle = fc; ctx.lineWidth = 1 / view.scale; ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.restore();
        }
      }
      break;
    }
    case 'xline': case 'ray': {
      const L = Math.hypot(canvas.width, canvas.height) / view.scale;
      const d = Math.hypot(e.dx, e.dy) || 1;
      const ux = e.dx / d, uy = e.dy / d;
      ctx.moveTo(e.x - ux * (e.type === 'ray' ? 0 : L), e.y - uy * (e.type === 'ray' ? 0 : L));
      ctx.lineTo(e.x + ux * L, e.y + uy * L);
      strokePath(col, 1, [8, 4]);
      break;
    }
    case 'insert': {
      const blk = doc.blocks[e.name];
      if (!blk || (depth || 0) > 5) break;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.rot || 0);
      ctx.scale(e.sx == null ? 1 : e.sx, e.sy == null ? 1 : e.sy);
      ctx.translate(-(blk.bx || 0), -(blk.by || 0));
      for (const be of blk.entities) {
        if (be.attrib && be.tag && e.attribs && e.attribs[be.tag] != null) {
          const sub = Object.assign({}, be, { str: String(e.attribs[be.tag]) });
          drawEntity(sub, selected, null, (depth || 0) + 1);
        } else drawEntity(be, selected, null, (depth || 0) + 1);
      }
      ctx.restore();
      if (selected) {
        ctx.beginPath(); ctx.arc(e.x, e.y, 4 / view.scale, 0, Math.PI * 2);
        ctx.strokeStyle = '#39c5ff'; ctx.lineWidth = 2 / view.scale; ctx.stroke();
      }
      break;
    }
  }
}
function niceStep(pxMin) {
  const raw = pxMin / view.scale;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (p * m >= raw) return p * m;
  return p * 10;
}
function drawGrid() {
  if (!gridOn) return;
  const w = canvas.width / dpr, h = canvas.height / dpr;
  const step = niceStep(30);
  const [wx0, wy1] = s2w(0, 0), [wx1, wy0] = s2w(w, h);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = 'rgba(120,130,150,0.35)';
  const gx0 = Math.floor(wx0 / step) * step, gy0 = Math.floor(wy0 / step) * step;
  for (let x = gx0; x <= wx1; x += step)
    for (let y = gy0; y <= wy1; y += step) {
      ctx.fillRect(w2sX(x) - 0.75, w2sY(y) - 0.75, 1.5, 1.5);
    }
  /* axes */
  ctx.strokeStyle = 'rgba(220,80,80,0.5)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(w2sX(0), 0); ctx.lineTo(w2sX(0), h); ctx.stroke();
  ctx.strokeStyle = 'rgba(80,200,80,0.5)';
  ctx.beginPath(); ctx.moveTo(0, w2sY(0)); ctx.lineTo(w, w2sY(0)); ctx.stroke();
}
function drawEntityAny(e, selSet) {
  if (!isVisible(e)) return;
  drawEntity(e, false, null, 0);
}
/* ---------- external references (xref) ---------- */
function attachXref(file) {
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const d2 = DXF.parse(String(rd.result));
      const name = (file.name || 'xref').replace(/\.[^.]+$/, '');
      doc.xrefs = doc.xrefs || {};
      doc.xrefs[name] = { name: name, entities: d2.entities || [], layers: d2.layers || {} };
      refreshLayers();
      draw();
      toast('أُرفق المرجع: ' + name + ' (للعرض فقط — زر دمج لتحويله إلى بلوك)');
    } catch (e2) { toast('تعذّر قراءة المرجع: ' + e2.message); }
  };
  rd.readAsText(file);
}
function bindXref(name) {
  const xr = (doc.xrefs || {})[name];
  if (!xr) return;
  pushHistory();
  if (!doc.blocks[name]) doc.blocks[name] = { name: name, bx: 0, by: 0, entities: cloneEntity(xr.entities) };
  addEntity({ type: 'insert', name: name, x: 0, y: 0, sx: 1, sy: 1, rot: 0 });
  delete doc.xrefs[name];
  refreshLayers();
  draw();
  toast('تم دمج المرجع كبلوك: ' + name);
}
function detachXref(name) {
  pushHistory();
  delete doc.xrefs[name];
  refreshLayers();
  draw();
}
function drawXrefs() {
  const xrs = doc.xrefs || {};
  Object.keys(xrs).forEach(nm => {
    const xr = xrs[nm];
    const ghost = { name: nm, color: 8, visible: true };
    xr.entities.forEach(be => {
      const tmp = Object.assign({}, be);
      if (tmp.type === 'insert') return;
      drawEntity(tmp, false, ghost, 0);
    });
  });
}

/* ---------- 3D isometric preview ---------- */
function isoProject(x, y, z) {
  /* orbit: rotate around Z by az, then tilt by el */
  const ca = Math.cos(view3dAng.az), sa = Math.sin(view3dAng.az);
  const x1 = x * ca - y * sa, y1 = x * sa + y * ca;
  const ce = Math.cos(view3dAng.el), se = Math.sin(view3dAng.el);
  return [x1, (z || 0) * ce - y1 * se];
}
function drawIso() {
  const ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#101216';
  ctx.fillRect(0, 0, cv.width, cv.height);
  const flat = DXF.flatten(doc);
  const ents = (flat.entities || []).filter(isVisible);
  /* project to iso, collect draw items with depth key for painter sort */
  const items = [];
  const proj = p => isoProject(p[0], p[1], p.length > 2 ? p[2] : 0);
  ents.forEach(e => {
    const col = DXF.aciToHex(e.color != null && e.color !== 256 ? e.color : (layerOf(e) || {}).color) || '#cfd6e4';
    if (e.type === 'face' || e.type === 'solid') {
      const pts = e.pts.map(proj);
      const depth = e.pts.reduce((s, p) => s + p[0] + p[1] + (p[2] || 0), 0) / e.pts.length;
      items.push({ kind: 'face', pts: pts, depth: depth, col: col });
    } else if (e.type === 'line') {
      items.push({ kind: 'line', pts: [proj([e.x1, e.y1, e.z1 || 0]), proj([e.x2, e.y2, e.z2 || 0])], depth: e.x1 + e.y1 + (e.z1 || 0), col: col });
    } else if (e.type === 'polyline') {
      const fp = flatPolyline(e, 10);
      items.push({ kind: 'line', pts: fp.map(p => proj(p)), depth: fp.reduce((s, p) => s + p[0] + p[1], 0) / (fp.length || 1), col: col });
    } else if (e.type === 'circle') {
      const pts = [];
      for (let j = 0; j <= 32; j++) pts.push(proj([e.cx + e.r * Math.cos(j / 32 * Math.PI * 2), e.cy + e.r * Math.sin(j / 32 * Math.PI * 2), 0]));
      items.push({ kind: 'line', pts: pts, depth: e.cx + e.cy, col: col });
    } else if (e.type === 'arc') {
      const pts = arcPoints(e.cx, e.cy, e.r, e.a0, e.a1, true, 20).map(p => proj(p));
      items.push({ kind: 'line', pts: pts, depth: e.cx + e.cy, col: col });
    } else if (e.type === 'ellipse') {
      items.push({ kind: 'line', pts: ellipsePts(e, 40).map(p => proj(p)), depth: e.cx + e.cy, col: col });
    } else if (e.type === 'text') {
      items.push({ kind: 'text', p: proj([e.x, e.y, 0]), str: e.str || '', h: e.h || 2.5, depth: e.x + e.y, col: col });
    }
  });
  items.sort((a2, b2) => a2.depth - b2.depth);
  /* fit iso bbox */
  let mnx = 1e18, mxx = -1e18, mny = 1e18, mxy = -1e18;
  items.forEach(it => {
    (it.pts || [it.p]).forEach(p => { mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]); mny = Math.min(mny, p[1]); mxy = Math.max(mxy, p[1]); });
  });
  if (mnx > mxx) return;
  const sc = Math.min(cv.width / (mxx - mnx || 1), cv.height / (mxy - mny || 1)) * 0.9 * view3dZoom;
  const ox = (cv.width - (mxx - mnx) * sc) / 2 - mnx * sc, oy = (cv.height - (mxy - mny) * sc) / 2 - mny * sc;
  ctx.setTransform(sc, 0, 0, sc, ox, oy);
  ctx.lineWidth = 1 / sc;
  ctx.lineCap = 'round';
  items.forEach(it => {
    ctx.strokeStyle = it.col;
    ctx.fillStyle = it.col;
    if (it.kind === 'face') {
      ctx.beginPath();
      ctx.moveTo(it.pts[0][0], -it.pts[0][1]);
      for (let j = 1; j < it.pts.length; j++) ctx.lineTo(it.pts[j][0], -it.pts[j][1]);
      ctx.closePath();
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#101216';
      ctx.stroke();
    } else if (it.kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(it.pts[0][0], -it.pts[0][1]);
      for (let j = 1; j < it.pts.length; j++) ctx.lineTo(it.pts[j][0], -it.pts[j][1]);
      ctx.stroke();
    } else if (it.kind === 'text') {
      ctx.save();
      ctx.translate(it.p[0], -it.p[1]);
      ctx.scale(1 / sc, -1 / sc * -1);
      ctx.font = (it.h * sc) + "px Tahoma, Arial";
      ctx.fillText(it.str, 0, 0);
      ctx.restore();
    }
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#8ab4ff';
  ctx.font = '12px Tahoma';
  ctx.fillText('عرض ثلاثي الأبعاد (معاينة 2D احتياطية) — اضغط 3D للعودة', 10, 20);
}

/* ---------- WebGL shaded 3D view (falls back to drawIso when WebGL is missing) ---------- */
let gl3d = null, gl3dCanvas = null, gl3dMesh = null, gl3dDirty = true, gl3dFailed = false;
let gl3dEnts = null, gl3dKeyMap = null, gl3dDocIdxOf = null, gl3dMats = null;
let gl3dTarget = [0, 0, 0], gl3dBaseDist = 100, pan3d = null;
function render3d() {
  if (!gl3dFailed && !gl3dCanvas) {
    gl3dCanvas = document.createElement('canvas');
    gl3dCanvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:4';
    const wrap = document.getElementById('cv-wrap');
    if (wrap) wrap.appendChild(gl3dCanvas);
    gl3d = (typeof WebGL3D !== 'undefined') ? WebGL3D.create(gl3dCanvas) : null;
    if (!gl3d) { gl3dFailed = true; if (gl3dCanvas.parentNode) gl3dCanvas.parentNode.removeChild(gl3dCanvas); gl3dCanvas = null; }
  }
  if (gl3dFailed || !gl3d) { drawIso(); return; }
  const w = canvas.width, h = canvas.height;
  if (gl3dCanvas.width !== w || gl3dCanvas.height !== h) {
    gl3dCanvas.width = w; gl3dCanvas.height = h;
    gl3dCanvas.style.width = (w / dpr) + 'px'; gl3dCanvas.style.height = (h / dpr) + 'px';
  }
  if (gl3dDirty || !gl3dMesh) {
    const flat = DXF.flatten(doc);
    gl3dEnts = (flat.entities || []).filter(isVisible);
    gl3dKeyMap = {};
    doc.entities.forEach((e, i) => {
      if ((e.type === 'face' || e.type === 'solid') && e.pts && e.pts[0]) {
        gl3dKeyMap[[Math.round(e.pts[0][0] * 1e3), Math.round(e.pts[0][1] * 1e3), Math.round((e.pts[0][2] || 0) * 1e3)].join(',')] = i;
      }
    });
    gl3dDocIdxOf = e => {
      if (!e || (e.type !== 'face' && e.type !== 'solid') || !e.pts || !e.pts[0]) return -1;
      const k = [Math.round(e.pts[0][0] * 1e3), Math.round(e.pts[0][1] * 1e3), Math.round((e.pts[0][2] || 0) * 1e3)].join(',');
      return gl3dKeyMap[k] != null ? gl3dKeyMap[k] : -1;
    };
    gl3dMesh = WebGL3D.buildMesh(gl3dEnts,
      e => {
        const di = gl3dDocIdxOf(e);
        if (di >= 0 && sel.has(di)) return '#ffdd44';
        return DXF.aciToHex(e.color != null && e.color !== 256 ? e.color : (layerOf(e) || {}).color) || '#cfd6e4';
      },
      flatPolyline, arcPoints, ellipsePts);
    const bb = WebGL3D.meshBBox(gl3dMesh);
    if (bb) { gl3dTarget = bb.ctr.slice(); gl3dBaseDist = bb.size * 1.6; }
    gl3d.upload(gl3dMesh);
    gl3dDirty = false;
  }
  const dist = gl3dBaseDist / Math.max(0.1, view3dZoom);
  gl3dMats = WebGL3D.viewMats(view3dAng.az, view3dAng.el, dist, gl3dTarget, w / h);
  gl3d.render(gl3dMats, w, h);
}

/* pick a solid in the 3D view: select its connected face group */
function gl3dPickAt(sx, sy) {
  if (!gl3d || !gl3dMesh || !gl3dMats) return;
  const w = canvas.width, h = canvas.height;
  const flatIdx = gl3d.pick(gl3dMats, w, h, Math.round(sx * dpr), Math.round(sy * dpr));
  if (flatIdx < 0 || !gl3dEnts || !gl3dEnts[flatIdx]) {
    if (sel.size) { sel.clear(); refreshProps(); gl3dDirty = true; render3d(); }
    return;
  }
  const di = gl3dDocIdxOf ? gl3dDocIdxOf(gl3dEnts[flatIdx]) : -1;
  if (di < 0) { toast('لا يمكن تحديد هذا العنصر في العرض 3D'); return; }
  const faceIdx = [];
  doc.entities.forEach((e, i) => { if ((e.type === 'face' || e.type === 'solid') && isVisible(e)) faceIdx.push(i); });
  const groups = faceGroups(faceIdx);
  let g = null;
  for (const gg of groups) if (gg.indexOf(di) >= 0) { g = gg; break; }
  sel.clear();
  (g || [di]).forEach(i => sel.add(i));
  refreshProps();
  gl3dDirty = true;
  render3d();
  toast('حدّدت مجسّماً (' + (g ? g.length : 1) + ' وجه) — Del للحذف، أو انقر مكاناً فارغاً لإلغاء التحديد');
}

function draw() {
  if (view3d) { render3d(); return; }
  gl3dDirty = true;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#16181d';
  ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
  if (paperMode) { drawPaper(); updateStatus(); return; }
  drawGrid();
  if (!paperMode) drawXrefs();
  setXform();
  /* viewport culling for large drawings */
  const vt = s2w(0, 0), vb = s2w(canvas.width / dpr, canvas.height / dpr);
  const vx0 = Math.min(vt[0], vb[0]) - 50, vx1 = Math.max(vt[0], vb[0]) + 50;
  const vy0 = Math.min(vt[1], vb[1]) - 50, vy1 = Math.max(vt[1], vb[1]) + 50;
  for (let i = 0; i < doc.entities.length; i++) {
    const e = doc.entities[i];
    if (!isVisible(e)) continue;
    const bb = bboxOf([e]);
    if (bb && (bb[2] < vx0 || bb[0] > vx1 || bb[3] < vy0 || bb[1] > vy1) && e.type !== 'xline' && e.type !== 'ray') continue;
    drawEntity(e, sel.has(i), null, 0);
  }
  drawPreview();
  if (selBox) {
    const xa = w2sX(selBox.x0), ya = w2sY(selBox.y0), xb = w2sX(selBox.x1), yb = w2sY(selBox.y1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = selBox.x1 < selBox.x0 ? '#4caf50' : '#39c5ff';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya));
    ctx.setLineDash([]);
    setXform();
  }
  if (snapPt) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = w2sX(snapPt[0]), y = w2sY(snapPt[1]);
    ctx.strokeStyle = '#4caf50'; ctx.lineWidth = 1.5;
    ctx.strokeRect(x - 5, y - 5, 10, 10);
  }
  drawGrips();
  drawHUD();
  updateStatus();
}

/* ---------- grips ---------- */
function gripsOf(e) {
  const g = [];
  const P = (get, set) => { const v = get(); return { x: v[0], y: v[1], set: set }; };
  switch (e.type) {
    case 'line':
      g.push(P(() => [e.x1, e.y1], (x, y) => { e.x1 = x; e.y1 = y; }));
      g.push(P(() => [e.x2, e.y2], (x, y) => { e.x2 = x; e.y2 = y; }));
      g.push(P(() => [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2], (x, y) => {
        const dx = x - (e.x1 + e.x2) / 2, dy = y - (e.y1 + e.y2) / 2;
        e.x1 += dx; e.y1 += dy; e.x2 += dx; e.y2 += dy;
      }));
      break;
    case 'circle':
      g.push(P(() => [e.cx, e.cy], (x, y) => { e.cx = x; e.cy = y; }));
      g.push(P(() => [e.cx + e.r, e.cy], (x, y) => { e.r = Math.max(1e-9, Math.hypot(x - e.cx, y - e.cy)); }));
      break;
    case 'arc':
      g.push(P(() => [e.cx, e.cy], (x, y) => { e.cx = x; e.cy = y; }));
      g.push(P(() => [e.cx + e.r * Math.cos(e.a0), e.cy + e.r * Math.sin(e.a0)], (x, y) => {
        const d = Math.hypot(x - e.cx, y - e.cy); e.a0 = Math.atan2(y - e.cy, x - e.cx); if (d > 1e-9) e.r = d;
      }));
      g.push(P(() => [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)], (x, y) => {
        const d = Math.hypot(x - e.cx, y - e.cy); e.a1 = Math.atan2(y - e.cy, x - e.cx); if (d > 1e-9) e.r = d;
      }));
      break;
    case 'ellipse':
      g.push(P(() => [e.cx, e.cy], (x, y) => { e.cx = x; e.cy = y; }));
      g.push(P(() => [e.cx + e.mx, e.cy + e.my], (x, y) => { e.mx = x - e.cx; e.my = y - e.cy; }));
      break;
    case 'polyline':
      e.points.forEach((pt, i) => g.push(P(() => pt, (x, y) => { e.points[i] = [x, y]; })));
      break;
    case 'text': case 'mtext': case 'point': case 'insert':
      if (e.x != null) g.push(P(() => [e.x, e.y], (x, y) => { e.x = x; e.y = y; }));
      break;
    case 'solid': case 'face':
      e.pts.forEach((pt, i) => g.push(P(() => pt, (x, y) => { e.pts[i] = pt.length > 2 ? [x, y, pt[2]] : [x, y]; })));
      break;
  }
  return g;
}
/* ---------- entity flattening + measure/divide + break + join ---------- */
function flatEntity(e) {
  if (e.type === 'line') return [[e.x1, e.y1], [e.x2, e.y2]];
  if (e.type === 'polyline') return flatPolyline(e, 16);
  if (e.type === 'circle' || e.type === 'arc') {
    const a0 = e.type === 'circle' ? 0 : angNorm(e.a0);
    let span = e.type === 'circle' ? Math.PI * 2 : angNorm(e.a1) - a0;
    if (e.type === 'arc' && span <= 0) span += Math.PI * 2;
    const n = Math.max(8, Math.ceil(span / (Math.PI / 36)));
    const pts = [];
    for (let j = 0; j <= n; j++) { const a = a0 + span * j / n; pts.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]); }
    return pts;
  }
  if (e.type === 'ellipse') {
    const a0 = e.a0 || 0;
    let a1 = e.a1 != null ? e.a1 : Math.PI * 2;
    if (a1 <= a0) a1 += Math.PI * 2;
    const n = 64, pts = [];
    for (let j = 0; j <= n; j++) {
      const a = a0 + (a1 - a0) * j / n;
      pts.push([e.cx + e.mx * Math.cos(a) - e.my * e.ratio * Math.sin(a), e.cy + e.my * Math.cos(a) + e.mx * e.ratio * Math.sin(a)]);
    }
    return pts;
  }
  return null;
}
function tangentAt(fp, pt) {
  let bi = 0, bd = Infinity;
  for (let j = 0; j < fp.length - 1; j++) {
    const d = distToSeg(pt[0], pt[1], fp[j][0], fp[j][1], fp[j + 1][0], fp[j + 1][1]);
    if (d < bd) { bd = d; bi = j; }
  }
  return Math.atan2(fp[bi + 1][1] - fp[bi][1], fp[bi + 1][0] - fp[bi][0]);
}
function pointsAlong(fp, count, step) {
  const cum = [0];
  for (let j = 1; j < fp.length; j++) cum.push(cum[j - 1] + Math.hypot(fp[j][0] - fp[j - 1][0], fp[j][1] - fp[j - 1][1]));
  const L = cum[cum.length - 1];
  const at = d => {
    let j = 1;
    while (j < cum.length - 1 && cum[j] < d) j++;
    const t = (d - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
    return [fp[j - 1][0] + (fp[j][0] - fp[j - 1][0]) * t, fp[j - 1][1] + (fp[j][1] - fp[j - 1][1]) * t];
  };
  const out = [];
  if (count > 1) { for (let k = 1; k < count; k++) out.push(at(L * k / count)); }
  else if (step > 0) { for (let d = step; d < L - 1e-9; d += step) out.push(at(d)); }
  return out;
}
function breakAtPoint(e, p) {
  if (e.type === 'line') {
    const d1 = Math.hypot(p[0] - e.x1, p[1] - e.y1), d2 = Math.hypot(p[0] - e.x2, p[1] - e.y2);
    if (d1 < 1e-9 || d2 < 1e-9) return null;
    return [
      { type: 'line', layer: e.layer, x1: e.x1, y1: e.y1, x2: p[0], y2: p[1] },
      { type: 'line', layer: e.layer, x1: p[0], y1: p[1], x2: e.x2, y2: e.y2 }
    ];
  }
  if (e.type === 'arc') {
    const ang = Math.atan2(p[1] - e.cy, p[0] - e.cx);
    const a0 = angNorm(e.a0), a1 = angNorm(e.a1), an = angNorm(ang);
    const inArc = a1 >= a0 ? (an >= a0 && an <= a1) : (an >= a0 || an <= a1);
    if (!inArc) return null;
    return [
      { type: 'arc', layer: e.layer, cx: e.cx, cy: e.cy, r: e.r, a0: e.a0, a1: ang },
      { type: 'arc', layer: e.layer, cx: e.cx, cy: e.cy, r: e.r, a0: ang, a1: e.a1 }
    ];
  }
  if (e.type === 'circle') {
    const ang = Math.atan2(p[1] - e.cy, p[0] - e.cx);
    return [
      { type: 'arc', layer: e.layer, cx: e.cx, cy: e.cy, r: e.r, a0: ang, a1: ang },
      { type: 'point', layer: e.layer, x: e.cx + e.r * Math.cos(ang), y: e.cy + e.r * Math.sin(ang) }
    ];
  }
  if (e.type === 'polyline' && !e.closed && e.points.length > 2) {
    let best = -1, bd = 1e18;
    for (let j = 1; j + 1 < e.points.length; j++) {
      const d = Math.hypot(e.points[j][0] - p[0], e.points[j][1] - p[1]);
      if (d < bd) { bd = d; best = j; }
    }
    const tol = 12 / view.scale;
    if (best > 0 && bd <= tol) {
      return [
        { type: 'polyline', layer: e.layer, points: e.points.slice(0, best + 1), bulges: (e.bulges || []).slice(0, best), closed: false },
        { type: 'polyline', layer: e.layer, points: e.points.slice(best), bulges: (e.bulges || []).slice(best), closed: false }
      ];
    }
    let bs = -1; bd = 1e18;
    for (let j = 0; j + 1 < e.points.length; j++) {
      const d = distToSeg(p[0], p[1], e.points[j][0], e.points[j][1], e.points[j + 1][0], e.points[j + 1][1]);
      if (d < bd) { bd = d; bs = j; }
    }
    if (bs < 0) return null;
    return [
      { type: 'polyline', layer: e.layer, points: e.points.slice(0, bs + 1).concat([[p[0], p[1]]]), bulges: (e.bulges || []).slice(0, bs).concat([0]), closed: false },
      { type: 'polyline', layer: e.layer, points: [[p[0], p[1]]].concat(e.points.slice(bs + 1)), bulges: [0].concat((e.bulges || []).slice(bs + 1)), closed: false }
    ];
  }
  return null;
}
function joinEntities(startIdx) {
  const tol = 1e-4;
  const items = [];
  doc.entities.forEach((e, i) => {
    if (!isVisible(e)) return;
    if (e.type === 'line') items.push({ idx: i, pts: [[e.x1, e.y1], [e.x2, e.y2]], bulges: [0] });
    else if (e.type === 'polyline' && !e.closed && e.points.length >= 2) {
      const bl = [];
      for (let j = 0; j + 1 < e.points.length; j++) bl.push((e.bulges && e.bulges[j]) || 0);
      items.push({ idx: i, pts: e.points.map(q => q), bulges: bl });
    }
  });
  const start = items.find(it => it.idx === startIdx);
  if (!start) return 0;
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  const used = new Set([start.idx]);
  let pts = start.pts.map(q => q), bul = start.bulges.slice();
  let grew = true;
  while (grew) {
    grew = false;
    for (const it of items) {
      if (used.has(it.idx)) continue;
      const h = it.pts[0], t = it.pts[it.pts.length - 1];
      const ph = pts[0], pt = pts[pts.length - 1];
      if (near(pt, h)) { pts = pts.concat(it.pts.slice(1)); bul = bul.concat(it.bulges); }
      else if (near(pt, t)) { const r = it.pts.slice().reverse(); pts = pts.concat(r.slice(1)); bul = bul.concat(it.bulges.slice().reverse().map(b => -b)); }
      else if (near(ph, t)) { pts = it.pts.concat(pts.slice(1)); bul = it.bulges.concat(bul); }
      else if (near(ph, h)) { const r = it.pts.slice().reverse(); pts = r.concat(pts.slice(1)); bul = it.bulges.slice().reverse().map(b => -b).concat(bul); }
      else continue;
      used.add(it.idx); grew = true;
    }
  }
  if (used.size < 2) return 0;
  const lay = doc.entities[startIdx].layer;
  const closed = pts.length > 2 && near(pts[0], pts[pts.length - 1]);
  if (closed) pts.pop();
  while (bul.length < pts.length) bul.push(0);
  if (closed) bul = bul.slice(0, pts.length);
  pushHistory();
  doc.entities = doc.entities.filter((e, i) => !used.has(i));
  doc.entities.push({ type: 'polyline', layer: lay, points: pts, bulges: bul, closed: closed });
  sel.clear(); refreshProps(); draw();
  return used.size;
}

function revolveEntity(e, a1p, a2p, angle, segs) {
  const prof = flatPolyline(e, 16);
  const ax = a2p[0] - a1p[0], ay = a2p[1] - a1p[1];
  const L = Math.hypot(ax, ay) || 1e-9;
  const ux = ax / L, uy = ay / L;
  const n = Math.max(4, Math.round(segs * Math.abs(angle) / (Math.PI * 2)) || 24);
  const rot = (pt, th) => {
    const rx = pt[0] - a1p[0], ry = pt[1] - a1p[1];
    const t = rx * ux + ry * uy;
    const rvx = rx - t * ux, rvy = ry - t * uy;
    const cr = ux * rvy - uy * rvx;
    return [a1p[0] + t * ux + Math.cos(th) * rvx, a1p[1] + t * uy + Math.cos(th) * rvy, Math.sin(th) * cr];
  };
  const faces = [];
  for (let i = 0; i + 1 < prof.length; i++) {
    for (let j = 0; j < n; j++) {
      const th0 = angle * j / n, th1 = angle * (j + 1) / n;
      faces.push({ type: 'face', layer: e.layer || activeLayer, pts: [rot(prof[i], th0), rot(prof[i + 1], th0), rot(prof[i + 1], th1), rot(prof[i], th1)] });
    }
  }
  return faces;
}
function pickGrip(wx, wy) {
  if (!sel.size) return null;
  const tol = 10 / view.scale;
  let best = null, bd = tol;
  sel.forEach(i => {
    const e = doc.entities[i];
    if (!e || !isVisible(e)) return;
    gripsOf(e).forEach(gr => {
      const d = Math.hypot(gr.x - wx, gr.y - wy);
      if (d < bd) { bd = d; best = { e: e, grip: gr }; }
    });
  });
  return best;
}
function drawGrips() {
  if (!sel.size || view3d || paperMode) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sel.forEach(i => {
    const e = doc.entities[i];
    if (!e || !isVisible(e)) return;
    gripsOf(e).forEach(gr => {
      const x = w2sX(gr.x), y = w2sY(gr.y);
      ctx.fillStyle = '#39c5ff';
      ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.strokeStyle = '#062a3a';
      ctx.strokeRect(x - 4, y - 4, 8, 8);
    });
  });
}

/* ---------- dynamic input HUD ---------- */
function drawHUD() {
  if (!dynOn || view3d || paperMode || mouse.sx == null) return;
  const sx = mouse.sx, sy = mouse.sy;
  let txt;
  if (pending.length) {
    const b = pending[pending.length - 1];
    const dx = mouse.wx - b[0], dy = mouse.wy - b[1];
    const L = Math.hypot(dx, dy), a = Math.atan2(dy, dx) * 180 / Math.PI;
    txt = 'dx ' + dx.toFixed(2) + '  dy ' + dy.toFixed(2) + '   L ' + L.toFixed(2) + '  < ' + a.toFixed(1) + '\u00b0';
  } else {
    txt = 'X ' + mouse.wx.toFixed(3) + '   Y ' + mouse.wy.toFixed(3);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '12px monospace';
  const wpx = ctx.measureText(txt).width + 12;
  const cw = canvas.width / dpr, ch = canvas.height / dpr;
  let bx = sx + 16, by = sy + 18;
  if (bx + wpx > cw - 4) bx = sx - wpx - 10;
  if (by + 22 > ch - 4) by = sy - 30;
  ctx.fillStyle = 'rgba(20,24,30,.92)';
  ctx.fillRect(bx, by, wpx, 22);
  ctx.strokeStyle = '#343a47';
  ctx.strokeRect(bx, by, wpx, 22);
  ctx.fillStyle = '#9fe8ff';
  ctx.fillText(txt, bx + 6, by + 15);
}
function drawPaper() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0d0f12';
  ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
  setXform();
  const pes = doc.paperEntities || [];
  for (const e of pes) {
    if (e.type === 'viewport' || !isVisible(e)) continue;
    drawEntity(e, false, null, 0);
  }
  /* viewport frames with model content projected inside */
  for (const vp of pes) {
    if (vp.type !== 'viewport') continue;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x0 = w2sX(vp.x - vp.w / 2), y0 = w2sY(vp.y + vp.h / 2);
    const x1 = w2sX(vp.x + vp.w / 2), y1 = w2sY(vp.y - vp.h / 2);
    ctx.save();
    ctx.beginPath();
    ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    const vs = (vp.vscale || 1);
    const sc = view.scale * vs;
    ctx.setTransform(dpr * sc, 0, 0, -dpr * sc,
      dpr * ((vp.x - (vp.vx || 0) * vs) * view.scale + view.ox),
      dpr * ((vp.y - (vp.vy || 0) * vs) * view.scale + view.oy));
    for (const e of doc.entities) {
      if (!isVisible(e)) continue;
      drawEntity(e, false, null, 0);
    }
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = '#39c5ff'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  }
}
function drawPreview() {
  if (!pending.length) return;
  const cur = applyOrtho([mouse.wx, mouse.wy]);
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1 / view.scale;
  ctx.setLineDash([6 / view.scale, 4 / view.scale]);
  const last = pending[pending.length - 1];
  if (tool === 'line' || tool === 'polyline' || tool === 'move' || tool === 'copy') {
    ctx.moveTo(last[0], last[1]); ctx.lineTo(cur[0], cur[1]);
  } else if (tool === 'rect') {
    const p0 = pending[0];
    ctx.moveTo(p0[0], p0[1]); ctx.lineTo(cur[0], p0[1]); ctx.lineTo(cur[0], cur[1]);
    ctx.lineTo(p0[0], cur[1]); ctx.closePath();
  } else if (tool === 'circle') {
    const r = Math.hypot(cur[0] - pending[0][0], cur[1] - pending[0][1]);
    ctx.arc(pending[0][0], pending[0][1], r, 0, Math.PI * 2);
  } else if (tool === 'arc' && pending.length === 2) {
    const a = arcFrom3(pending[0], pending[1], cur);
    if (a) ctx.arc(a.cx, a.cy, a.r, a.a0, a.a1, false);
    else { ctx.moveTo(last[0], last[1]); ctx.lineTo(cur[0], cur[1]); }
  } else if (tool === 'rotate' && pending.length >= 1) {
    ctx.moveTo(pending[0][0], pending[0][1]); ctx.lineTo(cur[0], cur[1]);
  } else {
    ctx.moveTo(last[0], last[1]); ctx.lineTo(cur[0], cur[1]);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}
function arcFrom3(p1, p2, p3) {
  const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx2 = p3[0], cy2 = p3[1];
  const d = 2 * (ax * (by - cy2) + bx * (cy2 - ay) + cx2 * (ay - by));
  if (Math.abs(d) < 1e-12) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy2) + (bx * bx + by * by) * (cy2 - ay) + (cx2 * cx2 + cy2 * cy2) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx2 - bx) + (bx * bx + by * by) * (ax - cx2) + (cx2 * cx2 + cy2 * cy2) * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  const a1 = Math.atan2(ay - uy, ax - ux), a3 = Math.atan2(cy2 - uy, cx2 - ux);
  const ccw = ((bx - ax) * (cy2 - ay) - (by - ay) * (cx2 - ax)) > 0;
  return ccw ? { cx: ux, cy: uy, r: r, a0: a1, a1: a3 } : { cx: ux, cy: uy, r: r, a0: a3, a1: a1 };
}

/* ---------- picking & snapping ---------- */
function entityDist(e, wx, wy, depth) {
  switch (e.type) {
    case 'line': return distToSeg(wx, wy, e.x1, e.y1, e.x2, e.y2);
    case 'circle': return Math.abs(Math.hypot(wx - e.cx, wy - e.cy) - e.r);
    case 'arc': {
      const d = Math.hypot(wx - e.cx, wy - e.cy);
      if (angInSweep(Math.atan2(wy - e.cy, wx - e.cx), e.a0, e.a1)) return Math.abs(d - e.r);
      const p1 = [e.cx + e.r * Math.cos(e.a0), e.cy + e.r * Math.sin(e.a0)];
      const p2 = [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)];
      return Math.min(Math.hypot(wx - p1[0], wy - p1[1]), Math.hypot(wx - p2[0], wy - p2[1]));
    }
    case 'polyline': {
      const fp = flatPolyline(e, 12);
      let m = 1e18;
      for (let j = 0; j + 1 < fp.length; j++) m = Math.min(m, distToSeg(wx, wy, fp[j][0], fp[j][1], fp[j + 1][0], fp[j + 1][1]));
      return m;
    }
    case 'ellipse': {
      const fp = ellipsePts(e, 48);
      let m = 1e18;
      for (let j = 0; j + 1 < fp.length; j++) m = Math.min(m, distToSeg(wx, wy, fp[j][0], fp[j][1], fp[j + 1][0], fp[j + 1][1]));
      return m;
    }
    case 'text': {
      const w = (e.str || '').length * (e.h || 2.5) * 0.65;
      return distToSeg(wx, wy, e.x, e.y, e.x + w * Math.cos(e.rot || 0), e.y + w * Math.sin(e.rot || 0));
    }
    case 'point': return Math.hypot(wx - e.x, wy - e.y);
    case 'solid': case 'face': {
      let m = 1e18;
      const n = e.pts.length;
      for (let j = 0; j < n; j++) m = Math.min(m, distToSeg(wx, wy, e.pts[j][0], e.pts[j][1], e.pts[(j + 1) % n][0], e.pts[(j + 1) % n][1]));
      return m;
    }
    case 'insert': {
      const blk = doc.blocks[e.name];
      if (!blk || (depth || 0) > 3) return Math.hypot(wx - e.x, wy - e.y);
      let m = Math.hypot(wx - e.x, wy - e.y);
      const c = Math.cos(-(e.rot || 0)), s = Math.sin(-(e.rot || 0));
      const lx = ((wx - e.x) * c - (wy - e.y) * s) / (e.sx || 1) + (blk.bx || 0);
      const ly = ((wx - e.x) * s + (wy - e.y) * c) / (e.sy || 1) + (blk.by || 0);
      for (const be of blk.entities) m = Math.min(m, entityDist(be, lx, ly, (depth || 0) + 1) * Math.abs(e.sx || 1));
      return m;
    }
  }
  return 1e18;
}
/* ---------- spatial index for fast pick/snap on large drawings ---------- */
let entIndex = null;
function markIndexDirty() { entIndex = null; }
function rebuildIndex() {
  const b0 = bboxAll();
  const cell = b0 ? Math.max(b0[2] - b0[0], b0[3] - b0[1], 1) / 16 : 10;
  const map = new Map();
  doc.entities.forEach((e, i) => {
    if (e.type === 'xline' || e.type === 'ray') return;
    const b = bboxOf([e]); if (!b) return;
    const x0 = Math.floor(b[0] / cell), x1 = Math.floor(b[2] / cell);
    const y0 = Math.floor(b[1] / cell), y1 = Math.floor(b[3] / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = x + ':' + y;
      let a = map.get(k); if (!a) { a = []; map.set(k, a); }
      a.push(i);
    }
  });
  entIndex = { map: map, cell: cell };
}
function indexQuery(wx, wy, r) {
  if (!entIndex) rebuildIndex();
  const out = new Set();
  const x0 = Math.floor((wx - r) / entIndex.cell), x1 = Math.floor((wx + r) / entIndex.cell);
  const y0 = Math.floor((wy - r) / entIndex.cell), y1 = Math.floor((wy + r) / entIndex.cell);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const a = entIndex.map.get(x + ':' + y);
    if (a) for (const i of a) out.add(i);
  }
  doc.entities.forEach((e, i) => { if (e.type === 'xline' || e.type === 'ray') out.add(i); });
  return out;
}
function pickAt(wx, wy) {
  const tol = 9 / view.scale;
  let best = -1, bd = tol;
  for (const i of indexQuery(wx, wy, tol)) {
    const e = doc.entities[i];
    if (!isVisible(e)) continue;
    const d = entityDist(e, wx, wy, 0);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function snapCandidates(idxs) {
  const pts = [];
  for (const i of idxs) {
    const e = doc.entities[i];
    if (!e || !isVisible(e)) continue;
    switch (e.type) {
      case 'line':
        pts.push([e.x1, e.y1], [e.x2, e.y2], [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2]);
        break;
      case 'circle':
        pts.push([e.cx, e.cy], [e.cx + e.r, e.cy], [e.cx - e.r, e.cy], [e.cx, e.cy + e.r], [e.cx, e.cy - e.r]);
        break;
      case 'arc': {
        pts.push([e.cx, e.cy]);
        pts.push([e.cx + e.r * Math.cos(e.a0), e.cy + e.r * Math.sin(e.a0)]);
        pts.push([e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)]);
        const mid = (e.a0 + (angNorm(e.a1) < angNorm(e.a0) ? angNorm(e.a1) + Math.PI * 2 : e.a1)) / 2;
        pts.push([e.cx + e.r * Math.cos(mid), e.cy + e.r * Math.sin(mid)]);
        break;
      }
      case 'ellipse':
        pts.push([e.cx, e.cy]);
        break;
      case 'polyline': {
        const fp = flatPolyline(e, 4);
        for (let j = 0; j < fp.length; j++) pts.push(fp[j]);
        for (let j = 0; j + 1 < fp.length; j++) pts.push([(fp[j][0] + fp[j + 1][0]) / 2, (fp[j][1] + fp[j + 1][1]) / 2]);
        break;
      }
      case 'text': case 'point': case 'insert':
        pts.push([e.x, e.y]);
        break;
      case 'xline': case 'ray': {
        pts.push([e.x, e.y]);
        const L = Math.hypot(e.dx, e.dy) || 1;
        pts.push([e.x + e.dx / L * 50 / view.scale, e.y + e.dy / L * 50 / view.scale]);
        pts.push([e.x - e.dx / L * 50 / view.scale, e.y - e.dy / L * 50 / view.scale]);
        break;
      }
      case 'solid': case 'face':
        e.pts.forEach(p => pts.push(p));
        break;
    }
  }
  return pts;
}
function segBBox(s) {
  return [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3])];
}
function findSnap(wx, wy) {
  if (!snapOn) return null;
  const tol = 11 / view.scale;
  let best = null, bd = tol;
  const R = 60 / view.scale;
  const idxs = indexQuery(wx, wy, Math.max(tol, R));
  for (const p of snapCandidates(idxs)) {
    const d = Math.hypot(wx - p[0], wy - p[1]);
    if (d < bd) { bd = d; best = p; }
  }
  /* intersection snaps between entities near the cursor */
  const near = [];
  for (const i of idxs) {
    const e = doc.entities[i];
    if (!e || !isVisible(e)) continue;
    const segs = entitySegs(e);
    for (const s of segs) {
      const bb = segBBox(s);
      if (bb[0] > wx + R || bb[2] < wx - R || bb[1] > wy + R || bb[3] < wy - R) continue;
      near.push(s);
      if (near.length > 60) break;
    }
    if (near.length > 60) break;
  }
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    const p = segSegInt(near[i], near[j]);
    if (!p) continue;
    const d = Math.hypot(wx - p[0], wy - p[1]);
    if (d < bd) { bd = d; best = p; }
  }
  /* nearest-point snap on construction lines */
  for (const i of idxs) {
    const e = doc.entities[i];
    if (!e || !isVisible(e) || (e.type !== 'xline' && e.type !== 'ray')) continue;
    const L = Math.hypot(e.dx, e.dy) || 1;
    const ux = e.dx / L, uy = e.dy / L;
    let t = (wx - e.x) * ux + (wy - e.y) * uy;
    if (e.type === 'ray') t = Math.max(0, t);
    const px = e.x + ux * t, py = e.y + uy * t;
    const d = Math.hypot(wx - px, wy - py);
    if (d < bd) { bd = d; best = [px, py]; }
  }
  return best;
}

/* ---------- tools ---------- */
const HINTS = {
  select: 'تحديد: انقر على عنصر لتحديده (Shift لإضافة) ثم اسحب المقابض الزرقاء أو استخدم تحريك/نسخ/تدوير، Del للحذف',
  join: 'دمج: انقر عنصراً لدمج كل المتصل به في متعدد خطوط واحد',
  zoomwin: 'تكبير بنافذة: انقر ركنين لتحديد منطقة التكبير',
  list: 'قائمة: انقر عنصراً لعرض بياناته في سجل الأوامر',
  revolve: 'استدارة: انقر متعدد خطوط (الشكل الجانبي) ثم نقطتي المحور',
  box: 'صندوق: انقر ركني القاعدة ثم أدخل الارتفاع',
  union: 'اتحاد: انقر وجهاً من كل مجسّم لدمجهما',
  subtract: 'طرح: انقر وجهاً من المجسّم الأساس ثم وجهاً من المجسّم المطروح',
  intersect: 'تقاطع: انقر وجهاً من كل مجسّم',
  cylinder: 'أسطوانة: انقر المركز ثم نقطة نصف القطر ثم أدخل الارتفاع',
  sphere: 'كرة: انقر المركز ثم نقطة نصف القطر',
  cone: 'مخروط: انقر مركز القاعدة ثم نقطة نصف القطر ثم أدخل الارتفاع',
  torus: 'طارة: انقر المركز ثم نقطة نصف القطر الأكبر ثم أدخل نصف قطر الأنبوب',
  stretch: 'مط: انقر ركني نافذة حول الرؤوس المراد مطها، ثم نقطة الأساس والهدف',
  align: 'محاذاة: انقر نقطة مصدر 1، هدف 1، مصدر 2، هدف 2 (تحريك+تدوير+تحجيم)',
  peditclose: 'تحرير متعدد الخطوط: انقر متعدد خطوط لإغلاقه/فتحه/إضافة رأس/حذف رأس',
  breakat: 'كسر: انقر على خط أو قوس أو دائرة أو متعدد خطوط لكسره عند النقطة',
  lengthen: 'إطالة: أدخل الطول الكلي الجديد ثم انقر قرب الطرف المراد تعديله',
  divide: 'تقسيم: أدخل عدد الأجزاء ثم انقر العنصر لوضع نقاط',
  measure: 'قياس على مسافات: أدخل طول القطعة ثم انقر العنصر',
  line: 'خط: انقر نقطة البداية ثم نقطة النهاية (Esc أو زر يمين للإنهاء)',
  polyline: 'خط متعدد: انقر النقاط بالتتابع (Esc أو زر يمين للإنهاء)',
  rect: 'مستطيل: انقر الركن الأول ثم الركن المقابل',
  circle: 'دائرة: انقر المركز ثم نقطة على المحيط',
  arc: 'قوس: انقر 3 نقاط (البداية، نقطة على القوس، النهاية)',
  text: 'نص: انقر موضع النص',
  move: 'تحريك: انقر نقطة الأساس ثم نقطة الهدف',
  copy: 'نسخ: انقر نقطة الأساس ثم نقطة الهدف',
  rotate: 'تدوير: انقر المركز، ثم نقطة مرجع، ثم الاتجاه الجديد',
  mirror: 'انعكاس: انقر نقطتي محور الانعكاس',
  xline: 'خط إنشاء لا نهائي: انقر نقطة على الخط ثم نقطة الاتجاه',
  ray: 'شعاع: انقر نقطة البداية ثم نقطة الاتجاه',
  scale: 'تحجيم: انقر نقطة الأساس ثم أدخل المعامل في سطر الأوامر',
  array: 'مصفوفة: انقر نقطة ثم أدخل في سطر الأوامر: صفوف,أعمدة,إزاحةX,إزاحةY — أو دائرية: عدد,زاوية',
  offset: 'إزاحة: أدخل المسافة في سطر الأوامر ثم انقر العنصر ثم جهة الإزاحة',
  fillet: 'تقويس: أدخل نصف القطر في سطر الأوامر (R=…) ثم انقر خطين',
  chamfer: 'شطبة: أدخل المسافة في سطر الأوامر (D=… أو D=أولى,ثانية) ثم انقر خطين',
  trim: 'قص: انقر الحد القاطع أولاً ثم انقر جزء العنصر المراد قصه',
  extend: 'تمديد: انقر الحد أولاً ثم انقر طرف العنصر المراد تمديده',
  erase: 'حذف: انقر على العنصر لحذفه',
  block: 'بلوك: حدد عناصر، انقر نقطة الأساس، ثم أدخل الاسم',
  insert: 'إدراج: انقر نقطة الإدراج',
  dim: 'بُعد: انقر نقطتي القياس ثم موضع خط البُعد',
  dimrad: 'نصف قطر: انقر قوساً أو دائرة ثم موضع النص',
  hatch: 'هاشور: انقر داخل منطقة مغلقة أو على متعدد خطوط مغلق',
  dist: 'مسافة: انقر نقطتين لقياس المسافة',
  id: 'إحداثيات: انقر نقطة لعرض إحداثياتها',
  area: 'مساحة: انقر متعدد خطوط مغلقاً لقياس مساحته',
  pan: 'تحريك العرض: اسحب بالفأرة'
};
/* ---------- geometry transforms ---------- */
function mapEntityPts(e, f) {
  switch (e.type) {
    case 'line': { const a = f(e.x1, e.y1), b = f(e.x2, e.y2); e.x1 = a[0]; e.y1 = a[1]; e.x2 = b[0]; e.y2 = b[1]; break; }
    case 'circle': case 'arc': { const c = f(e.cx, e.cy); e.cx = c[0]; e.cy = c[1]; break; }
    case 'ellipse': {
      const c = f(e.cx, e.cy); const m = f(e.cx + e.mx, e.cy + e.my);
      e.cx = c[0]; e.cy = c[1]; e.mx = m[0] - c[0]; e.my = m[1] - c[1]; break;
    }
    case 'polyline': e.points = e.points.map(p => f(p[0], p[1])); break;
    case 'text': case 'point': case 'insert': { const c = f(e.x, e.y); e.x = c[0]; e.y = c[1]; break; }
    case 'solid': case 'face': e.pts = e.pts.map(p => { const q = f(p[0], p[1]); return p.length > 2 ? [q[0], q[1], p[2]] : q; }); break;
    case 'xline': case 'ray': { const c = f(e.x, e.y); const d = f(e.x + e.dx, e.y + e.dy); e.x = c[0]; e.y = c[1]; e.dx = d[0] - c[0]; e.dy = d[1] - c[1]; break; }
    case 'hatch': e.loops.forEach(lp => {
      lp.pts = lp.pts.map(p => f(p[0], p[1]));
      lp.edges.forEach(ed => {
        if (ed.x != null) { const a = f(ed.x, ed.y); ed.x = a[0]; ed.y = a[1]; }
        if (ed.x2 != null) { const b = f(ed.x2, ed.y2); ed.x2 = b[0]; ed.y2 = b[1]; }
      });
    }); break;
  }
}
function mirrorEntity(e, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const f = (px, py) => { const rx = px - x1, ry = py - y1; const dot = rx * ux + ry * uy; return [x1 + 2 * dot * ux - rx, y1 + 2 * dot * uy - ry]; };
  mapEntityPts(e, f);
  const phi = Math.atan2(dy, dx);
  const refl = a => 2 * phi - a;
  if (e.type === 'arc') { const a0 = refl(e.a1), a1 = refl(e.a0); e.a0 = a0; e.a1 = a1; }
  if (e.type === 'ellipse') { const a0 = refl(e.a1), a1 = refl(e.a0); e.a0 = a0; e.a1 = a1; }
  if (e.type === 'polyline' && e.bulges) e.bulges = e.bulges.map(b => -b);
  if (e.type === 'text' || e.type === 'insert') e.rot = refl(e.rot || 0);
}
function scaleEntity(e, cx, cy, k) {
  mapEntityPts(e, (px, py) => [cx + (px - cx) * k, cy + (py - cy) * k]);
  if (e.type === 'circle' || e.type === 'arc') e.r *= k;
  if (e.type === 'text') e.h *= k;
  if (e.type === 'insert') { e.sx = (e.sx == null ? 1 : e.sx) * k; e.sy = (e.sy == null ? 1 : e.sy) * k; }
  if (e.type === 'hatch') { e.loops.forEach(lp => lp.edges.forEach(ed => { if (ed.r != null) ed.r *= k; })); if (e.scale) e.scale *= k; }
}
function lineLineInt(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (Math.abs(d) < 1e-12) return null;
  const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}
function offsetEntity(e, d, side) {
  const sideSign = (px, py, x1, y1, x2, y2) => ((x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)) >= 0 ? 1 : -1;
  if (e.type === 'line' || e.type === 'xline' || e.type === 'ray') {
    let dx, dy, px, py;
    if (e.type === 'line') { dx = e.x2 - e.x1; dy = e.y2 - e.y1; px = e.x1; py = e.y1; }
    else { dx = e.dx; dy = e.dy; px = e.x; py = e.y; }
    const L = Math.hypot(dx, dy) || 1;
    const s = sideSign(side[0], side[1], px, py, px + dx, py + dy);
    const nx = -dy / L * d * s, ny = dx / L * d * s;
    if (e.type === 'line') { e.x1 += nx; e.y1 += ny; e.x2 += nx; e.y2 += ny; }
    else { e.x += nx; e.y += ny; }
    return true;
  }
  if (e.type === 'circle' || e.type === 'arc') {
    const inside = Math.hypot(side[0] - e.cx, side[1] - e.cy) < e.r;
    const nr = e.r + (inside ? -d : d);
    if (nr <= 0) return false;
    e.r = nr;
    return true;
  }
  if (e.type === 'ellipse') {
    const ra = Math.hypot(e.mx, e.my), rb = ra * (e.ratio || 1);
    const dd = Math.hypot(side[0] - e.cx, side[1] - e.cy);
    const inside = dd < (ra + rb) / 2;
    const f = inside ? -d / ra : d / ra;
    e.mx *= (1 + f); e.my *= (1 + f);
    return true;
  }
  if (e.type === 'polyline') {
    const n = e.points.length;
    if (n < 2) return false;
    if ((e.bulges || []).some(b => b)) {
      const cx0 = e.points.reduce((a, p) => a + p[0], 0) / n, cy0 = e.points.reduce((a, p) => a + p[1], 0) / n;
      const avgR = e.points.reduce((a, p) => a + Math.hypot(p[0] - cx0, p[1] - cy0), 0) / n;
      const inside = Math.hypot(side[0] - cx0, side[1] - cy0) < avgR;
      const f = (px, py) => { const rx = px - cx0, ry = py - cy0, L = Math.hypot(rx, ry) || 1; const k = 1 + (inside ? -d : d) / L; return [cx0 + rx * k, cy0 + ry * k]; };
      mapEntityPts(e, f);
      return true;
    }
    const segs = [];
    const cnt = e.closed ? n : n - 1;
    for (let i = 0; i < cnt; i++) {
      const a = e.points[i], b = e.points[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (!L) continue;
      const s = sideSign(side[0], side[1], a[0], a[1], b[0], b[1]);
      const nx = -dy / L * d * s, ny = dx / L * d * s;
      segs.push([a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny]);
    }
    if (!segs.length) return false;
    if (segs.length === 1 && !e.closed) { e.points = [[segs[0][0], segs[0][1]], [segs[0][2], segs[0][3]]]; return true; }
    const pts = [];
    const m = segs.length;
    if (e.closed) {
      for (let i = 0; i < m; i++) {
        const s1 = segs[(i - 1 + m) % m], s2 = segs[i];
        const it = lineLineInt(s1[0], s1[1], s1[2], s1[3], s2[0], s2[1], s2[2], s2[3]);
        pts.push(it || [(s1[2] + s2[0]) / 2, (s1[3] + s2[1]) / 2]);
      }
    } else {
      pts.push([segs[0][0], segs[0][1]]);
      for (let i = 0; i < m - 1; i++) {
        const s1 = segs[i], s2 = segs[i + 1];
        const it = lineLineInt(s1[0], s1[1], s1[2], s1[3], s2[0], s2[1], s2[2], s2[3]);
        pts.push(it || [(s1[2] + s2[0]) / 2, (s1[3] + s2[1]) / 2]);
      }
      pts.push([segs[m - 1][2], segs[m - 1][3]]);
    }
    e.points = pts;
    e.bulges = pts.map(() => 0);
    return true;
  }
  return false;
}
function segSegInt(s1, s2) {
  const p = lineLineInt(s1[0], s1[1], s1[2], s1[3], s2[0], s2[1], s2[2], s2[3]);
  if (!p) return null;
  const on = (s, p) => p[0] >= Math.min(s[0], s[2]) - 1e-9 && p[0] <= Math.max(s[0], s[2]) + 1e-9 &&
    p[1] >= Math.min(s[1], s[3]) - 1e-9 && p[1] <= Math.max(s[1], s[3]) + 1e-9;
  return on(s1, p) && on(s2, p) ? p : null;
}
function entitySegs(e) {
  if (e.type === 'line') return [[e.x1, e.y1, e.x2, e.y2]];
  if (e.type === 'polyline') {
    const fp = flatPolyline(e, 8), segs = [];
    for (let i = 0; i + 1 < fp.length; i++) segs.push([fp[i][0], fp[i][1], fp[i + 1][0], fp[i + 1][1]]);
    return segs;
  }
  if (e.type === 'circle' || e.type === 'arc' || e.type === 'ellipse') {
    let pts;
    if (e.type === 'ellipse') pts = ellipsePts(e, 24);
    else {
      const a1 = angNorm(e.a1) < angNorm(e.a0) ? angNorm(e.a1) + Math.PI * 2 : e.a1;
      pts = arcPoints(e.cx, e.cy, e.r, e.a0, a1, true, 24);
    }
    const segs = [];
    for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
    if (e.type === 'circle' || (e.type === 'ellipse' && (e.a1 - e.a0) >= Math.PI * 2 - 1e-9)) {
      if (pts.length > 1) segs.push([pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1]]);
    }
    return segs;
  }
  if (e.type === 'xline' || e.type === 'ray') {
    const L = 1e6;
    return [[e.x - e.dx * L, e.y - e.dy * L, e.x + e.dx * L, e.y + e.dy * L]];
  }
  return [];
}
function entityInts(e1, e2) {
  const segs1 = entitySegs(e1), segs2 = entitySegs(e2);
  const pts = [];
  for (const s1 of segs1) for (const s2 of segs2) {
    const p = segSegInt(s1, s2);
    if (p) pts.push(p);
  }
  return pts;
}
function trimEntity(target, boundary, clickPt, extendMode) {
  const ints = entityInts(target, boundary);
  if (!ints.length) return false;
  const ends = [];
  if (target.type === 'line') ends.push([target.x1, target.y1, 'p1'], [target.x2, target.y2, 'p2']);
  else if (target.type === 'arc') ends.push(
    [target.cx + target.r * Math.cos(target.a0), target.cy + target.r * Math.sin(target.a0), 'a0'],
    [target.cx + target.r * Math.cos(target.a1), target.cy + target.r * Math.sin(target.a1), 'a1']);
  else if (target.type === 'polyline' && !(target.bulges || []).some(b => b)) {
    ends.push([target.points[0][0], target.points[0][1], 'p0'], [target.points[target.points.length - 1][0], target.points[target.points.length - 1][1], 'pn']);
  } else return false;
  let end = ends[0], be = 1e18;
  for (const en of ends) { const d = Math.hypot(clickPt[0] - en[0], clickPt[1] - en[1]); if (d < be) { be = d; end = en; } }
  let ip = null, bi = 1e18;
  for (const p of ints) {
    const d = extendMode ? Math.hypot(p[0] - end[0], p[1] - end[1]) : Math.hypot(p[0] - clickPt[0], p[1] - clickPt[1]);
    if (d < bi) { bi = d; ip = p; }
  }
  if (!ip) return false;
  if (target.type === 'line') {
    if (end[2] === 'p1') { target.x1 = ip[0]; target.y1 = ip[1]; } else { target.x2 = ip[0]; target.y2 = ip[1]; }
  } else if (target.type === 'arc') {
    const na = Math.atan2(ip[1] - target.cy, ip[0] - target.cx);
    if (end[2] === 'a0') target.a0 = na; else target.a1 = na;
  } else if (target.type === 'polyline') {
    if (end[2] === 'p0') target.points[0] = [ip[0], ip[1]];
    else target.points[target.points.length - 1] = [ip[0], ip[1]];
  }
  return true;
}
function filletLines(e1, e2, r) {
  if (e1.type !== 'line' || e2.type !== 'line' || r <= 0) return null;
  const p = lineLineInt(e1.x1, e1.y1, e1.x2, e1.y2, e2.x1, e2.y1, e2.x2, e2.y2);
  if (!p) return null;
  const u1 = norm2(e1.x2 - e1.x1, e1.y2 - e1.y1);
  const u2 = norm2(e2.x2 - e2.x1, e2.y2 - e2.y1);
  if (!u1 || !u2) return null;
  if (Math.abs(u1[0] * u2[1] - u1[1] * u2[0]) < 1e-9) return null;
  const n1 = [-u1[1], u1[0]], n2 = [-u2[1], u2[0]];
  let best = null;
  for (const s1 of [1, -1]) for (const s2 of [1, -1]) {
    const o1 = [p[0] + n1[0] * r * s1, p[1] + n1[1] * r * s1];
    const o2 = [p[0] + n2[0] * r * s2, p[1] + n2[1] * r * s2];
    const center = lineLineInt(o1[0], o1[1], o1[0] + u1[0], o1[1] + u1[1], o2[0], o2[1], o2[0] + u2[0], o2[1] + u2[1]);
    if (!center) continue;
    const proj = (c, e, u) => {
      const t = ((c[0] - e.x1) * u[0] + (c[1] - e.y1) * u[1]);
      return [e.x1 + u[0] * t, e.y1 + u[1] * t];
    };
    const t1 = proj(center, e1, u1), t2 = proj(center, e2, u2);
    const within = (tp, e) => {
      const a = (tp[0] - e.x1) * (e.x2 - e.x1) + (tp[1] - e.y1) * (e.y2 - e.y1);
      const b = (e.x2 - e.x1) * (e.x2 - e.x1) + (e.y2 - e.y1) * (e.y2 - e.y1);
      const f = b ? a / b : 0;
      return f >= -1e-6 && f <= 1 + 1e-6 ? 0 : Math.min(Math.abs(f), Math.abs(f - 1)) + 1;
    };
    const score = within(t1, e1) + within(t2, e2);
    if (!best || score < best.score) best = { center: center, t1: t1, t2: t2, score: score };
  }
  if (!best) return null;
  const trimTo = (e, tp) => {
    const d1 = Math.hypot(e.x1 - p[0], e.y1 - p[1]), d2 = Math.hypot(e.x2 - p[0], e.y2 - p[1]);
    if (d1 < d2) { e.x1 = tp[0]; e.y1 = tp[1]; } else { e.x2 = tp[0]; e.y2 = tp[1]; }
  };
  trimTo(e1, best.t1); trimTo(e2, best.t2);
  const a1 = Math.atan2(best.t1[1] - best.center[1], best.t1[0] - best.center[0]);
  const a2 = Math.atan2(best.t2[1] - best.center[1], best.t2[0] - best.center[0]);
  let da = a2 - a1;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  return { type: 'arc', cx: best.center[0], cy: best.center[1], r: r, a0: da > 0 ? a1 : a2, a1: da > 0 ? a2 : a1 };
}
function chamferLines(e1, e2, d1, d2) {
  if (e1.type !== 'line' || e2.type !== 'line' || d1 < 0 || d2 < 0) return null;
  const p = lineLineInt(e1.x1, e1.y1, e1.x2, e1.y2, e2.x1, e2.y1, e2.x2, e2.y2);
  if (!p) return null;
  const u1 = norm2(e1.x2 - e1.x1, e1.y2 - e1.y1);
  const u2 = norm2(e2.x2 - e2.x1, e2.y2 - e2.y1);
  if (!u1 || !u2) return null;
  if (Math.abs(u1[0] * u2[1] - u1[1] * u2[0]) < 1e-9) return null;
  const keepDir = e => {
    const dA = Math.hypot(e.x1 - p[0], e.y1 - p[1]), dB = Math.hypot(e.x2 - p[0], e.y2 - p[1]);
    const far = dA > dB ? [e.x1, e.y1] : [e.x2, e.y2];
    return norm2(far[0] - p[0], far[1] - p[1]);
  };
  const k1 = keepDir(e1), k2 = keepDir(e2);
  if (!k1 || !k2) return null;
  const t1 = [p[0] + k1[0] * d1, p[1] + k1[1] * d1];
  const t2 = [p[0] + k2[0] * d2, p[1] + k2[1] * d2];
  const trimTo = (e, tp) => {
    const dA = Math.hypot(e.x1 - p[0], e.y1 - p[1]), dB = Math.hypot(e.x2 - p[0], e.y2 - p[1]);
    if (dA < dB) { e.x1 = tp[0]; e.y1 = tp[1]; } else { e.x2 = tp[0]; e.y2 = tp[1]; }
  };
  if (d1 > 1e-9) trimTo(e1, t1);
  if (d2 > 1e-9) trimTo(e2, t2);
  if (d1 < 1e-9 || d2 < 1e-9) return null;
  return { type: 'line', x1: t1[0], y1: t1[1], x2: t2[0], y2: t2[1] };
}
function norm2(x, y) { const L = Math.hypot(x, y); return L ? [x / L, y / L] : null; }
function polyLen(fp) {
  let L = 0;
  for (let j = 0; j + 1 < fp.length; j++) L += Math.hypot(fp[j + 1][0] - fp[j][0], fp[j + 1][1] - fp[j][1]);
  return L;
}
/* radius/diameter dimension for arcs and circles */
function dimRadius(e0, pos) {
  const mk = en => { en.layer = activeLayer; doc.entities.push(en); };
  const DS = dimStyle();
  const arrow = Math.max(DS.asz, e0.r * 0.05);
  const ang = Math.atan2(pos[1] - e0.cy, pos[0] - e0.cx);
  const edge = [e0.cx + e0.r * Math.cos(ang), e0.cy + e0.r * Math.sin(ang)];
  const outside = Math.hypot(pos[0] - e0.cx, pos[1] - e0.cy) > e0.r;
  const ux = Math.cos(ang), uy = Math.sin(ang);
  mk({ type: 'line', x1: e0.cx, y1: e0.cy, x2: outside ? pos[0] : edge[0], y2: outside ? pos[1] : edge[1] });
  mk({ type: 'solid', pts: [[edge[0], edge[1]], [edge[0] - ux * arrow + -uy * arrow * 0.3, edge[1] - uy * arrow + ux * arrow * 0.3], [edge[0] - ux * arrow - -uy * arrow * 0.3, edge[1] - uy * arrow - ux * arrow * 0.3]] });
  mk({ type: 'text', x: outside ? pos[0] : (e0.cx + edge[0]) / 2, y: outside ? pos[1] : (e0.cy + edge[1]) / 2, h: DS.h,
    str: 'R' + e0.r.toFixed(DS.dec).replace(/\.?0+$/, ''), rot: ang > Math.PI / 2 || ang < -Math.PI / 2 ? ang + Math.PI : ang });
}
/* aligned dimension: extension lines, dimension line, arrowheads, measured text */
function dimCreate(p1, p2, pos) {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
  const L = Math.hypot(dx, dy);
  if (!L) return;
  const ux = dx / L, uy = dy / L;
  const nx = -uy, ny = ux;
  const off = (pos[0] - p1[0]) * nx + (pos[1] - p1[1]) * ny;
  if (!off) return;
  const s = off >= 0 ? 1 : -1;
  const DS = dimStyle();
  const arrow = Math.max(DS.asz, L * 0.02);
  const ext = [Math.max(DS.ext, arrow * 0.5) * s, 0];
  const d1 = [p1[0] + nx * off, p1[1] + ny * off];
  const d2 = [p2[0] + nx * off, p2[1] + ny * off];
  const mk = e => { e.layer = activeLayer; doc.entities.push(e); };
  mk({ type: 'line', x1: p1[0], y1: p1[1], x2: d1[0] + nx * ext[0], y2: d1[1] + ny * ext[0] });
  mk({ type: 'line', x1: p2[0], y1: p2[1], x2: d2[0] + nx * ext[0], y2: d2[1] + ny * ext[0] });
  mk({ type: 'line', x1: d1[0], y1: d1[1], x2: d2[0], y2: d2[1] });
  mk({ type: 'solid', pts: [[d1[0], d1[1]], [d1[0] + ux * arrow * s + nx * arrow * 0.3 * s, d1[1] + uy * arrow * s + ny * arrow * 0.3 * s], [d1[0] + ux * arrow * s - nx * arrow * 0.3 * s, d1[1] + uy * arrow * s - ny * arrow * 0.3 * s]] });
  mk({ type: 'solid', pts: [[d2[0], d2[1]], [d2[0] - ux * arrow * s + nx * arrow * 0.3 * s, d2[1] - uy * arrow * s + ny * arrow * 0.3 * s], [d2[0] - ux * arrow * s - nx * arrow * 0.3 * s, d2[1] - uy * arrow * s - ny * arrow * 0.3 * s]] });
  let rot = Math.atan2(uy, ux);
  if (rot > Math.PI / 2) rot -= Math.PI;
  if (rot < -Math.PI / 2) rot += Math.PI;
  mk({ type: 'text', x: (d1[0] + d2[0]) / 2 + nx * DS.h * 0.6 * s, y: (d1[1] + d2[1]) / 2 + ny * DS.h * 0.6 * s, h: DS.h, str: L.toFixed(DS.dec).replace(/\.?0+$/, ''), rot: rot });
}
function arraySelected(rows, cols, dx, dy, polar, count, ang) {
  if (!sel.size) return false;
  pushHistory();
  const items = [...sel].map(i => doc.entities[i]);
  const news = [];
  if (polar) {
    const c = pending[0] || [0, 0];
    for (let k = 1; k < count; k++) {
      items.forEach(e => {
        const cp = cloneEntity(e);
        rotateEntity(cp, c[0], c[1], ang * k);
        news.push(cp);
      });
    }
  } else {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!r && !c) continue;
      items.forEach(e => { const cp = cloneEntity(e); translateEntity(cp, dx * c, dy * r); news.push(cp); });
    }
  }
  doc.entities = doc.entities.concat(news);
  return true;
}
/* ---------- end geometry transforms ---------- */

function setTool(t) {
  if (t !== 'matchprop') mpSrc = null;
  tool = t; pending = [];
  lengthenLen = null; divN = null; measD = null; gripDrag = null; revSrc = null; stretchSel = null;
  document.querySelectorAll('#toolbar button[data-tool]').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === t);
  });
  draw();
}
function applyOrtho(p) {
  if (!ortho || !pending.length) return p;
  const last = pending[pending.length - 1];
  if (Math.abs(p[0] - last[0]) > Math.abs(p[1] - last[1])) return [p[0], last[1]];
  return [last[0], p[1]];
}
function clickPoint(wx, wy) {
  const sp = findSnap(wx, wy);
  return ortho ? applyOrtho(sp || [wx, wy]) : applyPolar(sp || [wx, wy]);
}
function applyPolarFrom(last, p) {
  const dx = p[0] - last[0], dy = p[1] - last[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return p;
  const step = Math.PI / 4;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  return [last[0] + L * Math.cos(a), last[1] + L * Math.sin(a)];
}
function applyPolar(p) {
  if (!polarOn || !pending.length) return p;
  return applyPolarFrom(pending[pending.length - 1], p);
}
function addEntity(e) {
  pushHistory();
  e.layer = activeLayer;
  doc.entities.push(e);
  draw();
}
/* ---------- 3D solid mesh generators (pure: return face arrays) ---------- */
function genBoxFaces(x0, y0, x1, y1, h, lay) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const faces = [];
  for (let j = 0; j < 4; j++) {
    const q1 = corners[j], q2 = corners[(j + 1) % 4];
    faces.push({ type: 'face', layer: lay, pts: [[q1[0], q1[1], 0], [q2[0], q2[1], 0], [q2[0], q2[1], h], [q1[0], q1[1], h]] });
    faces.push({ type: 'face', layer: lay, pts: [[cx, cy, h], [q1[0], q1[1], h], [q2[0], q2[1], h]] });
    faces.push({ type: 'face', layer: lay, pts: [[cx, cy, 0], [q2[0], q2[1], 0], [q1[0], q1[1], 0]] });
  }
  return faces;
}
function genCylFaces(cx, cy, r, h, lay, n) {
  n = n || 24;
  const faces = [];
  for (let j = 0; j < n; j++) {
    const a1 = j / n * Math.PI * 2, a2 = (j + 1) / n * Math.PI * 2;
    const q1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    const q2 = [cx + r * Math.cos(a2), cy + r * Math.sin(a2)];
    faces.push({ type: 'face', layer: lay, pts: [[q1[0], q1[1], 0], [q2[0], q2[1], 0], [q2[0], q2[1], h], [q1[0], q1[1], h]] });
    faces.push({ type: 'face', layer: lay, pts: [[cx, cy, h], [q1[0], q1[1], h], [q2[0], q2[1], h]] });
    faces.push({ type: 'face', layer: lay, pts: [[cx, cy, 0], [q2[0], q2[1], 0], [q1[0], q1[1], 0]] });
  }
  return faces;
}
function genConeFaces(cx, cy, r, h, lay, n) {
  n = n || 24;
  const faces = [];
  for (let j = 0; j < n; j++) {
    const a1 = j / n * Math.PI * 2, a2 = (j + 1) / n * Math.PI * 2;
    const q1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    const q2 = [cx + r * Math.cos(a2), cy + r * Math.sin(a2)];
    faces.push({ type: 'face', layer: lay, pts: [[q1[0], q1[1], 0], [q2[0], q2[1], 0], [cx, cy, h]] });
    faces.push({ type: 'face', layer: lay, pts: [[cx, cy, 0], [q2[0], q2[1], 0], [q1[0], q1[1], 0]] });
  }
  return faces;
}
function genSphereFaces(cx, cy, cz, r, lay, nu, nv) {
  nu = nu || 24; nv = nv || 12;
  const faces = [];
  const P = (u, v) => [cx + r * Math.sin(v) * Math.cos(u), cy + r * Math.sin(v) * Math.sin(u), cz + r * Math.cos(v)];
  for (let j = 0; j < nv; j++) {
    const v1 = j / nv * Math.PI, v2 = (j + 1) / nv * Math.PI;
    for (let i = 0; i < nu; i++) {
      const u1 = i / nu * Math.PI * 2, u2 = (i + 1) / nu * Math.PI * 2;
      if (j === 0) faces.push({ type: 'face', layer: lay, pts: [P(0, 0), P(u1, v2), P(u2, v2)] });
      else if (j === nv - 1) faces.push({ type: 'face', layer: lay, pts: [P(0, Math.PI), P(u2, v1), P(u1, v1)] });
      else faces.push({ type: 'face', layer: lay, pts: [P(u1, v1), P(u1, v2), P(u2, v2), P(u2, v1)] });
    }
  }
  return faces;
}
function genTorusFaces(cx, cy, R, r, lay, nu, nv) {
  nu = nu || 24; nv = nv || 16;
  const faces = [];
  const P = (u, v) => [cx + (R + r * Math.cos(v)) * Math.cos(u), cy + (R + r * Math.cos(v)) * Math.sin(u), r * Math.sin(v)];
  for (let i = 0; i < nu; i++) {
    const u1 = i / nu * Math.PI * 2, u2 = (i + 1) / nu * Math.PI * 2;
    for (let j = 0; j < nv; j++) {
      const v1 = j / nv * Math.PI * 2, v2 = (j + 1) / nv * Math.PI * 2;
      faces.push({ type: 'face', layer: lay, pts: [P(u1, v1), P(u2, v1), P(u2, v2), P(u1, v2)] });
    }
  }
  return faces;
}

/* ---------- 3D boolean ops on face-mesh solids ---------- */
function faceGroups(indices) {
  const key = p => [Math.round(p[0] * 1e3) / 1e3, Math.round(p[1] * 1e3) / 1e3, Math.round((p[2] || 0) * 1e3) / 1e3].join(',');
  const vmap = {};
  indices.forEach(i => {
    (doc.entities[i].pts || []).forEach(p => { const k = key(p); (vmap[k] = vmap[k] || []).push(i); });
  });
  const seen = {}, groups = [];
  indices.forEach(i => {
    if (seen[i]) return;
    const g = [], stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop();
      g.push(j);
      (doc.entities[j].pts || []).forEach(p => {
        (vmap[key(p)] || []).forEach(q => { if (!seen[q]) { seen[q] = 1; stack.push(q); } });
      });
    }
    groups.push(g);
  });
  return groups;
}
function pickFaceGroupAt(wx, wy) {
  const tol = 9 / view.scale;
  let best = -1, bd = 1e18;
  for (const i of indexQuery(wx, wy, tol * 4)) {
    const e = doc.entities[i];
    if (!e || (e.type !== 'face' && e.type !== 'solid') || !isVisible(e)) continue;
    const pts = e.pts;
    let inside = false;
    for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
      if ((pts[a][1] > wy) !== (pts[b][1] > wy) && wx < (pts[b][0] - pts[a][0]) * (wy - pts[a][1]) / (pts[b][1] - pts[a][1]) + pts[a][0]) inside = !inside;
    }
    if (inside) { best = i; bd = -1; break; }
    let m = 1e18;
    for (let j = 0; j < pts.length; j++) m = Math.min(m, distToSeg(wx, wy, pts[j][0], pts[j][1], pts[(j + 1) % pts.length][0], pts[(j + 1) % pts.length][1]));
    if (m < bd) { bd = m; best = i; }
  }
  if (best < 0 || bd > tol * 4) return null;
  const faceIdx = [];
  doc.entities.forEach((e, i) => { if ((e.type === 'face' || e.type === 'solid') && isVisible(e)) faceIdx.push(i); });
  const groups = faceGroups(faceIdx);
  for (const g of groups) if (g.indexOf(best) >= 0) return g;
  return [best];
}
function booleanOp(tool, g1, g2) {
  const f1 = g1.map(i => doc.entities[i]), f2 = g2.map(i => doc.entities[i]);
  const op = tool === 'union' ? 'union' : tool === 'subtract' ? 'subtract' : 'intersect';
  const res = CSG.csgOp(f1, f2, op);
  if (!res.length) { toast('النتيجة فارغة — المجسّمان لا يتقاطعان'); return false; }
  pushHistory();
  const rm = {};
  g1.concat(g2).forEach(i => { rm[i] = 1; });
  doc.entities = doc.entities.filter((_, i) => !rm[i]).concat(res.map(f => ({ type: 'face', layer: f.layer || activeLayer, pts: f.pts })));
  markIndexDirty();
  return true;
}

/* ---------- hatch by interior point (raster flood fill over visible edges) ---------- */
function hatchSampleArc(cx, cy, rx, ry, rot, a0, a1) {
  let sweep = a1 - a0;
  while (sweep <= 1e-9) sweep += Math.PI * 2;
  const n = Math.max(10, Math.ceil(sweep / 0.12));
  const pts = [];
  const cr = Math.cos(rot || 0), sr = Math.sin(rot || 0);
  for (let i = 0; i <= n; i++) {
    const t = a0 + sweep * i / n;
    const X = rx * Math.cos(t), Y = ry * Math.sin(t);
    pts.push([cx + X * cr - Y * sr, cy + X * sr + Y * cr]);
  }
  return pts;
}
function hatchTraceEdges(c2, W, H) {
  let ents = doc.entities;
  try { const fd = DXF.flatten(doc); if (fd && fd.entities) ents = fd.entities; } catch (e) {}
  const lw = 2.5 / view.scale;
  c2.strokeStyle = '#fff'; c2.fillStyle = '#fff'; c2.lineWidth = lw;
  const L = Math.hypot(W, H) / view.scale;
  const poly = (pts, close, fill) => {
    if (!pts || pts.length < 2) return;
    c2.beginPath();
    c2.moveTo(pts[0][0], pts[0][1]);
    for (let j = 1; j < pts.length; j++) c2.lineTo(pts[j][0], pts[j][1]);
    if (close) { c2.closePath(); if (fill) c2.fill(); }
    c2.stroke();
  };
  ents.forEach(e => {
    if (!isVisible(e)) return;
    switch (e.type) {
      case 'line': c2.beginPath(); c2.moveTo(e.x1, e.y1); c2.lineTo(e.x2, e.y2); c2.stroke(); break;
      case 'xline': case 'ray': {
        const d = Math.hypot(e.dx, e.dy) || 1, ux = e.dx / d, uy = e.dy / d;
        c2.beginPath();
        c2.moveTo(e.x - ux * (e.type === 'ray' ? 0 : L), e.y - uy * (e.type === 'ray' ? 0 : L));
        c2.lineTo(e.x + ux * L, e.y + uy * L);
        c2.stroke();
        break;
      }
      case 'polyline': poly(flatPolyline(e, 12), !!e.closed, false); break;
      case 'circle': poly(hatchSampleArc(e.cx, e.cy, e.r, e.r, 0, 0, Math.PI * 2), true, false); break;
      case 'arc': poly(hatchSampleArc(e.cx, e.cy, e.r, e.r, 0, e.a0, e.a1), false, false); break;
      case 'ellipse': {
        const rx = Math.hypot(e.mx, e.my), ry = rx * (e.ratio == null ? 1 : e.ratio), rot = Math.atan2(e.my, e.mx);
        const full = Math.abs((e.a1 - e.a0) - Math.PI * 2) < 1e-6 || (e.a0 == null);
        poly(hatchSampleArc(e.cx, e.cy, rx, ry, rot, e.a0 || 0, e.a1 == null ? Math.PI * 2 : e.a1), full, false);
        break;
      }
      case 'solid': case 'face': poly(e.pts, true, true); break;
      case 'hatch': (e.loops || []).forEach(lp => {
        const pts = lp.poly ? flatPolyline({ points: lp.pts, bulges: lp.bulges, closed: lp.closed }, 12) : (lp.pts || []);
        poly(pts, true, false);
      }); break;
      default: break; /* text/point/insert (already flattened) do not form boundaries */
    }
  });
}
function hatchMooreBoundary(mask, W, H) {
  const cw = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]]; /* W,NW,N,NE,E,SE,S,SW */
  let s = null;
  for (let y = 0; y < H && !s; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] === 2) { s = [x, y]; break; }
  if (!s) return null;
  const out = [s.slice()];
  let cur = s.slice(), bd = 0, firstNd = -1;
  const maxIter = 12 * W * H;
  for (let iter = 0; iter < maxIter; iter++) {
    let nd = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (bd + k) % 8;
      const nx = cur[0] + cw[d][0], ny = cur[1] + cw[d][1];
      if (nx >= 0 && nx < W && ny >= 0 && ny < H && mask[ny * W + nx] === 2) { nd = d; break; }
    }
    if (nd < 0) break;
    if (cur[0] === s[0] && cur[1] === s[1] && firstNd >= 0 && nd === firstNd) break; /* Jacob's stop */
    if (firstNd < 0) firstNd = nd;
    cur = [cur[0] + cw[nd][0], cur[1] + cw[nd][1]];
    bd = (nd + 4) % 8;
    out.push(cur.slice());
  }
  return out;
}
function hatchDP(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const seg = stack.pop(); const a = pts[seg[0]], b = pts[seg[1]];
    let dmax = 0, idx = -1;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-12;
    for (let i = seg[0] + 1; i < seg[1]; i++) {
      const d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / len;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tol && idx > 0) { keep[idx] = 1; stack.push([seg[0], idx], [idx, seg[1]]); }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}
function hatchPickRegion(wx, wy) {
  const W = Math.min(2048, Math.max(64, Math.round(canvas.width / dpr)));
  const H = Math.min(2048, Math.max(64, Math.round(canvas.height / dpr)));
  const oc = document.createElement('canvas'); oc.width = W; oc.height = H;
  const c2 = oc.getContext('2d', { willReadFrequently: true });
  c2.setTransform(view.scale, 0, 0, -view.scale, view.ox, view.oy);
  hatchTraceEdges(c2, W, H);
  c2.setTransform(1, 0, 0, 1, 0, 0);
  const img = c2.getImageData(0, 0, W, H).data;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (img[i * 4 + 3] > 100) mask[i] = 1;
  let px = Math.round(w2sX(wx)), py = Math.round(w2sY(wy));
  if (px < 0 || py < 0 || px >= W || py >= H) { window.__hatchDebug = { stage: 'range', px: px, py: py, W: W, H: H }; return null; }
  if (mask[py * W + px]) {
    let ok = false;
    for (let r = 1; r <= 3 && !ok; r++)
      for (let dy = -r; dy <= r && !ok; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const nx = px + dx, ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          if (!mask[ny * W + nx]) { px = nx; py = ny; ok = true; break; }
        }
    if (!ok) { window.__hatchDebug = { stage: 'edge', px: px, py: py, W: W, H: H }; return null; }
  }
  const stack = [py * W + px];
  mask[py * W + px] = 2;
  let touchesBorder = false, count = 1;
  while (stack.length) {
    const i = stack.pop(); const x = i % W, y = (i - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { touchesBorder = true; continue; }
    if (!mask[i - 1]) { mask[i - 1] = 2; stack.push(i - 1); count++; }
    if (!mask[i + 1]) { mask[i + 1] = 2; stack.push(i + 1); count++; }
    if (!mask[i - W]) { mask[i - W] = 2; stack.push(i - W); count++; }
    if (!mask[i + W]) { mask[i + W] = 2; stack.push(i + W); count++; }
  }
  if (touchesBorder) { window.__hatchDebug = { stage: 'border', px: px, py: py, W: W, H: H, count: count }; return null; } /* region not closed within the visible view */
  if (count < 9) { window.__hatchDebug = { stage: 'tiny', px: px, py: py, W: W, H: H, count: count }; return null; }
  let bnd = hatchMooreBoundary(mask, W, H);
  if (!bnd || bnd.length < 3) { window.__hatchDebug = { stage: 'moore', raw: bnd ? bnd.length : -1 }; return null; }
  if (bnd.length > 1 && bnd[0][0] === bnd[bnd.length - 1][0] && bnd[0][1] === bnd[bnd.length - 1][1]) bnd.pop();
  window.__hatchDebug = { stage: 'pre-dp', raw: bnd.length };
  bnd = hatchDP(bnd, 0.8);
  if (bnd.length < 3) { window.__hatchDebug = { stage: 'dp', px: px, py: py, W: W, H: H, count: count }; return null; }
  const pts = bnd.map(q => s2w(q[0], q[1]));
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (Math.abs(area) < 1e-8) return null;
  if (area < 0) pts.reverse();
  return pts;
}

function doClick(p) {
  switch (tool) {
    case 'select': {
      const idx = pickAt(p[0], p[1]);
      if (idx >= 0) {
        if (window.event && window.event.shiftKey) { if (sel.has(idx)) sel.delete(idx); else sel.add(idx); }
        else sel = new Set([idx]);
        refreshProps();
        draw();
      } else if (!(window.event && window.event.shiftKey)) {
        /* start a window/crossing selection; actual selection on mouseup */
        selBox = { x0: p[0], y0: p[1], x1: p[0], y1: p[1], shift: !!(window.event && window.event.shiftKey) };
      }
      break;
    }
    case 'line':
      pending.push(p);
      if (pending.length >= 2) {
        addEntity({ type: 'line', x1: pending[0][0], y1: pending[0][1], x2: pending[1][0], y2: pending[1][1] });
        pending = [pending[1]];
      }
      break;
    case 'join': {
      const i = pickAt(p[0], p[1]);
      if (i < 0) break;
      const n = joinEntities(i);
      toast(n > 1 ? 'تم دمج ' + n + ' عنصر في متعدد خطوط' : 'لا توجد عناصر متصلة للدمج');
      break;
    }
    case 'peditclose': {
      if (peditMode && peditMode.idx != null && doc.entities[peditMode.idx]) {
        const e2 = doc.entities[peditMode.idx];
        if (peditMode.mode === 'add') {
          const fp = e2.points;
          let bi = 0, bd = Infinity;
          for (let j = 0; j < fp.length - 1; j++) {
            const d = distToSeg(p[0], p[1], fp[j][0], fp[j][1], fp[j + 1][0], fp[j + 1][1]);
            if (d < bd) { bd = d; bi = j; }
          }
          pushHistory();
          e2.points.splice(bi + 1, 0, [p[0], p[1]]);
          e2.bulges = e2.bulges || [];
          e2.bulges.splice(bi + 1, 0, 0);
          while (e2.bulges.length < e2.points.length) e2.bulges.push(0);
          markIndexDirty(); refreshProps(); draw();
        } else if (peditMode.mode === 'del') {
          if (e2.points.length <= 2) { toast('لا يمكن حذف رأس من متعدد خطوط بنقطتين'); peditMode = null; break; }
          let bi = 0, bd = Infinity;
          e2.points.forEach((q, j) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; bi = j; } });
          pushHistory();
          e2.points.splice(bi, 1);
          e2.bulges = e2.bulges || [];
          e2.bulges.splice(bi, 1);
          while (e2.bulges.length < e2.points.length) e2.bulges.push(0);
          markIndexDirty(); refreshProps(); draw();
        }
        peditMode = null;
        break;
      }
      const i = pickAt(p[0], p[1]);
      if (i >= 0 && doc.entities[i].type === 'polyline') {
        const e2 = doc.entities[i];
        const mode = prompt('إغلاق=أ، فتح=ف، إضافة رأس=إضافة، حذف رأس=حذف:', e2.closed ? 'فتح' : 'إغلاق');
        if (mode == null) break;
        if (mode === 'إضافة' || mode === 'حذف') {
          peditMode = { mode: mode === 'إضافة' ? 'add' : 'del', idx: i };
          toast(mode === 'إضافة' ? 'انقر موضع الرأس الجديد' : 'انقر الرأس المراد حذفه');
          break;
        }
        pushHistory();
        e2.closed = !e2.closed;
        if (e2.closed) { e2.bulges = e2.bulges || []; while (e2.bulges.length < e2.points.length) e2.bulges.push(0); }
        markIndexDirty(); refreshProps(); draw();
      } else toast('انقر متعدد خطوط');
      break;
    }
    case 'breakat': {
      const i = pickAt(p[0], p[1]);
      if (i < 0) break;
      const parts = breakAtPoint(doc.entities[i], p);
      if (!parts) { toast('لا يمكن كسر هذا العنصر هنا'); break; }
      pushHistory();
      doc.entities.splice(i, 1, parts[0], parts[1]);
      sel.clear(); refreshProps(); draw();
      break;
    }
    case 'lengthen': {
      if (lengthenLen == null) {
        const v = parseFloat(prompt('الطول الكلي الجديد:', '100'));
        if (!isFinite(v) || v <= 0) { setTool('select'); break; }
        lengthenLen = v;
      }
      const i = pickAt(p[0], p[1]);
      if (i < 0) break;
      const e = doc.entities[i];
      if (e.type === 'line') {
        pushHistory();
        const L = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) || 1e-9;
        const k = lengthenLen / L;
        const d1 = Math.hypot(p[0] - e.x1, p[1] - e.y1), d2 = Math.hypot(p[0] - e.x2, p[1] - e.y2);
        if (d1 < d2) { e.x1 = e.x2 + (e.x1 - e.x2) * k; e.y1 = e.y2 + (e.y1 - e.y2) * k; }
        else { e.x2 = e.x1 + (e.x2 - e.x1) * k; e.y2 = e.y1 + (e.y2 - e.y1) * k; }
        draw();
      } else if (e.type === 'arc') {
        pushHistory();
        const span = angNorm(e.a1 - e.a0) || 1e-9;
        const ns = lengthenLen / e.r;
        const ang = Math.atan2(p[1] - e.cy, p[0] - e.cx);
        const d0 = Math.abs(angNorm(ang - e.a0)), d1 = Math.abs(angNorm(ang - e.a1));
        if (d0 < d1) e.a0 = e.a1 - ns; else e.a1 = e.a0 + ns;
        draw();
      } else toast('الإطالة تدعم الخطوط والأقواس');
      break;
    }
    case 'stretch': {
      if (!stretchSel) {
        pending.push(p);
        if (pending.length >= 2) {
          const a = pending[0], b = pending[1];
          const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
          const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
          stretchSel = [];
          doc.entities.forEach((e, i) => {
            if (!isVisible(e)) return;
            const bb = bboxOf([e]);
            if (!bb || bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1) return;
            const gs = gripsOf(e);
            const moved = [];
            gs.forEach((g, gi) => {
              if (e.type === 'line' && gi === 2) return; /* midpoint grip: would double-move */
              if (g.x >= x0 && g.x <= x1 && g.y >= y0 && g.y <= y1) moved.push(gi);
            });
            if (moved.length) stretchSel.push({ e: e, gs: gs, idx: moved });
          });
          pending = [];
          if (!stretchSel.length) { toast('لا توجد رؤوس داخل النافذة'); setTool('select'); }
          else toast('انقر نقطة الأساس ثم نقطة الهدف');
        }
        break;
      }
      pending.push(p);
      if (pending.length >= 2) {
        const dx = pending[1][0] - pending[0][0], dy = pending[1][1] - pending[0][1];
        pushHistory();
        stretchSel.forEach(s => {
          s.idx.forEach(gi => { const g = s.gs[gi]; g.set(g.x + dx, g.y + dy); });
        });
        markIndexDirty();
        stretchSel = null; pending = [];
        setTool('select'); draw();
      }
      break;
    }
    case 'align': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      pending.push(p);
      if (pending.length >= 4) {
        const s1 = pending[0], d1 = pending[1], s2 = pending[2], d2 = pending[3];
        const a0 = Math.atan2(s2[1] - s1[1], s2[0] - s1[0]);
        const a1 = Math.atan2(d2[1] - d1[1], d2[0] - d1[0]);
        const L0 = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]) || 1e-9;
        const L1 = Math.hypot(d2[0] - d1[0], d2[1] - d1[1]) || 1e-9;
        pushHistory();
        sel.forEach(i => {
          const e = doc.entities[i];
          scaleEntity(e, s1[0], s1[1], L1 / L0);
          rotateEntity(e, s1[0], s1[1], a1 - a0);
          translateEntity(e, d1[0] - s1[0], d1[1] - s1[1]);
        });
        markIndexDirty();
        pending = [];
        setTool('select'); draw();
      }
      break;
    }
    case 'zoomwin': {
      pending.push(p);
      if (pending.length >= 2) {
        const a = pending[0], b = pending[1];
        const bw = Math.abs(b[0] - a[0]) || 1e-6, bh = Math.abs(b[1] - a[1]) || 1e-6;
        const w = canvas.width / dpr, h = canvas.height / dpr;
        pushView();
        view.scale = Math.min(w / bw, h / bh) * 0.95;
        view.ox = w / 2 - (a[0] + b[0]) / 2 * view.scale;
        view.oy = h / 2 + (a[1] + b[1]) / 2 * view.scale;
        pending = [];
        setTool('select');
        draw();
      }
      break;
    }
    case 'list': {
      const i = pickAt(p[0], p[1]);
      if (i >= 0) {
        const e = doc.entities[i];
        const s = JSON.stringify(e);
        cmdLog('عنصر ' + i + ' [' + e.type + '] طبقة=' + e.layer + '\n' + (s.length > 320 ? s.slice(0, 320) + '...' : s));
        setTool('select');
      }
      break;
    }
    case 'revolve': {
      if (!revSrc) {
        const i = pickAt(p[0], p[1]);
        if (i >= 0 && doc.entities[i].type === 'polyline') { revSrc = doc.entities[i]; toast('انقر نقطتي محور الاستدارة'); }
        else toast('انقر متعدد خطوط (الشكل الجانبي)');
        break;
      }
      pending.push(p);
      if (pending.length >= 2) {
        const av = parseFloat(prompt('زاوية الاستدارة (درجة):', '360')) || 360;
        const faces = revolveEntity(revSrc, pending[0], pending[1], av * Math.PI / 180, 36);
        pushHistory();
        faces.forEach(f => doc.entities.push(f));
        toast('أُنشئ مجسّم استدارة من ' + faces.length + ' وجه — اعرضه بزر 3D');
        revSrc = null; pending = [];
        setTool('select'); draw();
      }
      break;
    }
    case 'divide': case 'measure': {
      if (tool === 'divide' && divN == null) {
        const v = parseInt(prompt('عدد الأجزاء:', '4'));
        if (!isFinite(v) || v < 2) { setTool('select'); break; }
        divN = v;
        const bn = prompt('بلوك على طول المسار؟ اترك فارغاً لنقاط:', '');
        divBlock = (bn && doc.blocks[bn]) ? bn : null;
        if (bn && !divBlock) toast('لا يوجد بلوك بهذا الاسم — ستُستخدم نقاط');
      }
      if (tool === 'measure' && measD == null) {
        const v = parseFloat(prompt('طول القطعة:', '10'));
        if (!isFinite(v) || v <= 0) { setTool('select'); break; }
        measD = v;
        const bn = prompt('بلوك على طول المسار؟ اترك فارغاً لنقاط:', '');
        divBlock = (bn && doc.blocks[bn]) ? bn : null;
        if (bn && !divBlock) toast('لا يوجد بلوك بهذا الاسم — ستُستخدم نقاط');
      }
      const i = pickAt(p[0], p[1]);
      if (i < 0) break;
      const fp = flatEntity(doc.entities[i]);
      if (!fp) { toast('التقسيم يدعم الخطوط والأقواس والدوائر والقطوع ومتعدد الخطوط'); break; }
      const pts = pointsAlong(fp, tool === 'divide' ? divN : 0, tool === 'measure' ? measD : 0);
      if (!pts.length) { toast('لا توجد نقاط بهذه القيم'); break; }
      pushHistory();
      if (divBlock) {
        pts.forEach(q => doc.entities.push({ type: 'insert', name: divBlock, layer: activeLayer, x: q[0], y: q[1], rot: tangentAt(fp, q) }));
        markIndexDirty();
        toast('أُدرج ' + pts.length + ' بلوك');
      } else {
        pts.forEach(q => doc.entities.push({ type: 'point', layer: activeLayer, x: q[0], y: q[1] }));
        markIndexDirty();
        toast('أضيفت ' + pts.length + ' نقطة');
      }
      draw();
      break;
    }
    case 'polyline':
      pending.push(p);
      draw();
      break;
    case 'rect':
      pending.push(p);
      if (pending.length >= 2) {
        const a = pending[0], b = pending[1];
        addEntity({ type: 'polyline', points: [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], bulges: [0, 0, 0, 0], closed: true });
        pending = [];
      }
      break;
    case 'circle':
      pending.push(p);
      if (pending.length >= 2) {
        addEntity({ type: 'circle', cx: pending[0][0], cy: pending[0][1], r: Math.hypot(p[0] - pending[0][0], p[1] - pending[0][1]) });
        pending = [];
      }
      break;
    case 'arc':
      pending.push(p);
      if (pending.length >= 3) {
        const a = arcFrom3(pending[0], pending[1], pending[2]);
        if (a) addEntity({ type: 'arc', cx: a.cx, cy: a.cy, r: a.r, a0: a.a0, a1: a.a1 });
        pending = [];
      }
      break;
    case 'ellipse': {
      pending.push(p);
      if (pending.length >= 3) {
        const c = pending[0], ax = pending[1], other = pending[2];
        const mx = ax[0] - c[0], my = ax[1] - c[1];
        const rx = Math.hypot(mx, my);
        /* distance from third point to axis line = minor radius (approx) */
        const L = rx || 1;
        const d = Math.abs((other[0] - c[0]) * (-my / L) - (other[1] - c[1]) * (mx / L));
        const ratio = rx > 0 ? Math.min(1, d / rx) : 1;
        addEntity({ type: 'ellipse', cx: c[0], cy: c[1], mx: mx, my: my, ratio: ratio, a0: 0, a1: Math.PI * 2 });
        pending = [];
      }
      break;
    }
    case 'polygon': {
      pending.push(p);
      if (pending.length === 1) {
        const nv = parseInt(prompt('عدد الأضلاع:', '6'));
        if (!(nv >= 3)) { pending = []; break; }
        pending.n = nv;
        toast('انقر نصف القطر');
      } else if (pending.length >= 2) {
        const nv = pending.n || 6;
        const c = pending[0];
        const r = Math.hypot(p[0] - c[0], p[1] - c[1]);
        const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]);
        const pts = [], bl = [];
        for (let j = 0; j < nv; j++) {
          pts.push([c[0] + r * Math.cos(a0 + j * 2 * Math.PI / nv), c[1] + r * Math.sin(a0 + j * 2 * Math.PI / nv)]);
          bl.push(0);
        }
        addEntity({ type: 'polyline', points: pts, bulges: bl, closed: true });
        pending = [];
      }
      break;
    }
    case 'point':
      addEntity({ type: 'point', x: p[0], y: p[1] });
      break;
    case 'attdef': {
      const tag = prompt('وسم الخاصية (مثال: NAME):');
      if (!tag) { setTool('select'); break; }
      const def = prompt('القيمة الافتراضية:', '');
      addEntity({ type: 'text', attrib: true, tag: tag.toUpperCase(), x: p[0], y: p[1], h: textH, str: def || tag.toUpperCase(), rot: 0 });
      toast('عرّف خاصية ' + tag.toUpperCase() + ' — أنشئ بلوكاً يحويها وستُطلب قيمتها عند الإدراج');
      setTool('select');
      break;
    }
    case 'text': case 'mtext': {
      const s = prompt(tool === 'mtext' ? 'النص متعدد الأسطر (اكتب \\n لسطر جديد):' : 'النص:');
      if (s) {
        const str = tool === 'mtext' ? s.replace(/\\n/g, '\n') : s;
        textH = textStyle().h;
        addEntity({ type: 'text', x: p[0], y: p[1], h: textH, str: str, rot: 0, mtext: tool === 'mtext' || str.indexOf('\n') >= 0 });
      }
      setTool('select');
      break;
    }
    case 'extrude': {
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) { toast('انقر شكلاً مغلقاً (متعدد خطوط مغلق، دائرة، قطع ناقص)'); break; }
      const e0 = doc.entities[idx];
      let base = null;
      if (e0.type === 'polyline' && e0.closed) base = flatPolyline(e0, 16);
      else if (e0.type === 'circle') {
        base = [];
        for (let j = 0; j < 32; j++) base.push([e0.cx + e0.r * Math.cos(j / 32 * Math.PI * 2), e0.cy + e0.r * Math.sin(j / 32 * Math.PI * 2)]);
      } else if (e0.type === 'ellipse' && Math.abs((e0.a1 != null ? e0.a1 : Math.PI * 2) - (e0.a0 || 0) - Math.PI * 2) < 1e-6) base = ellipsePts(e0, 32);
      if (!base || base.length < 3) { toast('البثق يحتاج شكلاً مغلقاً'); break; }
      const hv = parseFloat(prompt('ارتفاع البثق (وحدة الرسم):', '30'));
      if (!(hv > 0)) break;
      pushHistory();
      const lay = e0.layer || activeLayer;
      const col = e0.color;
      const n = base.length;
      for (let j = 0; j < n; j++) {
        const q1 = base[j], q2 = base[(j + 1) % n];
        const f = { type: 'face', layer: lay, pts: [[q1[0], q1[1], 0], [q2[0], q2[1], 0], [q2[0], q2[1], hv], [q1[0], q1[1], hv]] };
        if (col != null) f.color = col;
        doc.entities.push(f);
      }
      /* top cap as triangle fan */
      const cx2 = base.reduce((s, q) => s + q[0], 0) / n, cy2 = base.reduce((s, q) => s + q[1], 0) / n;
      for (let j = 0; j < n; j++) {
        const q1 = base[j], q2 = base[(j + 1) % n];
        const f = { type: 'face', layer: lay, pts: [[cx2, cy2, hv], [q1[0], q1[1], hv], [q2[0], q2[1], hv]] };
        if (col != null) f.color = col;
        doc.entities.push(f);
      }
      toast('تم البثق — بدّل إلى عرض 3D للمعاينة');
      setTool('select');
      draw();
      break;
    }
    case 'explode': {
      if (!sel.size) { const ii = pickAt(p[0], p[1]); if (ii >= 0) sel = new Set([ii]); }
      if (!sel.size) { toast('حدد بلوكات/هاشور للتفجير'); break; }
      pushHistory();
      const idxs = [...sel].sort((a2, b2) => a2 - b2);
      const news = [];
      const remove = new Set();
      idxs.forEach(i => {
        const e0 = doc.entities[i];
        if (e0.type === 'insert') {
          const blk = doc.blocks[e0.name];
          if (blk) {
            const flat = DXF.flatten({ layers: doc.layers, blocks: doc.blocks, header: doc.header, entities: [e0] });
            flat.entities.forEach(fe => { news.push(fe); });
            remove.add(i);
          }
        } else if (e0.type === 'hatch') {
          /* hatch -> boundary polylines */
          (e0.loops || []).forEach(lp => {
            if (lp.pts && lp.pts.length > 1) news.push({ type: 'polyline', layer: e0.layer || '0', points: lp.pts.map(pt => [pt[0], pt[1]]), bulges: (lp.bulges || []).map(b => b || 0), closed: lp.closed !== false });
          });
          remove.add(i);
        }
      });
      if (remove.size) {
        doc.entities = doc.entities.filter((_, i) => !remove.has(i)).concat(news);
        sel.clear(); draw();
        toast('تم التفجير: ' + remove.size + ' عنصر');
      } else toast('التفجير يعمل على البلوكات والهاشور');
      break;
    }
    case 'union': case 'subtract': case 'intersect': {
      const g = pickFaceGroupAt(p[0], p[1]);
      if (!g) { toast('انقر وجهاً من مجسّم'); break; }
      pending.push(g);
      if (pending.length === 1) { toast(tool === 'subtract' ? 'انقر وجهاً من المجسّم المطروح' : 'انقر وجهاً من المجسّم الثاني'); break; }
      if (booleanOp(tool, pending[0], pending[1])) toast('تمت العملية — بدّل إلى عرض 3D');
      pending = [];
      setTool('select');
      draw();
      break;
    }
    case 'box': case 'cylinder': {
      pending.push(p);
      if (pending.length >= 2) {
        const hv = parseFloat(prompt('الارتفاع:', '30'));
        if (!(hv > 0)) { pending = []; break; }
        pushHistory();
        const c = pending[0], q = pending[1];
        const lay = activeLayer;
        if (tool === 'box') {
          const x0 = Math.min(c[0], q[0]), x1 = Math.max(c[0], q[0]);
          const y0 = Math.min(c[1], q[1]), y1 = Math.max(c[1], q[1]);
          genBoxFaces(x0, y0, x1, y1, hv, lay).forEach(f => doc.entities.push(f));
        } else {
          const r = Math.hypot(q[0] - c[0], q[1] - c[1]);
          if (r > 0) genCylFaces(c[0], c[1], r, hv, lay).forEach(f => doc.entities.push(f));
        }
        toast('أُنشئ المجسّم — بدّل إلى عرض 3D');
        pending = [];
        setTool('select');
        draw();
      }
      break;
    }
    case 'sphere': {
      pending.push(p);
      if (pending.length >= 2) {
        pushHistory();
        const c = pending[0], q = pending[1];
        const r = Math.hypot(q[0] - c[0], q[1] - c[1]);
        if (r > 0) genSphereFaces(c[0], c[1], r, r, activeLayer).forEach(f => doc.entities.push(f));
        toast('أُنشئت الكرة — بدّل إلى عرض 3D');
        pending = [];
        setTool('select');
        draw();
      }
      break;
    }
    case 'cone': {
      pending.push(p);
      if (pending.length >= 2) {
        const hv = parseFloat(prompt('الارتفاع:', '30'));
        if (!(hv > 0)) { pending = []; break; }
        pushHistory();
        const c = pending[0], q = pending[1];
        const r = Math.hypot(q[0] - c[0], q[1] - c[1]);
        if (r > 0) genConeFaces(c[0], c[1], r, hv, activeLayer).forEach(f => doc.entities.push(f));
        toast('أُنشئ المخروط — بدّل إلى عرض 3D');
        pending = [];
        setTool('select');
        draw();
      }
      break;
    }
    case 'torus': {
      pending.push(p);
      if (pending.length >= 2) {
        const rv = parseFloat(prompt('نصف قطر الأنبوب:', '5'));
        if (!(rv > 0)) { pending = []; break; }
        pushHistory();
        const c = pending[0], q = pending[1];
        const R = Math.hypot(q[0] - c[0], q[1] - c[1]);
        if (R > 0) genTorusFaces(c[0], c[1], R, rv, activeLayer).forEach(f => doc.entities.push(f));
        toast('أُنشئت الطارة — بدّل إلى عرض 3D');
        pending = [];
        setTool('select');
        draw();
      }
      break;
    }
    case 'matchprop': {
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) break;
      if (mpSrc == null) {
        mpSrc = idx;
        toast('انقر العناصر لتطبيق الخصائص عليها — Esc للإنهاء');
      } else {
        const src = doc.entities[mpSrc], dst = doc.entities[idx];
        if (src && dst && idx !== mpSrc) {
          pushHistory();
          dst.layer = src.layer;
          if (src.color != null) dst.color = src.color; else delete dst.color;
          if (src.linetype) dst.linetype = src.linetype; else delete dst.linetype;
          if (src.linewt != null) dst.linewt = src.linewt; else delete dst.linewt;
          if (src.type === 'text' && dst.type === 'text') dst.h = src.h;
          draw();
        }
      }
      break;
    }
    case 'move': case 'copy': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      pending.push(p);
      if (pending.length >= 2) {
        const dx = pending[1][0] - pending[0][0], dy = pending[1][1] - pending[0][1];
        pushHistory();
        if (tool === 'move') {
          sel.forEach(i => translateEntity(doc.entities[i], dx, dy));
        } else {
          const news = [];
          sel.forEach(i => { const c = cloneEntity(doc.entities[i]); translateEntity(c, dx, dy); news.push(c); });
          doc.entities = doc.entities.concat(news);
          sel = new Set(news.map((_, j) => doc.entities.length - news.length + j));
        }
        pending = [];
        draw();
      }
      break;
    }
    case 'rotate': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      pending.push(p);
      if (pending.length === 3) {
        const c0 = pending[0];
        const a1 = Math.atan2(pending[1][1] - c0[1], pending[1][0] - c0[0]);
        const a2 = Math.atan2(pending[2][1] - c0[1], pending[2][0] - c0[0]);
        pushHistory();
        sel.forEach(i => rotateEntity(doc.entities[i], c0[0], c0[1], a2 - a1));
        pending = [];
        draw();
      }
      break;
    }
    case 'erase': {
      const idx = pickAt(p[0], p[1]);
      if (idx >= 0) {
        pushHistory();
        doc.entities.splice(idx, 1);
        sel.clear();
        refreshProps();
        draw();
      }
      break;
    }
    case 'id': {
      toast('X = ' + p[0].toFixed(3) + '  Y = ' + p[1].toFixed(3));
      break;
    }
    case 'mirror': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      pending.push(p);
      if (pending.length >= 2) {
        pushHistory();
        sel.forEach(i => mirrorEntity(doc.entities[i], pending[0][0], pending[0][1], pending[1][0], pending[1][1]));
        pending = [];
        draw();
      }
      break;
    }
    case 'xline': case 'ray': {
      pending.push(p);
      if (pending.length >= 2) {
        const dx = pending[1][0] - pending[0][0], dy = pending[1][1] - pending[0][1];
        if (dx || dy) {
          pushHistory();
          doc.entities.push({ type: tool, layer: activeLayer, x: pending[0][0], y: pending[0][1], dx: dx, dy: dy });
          markIndexDirty();
          draw();
        }
        pending = [];
      }
      break;
    }
    case 'scale': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      if (!pending.length) { pending.push(p); toast('أدخل معامل التحجيم في سطر الأوامر (مثال: 2 أو 0.5) ثم Enter'); cmdFocus(); }
      break;
    }
    case 'array': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      pending.push(p);
      toast('أدخل في سطر الأوامر: صفوف,أعمدة,إزاحةX,إزاحةY — أو دائرية: عدد,زاوية بعد نقر المركز');
      cmdFocus();
      break;
    }
    case 'offset': {
      if (offsetDist == null) { toast('أدخل مسافة الإزاحة في سطر الأوامر أولاً (رقم) ثم Enter'); cmdFocus(); break; }
      if (!pending.length) {
        const idx = pickAt(p[0], p[1]);
        if (idx < 0) break;
        pending.push(p);
        pending.idx = idx;
        toast('انقر جهة الإزاحة');
      } else {
        const src = doc.entities[pending.idx];
        if (src) {
          pushHistory();
          const cp = cloneEntity(src);
          if (offsetEntity(cp, offsetDist, p)) doc.entities.push(cp);
          else toast('لا يمكن إزاحة هذا العنصر');
        }
        pending = [];
        draw();
      }
      break;
    }
    case 'fillet': {
      if (filletR == null) { toast('أدخل نصف قطر التقويس في سطر الأوامر (مثال: R=2) ثم Enter'); cmdFocus(); break; }
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) break;
      pending.push(p);
      if (pending.length === 1) { pending.idx1 = idx; break; }
      pushHistory();
      const arc = filletLines(doc.entities[pending.idx1], doc.entities[idx], filletR);
      if (arc) { arc.layer = activeLayer; doc.entities.push(arc); markIndexDirty(); }
      else toast('التقويس يعمل بين خطين متقاطعين فقط حالياً');
      pending = [];
      draw();
      break;
    }
    case 'chamfer': {
      if (chamferD == null) { toast('أدخل مسافة الشطبة في سطر الأوامر (مثال: D=2 أو D=2,3) ثم Enter'); cmdFocus(); break; }
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) break;
      pending.push(p);
      if (pending.length === 1) { pending.idx1 = idx; break; }
      pushHistory();
      const cl = chamferLines(doc.entities[pending.idx1], doc.entities[idx], chamferD[0], chamferD[1]);
      if (cl) { cl.layer = activeLayer; doc.entities.push(cl); markIndexDirty(); }
      else toast('الشطبة تعمل بين خطين متقاطعين فقط حالياً');
      pending = [];
      draw();
      break;
    }
    case 'trim': case 'extend': {
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) break;
      if (!pending.length) {
        pending.push(p);
        pending.bidx = idx;
        toast(tool === 'trim' ? 'الآن انقر جزء العنصر المراد قصه' : 'الآن انقر طرف العنصر المراد تمديده');
      } else {
        pushHistory();
        const ok = trimEntity(doc.entities[idx], doc.entities[pending.bidx], p, tool === 'extend');
        if (!ok) toast('لا يوجد تقاطع مناسب');
        pending = [];
        draw();
      }
      break;
    }
    case 'block': {
      if (!sel.size) { toast('حدد عناصر أولاً بأداة التحديد'); setTool('select'); break; }
      const bn = prompt('اسم البلوك:', 'بلوك1');
      if (!bn || doc.blocks[bn]) { if (doc.blocks[bn]) toast('يوجد بلوك بهذا الاسم'); pending = []; break; }
      pushHistory();
      const bx = p[0], by = p[1];
      const ents = [...sel].sort((a, b) => a - b).map(i => doc.entities[i]);
      const clones = ents.map(e => { const c = cloneEntity(e); translateEntity(c, -bx, -by); return c; });
      doc.blocks[bn] = { name: bn, bx: 0, by: 0, entities: clones };
      doc.entities = doc.entities.filter((_, i) => !sel.has(i));
      doc.entities.push({ type: 'insert', layer: activeLayer, name: bn, x: bx, y: by, sx: 1, sy: 1, rot: 0 });
      sel = new Set([doc.entities.length - 1]);
      pending = [];
      refreshLayers();
      refreshProps();
      draw();
      break;
    }
    case 'dim': {
      pending.push(p);
      if (pending.length >= 3) {
        pushHistory();
        dimCreate(pending[0], pending[1], pending[2]);
        pending = [];
        refreshProps();
        draw();
      }
      break;
    }
    case 'dimrad': {
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) break;
      const e0 = doc.entities[idx];
      if (e0.type !== 'arc' && e0.type !== 'circle') { toast('انقر قوساً أو دائرة'); break; }
      pending.push(p);
      pending.idx = idx;
      if (pending.length >= 2) {
        pushHistory();
        dimRadius(e0, pending[1]);
        pending = [];
        draw();
      }
      break;
    }
    case 'hatch': {
      const idx = pickAt(p[0], p[1]);
      let loop = null;
      if (idx >= 0) {
        const e0 = doc.entities[idx];
        if (e0.type === 'polyline' && e0.closed)
          loop = { poly: true, closed: true, pts: e0.points.map(pt => [pt[0], pt[1]]), bulges: (e0.bulges || []).map(b => b), edges: [] };
      }
      if (!loop) {
        const pts = hatchPickRegion(p[0], p[1]);
        if (!pts) { toast('المنطقة غير مغلقة داخل الشاشة (قرّب العرض أو انقر متعدد خطوط مغلقاً)'); break; }
        loop = { poly: true, closed: true, pts: pts, bulges: pts.map(() => 0), edges: [] };
      }
      const pat = prompt('النمط (مصمت أو ANSI31 أو خطوط):', 'مصمت');
      if (pat == null) { pending = []; break; }
      pushHistory();
      const solid = pat === 'مصمت' || pat.toUpperCase() === 'SOLID';
      doc.entities.push({ type: 'hatch', layer: activeLayer, solid: solid, pattern: solid ? 'SOLID' : 'ANSI31',
        angle: 45 * Math.PI / 180, scale: 1, fillColor: undefined, loops: [loop] });
      pending = [];
      draw();
      break;
    }
    case 'dist': {
      pending.push(p);
      if (pending.length >= 2) {
        const d = Math.hypot(pending[1][0] - pending[0][0], pending[1][1] - pending[0][1]);
        const a = Math.atan2(pending[1][1] - pending[0][1], pending[1][0] - pending[0][0]) * 180 / Math.PI;
        toast('المسافة: ' + d.toFixed(4) + '   الزاوية: ' + a.toFixed(2) + '°');
        cmdLog('DIST = ' + d.toFixed(4) + '  ANG = ' + a.toFixed(2));
        pending = [];
        setTool('select');
      }
      break;
    }
    case 'area': {
      const idx = pickAt(p[0], p[1]);
      if (idx < 0) break;
      const e0 = doc.entities[idx];
      if (e0.type !== 'polyline' || !e0.closed) { toast('انقر متعدد خطوط مغلقاً'); break; }
      const fp = flatPolyline(e0, 24);
      let a = 0;
      for (let j = 0; j < fp.length; j++) {
        const q = fp[j], r = fp[(j + 1) % fp.length];
        a += q[0] * r[1] - r[0] * q[1];
      }
      a = Math.abs(a) / 2;
      toast('المساحة: ' + a.toFixed(4) + '   المحيط: ' + polyLen(fp).toFixed(4));
      cmdLog('AREA = ' + a.toFixed(4));
      pending = [];
      setTool('select');
      break;
    }
    case 'insert': {
      const names = Object.keys(doc.blocks).filter(n => n.charAt(0) !== '*');
      if (!names.length) { toast('لا توجد بلوكات معرفة'); setTool('select'); break; }
      let bn = insertBlock;
      if (!bn || !doc.blocks[bn]) bn = prompt('اسم البلوك للإدراج:\n' + names.join('، '), names[0]);
      if (bn && doc.blocks[bn]) {
        const blk2 = doc.blocks[bn];
        const ins = { type: 'insert', name: bn, x: p[0], y: p[1], sx: 1, sy: 1, rot: 0 };
        const tags = (blk2.entities || []).filter(be => be.attrib && be.tag);
        if (tags.length) {
          ins.attribs = {};
          tags.forEach(t2 => {
            const v = prompt('قيمة الخاصية ' + t2.tag + ':', t2.str || '');
            ins.attribs[t2.tag] = v != null ? v : (t2.str || '');
          });
        }
        addEntity(ins);
      }
      pending = [];
      break;
    }
  }
}
function onClick(wx, wy) {
  const p = clickPoint(wx, wy);
  lastPoint = p;
  doClick(p);
}
function finishChain() {
  if (tool === 'polyline' && pending.length >= 2) {
    addEntity({ type: 'polyline', points: pending.map(p => p), bulges: pending.map(() => 0), closed: false });
  }
  pending = [];
  draw();
}

/* ---------- pointer events ---------- */
function evtPos(ev) {
  const r = canvas.getBoundingClientRect();
  return [ev.clientX - r.left, ev.clientY - r.top];
}
canvas.addEventListener('dblclick', ev => {
  const [sx, sy] = evtPos(ev);
  const [wx, wy] = s2w(sx, sy);
  const i = pickAt(wx, wy);
  if (i < 0) return;
  const e = doc.entities[i];
  if (!e) return;
  if (e.type === 'text' || e.type === 'mtext') {
    const s = prompt('تحرير النص:', e.str || '');
    if (s != null) {
      pushHistory();
      e.str = s;
      if (s.indexOf('\n') >= 0) e.mtext = true;
      markIndexDirty();
      draw();
    }
  }
});
canvas.addEventListener('mousedown', ev => {
  const [sx, sy] = evtPos(ev);
  if (view3d && ev.button === 0 && ev.shiftKey) { pan3d = { sx: sx, sy: sy, tx: gl3dTarget.slice() }; ev.preventDefault(); return; }
  if (view3d && (ev.button === 0 || ev.button === 1)) { orbit = { sx: sx, sy: sy, az: view3dAng.az, el: view3dAng.el, button: ev.button }; ev.preventDefault(); return; }
  if (ev.button === 1 || tool === 'pan' || (ev.button === 0 && ev.altKey)) {
    drag = { sx: sx, sy: sy, ox: view.ox, oy: view.oy };
    ev.preventDefault();
    return;
  }
  if (ev.button === 2) { finishChain(); return; }
  if (ev.button !== 0) return;
  const [wx, wy] = s2w(sx, sy);
  if (tool === 'select') {
    const gd = pickGrip(wx, wy);
    if (gd) { pushHistory(); gripDrag = gd; gripDrag.base = [gd.grip.x, gd.grip.y]; gripDrag.last = [gd.grip.x, gd.grip.y]; gripDrag.mode = 'stretch'; toast('اسحب المقبض — R تدوير، S تحجيم'); return; }
  }
  onClick(wx, wy);
});
canvas.addEventListener('mousemove', ev => {
  window.__lastMX = evtPos(ev)[0]; window.__lastMY = evtPos(ev)[1];
  const [sx, sy] = evtPos(ev);
  mouse.sx = sx; mouse.sy = sy;
  const [wx, wy] = s2w(sx, sy);
  mouse.wx = wx; mouse.wy = wy;
  if (gripDrag) {
    const sp = findSnap(wx, wy);
    snapPt = sp;
    const q = sp || [wx, wy];
    if (gripDrag.mode === 'rotate') {
      const a1 = Math.atan2(gripDrag.last[1] - gripDrag.base[1], gripDrag.last[0] - gripDrag.base[0]);
      const a2 = Math.atan2(q[1] - gripDrag.base[1], q[0] - gripDrag.base[0]);
      rotateEntity(gripDrag.e, gripDrag.base[0], gripDrag.base[1], a2 - a1);
      gripDrag.last = q;
    } else if (gripDrag.mode === 'scale') {
      const d1 = Math.hypot(gripDrag.last[0] - gripDrag.base[0], gripDrag.last[1] - gripDrag.base[1]);
      const d2 = Math.hypot(q[0] - gripDrag.base[0], q[1] - gripDrag.base[1]);
      if (d1 > 1e-9) { scaleEntity(gripDrag.e, gripDrag.base[0], gripDrag.base[1], d2 / d1); gripDrag.last = q; }
    } else {
      gripDrag.grip.set(q[0], q[1]);
    }
    markIndexDirty();
    draw();
    return;
  }
  if (selBox) { selBox.x1 = wx; selBox.y1 = wy; draw(); }
  if (pan3d) {
    const dist = gl3dBaseDist / Math.max(0.1, view3dZoom);
    const wpp = dist * 0.64 / Math.max(1, (canvas.height / dpr) / 2);
    const ca = Math.cos(view3dAng.az), sa = Math.sin(view3dAng.az);
    const ce = Math.cos(view3dAng.el), se = Math.sin(view3dAng.el);
    const right = [-sa, ca, 0];
    const upw = [-se * ca, -se * sa, ce];
    const dx = (sx - pan3d.sx) * wpp, dy = (sy - pan3d.sy) * wpp;
    gl3dTarget = [pan3d.tx[0] - right[0] * dx - upw[0] * dy,
      pan3d.tx[1] - right[1] * dx - upw[1] * dy,
      pan3d.tx[2] - right[2] * dx - upw[2] * dy];
    render3d();
    return;
  }
  if (orbit) {
    view3dAng.az = orbit.az + (sx - orbit.sx) * 0.01;
    view3dAng.el = Math.max(-1.4, Math.min(1.4, orbit.el + (sy - orbit.sy) * 0.01));
    render3d();
    return;
  }
  if (drag) {
    view.ox = drag.ox + (sx - drag.sx);
    view.oy = drag.oy + (sy - drag.sy);
  }
  snapPt = findSnap(wx, wy);
  draw();
});
function finishSelBox() {
  if (selBox) {
    const x0 = Math.min(selBox.x0, selBox.x1), x1 = Math.max(selBox.x0, selBox.x1);
    const y0 = Math.min(selBox.y0, selBox.y1), y1 = Math.max(selBox.y0, selBox.y1);
    const crossing = selBox.x1 < selBox.x0;
    const moved = Math.hypot(selBox.x1 - selBox.x0, selBox.y1 - selBox.y0) > 1e-9;
    if (moved) {
      if (!selBox.shift) sel.clear();
      doc.entities.forEach((e, i) => {
        if (!isVisible(e)) return;
        const bb = bboxOf([e]);
        if (!bb) return;
        const inside = bb[0] >= x0 && bb[2] <= x1 && bb[1] >= y0 && bb[3] <= y1;
        const cross = bb[2] >= x0 && bb[0] <= x1 && bb[3] >= y0 && bb[1] <= y1;
        if (crossing ? cross : inside) sel.add(i);
      });
      refreshProps();
    } else if (!selBox.shift) { sel.clear(); refreshProps(); }
    selBox = null;
    draw();
  }
}
window.addEventListener('mouseup', () => {
  if (view3d && orbit && orbit.button === 0 && gl3d && gl3dMats && window.__lastMX != null) {
    if (Math.abs(window.__lastMX - orbit.sx) + Math.abs(window.__lastMY - orbit.sy) < 4) gl3dPickAt(orbit.sx, orbit.sy);
  }
  drag = null; orbit = null; pan3d = null;
  if (gripDrag) { gripDrag = null; refreshProps(); }
  finishSelBox();
});
canvas.addEventListener('contextmenu', ev => ev.preventDefault());

/* ---------- touch events ----------
   1 finger: tap = click (draw / pick), drag = window select / pan tool / 3D orbit.
   2 fingers: pinch zoom + pan (2D), pinch zoom (3D).
   long-press: finish chain (right-click equivalent). double-tap (select tool): fit. */
const touchState = { mode: null, sx: 0, sy: 0, moved: false, longFired: false, lastTap: 0, longTimer: null, pinch: null };
function tsPos(t) { const r = canvas.getBoundingClientRect(); return [t.clientX - r.left, t.clientY - r.top]; }
function pinchInfo(tl) {
  const a = tsPos(tl[0]), b = tsPos(tl[1]);
  return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, d: Math.hypot(b[0] - a[0], b[1] - a[1]) };
}
function tStart(touches) {
  if (touches.length >= 2) {
    clearTimeout(touchState.longTimer);
    if (selBox) { selBox = null; draw(); }
    drag = null; orbit = null; pan3d = null;
    touchState.mode = 'pinch';
    const pi = pinchInfo(touches);
    touchState.pinch = { d: pi.d || 1, cx: pi.cx, cy: pi.cy, scale: view.scale, ox: view.ox, oy: view.oy, zoom3d: view3dZoom };
    return;
  }
  touchState.mode = 'one'; touchState.moved = false; touchState.longFired = false;
  const [sx, sy] = tsPos(touches[0]);
  touchState.sx = sx; touchState.sy = sy;
  mouse.sx = sx; mouse.sy = sy;
  const [wx, wy] = s2w(sx, sy);
  mouse.wx = wx; mouse.wy = wy;
  snapPt = findSnap(wx, wy);
  if (view3d) { orbit = { sx: sx, sy: sy, az: view3dAng.az, el: view3dAng.el }; }
  else if (tool === 'pan') { drag = { sx: sx, sy: sy, ox: view.ox, oy: view.oy }; }
  else if (tool === 'select' && (gripDrag = pickGrip(wx, wy))) { pushHistory(); gripDrag.base = [gripDrag.grip.x, gripDrag.grip.y]; gripDrag.last = [gripDrag.grip.x, gripDrag.grip.y]; gripDrag.mode = 'stretch'; }
  else onClick(wx, wy);
  touchState.longTimer = setTimeout(() => {
    if (touchState.mode === 'one' && !touchState.moved) { touchState.longFired = true; finishChain(); }
  }, 550);
  draw();
}
function tMove(touches) {
  if (touchState.mode === 'pinch' && touches.length >= 2) {
    const pi = pinchInfo(touches), st = touchState.pinch;
    if (view3d) {
      view3dZoom = Math.max(0.1, Math.min(20, st.zoom3d * (pi.d / st.d)));
      render3d();
    } else {
      const k = pi.d / st.d;
      const wx0 = (st.cx - st.ox) / st.scale, wy0 = (st.oy - st.cy) / st.scale;
      view.scale = st.scale * k;
      view.ox = pi.cx - wx0 * view.scale;
      view.oy = pi.cy + wy0 * view.scale;
      draw();
    }
    return;
  }
  if (touchState.mode === 'one' && touches.length === 1) {
    const [sx, sy] = tsPos(touches[0]);
    if (Math.hypot(sx - touchState.sx, sy - touchState.sy) > 8) { touchState.moved = true; clearTimeout(touchState.longTimer); }
    mouse.sx = sx; mouse.sy = sy;
    const [wx, wy] = s2w(sx, sy);
    mouse.wx = wx; mouse.wy = wy;
    if (gripDrag) {
      const sp = findSnap(wx, wy);
      snapPt = sp;
      const q = sp || [wx, wy];
      if (gripDrag.mode === 'rotate') {
        const a1 = Math.atan2(gripDrag.last[1] - gripDrag.base[1], gripDrag.last[0] - gripDrag.base[0]);
        const a2 = Math.atan2(q[1] - gripDrag.base[1], q[0] - gripDrag.base[0]);
        rotateEntity(gripDrag.e, gripDrag.base[0], gripDrag.base[1], a2 - a1);
        gripDrag.last = q;
      } else if (gripDrag.mode === 'scale') {
        const d1 = Math.hypot(gripDrag.last[0] - gripDrag.base[0], gripDrag.last[1] - gripDrag.base[1]);
        const d2 = Math.hypot(q[0] - gripDrag.base[0], q[1] - gripDrag.base[1]);
        if (d1 > 1e-9) { scaleEntity(gripDrag.e, gripDrag.base[0], gripDrag.base[1], d2 / d1); gripDrag.last = q; }
      } else {
        gripDrag.grip.set(q[0], q[1]);
      }
      markIndexDirty();
      draw();
      return;
    }
    if (selBox) { selBox.x1 = wx; selBox.y1 = wy; }
    if (orbit) {
      view3dAng.az = orbit.az + (sx - orbit.sx) * 0.01;
      view3dAng.el = Math.max(-1.4, Math.min(1.4, orbit.el + (sy - orbit.sy) * 0.01));
      render3d();
      return;
    }
    if (drag) {
      view.ox = drag.ox + (sx - drag.sx);
      view.oy = drag.oy + (sy - drag.sy);
    }
    snapPt = findSnap(wx, wy);
    draw();
  }
}
function tEnd(touches) {
  clearTimeout(touchState.longTimer);
  if (touchState.mode === 'pinch') {
    if (touches.length === 0) { touchState.mode = null; touchState.pinch = null; }
    return;
  }
  if (touchState.mode === 'one' && touches.length === 0) {
    const prevSel = sel;
    drag = null; orbit = null; pan3d = null;
    if (gripDrag) { gripDrag = null; refreshProps(); }
    finishSelBox();
    if (!touchState.moved && !touchState.longFired && tool === 'select') {
      const now = Date.now();
      if (now - touchState.lastTap < 350) { sel = prevSel; refreshProps(); fit(); }
      touchState.lastTap = now;
    }
    touchState.mode = null;
  }
}
canvas.addEventListener('touchstart', ev => { ev.preventDefault(); tStart(ev.touches); }, { passive: false });
canvas.addEventListener('touchmove', ev => { ev.preventDefault(); tMove(ev.touches); }, { passive: false });
canvas.addEventListener('touchend', ev => { ev.preventDefault(); tEnd(ev.touches); }, { passive: false });
canvas.addEventListener('touchcancel', () => {
  clearTimeout(touchState.longTimer);
  touchState.mode = null; touchState.pinch = null;
  drag = null; orbit = null; pan3d = null;
  if (selBox) { selBox = null; draw(); }
});
canvas.addEventListener('wheel', ev => {
  ev.preventDefault();
  const [sx, sy] = evtPos(ev);
  const k = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
  if (view3d) { view3dZoom = Math.max(0.1, Math.min(20, view3dZoom * k)); render3d(); return; }
  const [wx, wy] = s2w(sx, sy);
  pushView();
  view.scale *= k;
  view.ox = sx - wx * view.scale;
  view.oy = sy + wy * view.scale;
  draw();
}, { passive: false });

window.addEventListener('keydown', ev => {
  if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
  if (gripDrag && (ev.key === 'r' || ev.key === 'R')) { gripDrag.mode = 'rotate'; toast('وضع التدوير — اسحب حول المقبض'); return; }
  if (gripDrag && (ev.key === 's' || ev.key === 'S')) { gripDrag.mode = 'scale'; toast('وضع التحجيم — اسحب بعيداً/قريباً من المقبض'); return; }
  if (ev.key === 'Escape') { gripDrag = null; pending = []; sel.clear(); setTool('select'); }
  else if (ev.key === 'F12') { ev.preventDefault(); dynOn = !dynOn; const db = document.querySelector('[data-st="dyn"]'); if (db) db.classList.toggle('active', dynOn); draw(); }
  else if (ev.key === 'F10') { ev.preventDefault(); polarOn = !polarOn; const pb = document.querySelector('[data-st="polar"]'); if (pb) pb.classList.toggle('active', polarOn); draw(); }
  else if (ev.key.toLowerCase() === 'z' && !ev.ctrlKey) setTool('zoomwin');
  else if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (sel.size) {
      pushHistory();
      doc.entities = doc.entities.filter((_, i) => !sel.has(i));
      sel.clear(); draw();
    }
  }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undo(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redo(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); saveDXF(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'o') { ev.preventDefault(); document.getElementById('btn-open').click(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'p') { ev.preventDefault(); openPlotDialog(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'a') { ev.preventDefault(); sel = new Set(doc.entities.map((_, i) => i)); refreshProps(); draw(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') {
    if (sel.size) {
      clipboard = [...sel].map(i => doc.entities[i]).filter(e => e && !e.paper).map(cloneEntity);
      toast('نُسخ ' + clipboard.length + ' عنصر (Ctrl+V للصق)');
    }
    ev.preventDefault();
  }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'v') {
    if (clipboard.length) {
      pushHistory();
      const news = [];
      clipboard.forEach(src => {
        const e = cloneEntity(src);
        translateEntity(e, 10, 10);
        news.push(e);
      });
      clipboard = news.map(cloneEntity);
      sel = new Set();
      news.forEach(e => { doc.entities.push(e); sel.add(doc.entities.length - 1); });
      markIndexDirty(); refreshProps(); draw();
      toast('لُصق ' + news.length + ' عنصر');
    }
    ev.preventDefault();
  }
  else if (ev.key === 'F8') { ev.preventDefault(); toggleOrtho(); }
  else if (ev.key === 'F7') { ev.preventDefault(); toggleGrid(); }
  else if (ev.key === 'F3') { ev.preventDefault(); toggleSnap(); }
  else if (ev.key.toLowerCase() === 'l' && !ev.ctrlKey) setTool('line');
  else if (ev.key.toLowerCase() === 'a' && !ev.ctrlKey) setTool('arc');
  else if (ev.key.toLowerCase() === 'd' && !ev.ctrlKey) setTool('circle');
  else if (ev.key.toLowerCase() === 'e' && !ev.ctrlKey) setTool('erase');
  else if (ev.key.toLowerCase() === 'm' && !ev.ctrlKey) setTool('move');
  else if (ev.key.toLowerCase() === 't' && !ev.ctrlKey) setTool('text');
  else if (ev.key.toLowerCase() === 'h' && !ev.ctrlKey) setTool('hatch');
  else if (ev.key.toLowerCase() === 'b' && !ev.ctrlKey) setTool('block');
  else if (ev.key.toLowerCase() === 'i' && !ev.ctrlKey) setTool('insert');
  else if (ev.key.toLowerCase() === 'x' && !ev.ctrlKey) setTool('explode');
  else if (ev.key.toLowerCase() === 'c' && !ev.ctrlKey) { if (tool === 'polyline' && pending.length) execCommand('c'); else setTool('circle'); }
  else if (ev.key === ' ' && tool !== 'select') { ev.preventDefault(); cmdFocus(); }
  else if (ev.key === 'Enter') cmdFocus();
});

/* ---------- zoom ---------- */
function bboxAll() {
  let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  const walk = (e, depth) => {
    switch (e.type) {
      case 'line': add(e.x1, e.y1); add(e.x2, e.y2); break;
      case 'circle': case 'arc': add(e.cx - e.r, e.cy - e.r); add(e.cx + e.r, e.cy + e.r); break;
      case 'ellipse': { const rx = Math.hypot(e.mx, e.my); add(e.cx - rx, e.cy - rx); add(e.cx + rx, e.cy + rx); break; }
      case 'polyline': e.points.forEach(p => add(p[0], p[1])); break;
      case 'text': add(e.x, e.y); add(e.x + (e.str || '').length * (e.h || 2.5) * 0.65, e.y + (e.h || 2.5)); break;
      case 'point': case 'insert': add(e.x, e.y); break;
      case 'solid': case 'face': e.pts.forEach(p => add(p[0], p[1])); break;
      case 'hatch': e.loops.forEach(lp => { lp.pts.forEach(p => add(p[0], p[1])); lp.edges.forEach(ed => { if (ed.x != null) { add(ed.x, ed.y); if (ed.x2 != null) add(ed.x2, ed.y2); } }); }); break;
      case 'xline': case 'ray': add(e.x, e.y); break;
    }
    if (e.type === 'insert' && doc.blocks[e.name] && (depth || 0) < 2) {
      const blk = doc.blocks[e.name];
      blk.entities.forEach(be => {
        const c = cloneEntity(be);
        translateEntity(c, -(blk.bx || 0), -(blk.by || 0));
        rotateEntity(c, 0, 0, e.rot || 0);
        c.px = 1;
        walk(c, (depth || 0) + 1);
      });
      add(e.x, e.y);
    }
  };
  doc.entities.forEach(e => walk(e, 0));
  if (x0 > x1) return null;
  return [x0, y0, x1, y1];
}
function bboxOf(ents) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  ents.forEach(e => {
    switch (e.type) {
      case 'line': add(e.x1, e.y1); add(e.x2, e.y2); break;
      case 'circle': case 'arc': add(e.cx - e.r, e.cy - e.r); add(e.cx + e.r, e.cy + e.r); break;
      case 'ellipse': { const rx = Math.hypot(e.mx, e.my); add(e.cx - rx, e.cy - rx); add(e.cx + rx, e.cy + rx); break; }
      case 'polyline': e.points.forEach(p => add(p[0], p[1])); break;
      case 'text': case 'point': case 'insert': add(e.x, e.y); break;
      case 'solid': case 'face': e.pts.forEach(p => add(p[0], p[1])); break;
      case 'viewport': add(e.x - e.w / 2, e.y - e.h / 2); add(e.x + e.w / 2, e.y + e.h / 2); break;
      case 'hatch': e.loops.forEach(lp => { lp.pts.forEach(p => add(p[0], p[1])); lp.edges.forEach(ed => { if (ed.x != null) add(ed.x, ed.y); if (ed.x2 != null) add(ed.x2, ed.y2); }); }); break;
    }
  });
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}
const viewStack = [];
function pushView() {
  viewStack.push({ scale: view.scale, ox: view.ox, oy: view.oy });
  if (viewStack.length > 25) viewStack.shift();
}
function zoomPrev() {
  const v = viewStack.pop();
  if (v) { view.scale = v.scale; view.ox = v.ox; view.oy = v.oy; draw(); }
}
function fit() {
  pushView();
  const b = paperMode ? bboxOf(doc.paperEntities || []) : bboxAll();
  const w = canvas.width / dpr, h = canvas.height / dpr;
  if (!b) { view = { scale: 20, ox: w / 2, oy: h / 2 }; draw(); return; }
  const bw = Math.max(b[2] - b[0], 1e-6), bh = Math.max(b[3] - b[1], 1e-6);
  view.scale = Math.min(w / bw, h / bh) * 0.85;
  view.ox = w / 2 - (b[0] + b[2]) / 2 * view.scale;
  view.oy = h / 2 + (b[1] + b[3]) / 2 * view.scale;
  draw();
}
function zoomK(k) {
  pushView();
  const w = canvas.width / dpr, h = canvas.height / dpr;
  const [wx, wy] = s2w(w / 2, h / 2);
  view.scale *= k;
  view.ox = w / 2 - wx * view.scale;
  view.oy = h / 2 + wy * view.scale;
  draw();
}

/* ---------- toggles ---------- */
function toggleOrtho() { ortho = !ortho; markToggle('btn-ortho', ortho); draw(); }
function toggleGrid() { gridOn = !gridOn; markToggle('btn-grid', gridOn); draw(); }
function toggleSnap() { snapOn = !snapOn; markToggle('btn-snap', snapOn); draw(); }
function markToggle(id, on) { const b = document.getElementById(id); if (b) b.classList.toggle('active', on); }

/* ---------- layers panel ---------- */
function refreshLayers() {
  layersEl.innerHTML = '';
  Object.keys(doc.layers).forEach(name => {
    const l = doc.layers[name];
    const row = document.createElement('div');
    row.className = 'layer-row' + (name === activeLayer ? ' active' : '');
    const eye = document.createElement('button');
    eye.textContent = l.visible === false ? '✕' : '✓';
    eye.title = 'إظهار/إخفاء';
    eye.onclick = ev => { ev.stopPropagation(); pushHistory(); l.visible = l.visible === false; refreshLayers(); draw(); };
    const sw = document.createElement('button');
    sw.className = 'swatch';
    sw.style.background = DXF.aciToHex(l.color) || '#e8e8e8';
    sw.title = 'تغيير اللون';
    sw.onclick = ev => {
      ev.stopPropagation();
      pushHistory();
      const i = PALETTE.indexOf(l.color);
      l.color = PALETTE[(i + 1) % PALETTE.length];
      refreshLayers(); draw();
    };
    const nm = document.createElement('span');
    nm.className = 'lname';
    nm.textContent = name;
    nm.ondblclick = ev => {
      ev.stopPropagation();
      const nn = prompt('اسم الطبقة:', name);
      if (nn && nn !== name && !doc.layers[nn]) {
        pushHistory();
        doc.layers[nn] = { name: nn, color: l.color, visible: l.visible };
        delete doc.layers[name];
        doc.entities.forEach(e => { if (e.layer === name) e.layer = nn; });
        if (activeLayer === name) activeLayer = nn;
        refreshLayers(); draw();
      }
    };
    row.appendChild(eye); row.appendChild(sw); row.appendChild(nm);
    /* per-layer linetype */
    const lt = document.createElement('select');
    lt.className = 'llt';
    LT_NAMES.forEach(n => {
      const o = document.createElement('option');
      o.value = n; o.textContent = n;
      if ((l.linetype || 'CONTINUOUS') === n) o.selected = true;
      lt.appendChild(o);
    });
    lt.onclick = ev => ev.stopPropagation();
    lt.addEventListener('change', () => {
      pushHistory();
      if (lt.value === 'CONTINUOUS') delete l.linetype; else l.linetype = lt.value;
      draw();
    });
    row.appendChild(lt);
    /* per-layer lineweight */
    const lw = document.createElement('select');
    lw.className = 'llw';
    [{ v: null, t: 'افتراضي' }, { v: 13, t: '0.13' }, { v: 25, t: '0.25' }, { v: 35, t: '0.35' }, { v: 50, t: '0.50' }, { v: 70, t: '0.70' }, { v: 100, t: '1.00' }].forEach(w => {
      const o = document.createElement('option');
      o.value = w.v == null ? '' : w.v; o.textContent = w.t;
      if ((l.linewt == null ? '' : String(l.linewt)) === o.value) o.selected = true;
      lw.appendChild(o);
    });
    lw.onclick = ev => ev.stopPropagation();
    lw.addEventListener('change', () => {
      pushHistory();
      if (lw.value === '') delete l.linewt; else l.linewt = parseInt(lw.value);
      draw();
    });
    row.appendChild(lw);
    row.onclick = () => { activeLayer = name; refreshLayers(); };
    layersEl.appendChild(row);
  });
  /* tool palette: block library */
  const bnames = Object.keys(doc.blocks).filter(n => n.charAt(0) !== '*');
  if (bnames.length) {
    const hd = document.createElement('div');
    hd.style.cssText = 'padding:5px 6px;font-size:11px;color:#8ab4ff;border-top:1px solid #343a47;margin-top:4px';
    hd.textContent = 'لوحة البلوكات (انقر للإدراج)';
    layersEl.appendChild(hd);
    bnames.forEach(bn => {
      const row = document.createElement('div');
      row.className = 'layer-row';
      const nmEl = document.createElement('span');
      nmEl.className = 'lname';
      const nIns = doc.entities.filter(e => e.type === 'insert' && e.name === bn).length;
      nmEl.textContent = bn + (nIns ? ' (' + nIns + ')' : '');
      nmEl.title = 'انقر للإدراج';
      row.appendChild(nmEl);
      row.onclick = () => { insertBlock = bn; setTool('insert'); toast('انقر لإدراج البلوك: ' + bn); };
      const rn = document.createElement('button');
      rn.textContent = 'تسمية';
      rn.title = 'إعادة تسمية البلوك';
      rn.onclick = ev => {
        ev.stopPropagation();
        const nn = prompt('الاسم الجديد للبلوك:', bn);
        if (!nn || nn === bn) return;
        if (doc.blocks[nn]) { toast('يوجد بلوك بهذا الاسم'); return; }
        pushHistory();
        doc.blocks[nn] = doc.blocks[bn];
        doc.blocks[nn].name = nn;
        delete doc.blocks[bn];
        doc.entities.forEach(e => { if (e.type === 'insert' && e.name === bn) e.name = nn; });
        if (insertBlock === bn) insertBlock = nn;
        refreshLayers(); refreshProps(); draw();
        toast('أُعيدت التسمية إلى: ' + nn);
      };
      const dl = document.createElement('button');
      dl.textContent = 'حذف';
      dl.title = 'حذف البلوك وإدراجاته';
      dl.onclick = ev => {
        ev.stopPropagation();
        if (!confirm('حذف البلوك "' + bn + '" وكل إدراجاته؟')) return;
        pushHistory();
        delete doc.blocks[bn];
        doc.entities = doc.entities.filter(e => !(e.type === 'insert' && e.name === bn));
        sel = new Set();
        if (insertBlock === bn) insertBlock = null;
        markIndexDirty(); refreshLayers(); refreshProps(); draw();
      };
      row.appendChild(rn); row.appendChild(dl);
      layersEl.appendChild(row);
    });
  }
  /* xrefs */
  const xrs = doc.xrefs || {};
  Object.keys(xrs).forEach(nm => {
    const row = document.createElement('div');
    row.className = 'layer-row';
    const nmEl = document.createElement('span');
    nmEl.className = 'lname';
    nmEl.textContent = 'مرفق: ' + nm;
    nmEl.style.color = '#8ab4ff';
    const bb = document.createElement('button');
    bb.textContent = 'دمج';
    bb.title = 'تحويل المرجع إلى بلوك داخلي';
    bb.onclick = ev => { ev.stopPropagation(); bindXref(nm); };
    const dd = document.createElement('button');
    dd.textContent = 'إزالة';
    dd.onclick = ev => { ev.stopPropagation(); detachXref(nm); };
    row.appendChild(nmEl); row.appendChild(bb); row.appendChild(dd);
    layersEl.appendChild(row);
  });
  const add = document.createElement('button');
  add.id = 'add-layer';
  add.textContent = '+ طبقة جديدة';
  add.onclick = () => {
    const nn = prompt('اسم الطبقة الجديدة:', 'طبقة' + (Object.keys(doc.layers).length));
    if (nn && !doc.layers[nn]) {
      pushHistory();
      doc.layers[nn] = { name: nn, color: PALETTE[Object.keys(doc.layers).length % PALETTE.length], visible: true };
      activeLayer = nn;
      refreshLayers();
    }
  };
  layersEl.appendChild(add);
}

/* ---------- status / toast ---------- */
function updateStatus() {
  const sk = Object.keys(doc.skipped || {});
  statusTextEl.textContent =
    'X: ' + mouse.wx.toFixed(3) + '   Y: ' + mouse.wy.toFixed(3) +
    '   |   عناصر: ' + doc.entities.length + (sel.size ? ' (محدد: ' + sel.size + ')' : '') +
    '   |   طبقة: ' + activeLayer +
    '   |   ' + (HINTS[tool] || '');
}
let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.display = 'none'; }, 6000);
}

/* ---------- files ---------- */
function download(name, content, mime) {
  const blob = new Blob([content], { type: mime || 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function saveDXF() {
  download('rezzig-cad.dxf', DXF.write(doc), 'application/dxf');
  toast('تم حفظ الملف rezzig-cad.dxf');
  if (doc.xrefs && Object.keys(doc.xrefs).length) toast('ملاحظة: المرفقات الخارجية لا تُحفظ في DXF — ادمجها أولاً');
}
async function saveDWG() {
  if (window.electronAPI && window.electronAPI.saveDwg) {
    try {
      let ver = prompt('إصدار DWG للتصدير (2000 أو 2004 أو 2007 أو 2010 أو 2013 أو 2018):', '2000');
      if (ver == null) return;
      ver = 'r' + (ver.replace(/[^0-9]/g, '') || '2000');
      if (['r2000', 'r2004', 'r2007', 'r2010', 'r2013', 'r2018'].indexOf(ver) < 0) { toast('إصدار غير مدعوم: ' + ver); return; }
      const flat = DXF.flatten(doc);
      const res = await window.electronAPI.saveDwg(DXF.write(flat), ver);
      if (res && res.ok) toast('تم تصدير DWG: ' + res.path);
      else if (res && res.error) toast('تصدير DWG: ' + res.error);
    } catch (e) { toast('تصدير DWG فشل: ' + e.message); }
  } else {
    toast('تصدير DWG متوفّر في نسخة ويندوز المكتبية فقط (إصدار R2000). استخدم حفظ DXF هنا.');
  }
}
function saveProject() {
  download('rezzig-cad-project.json', JSON.stringify({ entities: doc.entities, layers: doc.layers, blocks: doc.blocks, header: doc.header, paperEntities: doc.paperEntities || [], layouts: layouts(), linetypes: doc.linetypes || {}, xrefs: doc.xrefs || {} }), 'application/json');
  toast('تم حفظ المشروع');
}
function loadText(txt) {
  markIndexDirty();
  try {
    if (/^\s*[\{\[]/.test(txt)) {
      const o = JSON.parse(txt);
      pushHistory();
      doc.entities = o.entities || [];
      doc.layers = o.layers || { '0': { name: '0', color: 7, visible: true } };
      doc.blocks = o.blocks || {};
      doc.skipped = {}; doc.paper = 0;
      doc.xrefs = o.xrefs || {};
      doc.paperEntities = o.paperEntities || [];
      doc.linetypes = o.linetypes || {};
      doc.xrefs = o.xrefs || {};
      doc.layouts = o.layouts || null;
      doc.header = o.header || { insunits: 4 };
    } else {
      const nd = DXF.parse(txt);
      pushHistory();
      doc.entities = nd.entities;
      doc.layers = Object.keys(nd.layers).length ? nd.layers : { '0': { name: '0', color: 7, visible: true } };
      doc.blocks = nd.blocks || {};
      doc.skipped = nd.skipped || {};
      doc.paper = nd.paper || 0;
      doc.paperEntities = nd.paperEntities || [];
      doc.linetypes = nd.linetypes || {};
      doc.header = nd.header || { insunits: 4 };
      /* drop degenerate giant entities (converter artifacts) that would blow up the view */
      const bb0 = bboxOf(doc.entities.filter(e => e.type !== 'text'));
      if (bb0) {
        const d2 = Math.hypot(bb0[2] - bb0[0], bb0[3] - bb0[1]) || 1;
        let dropped = 0;
        doc.entities = doc.entities.filter(e => {
          if (e.type === 'text' && (e.h || 0) > d2 * 2) { dropped++; return false; }
          if ((e.type === 'solid' || e.type === 'face')) {
            const mx = Math.max.apply(null, e.pts.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1]))));
            if (mx > (Math.max(Math.abs(bb0[0]), Math.abs(bb0[2]), Math.abs(bb0[1]), Math.abs(bb0[3])) + d2) * 10) { dropped++; return false; }
          }
          return true;
        });
        if (dropped) doc.skipped['توليفة تالفة'] = (doc.skipped['توليفة تالفة'] || 0) + dropped;
      }
      const sk = Object.keys(doc.skipped);
      let msg = 'تم فتح ' + doc.entities.length + ' عنصر';
      if (sk.length) msg += ' — تم تخطي: ' + sk.map(k => k + ' ×' + doc.skipped[k]).join('، ');
      if (doc.paper) msg += ' — ' + doc.paper + ' عنصر في مساحة الورق لم يتم استيراده';
      toast(msg);
    }
    sel.clear();
    if (!doc.layers[activeLayer]) activeLayer = Object.keys(doc.layers)[0];
    refreshLayers();
    fit();
    return true;
  } catch (err) {
    toast('تعذر فتح الملف: ' + err.message);
    return false;
  }
}
function openFile(file) {
  const reader = new FileReader();
  reader.onload = () => loadText(reader.result);
  reader.readAsText(file);
}
document.getElementById('file-input').addEventListener('change', ev => {
  if (ev.target.files && ev.target.files[0]) openFile(ev.target.files[0]);
  ev.target.value = '';
});
canvas.addEventListener('dragover', ev => ev.preventDefault());
canvas.addEventListener('drop', ev => {
  ev.preventDefault();
  if (ev.dataTransfer.files && ev.dataTransfer.files[0]) openFile(ev.dataTransfer.files[0]);
});

/* ---------- demo drawing ---------- */
function demo() {
  pushHistory();
  doc = newDoc();
  doc.layers['جدران'] = { name: 'جدران', color: 7, visible: true };
  doc.layers['أبواب'] = { name: 'أبواب', color: 3, visible: true };
  doc.layers['أثاث'] = { name: 'أثاث', color: 4, visible: true };
  doc.layers['نصوص'] = { name: 'نصوص', color: 2, visible: true };
  const E = doc.entities;
  E.push({ type: 'polyline', layer: 'جدران', closed: true, points: [[0, 0], [12, 0], [12, 8], [0, 8]], bulges: [0, 0, 0, 0] });
  E.push({ type: 'line', layer: 'جدران', x1: 6, y1: 0, x2: 6, y2: 5 });
  E.push({ type: 'polyline', layer: 'جدران', closed: false, points: [[0, 8], [0, 10], [12, 10], [12, 8]], bulges: [0, 0, 0] });
  E.push({ type: 'arc', layer: 'أبواب', cx: 3, cy: 0, r: 1.2, a0: 0, a1: Math.PI / 2 });
  E.push({ type: 'line', layer: 'أبواب', x1: 3, y1: 0, x2: 4.2, y2: 0 });
  E.push({ type: 'line', layer: 'أبواب', x1: 3, y1: 0, x2: 3, y2: 1.2 });
  E.push({ type: 'arc', layer: 'أبواب', cx: 6, cy: 2.5, r: 0.9, a0: Math.PI / 2, a1: Math.PI });
  E.push({ type: 'line', layer: 'أبواب', x1: 6, y1: 2.5, x2: 6, y2: 3.4 });
  E.push({ type: 'circle', layer: 'أثاث', cx: 9, cy: 4, r: 1.1 });
  E.push({ type: 'polyline', layer: 'أثاث', closed: true, points: [[7.9, 3], [10.1, 3], [10.1, 5], [7.9, 5]], bulges: [0.3, 0.3, 0.3, 0.3] });
  E.push({ type: 'polyline', layer: 'أثاث', closed: true, points: [[1, 5.5], [4, 5.5], [4, 7.5], [1, 7.5]], bulges: [0, 0, 0, 0] });
  E.push({ type: 'line', layer: 'أثاث', x1: 1, y1: 6.5, x2: 4, y2: 6.5 });
  E.push({ type: 'ellipse', layer: 'أثاث', cx: 2.5, cy: 1.5, mx: 1.2, my: 0, ratio: 0.55, a0: 0, a1: Math.PI * 2 });
  E.push({ type: 'text', layer: 'نصوص', x: 6.5, y: 9.2, h: 0.55, str: 'RezzigCAD — مخطط تجريبي', rot: 0 });
  E.push({ type: 'text', layer: 'نصوص', x: 7.5, y: 4.1, h: 0.4, str: 'طاولة', rot: 0 });
  E.push({ type: 'text', layer: 'نصوص', x: 1.6, y: 6.9, h: 0.4, str: 'مكتب', rot: 0 });
  E.push({ type: 'text', layer: 'نصوص', x: 1.7, y: 1.3, h: 0.4, str: 'مغسلة', rot: 0 });
  doc.blocks['كرسي'] = { name: 'كرسي', bx: 0, by: 0, entities: [
    { type: 'polyline', layer: 'أثاث', closed: true, points: [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]], bulges: [0, 0, 0, 0] },
    { type: 'arc', layer: 'أثاث', cx: 0, cy: 0, r: 0.25, a0: 0, a1: Math.PI * 2 }
  ] };
  E.push({ type: 'insert', layer: 'أثاث', name: 'كرسي', x: 9, y: 2.3, sx: 1, sy: 1, rot: 0 });
  E.push({ type: 'insert', layer: 'أثاث', name: 'كرسي', x: 9, y: 5.7, sx: 1, sy: 1, rot: Math.PI });
  E.push({ type: 'insert', layer: 'أثاث', name: 'كرسي', x: 7.3, y: 4, sx: 1, sy: 1, rot: Math.PI / 2 });
  E.push({ type: 'insert', layer: 'أثاث', name: 'كرسي', x: 10.7, y: 4, sx: 1, sy: 1, rot: -Math.PI / 2 });
  sel.clear();
  activeLayer = 'جدران';
  refreshLayers();
  fit();
}

/* ---------- command line ---------- */
const cmdEl = document.getElementById('cmd');
const cmdlogEl = document.getElementById('cmdlog');
function cmdFocus() { cmdEl.focus(); }
function cmdLog(s) {
  cmdlogEl.textContent = (cmdlogEl.textContent + '\n' + s).split('\n').slice(-3).join('\n');
  cmdlogEl.scrollTop = cmdlogEl.scrollHeight;
}
const COMMANDS = {
  'join': 'join', 'j': 'join', 'دمج': 'join',
  'revolve': 'revolve', 'rev': 'revolve', 'استدارة': 'revolve',
  'box': 'box', 'صندوق': 'box',
  'union': 'union', 'اتحاد': 'union',
  'subtract': 'subtract', 'طرح': 'subtract',
  'intersect': 'intersect', 'تقاطع': 'intersect',
  'cylinder': 'cylinder', 'أسطوانة': 'cylinder',
  'sphere': 'sphere', 'كرة': 'sphere',
  'cone': 'cone', 'مخروط': 'cone',
  'torus': 'torus', 'طارة': 'torus',
  'stretch': 'stretch', 's': 'stretch', 'مط': 'stretch',
  'align': 'align', 'al': 'align', 'محاذاة': 'align',
  'zoomwin': 'zoomwin', 'zw': 'zoomwin', 'زووم': 'zoomwin',
  'list': 'list', 'li': 'list', 'قائمة': 'list',
  'break': 'breakat', 'br': 'breakat', 'كسر': 'breakat',
  'pedit': 'peditclose', 'pe': 'peditclose', 'تحرير': 'peditclose',
  'divide': 'divide', 'div': 'divide', 'تقسيم': 'divide',
  'measure': 'measure', 'me': 'measure', 'قياس على': 'measure',
  'lengthen': 'lengthen', 'len': 'lengthen', 'إطالة': 'lengthen',
  'line': 'line', 'l': 'line', 'خط': 'line',
  'polyline': 'polyline', 'pl': 'polyline', 'متعدد': 'polyline',
  'rect': 'rect', 'مستطيل': 'rect',
  'circle': 'circle', 'c': 'circle', 'دائرة': 'circle',
  'arc': 'arc', 'a': 'arc', 'قوس': 'arc',
  'text': 'text', 't': 'text', 'نص': 'text',
  'mtext': 'mtext', 'mt': 'mtext', 'نصم': 'mtext',
  'move': 'move', 'm': 'move', 'تحريك': 'move',
  'copy': 'copy', 'co': 'copy', 'نسخ': 'copy',
  'rotate': 'rotate', 'ro': 'rotate', 'تدوير': 'rotate',
  'mirror': 'mirror', 'mi': 'mirror', 'انعكاس': 'mirror',
  'xline': 'xline', 'xl': 'xline', 'خطإنشاء': 'xline',
  'ray': 'ray', 'شعاع': 'ray',
  'scale': 'scale', 'sc': 'scale', 'تحجيم': 'scale',
  'array': 'array', 'ar': 'array', 'مصفوفة': 'array',
  'offset': 'offset', 'o': 'offset', 'إزاحة': 'offset',
  'fillet': 'fillet', 'f': 'fillet', 'تقويس': 'fillet',
  'chamfer': 'chamfer', 'cha': 'chamfer', 'شطبة': 'chamfer',
  'trim': 'trim', 'tr': 'trim', 'قص': 'trim',
  'extend': 'extend', 'ex': 'extend', 'تمديد': 'extend',
  'erase': 'erase', 'e': 'erase', 'حذف': 'erase',
  'block': 'block', 'b': 'block', 'بلوك': 'block',
  'insert': 'insert', 'i': 'insert', 'إدراج': 'insert',
  'dim': 'dim', 'بعد': 'dim', 'بُعد': 'dim',
  'dimrad': 'dimrad', 'نصف': 'dimrad',
  'hatch': 'hatch', 'h': 'hatch', 'هاشور': 'hatch',
  'extrude': 'extrude', 'بثق': 'extrude',
  'ellipse': 'ellipse', 'el': 'ellipse', 'ناقص': 'ellipse',
  'polygon': 'polygon', 'pol': 'polygon', 'مضلع': 'polygon',
  'point': 'point', 'po': 'point', 'نقطة': 'point',
  'matchprop': 'matchprop', 'ma': 'matchprop', 'مطابقة': 'matchprop',
  'explode': 'explode', 'x': 'explode', 'تفجير': 'explode',
  'dist': 'dist', 'مسافة': 'dist',
  'id': 'id', 'إحداثيات': 'id',
  'area': 'area', 'مساحة': 'area',
  'pan': 'pan', 'p': 'pan'
};
function execCommand(txt) {
  const raw = txt.trim();
  if (!raw) return;
  cmdLog('> ' + raw);
  const low = raw.toLowerCase();
  /* numeric input for pending scale/offset/fillet/array */
  if (tool === 'offset' && offsetDist == null) {
    const v = parseFloat(raw);
    if (v > 0) { offsetDist = v; toast('مسافة الإزاحة: ' + v + ' — انقر العنصر ثم الجهة'); } else toast('أدخل رقماً موجباً');
    return;
  }
  if (tool === 'fillet' && filletR == null) {
    const m2 = raw.match(/^r\s*=\s*(.+)$/i);
    const v = parseFloat(m2 ? m2[1] : raw);
    if (v > 0) { filletR = v; toast('نصف قطر التقويس: ' + v + ' — انقر خطين'); } else toast('أدخل رقماً موجباً');
    return;
  }
  if (tool === 'chamfer' && chamferD == null) {
    const m2 = raw.match(/^d\s*=\s*(.+)$/i);
    const parts = (m2 ? m2[1] : raw).split(/[,،\s]+/).filter(Boolean).map(parseFloat);
    if (parts.length >= 1 && parts.every(v => isFinite(v) && v >= 0)) {
      chamferD = parts.length >= 2 ? [parts[0], parts[1]] : [parts[0], parts[0]];
      toast('مسافة الشطبة: ' + chamferD[0] + (chamferD[1] !== chamferD[0] ? ',' + chamferD[1] : '') + ' — انقر خطين');
    } else toast('أدخل مسافة موجبة (مثال: D=2 أو D=2,3)');
    return;
  }
  if (tool === 'scale' && pending.length === 1) {
    const v = parseFloat(raw);
    if (v > 0) {
      pushHistory();
      sel.forEach(i => scaleEntity(doc.entities[i], pending[0][0], pending[0][1], v));
      pending = [];
      refreshProps();
      draw();
    } else toast('أدخل معاملاً موجباً');
    return;
  }
  if (tool === 'array' && sel.size) {
    const parts = raw.split(/[,،\s]+/).filter(Boolean);
    if (parts.length >= 4 && parts.every(x => !isNaN(parseFloat(x)))) {
      if (arraySelected(parseInt(parts[0]) || 1, parseInt(parts[1]) || 1, parseFloat(parts[2]) || 0, parseFloat(parts[3]) || 0, false)) {
        pending = []; setTool('select'); draw();
      }
      return;
    }
    if (parts.length === 2 && parts.every(x => !isNaN(parseFloat(x))) && pending.length) {
      if (arraySelected(0, 0, 0, 0, true, parseInt(parts[0]) || 2, (parseFloat(parts[1]) || 360) * Math.PI / 180)) {
        pending = []; setTool('select'); draw();
      }
      return;
    }
    toast('أدخل: صفوف,أعمدة,إزاحةX,إزاحةY — أو (بعد نقر المركز): عدد,زاوية');
    return;
  }
  if (tool === 'polyline' && (low === 'c' || raw === 'إغلاق')) {
    if (pending.length >= 3) {
      pushHistory();
      doc.entities.push({ type: 'polyline', layer: activeLayer, points: pending.map(p => p), bulges: pending.map(() => 0), closed: true });
    }
    pending = [];
    draw();
    return;
  }
  /* point entry */
  const relMatch = raw.match(/^@?(-?[\d.]+)[,،](-?[\d.]+)$/);
  const polMatch = raw.match(/^@(-?[\d.]+)<(-?[\d.]+)$/);
  const numMatch = raw.match(/^-?[\d.]+$/);
  const toolsWithPoints = ['line', 'polyline', 'rect', 'circle', 'arc', 'move', 'copy', 'rotate', 'mirror', 'offset', 'trim', 'extend', 'fillet', 'chamfer', 'insert', 'block', 'text', 'mtext', 'array', 'select', 'scale', 'extrude', 'matchprop', 'ellipse', 'polygon', 'point', 'explode', 'xline', 'ray', 'id'];
  if (toolsWithPoints.indexOf(tool) >= 0) {
    if (relMatch && raw.charAt(0) !== '@') { doClick([parseFloat(relMatch[1]), parseFloat(relMatch[2])]); lastPoint = [parseFloat(relMatch[1]), parseFloat(relMatch[2])]; return; }
    if (relMatch && raw.charAt(0) === '@' && lastPoint) { const p = [lastPoint[0] + parseFloat(relMatch[1]), lastPoint[1] + parseFloat(relMatch[2])]; doClick(p); lastPoint = p; return; }
    if (polMatch && lastPoint) {
      const d = parseFloat(polMatch[1]), a = parseFloat(polMatch[2]) * Math.PI / 180;
      const p = [lastPoint[0] + d * Math.cos(a), lastPoint[1] + d * Math.sin(a)];
      doClick(p); lastPoint = p; return;
    }
    if (numMatch && pending.length) {
      const lp = pending[pending.length - 1];
      const d = parseFloat(raw);
      const dx = mouse.wx - lp[0], dy = mouse.wy - lp[1];
      const L = Math.hypot(dx, dy) || 1;
      const p = [lp[0] + dx / L * d, lp[1] + dy / L * d];
      doClick(p); lastPoint = p; return;
    }
  }
  if (low === 'find' || raw === 'بحث') {
    const f = prompt('ابحث عن:');
    if (f) {
      const r = prompt('استبدل بـ:', '');
      let n = 0;
      doc.entities.forEach(e => {
        if (e.type === 'text' && e.str && e.str.indexOf(f) >= 0) { if (!n) pushHistory(); e.str = e.str.split(f).join(r == null ? '' : r); n++; }
        if (e.attribs) e.attribs.forEach(a => { if (a.str && a.str.indexOf(f) >= 0) { if (!n) pushHistory(); a.str = a.str.split(f).join(r == null ? '' : r); n++; } });
      });
      toast('تم الاستبدال في ' + n + ' عنصر');
      draw();
    }
    return;
  }
  if (low === 'qselect' || raw === 'تحديد سريع') {
    const ty = prompt('النوع (الكل، خط، متعدد، دائرة، قوس، نص، بلوك، نقطة):', 'الكل');
    if (ty != null) {
      const lay = prompt('الطبقة (فارغ = الكل):', '');
      const map = { 'خط': 'line', 'متعدد': 'polyline', 'دائرة': 'circle', 'قوس': 'arc', 'نص': 'text', 'بلوك': 'insert', 'نقطة': 'point' };
      sel.clear();
      doc.entities.forEach((e, i) => {
        if (!isVisible(e)) return;
        if (ty !== 'الكل' && map[ty] && e.type !== map[ty]) return;
        if (lay && e.layer !== lay) return;
        sel.add(i);
      });
      refreshProps(); draw();
      toast('تم تحديد ' + sel.size + ' عنصر');
    }
    return;
  }
  if (low === 'wblock' || raw === 'حفظ بلوك') {
    if (!sel.size) { toast('حدد عناصر أولاً (WBLOCK)'); return; }
    const sub = { layers: doc.layers, blocks: doc.blocks, header: doc.header, entities: [...sel].map(i => doc.entities[i]).filter(e => e && !e.paper), paperEntities: [] };
    if (!sub.entities.length) { toast('لا توجد عناصر قابلة للتصدير'); return; }
    download('block-export.dxf', DXF.write(sub), 'application/dxf');
    toast('تم تصدير ' + sub.entities.length + ' عنصر إلى block-export.dxf');
    return;
  }
  if (low === 'zp' || raw === 'سابق') { zoomPrev(); return; }
  if (low === '3dtop') { view3d = true; markToggle('btn-3d', true); view3dAng = { az: 0, el: 1.45 }; render3d(); return; }
  if (low === '3dfront') { view3d = true; markToggle('btn-3d', true); view3dAng = { az: 0, el: 0 }; render3d(); return; }
  if (low === '3dright') { view3d = true; markToggle('btn-3d', true); view3dAng = { az: Math.PI / 2, el: 0 }; render3d(); return; }
  if (low === '3diso') { view3d = true; markToggle('btn-3d', true); view3dAng = { az: -Math.PI / 4, el: Math.atan(1 / Math.sqrt(2)) }; render3d(); return; }
  if (COMMANDS[low]) { setTool(COMMANDS[low]); return; }
  if (low === 'undo' || low === 'u' || raw === 'تراجع') { undo(); return; }
  if (low === 'redo' || raw === 'إعادة') { redo(); return; }
  if (low === 'units' || raw === 'وحدات') {
    const u = prompt('وحدة الرسم (4=مم، 5=سم، 6=م، 1=إنش، 2=قدم):', (doc.header && doc.header.insunits != null ? doc.header.insunits : 4));
    const uv = parseInt(u);
    if ([1, 2, 4, 5, 6].indexOf(uv) >= 0) {
      pushHistory();
      doc.header = doc.header || {};
      doc.header.insunits = uv;
      toast('الوحدة: ' + ({ 1: 'إنش', 2: 'قدم', 4: 'مم', 5: 'سم', 6: 'م' })[uv]);
    }
    return;
  }
  if (low === 'ddim' || raw === 'نمط أبعاد') {
    const DS = dimStyle();
    const h = parseFloat(prompt('ارتفاع نص البعد:', DS.h));
    if (h > 0) { pushHistory(); DS.h = h; textH = h; thInput.value = h; }
    const asz = parseFloat(prompt('حجم السهم:', DS.asz));
    if (asz > 0) { pushHistory(); DS.asz = asz; }
    const dec = parseInt(prompt('عدد الكسور العشرية:', DS.dec));
    if (dec >= 0 && dec <= 8) { pushHistory(); DS.dec = dec; }
    toast('نمط الأبعاد: ارتفاع ' + DS.h + '، سهم ' + DS.asz + '، كسور ' + DS.dec);
    return;
  }
  if (low === 'style' || raw === 'نمط نص') {
    const TS = textStyle();
    const f = prompt('الخط (Tahoma أو Arial):', TS.font);
    if (f) { pushHistory(); TS.font = f; }
    const h2 = parseFloat(prompt('الارتفاع الافتراضي:', TS.h));
    if (h2 > 0) { pushHistory(); TS.h = h2; textH = h2; thInput.value = h2; }
    toast('نمط النص: ' + TS.font + ' بارتفاع ' + TS.h);
    return;
  }
  if (low === 'purge' || raw === 'تنظيف') {
    pushHistory();
    const usedBlocks = new Set();
    doc.entities.forEach(e => { if (e.type === 'insert') usedBlocks.add(e.name); });
    const usedLayers = new Set(['0']);
    doc.entities.forEach(e => usedLayers.add(e.layer || '0'));
    let nb = 0, nl = 0;
    Object.keys(doc.blocks).forEach(n => { if (!usedBlocks.has(n)) { delete doc.blocks[n]; nb++; } });
    Object.keys(doc.layers).forEach(n => { if (!usedLayers.has(n)) { delete doc.layers[n]; nl++; } });
    if (!doc.layers[activeLayer]) activeLayer = '0';
    refreshLayers(); draw();
    cmdLog('PURGE: أزيل ' + nb + ' بلوك، ' + nl + ' طبقة');
    toast('تنظيف: أزيل ' + nb + ' بلوك و ' + nl + ' طبقة غير مستخدمة');
    return;
  }
  if (low === 'zoom' || low === 'z') { setTool('pan'); return; }
  if (low === 'fit' || raw === 'ملاءمة') { fit(); return; }
  if (low === 'save' || raw === 'حفظ') { saveDXF(); return; }
  toast('أمر غير معروف: ' + raw);
}
cmdEl.addEventListener('keydown', ev => {
  if (ev.key === 'Enter') { execCommand(cmdEl.value); cmdEl.value = ''; }
  ev.stopPropagation();
});

/* ---------- properties panel ---------- */
const propsEl = document.getElementById('props');
const PROP_FIELDS = {
  line: [['x1', 'x1'], ['y1', 'y1'], ['x2', 'x2'], ['y2', 'y2']],
  circle: [['cx', 'مركز x'], ['cy', 'مركز y'], ['r', 'نصف القطر']],
  arc: [['cx', 'مركز x'], ['cy', 'مركز y'], ['r', 'نصف القطر']],
  ellipse: [['cx', 'مركز x'], ['cy', 'مركز y'], ['mx', 'محور x'], ['my', 'محور y'], ['ratio', 'نسبة']],
  text: [['x', 'x'], ['y', 'y'], ['h', 'ارتفاع'], ['str', 'النص', 'text']],
  point: [['x', 'x'], ['y', 'y']],
  insert: [['x', 'x'], ['y', 'y'], ['sx', 'مقياس x'], ['sy', 'مقياس y']],
  xline: [['x', 'x'], ['y', 'y'], ['dx', 'اتجاه x'], ['dy', 'اتجاه y']],
  ray: [['x', 'x'], ['y', 'y'], ['dx', 'اتجاه x'], ['dy', 'اتجاه y']]
};
const TYPE_NAMES = { line: 'خط', circle: 'دائرة', arc: 'قوس', ellipse: 'قطع ناقص', polyline: 'خط متعدد', text: 'نص', point: 'نقطة', solid: 'مصمت', face: 'وجه 3D', insert: 'بلوك', hatch: 'هاشور', xline: 'خط إنشاء', ray: 'شعاع', viewport: 'إطار عرض' };
function refreshProps() {
  if (view3d) gl3dDirty = true;
  if (!propsEl) return;
  propsEl.innerHTML = '';
  if (sel.size !== 1) {
    propsEl.innerHTML = '<div style="padding:6px;font-size:12px;color:#678">' + (sel.size ? sel.size + ' عناصر محددة' : 'حدد عنصراً واحداً لعرض خصائصه') + '</div>';
    return;
  }
  const idx = [...sel][0];
  const e = doc.entities[idx];
  if (!e) return;
  const head = document.createElement('div');
  head.className = 'ptype';
  head.textContent = (TYPE_NAMES[e.type] || e.type) + (e.type === 'insert' ? ': ' + e.name : '');
  propsEl.appendChild(head);
  const mkRow = (label, input) => {
    const row = document.createElement('div');
    row.className = 'prow';
    const lb = document.createElement('label');
    lb.textContent = label;
    row.appendChild(lb);
    row.appendChild(input);
    propsEl.appendChild(row);
  };
  const mkInput = (val, isText) => {
    const inp = document.createElement('input');
    inp.type = isText ? 'text' : 'number';
    if (!isText) inp.step = 'any';
    inp.value = val;
    return inp;
  };
  /* layer */
  const lsel = document.createElement('select');
  Object.keys(doc.layers).forEach(n => {
    const o = document.createElement('option');
    o.value = n; o.textContent = n;
    if (n === e.layer) o.selected = true;
    lsel.appendChild(o);
  });
  lsel.addEventListener('change', () => { pushHistory(); e.layer = lsel.value; draw(); });
  mkRow('طبقة', lsel);
  /* color */
  const csel = document.createElement('select');
  const copt0 = document.createElement('option');
  copt0.value = ''; copt0.textContent = 'حسب الطبقة';
  csel.appendChild(copt0);
  PALETTE.forEach(c => {
    const o = document.createElement('option');
    o.value = c; o.textContent = 'لون ' + c;
    if (e.color === c) o.selected = true;
    csel.appendChild(o);
  });
  csel.addEventListener('change', () => { pushHistory(); if (csel.value === '') delete e.color; else e.color = parseInt(csel.value); draw(); });
  mkRow('لون', csel);
  /* linetype */
  const tsel = document.createElement('select');
  const topt0 = document.createElement('option');
  topt0.value = ''; topt0.textContent = 'حسب الطبقة';
  tsel.appendChild(topt0);
  LT_NAMES.forEach(n => {
    const o = document.createElement('option');
    o.value = n; o.textContent = n;
    if ((e.linetype || '') === n) o.selected = true;
    tsel.appendChild(o);
  });
  tsel.addEventListener('change', () => { pushHistory(); if (tsel.value === '') delete e.linetype; else e.linetype = tsel.value; draw(); });
  mkRow('نوع الخط', tsel);
  /* lineweight */
  const wsel = document.createElement('select');
  const wopt0 = document.createElement('option');
  wopt0.value = ''; wopt0.textContent = 'حسب الطبقة';
  wsel.appendChild(wopt0);
  [0, 13, 25, 35, 50, 70, 100].forEach(w => {
    const o = document.createElement('option');
    o.value = w; o.textContent = (w / 100).toFixed(2) + ' مم';
    if (e.linewt === w) o.selected = true;
    wsel.appendChild(o);
  });
  wsel.addEventListener('change', () => { pushHistory(); if (wsel.value === '') delete e.linewt; else e.linewt = parseInt(wsel.value); draw(); });
  mkRow('سماكة الخط', wsel);
  /* block attributes */
  if (e.type === 'insert' && e.attribs) {
    Object.keys(e.attribs).forEach(tag => {
      const inp2 = mkInput(e.attribs[tag], true);
      inp2.addEventListener('change', () => { pushHistory(); e.attribs[tag] = inp2.value; draw(); });
      mkRow('خاصية ' + tag, inp2);
    });
  }
  /* linetype scale */
  const ltsInp = mkInput(e.ltscale != null ? e.ltscale : '');
  ltsInp.placeholder = '1';
  ltsInp.addEventListener('change', () => {
    pushHistory();
    const v = parseFloat(ltsInp.value);
    if (v > 0) e.ltscale = v; else delete e.ltscale;
    draw();
  });
  mkRow('مقياس نوع الخط', ltsInp);
  /* geometry fields */
  (PROP_FIELDS[e.type] || []).forEach(f => {
    const inp = mkInput(e[f[0]], f[2] === 'text');
    inp.addEventListener('change', () => {
      pushHistory();
      if (f[2] === 'text') e[f[0]] = inp.value;
      else { const v = parseFloat(inp.value); if (!isNaN(v)) e[f[0]] = v; }
      draw();
    });
    mkRow(f[1], inp);
  });
}

/* ---------- paper space ---------- */
function setSpace(paper, layoutIdx) {
  if (paperMode !== false && paper !== false) {
    /* stash current layout entities */
    layouts()[activeLayout].entities = doc.paperEntities || [];
  }
  if (paper !== false && layoutIdx != null) {
    activeLayout = layoutIdx;
    doc.paperEntities = layouts()[layoutIdx].entities || [];
  }
  paperMode = paper;
  document.getElementById('tab-model').classList.toggle('active', !paper);
  refreshLayoutTabs();
  fit();
}
function refreshLayoutTabs() {
  const wrap = document.getElementById('layout-tabs');
  if (!wrap) return;
  wrap.innerHTML = '';
  layouts().forEach((l, i) => {
    const b = document.createElement('button');
    b.textContent = l.name;
    b.className = paperMode && activeLayout === i ? 'active' : '';
    b.onclick = () => setSpace(true, i);
    b.ondblclick = () => {
      const nn = prompt('اسم اللوحة:', l.name);
      if (nn) { pushHistory(); l.name = nn; refreshLayoutTabs(); }
    };
    wrap.appendChild(b);
  });
  const add = document.createElement('button');
  add.textContent = '+';
  add.title = 'لوحة جديدة';
  add.onclick = () => {
    pushHistory();
    layouts().push({ name: 'الورقة ' + (layouts().length + 1), entities: [] });
    setSpace(true, layouts().length - 1);
  };
  wrap.appendChild(add);
}

/* ---------- print / PDF ---------- */
function printPlot(opts) {
  opts = opts || { paper: '210,297', orient: 'p', scale: 'fit', mono: true };
  const pd = opts.paper.split(',').map(Number);
  let pw = pd[0], ph = pd[1];
  if (opts.orient === 'l') { const t = pw; pw = ph; ph = t; }
  const pxmm = 4; /* ~100 dpi */
  const W = Math.round(pw * pxmm), H = Math.round(ph * pxmm);
  const oc = document.createElement('canvas');
  oc.width = W; oc.height = H;
  const octx = oc.getContext('2d');
  const bb = bboxAll();
  if (!bb) { toast('لا يوجد رسم للطباعة'); return; }
  const bw = bb[2] - bb[0] || 1, bh = bb[3] - bb[1] || 1;
  let sc;
  if (opts.scale === 'fit') sc = Math.min(W / bw, H / bh) * 0.92;
  else sc = pxmm / parseFloat(opts.scale);
  const ox = (W - bw * sc) / 2 - bb[0] * sc, oy = (H - bh * sc) / 2 + bb[1] * sc;
  /* warn if clipped */
  if (opts.scale !== 'fit' && (bw * sc > W || bh * sc > H)) toast('تنبيه: الرسم أكبر من الورقة بهذا المقياس — سيُقتطع');
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, W, H);
  octx.setTransform(sc, 0, 0, -sc, ox, oy);
  const ents = paperMode ? (doc.paperEntities || []).filter(e => e.type !== 'viewport') : doc.entities;
  octx.lineCap = 'round';
  const drawE = (e) => {
    if (!isVisible(e)) return;
    let col = DXF.aciToHex(e.color != null && e.color !== 256 ? e.color : (layerOf(e) || {}).color) || '#000000';
    if (opts.style === 'mono') col = '#000000';
    else if (opts.style === 'gray') {
      const c2 = parseInt(col.slice(1), 16);
      const lum = Math.round(0.3 * (c2 >> 16) + 0.59 * ((c2 >> 8) & 255) + 0.11 * (c2 & 255));
      col = 'rgb(' + lum + ',' + lum + ',' + lum + ')';
    }
    octx.strokeStyle = col;
    octx.fillStyle = col;
    const lwt = e.linewt != null && e.linewt >= 0 ? e.linewt : (layerOf(e) || {}).linewt;
    octx.lineWidth = (lwt != null && lwt >= 0 ? Math.max(1, lwt / 100 * pxmm * (opts.lwscale || 1)) : 1) / sc;
    octx.beginPath();
    switch (e.type) {
      case 'line': octx.moveTo(e.x1, e.y1); octx.lineTo(e.x2, e.y2); octx.stroke(); break;
      case 'circle': octx.arc(e.cx, e.cy, e.r, 0, Math.PI * 2); octx.stroke(); break;
      case 'arc': octx.arc(e.cx, e.cy, e.r, e.a0, e.a1); octx.stroke(); break;
      case 'polyline': {
        const fp = flatPolyline(e, 12);
        if (fp.length) {
          octx.moveTo(fp[0][0], fp[0][1]);
          for (let j = 1; j < fp.length; j++) octx.lineTo(fp[j][0], fp[j][1]);
          octx.stroke();
        }
        break;
      }
      case 'ellipse': octx.ellipse(e.cx, e.cy, Math.hypot(e.mx, e.my), Math.hypot(e.mx, e.my) * (e.ratio || 1), Math.atan2(e.my, e.mx), e.a0, e.a1); octx.stroke(); break;
      case 'text': {
        octx.save();
        octx.translate(e.x, e.y); octx.rotate(-(e.rot || 0)); octx.scale(1 / sc, -1 / sc);
        octx.font = ((e.h || 2.5) * sc) + "px Tahoma, Arial";
        octx.textBaseline = 'alphabetic';
        const lines = (e.str || '').split('\n');
        for (let j = 0; j < lines.length; j++) octx.fillText(lines[j], 0, j * (e.h || 2.5) * 1.25 * sc);
        octx.restore();
        break;
      }
      case 'point': octx.arc(e.x, e.y, 2 / sc, 0, Math.PI * 2); octx.fill(); break;
      case 'solid': case 'face': {
        const q = e.pts;
        octx.moveTo(q[0][0], q[0][1]);
        for (let j = 1; j < q.length; j++) octx.lineTo(q[j][0], q[j][1]);
        octx.closePath(); octx.fill();
        break;
      }
      case 'insert': {
        const blk = doc.blocks[e.name];
        if (!blk) break;
        octx.save();
        octx.translate(e.x, e.y);
        octx.rotate(-(e.rot || 0));
        octx.scale(e.sx == null ? 1 : e.sx, e.sy == null ? 1 : e.sy);
        octx.translate(-(blk.bx || 0), -(blk.by || 0));
        blk.entities.forEach(drawE);
        octx.restore();
        break;
      }
      case 'hatch': {
        e.loops.forEach(lp => {
          const pts = (lp.pts && lp.pts.length) ? lp.pts : [];
          if (pts.length) {
            octx.beginPath();
            octx.moveTo(pts[0][0], pts[0][1]);
            for (let j = 1; j < pts.length; j++) octx.lineTo(pts[j][0], pts[j][1]);
            octx.closePath();
            if (e.solid) octx.fill();
            else {
              /* pattern lines clipped to loop */
              octx.save(); octx.clip();
              const ang = e.angle || 0, gap = 2.5 * (e.scale || 1);
              let mnx = 1e18, mxx = -1e18, mny = 1e18, mxy = -1e18;
              pts.forEach(pt => { mnx = Math.min(mnx, pt[0]); mxx = Math.max(mxx, pt[0]); mny = Math.min(mny, pt[1]); mxy = Math.max(mxy, pt[1]); });
              const cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2, L = (mxx - mnx + mxy - mny);
              octx.translate(cx, cy); octx.rotate(-ang);
              octx.beginPath();
              for (let t = -L; t <= L; t += gap) { octx.moveTo(t, -L); octx.lineTo(t, L); }
              octx.stroke();
              octx.restore();
            }
          }
        });
        break;
      }
    }
  };
  ents.forEach(drawE);
  const url = oc.toDataURL('image/png');
  const win = window.open('', '_blank');
  if (!win) { download('rezzig-cad-plot.png', url.replace(/^data:image\/png;base64,/, ''), 'image/png'); return; }
  win.document.write('<html dir="rtl"><head><title>طباعة — RezzigCAD</title></head><body style="margin:0"><img src="' + url + '" style="width:100%"><' + '/body></html>');
  win.document.close();
  win.focus();
  setTimeout(() => { win.print(); }, 400);
}
function openPlotDialog() {
  const d = document.getElementById('plot-dialog');
  d.style.display = 'block';
  document.getElementById('plot-cancel').onclick = () => { d.style.display = 'none'; };
  document.getElementById('plot-ok').onclick = () => {
    d.style.display = 'none';
    printPlot({
      paper: document.getElementById('plot-paper').value,
      orient: document.getElementById('plot-orient').value,
      scale: document.getElementById('plot-scale').value,
      style: document.getElementById('plot-style').value,
      lwscale: parseFloat(document.getElementById('plot-lwscale').value) || 1
    });
  };
}

/* ---------- toolbar wiring ---------- */
document.querySelectorAll('#toolbar button[data-tool]').forEach(b => {
  b.addEventListener('click', () => setTool(b.dataset.tool));
});
document.getElementById('btn-new').addEventListener('click', () => {
  if (confirm('بدء رسم جديد؟ سيتم فقدان الرسم الحالي غير المحفوظ.')) {
    pushHistory(); doc = newDoc(); sel.clear(); activeLayer = '0'; refreshLayers(); fit();
  }
});
document.getElementById('btn-open').addEventListener('click', () => {
  if (window.electronAPI && window.electronAPI.openFile) { window.electronAPI.openFile(); return; }
  document.getElementById('file-input').click();
});
if (window.electronAPI && window.electronAPI.onLoadText) {
  window.electronAPI.onLoadText(t => loadText(t));
}
document.getElementById('btn-save-dxf').addEventListener('click', saveDXF);
document.getElementById('btn-save-dwg').addEventListener('click', saveDWG);
if (window.electronAPI && window.electronAPI.onRequestSaveDwg) window.electronAPI.onRequestSaveDwg(saveDWG);
document.getElementById('btn-save-proj').addEventListener('click', saveProject);
document.getElementById('btn-fit').addEventListener('click', fit);
document.getElementById('btn-zin').addEventListener('click', () => zoomK(1.3));
document.getElementById('btn-zout').addEventListener('click', () => zoomK(1 / 1.3));
document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-ortho').addEventListener('click', toggleOrtho);
document.getElementById('btn-grid').addEventListener('click', toggleGrid);
document.getElementById('btn-snap').addEventListener('click', toggleSnap);
document.getElementById('btn-print').addEventListener('click', openPlotDialog);
document.getElementById('btn-side').addEventListener('click', () => {
  document.getElementById('side').classList.toggle('open');
});
document.getElementById('btn-3d').addEventListener('click', () => {
  view3d = !view3d;
  markToggle('btn-3d', view3d);
  if (view3d) toast('معاينة ثلاثية الأبعاد — التحرير من العرض العلوي');
  draw();
});
document.getElementById('btn-xref').addEventListener('click', () => document.getElementById('xref-input').click());
document.getElementById('xref-input').addEventListener('change', ev => {
  if (ev.target.files && ev.target.files[0]) attachXref(ev.target.files[0]);
  ev.target.value = '';
});
document.getElementById('tab-model').addEventListener('click', () => setSpace(false));
document.querySelectorAll('#status-toggles .st-btn').forEach(b => {
  const k = b.dataset.st;
  const sync = () => b.classList.toggle('active', k === 'snap' ? snapOn : k === 'grid' ? gridOn : k === 'ortho' ? ortho : k === 'dyn' ? dynOn : k === 'polar' ? polarOn : lwtOn);
  b.addEventListener('click', () => {
    if (k === 'snap') toggleSnap(); else if (k === 'grid') toggleGrid(); else if (k === 'ortho') toggleOrtho();
    else if (k === 'dyn') { dynOn = !dynOn; draw(); }
    else if (k === 'polar') { polarOn = !polarOn; draw(); }
    else { lwtOn = !lwtOn; draw(); }
    sync();
  });
  sync();
});
document.getElementById('tab-paper').addEventListener('click', () => setSpace(true));
const ltInput = document.getElementById('ltscale');
ltInput.addEventListener('change', () => {
  doc.header = doc.header || {};
  doc.header.ltscale = parseFloat(ltInput.value) || 1;
  draw();
});
const thInput = document.getElementById('text-h');
thInput.addEventListener('change', () => { textH = parseFloat(thInput.value) || 2.5; });

/* ---------- boot ---------- */
window.RezzigCAD = { loadText: loadText, fit: fit, getDoc: () => doc, saveText: () => DXF.write(doc), setSpace: setSpace };
window.__mirror = mirrorEntity; window.__scale = scaleEntity; window.__offset = offsetEntity; window.__dimCreate = dimCreate; window.__dimRadius = dimRadius;
window.__touch = { start: tStart, move: tMove, end: tEnd };
window.__gripsOf = gripsOf; window.__pickGrip = pickGrip;
window.__doClick = doClick; window.__setTool = setTool;
window.__revolveEntity = revolveEntity; window.__applyPolarFrom = applyPolarFrom;
window.__setPolar = v => { polarOn = !!v; };
window.__joinEntities = joinEntities; window.__breakAtPoint = breakAtPoint;
window.__flatEntity = flatEntity; window.__pointsAlong = pointsAlong;
window.__getView = () => ({ scale: view.scale, ox: view.ox, oy: view.oy, zoom3d: view3dZoom });
window.__setView = v => {
  if (v.cx != null) { view.scale = v.scale || view.scale; view.ox = canvas.width / dpr / 2 - v.cx * view.scale; view.oy = canvas.height / dpr / 2 + (v.cy || 0) * view.scale; }
  else { view.scale = v.scale || view.scale; if (v.ox != null) view.ox = v.ox; if (v.oy != null) view.oy = v.oy; }
  draw();
};
window.__getSel = () => sel.size;
window.__fillet = filletLines; window.__trim = trimEntity;
window.__execCommand = execCommand;
window.__findSnap = findSnap;
window.__markIndexDirty = markIndexDirty;
window.__hatchProbe = hatchPickRegion;
window.__genBoxFaces = genBoxFaces; window.__genCylFaces = genCylFaces; window.__genConeFaces = genConeFaces;
window.__rotateEntity = rotateEntity; window.__mirrorEntity = mirrorEntity; window.__scaleEntity = scaleEntity;
window.__genSphereFaces = genSphereFaces; window.__genTorusFaces = genTorusFaces;
window.__booleanOp = booleanOp; window.__pickFaceGroupAt = pickFaceGroupAt;
window.__gl3dPickAt = gl3dPickAt;
window.__gl3dProject = p => {
  if (!gl3dMats) return null;
  const m = gl3dMats.proj, v = gl3dMats.view;
  const mul = (M, x) => [M[0]*x[0]+M[4]*x[1]+M[8]*x[2]+M[12], M[1]*x[0]+M[5]*x[1]+M[9]*x[2]+M[13], M[2]*x[0]+M[6]*x[1]+M[10]*x[2]+M[14], M[3]*x[0]+M[7]*x[1]+M[11]*x[2]+M[15]];
  const vv = mul(v, p), cc = mul(m, vv);
  if (!cc[3]) return null;
  return [(cc[0] / cc[3] + 1) / 2 * (canvas.width / dpr), (1 - cc[1] / cc[3]) / 2 * (canvas.height / dpr)];
};
markToggle('btn-grid', true);
markToggle('btn-snap', true);
refreshLayoutTabs();
/* autosave every 30s */
setInterval(() => {
  try {
    localStorage.setItem('rezzigcad-autosave', JSON.stringify({ entities: doc.entities, layers: doc.layers, blocks: doc.blocks, header: doc.header, paperEntities: doc.paperEntities || [], layouts: doc.layouts || null, linetypes: doc.linetypes || {}, xrefs: doc.xrefs || {} }));
  } catch (e3) {}
}, 30000);
try {
  const as = localStorage.getItem('rezzigcad-autosave');
  if (as && location.hash !== '#demo' && JSON.parse(as).entities && JSON.parse(as).entities.length) {
    if (confirm('يوجد حفظ تلقائي سابق — استعادته؟')) loadText(as);
  }
} catch (e4) {}
refreshLayers();
refreshProps();
resize();
if (location.hash === '#demo' || location.hash === '#import-demo') demo();
else fit();
setTool('select');
})();
