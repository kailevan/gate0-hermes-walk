// porcelain.js: L'Escale Hermès tea porcelain (Kai 2026-12-06: "taste at the tea bar with Hermès porcelain ... also
// some in the lounge so it looks inhabited by other guests").
//
// Our own design, NOT a copy of a real Hermès pattern (public-build rule): white porcelain, gold rims, and a narrow
// MOSAIC band (orange / terracotta / sand tiles, a gold tile every few) that echoes the spa's own mosaic floors.
//
// No Blender rebuild: the tea bar's existing teaware (mod_teabar lathe kit, material M_ceramic_white) is taken out
// of the glTF before merging, split into its pieces (connected parts), and every vertex gets where it sits on its
// piece (kind, height 0..1, radius 0..1, outside/inside, angle). One shader then paints rims, lines and tiles from
// those numbers, so nothing needs UVs. The lounge cups are new geometry from the same profiles (mod_teabar CUP/SAUCER).
//
//   const porcelain = takePorcelain(THREE, gb.scene);   // BEFORE mergeStatic
//   group.add(...porcelain.meshes);
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// mod_teabar.py profiles (r, z) in metres
const CUP = [[0.0, 0.0072], [0.0150, 0.0075], [0.0280, 0.0130], [0.0360, 0.0280], [0.0395, 0.0450], [0.0400, 0.0585],
  [0.0412, 0.0600], [0.0425, 0.0592], [0.0425, 0.0560], [0.0410, 0.0400], [0.0378, 0.0250], [0.0320, 0.0120],
  [0.0262, 0.0042], [0.0250, 0.0], [0.0212, 0.0], [0.0200, 0.0032], [0.0, 0.0030]];
const SAUCER = [[0.0, 0.0072], [0.0300, 0.0076], [0.0560, 0.0130], [0.0680, 0.0172], [0.0697, 0.0180], [0.0702, 0.0172],
  [0.0690, 0.0150], [0.0560, 0.0090], [0.0380, 0.0045], [0.0360, 0.0], [0.0320, 0.0], [0.0305, 0.0025], [0.0, 0.0025]];

// lounge: cups other guests left on the empty side tables along the route (plan x, y; table tops at 0.45 m).
// [x, y, handle angle deg, tea level: 0 = empty, 1 = full, 0.5 = half]
const LOUNGE_CUPS = [
  [11.455 - 0.07, 3.674 + 0.05, 210, 0.5],                                   // lounge_table_1: one guest, half drunk
  [13.023 - 0.09, 3.462 - 0.04, 160, 0.0], [13.023 + 0.08, 3.462 + 0.07, 20, 0.6],   // lounge_table_2: two guests
  [15.894 + 0.02, -1.708 - 0.06, 300, 0.0],                                  // lounge_table_9: finished
  [7.256 + 0.05, -2.04 + 0.08, 120, 0.4],                                    // lounge_table_6
];
const TABLE_H = 0.45;

function latheGeo(THREE, prof, seg) {
  const pts = prof.slice().reverse().map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-5), z));   // three's winding
  const g = new THREE.LatheGeometry(pts, seg);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const m = mergeVertices(THREE, g); m.computeVertexNormals(); return m;
}
function mergeVertices(THREE, g) {   // weld the lathe seam so the normals are smooth across it
  const p = g.attributes.position, map = new Map(), remap = [], pos = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
    if (!map.has(k)) { map.set(k, pos.length / 3); pos.push(p.getX(i), p.getY(i), p.getZ(i)); }
    remap.push(map.get(k));
  }
  const idx = g.index ? Array.from(g.index.array, (i) => remap[i]) : remap;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setIndex(idx);
  return out;
}
function handleGeo(THREE) {          // mod_teabar._cup handle: a C loop on the +x side
  const pts = [new THREE.Vector3(0.0360, 0.0515, 0)];
  for (let i = 0; i < 15; i++) { const t = Math.PI * (0.10 + 0.80 * i / 14); pts.push(new THREE.Vector3(0.0385 + 0.016 * Math.sin(t), 0.034 + 0.0155 * Math.cos(t), 0)); }
  pts.push(new THREE.Vector3(0.0360, 0.0175, 0));
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0032, 10, false);
  g.deleteAttribute('uv'); return g;
}

function loungeCups(THREE) {
  const parts = [], tea = [];
  const saucer = latheGeo(THREE, SAUCER, 56), cup = latheGeo(THREE, CUP, 56), handle = handleGeo(THREE);
  for (const [x, y, ang, level] of LOUNGE_CUPS) {
    const base = new THREE.Matrix4().makeTranslation(x, TABLE_H, -y);
    parts.push(saucer.clone().applyMatrix4(base));
    const rot = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(ang));
    const cm = base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.0072, 0)).multiply(rot);
    parts.push(cup.clone().applyMatrix4(cm), handle.clone().applyMatrix4(cm));
    if (level > 0) {                 // tea surface: the inner wall widens from r 0.028 (z 13 mm) to 0.0395 (z 45 mm)
      const z = 0.016 + 0.030 * level, r = z < 0.028 ? 0.028 + (0.036 - 0.028) * (z - 0.013) / 0.015 : 0.036 + (0.0395 - 0.036) * (z - 0.028) / 0.017;
      const d = new THREE.CircleGeometry(r - 0.0006, 40).rotateX(-Math.PI / 2).translate(0, 0.0072 + z, 0);
      d.deleteAttribute('uv'); tea.push(d.applyMatrix4(base));
    }
  }
  return { geo: parts.length ? mergeGeometries(parts, false) : null, tea: tea.length ? mergeGeometries(tea, false) : null };
}

// per vertex: porc = (kind, height 0..1, radius 0..1, outside), porcA = (cos, sin) of the angle round the piece
// kind 0 plain (handles, spouts) · 1 saucer · 2 cup · 3 teapot body · 4 teapot lid
function annotate(THREE, geo) {
  const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, idx = geo.index.array;
  // weld by position (split normals duplicate vertices along sharp edges), then union the triangles
  const key = new Map(), rep = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    if (!key.has(k)) key.set(k, i); rep[i] = key.get(k);
  }
  const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  for (let i = 0; i < n; i++) if (rep[i] !== i) uni(i, rep[i]);
  for (let t = 0; t < idx.length; t += 3) { uni(idx[t], idx[t + 1]); uni(idx[t + 1], idx[t + 2]); }
  const comps = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i); let c = comps.get(r);
    if (!c) { c = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 }; comps.set(r, c); }
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y; if (z < c.z0) c.z0 = z; if (z > c.z1) c.z1 = z;
  }
  const count = [0, 0, 0, 0, 0];
  for (const c of comps.values()) {
    c.cx = (c.x0 + c.x1) / 2; c.cz = (c.z0 + c.z1) / 2; c.h = c.y1 - c.y0; c.R = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2;
    const { R, h } = c;
    c.kind = (R > 0.06 && R < 0.08 && h < 0.025) ? 1 : (R > 0.035 && R < 0.05 && h > 0.045 && h < 0.075) ? 2
      : (R > 0.058 && R < 0.075 && h > 0.08 && h < 0.11) ? 3 : (R > 0.028 && R < 0.045 && h > 0.018 && h < 0.04) ? 4 : 0;
    count[c.kind]++;
  }
  const porc = new Float32Array(n * 4), porcA = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const c = comps.get(find(i));
    const dx = P.getX(i) - c.cx, dz = P.getZ(i) - c.cz, d = Math.hypot(dx, dz);
    const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
    const out = c.kind === 1 ? (ny > 0.2 ? 1 : 0) : ((nx * dx + nz * dz) > 0 ? 1 : 0);
    porc.set([c.kind, c.h > 0 ? (P.getY(i) - c.y0) / c.h : 0, c.R > 0 ? d / c.R : 0, out], i * 4);
    porcA.set(d > 1e-6 ? [dx / d, dz / d] : [1, 0], i * 2);
  }
  geo.setAttribute('porc', new THREE.BufferAttribute(porc, 4));
  geo.setAttribute('porcA', new THREE.BufferAttribute(porcA, 2));
  return count;
}

function porcelainMaterial(THREE) {
  const m = new THREE.MeshStandardMaterial({ name: 'M_porcelain_escale', color: 0xffffff, roughness: 0.14, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 porc; attribute vec2 porcA; varying vec4 vPorc; varying vec2 vPorcA;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPorc = porc; vPorcA = porcA;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vPorc; varying vec2 vPorcA;\n'
        + 'float pBand(float v, float lo, float hi, float w){ return step(lo - w, v) * step(v, lo) + step(hi, v) * step(v, hi + w); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
      float pGold = 0.0;
      {
        float kind = floor(vPorc.x + 0.5), h = vPorc.y, r = vPorc.z, outF = vPorc.w;
        float u = atan(vPorcA.y, vPorcA.x) / 6.28318 + 0.5;
        vec3 col = vec3(0.955, 0.94, 0.915);
        vec2 cell = vec2(0.0); float band = 0.0;
        if (kind == 2.0) {                       // cup: gold lip, a mosaic band under it between two gold lines
          pGold = step(0.955, h);
          if (outF > 0.5) { float lo = 0.57, hi = 0.80; pGold = max(pGold, pBand(h, lo, hi, 0.028));
            if (h > lo && h < hi) { cell = vec2(u * 44.0, (h - lo) / (hi - lo) * 2.0); band = 1.0; } }
        } else if (kind == 1.0) {                // saucer: gold edge, mosaic ring on the top face
          pGold = step(0.95, r);
          if (outF > 0.5) { float lo = 0.66, hi = 0.86; pGold = max(pGold, pBand(r, lo, hi, 0.022));
            if (r > lo && r < hi) { cell = vec2(u * 60.0, (r - lo) / (hi - lo) * 2.0); band = 1.0; } }
        } else if (kind == 3.0) {                // teapot: a wider band on the shoulder
          if (outF > 0.5) { float lo = 0.50, hi = 0.72; pGold = pBand(h, lo, hi, 0.022);
            if (h > lo && h < hi) { cell = vec2(u * 64.0, (h - lo) / (hi - lo) * 3.0); band = 1.0; } }
        } else if (kind == 4.0) {                // lid: gold knob, gold edge
          pGold = max(step(0.62, h), step(0.92, r) * step(h, 0.4));
        }
        if (band > 0.5) {
          vec2 id = floor(cell), f = fract(cell);
          float tileM = step(0.11, f.x) * step(f.x, 0.89) * step(0.12, f.y) * step(f.y, 0.88);   // white grout
          float hs = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
          float chk = mod(id.x + id.y, 2.0);
          vec3 orange = vec3(0.89, 0.36, 0.08), terra = vec3(0.68, 0.32, 0.17), sand = vec3(0.90, 0.78, 0.60);
          vec3 tile = chk < 0.5 ? mix(orange, terra, step(0.72, hs)) : sand;
          tile *= 0.93 + 0.12 * hs;
          col = mix(col, tile, tileM);
          if (chk > 0.5 && mod(id.x, 6.0) < 0.5) pGold = max(pGold, tileM);   // a gold tile every few
        }
        pGold = clamp(pGold, 0.0, 1.0);
        diffuseColor.rgb = pow(mix(col, vec3(0.93, 0.74, 0.40), pGold), vec3(2.2));
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, pGold);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.45, pGold);');
  };
  m.customProgramCacheKey = () => 'porcelain_escale_v2';
  return m;
}

export function takePorcelain(THREE, root) {
  root.updateMatrixWorld(true);
  const found = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mn = (Array.isArray(o.material) ? o.material[0] : o.material)?.name || '';
    const nm = (o.name + ' ' + (o.parent?.name || ''));
    if (/^M_ceramic_white/.test(mn) && /(_porcelain|_teapot)/.test(nm) && /tea_tray|_ware|vit/.test(nm)) found.push(o);
  });
  const geos = [];
  for (const o of found) {
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
    if (!g.index) { const ix = []; for (let i = 0; i < g.attributes.position.count; i++) ix.push(i); g.setIndex(ix); }
    geos.push(g);
    o.parent?.remove(o);
  }
  const mat = porcelainMaterial(THREE), meshes = [];
  if (geos.length) {
    const g = mergeGeometries(geos, false);
    const count = annotate(THREE, g);
    const m = new THREE.Mesh(g, mat); m.name = 'porcelain_teabar';
    m.userData = { kind: 'prop', room: 'tea_bar', shell: false };
    meshes.push(m);
    console.info('[porcelain] tea bar', found.length, 'objects; pieces plain/saucer/cup/pot/lid', count.join('/'));
  }
  const lc = loungeCups(THREE);
  if (lc.geo) {
    const count = annotate(THREE, lc.geo);
    const m = new THREE.Mesh(lc.geo, mat); m.name = 'porcelain_lounge';
    m.userData = { kind: 'prop', room: 'lounge', shell: false };
    meshes.push(m);
    console.info('[porcelain] lounge pieces', count.join('/'));
  }
  if (lc.tea) {
    const m = new THREE.Mesh(lc.tea, new THREE.MeshStandardMaterial({ name: 'M_tea_lounge', color: 0x3a1806, roughness: 0.04 }));
    m.name = 'tea_lounge'; m.userData = { kind: 'prop', room: 'lounge', shell: false };
    meshes.push(m);
  }
  return { meshes, material: mat };
}
