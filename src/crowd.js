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
const STATIC = [[-5.6, -23.5], [-3.2, 25.0], [-0.85, 12.9], [-2.05, -6.6], [-2.05, 6.15]];      // standing scans + standers on the walkway
const SEEN = /^(concourse|apron|reception|lounge)/;
// Standing travellers with their case on the floor beside them (Kai 2026-12-07), idle animations; clear of the guided
// route (in: y -5.5..-1.5, out: y 1..3) and of the walking lanes. [x, y, face x, face y, body, idle clip, case side]
const STANDERS = [
  [-14.5, -3.4, -15.3, -2.8, 'rb:Female_Adult_05', 'Idle', 1], [-15.3, -2.8, -14.5, -3.4, 'rb:Female_Adult_12', 'Idle2', -1],   // a pair talking at the gate
  [-13.6, -7.8, -22.0, -7.0, 'rb:Female_Adult_02', 'Idle3', 1],        // watching the planes
  [-10.21, -7.69, -8.6, -5.6, 'rb:Female_Adult_03', 'Idle', -1],       // checking the departures board
  [-2.05, -6.6, 0.6, -6.6, 'rb:Male_Adult_19', 'Idle2', -1],           // at the Hermès window (south)
  [-2.05, 6.15, 0.6, 6.0, 'sophia', 0, 1],                             // at the Hermès window (north)
  [-7.4, 8.6, -7.0, 9.4, 'rb:Female_Adult_09', 'Idle3', -1], [-7.0, 9.4, -7.4, 8.6, 'rb:Female_Adult_15', 'Idle', 1],   // a pair further up the hall
];
// body, height, speed m/s, clip ('walk' | 'jog'), count
// Kai 2026-12-07: "make sure you can't see the exact same one more than once": every person is a different body.
// 'rb:<name>' = Microsoft Rocketbox adults (MIT) run through La Perle's webexport/10_character.py (Mixamo Walk / Jog /
// Idle clips baked on each body) -> assets/crowd/rb/<name>.glb
const RB = ['Female_Adult_02', 'Female_Adult_03', 'Female_Adult_05', 'Female_Adult_09', 'Female_Adult_12', 'Female_Adult_15',
  'Male_Adult_02', 'Male_Adult_04', 'Male_Adult_06', 'Male_Adult_08', 'Male_Adult_12', 'Male_Adult_14', 'Male_Adult_19', 'Male_Adult_20'];
const H = (b) => /Female|sophia/.test(b) ? 1.67 : 1.79;
// Kai 2026-12-07 "some walk in a very weird way": the Mixamo walk on the female Rocketbox bodies kicks the heel high
// behind (it was captured on a man), so the women stand (idles look natural) and the men walk.
const CAST = ['nathan', 'rocketbox', 'rb:Male_Adult_02', 'rb:Male_Adult_04', 'rb:Male_Adult_08', 'rb:Male_Adult_12',
  'rb:Male_Adult_14', 'rb:Male_Adult_20'].map((body) => ({ body, h: H(body), n: 1 }))
  .concat([{ body: 'rb:Male_Adult_06', h: 1.79, n: 1, jog: true }]);   // one late passenger, running for the gate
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

// crowd textures at 512 px (Kai's M1 has 8 GB shared memory; 14 Rocketbox bodies x 5 maps at 1k were ~375 MB of GPU
// memory, the walkers are small on screen). Downscaled once per source texture through a canvas.
const _small = new Map();
function shrink(tex, max = 512) {
  if (!tex || !tex.image || _small.has(tex)) return _small.get(tex) || tex;
  const im = tex.image, w = im.width || im.videoWidth, h = im.height || im.videoHeight;
  if (!w || Math.max(w, h) <= max) { _small.set(tex, tex); return tex; }
  const k = max / Math.max(w, h), cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  const t = new THREE.CanvasTexture(cv); t.flipY = tex.flipY; t.colorSpace = tex.colorSpace; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  t.channel = tex.channel; t.generateMipmaps = true; tex.dispose(); _small.set(tex, t); return t;
}
function prepMaterials(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false; o.frustumCulled = true;
    o.geometry.computeBoundingSphere(); o.geometry.boundingSphere.radius = Math.max(o.geometry.boundingSphere.radius, 120);
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) { if (!m) continue;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k] = shrink(m[k]);
      m.roughness = Math.max(m.roughness ?? 0.8, 0.7); m.metalness = 0;
      if (/opacity|hair/i.test(m.name || '')) { m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide; } }
  });
}

export async function createCrowd(scene, loader, zoneAt = null) {
  const [nathan, sophia, rocket, ...rbs] = await Promise.all([
    loader.loadAsync(BASE + 'nathan/scene.gltf'), loader.loadAsync(BASE + 'sophia/scene.gltf'), loader.loadAsync(BASE + 'rocketbox_male07.glb'),
    ...RB.map((n) => loader.loadAsync(BASE + 'rb/' + n + '.glb')),
  ].map((p) => p.catch((e) => { console.warn('[crowd]', e); return null; })));
  const eric = null;
  const nWalk = nathan?.animations[0];
  const src = {
    nathan: nathan && { root: nathan.scene, clip: nWalk },
    eric: eric && nathan && { root: eric.scene, clip: retarget(nWalk, nathan.scene, eric.scene) },
    sophia: sophia && nathan && { root: sophia.scene, clip: retarget(nWalk, nathan.scene, sophia.scene) },
    rocketbox: rocket && { root: rocket.scene, clip: rocket.animations.find((a) => /^walk$/i.test(a.name)),
      jog: rocket.animations.find((a) => /^jog$/i.test(a.name)) },
  };
  RB.forEach((n, k) => { const g = rbs[k]; if (!g) return;
    src['rb:' + n] = { root: g.scene, clip: g.animations.find((a) => /^walk$/i.test(a.name)), jog: g.animations.find((a) => /^jog$/i.test(a.name)), anims: g.animations }; });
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
      if (!speedCache.has(key)) speedCache.set(key, /^(rocketbox|rb:)/.test(c.body) ? (c.jog ? 1.57 : 1.45) * c.h / 1.76
        : clipSpeed(root, clip, /ball_l_/i));
      const clipV = speedCache.get(key);                       // m/s at timeScale 1, at this scale
      const speed = c.jog ? 2.6 : 1.2 + rnd() * 0.25;          // brisk but natural (clip ~1.34-1.45 m/s at scale 1)
      act.timeScale = speed / Math.max(0.3, clipV);
      act.time = rnd() * clip.duration;
      const lift = -box.min.y * s;
      const dir = rnd() < 0.5 ? 1 : -1;
      const lane = X0 + 0.3 + rnd() * (X1 - X0 - 0.6);
      const P = { root, mixer, act, speed, dir, lane, x: lane, y: (rnd() * 2 - 1) * Y_END, lift, yaw: 0, body: c.body, h: c.h };
      group.add(root);
      // most travellers pull a carry-on behind them (tilted, wheels on the floor), a few push a spinner beside them
      if (false) {   // Kai 2026-12-07: a case beside a walker who isn't holding it reads wrong; luggage stays with the standers
        const trail = c.jog || rnd() < 0.65;
        const mesh = new THREE.Mesh(suitcaseGeo(SHELLS[Math.floor(rnd() * SHELLS.length)], trail ? 0.42 : 0.33), CASE_MAT);
        mesh.name = 'carryon';
        group.add(mesh); P.bag = { mesh, trail, side: rnd() < 0.7 ? 1 : -1 };
      }
      people.push(P);
    }
  }
  // standers: idle clips (Sophia's own idle is renamed onto Nathan / Eric like the walk)
  const sIdle = sophia?.animations[0];
  const idleOf = (body, name) => body.startsWith('rb:') ? src[body]?.anims.find((a) => a.name === name)
    : body === 'rocketbox' ? rocket?.animations.find((a) => a.name === name)
    : body === 'sophia' ? sIdle : (sIdle && src[body] ? retarget(sIdle, sophia.scene, src[body].root) : null);
  const standers = [];
  for (const [x, y, fx, fy, body, clipName, side] of STANDERS) {
    const S = src[body], clip = S && idleOf(body, clipName); if (!clip) continue;
    const root = skClone(S.root), mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip);
    act.play(); act.time = rnd() * clip.duration; mixer.update(0); root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true), h = body === 'sophia' ? 1.68 : 1.79;
    const s = (h * (0.97 + rnd() * 0.06)) / Math.max(1e-3, box.max.y - box.min.y);
    root.scale.setScalar(s);
    const yaw = Math.atan2(fx - x, -(fy - y));
    root.position.set(x, -box.min.y * s, -y); root.rotation.y = yaw;
    group.add(root);
    // their case: upright on its wheels beside them, handle side toward them, handle up on some
    const mesh = new THREE.Mesh(suitcaseGeo(SHELLS[Math.floor(rnd() * SHELLS.length)], rnd() < 0.5 ? 0.33 : -0.04), CASE_MAT);
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), r = new THREE.Vector3(f.z, 0, -f.x).multiplyScalar(side);
    mesh.position.set(x, 0, -y).addScaledVector(r, 0.42).addScaledVector(f, 0.05);
    mesh.rotation.y = yaw + side * Math.PI / 2 + (rnd() - 0.5) * 0.5;
    group.add(mesh);
    standers.push({ root, mixer });
  }
  console.info('[crowd]', standers.length, 'standing');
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
      P.act.timeScale = THREE.MathUtils.clamp(Math.hypot(vx, vy) / P.speed, 0.85, 1.05) * (P.baseTS ??= P.act.timeScale);   // no sudden pace changes
      P.mixer.update(dt);
    }
    for (const T of standers) T.mixer.update(dt);
  }
  return { group, update, people: people.concat(standers) };
}
