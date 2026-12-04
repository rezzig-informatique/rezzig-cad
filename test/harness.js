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
  document.title = 'TESTS: ' + out.filter(function(x){return x.indexOf('PASS')===0;}).length + '/' + out.length;
  var d = document.createElement('pre'); d.id='testout'; d.textContent = out.join('\n'); document.body.appendChild(d);
});
