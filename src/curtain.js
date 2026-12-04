// The sheer silk curtain (reception <-> lounge): you walk through it. Slow sway, and vertices near the camera
// ease away from it so passing reads as parting silk. CPU deform of the two small panels (~3k verts each).
import * as THREE from 'three';

export function createCurtains(meshes) {
  const items = meshes.map((m) => {
    const g = m.geometry;
    g.computeBoundingBox();
    return { m, g, rest: Float32Array.from(g.attributes.position.array), part: 0, y0: g.boundingBox.min.y, y1: g.boundingBox.max.y };
  });
  const cam = new THREE.Vector3();
  return {
    update(t, dt, camera) {
      cam.copy(camera.position);
      for (const it of items) {
        const pos = it.g.attributes.position, a = pos.array, r = it.rest;
        const bb = it.g.boundingBox;
        // web integrator 2026-11-30: the modelled curtain is now ~10x denser; only deform it when you are near
        // enough to see it move, and skip the per-frame normal rebuild (the sway is millimetres)
        const far = Math.hypot(cam.x - (bb.min.x + bb.max.x) / 2, cam.z - (bb.min.z + bb.max.z) / 2) > 9;
        if (far) continue;
        // how close is the camera to this panel (horizontal); ease the parting in and out
        const cx = THREE.MathUtils.clamp(cam.x, bb.min.x, bb.max.x), cz = THREE.MathUtils.clamp(cam.z, bb.min.z, bb.max.z);
        const near = Math.hypot(cam.x - cx, cam.z - cz) < 1.2 ? 1 : 0;
        it.part += (near - it.part) * (1 - Math.exp(-4 * dt));
        const part = it.part;
        for (let i = 0; i < a.length; i += 3) {
          const x = r[i], y = r[i + 1], z = r[i + 2];
          const hang = 1 - (y - it.y0) / (it.y1 - it.y0 + 1e-6);                 // the hem moves most
          let ox = 0.018 * hang * Math.sin(t * 0.55 + z * 2.1 + y * 0.6);
          let oz = 0.010 * hang * Math.sin(t * 0.37 + z * 1.3);
          if (part > 0.001) {
            const dx = x - cam.x, dz = z - cam.z, dy = (y - (cam.y - 0.5)) * 0.6;
            const d = Math.hypot(dx, dz, dy);
            if (d < 0.75) {
              const k = (1 - d / 0.75) ** 2 * 0.6 * part, l = Math.hypot(dx, dz) || 1;
              ox += (dx / l) * k; oz += (dz / l) * k;
            }
          }
          a[i] = x + ox; a[i + 2] = z + oz;
        }
        pos.needsUpdate = true;
      }
    },
  };
}
