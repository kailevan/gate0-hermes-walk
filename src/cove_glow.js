// cove_glow.js: the lounge's light cove, painted in the shader (Kai 2026-12-02, Pre-bake look: "the ceiling looks
// different to the reference; the reference is more comforting and cozy"). In the reference (refs/rooms/04, r1_3)
// the vaulted plaster ceiling glows warm from the hidden LED line along the walnut band and fades towards the
// middle, and the walls are washed from the top. Real time has no emissive bounce, so the cove LED behind the lip
// lit nothing. This adds that light as emission (x albedo, so it reads as light on the plaster), gated to the
// lounge ellipse in plan:
//   - ceiling (down-facing, above the soffit): warm glow strongest at the recess edge, fading inwards
//   - soffit underside: stays dark (the walnut-ish band of the reference)
//   - walls (vertical, at the ellipse): a wash from the slot under the soffit, fading down to ~1.8 m
//   - the plaster under the cove is tinted warmer (the reference ceiling is peach-beige, ours was grey-white)
// Patched materials: the shared plaster ones (g0_limeCeil, g0_lime), chained like floor_mosaic.js.
// URL: ?no_cove_glow · ?coveI= ceiling glow (default 1) · ?coveW= wall wash (default 1)
const RE = /^g0_(limeCeil|lime)$/;
// lounge ellipse from spec/layout.json (Blender plan, m), the recess ceiling at 4.0, soffit underside 3.70
const EL = { cx: 11.411, cy: 0.0, rx: 6.611, ry: 5.047, westCut: 5.608 };

const VERT_PARS = 'varying vec3 vCgW;\nvarying vec3 vCgN;\n';
const VERT = 'vCgW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvCgN = normalize( mat3( modelMatrix ) * objectNormal );\n';
const FRAG_PARS = /* glsl */`
varying vec3 vCgW;
varying vec3 vCgN;
uniform vec4 uCgEl; uniform float uCgCut; uniform float uCgI; uniform float uCgW; uniform vec3 uCgCol; uniform float uCgShade; uniform float uCgWashI;
`;
const FRAG = /* glsl */`
{
  vec2 bp = vec2( vCgW.x, - vCgW.z );                     // Blender plan
  vec2 q = ( bp - uCgEl.xy ) / uCgEl.zw;
  float rho = length( q );
  float rr = length( bp - uCgEl.xy );
  float d = ( 1.0 - rho ) * rr / max( rho, 1e-3 );       // metres in from the ellipse wall (approx.)
  float inL = step( uCgCut, bp.x ) * step( rho, 1.03 );
  float h = vCgW.y;
  // ceiling of the recess: down-facing, above the soffit
  float ceil = inL * step( 3.78, h ) * step( vCgN.y, - 0.5 );
  float g = exp( - max( d - 0.95, 0.0 ) / 1.1 ) * smoothstep( 0.80, 1.0, d );
  // walls at the ellipse, washed from the slot under the soffit
  float wall = inL * step( abs( vCgN.y ), 0.3 ) * step( 0.93, rho ) * smoothstep( 1.6, 3.65, h ) * step( h, 3.72 );
  vec3 warm = mix( vec3( 1.0 ), vec3( 1.0, 0.90, 0.78 ), max( ceil, wall * 0.6 ) );
  diffuseColor.rgb *= warm * mix( 1.0, mix( 0.55, 1.0, g ), ceil );   // the vault's middle sits in soft shade
  #ifdef G0_COVE_DBG
  diffuseColor.rgb = vec3( ceil, wall, inL );
  #endif
  totalEmissiveRadiance += diffuseColor.rgb * uCgCol * ( ceil * g * 1.6 * uCgI + wall * uCgW * 1.1 );
}
`;

// the recess ceiling itself is M_cove_wash: an unlit (MeshBasic) sheet of one flat colour, i.e. the "lid" Kai saw.
// It becomes a gradient: bright warm at the cove, soft peach shade in the middle, a faint plaster mottle.
const WASH = /* glsl */`
{
  vec2 bp = vec2( vCgW.x, - vCgW.z );
  vec2 q = ( bp - uCgEl.xy ) / uCgEl.zw;
  float rho = length( q );
  float d = ( 1.0 - rho ) * length( bp - uCgEl.xy ) / max( rho, 1e-3 );
  float g = exp( - max( d - 0.95, 0.0 ) / 1.25 );
  vec2 n0 = bp * 1.7; vec2 i0 = floor( n0 ); vec2 f0 = n0 - i0; f0 = f0 * f0 * ( 3.0 - 2.0 * f0 );
  #define H(p) fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 )
  float nz = mix( mix( H( i0 ), H( i0 + vec2( 1, 0 ) ), f0.x ), mix( H( i0 + vec2( 0, 1 ) ), H( i0 + vec2( 1 ) ), f0.x ), f0.y );
  #undef H
  float k = ( uCgShade + ( 1.0 - uCgShade + 0.35 ) * g ) * uCgWashI;
  diffuseColor.rgb = vec3( 0.93, 0.80, 0.66 ) * k * ( 0.96 + 0.08 * nz ) * mix( vec3( 1.0 ), vec3( 1.0, 0.95, 0.88 ), 1.0 - g );
}
`;

function inject(src, anchor, code, after = true) {
  if (!src.includes(anchor)) return null;
  return src.replace(anchor, after ? anchor + '\n' + code : code + '\n' + anchor);
}

export async function applyCoveGlow({ THREE, group, scene, Q }) {
  const U = {
    uCgEl: { value: new THREE.Vector4(EL.cx, EL.cy, EL.rx, EL.ry) },
    uCgCut: { value: EL.westCut + 0.05 },
    uCgI: { value: Q?.has('coveI') ? Number(Q.get('coveI')) : 1.0 },
    uCgW: { value: Q?.has('coveW') ? Number(Q.get('coveW')) : 1.0 },
    uCgShade: { value: Q?.has('coveShade') ? Number(Q.get('coveShade')) : 0.62 },   // the vault's middle vs its edge
    uCgWashI: { value: Q?.has('coveWash') ? Number(Q.get('coveWash')) : 1.0 },
    uCgCol: { value: new THREE.Color(1.0, 0.78, 0.52).multiplyScalar(1.15) },   // ~2700 K
  };
  // only the LOUNGE's plaster meshes get a patched CLONE (meshes are merged per material and room): the other
  // rooms' walls don't pay for the shader (it tipped the changing room from 60 to 30 fps on the M1)
  const mats = new Set(), clones = new Map();
  for (const root of [group, scene].filter(Boolean)) root.traverse((o) => {
    if (!o.isMesh || !o.material || Array.isArray(o.material) || !RE.test(o.material.name || '')) return;
    if (o.userData.room !== 'lounge' || o.material._g0base) return;   // group is inside scene: visited twice
    const base = o.material;
    if (!clones.has(base)) {
      const c = base.clone(); c.name = base.name; c.userData = { ...base.userData };
      Object.defineProperty(c.userData, 'g0', { value: base.userData.g0, enumerable: false });
      c._g0base = base; clones.set(base, c); mats.add(c);
    }
    o.material = clones.get(base);
  });
  for (const mat of mats) {
    const base = mat._g0base;
    const prev = base.onBeforeCompile, prevKey = base.customProgramCacheKey();
    mat.onBeforeCompile = (sh, r) => {
      prev.call(base, sh, r);
      Object.assign(sh.uniforms, U);
      let v = inject(sh.vertexShader, '#include <common>', VERT_PARS, false);
      v = v && inject(v, '#include <project_vertex>', VERT);
      let f = inject(sh.fragmentShader, '#include <common>', FRAG_PARS, false);
      f = f && inject(f, '#include <emissivemap_fragment>', FRAG);
      if (!v || !f) { console.warn('[cove_glow] shader anchors missing on', mat.name); return; }
      if (Q?.has('covedbg')) f = '#define G0_COVE_DBG\n' + f;
      sh.vertexShader = v; sh.fragmentShader = f;
    };
    mat.customProgramCacheKey = () => prevKey + '|g0cove' + (Q?.has('covedbg') ? 'd' : '');
    mat.needsUpdate = true;
  }
  // the recess ceiling (MeshBasic): vertex world position + the gradient after <color_fragment>
  const washes = new Set();
  for (const root of [group, scene].filter(Boolean)) root.traverse((o) => {
    if (o.isMesh && o.material && !Array.isArray(o.material) && o.material.name === 'M_cove_wash') washes.add(o.material);
  });
  for (const mat of washes) {
    const prevKey = mat.customProgramCacheKey();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      let v = inject(sh.vertexShader, '#include <common>', VERT_PARS, false);
      v = v && inject(v, '#include <project_vertex>', VERT.replace(/vCgN = .*\n/, '') );
      let f = inject(sh.fragmentShader, '#include <common>', FRAG_PARS, false);
      f = f && inject(f, '#include <color_fragment>', WASH);
      if (!v || !f) { console.warn('[cove_glow] anchors missing on M_cove_wash'); return; }
      sh.vertexShader = v; sh.fragmentShader = f;
    };
    mat.customProgramCacheKey = () => prevKey + '|g0wash';
    mat.needsUpdate = true;
  }
  console.info('[cove_glow]', washes.size, 'recess ceiling(s)', [...mats].map((m) => m.name));
  return { uniforms: U };
}
