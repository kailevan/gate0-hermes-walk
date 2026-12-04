// Free first-person walk: WASD + mouse (pointer lock, drag fallback), capsule against the collision BVH.
// Feel from Acqua di Gio walking.js: eased velocity v.lerp(target, 1 - exp(-8 dt)); slow and calm (a spa).
import * as THREE from 'three';

export const EYE = 1.56;          // Kai 2026-11-30: 1.65 felt "super tall"; 1.56 = his Acqua di Gio standing eye height (also tour.py EYE)
const RADIUS = 0.28, HEIGHT = 1.7, STEP = 0.18;
const WALK = 1.3, RUN = 2.2;
const PITCH_MAX = THREE.MathUtils.degToRad(80);

export function createPlayer({ camera, collision }) {
  const feet = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const target = new THREE.Vector3();
  let yaw = 0, pitch = 0;
  let blockers = null;           // (feet, radius) => pushes the capsule out of people (staff.js)
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();

  function apply() {
    camera.position.set(feet.x, feet.y + EYE, feet.z);
    camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  }

  return {
    feet, vel,
    setBlockers(fn) { blockers = fn; },
    // take over from any camera pose (guided -> free keeps the exact pose)
    fromCamera() {
      feet.set(camera.position.x, camera.position.y - EYE, camera.position.z);
      // same step rule as update(): never snap up onto furniture (a tub chair is 0.68 m); no ground -> floor
      const g = collision.groundAt(feet.x, feet.z, feet.y + STEP);
      feet.y = g !== null ? g : 0;
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      yaw = e.y; pitch = THREE.MathUtils.clamp(e.x, -PITCH_MAX, PITCH_MAX);
      vel.set(0, 0, 0);
      collision.resolveCapsule(feet, RADIUS, HEIGHT, STEP);
      apply();
    },
    look(dyaw, dpitch) {
      yaw += dyaw; pitch = THREE.MathUtils.clamp(pitch + dpitch, -PITCH_MAX, PITCH_MAX);
    },
    update(dt, move, run) {
      fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      target.set(0, 0, 0).addScaledVector(fwd, move.y).addScaledVector(right, move.x).multiplyScalar(run ? RUN : WALK);
      vel.lerp(target, 1 - Math.exp(-8 * dt));
      const dist = vel.length() * dt;
      const n = Math.max(1, Math.ceil(dist / 0.12));
      for (let i = 0; i < n; i++) {
        feet.addScaledVector(vel, dt / n);
        collision.resolveCapsule(feet, RADIUS, HEIGHT, STEP);
        if (blockers) { blockers(feet, RADIUS); collision.resolveCapsule(feet, RADIUS, HEIGHT, STEP); }
        const g = collision.groundAt(feet.x, feet.z, feet.y + STEP);
        if (g !== null) feet.y = g;
      }
      apply();
    },
  };
}
