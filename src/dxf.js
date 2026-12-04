/* RezzigCAD - dxf.js
   ASCII DXF parser and writer. Written from scratch (MIT).
   Reads:  LINE, LWPOLYLINE, POLYLINE/VERTEX (with bulges), CIRCLE, ARC,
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
    let closed = false, layer = '0', color, lt, lw, pap;
    while (i < pairs.length && pairs[i][0] !== 0) {
      if (pairs[i][0] === 70) closed = (parseInt(pairs[i][1]) & 1) === 1;
      else if (pairs[i][0] === 8) layer = pairs[i][1];
      else if (pairs[i][0] === 62) color = parseInt(pairs[i][1]);
      else if (pairs[i][0] === 6 && pairs[i][1].toUpperCase() !== 'BYLAYER') lt = pairs[i][1].toUpperCase();
      else if (pairs[i][0] === 370) lw = parseInt(pairs[i][1]);
      else if (pairs[i][0] === 67 && pairs[i][1] === '1') pap = true;
      i++;
    }
    const pts = [], bulges = [];
    while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'VERTEX') {
      i++;
      let x = 0, y = 0, b = 0;
      while (i < pairs.length && pairs[i][0] !== 0) {
        if (pairs[i][0] === 10) x = num(pairs[i][1]);
        else if (pairs[i][0] === 20) y = num(pairs[i][1]);
        else if (pairs[i][0] === 42) b = num(pairs[i][1]);
        i++;
      }
      pts.push([x, y]); bulges.push(b);
    }
    if (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'SEQEND') {
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) i++;
    }
    if (pts.length < 2) return [null, i, null];
    const e = { type: 'polyline', points: pts, bulges: bulges, closed: closed, layer: layer };
    if (color !== undefined && color !== 256) e.color = color;
    if (lt) e.linetype = lt;
    if (lw !== undefined) e.linewt = lw;
    if (pap) e.paper = true;
    return [e, i, null];
  }
  const r = collect(pairs, i);
  const map = r[0], multi = r[1];
  i = r[2];
  const f = k => num(map[k]);
  const has = k => map[k] !== undefined;
  let e = null;
  switch (name) {
    case 'LINE': e = { type: 'line', x1: f(10), y1: f(20), x2: f(11), y2: f(21) }; break;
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
      e = { type: 'text', x: f(10), y: f(20), h: f(40) || 2.5, str: s, rot: f(50) * Math.PI / 180, mtext: true };
      break;
    }
    case 'SOLID':
    case 'TRACE':
      e = { type: 'solid', pts: solidPts([f(10), f(20)], [f(11), f(21)], [f(13), f(23)], [f(12), f(22)]) };
      break;
    case '3DFACE':
      e = { type: 'face', pts: solidPts([f(10), f(20)], [f(11), f(21)], [f(12), f(22)], [f(13), f(23)]) };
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
      const xs = multi[10] || [], ys = multi[20] || [];
      const pts = xs.map((x, j) => [num(x), ys[j] != null ? num(ys[j]) : 0]);
      if (pts.length < 2) return [null, i, null];
      e = { type: 'polyline', points: pts, bulges: pts.map(() => 0), closed: false, approx: true };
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
        if (pr[0]) blk.entities.push(pr[0]);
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
                if (pr[0].paper) { doc.paper++; doc.paperEntities.push(pr[0]); }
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
  return doc;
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

function writeEntity(p, e) {
  if (e.dim || e.type === 'hatch' || e.type === 'xline' || e.type === 'ray' || e.type === 'viewport') return;
  const lay = e.layer || '0';
  const col = (e.color !== undefined && e.color !== 256) ? e.color : null;
  const common = () => {
    if (col) p(62, col);
    if (e.linetype) p(6, e.linetype);
    if (e.linewt != null) p(370, e.linewt);
  };
  switch (e.type) {
    case 'line':
      p(0, 'LINE'); p(8, lay); common();
      p(10, fmt(e.x1)); p(20, fmt(e.y1)); p(30, '0');
      p(11, fmt(e.x2)); p(21, fmt(e.y2)); p(31, '0');
      break;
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
      p(10, fmt(q[0][0])); p(20, fmt(q[0][1])); p(30, '0');
      p(11, fmt(q[1][0])); p(21, fmt(q[1][1])); p(31, '0');
      p(12, fmt(c4[0])); p(22, fmt(c4[1])); p(32, '0');
      p(13, fmt(c3[0])); p(23, fmt(c3[1])); p(33, '0');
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
      p(10, fmt(q[0][0])); p(20, fmt(q[0][1])); p(30, '0');
      p(11, fmt(q[1][0])); p(21, fmt(q[1][1])); p(31, '0');
      p(12, fmt(q[2][0])); p(22, fmt(q[2][1])); p(32, '0');
      p(13, fmt(q[3][0])); p(23, fmt(q[3][1])); p(33, '0');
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

const DXF = { parse: parse, write: write, segArc: segArc, aciToHex: aciToHex, hexToNearestAci: hexToNearestAci };
if (typeof module !== 'undefined' && module.exports) module.exports = DXF;
global.DXF = DXF;
})(typeof window !== 'undefined' ? window : globalThis);
