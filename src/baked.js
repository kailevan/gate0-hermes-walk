// baked.js: Cycles lightmaps on the static shell and fixed joinery (bake agent, 2026-12-02). Owner: bake agent.
//
// webexport/24_bake_export.py writes assets/baked/baked.glb (the web-LOD meshes of every baked object, TEXCOORD_0 =
// the lightmap UV) + assets/baked/manifest.json ({atlases: {REC: {file, lo, hi}}, objects: {name: atlas}, lm_mats}).
// loadBaked() removes those objects' twins from graybox.glb (by name, before mergeStatic) and returns merged meshes
// whose materials are the usual materials.js materials + the lightmap:
//   diffuse  = albedo x E (E = exp2(lo + c (hi - lo)), log2 JPEG, read raw), times PI because three's Lambert divides
//   no live diffuse light on baked surfaces (hemisphere, room lights, sun, IBL irradiance are all in the bake)
//   specular = the environment as before, occluded where the lightmap is dark (no shiny black corners)
//
// URL: ?bake=0 real-time light only (for comparison) · ?lmgain=1.0 lightmap brightness · ?lmonly light only (white
//      albedo) · ?lmrelief=1 how much the normal maps shade the baked light · ?bakeonly=REC,LNG
import * as THREE from 'three';

const LUMA = 'vec3(0.2126, 0.7152, 0.0722)';
const MAPS = THREE.ShaderChunk.lights_fragment_maps
  .replace('vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );',
    'irradiance *= uLmAmb;\n\t\tvec4 lightMapTexel = texture2D( lightMap, vLightMapUv );')
  .replace('vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;',
    'vec3 lightMapIrradiance = exp2( uLmLo + lightMapTexel.rgb * ( uLmHi - uLmLo ) ) * lightMapIntensity;\n'
    + '\t\tlightMapIrradiance *= mix( 1.0, pow( max( dot( normal, geometryNormal ), 0.0 ), 6.0 ), uLmRelief );\n'
    + '\t\tg0LmE = lightMapIrradiance;\n'
    // hybrid (?light=hybrid): the bake only darkens (contact shadows / occlusion); light comes from live + IBL
    + `\t\t{ float g0o = clamp( pow( dot( lightMapIrradiance, ${LUMA} ) / ( uLmSpecRef * uLmOccK ), 0.75 ), 0.0, 1.0 );\n`
    + '\t\t  g0Occ = mix( 1.0, g0o, uLmHyb * uLmHybOn ); }\n'
    + '\t\tirradiance *= g0Occ; lightMapIrradiance *= 1.0 - uLmHybOn;')
  .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', 'iblIrradiance += uLmAmb * g0Occ * getIBLIrradiance( geometryNormal );');
if (!MAPS.includes('g0LmE')) console.error('[baked] three chunk changed: lightmap patch did not apply');

function patchLM(fs) {
  return fs
    .replace('#include <common>', '#include <common>\nuniform float uLmLo; uniform float uLmHi; uniform float uLmAmb;'
      + ' uniform float uLmDirect; uniform float uLmSpecRef; uniform float uLmRelief; uniform float uLmOnly;'
      + ' uniform float uLmHyb; uniform float uLmHybOn; uniform float uLmOccK;')
    .replace('#include <lights_physical_fragment>', 'diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.72 ), uLmOnly );\n#include <lights_physical_fragment>')
    .replace('#include <lights_fragment_maps>', 'vec3 g0LmE = vec3( 1.0 ); float g0Occ = 1.0;\n' + MAPS)
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n'
      + 'reflectedLight.directDiffuse *= uLmDirect;\n'
      + `{ float g0l = dot( g0LmE, ${LUMA} ) / uLmSpecRef; reflectedLight.indirectSpecular *= clamp( g0l, 0.06, 1.0 ); }`);
}

export async function loadBaked({ loader, gbScene, mats, Q }) {
  if (Q.get('bake') === '0') return null;
  let man;
  try {
    const r = await fetch('assets/baked/manifest.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    man = await r.json();
  } catch { return null; }
  const only = Q.get('bakeonly') ? new Set(Q.get('bakeonly').split(',')) : null;
  const atl = Object.fromEntries(Object.entries(man.atlases || {}).filter(([a]) => !only || only.has(a)));
  const objects = Object.entries(man.objects || {}).filter(([, a]) => atl[a]);
  if (!objects.length || !man.glb) return null;
  const used = new Set(objects.map(([, a]) => a));
  const t0 = performance.now();
  const tl = new THREE.TextureLoader();
  const tex = {};
  let gltf;
  try {
    [gltf] = await Promise.all([
      loader.loadAsync('assets/' + man.glb + '?v=' + encodeURIComponent(man.exported || '')),
      ...[...used].map((a) => tl.loadAsync('assets/' + atl[a].file + '?v=' + encodeURIComponent(atl[a].date || '')).then((t) => {
        t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.channel = 0;
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; tex[a] = t;
      })),
    ]);
  } catch (e) { console.warn('[baked] failed to load, real-time light only', e); return null; }

  // 1. drop the graybox twins of every baked object
  const san = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
  const rep = new Map(objects.map(([n, a]) => [san(n), a]));
  const kill = [];
  gbScene.traverse((o) => { if (rep.has(o.name) && o !== gbScene) kill.push(o); });
  for (const o of kill) o.parent?.remove(o);
  // a bake older than the build: objects renamed or deleted since the freeze have no twin any more. Never ADD them
  // (the old travertine desk drawn through the new leather one): only replace what the current graybox.glb has.
  const present = new Set(kill.map((o) => o.name));
  const stale = [...rep.keys()].filter((n) => !present.has(n));
  for (const n of stale) rep.delete(n);
  if (stale.length) console.warn(`[baked] ${stale.length} baked object(s) not in graybox.glb (stale bake), skipped:`, stale.slice(0, 12).join(', '));

  // 2. lightmapped materials: the materials.js material + lightmap, one per (material, atlas)
  const qGain = Number(Q.get('lmgain')) || 0;              // ?lmgain overrides each atlas' manifest gain
  const relief = Q.has('lmrelief') ? Number(Q.get('lmrelief')) : 1.0;
  const lmOnly = Q.has('lmonly') ? 1 : 0;
  const lmMats = new Set((man.lm_mats || []).map((n) => n.replace(/\.\d{3}$/, '')));
  const cache = new Map();
  const hybrid = Q.get('light') === 'hybrid';
  const shared = { uLmAmb: { value: hybrid ? 1 : 0 }, uLmDirect: { value: hybrid ? 1 : 0 }, uLmRelief: { value: relief }, uLmOnly: { value: lmOnly },
    uLmHybOn: { value: hybrid ? 1 : 0 }, uLmHyb: { value: Q.has('hocc') ? Number(Q.get('hocc')) : 1.0 },
    uLmOccK: { value: Q.has('hocck') ? Number(Q.get('hocck')) : 0.7 } };
  function lmMaterial(base, a) {
    const k = base.uuid + '|' + a;
    if (cache.has(k)) return cache.get(k);
    const m = base.clone();
    const prev = base.onBeforeCompile, prevKey = base.customProgramCacheKey();
    // per-atlas multiplier on top (2026-12-02: the treatment rooms baked far too dark): ?lmgains=TRT_N:3,TRT_S:3
    const per = Object.fromEntries((Q.get('lmgains') || '').split(',').filter(Boolean).map((t) => t.split(':')).map(([k, v]) => [k, Number(v)]));
    const A = atl[a], gain = (qGain || A.gain || 1.0) * (per[a] || 1);
    const U = { ...shared, uLmLo: { value: A.lo }, uLmHi: { value: A.hi },
      uLmSpecRef: { value: Math.PI * gain * Math.max(1e-4, A.stats?.p50_E || 0.5) } };
    m.lightMap = tex[a]; m.lightMapIntensity = Math.PI * gain;
    m.onBeforeCompile = (sh, r) => { prev.call(base, sh, r); Object.assign(sh.uniforms, U); sh.fragmentShader = patchLM(sh.fragmentShader); };
    m.customProgramCacheKey = () => prevKey + '|g0lm';
    m.name = base.name + '+lm_' + a;
    m.userData.lm = U;
    cache.set(k, m); return m;
  }

  // 3. merge per (material, room, shell): same contract as main.js mergeStatic (room culling keeps working)
  const SHELL = new Set(['wall', 'floor', 'ceiling', 'mass', 'lintel', 'slab', 'skirting', 'lining', 'cove', 'trim',
    'roof', 'storefront', 'doorframe', 'vault', 'steel', 'glazing', 'arch', 'neighbour', 'floor_inlay', 'fitting', 'vitrine']);
  gltf.scene.updateMatrixWorld(true);
  const groups = new Map();
  let nPrim = 0, nLm = 0;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const node = o.parent && o.parent !== gltf.scene && !o.userData.g0_room ? o.parent : o;
    const ud = o.userData.g0_room ? o.userData : node.userData;
    const a = rep.get(node.name) ?? rep.get(o.name);
    if (!a) return;
    const srcName = (o.material?.name || '').replace(/\.\d{3}$/, '');
    const kind = mats.bind(o);
    const lm = lmMats.has(srcName) && kind === 'static' && o.geometry.attributes.uv;
    const mat = lm ? lmMaterial(o.material, a) : o.material;
    const room = ud.g0_room ?? 'x', shell = SHELL.has(ud.g0_kind ?? '') || kind === 'glass' || kind === 'emit';
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && !(lm && n === 'uv')) g.deleteAttribute(n);
    const k = mat.uuid + '|' + room + '|' + (shell ? 'S' : 'C') + '|' + Object.keys(g.attributes).sort().join(',');
    if (!groups.has(k)) groups.set(k, { mat, geos: [], kind, room, shell, lm });
    groups.get(k).geos.push(g); nPrim++; if (lm) nLm++;
  });
  const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
  const meshes = [];
  for (const { mat, geos, kind, room, shell, lm } of groups.values()) {
    const allIdx = geos.every((g) => g.index);
    const merged = mergeGeometries(allIdx ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    { const n = merged.attributes.normal; if (n) { const v = n.array;          // same guard as main.js fixNormals
      for (let i = 0; i < v.length; i += 3) { const l = Math.hypot(v[i], v[i + 1], v[i + 2]);
        if (!(l > 1e-4)) { v[i] = 0; v[i + 1] = 1; v[i + 2] = 0; } else if (Math.abs(l - 1) > 1e-3) { v[i] /= l; v[i + 1] /= l; v[i + 2] /= l; } } } }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.userData = { kind, room, shell, baked: lm };
    if (kind === 'glass') mesh.renderOrder = 2;
    meshes.push(mesh);
  }
  const info = { atlases: [...used], objects: objects.length, replaced: kill.length, stale: stale.length, prims: nPrim, lmPrims: nLm,
    meshes: meshes.length, ms: Math.round(performance.now() - t0), gain: qGain || 'manifest' };
  console.info('[baked]', info);
  return {
    meshes, info,
    hybrid,
    setOcc(v) { shared.uLmHyb.value = v; },
    setGain(v) { for (const m of cache.values()) { m.lightMapIntensity = Math.PI * v; } },
  };
}
