// vitrine_look.js: products + vitrine glass + backlight look (owner: vitrines agent, 2026-12-02).
// Kai: "the vitrines and the products behind the glass look very flat and not good". A lit Hermès counter in a real
// photo reads because of (1) glass you barely see, (2) products with sharp studio highlights, (3) a darker warm
// interior with a glowing back and light coming from the shelf fronts, (4) soft contact shadows. This pass does all
// of that by material NAME, once, after every glb is in the scene (looks.js). materials.js is not edited.
//
//   products (P_*, M_acrylic_amber, M_brass_satin, merch boxes): new physical materials (one per name, shared) with a
//     PRIVATE studio environment (PMREM of a dark box with softboxes: a big top light, two tall strips, a low front
//     fill) so caps, bottles and lacquer get crisp highlights whatever room light is around them. Bottle glass =
//     fresnel glass (thin in the middle, dense at the silhouette) over an opaque, faintly glowing tinted liquid
//     (no transparent-vs-transparent sorting). Boxes get the tex_hermes_box grain as a world-space bump.
//   glass: M_vitrine_glass (vitrine fronts + shop-window panes, mod_merch renames them) and M_vitrine_shelf: one
//     surface (FrontSide, so a 12 mm pane is never drawn twice), reflection added on top (premultiplied), coverage
//     ~1.5 % face-on rising to ~30 % at grazing, a hint of low-iron green. Fallback for a glb exported before the
//     rename: the merged M_glass meshes of the reception and the tea bar (only vitrine glass there).
//   backlight: MT_vit_backlight (merch.glb, one gradient sheet per shelf bay) = unlit emissive, gain ?vbl=
//   contact shadows: MT_vit_shadow (merch.glb, one soft blob under every product/riser/tray), multiplied dark.
//   LEDs: M_emit_vitrine (canopy strips, reception pucks) brought back up from materials.js' 0.3 damping.
//   shop windows: warm 2700K spot pools on each window hero (targets: assets/shopwindow_spots.json from mod_merch;
//     back boards M_merch_backwall -> honey-cream plaster + top wash, ?vwash=), faded to 0 once you
//     are inside the spa (intensity only, never visibility: no shader recompile).
// URL: ?no_vitrine_look (whole pass off, looks.js), ?venv=1.0 (studio env gain on products), ?vbl=1.0 (backlight),
//      ?vshadow=1.0, ?vspot=1.0, ?vglass=1.0 (glass coverage scale).
//
// Don't-break list (AGENTS 02:40): products keep their P_ names so lighting.js still hides them during the spa
// environment capture; materials stay one-per-name; nothing here replaces another pass's onBeforeCompile on a shared
// material (every material patched here is created here).

const num = (Q, k, d) => (Q && Q.has(k) && Q.get(k) !== '' && !isNaN(+Q.get(k)) ? +Q.get(k) : d);

// ------------------------------------------------------------------------------------------------ studio environment
function studioEnv(THREE, renderer) {
  const sc = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.028, 0.022), side: THREE.BackSide }));
  box.position.y = 2; sc.add(box);
  const panel = (w, h, rgb, pos, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...rgb), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(...look); sc.add(m);
  };
  panel(3.2, 2.4, [9.0, 8.2, 7.0], [0, 4.6, 0.6], [0, 0, 0.6]);        // big overhead softbox, a touch forward
  panel(0.6, 4.0, [6.0, 5.4, 4.6], [-3.6, 1.8, 1.2], [0, 1.2, 0]);     // tall strips left / right -> vertical streaks
  panel(0.6, 4.0, [6.0, 5.4, 4.6], [3.6, 1.8, 1.2], [0, 1.2, 0]);
  panel(4.0, 0.8, [1.6, 1.35, 1.1], [0, 0.6, 4.6], [0, 0.8, 0]);      // low front fill (the glass side)
  panel(2.0, 1.2, [2.2, 1.7, 1.2], [0, 2.2, -4.8], [0, 1.4, 0]);      // warm back glow (the backlit panel)
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.02);
  pm.dispose(); sc.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return rt.texture;
}

// ------------------------------------------------------------------------------------------------ shader snippets
// fresnel coverage glass: reflection stays additive (premultiplied blend), coverage rises at the silhouette
function patchFresnel(mat, U, key) {
  mat.premultipliedAlpha = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = 'uniform float uA0; uniform float uA1; uniform float uPow; uniform vec3 uTint; uniform float uBody;\n'
      + sh.fragmentShader.replace('#include <premultiplied_alpha_fragment>', `
        { float g0c = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
          float g0a = mix(uA0, uA1, pow(1.0 - g0c, uPow));
          gl_FragColor.rgb = gl_FragColor.rgb + uTint * g0a * uBody;
          gl_FragColor.a = g0a; }`);
  };
  mat.customProgramCacheKey = () => 'g0vit_fresnel_' + key;
}

// world-space triplanar grain bump (boxes): no UVs needed, merged meshes are in world space
function patchGrain(mat, U, key) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vG0W; varying vec3 vG0N;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vG0W = (modelMatrix * vec4(transformed, 1.0)).xyz; vG0N = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = 'uniform sampler2D tGrain; uniform float uGScale; uniform float uGBump; varying vec3 vG0W; varying vec3 vG0N;\n'
      + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 g0w = pow(abs(normalize(vG0N)), vec3(4.0)); g0w /= (g0w.x + g0w.y + g0w.z);
          vec3 g0p = vG0W / uGScale;
          float g0h = texture2D(tGrain, g0p.yz).r * g0w.x + texture2D(tGrain, g0p.xz).r * g0w.y + texture2D(tGrain, g0p.xy).r * g0w.z;
          diffuseColor.rgb *= 0.9 + 0.2 * g0h;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
            float dhx = dFdx(g0h), dhy = dFdy(g0h);
            vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
            float det = dot(dpx, r1);
            vec3 grad = sign(det) * (dhx * r1 + dhy * r2) * uGBump;
            normal = normalize(abs(det) * normal - grad); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor * (1.15 - 0.3 * g0h), 0.0, 1.0);');
  };
  mat.customProgramCacheKey = () => 'g0vit_grain_' + key;
}

// ------------------------------------------------------------------------------------------------ the look table
// name: [kind, params]. color omitted = keep the current colour (from the glTF / materials.js material).
const LOOK = {
  // polished / brushed metal caps, collars, medallions
  P_chrome:         ['metal', { color: '#F1F2F4', roughness: 0.1 }],
  P_chrome_brushed: ['metal', { color: '#D9DCE0', roughness: 0.26 }],
  P_gold_polished:  ['metal', { color: '#F2C987', roughness: 0.09 }],
  P_gold_brushed:   ['metal', { color: '#E3BB7C', roughness: 0.24 }],
  P_rosegold:       ['metal', { color: '#EDB79E', roughness: 0.14 }],
  P_silver_fleck:   ['metal', { color: '#CFC9C2', roughness: 0.32 }],
  M_brass_satin:    ['metal', { color: '#D4AE72', roughness: 0.28 }],
  // lacquers, enamels, lipstick bullets: a crisp clear coat over the colour
  P_lacq_black:     ['coat', { color: '#0D0C0C', roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03 }],
  P_lacq_white:     ['coat', { color: '#EFEBE4', roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }],
  P_bullet:         ['coat', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.3, sheenRoughness: 0.3 }],
  P_enamel:         ['coat', { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02 }],
  P_bakelite:       ['coat', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }],
  P_satin_black:    ['coat', { color: '#151312', roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.2 }],
  P_plastic_white:  ['coat', { roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.12 }],
  P_tube_white:     ['coat', { roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.15 }],
  P_shade_band:     ['coat', { roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.1 }],
  P_ribbon:         ['coat', { roughness: 0.45, sheen: 0.8, sheenRoughness: 0.35 }],
  // printed paper labels + inks: matt paper, inks a hair satin so they glint
  P_label_paper:    ['coat', { roughness: 0.72 }],
  P_ink_black: ['coat', { roughness: 0.45 }], P_ink_brown: ['coat', { roughness: 0.45 }], P_ink_green: ['coat', { roughness: 0.45 }],
  P_ink_white: ['coat', { roughness: 0.5 }], P_ink_orange: ['coat', { roughness: 0.45 }],
  P_ink_gold:  ['metal', { color: '#E3BB7C', roughness: 0.3 }],
  // boxes: the Hermès box grain (bumped, matt with a faint sheen)
  P_box_orange: ['box', { color: '#E8641E', roughness: 0.6, sheen: 0.25, sheenRoughness: 0.5 }],
  P_box_brown:  ['box', { color: '#4A2D1E', roughness: 0.62 }],
  P_box_terre:  ['box', { roughness: 0.6 }], P_box_green: ['box', { roughness: 0.6 }],
  P_box_grey:   ['box', { roughness: 0.6 }], P_box_lime:  ['box', { roughness: 0.6 }],
  M_hermes_orange: ['box', { color: '#E8641E', roughness: 0.6, sheen: 0.25, sheenRoughness: 0.5 }],
  // amber acrylic risers: glossy, glowing a little from the backlight
  M_acrylic_amber: ['coat', { color: '#C9792A', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02, emissive: '#5A2A08', emissiveIntensity: 0.35 }],
  // liquids: opaque, tinted, glowing as if lit through the glass
  P_liq_edov:  ['liquid', { color: '#2F7A4C', glow: 0.35 }],
  P_liq_grad:  ['liquid', { color: '#EAD3A6', glow: 0.3 }],
  P_liq_h24:   ['liquid', { color: '#CFE08A', glow: 0.35 }],
  P_liq_terre: ['liquid', { color: '#D06A1E', glow: 0.32 }],
  P_gel_green: ['liquid', { color: '#3A8E58', glow: 0.25 }],
  // bottle glass: fresnel coverage + tint body
  P_glass:        ['bottle', { tint: '#F4F6F2', a0: 0.08, a1: 0.85, body: 0.35 }],
  P_glass_green:  ['bottle', { tint: '#1E6A44', a0: 0.4, a1: 0.95, body: 0.8 }],
  P_glass_orange: ['bottle', { tint: '#E87A2C', a0: 0.1, a1: 0.88, body: 0.3 }],
  P_glass_pink:   ['bottle', { tint: '#F1C3B6', a0: 0.22, a1: 0.9, body: 0.6 }],
};

export async function applyVitrineLook(ctx) {
  const { THREE, scene, group, renderer, Q } = ctx;
  const envGain = num(Q, 'venv', 1.0), blGain = num(Q, 'vbl', 1.0), shGain = num(Q, 'vshadow', 1.0);
  const spotGain = num(Q, 'vspot', 1.0), glassGain = num(Q, 'vglass', 1.0);
  const env = studioEnv(THREE, renderer);
  const grain = new THREE.TextureLoader().load(new URL('../assets/tex/vit_box_grain_h.jpg', import.meta.url).href);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.anisotropy = 4;

  const made = new Map();
  const stats = {};
  function build(name, cur) {
    const [kind, p] = LOOK[name];
    const color = p.color ? new THREE.Color(p.color) : (cur.color ? cur.color.clone() : new THREE.Color(1, 1, 1));
    const base = { name, color, side: THREE.DoubleSide, envMap: env, envMapIntensity: envGain };
    let m;
    if (kind === 'metal') {
      m = new THREE.MeshPhysicalMaterial({ ...base, metalness: 1, roughness: p.roughness, envMapIntensity: 1.25 * envGain });
    } else if (kind === 'coat' || kind === 'box') {
      const q = { ...p }; delete q.color;
      if (q.emissive) q.emissive = new THREE.Color(q.emissive);
      m = new THREE.MeshPhysicalMaterial({ ...base, metalness: 0, ...q });
      if (kind === 'box') patchGrain(m, { tGrain: { value: grain }, uGScale: { value: 0.07 }, uGBump: { value: 0.0004 } }, name);
    } else if (kind === 'liquid') {
      m = new THREE.MeshPhysicalMaterial({ ...base, metalness: 0, roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.05,
        emissive: color.clone(), emissiveIntensity: p.glow });
    } else if (kind === 'bottle') {
      // black body: what you see is the reflection + the tint coverage; side Front so a bottle wall is one layer
      m = new THREE.MeshPhysicalMaterial({ ...base, color: new THREE.Color(0, 0, 0), metalness: 0, roughness: 0.04,
        ior: 1.5, specularIntensity: 1, transparent: true, depthWrite: false, side: THREE.FrontSide, envMapIntensity: 1.4 * envGain });
      patchFresnel(m, { uA0: { value: p.a0 }, uA1: { value: p.a1 }, uPow: { value: 2.5 }, uTint: { value: new THREE.Color(p.tint) },
        uBody: { value: p.body } }, name);
    }
    return m;
  }
  function swapByName(o) {
    const cur = o.material; if (!cur || Array.isArray(cur)) return;
    const n = (cur.name || '').replace(/\.\d{3}$/, '');
    if (!LOOK[n]) return;
    if (!made.has(n)) made.set(n, build(n, cur));
    o.material = made.get(n);
    if (LOOK[n][0] === 'bottle') o.renderOrder = 1;            // before the vitrine glass (2)
    stats[n] = (stats[n] || 0) + 1;
  }

  // ---- glass
  const vglass = new THREE.MeshPhysicalMaterial({ name: 'M_vitrine_glass', color: 0x000000, metalness: 0, roughness: 0.02,
    transparent: true, depthWrite: false, side: THREE.FrontSide, envMapIntensity: 0.45, specularIntensity: 0.8, ior: 1.52 });
  patchFresnel(vglass, { uA0: { value: 0.015 * glassGain }, uA1: { value: 0.3 * glassGain }, uPow: { value: 4.0 },
    uTint: { value: new THREE.Color(0.55, 0.75, 0.68) }, uBody: { value: 0.06 } }, 'front');
  const vshelf = new THREE.MeshPhysicalMaterial({ name: 'M_vitrine_shelf', color: 0x000000, metalness: 0, roughness: 0.03,
    transparent: true, depthWrite: false, side: THREE.FrontSide, envMapIntensity: 0.6, specularIntensity: 1, ior: 1.52 });
  patchFresnel(vshelf, { uA0: { value: 0.04 * glassGain }, uA1: { value: 0.35 * glassGain }, uPow: { value: 3.0 },
    uTint: { value: new THREE.Color(0.45, 0.7, 0.6) }, uBody: { value: 0.12 } }, 'shelf');

  // ---- backlight + shadows (merch.glb)
  const blMat = (src) => {
    // the PNG holds a soft gradient; a power curve here makes it read as a lit panel (bright under the shelf above,
    // a warm dusk at the bay floor) instead of a flat beige board
    const m = new THREE.MeshBasicMaterial({ name: 'MT_vit_backlight', map: src.map || src.emissiveMap || null,
      color: new THREE.Color(1, 0.93, 0.84).multiplyScalar(2.1 * blGain), side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n diffuseColor.rgb = pow(max(diffuseColor.rgb / max(diffuse, vec3(1e-4)), vec3(0.0)), vec3(1.8)) * diffuse;');
    };
    m.customProgramCacheKey = () => 'g0vit_backlight';
    return m;
  };
  // under-shelf LED lines: a soft glow (M_emit_vit_shelfled; in a glb exported before the rename they are the
  // M_emit_merch_strip meshes of the reception / tea bar / lounge, the window strips are the concourse's)
  const ledMat = new THREE.MeshBasicMaterial({ name: 'M_emit_vit_shelfled', color: new THREE.Color(1.15, 0.92, 0.7), side: THREE.DoubleSide });
  const shMat = (src) => new THREE.MeshBasicMaterial({ name: 'MT_vit_shadow', color: 0x000000, map: src.map || null,
    transparent: true, opacity: shGain, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  let bl = null, sh = null;
  // shop-window back boards (mod_merch M_merch_backwall, shop-window agent 2026-12-02): honey-cream limewash in
  // world-space plaster grain, darker honey at the foot, a warm 2700K wash fading down from the soffit
  const texUrl = (f) => new URL('../assets/tex/' + f, import.meta.url).href;
  const plaster = new THREE.TextureLoader().load(texUrl('white_plaster_02_diff.jpg'));
  plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping; plaster.colorSpace = THREE.SRGBColorSpace; plaster.anisotropy = 4;
  const wallWash = num(Q, 'vwash', 1.0);
  const backMat = new THREE.MeshStandardMaterial({ name: 'M_merch_backwall', color: 0xffffff, roughness: 0.92, metalness: 0,
    envMapIntensity: 0.4 });
  backMat.onBeforeCompile = (shd) => {
    shd.uniforms.tPl = { value: plaster };
    shd.uniforms.uWash = { value: wallWash };
    shd.vertexShader = shd.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSwW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vSwW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shd.fragmentShader = shd.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSwW;\nuniform sampler2D tPl;\nuniform float uWash;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 pl = texture2D(tPl, vSwW.zy * 0.55).rgb;
        float g = smoothstep(0.3, 3.4, vSwW.y);
        vec3 honey = vec3(0.78, 0.60, 0.40), cream = vec3(0.93, 0.83, 0.67);
        diffuseColor.rgb = mix(honey, cream, g) * mix(vec3(1.0), pl / 0.56, 0.45);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.66, 0.34) * 0.20 * uWash * smoothstep(1.2, 3.45, vSwW.y) * diffuseColor.rgb;`);
  };
  backMat.customProgramCacheKey = () => 'g0sw_backwall';

  const meshes = [];
  group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const n = (o.material?.name || '').replace(/\.\d{3}$/, '');
    if (n === 'M_merch_backwall') { o.material = backMat; stats.backwall = (stats.backwall || 0) + 1; continue; }
    if (n === 'M_vitrine_glass') { o.material = vglass; o.renderOrder = 2; stats.glass = (stats.glass || 0) + 1; continue; }
    if (n === 'M_vitrine_shelf') { o.material = vshelf; o.renderOrder = 2; stats.shelf = (stats.shelf || 0) + 1; continue; }
    if (n === 'M_glass' && ['reception', 'tea_bar'].includes(o.userData.room)) {   // pre-rename glb fallback
      o.material = vglass; o.renderOrder = 2; stats.glass_fb = (stats.glass_fb || 0) + 1; continue;
    }
    if (n === 'MT_vit_backlight') { bl = bl || blMat(o.material); o.material = bl; o.userData.kind = 'emit'; stats.backlight = (stats.backlight || 0) + 1; continue; }
    if (n === 'MT_vit_shadow') { sh = sh || shMat(o.material); o.material = sh; o.renderOrder = 1; o.castShadow = false; stats.shadow = (stats.shadow || 0) + 1; continue; }
    if (n === 'M_emit_vitrine' && o.material.color && !o.material.userData.g0vit) {
      o.material.color.multiplyScalar(1.8); o.material.userData.g0vit = 1;          // materials.js damped it to 0.3
      continue;
    }
    if (n === 'M_emit_vit_shelfled' || (n === 'M_emit_merch_strip' && o.userData.room !== 'concourse')) {
      o.material = ledMat; stats.led = (stats.led || 0) + 1; continue;
    }
    if (n === 'MT_sky_dawn' && !o.material.userData.g0vit) {          // the south window's painted sky: a little
      o.material.emissiveIntensity *= 0.75; o.material.userData.g0vit = 1;   // quieter so the spot pools read on the horse
      continue;
    }
    if (n === 'M_opal_acrylic' && o.material.color && !o.material.userData.g0vit) {
      o.material.color.setRGB(1.05, 0.86, 0.64); o.material.userData.g0vit = 1;      // was a blown white (1.6): warm glow
      continue;
    }
    swapByName(o);
  }

  // ---- shop-window spot pools on the window heroes (targets written by mod_merch: web/assets/shopwindow_spots.json,
  // Blender plan coords -> three: x, z_up, -y). Each light hangs straight above its target at can height, aimed
  // steeply down with a tight soft cone, so the pool lands on the piece, not as a circle on the back wall. 2700K.
  const spots = [];
  let SW = null;
  try { SW = await (await fetch(new URL('../assets/shopwindow_spots.json', import.meta.url).href, { cache: 'no-cache' })).json(); }
  catch { SW = null; }
  const ZCAN = SW?.can_z ?? 3.37, XCAN = SW?.can_x ?? -0.80;
  // perf 2026-12-02: 7 tight spots cost ~5-6 ms a frame in the hall (2 cost ~1 ms), and Kai wants the windows evenly
  // lit, not in hard pools: ONE wide soft spot per window, aimed at the centroid of its targets (?vspots=all = old)
  const groups = SW ? Object.values(SW.spots) : [];
  const targets = Q?.get('vspots') === 'all' ? groups.flat()
    : groups.filter((g) => g.length).map((g) => [0, 1, 2].map((i) => g.reduce((a, p) => a + p[i], 0) / g.length));
  const wide = Q?.get('vspots') !== 'all';
  for (const [x, y, z] of targets) {
    const l = wide ? new THREE.SpotLight(0xffc488, 0, 7.0, 0.78, 1.0, 1.2)      // wide, fully soft edge, ~3000K
      : new THREE.SpotLight(0xffb46b, 0, 4.2, 0.36, 0.85, 1.4);     // ~2700K
    l.position.set(Math.min(XCAN, x - 0.25), ZCAN, -y);
    l.target.position.set(x, z, -y); l.castShadow = false;
    scene.add(l); scene.add(l.target);
    spots.push(l);
  }
  stats.spots = spots.length;
  const SPOT_I = (wide ? 42 : 30) * spotGain;
  const tick = () => {
    const cam = ctx.camera || window.G0?.camera;
    if (cam) {
      // full in the hall and at the storefront, fading out over the first 3 m of the spa
      const f = THREE.MathUtils.clamp((1.2 - cam.position.x) / 1.6, 0, 1);   // off once through the portal (perf: reception/changing)
      for (const l of spots) l.intensity = SPOT_I * f;
      // off (not just 0) deep in the spa: every light costs per pixel on every material even at 0 (main.js
      // precompiles both light states at load, so the switch doesn't hitch)
      const on = f > 0;
      if (on !== spots._on) { for (const l of spots) l.visible = on; spots._on = on; }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // tea bar: mod_merch's backlight sheet sat 4 mm in front of the orange-lacquer shelf backs and hid them
  // (refs r1_5: orange backs). Kai 2026-12-02: hide it there.
  { const kill = []; scene.traverse((o) => {
      if (o.isMesh && o.userData.room === 'tea_bar' && /^MT_vit_backlight/.test(o.material?.name || '')) kill.push(o); });
    for (const o of kill) o.parent?.remove(o); }   // removed, not hidden: room culling resets .visible
  console.info('[vitrine_look]', JSON.stringify(stats));
  return { env, spots, stats };
}
