// lighting.js: temporary real-time light for the walk, until the Cycles bake (PIPELINE §4) replaces it.
// Owner: web integrator. Warm premium interior + daylight concourse:
//   - concourse: HDRI (scythian_tombs_2, rotated like mod_apron.setup_world so the sun sits south-west, 8.6 deg up)
//     as background + PMREM environment, a warm low sun with ONE shadow map that covers the concourse only
//     (rendered once: the scene is static)
//   - interior: an environment captured from the lit spa itself (lounge, eye height), a warm hemisphere fill and a
//     handful of 2700 K point lights, one per room cluster (count fixed so no shader recompiles)
//   - per-zone environment + exposure, eased as you cross the storefront
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { OutputShader } from 'three/addons/shaders/OutputShader.js';
import { b2t, t2b } from './space.js';

// ------------------------------------------------------------------------------------------------ Hall K haze
// (hall agent 2026-12-02, Kai: "the ends are just open") The tube now runs on to +-120 m (mod_concourse far bays).
// A warm haze over the DISTANT tube only: the fog depth is the distance along the hall past |y| 30 m (the walkable
// end), and only inside the tube's x band, so the spa (|y| < 10), the walkable hall and the apron/aircraft (x < -23)
// are untouched. Global chunk patch (set before the first compile), plain linear THREE.Fog on scene.fog.
// Per FRAGMENT (2026-12-04, Kai: "the ground outside where the planes are is just a flat surface"): per-vertex fog
// on the 840 m apron quads took the haze of their far corners (|z| 420, fully "in") and smeared it over the whole
// ground, so the apron rendered as flat cream whatever its texture. The world position is now interpolated instead.
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth; varying vec3 vFogWp;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogWp = (inverse(viewMatrix) * mvPosition).xyz; vFogDepth = 0.0;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWp;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear; uniform float fogFar;
  #endif
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  { float fogIn = max(step(-23.0, vFogWp.x) * step(vFogWp.x, 9.0), step(120.0, abs(vFogWp.z)));
    float fogD = fogIn * max(min(abs(vFogWp.z), 120.0) - 30.0, 0.0) + vFogDepth;
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(- fogDensity * fogDensity * fogD * fogD);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, fogD);
  #endif
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor); }
#endif`;

// ------------------------------------------------------------------------------------------------ spa colour grade
// Hermès redesign (2026-12-02): the spa reads warmer and a touch richer, like the r1 redesign photographs; the hall
// stays as it is. Done inside the final OutputPass (tone map + sRGB), so it sits after the bloom, works the same with
// the Cycles bake on or off, and costs nothing extra. OutputShader is patched here, at import, i.e. before main.js
// builds its OutputPass. The uniform values are plain {x,y,z(,w)} objects: UniformsUtils.clone copies them BY
// REFERENCE, so update() can drive the live pass without holding it. The amount follows the entrance ramp.
//   ?grade=0 off · ?wb=r,g,b (spa white balance, linear gains before the tone map) · ?gcon= contrast · ?gsat= saturation
import { Q as GQ } from './preset.js';
const GRADE_ON = GQ.get('grade') !== '0';
const WB_SPA = (GQ.get('wb') || '1.06,1.0,0.86').split(',').map(Number);
// lighting picker (lightpick.js): warmth w drives the spa white balance, 0.6 = the default 1.06/1.0/0.86
export function warmthToWB(w) { return [1 + 0.10 * w, 1, 1 - 0.233 * w]; }
// Kai's pick 2026-12-02: light=live&hwarm=0.73&hstr=0.97&hlamp=0.4&hexp=0.76 (the defaults below)
if (!GQ.has('wb')) WB_SPA.splice(0, 3, ...warmthToWB(GQ.has('hwarm') ? Number(GQ.get('hwarm')) : 0.3));    // Neutral tone mapping keeps colour: 0.3 is warm, not orange   // 0.73 (Kai's pick) -> 0.95: 'cold and sterile'
const CON_SPA = GQ.has('gcon') ? Number(GQ.get('gcon')) : 0.06;     // 0.15 -> 0.24 (Kai 2026-12-02: 'cold and sterile', refs are warm with depth)     // display-space S-curve mix (0 = none)
const SAT_SPA = GQ.has('gsat') ? Number(GQ.get('gsat')) : 0.97;
// the hall gets its own grade now (was untouched): a little warmth and contrast against the milky, foggy look
const WB_HALL = (GQ.get('wbh') || '1.0,1.0,0.99').split(',').map(Number);
const CON_HALL = GQ.has('gconh') ? Number(GQ.get('gconh')) : 0.0, SAT_HALL = 1.0;
// split-tone + vignette (T: golden highlights, vignette, -, -), spa vs hall
const T_SPA = [GQ.has('ggold') ? Number(GQ.get('ggold')) : 1.0, GQ.has('gvig') ? Number(GQ.get('gvig')) : 0.0];
const T_HALL = [GQ.has('ggoldh') ? Number(GQ.get('ggoldh')) : 0.2, GQ.has('gvigh') ? Number(GQ.get('gvigh')) : 0.0];
const AMB = GQ.has('gamb') ? Number(GQ.get('gamb')) : 0;   // amber shadows: 1 = the morning formula
const G_WB = { x: 1, y: 1, z: 1 }, G_P = { x: 0, y: 1, z: 0, w: 0 }, G_T = { x: 0, y: 0, z: 0, w: 0 };   // P: contrast, saturation, warm shadows, -
if (GRADE_ON && !OutputShader.uniforms.g0WB) {
  let fs = OutputShader.fragmentShader;
  const a = fs.replace('// tone mapping', 'gl_FragColor.rgb *= g0WB;\n\t\t\t// tone mapping');
  const b = a.replace(/(gl_FragColor = sRGBTransferOETF\( gl_FragColor \);\s*#endif)/, `$1
			{ vec3 c = clamp( gl_FragColor.rgb, 0.0, 1.0 );
			  c = mix( c, c * c * ( 3.0 - 2.0 * c ), g0P.x );                       // gentle S-curve, black/white pinned
			  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
			  c = max( mix( vec3( l ), c, g0P.y ), 0.0 );                            // saturation
			  c += g0P.z * mix( vec3( 0.034, 0.012, -0.022 ), vec3( 0.022, 0.008, -0.018 ), step( 0.5, g0P.w ) ) * ( 1.0 - l ) * ( 1.0 - l ); // amber in the shadows
			  c += g0T.x * vec3( 0.030, 0.010, -0.034 ) * l * l;                     // golden highlights
			  { vec2 vq = ( vUv - 0.5 ) * vec2( 1.0, 0.8 );
			    c *= 1.0 - g0T.y * smoothstep( 0.18, 0.62, length( vq ) ); }      // soft vignette
			  gl_FragColor.rgb = c; }`);
  if (a !== fs && b !== a) {
    OutputShader.fragmentShader = b.replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n\t\tuniform vec3 g0WB; uniform vec4 g0P; uniform vec4 g0T;');
    OutputShader.uniforms.g0WB = { value: G_WB };
    OutputShader.uniforms.g0P = { value: G_P };
    OutputShader.uniforms.g0T = { value: G_T };
  } else console.warn('[lighting] OutputShader changed: spa grade not applied');
}
function setGrade(f) {          // f: 0 hall .. 1 spa
  const m = (a, b) => a + (b - a) * f;
  G_WB.x = m(WB_HALL[0], WB_SPA[0]); G_WB.y = m(WB_HALL[1], WB_SPA[1]); G_WB.z = m(WB_HALL[2], WB_SPA[2]);
  G_P.x = m(CON_HALL, CON_SPA); G_P.y = m(SAT_HALL, SAT_SPA); G_P.z = AMB ? f * AMB : m(0.2, 0.6);
  G_P.w = AMB ? 1 : 0;
  G_T.x = m(T_HALL[0], T_SPA[0]); G_T.y = m(T_HALL[1], T_SPA[1]);
}

// ------------------------------------------------------------------------------------------------ lighting modes
// Kai 2026-12-02: unsure about the Cycles bake, wants to compare an HDRI-lit spa in the browser. ?light=
//   baked  : Cycles lightmaps (the default when a bake exists)
//   hdri   : real time, the spa lit by an interior HDRI (no bake), 2 roving warm lamps for texture shape, GTAO
//   hybrid : the bake only as contact shadows / occlusion, light and colour from the interior HDRI
//   live   : the earlier real-time look (environment captured from the lit spa itself), no bake
// ?hdri=<id> · ?hexp= spa exposure · ?hwarm= warmth · ?hstr= HDRI strength · ?hrot= degrees · ?hlamp= lamp gain
export const LIGHT_MODES = [
  ['baked', 'Baked', 'Cycles bake (current)'],
  ['hdri', 'HDRI', 'Real time, interior HDRI'],
  ['hybrid', 'Hybrid', 'Bake shadows + HDRI light'],
  ['live', 'Pre-bake', 'Earlier real-time look'],
];
export const INTERIOR_HDRIS = [
  ['brown_photostudio_02', 'Warm studio'],
  ['wooden_lounge', 'Wooden lounge'],
  ['hotel_room', 'Hotel room'],
  ['lebombo', 'Soft daylight house'],
  ['comfy_cafe', 'Café, incandescent'],
  ['studio_small_08', 'Softbox studio'],
];
const hdriUrl = (id) => new URL(`../assets/hdri/${id}_1k.hdr`, import.meta.url).href;
const HCAP = Number(GQ.get('hcap')) || 12;    // interior HDRIs: cap the lamps/windows (NaN/flare guard, like the sky)

const HDR = new URL('../assets/hdri/scythian_tombs_2_1k.hdr', import.meta.url).href;
// Blender frame: sun FROM (-0.80, -0.55) at 8.6 deg elevation (mod_apron SUN_FROM / SUN_ELEV)
const SUN_FROM = [-0.80, -0.55], SUN_ELEV = 8.6;
// three equirect: u = atan2(z, x)/2pi + 0.5; the HDR's sun pixel is at u 0.600 -> 36 deg. The target direction in
// three is b2t(SUN_FROM) -> atan2(0.55, -0.80) = 145.5 deg. Rotation (three negates backgroundRotation) = -(145.5 - 36).
const HDR_ROT_Y = -THREE.MathUtils.degToRad(145.5 - 36.0);

const WARM = GQ.has('capwarm') ? parseInt(GQ.get('capwarm'), 16) : 0xffd2a8;          // ~2500 K (was 0xffc48a 2700 K): the spa capture = the spa's IBL, warmer = the whole spa warmer
// [blender x, y, z, intensity (cd), distance]: one per room cluster, under the ceiling
const ROOM_LIGHTS = [
  [2.8, 0.0, 2.8, 9, 7],          // reception
  [9.0, 0.0, 3.5, 14, 10],        // lounge west
  [14.6, 0.0, 3.5, 14, 10],       // lounge east
  [2.9, 5.6, 2.8, 8, 7],          // changing n
  [2.9, -5.6, 2.8, 8, 7],         // changing s
  [10.6, 6.4, 2.8, 8, 9],         // treatment n
  [10.6, -6.4, 2.8, 8, 9],        // treatment s
  [20.9, 6.0, 2.8, 6, 7],         // quiet n (wing +1.5 m, 2026-12-04)
  [20.9, -6.0, 2.8, 6, 7],        // quiet s
  [19.3, 0.0, 2.8, 6, 6],         // tea bar
  [17.3, 6.0, 2.1, 3, 5],         // sauna/hammam n
  [17.3, -6.0, 2.1, 3, 5],        // sauna/hammam s
];

export async function createLighting({ renderer, scene, Q, baked = false, mode = baked ? 'baked' : 'live' }) {
  const useHdri = mode === 'hdri' || mode === 'hybrid';
  // fill
  const hemi = new THREE.HemisphereLight(GQ.has('hemisky') ? parseInt(GQ.get('hemisky'), 16) : 0xfff2e4, GQ.has('hemignd') ? parseInt(GQ.get('hemignd'), 16) : 0xe2cdb4,   // ground = the bounce off cream floors (dark brown made every ceiling brown)
    Number(Q.get('hemi')) || 0.3)   // low fill: the roving lights + AO give the shape;
  scene.add(hemi);
  const lights = [], rover = [];
  let LIVE_GAIN = Number(Q.get('livegain')) || (Q.has('hlamp') ? Number(Q.get('hlamp')) : (useHdri ? 1.2 : 0.4));
  // Per-pixel point lights are what the M1 can't afford (12 of them = 100 ms a frame). They light the scene ONLY
  // while the interior environment is captured (finish), so their warmth lives on in the IBL; ?lights=N keeps N live.
  const NL = ROOM_LIGHTS.length;
  // After the capture, ROVE live lights follow you: each takes one of the nearest room lights' position and power
  // (fading out, moving, fading in when the nearest set changes). Without any direct light the spa was lit only by
  // soft ambient + IBL, so the normal and roughness maps could not show: "textures look flat". ?lights=N sets ROVE.
  // with the Cycles bake on, baked surfaces ignore live diffuse light (baked.js), so the rovers would only light
  // the props at a per-pixel cost: off unless ?lights=N (bake agent 2026-12-02)
  const ROVE = Q.has('lights') ? Number(Q.get('lights')) : (mode === 'live' || mode === 'baked' ? 0 : 2);   // live: 0 since 2026-12-02 (Kai's lamps were 0.4 = faint; they cost the M1 its 60 fps in reception/lounge). ?lights=2&hlamp=0.4 brings them back
  for (const [x, y, z, I, d] of ROOM_LIGHTS.slice(0, NL)) {
    const l = new THREE.PointLight(WARM, I, d, 1.6);
    l.position.copy(b2t(x, y, z)); scene.add(l); lights.push(l);
  }
  // sun
  const el = THREE.MathUtils.degToRad(SUN_ELEV);
  const dirB = new THREE.Vector3(SUN_FROM[0], SUN_FROM[1], 0).normalize().multiplyScalar(Math.cos(el)); dirB.z = Math.sin(el);
  // Kai 2026-12-02: the glass would cut most of the sun; the hall should read lit by its own lamps, the sun stays outside
  const SUN_I = Number(Q.get('sun')) || 1.1;
  const sun = new THREE.DirectionalLight(0xffd2a0, SUN_I);
  const centre = b2t(-11, 0, 0);
  sun.position.copy(centre).add(b2t(dirB.x, dirB.y, dirB.z).multiplyScalar(60));
  sun.target.position.copy(centre);
  scene.add(sun, sun.target);
  const shadows = Q.has('sunshadow');   // Kai: no harsh shadow stripes in the hall/windows (?sunshadow = on)
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;            // static scene: render the map once (needsUpdate below)
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;                     // covers the concourse slice (x -24..0, y -40..40 Blender)
    c.left = -44; c.right = 44; c.top = 20; c.bottom = -20; c.near = 1; c.far = 140;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3;
  }

  // HDRI
  const pmrem = new THREE.PMREMGenerator(renderer);
  let hdrEnv = null, hdrRT = null, roomRT = null, blendRT = null, mixQuad = null, lastMix = -1;
  try {
    // Cap the HDR: the sun disc is thousands of times brighter than the sky. Uncapped it bloomed into a white
    // flare through the apron glass and glazed every reflection milky. The real sun is the DirectionalLight.
    const hdr = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(HDR);
    { const d = hdr.image.data, CAP = 3.0;
      for (let i = 0; i < d.length; i += 4) { const m = Math.max(d[i], d[i + 1], d[i + 2]); if (m > CAP) { const k = CAP / m; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } }
      hdr.needsUpdate = true; }
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = hdr;
    scene.backgroundRotation.set(0, HDR_ROT_Y, 0);
    scene.backgroundIntensity = 0.75;
    hdrRT = pmrem.fromEquirectangular(hdr); hdrEnv = hdrRT.texture;
    scene.environmentRotation.set(0, HDR_ROT_Y, 0);
  } catch (e) { console.warn('[lighting] HDRI failed, flat sky', e); scene.background = new THREE.Color(0xcfd6dc); }

  // hall haze (see the chunk patch at the top): ?hfog=near,far (metres past |y| 30), ?hfogc=hex, ?nohfog
  if (!Q.has('nohfog')) {
    const [fn, ff] = (Q.get('hfog') || '8,150').split(',').map(Number);
    scene.fog = new THREE.Fog(new THREE.Color('#' + (Q.get('hfogc') || 'EEE2D0')), fn, ff);
  }
  let roomEnv = null;
  const state = { inside: 1, exposure: 1 };
  const HEMI = { concourse: Number(Q.get('hallfill')) || 1.1,   // bright, clear airport: even fill (the haze was the bloom, not this)
      // 0.75 made the hall milky/foggy (Kai) -> 0.28   // the hall's ceiling lamps (warm-white, from above)
    inside: useHdri && !Q.has('hemi') ? 0.08 : Number(Q.get('hemi')) || 0.9 };   // bright, evenly lit spa like the references   // less flat fill: the warm IBL carries it
  const EXPO = { concourse: Number(Q.get('expo_c')) || 1.0, inside: Number(Q.get('hexp')) || Number(Q.get('expo_i')) || 1.1 };   // 0.76 (Kai) + the sun's share, which no longer leaks in
  const ENVI = { inside: Q.has('hstr') ? Number(Q.get('hstr')) : 0.97 };

  // interior HDRI (hdri / hybrid): loaded lazily, one at a time, rotated by rolling the equirect's columns
  const hset = { id: Q.get('hdri') || INTERIOR_HDRIS[0][0], rot: Number(Q.get('hrot')) || 0, src: null, w: 0, h: 0, tex: null, busy: null };
  if (!INTERIOR_HDRIS.some(([i]) => i === hset.id)) hset.id = INTERIOR_HDRIS[0][0];
  async function buildInterior() {
    if (!hset.src) {
      const t = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(hdriUrl(hset.id));
      const d = t.image.data;
      for (let i = 0; i < d.length; i += 4) { const m = Math.max(d[i], d[i + 1], d[i + 2]);
        if (!(m <= HCAP)) { const k = m > 0 ? HCAP / m : 0; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } }
      hset.src = d.slice(); hset.w = t.image.width; hset.h = t.image.height; hset.tex = t;
      t.mapping = THREE.EquirectangularReflectionMapping;
    }
    const { src, w, h, tex } = hset, d = tex.image.data;
    const sh = ((Math.round(hset.rot / 360 * w) % w) + w) % w;
    for (let y = 0; y < h; y++) { const r = y * w * 4;
      if (sh === 0) d.set(src.subarray(r, r + w * 4), r);
      else { d.set(src.subarray(r + (w - sh) * 4, r + w * 4), r); d.set(src.subarray(r, r + (w - sh) * 4), r + sh * 4); } }
    tex.needsUpdate = true;
    const rt = pmrem.fromEquirectangular(tex);
    const old = roomRT; roomRT = rt; roomEnv = rt.texture;
    if (mixQuad) mixQuad.material.uniforms.b.value = roomEnv;
    lastMix = -1;
    if (old) old.dispose();
  }

  return {
    sun, hemi, lights, mode,
    inside: () => state.inside,
    // lighting picker hooks (live, no reload)
    get settings() { return { hdri: hset.id, hexp: EXPO.inside, hwarm: (WB_SPA[0] - 1) / 0.10, hstr: ENVI.inside, hrot: hset.rot, hlamp: LIVE_GAIN }; },
    set(k, v) {
      if (k === 'hexp') EXPO.inside = v;
      else if (k === 'hstr') ENVI.inside = v;
      else if (k === 'hwarm') WB_SPA.splice(0, 3, ...warmthToWB(v));
      else if (k === 'hlamp') { LIVE_GAIN = v; for (const r of rover) if (r.slot >= 0) r.I = ROOM_LIGHTS[r.slot][3] * v; }
    },
    async setHdri(id, rot = hset.rot) {
      if (!useHdri) return;
      if (id !== hset.id) { hset.id = id; hset.src = null; hset.tex?.dispose(); hset.tex = null; }
      hset.rot = rot;
      const job = (hset.busy || Promise.resolve()).then(buildInterior);
      hset.busy = job.catch((e) => console.warn('[lighting] interior HDRI', e));
      await hset.busy;
    },
    // call once the world is in the scene: shadow casters, the interior environment capture
    async finish(group) {
      group.traverse((o) => {
        if (!o.isMesh) return;
        const glass = o.material?.transparent;
        o.castShadow = shadows && !glass && o.userData.kind !== 'emit';
        // only the hall (and the apron / dressing) receives the sun's shadow map: the map covers the concourse
        // only, so for the spa the lookup was pure cost (looks identical, saves a shadow sample per pixel)
        const hall = ['concourse', 'apron', 'x'].includes(o.userData.room);
        o.receiveShadow = shadows && !glass && hall;
      });
      if (shadows) renderer.shadowMap.needsUpdate = true;
      const bg = scene.background, env = scene.environment;
      scene.environment = null;
      // Hide products and shiny metals during the capture: a point-light highlight on polished gold overflows half
      // float (Inf), the PMREM blur turns it into NaN and the whole spa's reflection light goes black.
      const hidden = [];
      group.traverse((o) => {
        const m = o.material; if (!o.isMesh || !o.visible || !m) return;
        if (/^P_/.test(m.name || '') || (m.metalness > 0.5 && m.roughness < 0.4)) { o.visible = false; hidden.push(o); }
      });
      if (useHdri) {
        try { await buildInterior(); } catch (e) { console.warn('[lighting] interior HDRI failed, capturing the spa instead', e); }
      }
      const sunI = sun.intensity; sun.intensity = 0;          // capture the spa without the hall's sun
      // the hall haze must not tint the spa capture (it darkened the IBL: the tea-bar tap read black, 2026-12-02)
      if (!roomRT) { const fog = scene.fog; scene.fog = null;
        roomRT = pmrem.fromScene(scene, 0.04, 0.05, 60, { position: b2t(11.4, 0, 1.6) }); roomEnv = roomRT.texture;
        scene.fog = fog; }
      // one environment for the whole walk, crossfaded between the hall's sky and the spa's own light
      // (Kai: the swap at the entrance was "very abrupt"). Both PMREMs share the CubeUV layout when sizes match.
      if (hdrRT && hdrRT.width === roomRT.width && hdrRT.height === roomRT.height) {
        blendRT = new THREE.WebGLRenderTarget(roomRT.width, roomRT.height, { type: roomRT.texture.type,
          minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
        blendRT.texture.mapping = THREE.CubeUVReflectionMapping;
        mixQuad = new FullScreenQuad(new THREE.ShaderMaterial({
          uniforms: { a: { value: hdrEnv }, b: { value: roomEnv }, f: { value: 1 } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: 'uniform sampler2D a; uniform sampler2D b; uniform float f; varying vec2 vUv;'
            + ' void main(){ gl_FragColor = mix(texture2D(a, vUv), texture2D(b, vUv), f); }',
          blending: THREE.NoBlending, depthTest: false, depthWrite: false }));
      } else console.warn('[lighting] env sizes differ, falling back to a swap', hdrRT?.width, roomRT.width);
      hidden.forEach((o) => { o.visible = true; });
      sun.intensity = sunI;
      scene.background = bg; scene.environment = env;
      lights.forEach((l) => scene.remove(l));
      for (let i = 0; i < ROVE; i++) {
        const l = new THREE.PointLight(WARM, 0, 8, 1.6); scene.add(l);
        rover.push({ l, slot: -1, w: 0 });
      }
      this.update(new THREE.Vector3(...b2t(11.4, 0, 1.6).toArray()), 1, true);
    },
    // per frame: pick the zone environment and ease the exposure (x < -0.3 Blender = concourse side of the storefront)
    update(camPos, dt, snap = false) {
      const [bx] = t2b(camPos);
      // position-driven: 0 in the hall, 1 in the spa, a smooth ramp over the 6.5 m around the portal (x = 0).
      // The store footprint is x >= 0 (concourse is x < 0), so nothing inside the spa can read as "hall".
      const u = THREE.MathUtils.clamp((bx + 3.5) / 6.5, 0, 1), ramp = u * u * (3 - 2 * u);
      if (rover.length) {
        const near = ROOM_LIGHTS.map((r, i) => [i, (r[0] - bx) ** 2 + (r[1] - t2b(camPos)[1]) ** 2])
          .sort((a, b) => a[1] - b[1]).slice(0, rover.length).map((a) => a[0]);
        const fade = snap ? 1 : Math.min(1, dt * 4);
        for (const r of rover) {
          const keep = near.includes(r.slot) && !rover.some((o) => o !== r && o.slot === r.slot);
          if (!keep) {
            r.w = Math.max(0, r.w - fade);
            if (r.w === 0) {
              const free = near.find((i) => !rover.some((o) => o.slot === i));
              if (free !== undefined) { r.slot = free; const [x, y, z, I, d] = ROOM_LIGHTS[free]; r.l.position.copy(b2t(x, y, z)); r.l.distance = d; r.I = I * LIVE_GAIN; }
            }
          } else r.w = Math.min(1, r.w + fade);
          r.l.intensity = (r.I || 0) * r.w * state.inside;
        }
      }
      const k = snap ? 1 : 1 - Math.exp(-dt * 6);          // only smooths teleports; walking/gliding is already continuous
      state.inside += (ramp - state.inside) * k;
      if (blendRT) {
        if (Math.abs(state.inside - lastMix) > 0.002 || snap) {
          lastMix = state.inside; mixQuad.material.uniforms.f.value = state.inside;
          const prev = renderer.getRenderTarget(); renderer.setRenderTarget(blendRT); mixQuad.render(renderer); renderer.setRenderTarget(prev);
        }
        if (scene.environment !== blendRT.texture) scene.environment = blendRT.texture;
      } else {
        const want = state.inside > 0.5 ? roomEnv : (hdrEnv || roomEnv);
        if (scene.environment !== want) scene.environment = want;
      }
      renderer.toneMappingExposure = EXPO.concourse + (EXPO.inside - EXPO.concourse) * state.inside;
      if (GRADE_ON) setGrade(state.inside);
      scene.environmentIntensity = 1 + (ENVI.inside - 1) * state.inside;
      // the warm hemisphere fill is for the spa; in the hall it flattened everything into a milky haze
      hemi.intensity = HEMI.concourse + (HEMI.inside - HEMI.concourse) * state.inside;
      // the sun has no shadow map inside the spa, so it lit every SW-facing spa wall straight through the building
      // (the lounge's south wall bright, the north wall muddy): fade it out as you walk in (2026-12-02)
      sun.intensity = SUN_I * (1 - state.inside);
    },
  };
}
