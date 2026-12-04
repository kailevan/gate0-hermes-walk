// floor_mosaic.js: Hermès mosaic floors in the dry spa rooms (owner: floors agent, 2026-12-02). No geometry change, no rebake.
//
// The PATTERN is a top-down colour mask over the store footprint, drawn from spec/layout.json by
// assets/tools/make_floor_mask.py -> assets/tex/floor_mask.png (+ .json: bounds, encoding). A = 0 no mosaic,
// 128 cream field, 255 band (RGB = band colour). The TESSERAE are made here, in the floor shader:
//   - a grid of ~14.5 mm tesserae with a slow hand-laid waviness, each one a rounded square of slightly
//     irregular size and seat, with grout between them
//   - each tessera takes ONE colour, read from the mask at its centre (texelFetch), so every border, chevron and
//     ring edge follows whole tesserae, like a real mosaic
//   - colour jitter per tessera + a few warmer/darker stones in the field; the stone scan's grain is kept
//   - honed tesserae / matt grout in the roughness, a small bevel + seat tilt in the normal
//   - far away (tesserae smaller than a pixel) it fades to the mipmapped mask colour, so nothing shimmers
// Only up-facing surfaces at floor level (|y| < 8 cm) inside the mask get it; everything else is untouched.
//
// Patched materials (found on the scene's meshes, never created): the store floor materials, i.e. materials.js's
// shared travertine floor (M_travertine_floor / M_clay_floor -> 'g0_travFloor'), the lounge slab joints
// (M_grout_travertine, so the slab grid doesn't show through), M_mosaic_floor and anything with 'mosaic' in its
// name, plus their baked '+lm_*' clones. The existing onBeforeCompile (triplanar, lightmap) is CHAINED, and the
// program cache key extended. Sauna/shower floors share the travertine material but sit outside the mask.
//
// URL: ?no_floor_mosaic (looks.js) off · ?mosamt=0..1 strength · ?mostess=0.0145 tessera pitch (m)
const FLOOR_RE = /^(g0_travFloor|M_mosaic_floor|M_grout_travertine)(\+lm_.*)?$|mosaic/i;

const VERT_PARS = /* glsl */`
varying vec3 vMosW;
varying vec3 vMosN;
`;
const VERT = /* glsl */`
vMosW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vMosN = normalize( mat3( modelMatrix ) * objectNormal );
`;
const FRAG_PARS = /* glsl */`
varying vec3 vMosW;
varying vec3 vMosN;
uniform sampler2D tMos; uniform vec2 uMosMin; uniform vec2 uMosSize; uniform vec2 uMosRes;
uniform float uMosS; uniform float uMosAmt;
vec2 g0mHash( vec2 c ) {                         // integer hash (stable at any distance from the origin)
  uvec2 v = uvec2( ivec2( c ) + 65536 );
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return vec2( v & 0xffffu ) / 65535.0;
}
`;
// after the albedo (triplanar ALBEDO replaced <map_fragment>; <color_fragment> is done)
const ALBEDO = /* glsl */`
float g0mW = 0.0, g0mIn = 0.0, g0mNear = 0.0;
vec2 g0mH = vec2( 0.5 ), g0mDir = vec2( 0.0 );
{
  vec2 bp = vec2( vMosW.x, - vMosW.z );                        // Blender plan coordinates
  vec2 uv = ( bp - uMosMin ) / uMosSize; uv.y = 1.0 - uv.y;  // row 0 = north
  vec4 far = texture2D( tMos, uv );                             // mipmapped: the floor seen from afar
  vec2 q = bp / uMosS;
  vec2 wv = 0.22 * vec2( sin( q.y * 0.17 + 1.7 * sin( q.x * 0.043 ) ), sin( q.x * 0.15 + 1.7 * sin( q.y * 0.051 ) ) );
  vec2 qw = q + wv;                                             // hand-laid: rows drift a little
  vec2 fw = fwidth( qw );
  float cpp = max( fw.x, fw.y );                                // tesserae per pixel
  g0mNear = 1.0 - smoothstep( 0.3, 0.75, cpp );
  vec2 ci = floor( qw );
  vec2 f = qw - ci - 0.5;
  g0mH = g0mHash( ci );
  vec2 cr = ( ci + 0.5 - wv ) * uMosS;                           // the tessera's centre, back in plan space
  vec2 uvc = ( cr - uMosMin ) / uMosSize; uvc.y = 1.0 - uvc.y;
  ivec2 tx = clamp( ivec2( uvc * uMosRes ), ivec2( 0 ), ivec2( uMosRes ) - 1 );
  vec4 cell = texelFetch( tMos, tx, 0 );
  vec2 he = vec2( 0.405 ) + ( g0mHash( ci + 7919.0 ) - 0.5 ) * 0.07; // irregular size
  vec2 pp = f - ( g0mH - 0.5 ) * 0.06;                          // irregular seat
  float rr = 0.13;
  vec2 qd = abs( pp ) - he + rr;
  float sd = length( max( qd, 0.0 ) ) + min( max( qd.x, qd.y ), 0.0 ) - rr;
  float aa = max( cpp, 1e-4 ) * 0.9;
  g0mIn = 1.0 - smoothstep( - aa, aa, sd );
  vec2 dv = sign( pp ) * max( qd, 0.0 ); float dl = length( dv );
  g0mDir = ( dl > 1e-5 ? dv / dl : vec2( 0.0 ) ) * smoothstep( - 0.10, 0.0, sd ) * ( 1.0 - smoothstep( 0.0, 0.05, sd ) );
  float ok = step( 0.6, vMosN.y ) * step( abs( vMosW.y ), 0.08 )
           * step( 0.0, uv.x ) * step( uv.x, 1.0 ) * step( 0.0, uv.y ) * step( uv.y, 1.0 );
  float regionFar = clamp( far.a * 2.0, 0.0, 1.0 );
  float regionNear = step( 0.25, cell.a );
  g0mW = ok * uMosAmt * mix( regionFar, regionNear, g0mNear );
  if ( g0mW > 0.0 ) {
    vec3 grout = vec3( 0.47, 0.40, 0.31 );
    float band = step( 0.75, cell.a );
    vec3 tile = cell.rgb * ( 0.88 + 0.22 * g0mH.x );
    float odd = step( 0.94, g0mH.y ) * ( 1.0 - band );          // a few warmer, darker stones in the field
    tile = mix( tile, tile * vec3( 0.86, 0.79, 0.70 ), odd );
    tile *= mix( vec3( 1.0 ), vec3( 1.03, 1.0, 0.95 ), step( 0.5, fract( g0mH.y * 7.0 ) ) );
    vec3 nearC = mix( grout, tile, g0mIn );
    vec3 farC = mix( far.rgb, grout, 0.14 );
    vec3 mos = mix( farC, nearC, g0mNear );
    vec3 det = diffuseColor.rgb / max( diffuse, vec3( 1e-3 ) ); // the stone scan's own grain
    det = mix( vec3( 1.0 ), clamp( det, 0.7, 1.35 ), 0.15 );   // light touch: the scan is a slab pattern
    diffuseColor.rgb = mix( diffuseColor.rgb, mos * det, g0mW );
  }
}
`;
const ROUGH = /* glsl */`
if ( g0mW > 0.0 ) {
  float g0mR = mix( 0.82, 0.30 + 0.16 * g0mH.y, g0mIn );       // honed tesserae, matt grout
  roughnessFactor = mix( roughnessFactor, mix( 0.45, g0mR, g0mNear ), g0mW );
}
`;
const NORMAL = /* glsl */`
if ( g0mW > 0.0 && g0mNear > 0.0 ) {
  vec2 g0mT = g0mDir * 0.6 + ( g0mHash( floor( vec2( vMosW.x, - vMosW.z ) / uMosS ) + 3.0 ) - 0.5 ) * 0.05 * g0mIn;
  vec3 g0mTW = vec3( g0mT.x, 0.0, - g0mT.y ) * ( g0mW * g0mNear );
  normal = normalize( normal + ( viewMatrix * vec4( g0mTW, 0.0 ) ).xyz );
}
`;

function inject(src, anchor, code, before = true) {
  if (!src.includes(anchor)) return null;
  return src.replace(anchor, before ? code + '\n' + anchor : anchor + '\n' + code);
}

export async function applyFloorMosaic({ THREE, group, scene, Q }) {
  const base = new URL('../assets/tex/', import.meta.url).href;
  let meta;
  try {
    const r = await fetch(base + 'floor_mask.json', { cache: 'no-cache' });
    if (!r.ok) { console.warn('[floor_mosaic] no floor_mask.json (run assets/tools/make_floor_mask.py)'); return null; }
    meta = await r.json();
  } catch (e) { console.warn('[floor_mosaic] mask meta failed', e); return null; }
  const tex = await new THREE.TextureLoader().loadAsync(base + 'floor_mask.png?v=' + encodeURIComponent(meta.width + 'x' + meta.height + '_' + (meta.px_m || '')));
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;

  const B = meta.bounds_blender;
  const U = {
    tMos: { value: tex },
    uMosMin: { value: new THREE.Vector2(B.x0, B.y0) },
    uMosSize: { value: new THREE.Vector2(B.x1 - B.x0, B.y1 - B.y0) },
    uMosRes: { value: new THREE.Vector2(meta.width, meta.height) },
    uMosS: { value: Number(Q?.get('mostess')) || meta.tessera_m || 0.0145 },
    uMosAmt: { value: Q?.has('mosamt') ? Number(Q.get('mosamt')) : 1.0 },
  };

  const mats = new Set();
  const roots = [group, scene].filter(Boolean);
  for (const root of roots) root.traverse((o) => {
    if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
    if (FLOOR_RE.test(o.material.name || '')) mats.add(o.material);
  });

  const failed = [];
  for (const mat of mats) {
    if (mat.userData.g0mos) continue;
    mat.userData.g0mos = true;
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey();
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      Object.assign(sh.uniforms, U);
      let v = sh.vertexShader, f = sh.fragmentShader;
      v = inject(v, '#include <common>', VERT_PARS, false);
      v = v && inject(v, '#include <project_vertex>', VERT);
      f = inject(f, '#include <common>', FRAG_PARS, false);
      f = f && inject(f, '#include <alphamap_fragment>', ALBEDO);
      f = f && inject(f, '#include <metalnessmap_fragment>', ROUGH);
      f = f && inject(f, '#include <emissivemap_fragment>', NORMAL);
      if (!v || !f) { failed.push(mat.name); console.warn('[floor_mosaic] shader anchors missing on', mat.name); return; }
      sh.vertexShader = v; sh.fragmentShader = f;
    };
    mat.customProgramCacheKey = () => prevKey + '|g0mos';
    mat.needsUpdate = true;
  }
  const info = { materials: [...mats].map((m) => m.name), mask: `${meta.width}x${meta.height}`,
    gpuMB: Math.round(meta.width * meta.height * 4 * 4 / 3 / 1e6), tessera: U.uMosS.value };
  console.info('[floor_mosaic]', info);
  return { info, uniforms: U, failed };
}
