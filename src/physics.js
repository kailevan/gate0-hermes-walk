// First-person collision: one three-mesh-bvh BVH over collision.glb (walls, masses, furniture, vitrine glass,
// floors, invisible walk bounds). Adapted from La Perle web/src/physics.js (resolveCapsule + groundAt kept,
// camera BVH / sun test dropped: first person, everything baked).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';

function bake(meshes) {
  const geos = meshes.map((m) => {
    m.updateWorldMatrix(true, false);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', m.geometry.attributes.position.clone());
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    else g.setIndex([...Array(g.attributes.position.count).keys()]);
    g.applyMatrix4(m.matrixWorld);
    return g;
  });
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  geos.forEach((g) => g !== merged && g.dispose());
  return merged;
}

export function createCollision(collisionScene) {
  const meshes = [];
  collisionScene.updateMatrixWorld(true);
  collisionScene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const geo = bake(meshes);
  const bvh = new MeshBVH(geo, { targetLeafSize: 12 });
  const seg = new THREE.Line3(), box = new THREE.Box3();
  const triPt = new THREE.Vector3(), capPt = new THREE.Vector3(), dir = new THREE.Vector3();
  const ray = new THREE.Ray(), down = new THREE.Vector3(0, -1, 0);

  return {
    tris: geo.index.count / 3,
    // Push a vertical capsule (feet at `feet`, sphere bottom lifted by `lift` so thresholds are stepped, not
    // blocked) out of the geometry. Horizontal correction only; height comes from groundAt().
    resolveCapsule(feet, radius, height, lift) {
      const start = feet.y + lift + radius, end = feet.y + height - radius;
      seg.start.set(feet.x, start, feet.z);
      seg.end.set(feet.x, Math.max(start, end), feet.z);
      for (let pass = 0; pass < 3; pass++) {
        box.makeEmpty(); box.expandByPoint(seg.start); box.expandByPoint(seg.end);
        box.min.addScalar(-radius); box.max.addScalar(radius);
        let hit = false;
        bvh.shapecast({
          intersectsBounds: (b) => b.intersectsBox(box),
          intersectsTriangle: (tri) => {
            const d = tri.closestPointToSegment(seg, triPt, capPt);
            if (d < radius) {
              dir.subVectors(capPt, triPt); dir.y = 0;
              const l = dir.length();
              if (l < 1e-5) return;
              dir.multiplyScalar((radius - d) / l);
              seg.start.add(dir); seg.end.add(dir);
              hit = true;
            }
          },
        });
        if (!hit) break;
      }
      feet.x = seg.start.x; feet.z = seg.start.z;
    },
    // Highest walkable surface under (x, z) no higher than maxY, or null.
    groundAt(x, z, maxY, depth = 4) {
      ray.origin.set(x, maxY + 0.02, z); ray.direction.copy(down);
      const hits = bvh.raycast(ray, THREE.DoubleSide, 0, depth);
      let best = null;
      for (const h of hits) if (h.point.y <= maxY + 0.021 && (best === null || h.point.y > best)) best = h.point.y;
      return best;
    },
  };
}
