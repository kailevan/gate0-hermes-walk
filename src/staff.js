// staff.js: L'Escale Hermès staff (Kai 2026-12-04). Tripo figures (Codex A-pose refs -> Tripo image-to-3D ->
// Tripo auto-rig, Mixamo skeleton) in the one uniform. GLBs are normalised to 1.0 m tall, feet at y = 0, facing +Z.
// Placement in the Blender plan frame (x into the store, y north); three = (x, z up, -y). ?nostaff hides them.
//
// Kai round 2 (2026-12-04): the lounge therapist and the tea host WALK (patrol out of the guided route, pause at
// each end, crossfade idle <-> walk), everyone has a body you can't walk through (staff.push(feet) in player.js),
// and a walker stops and turns to you when you come close instead of walking into you.
// Only therapist_m ships a walk clip; all four share the same Mixamo skeleton, so his walk drives the tea host too.
//
//   import { createStaff } from './staff.js';
//   const staff = await createStaff(scene, loader);   staff.update(dt, camera) every frame; staff.push(feet, r)
import * as THREE from 'three';

const BASE = new URL('../assets/staff/', import.meta.url).href;
const WALK_SPEED = 0.62;            // m/s: unhurried spa pace; the in-place walk clip is slowed to match
const BODY_R = 0.26;                // collision radius of a person
// id, height m, plan (x, y), plan point they face (standing), patrol (plan points, walked back and forth)
const CAST = [
  { id: 'reception_f', h: 1.64, p: [3.55, 0.05], look: [0.9, -0.6], seen: /^(reception|concourse|lounge|changing)/ },                       // behind the oval desk
  { id: 'therapist_m', h: 1.80, p: [13.8, -1.6], look: [7.1, 0.0],                             // lounge, south aisle
    patrol: [[9.0, -1.6], [11.4, -1.65], [13.8, -1.6]], pause: [3.5, 6], seen: /^(lounge|reception|changing|treatment|tea)/ },                    // (guided uses the north side)
  { id: 'therapist_f', h: 1.68, p: [13.84, 6.05], look: [14.65, 6.3], seen: /^(treatment20_n|lounge)/ },                    // beside Alexandra's bed   // Kai 2026-12-07: clear of the stool (13.81, 6.89)
  { id: 'tea_host_f', h: 1.66, p: [19.5, -0.6], look: [18.8, -0.6],                           // tea bar, counter side
    patrol: [[19.5, -0.7], [19.5, 1.35]], pause: [4, 7], seen: /^(tea|lounge|quiet)/ },
];
const b2t = (x, y) => new THREE.Vector3(x, 0, -y);
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const angLerp = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };

export async function createStaff(scene, loader, zoneAt = null) {
  const group = new THREE.Group(); group.name = 'staff';
  const loaded = await Promise.all(CAST.map((c) => loader.loadAsync(`${BASE}g0_staff_${c.id}.glb`).catch((e) => { console.warn('[staff]', c.id, e); return null; })));
  let walkClip = null;
  loaded.forEach((g) => { if (!walkClip && g) walkClip = g.animations.find((a) => /walk/i.test(a.name)) || null; });
  const people = [];
  CAST.forEach((c, i) => {
    const g = loaded[i]; if (!g) return;
    const root = g.scene;
    const box = new THREE.Box3().setFromObject(root), s = c.h / Math.max(1e-3, box.max.y - box.min.y);
    root.scale.setScalar(s);
    const pos = b2t(...c.p); pos.y = -box.min.y * s; root.position.copy(pos);
    root.rotation.y = yawTo(pos, b2t(...c.look));
    root.traverse((o) => {
      if (!o.isMesh) return;
      // perf (Kai: stutters): real bounds so the frustum culls them; the bind-pose sphere is grown to cover the idle/walk
      o.geometry.computeBoundingSphere(); o.geometry.boundingSphere.radius = Math.max(o.geometry.boundingSphere.radius, 0.75);
      o.frustumCulled = true; o.castShadow = false; o.receiveShadow = false; o.userData.kind = 'staff';
      const m = o.material; if (m) { m.roughness = 0.85; m.metalness = 0; if (m.map) m.map.anisotropy = 4; }
    });
    const mixer = new THREE.AnimationMixer(root);
    const idleClip = g.animations.find((a) => /idle/i.test(a.name)) || g.animations.find((a) => !/walk/i.test(a.name));
    const idle = idleClip ? mixer.clipAction(idleClip) : null;
    if (idle) { idle.play(); idle.time = Math.random() * idleClip.duration; }
    let walk = null;
    if (c.patrol && walkClip) {
      walk = mixer.clipAction(walkClip, root);
      walk.play(); walk.setEffectiveWeight(0);
      // the clip walks in place: slow it to the patrol speed (assume ~1.2 m per cycle of the 2.33 s Tripo walk)
      walk.timeScale = WALK_SPEED / (1.2 / walkClip.duration);
    }
    group.add(root);
    const startEnd = c.patrol && Math.hypot(c.p[0] - c.patrol[c.patrol.length - 1][0], c.p[1] - c.patrol[c.patrol.length - 1][1]) < 0.1;
    people.push({ c, root, mixer, idle, walk, w: 0, leg: startEnd ? -1 : 1, seg: startEnd ? c.patrol.length - 1 : 0, wait: 1 + Math.random() * 3, yaw: root.rotation.y,
      pts: c.patrol ? c.patrol.map((q) => b2t(...q)) : null });
  });
  scene.add(group);

  const camFlat = new THREE.Vector3(), dir = new THREE.Vector3();
  function update(dt, camera) {
    camFlat.set(camera.position.x, 0, camera.position.z);
    const zid = zoneAt ? (zoneAt(camera.position)?.id || '') : '';
    for (const P of people) {
      // only draw + animate someone when you're in (or right next to) their room: 4 x 50k skinned triangles drawn
      // everywhere behind walls were the boutique/changing/treatment stutters (Kai 2026-12-04)
      const vis = !P.c.seen || !zoneAt || P.c.seen.test(zid);
      if (P.root.visible !== vis) P.root.visible = vis;
      if (!vis) continue;
      if (!P.pts && P.face !== undefined) {                 // standing staff told where to look (main.js staff.face)
        const here = new THREE.Vector3(P.root.position.x, 0, P.root.position.z);
        const tgt = P.face === 'camera' ? camFlat : (P.face ? b2t(...P.face) : b2t(...P.c.look));
        P.yaw = angLerp(P.yaw, yawTo(here, tgt), 1 - Math.exp(-3 * dt)); P.root.rotation.y = P.yaw;
      }
      let moving = false;
      if (P.pts) {
        const here = new THREE.Vector3(P.root.position.x, 0, P.root.position.z);
        const near = here.distanceTo(camFlat) < 1.35;              // someone is right there: stop, turn to them
        if (near) { P.yaw = angLerp(P.yaw, yawTo(here, camFlat), 1 - Math.exp(-4 * dt)); }
        else if (P.wait > 0) {
          P.wait -= dt;
        } else {
          const target = P.pts[P.seg + P.leg];
          dir.subVectors(target, here); const d = dir.length();
          if (d < 0.05) {
            P.seg += P.leg;
            if (P.seg + P.leg < 0 || P.seg + P.leg >= P.pts.length) { P.leg = -P.leg; P.wait = P.c.pause[0] + Math.random() * (P.c.pause[1] - P.c.pause[0]); }
          } else {
            const want = Math.atan2(dir.x, dir.z);
            P.yaw = angLerp(P.yaw, want, 1 - Math.exp(-5 * dt));
            // only step once roughly facing the way (no moonwalk), and ease in/out near the ends
            const facing = Math.cos(want - P.yaw);
            if (facing > 0.6) {
              const step = Math.min(d, WALK_SPEED * dt * Math.min(1, P.w * 1.5) * Math.min(1, d / 0.35 + 0.25));
              P.root.position.x += (dir.x / d) * step; P.root.position.z += (dir.z / d) * step;
            }
            moving = true;
          }
        }
        P.root.rotation.y = P.yaw;
      }
      // crossfade idle <-> walk
      P.w += ((moving ? 1 : 0) - P.w) * (1 - Math.exp(-4 * dt));
      if (P.walk) { P.walk.setEffectiveWeight(P.w); if (P.idle) P.idle.setEffectiveWeight(1 - P.w); }
      P.mixer.update(dt);
    }
  }
  // keep a capsule (feet, radius) out of every person: called by the player after the world collision
  function push(feet, r) {
    for (const P of people) {
      const dx = feet.x - P.root.position.x, dz = feet.z - P.root.position.z, d = Math.hypot(dx, dz), min = r + BODY_R;
      if (d < min && d > 1e-4) { feet.x += (dx / d) * (min - d); feet.z += (dz / d) * (min - d); }
    }
  }
  // face(id, 'camera' | [x, y] plan point | null = back to their default look)
  function face(id, target) { const P = people.find((q) => q.c.id === id); if (P) P.face = target; }
  // move(id, [x, y] plan point | null = back to the cast spot): a standing person changes place (done out of sight)
  function move(id, p) { const P = people.find((q) => q.c.id === id); if (!P) return; const t = b2t(...(p || P.c.p));
    P.root.position.x = t.x; P.root.position.z = t.z; }
  return { group, update, push, people, face, move };
}
