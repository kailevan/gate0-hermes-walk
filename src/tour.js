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
const WALK_V = 1.27, TA = 0.65, TD = 0.9, STEP = 0.72;   // Kai round 4: +10 % pace   // walking pace m/s, ramp up/down s, step length m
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
    // glances (Kai round 6): passing point (x, y) within r, the head turns to look at (lx, ly, lz) for a moment
    const glances = (s.glances || []).map(([x, y, lx, ly, lz, r]) => ({ p: b2t(x, y, eye), l: b2t(lx, ly, lz), r: r || 1 }));
    return { ...s, s: (s.s / polyLen) * total, p: pos, q: quatFrom(yaw, pitch), yaw, pitch, glances };
  });

  const st = { s: 0, index: 0, move: null, fly: null, time: 0, holdQ: stops[0].q.clone(), baseQ: stops[0].q.clone(),
    phase: 0, walk: 0, lastS: 0 };
  const basePos = new THREE.Vector3(), right = new THREE.Vector3(), noiseQ = new THREE.Quaternion(), eul = new THREE.Euler();
  // handheld + walking body motion on top of the planned pose: bob and sway with each step, a slow breathing drift,
  // a little high-frequency hand shake. Amounts in degrees / metres, mixed by how much she is walking.
  const n3 = (t, a, b, c) => Math.sin(t * a) * 0.5 + Math.sin(t * b + 1.7) * 0.3 + Math.sin(t * c + 4.1) * 0.2;
  function human(dt, walking) {
    st.walk += ((walking ? 1 : 0) - st.walk) * (1 - Math.exp(-5 * dt));
    const w = st.walk, t = st.time, ph = st.phase, D2R = Math.PI / 180;
    const yaw = (n3(t, 0.37, 0.91, 2.3) * 0.55 + n3(t, 6.1, 9.7, 13.3) * 0.06) * D2R * (1 + w * 0.6);
    const pitch = (n3(t, 0.29, 0.83, 1.9) * 0.4 + Math.sin(ph * 2) * 0.55 * w + n3(t, 7.3, 11.1, 15.7) * 0.05) * D2R;
    const roll = (n3(t, 0.23, 0.71, 1.6) * 0.35 + Math.sin(ph) * 0.6 * w) * D2R;
    eul.set(pitch, yaw, roll, 'YXZ'); noiseQ.setFromEuler(eul);
    camera.quaternion.copy(st.baseQ).multiply(noiseQ);
    right.set(1, 0, 0).applyQuaternion(st.baseQ); right.y = 0; right.normalize();
    camera.position.copy(basePos);
    camera.position.y += -Math.cos(ph * 2) * 0.017 * w + Math.sin(t * 1.25) * 0.004;     // step bob + breathing
    camera.position.addScaledVector(right, Math.sin(ph) * 0.013 * w);                     // weight shifting side to side
  }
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
    return quatFrom(yaw, THREE.MathUtils.degToRad(-6));   // walking: eyes a little down the way ahead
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
      pointAt(st.s, camera.position); camera.quaternion.copy(target.q); st.baseQ.copy(target.q); st.lastS = st.s;
      return;
    }
    // a walking person (Kai round 3: "not a smooth camera"): pick up pace in ~0.7 s, walk at 1.15 m/s, slow down
    // over the last ~0.9 s. Velocity ramps are smoothstep, so dist(t) = integral (x^3 - x^4/2 per ramp).
    const s0 = st.s, s1 = target.s, ds = s1 - s0, D = Math.abs(ds);
    const v0 = Math.abs(speedNow());
    let V = WALK_V, ta = TA * (1 - Math.min(1, v0 / WALK_V)), td = TD;
    let tc = (D - V * (ta + td) / 2) / V;
    if (tc < 0) { V = D / Math.max(0.3, (ta + td) / 2); tc = 0; }
    const T = Math.max(0.4, ta + tc + td);
    const I = (x) => x * x * x - x * x * x * x / 2;
    const dist = (t) => {
      if (t <= ta) return ta > 0 ? V * ta * I(t / ta) : V * t;
      const dA = ta > 0 ? V * ta * 0.5 : 0;
      if (t <= ta + tc) return dA + V * (t - ta);
      const u = Math.min(1, (t - ta - tc) / td);
      return dA + V * tc + V * td * (u - I(u));
    };
    const total0 = dist(T), scale = total0 > 1e-6 ? D / total0 : 0, dirS = Math.sign(ds) || 1;
    const f = (k) => s0 + dirS * dist(k * T) * scale;
    st.move = { f, T, t: 0, to: i, dir: Math.sign(ds) || 1, startQ: st.baseQ.clone() }; st.lastS = st.s;
    st.index = i;
  }

  return {
    stops, total, get index() { return st.index; }, get s() { return st.s; },
    get moving() { return !!(st.move || st.fly); },
    // the same handheld feel for scripted moves (the massage): pass the scripted pose, get it back shaken
    handheld(dt, pos, q, walking) { st.time += dt; basePos.copy(pos); st.baseQ.copy(q); if (walking) st.phase += dt * 1.9 * Math.PI; human(dt, walking); },
    syncFrom(q) { st.baseQ.copy(q); },
    // the direction a person faces when leaving stop i along the route (the massage walks out this way)
    leaveQ(i) { return tangentQ(stops[i].s, 1) || stops[i].q; },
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
        if (k >= 1) { st.fly = null; st.holdQ.copy(s.q); st.baseQ.copy(s.q); st.lastS = st.s; }
        return;
      }
      if (st.move) {
        const m = st.move; m.t += dt;
        const k = Math.min(1, m.t / m.T);
        st.s = THREE.MathUtils.clamp(m.f(k), 0, total);
        st.phase += Math.abs(st.s - st.lastS) / STEP * Math.PI; st.lastS = st.s;
        pointAt(st.s, basePos);
        // gaze: where a person looks while walking (ahead along the way, slightly down), turning to what's next
        // over the last ~2.5 m before arriving; the head turns briskly, like a head, not a dolly
        const remain = Math.abs(stops[m.to].s - st.s);
        const tq = tangentQ(st.s, m.dir) || stops[m.to].q;
        desired.copy(tq).slerp(stops[m.to].q, smooth(2.6, 0.4, remain));
        if (m.t < 0.8) desired.slerp(m.startQ, 1 - smooth(0, 0.8, m.t));
        for (const g of stops[m.to].glances) {
          const d = Math.hypot(basePos.x - g.p.x, basePos.z - g.p.z);
          if (d < g.r) { const gl = yawPitch(basePos, g.l); desired.slerp(quatFrom(gl.yaw, gl.pitch), 0.85 * smooth(g.r, g.r * 0.3, d)); }
        }
        st.baseQ.slerp(desired, 1 - Math.exp(-5.5 * dt));
        human(dt, k < 0.97);
        if (k >= 1) { st.move = null; st.holdQ.copy(st.baseQ); }
        return;
      }
      // hold: standing, looking at the scene, the gaze wandering a little like a person taking it in
      const s = stops[st.index];
      const a = THREE.MathUtils.degToRad(1.4);
      desired.copy(quatFrom(s.yaw + a * n3(st.time * 0.35, 0.6, 1.3, 0.25), s.pitch + a * 0.45 * n3(st.time * 0.3, 0.8, 0.5, 1.1)));
      st.baseQ.slerp(desired, 1 - Math.exp(-2.5 * dt));
      pointAt(st.s, basePos);
      human(dt, false);
    },
  };
}
