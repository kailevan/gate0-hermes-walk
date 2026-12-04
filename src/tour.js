// Guided journey along the path planned in Blender (blender/scripts/tour.py -> assets/tour.json).
// - motion by arc length on a centripetal Catmull-Rom through the planned polyline (even speed in curves)
// - quintic minimum-jerk easing between stops; duration = clamp(length / 0.9 m/s, 3, 12) s
// - retargeting mid-move (Next/Prev pressed while gliding) re-plans from the current s AND speed (cubic
//   Hermite), so the camera never stops dead
// - look: path tangent (look-ahead 1.5 m, -4 deg) blended into the stop's authored look over the last 40 %,
//   damped with slerp; at a hold a +-0.15 deg drift keeps the frame alive
import * as THREE from 'three';
import { b2t, yawPitch, quatFrom } from './space.js';

const SPEED = 0.9, TMIN = 3, TMAX = 12;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createTour({ camera, tourJson }) {
  const eye = tourJson.eye;
  const pts = tourJson.path.map(([x, y]) => b2t(x, y, eye));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  curve.arcLengthDivisions = Math.max(2000, pts.length * 8);
  const total = curve.getLength();
  const polyLen = tourJson.length;
  const stops = tourJson.stops.map((s) => {
    const pos = b2t(s.pos[0], s.pos[1], eye);
    const look = b2t(...s.look);
    const { yaw, pitch } = yawPitch(pos, look);
    return { ...s, s: (s.s / polyLen) * total, p: pos, q: quatFrom(yaw, pitch), yaw, pitch };
  });

  const st = { s: 0, index: 0, move: null, fly: null, time: 0, holdQ: stops[0].q.clone() };
  const tmpP = new THREE.Vector3(), tmpA = new THREE.Vector3(), desired = new THREE.Quaternion();

  const pointAt = (s, out) => curve.getPointAt(THREE.MathUtils.clamp(s / total, 0, 1), out);

  // look direction while gliding (Kai 2026-12-04 "laggy"): the average of three points 2-4 m ahead, so small kinks
  // in the planned path no longer swing the head; the result is damped again in update()
  const tmpB = new THREE.Vector3();
  function tangentQ(s, dir) {
    pointAt(s, tmpP);
    tmpB.set(0, 0, 0);
    for (const d of [2.0, 3.0, 4.0]) { pointAt(THREE.MathUtils.clamp(s + dir * d, 0, total), tmpA); tmpB.add(tmpA); }
    tmpB.multiplyScalar(1 / 3);
    if (tmpB.distanceToSquared(tmpP) < 0.04) return null;
    const { yaw } = yawPitch(tmpP, tmpB);
    return quatFrom(yaw, THREE.MathUtils.degToRad(-3));
  }

  function speedNow() {
    const m = st.move;
    if (!m) return 0;
    const t = Math.min(1, m.t / m.T), h = 1e-3;
    return (m.f(Math.min(1, t + h)) - m.f(Math.max(0, t - h))) / ((Math.min(1, t + h) - Math.max(0, t - h)) * m.T);
  }

  function goTo(i, { instant = false } = {}) {
    i = THREE.MathUtils.clamp(i, 0, stops.length - 1);
    const target = stops[i];
    st.fly = null;
    if (instant) {
      st.s = target.s; st.index = i; st.move = null; st.holdQ.copy(target.q);
      pointAt(st.s, camera.position); camera.quaternion.copy(target.q);
      return;
    }
    const s0 = st.s, s1 = target.s, ds = s1 - s0;
    const v0 = speedNow();
    const T = THREE.MathUtils.clamp(Math.abs(ds) / SPEED, TMIN, TMAX);
    let f;
    if (Math.abs(v0) < 1e-3) {
      f = (t) => s0 + ds * (t * t * t * (10 + t * (-15 + 6 * t)));            // minimum jerk
    } else {
      const m0 = v0 * T;                                                         // cubic Hermite, end speed 0
      f = (t) => { const t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * s0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * s1; };
    }
    st.move = { f, T, t: 0, to: i, dir: Math.sign(ds) || 1, startQ: camera.quaternion.clone() };
    st.index = i;
  }

  return {
    stops, total, get index() { return st.index; }, get s() { return st.s; },
    get moving() { return !!(st.move || st.fly); },
    goTo,
    // points on the route the camera is about to travel (doors open only for a door the route goes through)
    ahead(dist = 2.2, out = []) {
      out.length = 0;
      if (!st.move) return out;
      const dir = st.move.dir, end = stops[st.move.to].s;
      for (let d = 0; d <= dist; d += 0.25) {
        const s2 = st.s + dir * d;
        if ((dir > 0 && s2 > end + 0.01) || (dir < 0 && s2 < end - 0.01)) break;
        out.push(pointAt(THREE.MathUtils.clamp(s2, 0, total), new THREE.Vector3()));
      }
      return out;
    },
    next() { goTo((st.move ? st.move.to : st.index) + 1); },
    prev() { goTo((st.move ? st.move.to : st.index) - 1); },
    // enter guided from free roam: eased 1.5 s flight to the nearest stop, then continue from there
    enterFrom(cameraPos) {
      let best = 0, bd = Infinity;
      stops.forEach((s, i) => { const d = s.p.distanceTo(cameraPos); if (d < bd) { bd = d; best = i; } });
      st.move = null; st.index = best; st.s = stops[best].s;
      st.fly = { t: 0, T: bd < 0.05 ? 0.4 : 1.5, p0: camera.position.clone(), q0: camera.quaternion.clone(), to: best };
    },
    update(dt) {
      st.time += dt;
      if (st.fly) {
        const f = st.fly; f.t += dt;
        const k = Math.min(1, f.t / f.T), e = k * k * k * (10 + k * (-15 + 6 * k));
        const s = stops[f.to];
        camera.position.lerpVectors(f.p0, s.p, e);
        camera.quaternion.slerpQuaternions(f.q0, s.q, e);
        if (k >= 1) { st.fly = null; st.holdQ.copy(s.q); }
        return;
      }
      if (st.move) {
        const m = st.move; m.t += dt;
        const k = Math.min(1, m.t / m.T);
        st.s = THREE.MathUtils.clamp(m.f(k), 0, total);
        pointAt(st.s, camera.position);
        const tq = tangentQ(st.s, m.dir) || stops[m.to].q;
        desired.copy(tq).slerp(stops[m.to].q, smooth(0.5, 0.97, k));
        desired.slerp(m.startQ, 1 - smooth(0.0, 0.3, k));                       // leave the last look gently
        camera.quaternion.slerp(desired, 1 - Math.exp(-3.2 * dt));
        if (k >= 1) { st.move = null; st.holdQ.copy(camera.quaternion); }
        return;
      }
      // hold: settle on the authored look with a tiny living drift
      const s = stops[st.index];
      const a = THREE.MathUtils.degToRad(0.15);
      desired.copy(quatFrom(s.yaw + a * Math.sin(st.time * 0.21), s.pitch + a * 0.6 * Math.sin(st.time * 0.17 + 1.3)));
      camera.quaternion.slerp(desired, 1 - Math.exp(-3 * dt));
      pointAt(st.s, camera.position);
    },
  };
}
