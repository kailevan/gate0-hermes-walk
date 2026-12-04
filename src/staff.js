// staff.js: L'Escale Hermès staff (Kai 2026-12-04). Tripo figures (Codex A-pose refs -> Tripo image-to-3D ->
// Tripo auto-rig, Mixamo skeleton) in the one uniform, each playing its Tripo idle clip so nobody stands frozen.
// GLBs are normalised to 1.0 m tall, feet at y = 0, facing +Z: scaled to a real height here.
// Placement in the Blender plan frame (x into the store, y north); three = (x, z up, -y). ?nostaff hides them.
//
//   import { createStaff } from './staff.js';
//   const staff = await createStaff(scene, loader);   staff.update(dt) every frame
import * as THREE from 'three';

const BASE = new URL('../assets/staff/', import.meta.url).href;
// id, height m, plan (x, y), plan point they face, clip
const CAST = [
  ['reception_f',  1.64, [3.55, 0.05],  [0.9, -0.6],  'idle'],    // behind the oval desk, greeting the door
  ['therapist_m',  1.80, [11.8, 1.9],   [7.1, 0.0],   'idle'],    // lounge, waiting to lead her to the treatment room
  ['therapist_f',  1.68, [13.82, 6.75], [14.65, 6.75], 'idle'],  // treatment room for two, in the aisle beside Alexandra's bed (t20_bed_1_n)
  ['tea_host_f',   1.66, [19.25, 1.6],  [19.0, -2.6], 'idle'],    // tea bar, at the counter end
];

export async function createStaff(scene, loader) {
  const mixers = [], group = new THREE.Group(); group.name = 'staff';
  await Promise.all(CAST.map(async ([id, h, p, look, clipName]) => {
    try {
      const g = await loader.loadAsync(`${BASE}g0_staff_${id}.glb`);
      const root = g.scene;
      const box = new THREE.Box3().setFromObject(root), s = h / Math.max(1e-3, box.max.y - box.min.y);
      root.scale.setScalar(s);
      root.position.set(p[0], -box.min.y * s, -p[1]);
      // face the look point: the model faces +Z, three direction = (dx, -dy)
      root.rotation.y = Math.atan2(look[0] - p[0], -(look[1] - p[1]));
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;                 // skinned bounds don't follow the idle
        o.castShadow = false; o.receiveShadow = false;
        o.userData.kind = 'staff';
        const m = o.material; if (m) { m.roughness = 0.85; m.metalness = 0; if (m.map) m.map.anisotropy = 4; }
      });
      if (g.animations.length) {
        const mixer = new THREE.AnimationMixer(root);
        const clip = g.animations.find((c) => c.name.toLowerCase().includes(clipName)) || g.animations[0];
        const a = mixer.clipAction(clip); a.play(); a.time = Math.random() * clip.duration;   // not in sync
        mixers.push(mixer);
      }
      group.add(root);
    } catch (e) { console.warn('[staff]', id, e); }
  }));
  scene.add(group);
  return { group, update: (dt) => { for (const m of mixers) m.update(dt); } };
}
