/* RezzigCAD CSG - BSP-based boolean ops (union/subtract/intersect) on closed
   3DFACE meshes. Custom implementation of the classic BSP CSG algorithm.
   No dependencies; works in browser (window.CSG) and node (module.exports). */
'use strict';
(function () {
  const EPS = 1e-5;
  function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vscale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vcross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function vlen(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vnorm(a) { const l = vlen(a); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; }
  function vlerp(a, b, t) { return vadd(a, vscale(vsub(b, a), t)); }

  function Plane(normal, w) { this.normal = normal; this.w = w; }
  Plane.fromPoints = function (a, b, c) {
    const n = vnorm(vcross(vsub(b, a), vsub(c, a)));
    return new Plane(n, vdot(n, a));
  };
  Plane.prototype.clone = function () { return new Plane(this.normal.slice(), this.w); };
  Plane.prototype.flip = function () { this.normal = vscale(this.normal, -1); this.w = -this.w; };
  Plane.prototype.splitPolygon = function (poly, cf, cb, ff, bf) {
    const COPLANAR = 0, FRONT = 1, BACK = 2, SPANNING = 3;
    let type = 0;
    const types = [];
    for (let i = 0; i < poly.pts.length; i++) {
      const t = vdot(this.normal, poly.pts[i]) - this.w;
      const ty = (t < -EPS) ? BACK : (t > EPS ? FRONT : COPLANAR);
      type |= ty; types.push(ty);
    }
    const layer = poly.layer;
    switch (type) {
      case COPLANAR: (vdot(this.normal, poly.plane.normal) > 0 ? cf : cb).push(poly); break;
      case FRONT: ff.push(poly); break;
      case BACK: bf.push(poly); break;
      case SPANNING: {
        const f = [], b = [];
        for (let i = 0; i < poly.pts.length; i++) {
          const j = (i + 1) % poly.pts.length;
          const ti = types[i], tj = types[j];
          const vi = poly.pts[i], vj = poly.pts[j];
          if (ti !== BACK) f.push(vi);
          if (ti !== FRONT) b.push(vi);
          if ((ti | tj) === SPANNING) {
            const t = (this.w - vdot(this.normal, vi)) / vdot(this.normal, vsub(vj, vi));
            const v = vlerp(vi, vj, t);
            f.push(v); b.push(v.slice());
          }
        }
        if (f.length >= 3) ff.push(new Poly(f, layer));
        if (b.length >= 3) bf.push(new Poly(b, layer));
        break;
      }
    }
  };

  function Poly(pts, layer) {
    this.pts = pts; this.layer = layer;
    this.plane = Plane.fromPoints(pts[0], pts[1], pts[2]);
  }
  Poly.prototype.clone = function () { return new Poly(this.pts.map(p => p.slice()), this.layer); };
  Poly.prototype.flip = function () { this.pts.reverse(); this.plane.flip(); };

  function Node(polys) {
    this.plane = null; this.front = null; this.back = null; this.polygons = [];
    if (polys) this.build(polys);
  }
  Node.prototype.invert = function () {
    for (let i = 0; i < this.polygons.length; i++) this.polygons[i].flip();
    if (this.plane) this.plane.flip();
    if (this.front) this.front.invert();
    if (this.back) this.back.invert();
    const t = this.front; this.front = this.back; this.back = t;
  };
  Node.prototype.clipPolygons = function (polys) {
    if (!this.plane) return polys.slice();
    let f = [], b = [];
    for (let i = 0; i < polys.length; i++) this.plane.splitPolygon(polys[i], f, b, f, b);
    if (this.front) f = this.front.clipPolygons(f);
    b = this.back ? this.back.clipPolygons(b) : [];
    return f.concat(b);
  };
  Node.prototype.clipTo = function (bsp) {
    this.polygons = bsp.clipPolygons(this.polygons);
    if (this.front) this.front.clipTo(bsp);
    if (this.back) this.back.clipTo(bsp);
  };
  Node.prototype.allPolygons = function () {
    let ps = this.polygons.slice();
    if (this.front) ps = ps.concat(this.front.allPolygons());
    if (this.back) ps = ps.concat(this.back.allPolygons());
    return ps;
  };
  Node.prototype.build = function (polys) {
    if (!polys.length) return;
    if (!this.plane) this.plane = polys[0].plane.clone();
    const f = [], b = [];
    for (let i = 0; i < polys.length; i++) this.plane.splitPolygon(polys[i], this.polygons, this.polygons, f, b);
    if (f.length) { if (!this.front) this.front = new Node(); this.front.build(f); }
    if (b.length) { if (!this.back) this.back = new Node(); this.back.build(b); }
  };

  function facesToPolys(faces) {
    const polys = [];
    faces.forEach(f => {
      const pts = (f.pts || []).filter(p => p && p.length >= 3);
      for (let i = 1; i + 1 < pts.length; i++) {
        const tri = [pts[0].slice(), pts[i].slice(), pts[i + 1].slice()];
        const pl = Plane.fromPoints(tri[0], tri[1], tri[2]);
        if (isFinite(pl.w) && vlen(pl.normal) > 0.5) polys.push(new Poly(tri, f.layer));
      }
    });
    return polys;
  }
  function polysToFaces(polys) {
    return polys.filter(p => p.pts.length >= 3).map(p => ({ type: 'face', layer: p.layer, pts: p.pts }));
  }
  /* op: 'union' | 'subtract' | 'intersect' ; A op B (subtract: A - B) */
  function csgOp(facesA, facesB, op) {
    const a = new Node(facesToPolys(facesA));
    const b = new Node(facesToPolys(facesB));
    if (op === 'union') {
      a.clipTo(b); b.invert(); b.clipTo(a); a.build(b.allPolygons()); b.invert();
    } else if (op === 'subtract') {
      a.invert(); b.clipTo(a); a.clipTo(b); a.build(b.allPolygons()); a.invert();
    } else if (op === 'intersect') {
      a.invert(); b.clipTo(a); b.invert(); a.clipTo(b); a.build(b.allPolygons()); a.invert();
    } else throw new Error('unknown op ' + op);
    return polysToFaces(a.allPolygons());
  }
  /* signed volume of a closed triangle mesh (sum of tetrahedra) */
  function meshVolume(faces) {
    let v = 0;
    facesToPolys(faces).forEach(p => {
      for (let i = 1; i + 1 < p.pts.length; i++) {
        v += vdot(p.pts[0], vcross(p.pts[i], p.pts[i + 1]));
      }
    });
    return v / 6;
  }
  const api = { csgOp: csgOp, facesToPolys: facesToPolys, polysToFaces: polysToFaces, meshVolume: meshVolume };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.CSG = api;
})();
