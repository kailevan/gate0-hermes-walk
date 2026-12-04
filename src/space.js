// Frame helpers + room lookup. Blender/layout frame (x, y, z-up) -> three.js (x, z, -y).
import * as THREE from 'three';

export const b2t = (x, y, z = 0) => new THREE.Vector3(x, z, -y);
export const t2b = (v) => [v.x, -v.z, v.y];

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}

export function createZones(zonesJson) {
  const zones = zonesJson.zones;
  let last = null;
  return {
    zones,
    // room under a three.js position; keeps the last room in thresholds/doorways (no flicker)
    at(v) {
      const [x, y] = t2b(v);
      for (let i = zones.length - 1; i >= 0; i--) if (inPoly(x, y, zones[i].polygon)) { last = zones[i]; return last; }
      return last;
    },
  };
}

// yaw/pitch (radians) looking from a to b, for a camera with rotation order YXZ
export function yawPitch(from, to) {
  const d = new THREE.Vector3().subVectors(to, from);
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
}

export function quatFrom(yaw, pitch) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
}
