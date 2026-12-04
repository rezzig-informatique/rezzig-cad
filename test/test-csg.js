/* Node tests for src/csg.js - volume oracles on booleans of closed meshes. */
'use strict';
const CSG = require('../src/csg.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); } }
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-6); }

function boxFaces(x0, y0, z0, x1, y1, z1) {
  const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const F = [];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let j = 0; j < 4; j++) {
    const q1 = c[j], q2 = c[(j + 1) % 4];
    F.push({ type: 'face', layer: '0', pts: [[q1[0], q1[1], z0], [q2[0], q2[1], z0], [q2[0], q2[1], z1], [q1[0], q1[1], z1]] });
    F.push({ type: 'face', layer: '0', pts: [[cx, cy, z1], [q1[0], q1[1], z1], [q2[0], q2[1], z1]] });
    F.push({ type: 'face', layer: '0', pts: [[cx, cy, z0], [q2[0], q2[1], z0], [q1[0], q1[1], z0]] });
  }
  return F;
}

const A = boxFaces(0, 0, 0, 10, 10, 10);
const B = boxFaces(5, 0, 0, 15, 10, 10);
/* volumes: each box 1000, overlap 500 */
ok(near(Math.abs(CSG.meshVolume(A)), 1000, 1), 'box volume 1000');
const U = CSG.csgOp(A, B, 'union');
ok(near(Math.abs(CSG.meshVolume(U)), 1500, 5), 'union volume 1500 (got ' + Math.abs(CSG.meshVolume(U)).toFixed(2) + ')');
const S = CSG.csgOp(A, B, 'subtract');
ok(near(Math.abs(CSG.meshVolume(S)), 500, 5), 'subtract volume 500 (got ' + Math.abs(CSG.meshVolume(S)).toFixed(2) + ')');
const I = CSG.csgOp(A, B, 'intersect');
ok(near(Math.abs(CSG.meshVolume(I)), 500, 5), 'intersect volume 500 (got ' + Math.abs(CSG.meshVolume(I)).toFixed(2) + ')');
/* positive signed volume => outward normals */
ok(CSG.meshVolume(U) > 0 && CSG.meshVolume(S) > 0 && CSG.meshVolume(I) > 0, 'outward orientation');
/* layer preserved */
ok(U.every(f => f.layer === '0'), 'layer preserved');
/* disjoint boxes: union = sum, subtract = A, intersect empty */
const C = boxFaces(100, 0, 0, 110, 10, 10);
ok(near(Math.abs(CSG.meshVolume(CSG.csgOp(A, C, 'union'))), 2000, 5), 'disjoint union 2000');
ok(Math.abs(CSG.meshVolume(CSG.csgOp(A, C, 'intersect'))) < 1, 'disjoint intersect ~0');
/* sphere-box boolean sanity: volume within analytic bounds */
function sphereFaces(cx, cy, cz, r, nu, nv) {
  const F = [];
  const P = (u, v) => [cx + r * Math.sin(v) * Math.cos(u), cy + r * Math.sin(v) * Math.sin(u), cz + r * Math.cos(v)];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u1 = i / nu * Math.PI * 2, u2 = (i + 1) / nu * Math.PI * 2;
    const v1 = j / nv * Math.PI, v2 = (j + 1) / nv * Math.PI;
    if (j === 0) F.push({ type: 'face', layer: '0', pts: [P(0, 0), P(u1, v2), P(u2, v2)] });
    else if (j === nv - 1) F.push({ type: 'face', layer: '0', pts: [P(0, Math.PI), P(u2, v1), P(u1, v1)] });
    else F.push({ type: 'face', layer: '0', pts: [P(u1, v1), P(u1, v2), P(u2, v2), P(u2, v1)] });
  }
  return F;
}
const sph = sphereFaces(0, 0, 0, 5, 24, 12);
const sphVol = Math.abs(CSG.meshVolume(sph));
ok(near(sphVol, 4 / 3 * Math.PI * 125, 4 / 3 * Math.PI * 125 * 0.05), 'sphere volume ~523.6 (got ' + sphVol.toFixed(1) + ')');
const halfBox = boxFaces(0, -10, -10, 10, 10, 10);
const capVol = Math.abs(CSG.meshVolume(CSG.csgOp(sph, halfBox, 'intersect')));
ok(near(capVol, sphVol / 2, sphVol * 0.06), 'sphere-half intersect ~half volume (got ' + capVol.toFixed(1) + ')');
/* containment oracle (ray parity) */
function rayHit(o, d, t) {
  const e1 = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]];
  const e2 = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]];
  const px = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * px[0] + e1[1] * px[1] + e1[2] * px[2];
  if (Math.abs(det) < 1e-12) return false;
  const inv = 1 / det;
  const tv = [o[0] - t[0][0], o[1] - t[0][1], o[2] - t[0][2]];
  const u = (tv[0] * px[0] + tv[1] * px[1] + tv[2] * px[2]) * inv;
  if (u < 1e-9 || u > 1 - 1e-9) return false;
  const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 1e-9 || u + v > 1 - 1e-9) return false;
  return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv > 1e-9;
}
function inside(faces, p) {
  const dirs = [[1, 0.319, 0.731], [0.271, 1, 0.519], [0.613, 0.371, 1]];
  let votes = 0;
  dirs.forEach(d => { let n = 0; CSG.facesToPolys(faces).forEach(pl => { if (rayHit(p, d, pl.pts)) n++; }); if (n % 2 === 1) votes++; });
  return votes >= 2;
}
ok(inside(U, [2.5, 5, 5]) && inside(U, [7.5, 5, 5]) && inside(U, [12.5, 5, 5]) && !inside(U, [50, 50, 50]), 'union containment');
ok(inside(S, [2.5, 5, 5]) && !inside(S, [7.5, 5, 5]) && !inside(S, [12.5, 5, 5]), 'subtract containment');
ok(!inside(I, [2.5, 5, 5]) && inside(I, [7.5, 5, 5]) && !inside(I, [12.5, 5, 5]), 'intersect containment');
ok(inside(CSG.csgOp(sph, halfBox, 'intersect'), [2, 0, 0]) && !inside(CSG.csgOp(sph, halfBox, 'intersect'), [-2, 0, 0]), 'sphere-half containment');
console.log('RESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
