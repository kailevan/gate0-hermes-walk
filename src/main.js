// Gate 0 world: graybox player. Zero-build (three 0.187.0 + three-mesh-bvh 0.9.18 vendored), WebGL2.
// Kept from La Perle main.js: renderer setup, DPR clamp, resize-right-before-render (white-flash fix), bloom,
// boot behind a cover, ?debug. New: guided journey + free first person (F / G toggles).
//
// URL options: ?auto (skip Enter)  ?stop=N (start at stop N)  ?free  ?debug  ?nobloom  ?dpr=1.5
// Keys:  guided  -> / PageDown / Space next stop · <- / PageUp / Backspace previous · 1-8 rooms · Home start
//        free    WASD walk · Shift faster · click = mouse look (Esc releases) · drag works too
//        both    F or G switch guided/free · H hides the room caption
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createStaff } from './staff.js';
import { takePorcelain } from './porcelain.js';
import { createCrowd } from './crowd.js';           // travellers walking the hall   // tea porcelain: gold rims + mosaic band, cups in the lounge
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { createMaterials } from './materials.js';
import { createLighting } from './lighting.js';
import { attachFids } from './fids.js';
import { createCollision } from './physics.js';
import { createPlayer } from './player.js';
import { createTour } from './tour.js';
import { createCurtains } from './curtain.js';
import { createDoors } from './doors.js';
import { createZones, b2t, yawPitch, quatFrom } from './space.js';
import { loadBaked } from './baked.js';
import { mountLightPicker, takePose } from './lightpick.js';
import { applyLooks } from './looks.js';             // redesign looks: mosaic floors, vitrines (see looks.js)          // Cycles lightmaps (bake agent); ?bake=0 = real-time light only

import { Q, LOOK } from './preset.js';   // ?look=morning|bright|bake fills in the URL dials
// lighting picker (lightpick.js): ?light=baked|hdri|hybrid|live. hdri and live run without the bake.
const LIGHT = ['baked', 'hdri', 'hybrid', 'live'].includes(Q.get('light')) ? Q.get('light') : 'live';   // Kai 2026-12-02 picked Pre-bake (light=live)
if (LIGHT === 'hdri' || LIGHT === 'live') Q.set('bake', '0');
const $ = (s) => document.querySelector(s);
const cover = $('#cover'), bar = $('.cover-bar'), stepEl = $('.cover-step'), enterBtn = $('.cover-enter');
const caption = $('#caption'), modeEl = $('#mode'), hint = $('#hint');
const setProgress = (p) => { bar.style.transform = `scaleX(${p.toFixed(3)})`; };

// ------------------------------------------------------------------------------------------------ renderer
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: Q.has('shot') });
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Kai 2026-12-02: "super dark, gloomy, like a dirty camera". AgX greys and flattens everything; Neutral (Khronos PBR
// Neutral) keeps the materials' own colour and brightness: the bright, warm, evenly lit references. ?tm=agx|aces = old
renderer.toneMapping = { agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping }[Q.get('tm')] || THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.info.autoReset = false;                         // count all composer passes per frame
renderer.shadowMap.enabled = false;                        // lighting.js turns on ONE static sun shadow (concourse)
// DPR 1 by default: the real-time (unbaked) lighting is fragment-bound on the M1; ?dpr=1.5 for sharper stills
const baseDPR = Number(Q.get('dpr')) || 1;
// near 0.05 / far 900 left ~1 cm of depth precision at 80 m: the apron ground and its markings z-fought (Kai
// 2026-12-02: "the ground near the planes strongly flickers", "things in the distance flicker"). 0.15 / 650 is ~4.5x
// finer; the player radius is 0.28 m so the near plane never clips a wall. ?near= ?far= to test
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, Number(Q.get('near')) || 0.15, Number(Q.get('far')) || 650);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9dcde);
let composer = null, bloom = null, aoPass = null;
// frame-rate guard: if the walk runs slower than ~45 fps for 3 s with contact shadows on, drop them for the rest of
// the session (a live presentation must never stutter). ?ao=force keeps them regardless.
const guard = { t: 0, ema: 16.7, off: false };
let fxaa = null;
function applySize() {
  renderer.setPixelRatio(baseDPR);
  renderer.setSize(innerWidth, innerHeight, false);
  composer?.setPixelRatio(baseDPR); composer?.setSize(innerWidth, innerHeight);
  if (fxaa) fxaa.material.uniforms.resolution.value.set(1 / (innerWidth * baseDPR), 1 / (innerHeight * baseDPR));
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
applySize();
let sizeDirty = false;
addEventListener('resize', () => { sizeDirty = true; });

// light: lighting.js (HDRI + sun for the concourse, warm room env + point lights inside), set up in boot()

// ------------------------------------------------------------------------------------------------ materials
// every glTF material name -> a real PBR material (materials.js: triplanar travertine, plaster, walnut, ...)
const mats = createMaterials(renderer);
function rebind(mesh) { return mats.bind(mesh); }

// WORKAROUND (web integrator 2026-11-30, flagged to the concourse owner): mod_concourse now builds the full 30 m
// tube, so its landside glass skin, joints and arch feet run through the spa (x 0..8.3 m, under 4.6 m). Drop those
// triangles here (three.js x = Blender x, y = up) until the module stops the tube at the Gate 0 pavilion.
function clipIntoSpa(geo) {
  if (!geo.index) return geo;
  const p = geo.attributes.position.array, idx = geo.index.array, keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const inside = (k) => p[k] > 0.2 && p[k + 1] < 4.6 && Math.abs(p[k + 2]) < 9.3;   // only the spa footprint (y +-9.3)
    if (inside(a) || inside(b) || inside(c)) continue;
    keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  if (keep.length === idx.length) return geo;
  geo.setIndex(keep); return geo;
}

// The web-LOD decimation leaves a few zero-length normals. One NaN pixel in the environment capture turns the
// whole interior reflection black (the spa went black-and-white). Replace them with "up".
function fixNormals(geo) {
  const n = geo.attributes.normal; if (!n) return 0;
  const a = n.array; let bad = 0;
  for (let i = 0; i < a.length; i += 3) {
    const l = Math.hypot(a[i], a[i + 1], a[i + 2]);
    if (!(l > 1e-4)) { a[i] = 0; a[i + 1] = 1; a[i + 2] = 0; bad++; }
    else if (Math.abs(l - 1) > 1e-3) { a[i] /= l; a[i + 1] /= l; a[i + 2] /= l; }
  }
  if (bad) n.needsUpdate = true;
  return bad;
}

const SHELL_KINDS = new Set(['wall', 'floor', 'ceiling', 'mass', 'lintel', 'slab', 'skirting', 'lining', 'cove', 'trim',
  'roof', 'storefront', 'door', 'doorframe', 'vault', 'steel', 'glazing', 'arch', 'neighbour', 'floor_inlay', 'fitting',
  'vitrine', 'vitrine_glass', 'glass', 'curtain', 'curtain_hw', 'apron', 'far', 'sign', 'emit', 'light', 'mirror']);

// merge static meshes per material: ~460 objects -> a few dozen draw calls
function mergeStatic(root) {
  const groups = new Map(), keep = [], doors = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    // WORKAROUND: concourse__glazing__joints exports as huge dark slabs across the hall and the spa (broken mesh,
    // flagged to the concourse owner). Hidden until fixed.
    if ((o.name + ' ' + (o.parent?.name || '')).includes('concourse__glazing__joints')) { o.visible = false; return; }
    // swing doors that open as you approach (g0_open_deg): kept apart, re-pivoted on their hinge (doors.js)
    const ud = o.userData.g0_hinge ? o.userData : o.parent?.userData;
    if (ud?.g0_hinge && ud.g0_open_deg != null) { rebind(o); o.userData = { ...ud }; doors.push(o); return; }
    if (o.userData.kind === 'screen') { keep.push(o); return; }   // FIDS canvases keep their UVs (fids.js)
    const kind = rebind(o);
    o.userData.kind = kind;
    if (kind === 'curtain' || kind === 'mirror') { keep.push(o); return; }
    const attrs = Object.keys(o.geometry.attributes).sort().join(',');
    // one merged mesh per material PER ROOM, so the frustum culls the rooms you can't see (4 M-tri build)
    const room = o.userData.g0_room ?? o.parent?.userData?.g0_room ?? 'x';
    // the architectural shell is never culled (Kai: walls vanished and the sky showed through); only contents are
    const gk = o.userData.g0_kind ?? o.parent?.userData?.g0_kind ?? '';
    const shell = SHELL_KINDS.has(gk) || kind === 'glass' || kind === 'emit';
    const k = o.material.uuid + '|' + attrs + '|' + room + '|' + (shell ? 'S' : 'C');
    if (!groups.has(k)) groups.set(k, { mat: o.material, geos: [], kind, room, shell });
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && !(kind === 'uvtex' && a === 'uv')) g.deleteAttribute(a);
    groups.get(k).geos.push(g.index ? g : g);
  });
  const out = new THREE.Group(); out.name = 'graybox';
  for (const { mat, geos, kind, room, shell } of groups.values()) {
    // keep indices when every part is indexed (glTF always is): toNonIndexed tripled the memory on the 4 M-tri build
    const allIdx = geos.every((g) => g.index);
    let merged = mergeGeometries(allIdx ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    for (const g of geos) g.dispose();
    if (room === 'concourse') merged = clipIntoSpa(merged);
    fixNormals(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.userData.kind = kind; mesh.userData.room = room; mesh.userData.shell = shell;
    if (kind === 'glass') mesh.renderOrder = 2;
    out.add(mesh);
  }
  for (const o of keep) { o.updateMatrixWorld(true); const c = o.clone(); c.geometry = o.geometry; c.position.set(0, 0, 0);
    c.userData.room = o.userData.g0_room ?? o.parent?.userData?.g0_room ?? 'x';
    c.quaternion.identity(); c.scale.set(1, 1, 1); c.geometry.applyMatrix4(o.matrixWorld); out.add(c); }
  const doorMeshes = doors.map((o) => { const c = new THREE.Mesh(o.geometry.clone().applyMatrix4(o.matrixWorld), o.material);
    c.userData = o.userData; return c; });
  // only the silk curtain (reception <-> lounge) sways on the CPU; the treatment/quiet linen sheers are static
  // (deforming all ten each frame dropped the walk to 4 fps)
  const silk = out.children.filter((c) => c.userData.kind === 'curtain' && c.material.name === 'M_curtain'
    && ['reception', 'lounge', 'x'].includes(c.userData.room) && c.geometry.attributes.position.count < 20000);
  return { group: out, curtains: silk, doorMeshes };
}

// ------------------------------------------------------------------------------------------------ concourse dressing
// Optional assets/dress.glb from the concourse dresser (mod_concourse_dress.py): textured sourced props that keep
// their own glTF materials and UVs. 404 = nothing to add. Names ending _cut are leaf/cut-out cards.
async function addDress(loader, group, file = 'dress.glb') {
  let ok = false;
  try { ok = (await fetch('assets/' + file, { method: 'HEAD', cache: 'no-cache' })).ok; } catch { ok = false; }
  if (!ok) return 0;
  let gltf;
  try { gltf = await loader.loadAsync('assets/' + file); } catch (e) { console.warn('[' + file + '] failed to load', e); return 0; }
  gltf.scene.updateMatrixWorld(true);
  const meshes = [];
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);           // world space; uv kept
    fixNormals(g);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      m.envMapIntensity = 0.8;
      if (/_cut$/.test(m.name || '')) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; m.transparent = false; }
    }
    const mesh = new THREE.Mesh(g, o.material);
    mesh.userData = { kind: 'static', room: o.userData.g0_room ?? o.parent?.userData?.g0_room ?? 'concourse', dress: true };
    group.add(mesh);
  }
  console.info(`[dress] ${meshes.length} meshes from ${file}`);
  return meshes.length;
}

// ------------------------------------------------------------------------------------------------ scene pass with depth
class SceneDepthPass extends Pass {
  constructor(scene, camera) {
    super(); this.scene = scene; this.camera = camera; this.needsSwap = true;
    const samples = Q.has('msaa') ? Number(Q.get('msaa')) : 2;
    this.rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples,
      depthTexture: new THREE.DepthTexture(innerWidth, innerHeight, THREE.UnsignedIntType) });
    this.copy = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }',
      depthTest: false, depthWrite: false }));
  }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(renderer, writeBuffer) {
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.camera);
    this.copy.material.uniforms.t.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.copy.render(renderer);
  }
}

// ------------------------------------------------------------------------------------------------ room culling
// Draw only the camera's room, the rooms that touch it (zones.json polygons within 0.5 m), and the open line of sight
// concourse <-> reception <-> lounge (+ the apron). Everything else is behind walls. ?nocull turns it off.
function createRoomCulling(group, zonesJson) {
  const Z = zonesJson.zones, bb = {};
  for (const z of Z) { const xs = z.polygon.map((p) => p[0]), ys = z.polygon.map((p) => p[1]);
    bb[z.id] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; }
  const touch = (a, b) => a[0] - 0.5 <= b[1] && b[0] - 0.5 <= a[1] && a[2] - 0.5 <= b[3] && b[2] - 0.5 <= a[3];
  const OPEN = ['concourse', 'apron', 'reception', 'lounge'];
  const vis = {};
  for (const z of Z) {
    const v = new Set([z.id]);
    for (const o of Z) if (touch(bb[z.id], bb[o.id])) v.add(o.id);
    if (OPEN.includes(z.id)) OPEN.forEach((r) => v.add(r));
    if (z.id === 'concourse') { v.delete('changing_n'); v.delete('changing_s'); }   // shut doors, solid walls
    // closed rooms (solid walls, shut doors) can't see the hall: drop it, shell included (2026-12-02: the changing
    // room drew the whole Hall K vault/roof/aircraft, ~1.4 M tris, 21 ms on the M1)
    if (!OPEN.includes(z.id)) { v.delete('concourse'); v.delete('apron'); }
    vis[z.id] = v;
  }
  const known = new Set(Z.map((z) => z.id).concat(['apron']));
  let last = null;
  // direction-aware (Kai 2026-12-04, stutters in the boutique/lounge): standing in reception or the lounge while
  // facing INTO the store (+x, within ~60 deg) the hall + aircraft are behind you: skip them. From the lounge the
  // apron/aircraft are never visible (the reception portal only shows the hall).
  return (zoneId, fwdX = 0) => {
    // Kai 2026-12-06: re-showing culled rooms cost 100-200 ms hitches entering the lounge; with nothing culled the
    // full tour measured a steady 60 fps on the M1, so culling is OFF by default now (?cull = on)
    if (!zoneId || !Q.has('cull')) return;
    // (direction-aware hiding removed 2026-12-04: switching the huge hall back on mid-walk cost a 100-160 ms freeze
    // leaving reception, worse than drawing it; the lounge still never draws the apron/aircraft)
    const intoStore = false;
    const key = zoneId + (intoStore ? ':in' : '');
    if (key === last) return;
    last = key;
    const v = vis[zoneId]; if (!v) return;
    // Kai 2026-12-06: switching the whole hall back ON when she re-entered the lounge (from treatment / tea bar) cost a
    // 130-200 ms hitch; with it always drawn the full tour holds 60 fps (measured), so the hall is never hidden now.
    // ?cullhall = old behaviour
    const hallHidden = !v.has('concourse') || intoStore;
    const apronHidden = hallHidden;   // (the lounge DOES see the apron: through the portal, across the hall, out of the far glazing)
    for (const m of group.children) { const r = m.userData.room;
      m.visible = (hallHidden && r === 'concourse') || (apronHidden && r === 'apron') ? false : (m.userData.shell || !known.has(r) || v.has(r)); }
  };
}

// ------------------------------------------------------------------------------------------------ input
const keys = new Set();
const look = { dx: 0, dy: 0 };
let active = false, mode = Q.has('free') ? 'free' : 'guided', captionOn = true;   // Kai 2026-12-04 (3): fully guided from the gate (?free = free walk)
const MOVE = { KeyW: 'f', KeyS: 'b', KeyA: 'l', KeyD: 'r' };

canvas.addEventListener('click', () => { if (active && mode === 'free' && !document.pointerLockElement) canvas.requestPointerLock?.(); });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) { look.dx += e.movementX; look.dy += e.movementY; }
  else if (drag) { look.dx += e.clientX - drag.x; look.dy += e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; }
});
let drag = null;
canvas.addEventListener('pointerdown', (e) => { if (mode === 'free' && !document.pointerLockElement) drag = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('blur', () => keys.clear());

let world = null;
addEventListener('keydown', (e) => {
  if (!active || !world) return;
  const c = e.code;
  if (MOVE[c]) {
    keys.add(MOVE[c]);
    if (mode === 'guided') setMode('free');
    return;
  }
  if (e.key === 'Shift') keys.add('run');
  if (c === 'KeyF' || c === 'KeyG' || c === 'Tab') { setMode(mode === 'free' ? 'guided' : 'free'); e.preventDefault(); return; }
  if (c === 'KeyH') { captionOn = !captionOn; caption.classList.toggle('off', !captionOn); return; }
  const next = c === 'ArrowRight' || c === 'PageDown' || c === 'Space';
  const prev = c === 'ArrowLeft' || c === 'PageUp' || c === 'Backspace';
  const num = /^Digit[1-8]$/.test(c) ? Number(c.slice(5)) : 0;
  if (next || prev || num || c === 'Home') {
    e.preventDefault();
    if (mode === 'free') { setMode('guided'); if (!num && c !== 'Home') return; }
    if (cine && cine.kind === 'sit' && cine.phase === 'seat' && next) { cine.phase = 'out'; cine.pt = 0; return; }   // stand up and go on
    if (cine) return;                                    // the massage scene plays to its end
    if (next && !world.tour.moving && world.tour.stops[world.tour.index]?.id === 'treatment' && !massageDone) { startMassage(); return; }
    if (next) world.tour.next();
    else if (prev) world.tour.prev();
    else if (c === 'Home') { world.tour.goTo(0); massageDone = false; calmFree = .08; therapistAway = false; world.staff?.move('therapist_f', null); }
    else { const i = world.tour.stops.findIndex((s) => s.key === num); if (i >= 0) world.tour.goTo(i); }
  }
});
addEventListener('keyup', (e) => { if (MOVE[e.code]) keys.delete(MOVE[e.code]); if (e.key === 'Shift') keys.delete('run'); });

// the guided journey only starts once you're inside the store (x > 0.3 m past the threshold, Blender frame)
const insideStore = () => camera.position.x > 0.3;
function setMode(m) {
  if (m === mode) return;
  mode = m;
  if (mode === 'free') { world.player.fromCamera(); }
  else { if (document.pointerLockElement) document.exitPointerLock(); world.tour.enterFrom(camera.position); keys.clear(); }
  modeEl.textContent = mode === 'free' ? 'Free walk' : 'Guided';
  hint.textContent = mode === 'free'
    ? (insideStore() ? 'WASD to walk · → or G: Alexandra\u2019s journey' : 'WASD to walk · click to look around')
    : '→ next · ← back · G to walk freely';
  flashHint();
}
let hintT = 0;
function flashHint() { hint.classList.add('on'); hintT = 5; }

// ------------------------------------------------------------------------------------------------ boot
async function boot() {
  const loader = new GLTFLoader();
  const draco = new DRACOLoader().setDecoderPath('vendor/three-0.187.0/examples/jsm/libs/draco/gltf/');
  loader.setDRACOLoader(draco);                    // graybox.glb is Draco-compressed since the perf pass
  const load = (url, w0, w1) => new Promise((res, rej) => loader.load(url, res,
    (e) => e.total && setProgress(w0 + (w1 - w0) * e.loaded / e.total), rej));
  stepEl.textContent = 'Loading the space';
  const [gb, col, tourJson, zonesJson] = await Promise.all([
    load('assets/graybox.glb', 0, 0.7), load('assets/collision.glb', 0.7, 0.9),
    fetch('assets/tour.json', { cache: 'no-cache' }).then((r) => r.json()),
    fetch('assets/zones.json', { cache: 'no-cache' }).then((r) => r.json()),
  ]);
  stepEl.textContent = 'Building collision';
  await new Promise((r) => setTimeout(r, 0));
  const fids = attachFids(gb.scene, { renderer });
  stepEl.textContent = 'Loading the light';
  const baked = await loadBaked({ loader, gbScene: gb.scene, mats, Q });   // removes the baked objects' graybox twins
  const porcelain = Q.has('noporcelain') ? null : takePorcelain(THREE, gb.scene);   // takes the tea bar's teaware out before the merge
  const { group, curtains, doorMeshes } = mergeStatic(gb.scene);
  if (porcelain) for (const m of porcelain.meshes) group.add(m);
  if (baked) for (const m of baked.meshes) group.add(m);
  const matReport = mats.report();
  scene.add(group);
  for (const f of ['dress.glb', 'merch.glb']) await addDress(loader, group, f);   // concourse dresser, merchandiser
  // Kai 2026-12-07 ("never the exact same person twice"): the hall's frozen scans duplicate the walking crowd (Nathan,
  // Sophia) and each other (a second Eric seated at K45, far copies of Dennis and Mei): hide those copies
  for (const m of [...group.children]) {
    const n = m.userData.dress && (Array.isArray(m.material) ? m.material[0] : m.material)?.name || '';
    if (!/^M_dress_sf_person_/.test(n)) continue;
    m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3());
    if (/nathan|sophia/.test(n) || (/eric/.test(n) && c.z > 20) || (/dennis|mei/.test(n) && Math.abs(c.z) > 60)) group.remove(m);
  }
  await applyLooks({ THREE, scene, group, renderer, Q, mats, baked });
  const doors = createDoors(doorMeshes);
  scene.add(doors.group);
  const collision = createCollision(col.scene);
  const tour = createTour({ camera, tourJson });
  const player = createPlayer({ camera, collision });
  const zones = createZones(zonesJson);
  const curtain = createCurtains(curtains);

  stepEl.textContent = 'Lighting';
  const lightMode = baked ? LIGHT : (LIGHT === 'hdri' || LIGHT === 'hybrid' ? 'hdri' : 'live');
  const lighting = await createLighting({ renderer, scene, Q, baked: !!baked, mode: lightMode });
  await lighting.finish(group);
  doors.group.traverse((o) => { if (o.isMesh) { o.receiveShadow = false; o.castShadow = false; } });

  if (!Q.has('nobloom')) {
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: Q.has('msaa') ? Number(Q.get('msaa')) : 2 });   // MSAA x2 back (2026-12-02 late): with 2 window spots every stop is <= 15.2 ms with it, and only MSAA steadies the hall's arch edges (FXAA can't). ?msaa=0 = FXAA instead   // perf 2026-12-02: MSAA x2 cost ~5 ms on the M1; FXAA after the output instead (?msaa=2 = old)
    composer = new EffectComposer(renderer, rt);
    // baked light already holds the contact shadows: GTAO only on request (?ao) when the bake is on
    const useAO = Q.has('ao');   // 2026-12-02: GTAO halved the fps (30 vs 60 everywhere); opt-in now
    // With AO, the scene is rendered ONCE into a target that keeps its depth, and GTAO reads that depth (normals
    // rebuilt from depth). GTAO's own G-buffer pass re-rendered all 3 M triangles and halved the frame rate.
    const scenePass = useAO ? new SceneDepthPass(scene, camera) : new RenderPass(scene, camera);
    composer.addPass(scenePass);
    if (useAO) {                 // contact shadows (GTAO), half res; ON (Kai: "flat"). ?noao drops it
      const aoDiv = Number(Q.get('aores')) || 2, aoS = Number(Q.get('aos')) || 6;
      const ao = new GTAOPass(scene, camera, Math.round(innerWidth / aoDiv), Math.round(innerHeight / aoDiv),
        { depthTexture: scenePass.rt.depthTexture });
      ao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.5, thickness: 1.0, scale: 1.0, samples: aoS });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: Math.min(aoS, 8) });
      ao.blendIntensity = 0.85;
      composer.addPass(ao);
      aoPass = ao;
    }
    // clamp: tiny point-light highlights on mirror-smooth metal overflow half float (Inf), and the bloom blur then
    // spreads Inf/NaN over the whole frame (black screen). Clamp + kill NaN before the bloom.
    composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv);'
        + ' if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0); gl_FragColor = vec4(min(c.rgb, vec3(48.0)), 1.0); }' }));
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.22, 0.45, 1.4);
    // perf 2026-12-02: the bloom's mip chain at a quarter of the screen (was half): a soft cove glow looks the same,
    // and it buys back the ms the M1 needs to hold 60 fps in reception/changing/lounge. ?bloomres=1 = the old size
    { const k = Number(Q.get('bloomres')) || 0.5, bs = bloom.setSize.bind(bloom);
      bloom.setSize = (w, h) => bs(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); }
    if (Q.has('bloom')) composer.addPass(bloom); else bloom = null;   // bloom = Kai's 'dirty camera' haze round every lamp: off (?bloom = on)
    composer.addPass(new OutputPass());
    if (Q.get('msaa') === '0' && !Q.has('nofxaa')) {
      fxaa = new ShaderPass(FXAAShader);
      composer.addPass(fxaa);
    }
    applySize();
  }
  // apron paint sits 1-5 mm over the concrete (and paint over paint): pull it toward the camera in depth so it never
  // z-fights the ground at 50-150 m (Kai 2026-12-02: the ground by the planes flickered). Yellow (stand lines) above red.
  scene.traverse((o) => {
    const m = o.isMesh && o.material; if (!m || Array.isArray(m)) return;
    const n = m.name || '';
    if (/^M_ap_paint|marking/i.test(n)) {
      if (!m.userData.g0off) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = /yellow/.test(n) ? -8 : -4; m.userData.g0off = true; }
    }
  });
  // three ground sheets lie at exactly y = -5 out there (the hall export's big concrete underlay, the asphalt, the
  // apron slabs) and z-fought past ~80 m (Kai 2026-12-04: "the concrete in the far still has some white strip ...
  // glitching"). Stack them: apron slabs on top, asphalt 8 cm under, the hall's underlay 16 cm under. Merged
  // geometry is in world space, so a plain translate. Only flat sheets near y = -5 move.
  scene.traverse((o) => {
    const m = o.isMesh && o.material; if (!m || Array.isArray(m) || o.userData.g0drop) return;
    const n = m.name, r = o.userData.room;
    const drop = n === 'g0_asphalt' ? 0.08 : (n === 'g0_concrete' && r === 'concourse') ? 0.16 : 0;
    if (!drop) return;
    o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox;
    if (b.max.y > -4.9 || b.min.y < -5.1) return;
    o.geometry.translate(0, -drop, 0); o.userData.g0drop = true;
  });
  // storefront sign (Kai 2026-12-04): the L'Escale Hermès wordmark centred on the walnut fascia over the entrance
  // (fascia face x = -0.08 Blender, z 3.55-4.5). Cream letters with a soft self-glow, like halo-lit shop lettering.
  {
    const tex = await new THREE.TextureLoader().loadAsync(new URL('../assets/brand/escale_logo_cream.png', import.meta.url).href);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const W = 2.6, H = W * tex.image.height / tex.image.width;
    const mat = new THREE.MeshStandardMaterial({ name: 'M_sign_escale', map: tex, transparent: true, alphaTest: 0.35,
      roughness: 0.35, metalness: 0.0, emissive: 0xfff1df, emissiveMap: tex, emissiveIntensity: 0.55, depthWrite: true });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    sign.position.set(-0.092, 4.03, 0); sign.rotation.y = -Math.PI / 2; sign.name = 'escale_sign';
    scene.add(sign);
  }
  const staff = Q.has('nostaff') ? null : await createStaff(scene, loader, (p) => zones.at(p));
  if (staff) player.setBlockers(staff.push);
  const crowd = Q.has('nocrowd') ? null : await createCrowd(scene, loader, (p) => zones.at(p));
  const cull = createRoomCulling(group, zonesJson);
  world = { tour, player, collision, zones, curtain, group, doors, fids, lighting, cull, baked, staff, crowd };
  const start = Number(Q.get('stop')) || 0;
  // free-walk spawn: Gate K47 in the hall, looking out at the aircraft (the old first tour stop)
  const spawn = () => { const p = b2t(-18.4, 0.6, 1.56), l = b2t(-33.0, 9.0, 1.6), { yaw, pitch } = yawPitch(p, l);
    camera.position.copy(p); camera.quaternion.copy(quatFrom(yaw, pitch)); player.fromCamera(); };
  tour.goTo(start, { instant: true });
  if (mode === 'free') spawn();

  // preload: compile, then render once from every stop behind the cover (no hitch mid-presentation)
  renderer.compile(scene, camera);
  for (let i = 0; i < tour.stops.length; i++) { tour.goTo(i, { instant: true }); render(); }
  tour.goTo(start, { instant: true });
  if (mode === 'free') spawn();
  // GPU warm-up (Kai 2026-12-06: "the freeze after reception, turning to the changing room"): measured 683 ms on the
  // first frame leaving the desk + 100 ms entering the lounge. compile() only links the GL programs; Metal (ANGLE)
  // builds each pipeline on its FIRST DRAW, and the stop renders above never drew what lies between the stops (the
  // changing room left the tour in round 7) nor the staff hidden by room. So: draw EVERYTHING once, frustum culling
  // off, staff and culled rooms shown, in both light states (shop-window spots on in the hall, off in the spa).
  {
    const sp = []; scene.traverse((o) => { if (o.isSpotLight && o.visible) sp.push(o); });
    const restore = [];
    scene.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh || o.isPoints || o.isLine) { restore.push([o, 'frustumCulled', o.frustumCulled]); o.frustumCulled = false; }
      if (!o.visible && !o.isLight) { restore.push([o, 'visible', false]); o.visible = true; }
    });
    staff?.update(0.016, camera);   // poses the skinned figures once
    if (crowd) { crowd.group.visible = true; crowd.people.forEach((P) => P.mixer.update(0.016)); }
    staff?.people.forEach((P) => { if (!P.root.visible) { restore.push([P.root, 'visible', false]); P.root.visible = true; } });
    for (const lit of [true, false]) {
      sp.forEach((l) => { l.visible = lit; });
      renderer.compile(scene, camera);
      for (const p of [b2t(-6, 0, 1.56), b2t(5, 3, 1.56)]) { camera.position.copy(p); render(); }
    }
    sp.forEach((l) => { l.visible = true; });
    for (const [o, k, v] of restore) o[k] = v;
    renderer.getContext().finish?.();
    tour.goTo(start, { instant: true });
    if (mode === 'free') spawn();
  }

  window.G0 = { THREE, renderer, scene, camera, world, render, setMode, get mode() { return mode; },
    goto: (i) => { tour.goTo(i, { instant: true }); if (mode === 'free') player.fromCamera(); doors.settle(camera, { mode: 'guided', ahead: [], moving: false, openAhead: !!tour.stops[tour.index]?.opendoor }); cull(zones.at(camera.position)?.id); render(); },
    doorState: () => Object.fromEntries(doors.doors.map((d) => [d.id, +d.cur.toFixed(1)])),
    materials: () => matReport,
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries,
      room: zones.at(camera.position)?.label, stop: tour.index, mode, collisionTris: collision.tris, ao: !!aoPass?.enabled,
      baked: baked ? baked.info : null }) };
  // back from a lighting-mode reload: same stop / same spot, straight in
  const pose = takePose();
  if (pose) {
    if (pose.mode === 'free') { mode = 'free'; camera.position.fromArray(pose.p); camera.quaternion.fromArray(pose.q); player.fromCamera(); }
    else if (Number.isInteger(pose.stop)) tour.goTo(pose.stop, { instant: true });
  }
  mountLightPicker({ lighting, baked, mode: LIGHT === 'baked' && !baked ? 'live' : LIGHT, Q, camera,
    getState: () => ({ mode, stop: tour.index }) });
  setProgress(1);
  stepEl.textContent = 'Ready';
  if (Q.has('auto') || pose) enter(); else { enterBtn.hidden = false; cover.classList.add('ready'); cover.addEventListener('click', enter, { once: true }); }
  requestAnimationFrame(loop);
}

function enter() {
  active = true;
  cover.classList.add('gone');
  modeEl.textContent = mode === 'free' ? 'Free walk' : 'Guided';
  hint.textContent = mode === 'free' ? 'WASD to walk · click to look around · G for the guided walk'
    : '→ next · ← back · 1–8 rooms · G to walk freely';
  flashHint();
}
enterBtn.addEventListener('click', enter);

// ------------------------------------------------------------------------------------------------ Alexandra's journey
// caption card (time · place · one line from Canva slide 15) while the guided tour holds; the thin timeline at the
// top mirrors the slide's 00:00 -> 00:45 line and only shows in the guided tour (Kai 2026-12-04)
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function setCaption(z) {
  caption.classList.toggle('card', !!z.say);
  caption.innerHTML = (z.time ? `<span class="cap-time">${esc(z.time)}</span>` : '') +
    `<span class="cap-label">${esc(z.label)}</span>` + (z.say ? `<span class="cap-say">${esc(z.say)}</span>` : '');
}
let journeyEl = null, journeyKey = '';
function updateJourney() {
  if (!world) return;
  if (!journeyEl) {
    journeyEl = $('#journey');
    const timed = world.tour.stops.map((s, i) => [s, i]).filter(([s]) => s.time);
    journeyEl.innerHTML = timed.map(([s, i]) => `<li data-i="${i}"><span class="j-time">${esc(s.time)}</span><span class="j-name">${esc(s.label)}</span></li>`).join('');
    journeyEl._idx = timed.map(([, i]) => i);
  }
  const on = active && mode === 'guided';
  const cur = world.tour.index, idx = journeyEl._idx;
  let reached = -1; idx.forEach((i, k) => { if (cur >= i) reached = k; });
  const key = on + ':' + reached + ':' + cur;
  if (key === journeyKey) return; journeyKey = key;
  journeyEl.classList.toggle('on', on);
  [...journeyEl.children].forEach((li, k) => { li.classList.toggle('done', k < reached || (k === reached && idx[k] !== cur));
    li.classList.toggle('now', k === reached && idx[k] === cur); });
  journeyEl.style.setProperty('--p', idx.length > 1 ? Math.max(0, reached) / (idx.length - 1) : 0);
}

// ------------------------------------------------------------------------------------------------ relaxation meter
// Alexandra's calm, 0..1 (Kai 2026-12-04): stressed at the gate, refreshed back at the gate. Guided: per stop (the big
// jump happens during the massage); free walk: by the room you're in, never going back down.
const CALM_STOP = { gate: .08, departures: .1, storefront: .14, reception: .24, changing: .38, lounge: .5, treatment: .58, quiet: .9, hammam: .92,
  sauna: .93, porcelain: .89, tea: .93, teatime: .96, checkout: .97, out: 1 };
const CALM_ROOM = [[/^concourse/, .14], [/^reception/, .24], [/^changing/, .38], [/^lounge/, .5], [/^treatment/, .6], [/^(quiet|hammam|sauna|shower)/, .9], [/^tea/, .96]];
const CALM_WORDS = [[.2, 'Stressed'], [.36, 'Tense'], [.55, 'Settling'], [.75, 'Calm'], [.94, 'Relaxed'], [2, 'Refreshed']];
let calmEl = null, calmShown = 0, calmTarget = 0.08, calmFree = 0.08, calmWord = '';
function updateCalm(dt, zid) {
  if (!calmEl) calmEl = $('#calm');
  if (mode === 'guided' && (!cine || cine.kind === 'sit')) {
    const st = world.tour.stops[world.tour.index];
    if (st && CALM_STOP[st.id] != null) calmTarget = st.id === 'treatment' && massageDone ? .88 : CALM_STOP[st.id];
  } else if (mode === 'free') {
    for (const [re, v] of CALM_ROOM) if (re.test(zid)) { calmFree = Math.max(calmFree, v); break; }
    calmTarget = calmFree;
  }
  calmShown += (calmTarget - calmShown) * Math.min(1, dt * 0.9);
  calmEl.style.setProperty('--v', calmShown.toFixed(4));
  // colour follows calm (Kai round 5): red (stress) -> amber -> green (relaxed)
  { const stops = [[0, [200, 54, 40]], [0.45, [222, 150, 52]], [0.8, [120, 176, 88]], [1, [70, 170, 100]]];
    let i = 0; while (i < stops.length - 2 && calmShown > stops[i + 1][0]) i++;
    const [a0, c0] = stops[i], [a1, c1] = stops[i + 1], k = Math.min(1, Math.max(0, (calmShown - a0) / (a1 - a0)));
    calmEl.style.setProperty('--col', `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`); }
  const w = CALM_WORDS.find(([t]) => calmShown < t)[1];
  if (w !== calmWord) { calmWord = w; calmEl.querySelector('.calm-word').textContent = w; }
  calmEl.classList.toggle('on', active);
}

// ------------------------------------------------------------------------------------------------ spoken lines
// The receptionist talks when Alexandra stands at the desk (arriving, and paying on the way out). Subtitle only.
// A line can carry notifications (Kai 2026-12-06): small toasts under the relaxation bar saying how she FEELS at that
// moment of the story ("+ Recognised"; a leading '-' = a bad feeling, shown in red, for the stressful hall). She booked
// the Terminal Reset before the trip (Canva): reception welcomes her by name, knows her flight, has the massage ready
// and takes the time off her hands.
const LINES = {
  gate: { lines: [[1.6, null, ['-Exhausted', '-Stressed']]] },
  departures: { lines: [[1.0, null, ['-Rushed']]] },
  reception: { who: 'Receptionist', lines: [
    [0.6, 'Bonjour Alexandra, welcome to L\u2019Escale Herm\u00e8s. We\u2019re so happy to see you.', ['Welcomed']],
    [4.8, 'We have your flight: Singapore, boarding in forty-five minutes.', ['Recognised']],
    [8.8, 'You can freshen up in the changing room, then your treatment is ready.', ['Looked after']],
    [12.6, 'We\u2019ll keep an eye on the time, so you can relax and still board on time.', ['Safe', 'Stress released']]] },
  treatment: { who: 'Therapist', lines: [[0.5, 'Bonjour Alexandra. I\u2019m Awa, I\u2019ll be looking after you.', ['At ease']], [3.6, 'Please, sit down on the table whenever you\u2019re ready.']] },
  checkout: { who: 'Receptionist', lines: [[0.6, 'How was the Terminal Reset?', ['Listened to']], [3.6, 'This is the Eau d\u2019Orange Verte we used, and the Plein Air for the flight.', ['Pampered']],
    [7.6, 'That\u2019s 355 euros. Bon voyage, Alexandra.', ['Ready to fly']]] },
  // stops without words, only a feeling
  sauna: { lines: [[1.4, null, ['Warm']]] },
  tea: { lines: [[1.4, null, ['Calm']]] },
  out: { lines: [[1.2, null, ['On time', 'Refreshed']]] },
};
// notifications: stack under the relaxation bar, fade after ~3.4 s; the bar glows once with each one
let toastEl = null;
function notify(words) {
  if (!toastEl) toastEl = $('#toasts');
  words.forEach((w, k) => setTimeout(() => {
    const neg = w[0] === '-', el = document.createElement('div'); el.className = 'toast' + (neg ? ' neg' : '');
    el.innerHTML = `<b>${neg ? '\u2212' : '+'}</b><span>${esc(neg ? w.slice(1) : w)}</span>`;
    toastEl.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    if (calmEl) { calmEl.classList.remove('pulse'); void calmEl.offsetWidth; calmEl.classList.add('pulse'); }
    setTimeout(() => { el.classList.remove('on'); el.classList.add('out'); setTimeout(() => el.remove(), 700); }, 3400);
  }, k * 650));
}
let sayEl = null, sayStop = null, sayT = 0, sayIdx = -1;
function updateSay(dt) {
  if (!sayEl) sayEl = $('#say');
  const st = world.tour.stops[world.tour.index];
  const here = active && mode === 'guided' && !world.tour.moving && !cine && st && LINES[st.id] ? st.id : null;
  if (here !== sayStop) { sayStop = here; sayT = 0; sayIdx = -1; sayEl.classList.remove('on'); }
  if (!here) return;
  sayT += dt;
  const L = LINES[here].lines; let i = -1; L.forEach(([t0], k) => { if (sayT >= t0) i = k; });
  if (i !== sayIdx) {
    sayIdx = i; sayEl.classList.remove('on');
    if (i >= 0 && L[i][1]) setTimeout(() => { if (sayStop === here && sayIdx === i) {
      sayEl.querySelector('.say-who').textContent = LINES[here].who; sayEl.querySelector('.say-line').textContent = L[i][1]; sayEl.classList.add('on'); } }, 300);
    if (i >= 0 && L[i][2]) setTimeout(() => { if (sayStop === here && sayIdx === i) notify(L[i][2]); }, 1400);
  }
  if (i === L.length - 1 && sayT > L[i][0] + 6) sayEl.classList.remove('on');
}

// ------------------------------------------------------------------------------------------------ the massage
// At the treatment stop, "next" first plays this (Kai 2026-12-04: "you go in, lie down and close your eyes briefly"):
// lower onto t20_bed_1_n (head at the north wall), lie looking up past the feet, eyelids close, "Thirty minutes later",
// eyes open, a breath, then sit back up to the stop pose. Plan frame -> three: (x, z, -y).
// Kai round 2: move like a person. Keyframes in the plan frame [x, y, eye z]; each segment eases in/out, positions
// can bend through a "via" point, the head turns through an optional mid look, and walking adds a small step bob.
// Bed t20_bed_1_n: x 14.24-15.06, y 5.63-7.57, top 0.75, head at the north wall; therapist stands at x 13.8 (west).
const LIE_LOOK = [14.45, 4.5, 2.15];   // Kai round 6: up toward the ceiling and the end of the table, not at the therapist
const MASSAGE_IN = [
  { d: 2.8, p: [15.42, 6.5, 1.56], look: [14.6, 6.7, 0.95], bob: true },             // walk up to the bedside
  { d: 1.4, p: [15.36, 6.62, 1.56], look: [16.9, 4.7, 1.35] },                        // turn round, back to the bed
  { d: 1.6, p: [15.02, 6.62, 1.42], look: [16.9, 4.5, 1.05], via: [15.2, 6.62, 1.36] },  // sit down on the edge
  { d: 1.1, p: [15.0, 6.62, 1.43], look: [16.5, 5.0, 0.62] },                         // a breath, glance down
  { d: 3.0, p: [14.645, 7.2, 0.98], look: LIE_LOOK, via: [14.9, 6.85, 1.3], mid: [16.0, 5.6, 2.6] },  // lie back
  { d: 0.9, p: [14.645, 7.22, 0.97], look: LIE_LOOK },                                // settle
];
const MASSAGE_OUT = [
  { d: 2.6, p: [15.0, 6.62, 1.43], look: [16.9, 4.6, 1.1], via: [14.9, 6.85, 1.3], mid: [16.0, 5.6, 2.4] },  // sit up
  { d: 1.4, p: [15.4, 6.6, 1.56], look: [16.8, 4.6, 1.4], via: [15.25, 6.6, 1.52] },  // stand
];
let cine = null, massageDone = false, therapistAway = false;
const eyesEl = () => $('#eyes');
const P3 = (a) => new THREE.Vector3(a[0], a[2], -a[1]);
const qLook = (p, l) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, l, new THREE.Vector3(0, 1, 0)));
function buildTrack(keys, p0, q0) {
  const segs = []; let p = p0.clone(), q = q0.clone();
  for (const k of keys) {
    const p1 = P3(k.p), q1 = k.look ? qLook(p1, P3(k.look)) : q.clone();
    const qm = k.mid ? qLook(k.via ? P3(k.via) : p.clone().lerp(p1, 0.5), P3(k.mid)) : null;
    segs.push({ d: k.d, p0: p, p1, via: k.via ? P3(k.via) : null, q0: q, q1, qm, bob: !!k.bob });
    p = p1; q = q1;
  }
  return segs;
}
function sampleTrack(segs, t, outP, outQ) {
  let acc = 0;
  for (const g of segs) {
    if (t <= acc + g.d || g === segs[segs.length - 1]) {
      const u = ease(Math.min(1, Math.max(0, (t - acc) / g.d)));
      if (g.via) { const a = 1 - u; outP.set(0, 0, 0).addScaledVector(g.p0, a * a).addScaledVector(g.via, 2 * a * u).addScaledVector(g.p1, u * u); }
      else outP.copy(g.p0).lerp(g.p1, u);
      if (g.qm) { if (u < 0.5) outQ.copy(g.q0).slerp(g.qm, ease(u * 2)); else outQ.copy(g.qm).slerp(g.q1, ease((u - 0.5) * 2)); }
      else outQ.copy(g.q0).slerp(g.q1, u);
      return g.bob;
    }
    acc += g.d;
  }
  return false;
}
const trackLen = (segs) => segs.reduce((a, g) => a + g.d, 0);
function startMassage() {
  const p0 = camera.position.clone(), q0 = camera.quaternion.clone();
  const inn = buildTrack(MASSAGE_IN, p0, q0);
  const last = inn[inn.length - 1];
  const out = buildTrack(MASSAGE_OUT, last.p1, last.q1);
  const st = world.tour.stops[world.tour.index];
  // Kai round 3: no turning back to the old view: stand up and walk off the way the route leaves the room, then the
  // tour carries straight on to the next stop (one click for the whole treatment)
  const leave = world.tour.leaveQ(world.tour.index);
  out.push({ d: 1.6, p0: out[out.length - 1].p1, p1: p0.clone(), via: null, q0: out[out.length - 1].q1, q1: leave.clone(), qm: null, bob: true });
  cine = { kind: 'massage', t: 0, inn, out, tIn: trackLen(inn), tOut: trackLen(out), phase: 'in', pt: 0 };
  caption.classList.remove('on');
  setTimeout(() => { if (cine) { setCaption({ label: 'The Terminal Reset', say: 'She sits on the edge of the table, then lies back. Thirty minutes, timed to her boarding.' }); caption.classList.add('on'); } }, 400);
}
const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 + x * (-15 + 6 * x));
const _p = new THREE.Vector3(), _q = new THREE.Quaternion();
function runCine(dt) {
  const c = cine, E = eyesEl(), txt = E.querySelector('.eyes-text');
  c.t += dt; c.pt += dt;
  if (c.phase === 'in') {
    world.tour.handheld(dt, _p, _q, sampleTrack(c.inn, c.pt, _p, _q));
    if (c.pt >= c.tIn) { c.phase = 'lie'; c.pt = 0; }
  } else if (c.phase === 'lie') {
    // lying: a slow breath in the eye height; eyelids close 1.6-3.0, closed until 6.0 (text), open with a soft blink
    const last = c.inn[c.inn.length - 1];
    world.tour.handheld(dt * 0.5, last.p1, last.q1, false);
    const t = c.pt; let lid = 0;
    if (t > 1.6 && t < 3.0) lid = ease((t - 1.6) / 1.4);
    else if (t >= 3.0 && t < 6.0) lid = 1;
    else if (t >= 6.0 && t < 8.0) { const u = (t - 6) / 2; lid = u < .45 ? 1 - ease(u / .45) * .7 : u < .6 ? .3 + ease((u - .45) / .15) * .6 : .9 * (1 - ease((u - .6) / .4)); }
    E.style.setProperty('--c', lid.toFixed(3));
    if (t > 3.4 && !c.textSet) { txt.textContent = 'Thirty minutes later…'; txt.classList.add('on'); c.textSet = true; }
    if (t >= 5.4) txt.classList.remove('on');
    if (t > 3 && t < 6) calmTarget = .88;                     // the big exhale happens with the eyes closed
    // Kai 2026-12-07 ("she looks creepy when we wake up"): while the eyes are shut Awa goes to the sink at the back
    // wall, behind the head end, and works there with her back turned, out of sight when Alexandra wakes and leaves
    if (t > 3.3 && !therapistAway) { therapistAway = true; world.staff?.move('therapist_f', [13.78, 7.98]); }
    if (t > 7.6 && !c.toast) { c.toast = true; notify(['Relaxed', 'Light']); }   // eyes open
    if (t > 8.2 && !c.cap2) { c.cap2 = true; caption.classList.remove('on');
      setTimeout(() => { setCaption({ time: '00:40', label: 'Treatment room', say: 'Eau d’Orange Verte still on her skin. She feels lighter.' }); caption.classList.add('on'); }, 350); }
    if (t >= 10.5) { c.phase = 'out'; c.pt = 0; }
  } else {
    world.tour.handheld(dt, _p, _q, sampleTrack(c.out, c.pt, _p, _q));
    if (c.pt >= c.tOut) { cine = null; massageDone = true; E.style.setProperty('--c', 0); roomId = null; world.tour.syncFrom(c.out[c.out.length - 1].q1); world.tour.next(); }
  }
}

// ------------------------------------------------------------------------------------------------ tea in the lounge
// Kai round 4 (slide 15: "a cup of tea and a few quiet minutes in the lounge"): arriving at the "teatime" stop she
// sits down in lounge_chair_2 (tub chair, seat ~0.42 m) by herself and stays seated; the next click stands her up and
// walks on to checkout. Same keyframe engine and handheld feel as the massage.
const SIT_IN = [
  { d: 0.9, p: [12.16, 1.98, 1.56], look: [12.0, -1.5, 1.25] },                         // a half step back to the chair
  { d: 1.5, p: [12.11, 2.66, 1.16], look: [11.7, -2.0, 0.95], via: [12.13, 2.3, 1.32] },  // sit down
  { d: 0.7, p: [12.11, 2.7, 1.15], look: [11.3, -2.2, 0.98] },                          // settle back
];
function startSit() {
  const p0 = camera.position.clone(), q0 = camera.quaternion.clone();
  const inn = buildTrack(SIT_IN, p0, q0), last = inn[inn.length - 1];
  const leave = world.tour.leaveQ(world.tour.index);
  const out = [
    { d: 1.4, p0: last.p1, p1: P3([12.16, 2.0, 1.56]), via: P3([12.13, 2.35, 1.3]), q0: last.q1, q1: qLook(P3([12.16, 2.0, 1.56]), P3([10.0, 1.4, 1.4])), qm: null, bob: false },
  ];
  out.push({ d: 0.9, p0: out[0].p1, p1: p0.clone(), via: null, q0: out[0].q1, q1: leave.clone(), qm: null, bob: true });
  cine = { kind: 'sit', t: 0, inn, out, tIn: trackLen(inn), tOut: trackLen(out), phase: 'in', pt: 0 };
}
function runSit(dt) {
  const c = cine; c.t += dt; c.pt += dt;
  if (c.phase === 'in') {
    world.tour.handheld(dt, _p, _q, sampleTrack(c.inn, c.pt, _p, _q));
    if (c.pt >= c.tIn) { c.phase = 'seat'; c.pt = 0; }
  } else if (c.phase === 'seat') {
    const last = c.inn[c.inn.length - 1];
    world.tour.handheld(dt * 0.6, last.p1, last.q1, false);
  } else {
    world.tour.handheld(dt, _p, _q, sampleTrack(c.out, c.pt, _p, _q));
    if (c.pt >= c.tOut) { cine = null; roomId = null; world.tour.syncFrom(c.out[c.out.length - 1].q1); world.tour.next(); }
  }
}
let sitArmed = true;

function render() {
  if (sizeDirty) { sizeDirty = false; applySize(); }
  renderer.info.reset();
  if (composer) composer.render(); else renderer.render(scene, camera);
}

// ------------------------------------------------------------------------------------------------ loop
let last = performance.now(), t = 0, roomId = null, capT = 0, backLift = 1;
const doorAhead = [];
const _fwd = new THREE.Vector3();
let offered = false;
const fpsEl = Q.has('debug') ? $('#debug') : null;
if (fpsEl) fpsEl.hidden = false;
let fpsAcc = 0, fpsN = 0;
function loop(now) {
  const rawMs = now - last;
  const dt = Math.min(0.05, rawMs / 1000); last = now; t += dt;
  if (aoPass && aoPass.enabled && active && Q.get('ao') !== 'force' && document.visibilityState === 'visible') {
    guard.ema += (Math.min(rawMs, 100) - guard.ema) * 0.05;
    guard.t = guard.ema > 22 ? guard.t + dt : 0;
    if (guard.t > 3) { aoPass.enabled = false; console.info('[perf] contact shadows off: frame time', guard.ema.toFixed(1), 'ms'); }
  }
  if (world && active) {
    if (mode === 'free') {
      const LOOK = 0.0022;
      world.player.look(-look.dx * LOOK, -look.dy * LOOK);
      let x = 0, y = 0;
      if (keys.has('f')) y += 1; if (keys.has('b')) y -= 1; if (keys.has('r')) x += 1; if (keys.has('l')) x -= 1;
      const l = Math.hypot(x, y) || 1;
      world.player.update(dt, { x: x / l, y: y / l }, keys.has('run'));
    } else if (cine) { if (cine.kind === 'sit') runSit(dt); else runCine(dt); }
    else {
      world.tour.update(dt);
      const st = world.tour.stops[world.tour.index];
      if (st?.sit && !world.tour.moving && sitArmed) { sitArmed = false; startSit(); }
      if (!st?.sit) sitArmed = true;
    }
  }
  look.dx = 0; look.dy = 0;
  if (world) {
    world.curtain.update(t, dt, camera);
    { const tr = world.tour, st = tr.stops[tr.index];
      world.doors.update(dt, camera, mode === 'guided'
        ? { mode, ahead: tr.ahead(2.2, doorAhead), moving: tr.moving, openAhead: !tr.moving && !cine && !!st?.opendoor }
        : { mode, vel: world.player.vel }); }
    if (!Q.has('nofids')) world.fids.update(now);
    world.staff?.update(dt, camera);
    world.crowd?.update(dt, camera);
    world.lighting.update(camera.position, dt);
    // back-wing lift (Kai 2026-12-04 "improve lighting in the back"): the live look has no room lamps (perf), so the
    // small back rooms read dim under the lounge-captured fill. Ease the exposure up there instead (free on the M1).
    { const zid = world.zones.at(camera.position)?.id || '';
      const want = /^hammam/.test(zid) ? 1.4 : /^(sauna|quiet|shower)/.test(zid) ? 1.22 : zid === 'tea_bar' ? 1.12 : 1;
      backLift += (want - backLift) * Math.min(1, dt * 2.5);
      renderer.toneMappingExposure *= backLift; }
    // bloom only true emissives: the spa keeps its soft cove glow (1.4); the hall's sky/glass/stone never bloom (2.4)
    if (bloom) bloom.threshold = 2.4 - 1.0 * world.lighting.inside();
    // caption: while the guided tour HOLDS at a stop it always names the stop ("The silk curtain", or the sauna
    // and hammam framed through their doors from the quiet room); gliding or in free walk it names the room
    // the camera is in
    let z = world.zones.at(camera.position);
    camera.getWorldDirection(_fwd); world.cull(z?.id, _fwd.x);
    if (mode === 'guided' && !world.tour.moving) {
      const st = world.tour.stops[world.tour.index];
      if (st) z = { id: 'stop:' + st.id, label: st.label, time: st.time, say: st.say };
    }
    if (z && z.id !== roomId) {
      roomId = z.id;
      caption.classList.remove('on');
      const zz = z;
      setTimeout(() => { if (roomId === zz.id) { setCaption(zz); caption.classList.add('on'); } }, 350);
    }
    updateJourney();
    updateCalm(dt, world.zones.at(camera.position)?.id || '');
    updateSay(dt);
    if (world.staff) {   // Kai round 6: Awa greets you, then turns away to prepare the oils while you sit, lie and wake
      const st = world.tour.stops[world.tour.index];
      world.staff.face('therapist_f', therapistAway ? [13.78, 9.2] : cine?.kind === 'massage' ? [14.65, 7.2] : (st?.id === 'treatment' && !world.tour.moving ? 'camera' : null));
    }
    if (hintT > 0 && (hintT -= dt) <= 0) hint.classList.remove('on');
    render();
    if (fpsEl) {
      fpsAcc += dt; fpsN++;
      if (fpsAcc > 0.5) { const i = window.G0.info(); fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · ${i.calls} calls · ${(i.tris / 1000).toFixed(0)}k tris · stop ${i.stop + 1} · ${i.room || ''}`; fpsAcc = 0; fpsN = 0; }
    }
  }
  requestAnimationFrame(loop);
}

boot().catch((e) => { console.error(e); stepEl.hidden = false; stepEl.textContent = 'Could not load the space.'; });
