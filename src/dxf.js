/* RezzigCAD - dxf.js
   ASCII DXF parser and writer. Written from scratch (MIT).
   Reads:  LINE, LWPOLYLINE, POLYLINE/VERTEX (with bulges; polyface and M x N polygon
           meshes become 3DFACE entities), MESH (subdivision mesh -> 3DFACE), CIRCLE, ARC,
           ELLIPSE, TEXT, MTEXT, POINT, SOLID/TRACE, SPLINE (approximated as
           a polyline through its control points), INSERT (with BLOCKS),
           LAYER tables. Paper-space entities are skipped and counted.
   Writes: LINE, LWPOLYLINE (with bulges), CIRCLE, ARC, TEXT, ELLIPSE,
           POINT, SOLID, BLOCKS/INSERT.
   NOT supported: DWG (closed binary format), HATCH, DIMENSION, leaders,
   xrefs. Unsupported entities are skipped and reported, never crash. */
(function (global) {
'use strict';

function hslToHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  const to = v => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return '#' + to(r) + to(g) + to(b);
}
const ACI_BASIC = ['#000000', '#FF0000', '#FFFF00', '#00FF00', '#00FFFF',
  '#0000FF', '#FF00FF', '#FFFFFF', '#808080', '#C0C0C0'];
function aciToHex(i) {
  if (i == null) return null;
  i = Math.abs(i);
  if (i === 0 || i === 256) return null; /* ByBlock / ByLayer */
  if (i >= 1 && i <= 9) return ACI_BASIC[i];
  if (i >= 250) { const v = Math.min(235, 80 + (i - 250) * 28); return hslToHex(0, 0, v / 255); }
  const h = ((i - 10) % 240) / 240 * 300;
  return hslToHex(h, 1, 0.5);
}
function hexToNearestAci(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 7;
  const v = parseInt(m[1], 16);
  const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  let best = 7, bd = 1e18;
  for (let i = 1; i <= 9; i++) {
    const hv = parseInt(ACI_BASIC[i].slice(1), 16);
    const dr = r - ((hv >> 16) & 255), dg = g - ((hv >> 8) & 255), db = b - (hv & 255);
    const d = dr * dr + dg * dg + db * db;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function segsCross(a, b, c, d) {
  const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = s(c, d, a), d2 = s(c, d, b), d3 = s(a, b, c), d4 = s(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
function quadSimple(q) {
  return !segsCross(q[0], q[1], q[2], q[3]) && !segsCross(q[1], q[2], q[3], q[0]);
}
function solidPts(a, b, c, d) {
  /* DXF SOLID/TRACE corner order is c1,c2,c4,c3 (zigzag), but some writers
     emit natural perimeter order c1,c2,c3,c4. Pick whichever is non-crossing. */
  const A = [a, b, c, d];
  if (quadSimple(A)) return A;
  const B = [a, b, d, c];
  return quadSimple(B) ? B : A;
}

const num = v => { const f = parseFloat(v); return isNaN(f) ? 0 : f; };

function stripMText(s) {
  return (s || '')
    .replace(/\{\\f[^;]*;/g, '{')
    .replace(/\\[Pp]/g, '\n')
    .replace(/\\~/g, ' ')
    .replace(/\\[ACWQTSH][^;\\]*;/g, '')
    .replace(/\\S([^#^\\]*)[#^]([^;\\]*);/g, '$1/$2')
    .replace(/[{}]/g, '')
    .replace(/\\[\\]/g, '\\');
}

function collect(pairs, i) {
  const map = {}, multi = {};
  while (i < pairs.length && pairs[i][0] !== 0) {
    const c = pairs[i][0], v = pairs[i][1];
    if (map[c] === undefined) map[c] = v;
    if (multi[c]) multi[c].push(v); else multi[c] = [v];
    i++;
  }
  return [map, multi, i];
}

function parseEntity(pairs, i) {
  const name = pairs[i][1];
  i++;
  if (name === 'HATCH') {
    const e = { type: 'hatch', loops: [], solid: false, layer: '0' };
    let loop = null, edge = null;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) e.layer = v;
      else if (c === 62) e.color = parseInt(v);
      else if (c === 6 && v.toUpperCase() !== 'BYLAYER') e.linetype = v.toUpperCase();
      else if (c === 370) e.linewt = parseInt(v);
      else if (c === 48) e.ltscale = num(v);
      else if (c === 67 && v === '1') e.paper = true;
      else if (c === 63 && e.fillColor === undefined) e.fillColor = parseInt(v);
      else if (c === 75) e.solid = v === '1';
      else if (c === 92) {
        loop = { poly: (parseInt(v) & 2) !== 0, closed: false, pts: [], bulges: [], edges: [] };
        e.loops.push(loop); edge = null;
      }
      else if (c === 97) { loop = null; edge = null; }
      else if (c === 41 && !edge) e.scale = num(v);
      else if (c === 52 && !edge) e.angle = num(v);
      else if (c === 72 && loop) {
        if (loop.poly) loop._hasBulge = v === '1';
        else { edge = { t: parseInt(v), ccw: true }; loop.edges.push(edge); }
      }
      else if (c === 73 && loop) { if (loop.poly) loop.closed = v === '1'; else if (edge) edge.ccw = v === '1'; }
      else if (c === 10) { if (edge) edge.x = num(v); else if (loop) loop._x = num(v); }
      else if (c === 20) { if (edge) edge.y = num(v); else if (loop) { loop.pts.push([loop._x || 0, num(v)]); loop.bulges.push(0); } }
      else if (c === 42 && loop && loop.poly) { if (loop.bulges.length) loop.bulges[loop.bulges.length - 1] = num(v); }
      else if (c === 11 && edge) edge.x2 = num(v);
      else if (c === 21 && edge) edge.y2 = num(v);
      else if (c === 40 && edge) edge.r = num(v);
      else if (c === 50 && edge) edge.a0 = num(v);
      else if (c === 51 && edge) edge.a1 = num(v);
      else if (c === 41 && edge) edge.p0 = num(v);
      else if (c === 42 && edge) edge.p1 = num(v);
      i++;
    }
    if (!e.loops.length) return [null, i, name];
    return [e, i, null];
  }
  if (name === 'POLYLINE') {
    let closed = false, layer = '0', color, lt, lw, pap, pflags = 0, pm = 0, pn = 0;
    while (i < pairs.length && pairs[i][0] !== 0) {
      if (pairs[i][0] === 70) { pflags = parseInt(pairs[i][1]) || 0; closed = (pflags & 1) === 1; }
      else if (pairs[i][0] === 71) pm = parseInt(pairs[i][1]) || 0;
      else if (pairs[i][0] === 72) pn = parseInt(pairs[i][1]) || 0;
      else if (pairs[i][0] === 8) layer = pairs[i][1];
      else if (pairs[i][0] === 62) color = parseInt(pairs[i][1]);
      else if (pairs[i][0] === 6 && pairs[i][1].toUpperCase() !== 'BYLAYER') lt = pairs[i][1].toUpperCase();
      else if (pairs[i][0] === 370) lw = parseInt(pairs[i][1]);
      else if (pairs[i][0] === 67 && pairs[i][1] === '1') pap = true;
      i++;
    }
    const pts = [], bulges = [], verts3 = [];
    while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'VERTEX') {
      i++;
      let x = 0, y = 0, z = 0, b = 0, vf = 0, i1 = 0, i2 = 0, i3 = 0, i4 = 0;
      while (i < pairs.length && pairs[i][0] !== 0) {
        if (pairs[i][0] === 10) x = num(pairs[i][1]);
        else if (pairs[i][0] === 20) y = num(pairs[i][1]);
        else if (pairs[i][0] === 30) z = num(pairs[i][1]);
        else if (pairs[i][0] === 42) b = num(pairs[i][1]);
        else if (pairs[i][0] === 70) vf = parseInt(pairs[i][1]) || 0;
        else if (pairs[i][0] === 71) i1 = parseInt(pairs[i][1]) || 0;
        else if (pairs[i][0] === 72) i2 = parseInt(pairs[i][1]) || 0;
        else if (pairs[i][0] === 73) i3 = parseInt(pairs[i][1]) || 0;
        else if (pairs[i][0] === 74) i4 = parseInt(pairs[i][1]) || 0;
        i++;
      }
      pts.push([x, y]); bulges.push(b); verts3.push({ x: x, y: y, z: z, vf: vf, i1: i1, i2: i2, i3: i3, i4: i4 });
    }
    if (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'SEQEND') {
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) i++;
    }
    const mkFace = fpts => {
      const fe = { type: 'face', pts: fpts, layer: layer };
      if (color !== undefined && color !== 256) fe.color = color;
      if (pap) fe.paper = true;
      return fe;
    };
    if (pflags & 64) { /* polyface mesh */
      const vs = [], frs = [];
      verts3.forEach(v => { if ((v.vf & 128) && (v.i1 || v.i2 || v.i3 || v.i4)) frs.push(v); else vs.push(v); });
      const faces = [];
      frs.forEach(fr => {
        const idx = [fr.i1, fr.i2, fr.i3, fr.i4].map(n => Math.abs(n)).filter(n => n >= 1 && n <= vs.length);
        const fpts = idx.map(n => [vs[n - 1].x, vs[n - 1].y, vs[n - 1].z]);
        if (fpts.length >= 3) faces.push(mkFace(fpts));
      });
      if (!faces.length) return [null, i, null];
      return [{ type: '__batch', list: faces }, i, null];
    }
    if ((pflags & 16) && pm >= 2 && pn >= 2 && verts3.length >= pm * pn) { /* polygon mesh M x N */
      const faces = [];
      const mMax = (pflags & 1) ? pm : pm - 1, nMax = (pflags & 32) ? pn : pn - 1;
      for (let m = 0; m < mMax; m++)
        for (let n = 0; n < nMax; n++) {
          const m2 = (m + 1) % pm, n2 = (n + 1) % pn;
          const q = [verts3[m * pn + n], verts3[m2 * pn + n], verts3[m2 * pn + n2], verts3[m * pn + n2]];
          faces.push(mkFace(q.map(v => [v.x, v.y, v.z])));
        }
      if (!faces.length) return [null, i, null];
      return [{ type: '__batch', list: faces }, i, null];
    }
    if (pts.length < 2) return [null, i, null];
    const e = { type: 'polyline', points: pts, bulges: bulges, closed: closed, layer: layer };
    if (color !== undefined && color !== 256) e.color = color;
    if (lt) e.linetype = lt;
    if (lw !== undefined) e.linewt = lw;
    if (pap) e.paper = true;
    return [e, i, null];
  }
  if (name === 'MESH') { /* subdivision mesh -> faces (0-based face list) */
    let layer = '0', color, pap;
    const vs = [], fvals = [];
    let stage = 0, vleft = 0, fleft = 0, cur = [];
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) { layer = v; i++; continue; }
      if (c === 62) { color = parseInt(v); i++; continue; }
      if (c === 67 && v === '1') { pap = true; i++; continue; }
      if (c === 91 && stage === 0) { stage = 1; vleft = (parseInt(v) || 0) * 3; i++; continue; }
      if (c === 92 && stage <= 1) { stage = 2; fleft = parseInt(v) || 0; i++; continue; }
      if (stage === 1 && vleft > 0 && (c === 10 || c === 20 || c === 30)) {
        cur.push(num(v)); vleft--;
        if (cur.length === 3) { vs.push(cur); cur = []; }
        i++; continue;
      }
      if (stage === 2 && fleft > 0 && c === 90) { fvals.push(parseInt(v) || 0); fleft--; i++; continue; }
      i++;
    }
    const mk = fpts => {
      const fe = { type: 'face', pts: fpts, layer: layer };
      if (color !== undefined && color !== 256) fe.color = color;
      if (pap) fe.paper = true;
      return fe;
    };
    const faces = [];
    let k = 0;
    while (k < fvals.length) {
      const n = fvals[k++];
      if (n < 3 || k + n > fvals.length) break;
      const fpts = fvals.slice(k, k + n).filter(ix => ix >= 0 && ix < vs.length).map(ix => vs[ix]);
      k += n;
      if (fpts.length === 3 || fpts.length === 4) faces.push(mk(fpts));
      else if (fpts.length > 4) for (let j = 1; j + 1 < fpts.length; j++) faces.push(mk([fpts[0], fpts[j], fpts[j + 1]]));
    }
    if (!faces.length) return [null, i, 'MESH'];
    return [{ type: '__batch', list: faces }, i, null];
  }
  if (name === 'MLINE') {
    /* approximation: centerline + two offset lines at +/- scale/2 */
    let layer = '0', scale = 1, closed = false, color;
    const pts = [];
    let px = null;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) layer = v;
      else if (c === 62) color = parseInt(v);
      else if (c === 40) scale = num(v);
      else if (c === 71) closed = (parseInt(v) & 1) === 1;
      else if (c === 10) px = num(v);
      else if (c === 20 && px != null) { pts.push([px, num(v)]); px = null; }
      i++;
    }
    if (pts.length < 2) return [null, i, name];
    const e = { type: 'mline', layer: layer, points: pts, scale: scale || 1, closed: closed };
    if (color !== undefined && color !== 256) e.color = color;
    return [e, i, null];
  }
  if (name === 'MULTILEADER') {
    /* simplified: leader lines + default text -> converted to polyline+text on import */
    const e = { type: 'mleader', layer: '0', text: '', tp: null, th: null, lines: [] };
    let cur = null, px = null, inCtx = false, sawTp = false;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) e.layer = v;
      else if (c === 62) e.color = parseInt(v);
      else if (c === 300) inCtx = true;
      else if (c === 304 && inCtx && !e.text) e.text = v;
      else if (c === 140 && inCtx && e.th == null) e.th = num(v);
      else if (c === 305) { cur = []; e.lines.push(cur); }
      else if (c === 306) cur = null;
      else if (c === 10) { if (cur) px = num(v); else if (inCtx && !sawTp) { e._tx = num(v); sawTp = true; } }
      else if (c === 20) { if (cur && px != null) { cur.push([px, num(v)]); px = null; } else if (inCtx && sawTp && !e.tp) e.tp = [e._tx || 0, num(v)]; }
      i++;
    }
    return [e, i, null];
  }
  if (name === 'LEADER') {
    /* approximation: leader polyline only */
    let layer = '0', color;
    const pts = [];
    let px = null;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) layer = v;
      else if (c === 62) color = parseInt(v);
      else if (c === 10) px = num(v);
      else if (c === 20 && px != null) { pts.push([px, num(v)]); px = null; }
      i++;
    }
    if (pts.length < 2) return [null, i, name];
    const e = { type: 'polyline', layer: layer, points: pts, bulges: pts.map(() => 0), closed: false };
    if (color !== undefined && color !== 256) e.color = color;
    return [e, i, 'LEADER(تقريبي)'];
  }
  if (name === 'TABLE' || name === 'ACAD_TABLE') {
    /* approximation: grid of polylines + cell texts (computed in expansion pass) */
    let layer = '0', rows = 0, cols = 0, x = 0, y = 0, color;
    const rh = [], cw = [], cells = [];
    let crow = -1, ccol = -1;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) layer = v;
      else if (c === 62) color = parseInt(v);
      else if (c === 10) x = num(v);
      else if (c === 20) y = num(v);
      else if (c === 91) rows = parseInt(v) || 0;
      else if (c === 92) cols = parseInt(v) || 0;
      else if (c === 141) rh.push(num(v));
      else if (c === 142) cw.push(num(v));
      else if (c === 173) crow = parseInt(v);
      else if (c === 174) ccol = parseInt(v);
      else if (c === 301 && v) cells.push({ r: Math.max(crow, 0), c: Math.max(ccol, 0), s: v });
      i++;
    }
    if (!rows || !cols) return [null, i, name];
    const e = { type: 'table', layer: layer, x: x, y: y, rows: rows, cols: cols, rh: rh, cw: cw, cells: cells };
    if (color !== undefined && color !== 256) e.color = color;
    return [e, i, null];
  }
  if (name === 'XLINE' || name === 'RAY') {
    /* approximation: converted to a long finite line in the expansion pass */
    let layer = '0', x = 0, y = 0, dx = 0, dy = 0, color;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const c = pairs[i][0], v = pairs[i][1];
      if (c === 8) layer = v;
      else if (c === 62) color = parseInt(v);
      else if (c === 10) x = num(v);
      else if (c === 20) y = num(v);
      else if (c === 11) dx = num(v);
      else if (c === 21) dy = num(v);
      i++;
    }
    if (!dx && !dy) return [null, i, name];
    const e = { type: name === 'XLINE' ? 'xline' : 'ray', layer: layer, x: x, y: y, dx: dx, dy: dy };
    if (color !== undefined && color !== 256) e.color = color;
    return [e, i, null];
  }
  const r = collect(pairs, i);
  const map = r[0], multi = r[1];
  i = r[2];
  const f = k => num(map[k]);
  const has = k => map[k] !== undefined;
  let e = null;
  switch (name) {
    case 'LINE': e = { type: 'line', x1: f(10), y1: f(20), z1: f(30), x2: f(11), y2: f(21), z2: f(31) }; break;
    case 'CIRCLE': e = { type: 'circle', cx: f(10), cy: f(20), r: Math.abs(f(40)) }; break;
    case 'ARC': e = { type: 'arc', cx: f(10), cy: f(20), r: Math.abs(f(40)), a0: f(50) * Math.PI / 180, a1: f(51) * Math.PI / 180 }; break;
    case 'LWPOLYLINE': {
      const xs = multi[10] || [], ys = multi[20] || [], bs = multi[42] || [];
      const pts = xs.map((x, j) => [num(x), ys[j] != null ? num(ys[j]) : 0]);
      if (pts.length < 2) return [null, i, null];
      e = { type: 'polyline', points: pts, bulges: pts.map((_, j) => bs[j] != null ? num(bs[j]) : 0), closed: (parseInt(map[70] || '0') & 1) === 1 };
      break;
    }
    case 'ELLIPSE': e = { type: 'ellipse', cx: f(10), cy: f(20), mx: f(11), my: f(21), ratio: f(40) || 1, a0: f(41), a1: has(42) ? f(42) : Math.PI * 2 }; break;
    case 'POINT': e = { type: 'point', x: f(10), y: f(20) }; break;
    case 'TEXT': {
      let x = f(10), y = f(20);
      if ((has(72) || has(73)) && has(11)) { x = f(11); y = f(21); }
      e = { type: 'text', x: x, y: y, h: f(40) || 2.5, str: map[1] || '', rot: f(50) * Math.PI / 180 };
      break;
    }
    case 'MTEXT': {
      const s = stripMText((multi[3] || []).join('') + (map[1] || ''));
      e = { type: 'text', x: f(10), y: f(20), h: f(40) || 2.5, str: s, rot: f(50) * Math.PI / 180, mtext: true, w: f(41) || 0 };
      break;
    }
    case 'SOLID':
    case 'TRACE':
      e = { type: 'solid', pts: solidPts([f(10), f(20), f(30)], [f(11), f(21), f(31)], [f(13), f(23), f(33)], [f(12), f(22), f(32)]) };
      break;
    case '3DFACE':
      e = { type: 'face', pts: solidPts([f(10), f(20), f(30)], [f(11), f(21), f(31)], [f(12), f(22), f(32)], [f(13), f(23), f(33)]) };
      break;
    case 'ATTRIB':
    case 'ATTDEF': {
      let x = f(10), y = f(20);
      if ((has(72) || has(73)) && has(11)) { x = f(11); y = f(21); }
      e = { type: 'text', x: x, y: y, h: f(40) || 2.5, str: map[1] || map[2] || '', rot: f(50) * Math.PI / 180, attrib: true };
      break;
    }
    case 'DIMENSION':
    case 'ARC_DIMENSION':
      if (has(2)) e = { type: 'insert', name: map[2], x: 0, y: 0, sx: 1, sy: 1, rot: 0, dim: true };
      else return [null, i, name];
      break;
    case 'XLINE': e = { type: 'xline', x: f(10), y: f(20), dx: f(11), dy: f(21) }; break;
    case 'VIEWPORT':
      e = { type: 'viewport', x: f(10), y: f(20), w: f(40), h: f(41), vx: f(12), vy: f(22), vscale: f(45) || 1, paper: true };
      break;
    case 'RAY': e = { type: 'ray', x: f(10), y: f(20), dx: f(11), dy: f(21) }; break;
    case 'SPLINE': {
      const xs = multi[10] || [], ys = multi[20] || [], ks = multi[40] || [];
      const cps = xs.map((x, j) => [num(x), ys[j] != null ? num(ys[j]) : 0]);
      if (cps.length < 2) return [null, i, null];
      const deg = parseInt(map[71] || '3') || 3;
      const knots = ks.map(num);
      const closed = (parseInt(map[70] || '0') & 1) === 1;
      e = { type: 'polyline', points: evalSpline(cps, knots, deg, closed), bulges: [], closed: closed, approx: true };
      e.bulges = e.points.map(() => 0);
      break;
    }
    case 'INSERT':
      e = { type: 'insert', name: map[2] || '', x: f(10), y: f(20), sx: has(41) ? f(41) : 1, sy: has(42) ? f(42) : 1, rot: f(50) * Math.PI / 180 };
      break;
    default:
      return [null, i, name];
  }
  e.layer = map[8] || '0';
  if (has(62) && parseInt(map[62]) !== 256) e.color = parseInt(map[62]);
  if (map[6] && map[6].toUpperCase() !== 'BYLAYER') e.linetype = map[6].toUpperCase();
  if (has(370)) e.linewt = parseInt(map[370]);
  if (has(48)) e.ltscale = num(map[48]);
  if (map[67] === '1') e.paper = true;
  return [e, i, null];
}

function parseTables(pairs, i, doc) {
  while (i < pairs.length) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC') return i + 1;
    if (pairs[i][0] === 0 && pairs[i][1] === 'TABLE') {
      i++;
      const r = collect(pairs, i); i = r[2];
      const tname = r[0][2];
      if (tname === 'LAYER') {
        while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'LAYER') {
          i++;
          const lr = collect(pairs, i); i = lr[2];
          const lm = lr[0];
          const lname = lm[2] || '0';
          const col = has62(lm);
          doc.layers[lname] = { name: lname, color: col, visible: (parseInt(lm[70] || '0') & 1) === 0 && col >= 0 };
          doc.layers[lname].color = Math.abs(col);
          if (lm[6] && lm[6].toUpperCase() !== 'CONTINUOUS') doc.layers[lname].linetype = lm[6].toUpperCase();
          if (lm[370] !== undefined) doc.layers[lname].linewt = parseInt(lm[370]);
        }
      } else if (tname === 'LTYPE') {
        while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'LTYPE') {
          i++;
          const lr = collect(pairs, i); i = lr[2];
          const lm = lr[0], dashes = lr[1];
          const lname = (lm[2] || '').toUpperCase();
          if (lname && lname !== 'CONTINUOUS') {
            const pat = (dashes[49] || []).map(num);
            if (pat.length) doc.linetypes[lname] = pat;
          }
        }
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDTAB')) i++;
        if (i < pairs.length) i++;
      } else {
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDTAB')) i++;
        if (i < pairs.length) i++;
      }
    } else i++;
  }
  return i;
}
function has62(m) { return m[62] !== undefined ? parseInt(m[62]) : 7; }

function parseBlocks(pairs, i, doc) {
  while (i < pairs.length) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC') return i + 1;
    if (pairs[i][0] === 0 && pairs[i][1] === 'BLOCK') {
      i++;
      const r = collect(pairs, i); i = r[2];
      const bname = r[0][2] || 'block';
      const bx = num(r[0][10]), by = num(r[0][20]);
      const blk = { name: bname, bx: bx, by: by, entities: [] };
      while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] !== 'ENDBLK' && pairs[i][1] !== 'ENDSEC') {
        const pr = parseEntity(pairs, i);
        if (pr[0]) {
          if (pr[0].type === '__batch') pr[0].list.forEach(en => blk.entities.push(en));
          else blk.entities.push(pr[0]);
        }
        i = pr[1];
      }
      if (i < pairs.length && pairs[i][1] === 'ENDBLK') {
        i++;
        while (i < pairs.length && pairs[i][0] !== 0) i++;
      }
      doc.blocks[bname] = blk;
    } else i++;
  }
  return i;
}

function parseHeader(pairs, i, doc) {
  while (i < pairs.length) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC') return i + 1;
    if (pairs[i][0] === 9 && pairs[i][1] === '$LTSCALE') {
      if (i + 2 < pairs.length && pairs[i + 1][0] === 40) doc.header.ltscale = num(pairs[i + 1][1]);
      i += 2;
    } else if (pairs[i][0] === 9 && pairs[i][1] === '$INSUNITS') {
      if (i + 2 < pairs.length && pairs[i + 1][0] === 70) doc.header.insunits = parseInt(pairs[i + 1][1]);
      i += 2;
    } else i++;
  }
  return i;
}

function skipSection(pairs, i) {
  while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC')) i++;
  return i + 1;
}

function parse(text) {
  const raw = text.split(/\r\n|\r|\n/);
  const pairs = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const code = parseInt(raw[i], 10);
    if (!isNaN(code)) pairs.push([code, raw[i + 1]]);
  }
  const doc = { layers: {}, blocks: {}, entities: [], skipped: {}, paper: 0, paperEntities: [], linetypes: {}, header: {} };
  let i = 0;
  while (i < pairs.length) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION') {
      i++;
      if (i < pairs.length && pairs[i][0] === 2) {
        const sname = pairs[i][1];
        i++;
        if (sname === 'TABLES') i = parseTables(pairs, i, doc);
        else if (sname === 'ENTITIES') {
          while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC')) {
            if (pairs[i][0] === 0) {
              const pr = parseEntity(pairs, i);
              if (pr[0]) {
                if (pr[0].type === '__batch') pr[0].list.forEach(en => { if (en.paper) { doc.paper++; doc.paperEntities.push(en); } else doc.entities.push(en); });
                else if (pr[0].paper) { doc.paper++; doc.paperEntities.push(pr[0]); }
                else doc.entities.push(pr[0]);
              }
              if (pr[2] && pr[2] !== 'SEQEND') doc.skipped[pr[2]] = (doc.skipped[pr[2]] || 0) + 1;
              i = pr[1];
            } else i++;
          }
          if (i < pairs.length) i++;
        }
        else if (sname === 'BLOCKS') i = parseBlocks(pairs, i, doc);
        else if (sname === 'HEADER') i = parseHeader(pairs, i, doc);
        else i = skipSection(pairs, i);
      } else i++;
    } else i++;
  }
  if (!doc.layers['0']) doc.layers['0'] = { name: '0', color: 7, visible: true };
  /* expand multileaders and mlines into polyline approximations */
  const exp = [];
  const mlineOff = (e, d) => e.points.map((p, j) => {
    let nx = 0, ny = 0;
    for (const k of [j - 1, j]) {
      if (k < 0 || k + 1 >= e.points.length) continue;
      const dx = e.points[k + 1][0] - e.points[k][0], dy = e.points[k + 1][1] - e.points[k][1];
      const L = Math.hypot(dx, dy) || 1;
      nx += -dy / L; ny += dx / L;
    }
    const L = Math.hypot(nx, ny) || 1;
    return [p[0] + nx / L * d, p[1] + ny / L * d];
  });
  for (const e of doc.entities) {
    if (e.type === 'mline') {
      const mk = pts => {
        const pl = { type: 'polyline', layer: e.layer, points: pts, bulges: pts.map(() => 0), closed: e.closed };
        if (e.color !== undefined && e.color !== 256) pl.color = e.color;
        exp.push(pl);
      };
      mk(e.points);
      const d = (e.scale || 1) / 2;
      mk(mlineOff(e, d));
      mk(mlineOff(e, -d));
      doc.skipped['MLINE(تقريبي)'] = (doc.skipped['MLINE(تقريبي)'] || 0) + 1;
      continue;
    }
    if (e.type === 'table') {
      const rowH = r => e.rh[r] != null ? e.rh[r] : (e.rh[0] || 5);
      const colW = c => e.cw[c] != null ? e.cw[c] : (e.cw[0] || 25);
      const xs = [0];
      for (let c = 0; c < e.cols; c++) xs.push(xs[c] + colW(c));
      const ys = [0];
      for (let r = 0; r < e.rows; r++) ys.push(ys[r] + rowH(r));
      const mk = (pts, closed) => {
        const pl = { type: 'polyline', layer: e.layer, points: pts, bulges: pts.map(() => 0), closed: !!closed };
        if (e.color !== undefined && e.color !== 256) pl.color = e.color;
        exp.push(pl);
      };
      mk([[e.x, e.y], [e.x + xs[e.cols], e.y], [e.x + xs[e.cols], e.y - ys[e.rows]], [e.x, e.y - ys[e.rows]]], true);
      for (let r = 1; r < e.rows; r++) mk([[e.x, e.y - ys[r]], [e.x + xs[e.cols], e.y - ys[r]]], false);
      for (let c = 1; c < e.cols; c++) mk([[e.x + xs[c], e.y], [e.x + xs[c], e.y - ys[e.rows]]], false);
      e.cells.forEach(cell => {
        if (!cell.s || cell.r >= e.rows || cell.c >= e.cols) return;
        const t = { type: 'text', layer: e.layer, x: e.x + xs[cell.c] + colW(cell.c) * 0.05, y: e.y - ys[cell.r] - rowH(cell.r) * 0.3, h: rowH(cell.r) * 0.5, str: cell.s, rot: 0 };
        if (e.color !== undefined && e.color !== 256) t.color = e.color;
        exp.push(t);
      });
      doc.skipped['TABLE(تقريبي)'] = (doc.skipped['TABLE(تقريبي)'] || 0) + 1;
      continue;
    }
    if (e.type !== 'mleader') { exp.push(e); continue; }
    e.lines.forEach(pts => {
      const all = e.tp ? pts.concat([e.tp]) : pts;
      if (all.length >= 2) {
        const pl = { type: 'polyline', layer: e.layer, points: all, bulges: all.map(() => 0), closed: false };
        if (e.color !== undefined && e.color !== 256) pl.color = e.color;
        exp.push(pl);
      }
    });
    if (e.text && e.tp) {
      const t = { type: 'text', layer: e.layer, x: e.tp[0], y: e.tp[1], h: e.th || 2.5, str: e.text, rot: 0 };
      if (e.color !== undefined && e.color !== 256) t.color = e.color;
      exp.push(t);
    }
    doc.skipped['MULTILEADER(تقريبي)'] = (doc.skipped['MULTILEADER(تقريبي)'] || 0) + 1;
  }
  doc.entities = exp;
  return doc;
}

/* NURBS/B-spline evaluation (de Boor), sampled to a polyline. */
function evalSpline(cps, knots, deg, closed) {
  const n = cps.length;
  if (n < 2) return cps;
  if (!knots.length || knots.length !== n + deg + 1) {
    /* no valid knot vector: use uniform clamped knots */
    const k = [];
    for (let i = 0; i <= n + deg; i++) k.push(i <= deg ? 0 : (i >= n ? n - deg : i - deg));
    knots = k;
  }
  const t0 = knots[deg], t1 = knots[n];
  const span = t1 - t0;
  if (!(span > 0)) return cps;
  const N = Math.max(16, n * 8);
  const out = [];
  const basis = (i, p, u) => {
    const K = knots;
    if ((p === 0 && u >= K[i] && u < K[i + 1]) || (p === 0 && u === t1 && i === n - 1)) return 1;
    if (p === 0) return 0;
    let a = 0, b = 0;
    const d1 = K[i + p] - K[i];
    if (d1 > 0) a = (u - K[i]) / d1 * basis(i, p - 1, u);
    const d2 = K[i + p + 1] - K[i + 1];
    if (d2 > 0) b = (K[i + p + 1] - u) / d2 * basis(i + 1, p - 1, u);
    return a + b;
  };
  for (let s = 0; s <= N; s++) {
    const u = t0 + span * s / N;
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) {
      const b = basis(i, deg, u);
      x += b * cps[i][0]; y += b * cps[i][1];
    }
    out.push([x, y]);
  }
  return out;
}
/* bulge -> arc geometry. b>0 means counter-clockwise from p1 to p2. */
function segArc(p1, p2, b) {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
  const c = Math.hypot(dx, dy);
  if (c < 1e-12 || !b) return null;
  const theta = 4 * Math.atan(b);
  const r = (c / 2) / Math.sin(theta / 2);
  const h = (c / 2) / Math.tan(theta / 2);
  const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
  const px = -dy / c, py = dx / c;
  const cx = mx + px * h, cy = my + py * h;
  return { cx: cx, cy: cy, r: Math.abs(r), a0: Math.atan2(p1[1] - cy, p1[0] - cx), a1: Math.atan2(p2[1] - cy, p2[0] - cx), ccw: b > 0 };
}

const fmt = v => {
  if (!isFinite(v)) return '0';
  let s = (Math.round(v * 1e10) / 1e10).toString();
  return s;
};

// Convert a hatch boundary loop to polyline points (sampling arc/ellipse edges).
function hatchLoopPts(lp) {
  if (lp.pts && lp.pts.length > 2) return lp;
  const pts = [];
  for (const ed of (lp.edges || [])) {
    if (ed.t === 1) { if (!pts.length) pts.push([ed.x, ed.y]); pts.push([ed.x2, ed.y2]); }
    else if (ed.t === 2) { // arc: x,y center; r; a0,a1 degrees
      const span = Math.abs(((ed.a1 || 0) - (ed.a0 || 0)) * Math.PI / 180) || Math.PI * 2;
      const n = Math.max(6, Math.ceil(span / 0.15));
      for (let i = pts.length ? 1 : 0; i <= n; i++) {
        const a = (ed.a0 || 0) * Math.PI / 180 + (ed.ccw === false ? -1 : 1) * span * i / n;
        pts.push([ed.x + (ed.r || 0) * Math.cos(a), ed.y + (ed.r || 0) * Math.sin(a)]);
      }
    } else if (ed.t === 3) { // ellipse: x,y center; x2,y2 major vec; p0 ratio; a0,a1 degrees
      const rx = Math.hypot(ed.x2 || 0, ed.y2 || 0), rot = Math.atan2(ed.y2 || 0, ed.x2 || 0), ry = rx * (ed.p0 || 1);
      const span = Math.abs(((ed.a1 || 0) - (ed.a0 || 0)) * Math.PI / 180) || Math.PI * 2;
      const n = Math.max(8, Math.ceil(span / 0.15));
      for (let i = pts.length ? 1 : 0; i <= n; i++) {
        const t = (ed.a0 || 0) * Math.PI / 180 + span * i / n;
        const X = rx * Math.cos(t), Y = ry * Math.sin(t);
        pts.push([ed.x + X * Math.cos(rot) - Y * Math.sin(rot), ed.y + X * Math.sin(rot) + Y * Math.cos(rot)]);
      }
    }
  }
  return pts.length > 2 ? { poly: true, closed: lp.closed !== false, pts, bulges: pts.map(() => 0) } : null;
}

// Return a copy of doc with all block inserts exploded into plain entities.
// Used for DWG export: dxf2dwg (LibreDWG) does not write BLOCK definitions.
function flatten(doc) {
  const out = { layers: doc.layers || {}, blocks: {}, header: doc.header || {}, entities: [], paperEntities: [] };
  const cloneE = e => JSON.parse(JSON.stringify(e));
  const applyM = (e, m, s) => {
    const T = p => { const q = m(p[0], p[1]); return [q[0], q[1]]; };
    switch (e.type) {
      case 'line': { const a = T([e.x1, e.y1]), b = T([e.x2, e.y2]); e.x1 = a[0]; e.y1 = a[1]; e.x2 = b[0]; e.y2 = b[1]; break; }
      case 'circle': case 'arc': {
        const c = T([e.cx, e.cy]); e.cx = c[0]; e.cy = c[1]; e.r *= s;
        if (e.rotm) { e.a0 = (e.a0 || 0) + e.rotm; e.a1 = (e.a1 != null ? e.a1 : Math.PI * 2) + e.rotm; delete e.rotm; }
        break;
      }
      case 'ellipse': {
        // Sample into polyline under arbitrary transforms (keeps shape honest).
        const rx = e.rx || Math.hypot(e.majX || 0, e.majY || 0), ry = e.ry || rx * (e.ratio || 1), rot = e.rot || Math.atan2(e.majY || 0, e.majX || 1);
        const sa = e.sa || 0, ea = e.ea != null ? e.ea : Math.PI * 2;
        const n = Math.max(16, Math.ceil(Math.abs(ea - sa) / 0.1));
        const pts = [];
        for (let i = 0; i <= n; i++) {
          const t = sa + (ea - sa) * i / n;
          const X = rx * Math.cos(t), Y = ry * Math.sin(t);
          pts.push(T([e.cx + X * Math.cos(rot) - Y * Math.sin(rot), e.cy + X * Math.sin(rot) + Y * Math.cos(rot)]));
        }
        e.type = 'polyline'; e.points = pts; e.bulges = pts.map(() => 0); e.closed = Math.abs((ea - sa) - Math.PI * 2) < 1e-9;
        delete e.cx; delete e.cy; delete e.rx; delete e.ry; delete e.rot; delete e.sa; delete e.ea; delete e.majX; delete e.majY; delete e.ratio;
        break;
      }
      case 'polyline': e.points = (e.points || []).map(T); break;
      case 'text': { const q = T([e.x, e.y]); e.x = q[0]; e.y = q[1]; e.h *= s; e.rot = (e.rot || 0) + (e.rotm || 0); delete e.rotm; break; }
      case 'point': { const q = T([e.x, e.y]); e.x = q[0]; e.y = q[1]; break; }
      case 'solid': case 'face': e.pts = (e.pts || []).map(pp => { const q = T(pp); return pp.length > 2 ? [q[0], q[1], pp[2]] : q; }); break;
      case 'hatch': e.loops = (e.loops || []).map(hatchLoopPts).filter(Boolean).map(lp => { lp.pts = lp.pts.map(T); return lp; }); break;
      case 'spline': e.pts = (e.pts || []).map(T); break;
    }
    return e;
  };
  const expandInsert = (ins, m, depth, sink) => {
    const blk = (doc.blocks || {})[ins.name];
    if (!blk || depth > 8) return;
    const cos = Math.cos(ins.rot || 0), sin = Math.sin(ins.rot || 0);
    const local = (x, y) => {
      const X = (x - (blk.bx || 0)) * (ins.sx == null ? 1 : ins.sx), Y = (y - (blk.by || 0)) * (ins.sy == null ? 1 : ins.sy);
      return [ins.x + X * cos - Y * sin, ins.y + X * sin + Y * cos];
    };
    const m2 = m ? (x, y) => { const q = local(x, y); return m(q[0], q[1]); } : local;
    const s = Math.abs((ins.sx == null ? 1 : ins.sx) + (ins.sy == null ? 1 : ins.sy)) / 2;
    const rotm = ins.rot || 0;
    for (const be of blk.entities) {
      if (be.type === 'insert') expandInsert(be, m2, depth + 1, sink);
      else {
        const c = cloneE(be);
        if (c.attrib && c.tag && ins.attribs && ins.attribs[c.tag] != null) c.str = String(ins.attribs[c.tag]);
        c.rotm = (c.rotm || 0) + rotm;
        sink.push(applyM(c, m2, s));
      }
    }
  };
  // Note: nested scales compose multiplicatively via m2 point mapping; the
  // scalar s for radii/text height only tracks the top insert's scale, which
  // is accurate for the common single-level, uniform-scale case.
  for (const e of (doc.entities || [])) {
    if (e.type === 'insert') expandInsert(e, null, 0, out.entities);
    else if (e.type !== 'viewport') out.entities.push(cloneE(e));
  }
  for (const e of (doc.paperEntities || [])) {
    if (e.type === 'insert') expandInsert(e, null, 0, out.paperEntities);
    else if (e.type !== 'viewport') out.paperEntities.push(cloneE(e));
  }
  return out;
}

function writeEntity(p, e) {
  if (e.dim || e.type === 'viewport') return;
  if (e.type === 'hatch') {
    const lay = e.layer || '0';
    // Convert edge-type loops (from DWG imports) into polyline loops; dxf2dwg
    // and some other readers reject edge-boundary paths.
    const loops = (e.loops || []).map(hatchLoopPts).filter(lp => lp && lp.pts && lp.pts.length > 2);
    if (!loops.length) return;
    p(0, 'HATCH'); p(8, lay);
    if (e.color !== undefined && e.color !== 256) p(62, e.color);
    p(10, '0'); p(20, '0'); p(30, '0'); p(210, '0'); p(220, '0'); p(230, '1');
    p(2, e.solid ? 'SOLID' : (e.pattern || 'ANSI31'));
    p(70, e.solid ? 1 : 0); p(71, 0); p(91, loops.length);
    for (const lp of loops) {
      p(92, 2); p(72, (lp.bulges || []).some(b => b) ? 1 : 0); p(73, lp.closed === false ? 0 : 1);
      p(93, lp.pts.length);
      for (let j = 0; j < lp.pts.length; j++) {
        p(10, fmt(lp.pts[j][0])); p(20, fmt(lp.pts[j][1]));
        if ((lp.bulges || []).some(b => b)) p(42, fmt((lp.bulges || [])[j] || 0));
      }
      p(97, 0);
    }
    if (!e.solid) {
      p(75, 0); p(76, 1); p(52, fmt((e.angle || 0) * 180 / Math.PI)); p(41, fmt(e.scale || 1));
      p(77, 0); p(78, 1); p(53, fmt((e.angle || 0) * 180 / Math.PI));
      p(43, '0'); p(44, '0'); p(45, '0'); p(46, fmt(0.125 * (e.scale || 1))); p(79, 0);
    }
    p(98, 0);
    return;
  }
  const lay = e.layer || '0';
  const col = (e.color !== undefined && e.color !== 256) ? e.color : null;
  const common = () => {
    if (col) p(62, col);
    if (e.linetype) p(6, e.linetype);
    if (e.linewt != null) p(370, e.linewt);
    if (e.ltscale != null && e.ltscale !== 1) p(48, fmt(e.ltscale));
  };
  switch (e.type) {
    case 'line':
      p(0, 'LINE'); p(8, lay); common();
      p(10, fmt(e.x1)); p(20, fmt(e.y1)); p(30, fmt(e.z1 || 0));
      p(11, fmt(e.x2)); p(21, fmt(e.y2)); p(31, fmt(e.z2 || 0));
      break;
    case 'xline': case 'ray': {
      p(0, e.type === 'xline' ? 'XLINE' : 'RAY'); p(8, lay); common();
      p(100, e.type === 'xline' ? 'AcDbXline' : 'AcDbRay');
      p(10, fmt(e.x)); p(20, fmt(e.y)); p(30, '0');
      const L = Math.hypot(e.dx, e.dy) || 1;
      p(11, fmt(e.dx / L)); p(21, fmt(e.dy / L)); p(31, '0');
      break;
    }
    case 'circle':
      p(0, 'CIRCLE'); p(8, lay); common();
      p(10, fmt(e.cx)); p(20, fmt(e.cy)); p(30, '0'); p(40, fmt(e.r));
      break;
    case 'arc': {
      let a1 = e.a1;
      while (a1 < e.a0) a1 += Math.PI * 2;
      p(0, 'ARC'); p(8, lay); common();
      p(10, fmt(e.cx)); p(20, fmt(e.cy)); p(30, '0'); p(40, fmt(e.r));
      p(50, fmt(e.a0 * 180 / Math.PI)); p(51, fmt(a1 * 180 / Math.PI));
      break;
    }
    case 'polyline': {
      p(0, 'LWPOLYLINE'); p(8, lay); common();
      p(90, e.points.length); p(70, e.closed ? 1 : 0);
      const hasB = (e.bulges || []).some(b => b);
      for (let j = 0; j < e.points.length; j++) {
        p(10, fmt(e.points[j][0])); p(20, fmt(e.points[j][1]));
        if (hasB) p(42, fmt((e.bulges || [])[j] || 0));
      }
      break;
    }
    case 'ellipse':
      p(0, 'ELLIPSE'); p(8, lay); common();
      p(10, fmt(e.cx)); p(20, fmt(e.cy)); p(30, '0');
      p(11, fmt(e.mx)); p(21, fmt(e.my)); p(31, '0');
      p(40, fmt(e.ratio)); p(41, fmt(e.a0)); p(42, fmt(e.a1));
      break;
    case 'text':
      if (e.mtext || (e.str || '').indexOf('\n') >= 0) {
        p(0, 'MTEXT'); p(8, lay); common();
        p(10, fmt(e.x)); p(20, fmt(e.y)); p(30, '0');
        p(40, fmt(e.h || 2.5)); p(41, fmt(e.w || 0)); p(71, 1); p(72, 1);
        const body = (e.str || '').replace(/\n/g, '\\P');
        for (let j = 0; j < body.length; j += 250) {
          const chunk = body.substr(j, 250);
          if (j + 250 < body.length) { p(3, chunk); } else { p(1, chunk); }
        }
        p(50, fmt((e.rot || 0) * 180 / Math.PI));
        break;
      }
      p(0, 'TEXT'); p(8, lay); common();
      p(10, fmt(e.x)); p(20, fmt(e.y)); p(30, '0');
      p(40, fmt(e.h)); p(1, (e.str || '').replace(/\n/g, ' '));
      p(50, fmt((e.rot || 0) * 180 / Math.PI));
      break;
    case 'point':
      p(0, 'POINT'); p(8, lay); common();
      p(10, fmt(e.x)); p(20, fmt(e.y)); p(30, '0');
      break;
    case 'solid': {
      p(0, 'SOLID'); p(8, lay); common();
      const q = e.pts;
      const c3 = q[2] || q[1], c4 = q[3] || q[2] || q[1];
      /* write in DXF zigzag convention: 10,11 = first edge; 12 = third corner (beside first), 13 = fourth */
      p(10, fmt(q[0][0])); p(20, fmt(q[0][1])); p(30, fmt(q[0][2] || 0));
      p(11, fmt(q[1][0])); p(21, fmt(q[1][1])); p(31, fmt(q[1][2] || 0));
      p(12, fmt(c4[0])); p(22, fmt(c4[1])); p(32, fmt(c4[2] || 0));
      p(13, fmt(c3[0])); p(23, fmt(c3[1])); p(33, fmt(c3[2] || 0));
      break;
    }
    case 'insert':
      p(0, 'INSERT'); p(8, lay); common();
      p(2, e.name);
      p(10, fmt(e.x)); p(20, fmt(e.y)); p(30, '0');
      p(41, fmt(e.sx == null ? 1 : e.sx)); p(42, fmt(e.sy == null ? 1 : e.sy));
      p(50, fmt((e.rot || 0) * 180 / Math.PI));
      break;
    case 'face': {
      p(0, '3DFACE'); p(8, lay); common();
      const q = e.pts;
      const q3 = q[3] || q[2];
      p(10, fmt(q[0][0])); p(20, fmt(q[0][1])); p(30, fmt(q[0][2] || 0));
      p(11, fmt(q[1][0])); p(21, fmt(q[1][1])); p(31, fmt(q[1][2] || 0));
      p(12, fmt(q[2][0])); p(22, fmt(q[2][1])); p(32, fmt(q[2][2] || 0));
      p(13, fmt(q3[0])); p(23, fmt(q3[1])); p(33, fmt(q3[2] || 0));
      break;
    }
  }
}

function write(doc) {
  const L = [];
  const p = (c, v) => { L.push(String(c)); L.push(String(v)); };
  p(0, 'SECTION'); p(2, 'HEADER');
  p(9, '$ACADVER'); p(1, 'AC1015');
  p(9, '$INSUNITS'); p(70, doc.header && doc.header.insunits != null ? doc.header.insunits : 4);
  p(9, '$LTSCALE'); p(40, doc.header && doc.header.ltscale != null ? doc.header.ltscale : 1);
  p(0, 'ENDSEC');
  const LTYPES = { DASHED: [1.25, -0.625], HIDDEN: [0.625, -0.3125], CENTER: [3.125, -0.625, 0.625, -0.625], DASHDOT: [1.25, -0.625, 0, -0.625], DOT: [0, -0.625], PHANTOM: [3.125, -0.625, 0.625, -0.625, 0, -0.625] };
  const usedLts = new Set();
  doc.entities.forEach(e => { if (e.linetype) usedLts.add(e.linetype); });
  Object.keys(doc.layers).forEach(n => { if (doc.layers[n].linetype) usedLts.add(doc.layers[n].linetype); });
  (doc.paperEntities || []).forEach(e => { if (e.linetype) usedLts.add(e.linetype); });
  const ltList = [...usedLts].filter(n => LTYPES[n]);
  p(0, 'SECTION'); p(2, 'TABLES');
  p(0, 'TABLE'); p(2, 'LTYPE'); p(70, ltList.length + 1);
  p(0, 'LTYPE'); p(2, 'CONTINUOUS'); p(70, 0); p(3, 'Solid line'); p(72, 65); p(73, 0); p(40, 0);
  for (const ln of ltList) {
    const pat = LTYPES[ln];
    p(0, 'LTYPE'); p(2, ln); p(70, 0); p(3, ''); p(72, 65); p(73, pat.length); p(40, pat.reduce((a, b) => a + Math.abs(b), 0));
    pat.forEach(v => p(49, v));
  }
  p(0, 'ENDTAB');
  const layers = Object.keys(doc.layers);
  p(0, 'TABLE'); p(2, 'LAYER'); p(70, layers.length);
  for (const name of layers) {
    const l = doc.layers[name];
    p(0, 'LAYER'); p(2, name);
    p(70, l.visible === false ? 1 : 0);
    p(62, Math.abs(l.color == null ? 7 : l.color));
    p(6, l.linetype || 'CONTINUOUS');
    if (l.linewt != null) p(370, l.linewt);
  }
  p(0, 'ENDTAB');
  const blockNames = Object.keys(doc.blocks || {}).filter(b => b.charAt(0) !== '*');
  p(0, 'TABLE'); p(2, 'BLOCK_RECORD'); p(70, blockNames.length + 2);
  p(0, 'BLOCK_RECORD'); p(2, '*Model_Space'); p(70, 0);
  p(0, 'BLOCK_RECORD'); p(2, '*Paper_Space'); p(70, 0);
  for (const bn of blockNames) { p(0, 'BLOCK_RECORD'); p(2, bn); p(70, 0); }
  p(0, 'ENDTAB'); p(0, 'ENDSEC');
  const blocks = doc.blocks || {};
  const usedBlocks = Object.keys(blocks).filter(b => b.charAt(0) !== '*' &&
    doc.entities.some(e => e.type === 'insert' && e.name === b));
  if (usedBlocks.length) {
    p(0, 'SECTION'); p(2, 'BLOCKS');
    for (const bn of usedBlocks) {
      const blk = blocks[bn];
      p(0, 'BLOCK'); p(8, '0'); p(2, bn); p(70, 0);
      p(10, fmt(blk.bx || 0)); p(20, fmt(blk.by || 0)); p(30, '0'); p(3, bn);
      for (const be of blk.entities) writeEntity(p, be);
      p(0, 'ENDBLK'); p(8, '0');
    }
    p(0, 'ENDSEC');
  }
  p(0, 'SECTION'); p(2, 'ENTITIES');
  for (const e of doc.entities) writeEntity(p, e);
  for (const e of (doc.paperEntities || [])) {
    if (e.type === 'viewport') continue;
    const pre = L.length;
    writeEntity(p, e);
    if (L.length > pre) L.splice(pre + 2, 0, '67', '1');
  }
  p(0, 'ENDSEC');
  p(0, 'EOF');
  return L.join('\n');
}

const DXF = { parse: parse, write: write, flatten: flatten, segArc: segArc, aciToHex: aciToHex, hexToNearestAci: hexToNearestAci };
if (typeof module !== 'undefined' && module.exports) module.exports = DXF;
global.DXF = DXF;
})(typeof window !== 'undefined' ? window : globalThis);
