/* RezzigCAD WebGL3D - offline WebGL1 shaded 3D renderer.
   No dependencies, no CDN: works on Chromium 108 / Windows 7.
   Renders the drawing's 3D entities (3DFACE meshes, lines, polylines,
   circles, arcs, ellipses with z) with directional lighting and
   hidden-surface removal (depth buffer). Orbit/pan/zoom + ray picking. */
'use strict';
(function () {
  /* ---------- minimal mat4/vec3 (column-major, like WebGL) ---------- */
  function m4ident() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  function m4mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function m4persp(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function v3sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function v3cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function v3dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function v3norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function m4lookAt(eye, ctr, up) {
    const z = v3norm(v3sub(eye, ctr)), x = v3norm(v3cross(up, z)), y = v3cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -v3dot(x, eye), -v3dot(y, eye), -v3dot(z, eye), 1];
  }
  function m4rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  function m4rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
  /* world -> view: rotate about Z by az, then tilt (rotate about X) by el+90deg so +Z is up */
  function viewMats(az, el, dist, target, aspect) {
    /* camera position from spherical coords about target */
    const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
    const eye = [target[0] + dist * ce * ca, target[1] + dist * ce * sa, target[2] + dist * se];
    const v = m4lookAt(eye, target, [0, 0, 1]);
    const p = m4persp(Math.PI / 5, aspect, Math.max(dist / 1000, 0.01), dist * 100 + 1000);
    return { proj: p, view: v, eye: eye };
  }

  const VSH = [
    'attribute vec3 aPos;', 'attribute vec3 aNrm;', 'attribute vec3 aCol;',
    'uniform mat4 uProj;', 'uniform mat4 uView;',
    'varying vec3 vNrm;', 'varying vec3 vCol;', 'varying vec3 vPos;',
    'void main(){ vNrm=aNrm; vCol=aCol; vec4 w=vec4(aPos,1.0); vPos=aPos; gl_Position=uProj*uView*w; }'
  ].join('\n');
  const FSH = [
    'precision mediump float;',
    'varying vec3 vNrm;', 'varying vec3 vCol;', 'varying vec3 vPos;',
    'uniform vec3 uEye;',
    'void main(){',
    '  vec3 n=normalize(vNrm);',
    '  vec3 l1=normalize(vec3(0.5,0.7,0.9));',
    '  vec3 l2=normalize(vec3(-0.6,-0.4,0.5));',
    '  float d1=max(dot(n,l1),0.0); float d2=max(dot(n,l2),0.0)*0.35;',
    '  float amb=0.32;',
    '  vec3 v=normalize(uEye-vPos);',
    '  vec3 h=normalize(l1+v);',
    '  float sp=pow(max(dot(n,h),0.0),24.0)*0.25;',
    '  vec3 c=vCol*(amb+d1+d2)+vec3(sp);',
    '  gl_FragColor=vec4(c,1.0);',
    '}'
  ].join('\n');
  /* flat unlit shader for lines */
  const VSH_L = ['attribute vec3 aPos;', 'attribute vec3 aCol;', 'uniform mat4 uProj;', 'uniform mat4 uView;',
    'varying vec3 vCol;', 'void main(){ vCol=aCol; gl_Position=uProj*uView*vec4(aPos,1.0); }'].join('\n');
  const FSH_L = ['precision mediump float;', 'varying vec3 vCol;', 'void main(){ gl_FragColor=vec4(vCol,1.0); }'].join('\n');
  /* picking shader: encodes triangle index into color */
  const VSH_P = ['attribute vec3 aPos;', 'attribute vec3 aCol;', 'uniform mat4 uProj;', 'uniform mat4 uView;',
    'varying vec3 vCol;', 'void main(){ vCol=aCol; gl_Position=uProj*uView*vec4(aPos,1.0); }'].join('\n');
  const FSH_P = ['precision mediump float;', 'varying vec3 vCol;', 'void main(){ gl_FragColor=vec4(vCol,1.0); }'].join('\n');

  function compile(gl, type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  /* ---------- mesh building from document entities ---------- */
  /* entity -> {tri:[x,y,z,...] with per-vertex normals+colors, seg:[...]} */
  function faceNormal(p0, p1, p2) {
    return v3norm(v3cross(v3sub(p1, p0), v3sub(p2, p0)));
  }
  function hexToRgb(hex) {
    if (typeof hex !== 'string' || hex[0] !== '#') return [0.8, 0.84, 0.9];
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  /* Build GL buffers from flattened entities. colorOf(e) returns hex. */
  function buildMesh(ents, colorOf, flatPolyline, arcPoints, ellipsePts) {
    const tri = [], triN = [], triC = [];       /* positions, normals, colors */
    const triId = [];                            /* entity index per triangle (picking) */
    const seg = [], segC = [], segId = [];
    let eidx = 0;
    ents.forEach(e => {
      const col = hexToRgb(colorOf(e));
      const idx = eidx++;
      if (e.type === 'face' || e.type === 'solid') {
        const pts = e.pts || [];
        if (pts.length >= 3) {
          /* fan triangulation (3DFACE = 3-4 pts, planar-ish) */
          for (let j = 1; j + 1 < pts.length; j++) {
            const p0 = pts[0], p1 = pts[j], p2 = pts[j + 1];
            const n = faceNormal(p0, p1, p2);
            [p0, p1, p2].forEach(p => {
              tri.push(p[0], p[1], p[2] || 0);
              triN.push(n[0], n[1], n[2]);
              triC.push(col[0], col[1], col[2]);
              triId.push(idx);
            });
          }
        }
      } else if (e.type === 'line') {
        seg.push(e.x1, e.y1, e.z1 || 0, e.x2, e.y2, e.z2 || 0);
        for (let k = 0; k < 2; k++) { segC.push(col[0], col[1], col[2]); segId.push(idx); }
      } else if (e.type === 'polyline') {
        const fp = flatPolyline(e, 8);
        for (let j = 0; j + 1 < fp.length; j++) {
          seg.push(fp[j][0], fp[j][1], fp[j][2] || 0, fp[j + 1][0], fp[j + 1][1], fp[j + 1][2] || 0);
          for (let k = 0; k < 2; k++) { segC.push(col[0], col[1], col[2]); segId.push(idx); }
        }
      } else if (e.type === 'circle') {
        const cz = e.cz || 0;
        for (let j = 0; j < 48; j++) {
          const a1 = j / 48 * Math.PI * 2, a2 = (j + 1) / 48 * Math.PI * 2;
          seg.push(e.cx + e.r * Math.cos(a1), e.cy + e.r * Math.sin(a1), cz, e.cx + e.r * Math.cos(a2), e.cy + e.r * Math.sin(a2), cz);
          for (let k = 0; k < 2; k++) { segC.push(col[0], col[1], col[2]); segId.push(idx); }
        }
      } else if (e.type === 'arc') {
        const pts = arcPoints(e.cx, e.cy, e.r, e.a0, e.a1, true, 24);
        for (let j = 0; j + 1 < pts.length; j++) {
          seg.push(pts[j][0], pts[j][1], 0, pts[j + 1][0], pts[j + 1][1], 0);
          for (let k = 0; k < 2; k++) { segC.push(col[0], col[1], col[2]); segId.push(idx); }
        }
      } else if (e.type === 'ellipse') {
        const pts = ellipsePts(e, 48);
        for (let j = 0; j + 1 < pts.length; j++) {
          seg.push(pts[j][0], pts[j][1], 0, pts[j + 1][0], pts[j + 1][1], 0);
          for (let k = 0; k < 2; k++) { segC.push(col[0], col[1], col[2]); segId.push(idx); }
        }
      }
    });
    return {
      tri: new Float32Array(tri), triN: new Float32Array(triN), triC: new Float32Array(triC),
      triId: triId, seg: new Float32Array(seg), segC: new Float32Array(segC), segId: segId,
      triCount: tri.length / 9, segCount: seg.length / 6
    };
  }
  function meshBBox(mesh) {
    let mnx = 1e18, mny = 1e18, mnz = 1e18, mxx = -1e18, mxy = -1e18, mxz = -1e18;
    const scan = a => { for (let i = 0; i + 2 < a.length; i += 3) { mnx = Math.min(mnx, a[i]); mxx = Math.max(mxx, a[i]); mny = Math.min(mny, a[i + 1]); mxy = Math.max(mxy, a[i + 1]); mnz = Math.min(mnz, a[i + 2]); mxz = Math.max(mxz, a[i + 2]); } };
    scan(mesh.tri); scan(mesh.seg);
    if (mnx > mxx) return null;
    return { min: [mnx, mny, mnz], max: [mxx, mxy, mxz], ctr: [(mnx + mxx) / 2, (mny + mxy) / 2, (mnz + mxz) / 2], size: Math.max(mxx - mnx, mxy - mny, mxz - mnz, 1) };
  }

  /* ---------- renderer ---------- */
  function create(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true }) ||
               canvas.getContext('experimental-webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) return null;
    const progTri = program(gl, VSH, FSH);
    const progLine = program(gl, VSH_L, FSH_L);
    const progPick = program(gl, VSH_P, FSH_P);
    const bufs = { triPos: gl.createBuffer(), triNrm: gl.createBuffer(), triCol: gl.createBuffer(),
      segPos: gl.createBuffer(), segCol: gl.createBuffer(), pickCol: gl.createBuffer() };
    /* pick FBO */
    const fbo = gl.createFramebuffer();
    const fboTex = gl.createTexture();
    const fboDepth = gl.createRenderbuffer();

    let mesh = null, pickCount = 0;

    function upload(m) {
      mesh = m;
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs.triPos); gl.bufferData(gl.ARRAY_BUFFER, m.tri, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs.triNrm); gl.bufferData(gl.ARRAY_BUFFER, m.triN, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs.triCol); gl.bufferData(gl.ARRAY_BUFFER, m.triC, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs.segPos); gl.bufferData(gl.ARRAY_BUFFER, m.seg, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs.segCol); gl.bufferData(gl.ARRAY_BUFFER, m.segC, gl.STATIC_DRAW);
      /* pick colors: 1 color per triangle (entity id +1), triangles only */
      const pc = new Float32Array(m.triCount * 3 * 3);
      for (let t = 0; t < m.triCount; t++) {
        const id = (m.triId[t * 3] + 1);
        const r = (id & 255) / 255, g = ((id >> 8) & 255) / 255, b = ((id >> 16) & 255) / 255;
        for (let v = 0; v < 3; v++) { pc[(t * 3 + v) * 3] = r; pc[(t * 3 + v) * 3 + 1] = g; pc[(t * 3 + v) * 3 + 2] = b; }
      }
      pickCount = m.triCount;
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs.pickCol); gl.bufferData(gl.ARRAY_BUFFER, pc, gl.STATIC_DRAW);
    }
    function setMats(prog, mats) {
      gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uProj'), false, new Float32Array(mats.proj));
      gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uView'), false, new Float32Array(mats.view));
    }
    function bindAttr(prog, name, buf, n) {
      const loc = gl.getAttribLocation(prog, name);
      if (loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
    }
    function render(mats, w, h) {
      if (!mesh) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0.063, 0.071, 0.086, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (mesh.triCount) {
        gl.useProgram(progTri);
        setMats(progTri, mats);
        gl.uniform3fv(gl.getUniformLocation(progTri, 'uEye'), new Float32Array(mats.eye));
        bindAttr(progTri, 'aPos', bufs.triPos, 3);
        bindAttr(progTri, 'aNrm', bufs.triNrm, 3);
        bindAttr(progTri, 'aCol', bufs.triCol, 3);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.triCount * 3);
      }
      if (mesh.segCount) {
        gl.useProgram(progLine);
        setMats(progLine, mats);
        bindAttr(progLine, 'aPos', bufs.segPos, 3);
        bindAttr(progLine, 'aCol', bufs.segCol, 3);
        gl.drawArrays(gl.LINES, 0, mesh.segCount * 2);
      }
    }
    /* pick: render triangle ids to FBO, read pixel, return entity index or -1 */
    function pick(mats, w, h, px, py) {
      if (!mesh || !mesh.triCount) return -1;
      gl.bindTexture(gl.TEXTURE_2D, fboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(progPick);
      setMats(progPick, mats);
      bindAttr(progPick, 'aPos', bufs.triPos, 3);
      bindAttr(progPick, 'aCol', bufs.pickCol, 3);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.triCount * 3);
      const px8 = new Uint8Array(4);
      gl.readPixels(px, h - 1 - py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px8);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const id = px8[0] | (px8[1] << 8) | (px8[2] << 16);
      return id > 0 ? id - 1 : -1;
    }
    /* ray from screen point (for 3D snapping); returns ray origin+dir in world */
    function screenRay(mats, w, h, px, py) {
      /* invert proj*view numerically */
      const m = m4mul(mats.proj, mats.view);
      const inv = m4invert(m);
      if (!inv) return null;
      const nx = (px / w) * 2 - 1, ny = 1 - (py / h) * 2;
      const un = (x, y, z) => {
        const X = inv[0] * x + inv[4] * y + inv[8] * z + inv[12];
        const Y = inv[1] * x + inv[5] * y + inv[9] * z + inv[13];
        const Z = inv[2] * x + inv[6] * y + inv[10] * z + inv[14];
        const W = inv[3] * x + inv[7] * y + inv[11] * z + inv[15];
        return [X / W, Y / W, Z / W];
      };
      const a = un(nx, ny, -1), b = un(nx, ny, 1);
      return { o: a, d: v3norm(v3sub(b, a)) };
    }
    return { gl: gl, upload: upload, render: render, pick: pick, screenRay: screenRay };
  }
  function m4invert(m) {
    const inv = new Array(16);
    inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
    inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
    inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
    inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
    inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
    inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
    inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
    inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
    inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
    inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
    inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
    inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
    inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
    inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
    inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
    inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
    let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
    if (!det) return null;
    det = 1 / det;
    for (let i = 0; i < 16; i++) inv[i] *= det;
    return inv;
  }

  const root = (typeof window !== 'undefined') ? window : globalThis;
  root.WebGL3D = { create: create, buildMesh: buildMesh, meshBBox: meshBBox, viewMats: viewMats, hexToRgb: hexToRgb, _m4invert: m4invert, _faceNormal: faceNormal };
  /* node export for tests */
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WebGL3D;
})();
