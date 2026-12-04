/* Node tests for src/webgl3d.js pure math + mesh building (no GL needed). */
'use strict';
const W = require('../src/webgl3d.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); } }
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-6); }

/* hexToRgb */
const c = W.hexToRgb('#ff8000');
ok(near(c[0], 1) && near(c[1], 128 / 255) && near(c[2], 0), 'hexToRgb #ff8000');
ok(Array.isArray(W.hexToRgb('bogus')), 'hexToRgb fallback');

/* faceNormal: triangle in XY plane -> +Z */
const n = W._faceNormal([0, 0, 0], [1, 0, 0], [0, 1, 0]);
ok(near(n[2], 1) && near(n[0], 0) && near(n[1], 0), 'faceNormal +Z');

/* viewMats: camera on +Z looking down at origin */
const mats = W.viewMats(0, Math.PI / 2, 100, [0, 0, 0], 1.5);
ok(near(mats.eye[2], 100, 1e-4) && near(mats.eye[0], 0, 1e-4), 'viewMats top eye');

/* m4invert: invert(proj*view), transform origin to clip and back */
const inv = W._m4invert(mulMats(mats.proj, mats.view));
ok(!!inv, 'm4invert exists');
function mulMats(a, b) {
  const o = new Array(16);
  for (let cc = 0; cc < 4; cc++) for (let r = 0; r < 4; r++) {
    o[cc * 4 + r] = a[r] * b[cc * 4] + a[4 + r] * b[cc * 4 + 1] + a[8 + r] * b[cc * 4 + 2] + a[12 + r] * b[cc * 4 + 3];
  }
  return o;
}
if (inv) {
  const m = mulMats(mats.proj, mats.view);
  const x = 10, y = -20, z = 5;
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  const nx = cx / cw, ny = cy / cw, nz = cz / cw;
  const X = inv[0] * nx + inv[4] * ny + inv[8] * nz + inv[12];
  const Y = inv[1] * nx + inv[5] * ny + inv[9] * nz + inv[13];
  const Z = inv[2] * nx + inv[6] * ny + inv[10] * nz + inv[14];
  const Ww = inv[3] * nx + inv[7] * ny + inv[11] * nz + inv[15];
  ok(near(X / Ww, x, 1e-3) && near(Y / Ww, y, 1e-3) && near(Z / Ww, z, 1e-3), 'proj*view invert round-trip');
}

/* buildMesh: one face -> 2 triangles (quad fan), one line -> 1 segment */
const ents = [
  { type: 'face', pts: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]] },
  { type: 'line', x1: 0, y1: 0, z1: 0, x2: 5, y2: 5, z2: 3 }
];
const mesh = W.buildMesh(ents, () => '#ffffff', e => e.points, () => [], () => []);
ok(mesh.triCount === 2, 'buildMesh quad -> 2 triangles');
ok(mesh.segCount === 1, 'buildMesh line -> 1 segment');
ok(mesh.triN.length === mesh.tri.length, 'normals per vertex');
ok(mesh.triId[0] === 0 && mesh.segId[0] === 1, 'pick ids track entity index');
/* normals of the quad face point +Z */
ok(near(mesh.triN[2], 1) && near(mesh.triN[5], 1), 'quad normals +Z');

/* meshBBox */
const bb = W.meshBBox(mesh);
ok(bb && near(bb.ctr[0], 5) && near(bb.max[2], 3), 'meshBBox');
ok(W.meshBBox({ tri: new Float32Array(0), seg: new Float32Array(0) }) === null, 'meshBBox empty null');

/* polyline flatten passthrough */
const mesh2 = W.buildMesh([{ type: 'polyline', points: [[0, 0], [10, 0], [10, 10]], closed: false }],
  () => '#ff0000', e => e.points, () => [], () => []);
ok(mesh2.segCount === 2, 'polyline -> 2 segments');

console.log('RESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
