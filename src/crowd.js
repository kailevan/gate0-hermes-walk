// crowd.js: travellers walking the Hall K stone walkway (Kai 2026-12-06: "an airport is supposed to be stressful and
// crowded"). Four bodies, cloned with SkeletonUtils:
//   - Renderpeople Nathan Animated 003 (his own in-place walk), Eric Rigged 001 and Sophia Animated 003 (CC BY 4.0,
//     credits in handoff/hall/CREDITS.md). All three share the Renderpeople skeleton under different bone-name
//     prefixes, so Nathan's walk is renamed onto Eric and Sophia (rotations + a hip height scaled to the body).
//   - Microsoft Rocketbox Male_Adult_07 (MIT) with baked Mixamo Walk / Jog clips, from the La Perle project.
// Lanes run north-south on the walkway (x -6.6 .. -1.9 in the plan, the stone between the holdroom carpet at x -8 and
// the shop fronts), y -40 .. +40; past the end a walker comes back at the other end (far, in the haze). Walkers keep
// apart, step aside for Alexandra (the camera) and for the standing scans, and are only drawn when the hall can be seen.
//
//   const crowd = await createCrowd(scene, loader, zoneAt);   crowd.update(dt, camera) every frame;  ?nocrowd = off
import * as THREE from 'three';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Carry-on (Kai 2026-12-07: "the npcs have no luggage at all"): the sourced suitcases are 125k+ tris each, so a light
// scripted hard-shell instead: shell 0.36 x 0.55 x 0.23 m with two ribs, telescopic handle, two wheels; one draw per
// case (vertex colours). Local frame: wheels' axle at the origin, body up +y, handle side at -z.
const SHELLS = [0x1c1e22, 0x22304a, 0x9aa0a6, 0x5a1f24, 0x2f3b33, 0xc9c2b4];
function rbox(w, h, d, r) {      // rounded box (corners rounded in plan, bevelled top/bottom), centred
  const sh = new THREE.Shape(), x = w / 2 - r, z = d / 2 - r;
  sh.moveTo(-x, -d / 2); sh.lineTo(x, -d / 2); sh.quadraticCurveTo(w / 2, -d / 2, w / 2, -z); sh.lineTo(w / 2, z);
  sh.quadraticCurveTo(w / 2, d / 2, x, d / 2); sh.lineTo(-x, d / 2); sh.quadraticCurveTo(-w / 2, d / 2, -w / 2, z);
  sh.lineTo(-w / 2, -z); sh.quadraticCurveTo(-w / 2, -d / 2, -x, -d / 2);
  const b = Math.min(r * 0.6, h * 0.2);
  const g = new THREE.ExtrudeGeometry(sh, { depth: h - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 2, curveSegments: 4 });
  g.rotateX(-Math.PI / 2); g.translate(0, -(h - 2 * b) / 2, 0); return g;
}
function suitcaseGeo(hex, handleUp) {
  const col = new THREE.Color(hex), dark = new THREE.Color(0x141414), alu = new THREE.Color(0x8c8f93);
  const paint = (g, c) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; };
  const parts = [];
  parts.push(paint(rbox(0.36, 0.55, 0.23, 0.035).translate(0, 0.045 + 0.275, 0.095), col));
  for (const x of [-0.09, 0.09]) parts.push(paint(rbox(0.03, 0.5, 0.012, 0.005).translate(x, 0.32, 0.214), col.clone().multiplyScalar(0.82)));
  for (const x of [-0.12, 0.12]) parts.push(paint(new THREE.CylinderGeometry(0.035, 0.035, 0.028, 14).rotateZ(Math.PI / 2).translate(x, 0.035, -0.005), dark));
  const top = 0.6 + handleUp;
  for (const x of [-0.11, 0.11]) parts.push(paint(new THREE.CylinderGeometry(0.009, 0.009, top - 0.55, 8).translate(x, (0.55 + top) / 2, -0.012), alu));
  parts.push(paint(rbox(0.26, 0.028, 0.03, 0.01).translate(0, top, -0.012), dark));
  return mergeGeometries(parts, false);
}
const CASE_MAT = new THREE.MeshStandardMaterial({ name: 'M_carryon', vertexColors: true, roughness: 0.38, metalness: 0.05 });

const BASE = new URL('../assets/crowd/', import.meta.url).href;
const Y_END = 40, X0 = -6.6, X1 = -1.9;
const STATIC = [[-5.6, -23.5], [-3.2, 25.0], [-0.85, 12.9]];      // standing scans on the walkway (dress.glb)
const SEEN = /^(concourse|apron|reception|lounge)/;
// body, height, speed m/s, clip ('walk' | 'jog'), count
const CAST = [
  { body: 'nathan', h: 1.80, n: 3 }, { body: 'eric', h: 1.82, n: 3 }, { body: 'sophia', h: 1.68, n: 3 },
  { body: 'rocketbox', h: 1.76, n: 3 }, { body: 'rocketbox', h: 1.76, n: 1, jog: true },   // one late passenger, running for the gate
];
const b2t = (x, y) => new THREE.Vector3(x, 0, -y);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// prefix of a Renderpeople rig: the bone name before "hip_02"
function rigPrefix(root) {
  let p = null; root.traverse((o) => { if (!p && o.isBone && /hip_02$/.test(o.name)) p = o.name.slice(0, -'hip_02'.length); });
  return p;
}
// Nathan's walk renamed onto another Renderpeople rig: quaternions as they are, the hip translation scaled by the hip
// heights, no other translations (bone lengths differ between bodies)
function retarget(clip, srcRoot, dstRoot) {
  const sp = rigPrefix(srcRoot), dp = rigPrefix(dstRoot);
  const bones = new Map(); dstRoot.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  const sHip = srcRoot.getObjectByName(sp + 'hip_02'), dHip = dstRoot.getObjectByName(dp + 'hip_02');
  const k = dHip && sHip ? dHip.position.y / sHip.position.y : 1;
  const tracks = [];
  for (const t of clip.tracks) {
    const [node, prop] = t.name.split('.');
    if (!node.startsWith(sp)) continue;
    const dn = dp + node.slice(sp.length);
    if (!bones.has(dn)) continue;
    if (prop === 'quaternion') { const c = t.clone(); c.name = dn + '.quaternion'; tracks.push(c); }
    else if (prop === 'position' && node.endsWith('hip_02')) {
      const c = t.clone(); c.name = dn + '.position';
      for (let i = 0; i < c.values.length; i++) c.values[i] *= k;
      tracks.push(c);
    }
  }
  return new THREE.AnimationClip('walk_' + dp, clip.duration, tracks);
}

// how fast an in-place walk clip "walks": the planted foot slides backward at the body's speed. Sample the clip,
// take the lowest foot positions (contact) and their horizontal speed.
function clipSpeed(root, clip, footRe) {
  const mixer = new THREE.AnimationMixer(root), a = mixer.clipAction(clip); a.play();
  let foot = null; root.traverse((o) => { if (!foot && o.isBone && footRe.test(o.name)) foot = o; });
  if (!foot) return 1.3;
  const N = 90, dt = clip.duration / N, pts = [], v = new THREE.Vector3(), inv = new THREE.Matrix4();
  for (let i = 0; i <= N; i++) {
    mixer.setTime(i * dt); root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
    foot.getWorldPosition(v); v.applyMatrix4(inv).multiplyScalar(root.scale.x); pts.push(v.clone());
  }
  const minY = Math.min(...pts.map((p) => p.y));
  const sp = [];
  for (let i = 1; i < pts.length; i++) if (pts[i].y < minY + 0.03 && pts[i - 1].y < minY + 0.03) sp.push(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) / dt);
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  sp.sort((a, b) => a - b);
  return sp.length ? sp[sp.length >> 1] : 1.3;
}

function prepMaterials(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false; o.frustumCulled = true;
    o.geometry.computeBoundingSphere(); o.geometry.boundingSphere.radius = Math.max(o.geometry.boundingSphere.radius, 120);
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) { if (!m) continue; m.roughness = Math.max(m.roughness ?? 0.8, 0.7); m.metalness = 0;
      if (/opacity|hair/i.test(m.name || '')) { m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide; } }
  });
}

export async function createCrowd(scene, loader, zoneAt = null) {
  const [nathan, eric, sophia, rocket] = await Promise.all([
    loader.loadAsync(BASE + 'nathan/scene.gltf'), loader.loadAsync(BASE + 'eric/scene.gltf'),
    loader.loadAsync(BASE + 'sophia/scene.gltf'), loader.loadAsync(BASE + 'rocketbox_male07.glb'),
  ].map((p) => p.catch((e) => { console.warn('[crowd]', e); return null; })));
  const nWalk = nathan?.animations[0];
  const src = {
    nathan: nathan && { root: nathan.scene, clip: nWalk },
    eric: eric && nathan && { root: eric.scene, clip: retarget(nWalk, nathan.scene, eric.scene) },
    sophia: sophia && nathan && { root: sophia.scene, clip: retarget(nWalk, nathan.scene, sophia.scene) },
    rocketbox: rocket && { root: rocket.scene, clip: rocket.animations.find((a) => /^walk$/i.test(a.name)),
      jog: rocket.animations.find((a) => /^jog$/i.test(a.name)) },
  };
  const group = new THREE.Group(); group.name = 'crowd';
  const people = [];
  const speedCache = new Map();
  for (const c of CAST) {
    const S = src[c.body]; if (!S || !S.clip) continue;
    prepMaterials(S.root);
    for (let i = 0; i < c.n; i++) {
      const root = skClone(S.root);
      // normalise: feet on the floor, the given height (the Renderpeople files are in cm under FBX matrices)
      const clip = c.jog && S.jog ? S.jog : S.clip;
      const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip);
      act.play(); mixer.setTime(0); root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root, true);
      const s = (c.h * (0.96 + rnd() * 0.08)) / Math.max(1e-3, box.max.y - box.min.y);
      root.scale.setScalar(s);
      const key = c.body + (c.jog ? ':jog' : '');
      // Rocketbox speeds were measured in La Perle (character.json clipSpeeds), the Renderpeople walk is measured here
      if (!speedCache.has(key)) speedCache.set(key, c.body === 'rocketbox' ? (c.jog ? 1.57 : 1.45) * c.h / 1.76
        : clipSpeed(root, clip, /ball_l_/i));
      const clipV = speedCache.get(key);                       // m/s at timeScale 1, at this scale
      const speed = c.jog ? 2.6 : 1.15 + rnd() * 0.4;          // brisk: people with a plane to catch
      act.timeScale = speed / Math.max(0.3, clipV);
      act.time = rnd() * clip.duration;
      const lift = -box.min.y * s;
      const dir = rnd() < 0.5 ? 1 : -1;
      const lane = X0 + 0.3 + rnd() * (X1 - X0 - 0.6);
      const P = { root, mixer, act, speed, dir, lane, x: lane, y: (rnd() * 2 - 1) * Y_END, lift, yaw: 0, body: c.body, h: c.h };
      group.add(root);
      // most travellers pull a carry-on behind them (tilted, wheels on the floor), a few push a spinner beside them
      if (rnd() < 0.85) {
        const trail = c.jog || rnd() < 0.65;
        const mesh = new THREE.Mesh(suitcaseGeo(SHELLS[Math.floor(rnd() * SHELLS.length)], trail ? 0.42 : 0.33), CASE_MAT);
        mesh.name = 'carryon';
        group.add(mesh); P.bag = { mesh, trail, side: rnd() < 0.7 ? 1 : -1 };
      }
      people.push(P);
    }
  }
  console.info('[crowd]', people.length, 'walkers', JSON.stringify(Object.fromEntries([...speedCache].map(([k, v]) => [k, +v.toFixed(2)]))));
  scene.add(group);

  const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _w = new THREE.Vector3(), _hnd = new THREE.Vector3(), _u = new THREE.Vector3(), _z = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4();
  const place = (P) => {
    P.root.position.set(P.x, P.lift, -P.y); P.root.rotation.y = P.yaw;
    const B = P.bag; if (!B) return;
    // walker frame (three): forward f, side r (their hand side); the handle sits where the hand hangs (~0.44 x height)
    _f.set(Math.sin(P.yaw), 0, Math.cos(P.yaw)); _r.set(_f.z, 0, -_f.x).multiplyScalar(B.side);
    const hy = 0.44 * P.h;
    if (B.trail) {   // pulled: wheels ~0.6 m behind the hand, the case leaning up to the hand
      _hnd.set(P.x, hy, -P.y).addScaledVector(_r, 0.24).addScaledVector(_f, -0.06);
      _w.set(P.x, 0, -P.y).addScaledVector(_r, 0.28).addScaledVector(_f, -0.62);
    } else {         // spinner: upright beside, a little ahead
      _w.set(P.x, 0, -P.y).addScaledVector(_r, 0.36).addScaledVector(_f, 0.12);
      _hnd.copy(_w).setY(hy + 0.1).addScaledVector(_f, 0.0001);
    }
    _u.subVectors(_hnd, _w).normalize();                     // case up axis
    _z.copy(_f).multiplyScalar(-1);                           // shell face away from the walker (handle side toward them)
    _z.addScaledVector(_u, -_z.dot(_u)).normalize();
    _x.crossVectors(_u, _z);
    _m.makeBasis(_x, _u, _z).setPosition(_w);
    B.mesh.matrixAutoUpdate = false; B.mesh.matrix.copy(_m); B.mesh.matrixWorldNeedsUpdate = true;
  };
  for (const P of people) { P.yaw = P.dir > 0 ? Math.PI : 0; place(P); }

  function update(dt, camera) {
    const zid = zoneAt ? (zoneAt(camera.position)?.id || '') : 'concourse';
    const vis = SEEN.test(zid);
    if (group.visible !== vis) group.visible = vis;
    if (!vis) return;
    const cx = camera.position.x, cy = -camera.position.z;
    for (const P of people) {
      // steering in the plan: along the lane, back toward the lane, away from the camera / statics / each other
      let vx = (P.lane - P.x) * 0.6, vy = P.dir * P.speed;
      const push = (ox, oy, r, k) => {
        const dx = P.x - ox, dy = P.y - oy, d = Math.hypot(dx, dy);
        if (d < r && d > 1e-3) {
          const w = (1 - d / r) * k;
          vx += (dx / d) * w * 2.2;                              // mostly sideways: people step round, not back
          if (Math.sign(oy - P.y) === P.dir) vy *= 1 - Math.min(0.7, w * 0.5);   // and ease off behind someone
        }
      };
      push(cx, cy, 2.4, 1.4);
      for (const [sx, sy] of STATIC) push(sx, sy, 1.2, 1.0);
      for (const Q of people) if (Q !== P) push(Q.x, Q.y, 0.9, 0.8);
      P.x = THREE.MathUtils.clamp(P.x + vx * dt, X0, X1);
      P.y += vy * dt;
      if (P.y * P.dir > Y_END) { P.y = -P.dir * Y_END; P.lane = X0 + 0.3 + rnd() * (X1 - X0 - 0.6); P.x = P.lane; }
      const want = Math.atan2(vx, -vy);                          // three yaw of a body facing +Z, walking (vx, -vy)
      let d = want - P.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      P.yaw += d * (1 - Math.exp(-6 * dt));
      place(P);
      P.act.timeScale = (Math.hypot(vx, vy) / P.speed) * (P.baseTS ??= P.act.timeScale);
      P.mixer.update(dt);
    }
  }
  return { group, update, people };
}
