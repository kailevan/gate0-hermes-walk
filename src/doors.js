// Doors that open as you walk up to them and close behind you. Modelled SHUT in Blender.
//  - swing doors (layout auto_open_deg): the two changing-room entrance doors and the two changing->lounge doors.
//    They open when you are within NEAR and facing the doorway, or standing on the side they swing into.
//  - curved sliders (g0_slide = 1, mod_shell._curved_sliders): the 6 walnut leaves on the lounge->treatment
//    openings. A slide along the ellipse is a rotation about the best-fit circle's centre (g0_hinge), so the same
//    pivot code moves them. Like an automatic door they open whenever you are within NEAR_SLIDE, from either side
//    and whatever you face (so the guided treatment stop, 1.15 m from its doorway, holds its door open).
// Each door node carries g0_hinge [x, y] (layout frame), g0_rest_deg (the modelled angle), g0_open_deg and
// g0_swing (+1 = counter-clockwise seen from above). The leaf does not collide (it moves); collision.glb holds
// an invisible copy at the open pose, so the open leaf still stops you.
import * as THREE from 'three';
import { b2t } from './space.js';

const NEAR = 1.4;      // m from the doorway centre (horizontal) ...
const FACING = 0.25;   // ... and looking toward it (cos), or already standing on the swing side
const SPEED = 1.6;     // 1 - exp(-k dt) easing per second: ~1 s to swing 90 degrees
const NEAR_SLIDE = 1.6;   // m from the doorway centre for the sliders (no facing test)

export function createDoors(nodes) {
  const byId = new Map();
  for (const o of nodes) {
    const u = o.userData, id = u.g0_door;
    if (!byId.has(id)) {
      const h = b2t(u.g0_hinge[0], u.g0_hinge[1], 0);
      const pivot = new THREE.Group(); pivot.position.copy(h); pivot.name = 'door:' + id;
      byId.set(id, { id, pivot, hinge: h, rest: u.g0_rest_deg || 0, open: u.g0_open_deg, swing: u.g0_swing || 1,
        slide: !!u.g0_slide, cur: u.g0_rest_deg || 0, centre: null, meshes: [] });
    }
    const d = byId.get(id);
    o.position.sub(d.hinge);        // geometry is in world space at the rest pose: re-centre it on the hinge
    d.pivot.add(o); d.meshes.push(o);
  }
  const doors = [...byId.values()];
  const box = new THREE.Box3(), c = new THREE.Vector3();
  for (const d of doors) {
    box.makeEmpty();
    for (const m of d.meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().translate(m.position)); }
    box.getCenter(c); c.add(d.hinge);
    // doorway centre = the middle of the shut leaf
    d.centre = new THREE.Vector3(c.x, 0, c.z);
    // swing side: the wall normal the leaf turns toward when it opens (unit, horizontal)
    const sgn = Math.sign(((d.open ?? d.rest) - d.rest) * d.swing) || 1;
    d.side = new THREE.Vector3(c.x - d.hinge.x, 0, c.z - d.hinge.z).normalize()
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), sgn * Math.PI / 2);
  }
  const fwd = new THREE.Vector3(), to = new THREE.Vector3();
  // When a door opens (Kai 2026-12-04: "doors should only open when they really should, not when you walk past"):
  //  guided  only if the route about to be travelled goes through the doorway (ctx.ahead), or at a hold whose stop
  //          says so (ctx.openAhead: the door straight ahead within 2.6 m), plus while standing in the doorway
  //  free    only when close, looking at it AND walking toward it; then it stays open while you're near (hysteresis)
  function wanted(d, camera, ctx) {
    to.set(d.centre.x - camera.position.x, 0, d.centre.z - camera.position.z);
    const dist = to.length(); if (dist > 1e-4) to.multiplyScalar(1 / dist);
    const isOpen = Math.abs(d.cur - d.rest) > 5;
    if (dist < 0.65) return true;                                   // in the doorway: never close on someone
    if (ctx.mode === 'guided') {
      for (const p of ctx.ahead || []) if (Math.hypot(p.x - d.centre.x, p.z - d.centre.z) < 0.7) return true;
      if (ctx.openAhead && dist < 2.6 && fwd.dot(to) > 0.85) return true;
      return isOpen && dist < 1.1 && ctx.moving;                     // just went through: close once clear
    }
    const v = ctx.vel, speed = v ? Math.hypot(v.x, v.z) : 0;
    const toward = speed > 0.25 && (v.x * to.x + v.z * to.z) / speed > 0.55;
    const reach = d.slide ? 1.35 : 1.2;
    if (dist < reach && fwd.dot(to) > 0.6 && toward) return true;
    return isOpen && dist < 1.5;
  }
  return {
    doors,
    group: (() => { const g = new THREE.Group(); g.name = 'doors'; doors.forEach((d) => g.add(d.pivot)); return g; })(),
    update(dt, camera, ctx = { mode: 'free' }) {
      camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
      for (const d of doors) {
        if (d.open == null) continue;
        const want = wanted(d, camera, ctx) ? d.open : d.rest;
        d.cur += (want - d.cur) * (1 - Math.exp(-SPEED * 3 * dt));
        d.pivot.rotation.y = THREE.MathUtils.degToRad((d.cur - d.rest) * d.swing);
      }
    },
    // instant (stills, jumps)
    settle(camera, ctx) { for (let i = 0; i < 60; i++) this.update(0.05, camera, ctx); },
  };
}
