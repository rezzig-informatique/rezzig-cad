const path=require('path');
const os=require('os');
// Node test for dxf.js parser/writer roundtrip.
const DXF = require('../src/dxf.js');
const fs = require('fs');

const sample = `0
SECTION
2
HEADER
9
$ACADVER
1
AC1021
9
$INSUNITS
70
4
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
3
0
LAYER
2
Walls
70
0
62
1
6
CONTINUOUS
0
LAYER
2
Doors
70
0
62
3
6
CONTINUOUS
0
LAYER
2
Hidden
70
1
62
5
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
8
0
2
Chair
70
0
10
0.0
20
0.0
30
0.0
3
Chair
0
CIRCLE
8
0
10
0.5
20
0.5
30
0.0
40
0.5
0
LINE
8
0
10
0.0
20
1.0
30
0.0
11
1.0
21
1.0
31
0.0
0
ENDBLK
8
0
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
Walls
10
0.0
20
0.0
30
0.0
11
10.0
21
0.0
31
0.0
0
LWPOLYLINE
8
Walls
90
4
70
1
10
0.0
20
0.0
42
0.0
10
10.0
20
0.0
42
0.5
10
10.0
20
8.0
42
0.0
10
0.0
20
8.0
42
-0.3
0
POLYLINE
8
Walls
66
1
70
1
0
VERTEX
8
Walls
10
20.0
20
20.0
42
0.4
0
VERTEX
8
Walls
10
25.0
20
20.0
42
0.0
0
VERTEX
8
Walls
10
25.0
20
25.0
42
0.0
0
SEQEND
0
CIRCLE
8
Doors
10
5.0
20
4.0
30
0.0
40
1.2
0
ARC
8
Doors
10
3.0
20
0.0
30
0.0
40
2.0
50
0.0
51
90.0
0
ELLIPSE
8
Doors
10
6.0
20
6.0
30
0.0
11
2.0
21
0.0
31
0.0
40
0.5
41
0.0
42
6.283185307
0
TEXT
8
Doors
10
1.0
20
9.0
30
0.0
40
1.5
1
Room 101
50
0.0
0
MTEXT
8
Doors
10
4.0
20
9.0
30
0.0
40
1.0
3
{\\fArial;Hel
3
lo\\PWorld}
0
POINT
8
Doors
10
7.0
20
7.0
30
0.0
0
SOLID
8
Doors
10
0.0
20
0.0
30
0.0
11
1.0
21
0.0
31
0.0
12
0.0
22
1.0
32
0.0
13
1.0
23
1.0
33
0.0
0
SPLINE
8
Doors
70
8
71
3
10
0.0
20
0.0
30
0.0
10
1.0
20
2.0
30
0.0
10
3.0
20
1.0
30
0.0
0
INSERT
8
Doors
2
Chair
10
8.0
20
8.0
30
0.0
41
2.0
42
2.0
50
45.0
0
HATCH
8
Walls
10
0.0
20
0.0
30
0.0
0
DIMENSION
8
Walls
10
1.0
20
1.0
30
0.0
0
ENDSEC
0
EOF
`;

const doc = DXF.parse(sample);
let fails = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + label);
  if (!cond) fails++;
}

check('layers parsed (Walls, Doors, Hidden)', !!doc.layers['Walls'] && !!doc.layers['Doors'] && !!doc.layers['Hidden']);
check('layer Walls color=1 (red)', doc.layers['Walls'] && doc.layers['Walls'].color === 1);
check('layer Hidden not visible (frozen)', doc.layers['Hidden'] && doc.layers['Hidden'].visible === false);
check('block Chair with 2 entities', doc.blocks['Chair'] && doc.blocks['Chair'].entities.length === 2);
check('entity count = 12 (14 minus HATCH/DIMENSION skipped)', doc.entities.length === 12);
check('skipped HATCH + DIMENSION counted', doc.skipped['HATCH'] === 1 && doc.skipped['DIMENSION'] === 1);

const byType = t => doc.entities.filter(e => e.type === t);
check('LINE ok', byType('line').length === 1 && byType('line')[0].x2 === 10);
const pl = byType('polyline').find(p => p.closed && p.points.length === 4);
check('LWPOLYLINE 4 pts closed with bulge 0.5', !!pl && Math.abs(pl.bulges[1] - 0.5) < 1e-12 && Math.abs(pl.bulges[3] + 0.3) < 1e-12);
const op = byType('polyline').find(p => p.points.length === 3);
check('old POLYLINE/VERTEX 3 pts closed bulge 0.4', !!op && op.closed && Math.abs(op.bulges[0] - 0.4) < 1e-12);
check('ARC angles deg->rad', Math.abs(byType('arc')[0].a1 - Math.PI / 2) < 1e-9);
check('ELLIPSE ratio 0.5', Math.abs(byType('ellipse')[0].ratio - 0.5) < 1e-12);
check('TEXT content', byType('text').some(t => t.str === 'Room 101'));
check('MTEXT stripped -> "Hello\\nWorld"', byType('text').some(t => t.str === 'Hello\nWorld'));
check('SPLINE approximated as 3-point polyline', byType('polyline').some(p => p.approx && p.points.length === 3));
check('INSERT Chair scale 2 rot 45', byType('insert').length === 1 && byType('insert')[0].sx === 2 && Math.abs(byType('insert')[0].rot - Math.PI / 4) < 1e-9);
check('SOLID quad', byType('solid').length === 1 && byType('solid')[0].pts.length === 4);
check('INSUNITS=4', doc.header.insunits === 4);

// bulge geometry sanity: quarter-circle bulge tan(22.5 deg) on unit chord => r = 0.5/sin(45 deg)
const arc = DXF.segArc([0, 0], [1, 0], Math.tan(Math.PI / 8));
check('segArc quarter-circle bulge gives r=sqrt(2)/2', !!arc && Math.abs(arc.r - Math.SQRT1_2) < 1e-9 && arc.ccw === true);
const sem = DXF.segArc([0, 0], [1, 0], 1);
check('segArc bulge=1 gives semicircle r=0.5', !!sem && Math.abs(sem.r - 0.5) < 1e-9);
const arc2 = DXF.segArc([0, 0], [1, 0], -1);
check('segArc negative bulge clockwise', !!arc2 && arc2.ccw === false);

// roundtrip
const out = DXF.write(doc);
const doc2 = DXF.parse(out);
check('roundtrip entity count preserved', doc2.entities.length === doc.entities.length);
check('roundtrip layers preserved', !!doc2.layers['Walls'] && !!doc2.layers['Doors']);
check('roundtrip block Chair preserved', !!doc2.blocks['Chair']);
check('roundtrip bulges preserved', (() => {
  const p2 = doc2.entities.find(e => e.type === 'polyline' && e.points.length === 4);
  return !!p2 && Math.abs(p2.bulges[1] - 0.5) < 1e-6;
})());
check('roundtrip arc preserved', doc2.entities.some(e => e.type === 'arc'));
check('roundtrip insert preserved', doc2.entities.some(e => e.type === 'insert' && e.name === 'Chair'));

// CRLF tolerance
const doc3 = DXF.parse(sample.replace(/\n/g, '\r\n'));
check('CRLF line endings parse identically', doc3.entities.length === doc.entities.length);

// garbage tolerance
const doc4 = DXF.parse('junk\n0\nEOF\n');
check('garbage file does not crash', !!doc4 && doc4.entities.length === 0);

// flatten: inserts explode into block entities
const fdoc = DXF.flatten(doc);
check('flatten removes inserts', !fdoc.entities.some(e => e.type === 'insert'));
check('flatten keeps model entities', fdoc.entities.some(e => e.type === 'polyline'));
check('flatten emits block contents', fdoc.entities.length > doc.entities.length);

// flatten: scaled insert scales block geometry
const fdoc2 = DXF.flatten({ layers: {}, header: {}, entities: [{ type: 'insert', name: 'B', x: 10, y: 20, sx: 2, sy: 2, rot: 0 }],
  blocks: { B: { name: 'B', bx: 0, by: 0, entities: [{ type: 'line', x1: 0, y1: 0, x2: 5, y2: 0, layer: '0' }] } } });
check('flatten applies insert scale+offset', (() => {
  const l = fdoc2.entities.find(e => e.type === 'line');
  return !!l && Math.abs(l.x2 - 20) < 1e-9 && Math.abs(l.y1 - 20) < 1e-9;
})());

// hatch edge loops convert to polyline loops on write
const hdoc = { layers: {}, blocks: {}, header: {}, entities: [{ type: 'hatch', layer: '0', solid: true, pattern: 'SOLID',
  loops: [{ poly: false, closed: true, pts: [], bulges: [], edges: [
    { t: 1, ccw: true, x: 0, y: 0, x2: 10, y2: 0 }, { t: 1, ccw: true, x: 10, y: 0, x2: 10, y2: 10 },
    { t: 1, ccw: true, x: 10, y: 10, x2: 0, y2: 10 }, { t: 1, ccw: true, x: 0, y: 10, x2: 0, y2: 0 }] }] }] };
const hrt = DXF.parse(DXF.write(hdoc));
check('hatch edge loops survive write', hrt.entities.some(e => e.type === 'hatch' && e.loops.length === 1));

// mtext write/parse roundtrip
const mdoc = { layers: {}, blocks: {}, header: {}, entities: [{ type: 'text', mtext: true, x: 5, y: 6, h: 3, w: 40, str: 'سطر أول\nسطر ثانٍ', rot: 0, layer: '0' }] };
const mrt = DXF.parse(DXF.write(mdoc));
check('mtext roundtrip', (() => {
  const t = mrt.entities.find(e => e.type === 'text' && e.mtext);
  return !!t && t.str.indexOf('\n') >= 0 && Math.abs(t.w - 40) < 1e-9;
})());

// 3dface z roundtrip
const zdoc = { layers: {}, blocks: {}, header: {}, entities: [{ type: 'face', layer: '0', pts: [[0, 0, 0], [10, 0, 0], [10, 10, 5], [0, 10, 5]] }] };
const zrt = DXF.parse(DXF.write(zdoc));
check('3dface z roundtrip', (() => {
  const f = zrt.entities.find(e => e.type === 'face');
  return !!f && Math.abs((f.pts[2][2] || 0) - 5) < 1e-9;
})());

// linetype scale roundtrip
const ldoc = { layers: {}, blocks: {}, header: {}, entities: [{ type: 'line', layer: '0', x1: 0, y1: 0, x2: 5, y2: 5, linetype: 'DASHED', ltscale: 2 }] };
const lrt = DXF.parse(DXF.write(ldoc));
check('ltscale roundtrip', (() => {
  const l = lrt.entities.find(e => e.type === 'line');
  return !!l && Math.abs((l.ltscale || 0) - 2) < 1e-9;
})());

// mline expands to center + two offset polylines
const msample = `0
SECTION
2
ENTITIES
0
MLINE
5
B1
100
AcDbEntity
8
0
100
AcDbMline
2
STANDARD
40
20.0
70
0
71
0
72
2
10
0.0
20
0.0
10
100.0
20
0.0
0
ENDSEC
0
EOF
`;
const mres = DXF.parse(msample);
check('MLINE expands to 3 polylines (center + 2 offsets)', (() => {
  const pls = mres.entities.filter(e => e.type === 'polyline');
  if (pls.length !== 3) return false;
  const ys = pls.map(p => p.points[0][1]).sort((a, b) => a - b);
  return Math.abs(ys[0] + 10) < 1e-9 && Math.abs(ys[1]) < 1e-9 && Math.abs(ys[2] - 10) < 1e-9;
})());
check('MLINE counted as approximation', !!mres.skipped['MLINE(تقريبي)']);

// LEADER imports as a polyline approximation
const lsample = `0
SECTION
2
ENTITIES
0
LEADER
5
C1
100
AcDbEntity
8
0
100
AcDbLeader
3
Standard
70
1
40
2.5
41
2.5
76
3
10
0.0
20
0.0
10
10.0
20
5.0
10
20.0
20
5.0
0
ENDSEC
0
EOF
`;
const lres = DXF.parse(lsample);
check('LEADER imports as polyline approximation', (() => {
  const pl = lres.entities.find(e => e.type === 'polyline');
  return !!pl && pl.points.length === 3 && Math.abs(pl.points[1][0] - 10) < 1e-9;
})());
check('LEADER counted as approximation', !!lres.skipped['LEADER(تقريبي)']);

// TABLE imports as grid polylines + cell texts
const tsample = `0
SECTION
2
ENTITIES
0
ACAD_TABLE
5
D1
100
AcDbEntity
8
0
100
AcDbBlockReference
10
0.0
20
100.0
100
AcDbTable
91
2
92
2
141
10.0
142
50.0
171
1
173
0
174
0
301
Name
171
1
173
0
174
1
301
Qty
171
1
173
1
174
0
301
Bolt
171
1
173
1
174
1
301
12
0
ENDSEC
0
EOF
`;
const tres = DXF.parse(tsample);
check('TABLE imports as grid + texts', (() => {
  const pls = tres.entities.filter(e => e.type === 'polyline');
  const txs = tres.entities.filter(e => e.type === 'text');
  if (pls.length !== 3 || txs.length !== 4) return false;
  const bolt = txs.find(t => t.str === 'Bolt');
  return !!bolt && Math.abs(bolt.x - 2.5) < 1e-9 && Math.abs(bolt.y - (100 - 10 - 3)) < 1e-9;
})());
check('TABLE counted as approximation', !!tres.skipped['TABLE(تقريبي)']);

// XLINE imports as a native construction line and round-trips
const xsample = `0
SECTION
2
ENTITIES
0
XLINE
5
E1
100
AcDbEntity
8
0
100
AcDbXline
10
0.0
20
0.0
11
1.0
21
0.0
0
RAY
5
E2
100
AcDbEntity
8
0
100
AcDbRay
10
5.0
20
5.0
11
0.0
21
2.0
0
ENDSEC
0
EOF
`;
const xres = DXF.parse(xsample);
check('XLINE imports as native xline', (() => {
  const xl = xres.entities.find(e => e.type === 'xline');
  return !!xl && Math.abs(xl.dx - 1) < 1e-9 && xl.y === 0;
})());
check('RAY imports as native ray', (() => {
  const ry = xres.entities.find(e => e.type === 'ray');
  return !!ry && Math.abs(ry.dy - 2) < 1e-9 && ry.x === 5;
})());
check('XLINE/RAY write+parse roundtrip', (() => {
  const xrt = DXF.parse(DXF.write(xres));
  const xl = xrt.entities.find(e => e.type === 'xline');
  const ry = xrt.entities.find(e => e.type === 'ray');
  return !!xl && Math.abs(xl.dx - 1) < 1e-6 && Math.abs(xl.dy) < 1e-6 && !!ry && Math.abs(ry.dy - 1) < 1e-6;
})());

/* ---- 3D line z roundtrip ---- */
(function(){
  const zl = '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n1\n20\n2\n30\n3\n11\n4\n21\n5\n31\n6\n0\nENDSEC\n0\nEOF\n';
  const dz = DXF.parse(zl);
  const le = dz.entities[0];
  check('LINE z parsed', le && le.type === 'line' && le.z1 === 3 && le.z2 === 6);
  const dw = DXF.parse(DXF.write(dz));
  const le2 = dw.entities[0];
  check('LINE z roundtrip', le2 && le2.z1 === 3 && le2.z2 === 6 && le2.x1 === 1 && le2.y2 === 5);
})();

/* ---- 3D mesh import: polyface mesh, polygon mesh, subdivision MESH ---- */
(function(){
  /* polyface box: 8 vertices, 6 face records */
  const pf = ['0','SECTION','2','ENTITIES','0','POLYLINE','8','0','70','64','71','8','72','6'];
  const vc = [[0,0,0],[10,0,0],[10,10,0],[0,10,0],[0,0,10],[10,0,10],[10,10,10],[0,10,10]];
  vc.forEach(v => pf.push('0','VERTEX','8','0','70','192','10',String(v[0]),'20',String(v[1]),'30',String(v[2])));
  const fr = [[1,2,3,4],[5,8,7,6],[1,5,6,2],[2,6,7,3],[3,7,8,4],[5,1,4,8]];
  fr.forEach(f => pf.push('0','VERTEX','8','0','70','128','71',String(f[0]),'72',String(f[1]),'73',String(f[2]),'74',String(f[3])));
  pf.push('0','SEQEND','0','ENDSEC','0','EOF');
  const d1 = DXF.parse(pf.join('\n'));
  const pfFaces = d1.entities.filter(e => e.type === 'face');
  check('polyface mesh -> 6 faces', pfFaces.length === 6);
  check('polyface z preserved', pfFaces.length === 6 && pfFaces[1].pts.some(p => p[2] === 10));
  /* write -> parse roundtrip produces same face count */
  const w1 = DXF.write(d1), d2 = DXF.parse(w1);
  check('polyface roundtrip 6 faces', d2.entities.filter(e => e.type === 'face').length === 6);
  /* polygon mesh 3 x 3 */
  const pm = ['0','SECTION','2','ENTITIES','0','POLYLINE','8','0','70','16','71','3','72','3'];
  for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++) pm.push('0','VERTEX','8','0','70','64','10',String(m * 5),'20',String(n * 5),'30',String((m + n) * 2));
  pm.push('0','SEQEND','0','ENDSEC','0','EOF');
  const d3 = DXF.parse(pm.join('\n'));
  const pmFaces = d3.entities.filter(e => e.type === 'face');
  check('polygon mesh 3x3 -> 4 quad faces', pmFaces.length === 4 && pmFaces[0].pts.length === 4);
  check('polygon mesh z preserved', pmFaces.length === 4 && pmFaces[3].pts.some(p => p[2] === 8));
  /* subdivision MESH: one quad + one pentagon */
  const ms = ['0','SECTION','2','ENTITIES','0','MESH','8','0','71','0','91','5',
    '10','0','20','0','30','0', '10','10','20','0','30','0', '10','10','20','10','30','0', '10','0','20','10','30','0', '10','5','20','15','30','5',
    '92','11','90','4','90','0','90','1','90','2','90','3','90','5','90','0','90','1','90','2','90','3','90','4',
    '0','ENDSEC','0','EOF'];
  const d4 = DXF.parse(ms.join('\n'));
  const mFaces = d4.entities.filter(e => e.type === 'face');
  check('MESH quad + pentagon -> 1 quad + 3 tris', mFaces.length === 4 && mFaces[0].pts.length === 4 && mFaces[1].pts.length === 3);
  check('MESH z preserved', mFaces.length === 4 && mFaces[3].pts.some(p => p[2] === 5));
})();

fs.writeFileSync(require('path').join(os.tmpdir(),'rezzig-sample-test.dxf'), sample);
console.log(fails === 0 ? 'ALL PASS' : fails + ' FAILURES');
process.exit(fails === 0 ? 0 : 1);
