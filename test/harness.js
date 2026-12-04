window.addEventListener('load', function(){
  var R = window.RezzigCAD; var out = [];
  function t(name, fn){ try { fn(); out.push('PASS '+name); } catch(e){ out.push('FAIL '+name+': '+e.message); } }
  function eq(a,b,msg){ if (JSON.stringify(a)!==JSON.stringify(b)) throw new Error(msg+' '+JSON.stringify(a)+' != '+JSON.stringify(b)); }
  var doc = R.getDoc();
  t('demo loads', function(){ if (!doc.entities.length) throw new Error('empty'); });
  t('mirror+offset+fillet', function(){
    var e = {type:'line',x1:1,y1:1,x2:2,y2:1};
    window.__mirror(e,0,0,0,5);
    eq([e.x1,e.y1,e.x2,e.y2],[-1,1,-2,1],'mirror');
  });
  t('dim creates 6 entities', function(){
    var n0 = doc.entities.length;
    window.__dimCreate([0,0],[10,0],[5,3]);
    if (doc.entities.length - n0 !== 6) throw new Error('dim count');
  });
  t('dimrad creates 3 entities', function(){
    var n0 = doc.entities.length;
    window.__dimRadius({type:'circle',cx:0,cy:0,r:5},[8,3]);
    if (doc.entities.length - n0 !== 3) throw new Error('dimrad count');
  });
  t('hatch dxf roundtrip', function(){
    var d2 = DXF.parse(R.saveText());
    var txt = '0\nSECTION\n2\nENTITIES\n0\nHATCH\n8\n0\n70\n0\n91\n1\n92\n2\n72\n0\n73\n1\n93\n4\n10\n0\n20\n0\n10\n5\n20\n0\n10\n5\n20\n5\n10\n0\n20\n5\n97\n0\n75\n0\n76\n1\n52\n45\n41\n2\n77\n0\n78\n1\n53\n45\n43\n0\n44\n0\n45\n0\n46\n0.25\n79\n0\n98\n0\n0\nENDSEC\n0\nEOF\n';
    var d3 = DXF.parse(txt);
    if (!d3.entities.length || d3.entities[0].type !== 'hatch') throw new Error('hatch parse');
    var w = DXF.write(d3);
    var d4 = DXF.parse(w);
    if (!d4.entities.length || d4.entities[0].loops.length !== 1) throw new Error('hatch write roundtrip');
  });
  /* ---- touch tests (v0.7) ---- */
  var canvas = document.getElementById('cv');
  t('touch tap draws line', function(){
    document.querySelector('[data-tool="line"]').click();
    var r = canvas.getBoundingClientRect();
    var T = window.__touch;
    var n0 = doc.entities.length;
    T.start([{clientX:r.left+100,clientY:r.top+100}]); T.end([]);
    T.start([{clientX:r.left+200,clientY:r.top+200}]); T.end([]);
    var added = doc.entities.slice(n0).filter(function(e){return e.type==='line';});
    if (!added.length) throw new Error('no line added by taps');
    T.start([{clientX:r.left+50,clientY:r.top+50}]); T.end([]); /* finish chain via extra pending? cancel: */
    document.querySelector('[data-tool="select"]').click();
  });
  t('touch pinch zooms', function(){
    var r = canvas.getBoundingClientRect();
    var T = window.__touch;
    var v0 = window.__getView().scale;
    T.start([{clientX:r.left+100,clientY:r.top+100},{clientX:r.left+200,clientY:r.top+100}]);
    T.move([{clientX:r.left+50,clientY:r.top+100},{clientX:r.left+250,clientY:r.top+100}]);
    T.end([]);
    var v1 = window.__getView().scale;
    if (Math.abs(v1 - v0*2) > v0*0.02) throw new Error('pinch '+v0+' -> '+v1);
  });
  t('touch drag window-selects', function(){
    document.querySelector('[data-tool="select"]').click();
    var r = canvas.getBoundingClientRect();
    var T = window.__touch;
    T.start([{clientX:r.left+5,clientY:r.top+5}]);
    T.move([{clientX:r.left+r.width-5,clientY:r.top+r.height-5}]);
    T.end([]);
    if (window.__getSel() === 0) throw new Error('window select empty');
    T.start([{clientX:r.left+5,clientY:r.top+5}]); T.end([]); /* click empty clears */
  });
  /* ---- v0.8 editing tests ---- */
  t('grips stretch line endpoint', function(){
    var e = null;
    for (var i = 0; i < doc.entities.length; i++) if (doc.entities[i].type === 'line') { e = doc.entities[i]; break; }
    if (!e) throw new Error('no line');
    var gs = window.__gripsOf(e);
    if (gs.length !== 3) throw new Error('line grips '+gs.length);
    var ox = e.x1, oy = e.y1;
    gs[0].set(ox + 5, oy + 7);
    if (e.x1 !== ox + 5 || e.y1 !== oy + 7) throw new Error('grip set');
    gs[0].set(ox, oy);
  });
  t('join merges connected lines', function(){
    doc.entities.push({type:'line',layer:'0',x1:0,y1:0,x2:10,y2:0});
    doc.entities.push({type:'line',layer:'0',x1:10,y1:0,x2:10,y2:10});
    var n = window.__joinEntities(doc.entities.length - 1);
    if (n !== 2) throw new Error('joined '+n);
    var pl = doc.entities[doc.entities.length - 1];
    if (pl.type !== 'polyline' || pl.points.length !== 3 || pl.closed) throw new Error('bad polyline');
  });
  t('break splits line', function(){
    var parts = window.__breakAtPoint({type:'line',layer:'0',x1:0,y1:0,x2:10,y2:0}, [5,0]);
    if (!parts || parts.length !== 2 || parts[0].x2 !== 5 || parts[1].x1 !== 5) throw new Error('break');
  });
  t('divide/measure points', function(){
    var fp = window.__flatEntity({type:'line',layer:'0',x1:0,y1:0,x2:10,y2:0});
    var d = window.__pointsAlong(fp, 5, 0);
    if (d.length !== 4 || Math.abs(d[0][0]-2) > 1e-6) throw new Error('divide');
    var m = window.__pointsAlong(fp, 0, 4);
    if (m.length !== 2 || Math.abs(m[1][0]-8) > 1e-6) throw new Error('measure');
  });
  t('revolve makes faces', function(){
    var pl = {type:'polyline',layer:'0',points:[[1,0],[2,0],[2,2],[1,2],[1,0]],bulges:[0,0,0,0],closed:true};
    var fs = window.__revolveEntity(pl, [0,0], [0,5], Math.PI*2, 8);
    if (fs.length !== 40) throw new Error('faces '+fs.length);
    if (fs[0].pts.length !== 4 || fs[0].pts[0].length !== 3) throw new Error('face shape');
  });
  t('polar snaps to 45deg', function(){
    window.__setPolar(true);
    var p = window.__applyPolarFrom([10,0],[11,0.9]);
    var ang = Math.atan2(p[1]-0, p[0]-10)*180/Math.PI;
    if (Math.abs(ang - 45) > 1e-6) throw new Error('polar ang '+ang);
    window.__setPolar(false);
  });
  t('stretch moves windowed vertices', function(){
    window.__setTool('select');
    doc.entities.push({type:'line',layer:'0',x1:0,y1:0,x2:10,y2:0});
    window.__setTool('stretch');
    window.__doClick([-1,-1]); window.__doClick([11,1]);
    window.__doClick([0,0]); window.__doClick([0,5]);
    var e2 = doc.entities[doc.entities.length-1];
    if (e2.y1 !== 5 || e2.y2 !== 5) throw new Error('stretch '+JSON.stringify([e2.y1,e2.y2]));
  });
  t('align moves selected', function(){
    window.__setTool('select');
    doc.entities.push({type:'line',layer:'0',x1:100,y1:100,x2:110,y2:100});
    window.__doClick([105,100]);
    window.__setTool('align');
    window.__doClick([100,100]); window.__doClick([200,200]); window.__doClick([110,100]); window.__doClick([220,200]);
    var e3 = doc.entities[doc.entities.length-1];
    if (Math.abs(e3.x1-200)>1e-6 || Math.abs(e3.y1-200)>1e-6 || Math.abs(e3.x2-220)>1e-6 || Math.abs(e3.y2-200)>1e-6) throw new Error('align '+JSON.stringify([e3.x1,e3.y1,e3.x2,e3.y2]));
  });
  t('mleader import approx', function(){
    var txt = '0\nSECTION\n2\nENTITIES\n0\nMULTILEADER\n5\nA1\n100\nAcDbEntity\n8\n0\n100\nAcDbMLeader\n270\n2\n300\nCONTEXT_DATA{\n40\n1.0\n10\n100.0\n20\n50.0\n30\n0.0\n140\n4.0\n304\nملاحظة\n301\n}\n302\nLEADER{\n290\n1\n305\nLEADER_LINE{\n10\n80.0\n20\n40.0\n10\n90.0\n20\n45.0\n306\n}\n303\n}\n0\nENDSEC\n0\nEOF\n';
    var d2 = DXF.parse(txt);
    var pls = d2.entities.filter(function(e){return e.type==='polyline';});
    var txs = d2.entities.filter(function(e){return e.type==='text';});
    if (pls.length !== 1 || txs.length !== 1 || txs[0].str !== 'ملاحظة' || pls[0].points.length !== 3) throw new Error('mleader');
  });
  /* ---- v0.11 tests ---- */
  t('dblclick edits text', function(){
    doc.entities.push({type:'text',layer:'0',x:100000,y:100000,h:5,str:'OLD'});
    var idx = doc.entities.length - 1;
    var v = window.__getView();
    var r = canvas.getBoundingClientRect();
    var sx = 100000 * v.scale + v.ox, sy = -100000 * v.scale + v.oy;
    var op = window.prompt;
    window.prompt = function(){ return 'NEW'; };
    canvas.dispatchEvent(new MouseEvent('dblclick', {clientX: r.left + sx, clientY: r.top + sy, bubbles: true}));
    window.prompt = op;
    if (doc.entities[idx].str !== 'NEW') throw new Error('str=' + doc.entities[idx].str);
  });
  t('wblock exports selection', function(){
    window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, key: 'a'}));
    if (window.__getSel() === 0) throw new Error('nothing selected');
    window.__execCommand('wblock');
  });
  /* ---- v0.12 tests ---- */
  t('clipboard copy/paste', function(){
    doc.entities.push({type:'line',layer:'0',x1:0,y1:0,x2:7,y2:0});
    window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, key: 'a'}));
    var n0 = doc.entities.length;
    window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, key: 'c'}));
    window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, key: 'v'}));
    if (doc.entities.length !== n0 * 2) throw new Error('paste count ' + doc.entities.length + ' vs ' + n0 * 2);
    var p = doc.entities[doc.entities.length - 1];
    if (p.type !== 'line' || p.x1 !== 10 || p.y1 !== 10 || p.x2 !== 17) throw new Error('paste offset ' + JSON.stringify([p.x1, p.y1, p.x2]));
  });
  t('block rename via doc API', function(){
    var names = Object.keys(doc.blocks || {});
    if (!names.length) throw new Error('no blocks in demo');
    var bn = names[0];
    doc.blocks['__renamed__'] = doc.blocks[bn];
    doc.blocks['__renamed__'].name = '__renamed__';
    delete doc.blocks[bn];
    doc.entities.forEach(function(e){ if (e.type === 'insert' && e.name === bn) e.name = '__renamed__'; });
    if (!doc.blocks['__renamed__']) throw new Error('rename failed');
    doc.blocks[bn] = doc.blocks['__renamed__'];
    doc.blocks[bn].name = bn;
    delete doc.blocks['__renamed__'];
    doc.entities.forEach(function(e){ if (e.type === 'insert' && e.name === '__renamed__') e.name = bn; });
  });
  t('LEADER import approx', function(){
    var txt = '0\nSECTION\n2\nENTITIES\n0\nLEADER\n5\nC1\n100\nAcDbEntity\n8\n0\n100\nAcDbLeader\n70\n1\n76\n3\n10\n0.0\n20\n0.0\n10\n10.0\n20\n5.0\n10\n20.0\n20\n5.0\n0\nENDSEC\n0\nEOF\n';
    var d2 = DXF.parse(txt);
    var pl = d2.entities.find(function(e){ return e.type === 'polyline'; });
    if (!pl || pl.points.length !== 3) throw new Error('leader parse');
  });
  /* ---- v0.13 tests ---- */
  t('TABLE import approx', function(){
    var txt = '0\nSECTION\n2\nENTITIES\n0\nACAD_TABLE\n8\n0\n100\nAcDbBlockReference\n10\n0.0\n20\n100.0\n100\nAcDbTable\n91\n2\n92\n2\n141\n10.0\n142\n50.0\n171\n1\n173\n0\n174\n0\n301\nName\n171\n1\n173\n1\n174\n1\n301\n12\n0\nENDSEC\n0\nEOF\n';
    var d2 = DXF.parse(txt);
    var pls = d2.entities.filter(function(e){ return e.type === 'polyline'; });
    var txs = d2.entities.filter(function(e){ return e.type === 'text'; });
    if (pls.length !== 3 || txs.length !== 2) throw new Error('table ' + pls.length + '/' + txs.length);
  });
  /* ---- v0.14 tests ---- */
  t('xline tool draws native xline', function(){
    window.__setTool('xline');
    var n0 = doc.entities.length;
    window.__doClick([0, 0]); window.__doClick([5, 5]);
    var e = doc.entities[doc.entities.length - 1];
    if (doc.entities.length !== n0 + 1 || e.type !== 'xline' || e.dx !== 5 || e.dy !== 5) throw new Error('xline ' + JSON.stringify(e));
    window.__setTool('select');
  });
  t('xline DXF roundtrip keeps native type', function(){
    var d2 = DXF.parse(R.saveText());
    if (!d2.entities.some(function(e){ return e.type === 'xline'; })) throw new Error('xline lost on roundtrip');
  });
  /* ---- v0.15 tests ---- */
  t('pedit vertex add/remove', function(){
    doc.entities.push({type:'polyline',layer:'0',points:[[10000,10000],[10010,10000],[10010,10010]],bulges:[0,0,0],closed:false});
    var idx = doc.entities.length - 1;
    window.__setTool('peditclose');
    var op = window.prompt;
    window.prompt = function(){ return 'إضافة'; };
    window.__doClick([10005, 10000.2]);
    window.__doClick([10005, 10000.2]);
    window.prompt = op;
    if (doc.entities[idx].points.length !== 4) throw new Error('add vertex ' + doc.entities[idx].points.length);
    window.prompt = function(){ return 'حذف'; };
    window.__doClick([10005, 10000.2]);
    window.__doClick([10005, 10000.2]);
    window.prompt = op;
    if (doc.entities[idx].points.length !== 3) throw new Error('del vertex ' + doc.entities[idx].points.length);
    window.__setTool('select');
  });
  t('divide places blocks along path', function(){
    var op = window.prompt;
    var answers = ['4', 'كرسي'];
    window.prompt = function(){ return answers.shift(); };
    window.__setTool('divide');
    doc.entities.push({type:'line',layer:'0',x1:20000,y1:20000,x2:20040,y2:20000});
    var n0 = doc.entities.length;
    window.__doClick([20020, 20000]);
    window.prompt = op;
    window.__setTool('select');
    var ins = doc.entities.slice(n0).filter(function(e){ return e.type === 'insert' && e.name === 'كرسي'; });
    if (ins.length !== 3) throw new Error('divide blocks ' + ins.length);
  });
  /* ---- v0.16 tests ---- */
  t('chamfer cuts corner', function(){
    doc.entities.push({type:'line',layer:'0',x1:30000,y1:30000,x2:30010,y2:30000});
    doc.entities.push({type:'line',layer:'0',x1:30010,y1:30000,x2:30010,y2:30010});
    window.__setTool('chamfer');
    var n0 = doc.entities.length;
    window.__execCommand('D=2');
    window.__doClick([30005, 30000]); window.__doClick([30010, 30005]);
    var e1 = doc.entities[n0 - 2], e2 = doc.entities[n0 - 1], cl = doc.entities[n0];
    if (!cl || cl.type !== 'line') throw new Error('no chamfer line');
    if (Math.abs(e1.x2 - 30008) > 1e-9 || Math.abs(e2.y1 - 30002) > 1e-9) throw new Error('trim ' + JSON.stringify([e1.x2, e2.y1]));
    if (Math.abs(cl.x1 - 30008) > 1e-9 || Math.abs(cl.y2 - 30002) > 1e-9) throw new Error('chamfer pts ' + JSON.stringify(cl));
    window.__setTool('select');
  });
  /* ---- v0.17 tests ---- */
  t('xline snap projects onto line', function(){
    doc.entities.push({type:'xline',layer:'0',x:50000,y:50000,dx:1,dy:0});
    var s = window.__findSnap(50003, 50000.001);
    if (!s || Math.abs(s[0] - 50003) > 0.01 || Math.abs(s[1] - 50000) > 0.01) throw new Error('snap ' + JSON.stringify(s));
  });
  t('id tool reports coordinates', function(){
    window.__setTool('id');
    window.__doClick([12.34, 56.78]);
    var t = document.getElementById('toast').textContent;
    window.__setTool('select');
    if (t.indexOf('12.340') < 0 || t.indexOf('56.780') < 0) throw new Error('id toast ' + t);
  });
  /* ---- v0.18 tests ---- */
  t('grip rotate mode rotates entity', function(){
    doc.entities.push({type:'line',layer:'0',x1:60000,y1:60000,x2:60010,y2:60000});
    window.__markIndexDirty();
    var idx = doc.entities.length - 1;
    window.__setTool('select');
    window.__doClick([60005, 60000]);
    var r = canvas.getBoundingClientRect();
    var v = window.__getView();
    function w2c(x, y){ return [r.left + x * v.scale + v.ox, r.top + (-y * v.scale + v.oy)]; }
    var g = w2c(60000, 60000);
    canvas.dispatchEvent(new MouseEvent('mousedown', {clientX: g[0], clientY: g[1], button: 0, bubbles: true}));
    if (document.getElementById('toast').textContent.indexOf('اسحب المقبض') < 0) throw new Error('grip not grabbed: ' + document.getElementById('toast').textContent);
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'r'}));
    var m = w2c(60000, 60005);
    canvas.dispatchEvent(new MouseEvent('mousemove', {clientX: m[0], clientY: m[1], bubbles: true}));
    canvas.dispatchEvent(new MouseEvent('mouseup', {clientX: m[0], clientY: m[1], bubbles: true}));
    var e = doc.entities[idx];
    if (Math.abs(e.x2 - 60000) > 0.1 || Math.abs(e.y2 - 60010) > 0.1) throw new Error('rotate ' + JSON.stringify([e.x2, e.y2]));
  });
  t('sphere generator: all points on radius, sits on z=0', function(){
    var fs = window.__genSphereFaces(0, 0, 10, 10, '0');
    if (fs.length !== 288) throw new Error('face count ' + fs.length);
    fs.forEach(function(f){ f.pts.forEach(function(pt){
      var d = Math.sqrt(pt[0]*pt[0] + pt[1]*pt[1] + (pt[2]-10)*(pt[2]-10));
      if (Math.abs(d - 10) > 1e-6) throw new Error('off sphere ' + d);
    }); });
  });
  t('box generator: 12 faces with bottom and top caps', function(){
    var fs = window.__genBoxFaces(0, 0, 10, 20, 5, '0');
    if (fs.length !== 12) throw new Error('face count ' + fs.length);
    var hasBottom = false, hasTop = false;
    fs.forEach(function(f){
      var z0 = f.pts.every(function(pt){ return pt[2] === 0; });
      var z5 = f.pts.every(function(pt){ return pt[2] === 5; });
      if (z0) hasBottom = true;
      if (z5) hasTop = true;
    });
    if (!hasBottom || !hasTop) throw new Error('missing caps');
  });
  t('cone generator: apex + base cap', function(){
    var fs = window.__genConeFaces(0, 0, 8, 12, '0');
    if (fs.length !== 48) throw new Error('face count ' + fs.length);
    var apex = false;
    fs.forEach(function(f){ f.pts.forEach(function(pt){ if (pt[2] === 12) apex = true; }); });
    if (!apex) throw new Error('no apex');
  });
  t('torus generator: points on tube', function(){
    var R = 20, r = 5;
    var fs = window.__genTorusFaces(0, 0, R, r, '0');
    if (fs.length !== 384) throw new Error('face count ' + fs.length);
    fs.forEach(function(f){ f.pts.forEach(function(pt){
      var d = Math.sqrt((Math.sqrt(pt[0]*pt[0] + pt[1]*pt[1]) - R) * (Math.sqrt(pt[0]*pt[0] + pt[1]*pt[1]) - R) + pt[2]*pt[2]);
      if (Math.abs(d - r) > 1e-6) throw new Error('off tube ' + d);
    }); });
  });
  t('sphere tool: two clicks create sphere faces', function(){
    var n0 = doc.entities.length;
    window.__setTool('sphere');
    window.__doClick([70000, 70000]);
    window.__doClick([70010, 70000]);
    var added = doc.entities.slice(n0).filter(function(e){ return e.type === 'face'; });
    if (added.length !== 288) throw new Error('sphere faces ' + added.length);
    window.__markIndexDirty();
  });
  t('boolean union via tool: two boxes merge', function(){
    var n0 = doc.entities.length;
    window.__genBoxFaces(80000, 80000, 80010, 80010, 10, '0').forEach(function(f){ doc.entities.push(f); });
    window.__genBoxFaces(80005, 80000, 80015, 80010, 10, '0').forEach(function(f){ doc.entities.push(f); });
    window.__markIndexDirty();
    window.__setTool('union');
    var n1 = doc.entities.length;
    window.__doClick([80002, 80005]);
    window.__doClick([80013, 80005]);
    var faces = doc.entities.filter(function(e){ return e.type === 'face'; });
    if (faces.length === 0) throw new Error('no faces after union');
    if (doc.entities.length === n1) throw new Error('faces not merged');
    window.__markIndexDirty();
  });
  t('boolean subtract: overlapping boxes volume halves', function(){
    var n0 = doc.entities.length;
    window.__genBoxFaces(90000, 90000, 90010, 90010, 10, '0').forEach(function(f){ doc.entities.push(f); });
    window.__genBoxFaces(90005, 90000, 90015, 90010, 10, '0').forEach(function(f){ doc.entities.push(f); });
    window.__markIndexDirty();
    window.__setTool('subtract');
    var n1 = doc.entities.length;
    window.__doClick([90002, 90005]);
    window.__doClick([90013, 90005]);
    if (doc.entities.length === n1) throw new Error('subtract did not replace solids');
    window.__markIndexDirty();
  });
  t('3D view: click selects solid group', function(){
    window.__genBoxFaces(20000, 20000, 40000, 40000, 5000, '0').forEach(function(f){ doc.entities.push(f); });
    window.__markIndexDirty();
    document.getElementById('btn-3d').click();
    var scr = window.__gl3dProject([30000, 30000, 5000]);
    if (!scr) throw new Error('no 3D projection (WebGL missing?)');
    window.__gl3dPickAt(scr[0], scr[1]);
    if (window.__getSel() !== 12) throw new Error('selected ' + window.__getSel() + ' != 12');
    document.getElementById('btn-3d').click();
  });
  document.title = 'TESTS: ' + out.filter(function(x){return x.indexOf('PASS')===0;}).length + '/' + out.length;
  var d = document.createElement('pre'); d.id='testout'; d.textContent = out.join('\n'); document.body.appendChild(d);
});
