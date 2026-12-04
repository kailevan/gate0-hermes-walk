// materials.js: real PBR materials for the web walk, before any UV unwrap or bake (fast iteration stage).
// Owner: web integrator. Binds every glTF material NAME to a three.js material (one shared instance per name,
// so mergeStatic still groups by material).
//
// Most meshes have no UVs, so tiling textures use a TRIPLANAR projection in the mesh's own space. mergeStatic
// bakes the world matrix into the vertices, so for merged meshes that IS world space, and for doors (re-pivoted
// at runtime) the texture stays stuck to the leaf when it swings. Scale = metres per tile (MATERIALS.md).
// Albedo = designed tint x (scan / mean(scan)) at `detail` strength, so the hex in MATERIALS.md is the colour you see.
//
//   import { createMaterials } from './materials.js';
//   const mats = createMaterials(renderer);   mats.bind(mesh) -> kind ('static' | 'glass' | 'curtain' | ...)
//   mats.report()  logs the names that fell back to their glTF values
//
// Hermès redesign set (2026-12-02, web look agent): M_mosaic_floor, M_leather_saddle (tan), M_leather_stitch_line,
// M_walnut_panel, M_lacquer_orange, M_wool_ochre, M_cushion_orange/ochre/carre, M_silk_art_1..3, M_frame_walnut,
// M_tassel_leather. Codex r2 textures (handoff/codex_out/r2) arrive as web/assets/tex/r2_<name>_*.jpg + r2_manifest.json
// (assets/tools/r2_convert.sh); materials start on a fallback scan and switch to the r2 set when the manifest lists it
// (uniform swap, no recompile). Every triplanar material carries mat.userData.g0 = { key, uniforms } (non-enumerable) so a look pass
// (floor_mosaic.js) can read uScale / tAlb and chain its own onBeforeCompile after ours.
import * as THREE from 'three';

const TEX = new URL('../assets/tex/', import.meta.url).href;
// mean sRGB colour of each *_diff.jpg (measured at 1x1), used to normalise the scan around the tint
const MEAN = {
  trav9: [0.875, 0.796, 0.675], trav3: [0.631, 0.557, 0.467], white_plaster_02: [0.557, 0.529, 0.478],
  plastered_wall_04: [0.553, 0.541, 0.533], beige_wall_001: [0.62, 0.549, 0.471], walnut_veneer: [0.541, 0.416, 0.318],
  leather_white: [0.584, 0.573, 0.502], curly_teddy_natural: [0.914, 0.827, 0.733], terlenka: [0.773, 0.686, 0.596],
  hinoki_planks: [0.6, 0.467, 0.322], granite_tile: [0.302, 0.31, 0.31], grey_tiles: [0.427, 0.38, 0.286],
  concrete_floor_worn_001: [0.337, 0.341, 0.329], clean_asphalt: [0.267, 0.278, 0.278],
  // 2026-11-30 photoscan gap fill (ambientCG + Poly Haven CC0, assets/LICENSES.md) and the Codex material set
  carpet13: [0.659, 0.361, 0.357], metal09: [0.573, 0.580, 0.592], pmetal04: [0.961, 0.243, 0.235],
  fabric30: [0.361, 0.357, 0.361], marble14: [0.820, 0.769, 0.694], pplaster17: [0.745, 0.749, 0.737],
  plywood: [0.494, 0.380, 0.251], cx_leather: [0.757, 0.400, 0.149], cx_terry: [0.890, 0.867, 0.812],
  cx_knit: [0.749, 0.627, 0.514], cx_woven: [0.671, 0.631, 0.588], cx_clay: [0.518, 0.341, 0.200],
  carre_robe: [0.910, 0.855, 0.749],
};
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

// ------------------------------------------------------------------------------------------------ the palette
// set: albedo set · nset: normal/rough set (default = set; 'metal11' = brushed metal, no albedo)
// s: metres per tile · ns: metres per tile of the normal set · tint · r: roughness · m: metalness
// d: albedo detail 0..1+ · n: normal strength · rv: roughness-map variation · phys: physical extras
const T = {
  travFloor: { set: 'trav9', s: 1.2, tint: '#D9C9AF', r: 0.32, d: 1.0, n: 0.5 },     // honed: soft reflections, broken up by the scan
  travWall: { set: 'trav9', s: 1.2, tint: '#E6DBC8', r: 0.55, d: 0.8, n: 0.45 },
  travCounter: { set: 'trav9', s: 1.2, tint: '#EADFCB', r: 0.35, d: 0.35, n: 0.5 },   // colour check 2026-12-02: the refs' desk top/pots/basin are pale cream (was dark, heavy stripes)
  hammam: { set: 'trav9', s: 1.2, tint: '#D2C3AA', r: 0.18, d: 0.8, n: 0.35 },
  lime: { set: 'white_plaster_02', nset: 'plastered_wall_04', s: 1.0, ns: 3.2, tint: '#F0E0C9', r: 0.85, d: 0.35, n: 0.6 },
  limeCeil: { set: 'pplaster17', s: 2.0, tint: '#F0E3CF', r: 0.9, d: 0.35, n: 0.45 },            // fine painted plaster
  // Kai 2026-12-04 "hammam wall texture messed up?": it read as one flat saturated brown (3 m tiles of a smooth wall scan).
  // Real tadelakt: pale warm sand, visible trowel marks and mottling, a soft polished sheen -> the Codex clay-plaster scan
  // at 1.4 m, lighter tint, stronger detail + normals, glossier coat.
  tadSand: { set: 'cx_clay', s: 1.4, tint: '#DCC6A5', r: 0.32, d: 0.95, n: 0.6, rv: 0.35, phys: { clearcoat: 0.5, clearcoatRoughness: 0.18, glow: ['#6b5a44', 0.55] } },   // glow = the bounce a lit plaster room has (no lamp in the live look)
  tadUmber: { set: 'cx_clay', s: 1.6, tint: '#7A5539', r: 0.45, d: 0.6, n: 0.35, phys: { clearcoat: 0.25, clearcoatRoughness: 0.3 } },
  // warmer (redesign 2026-12-02): the r2 book-matched walnut replaces the reddish veneer scan once it is there
  walnut: { set: 'walnut_veneer', s: 1.8, tint: '#7A4F31', r: 0.42, d: 1.0, n: 0.5, r2: { name: 'walnut_panel', s: 1.8, d: 1.0, n: 0.45 } },
  // redesign: book-matched panelling (1.2 m leaf pair), satin oil + a thin clearcoat so the reveals catch the light
  walnutPanel: { set: 'walnut_veneer', s: 1.2, tint: '#7E5333', r: 0.4, d: 1.0, n: 0.5, phys: { clearcoat: 0.35, clearcoatRoughness: 0.35 },
    r2: { name: 'walnut_panel', s: 1.2, d: 1.0, n: 0.45 } },
  frameWalnut: { set: 'walnut_veneer', s: 0.6, tint: '#5E3820', r: 0.35, d: 0.9, n: 0.4, phys: { clearcoat: 0.5, clearcoatRoughness: 0.25 },
    r2: { name: 'walnut_panel', s: 0.6, d: 0.9, n: 0.4 } },
  oak: { set: 'walnut_veneer', s: 1.8, tint: '#9C7A55', r: 0.55, d: 0.9, n: 0.5 },
  // Hall K vault (hall agent 2026-12-02): pale birch that goes honey in the warm light (was a flat mustard #B99A70),
  // + the real face: close-butted birch strips ~0.10 m running round the arc with hairline shadow joints (stripe mode 1)
  birch: { set: 'plywood', s: 0.5, tint: '#D9B68C', r: 0.55, d: 0.45, n: 0.4, stripe: [0.10, 0.006, 0.16, 1] },
  // tan saddle leather (redesign: cognac/caramel, waxed): Codex saddle scan, 0.4 m triplanar, a thin wax coat
  saddle: { set: 'cx_leather', s: 0.4, tint: '#9C6234', r: 0.42, d: 0.8, n: 1.0,
    phys: { sheen: 0.25, sheenRoughness: 0.5, sheenColor: '#E0A06A', clearcoat: 0.15, clearcoatRoughness: 0.45 } },
  tassel: { set: 'cx_leather', s: 0.12, tint: '#8E4E24', r: 0.48, d: 0.6, n: 0.8, phys: { sheen: 0.25, sheenRoughness: 0.5, sheenColor: '#D8955E' } },
  leatherRed: { set: 'cx_leather', s: 0.3, tint: '#B5381F', r: 0.36, d: 0.45, n: 0.7 },   // Hall K seats: red-orange glossy leather (refs 01, ref_hallK_end)
  boucle: { set: 'curly_teddy_natural', s: 0.22, tint: '#E6DDCD', r: 0.95, d: 0.7, n: 1.0, phys: { sheen: 0.6, sheenRoughness: 0.6, sheenColor: '#F2EADC' } },
  // redesign textiles: r2 Codex weaves when present, else the terlenka / knit scans tinted (albedo is tint x scan/mean)
  woolOchre: { set: 'cx_knit', s: 0.3, tint: '#A26F33', r: 0.95, d: 0.7, n: 1.0, phys: { sheen: 0.35, sheenRoughness: 0.7, sheenColor: '#D6AA74' },   // ref r1_4: caramel-ochre, not mustard
    r2: { name: 'wool_ochre', s: 0.3, d: 1.0, n: 0.9 } },
  cushionOrange: { set: 'terlenka', s: 0.2, tint: '#C9551C', r: 0.85, d: 0.7, n: 0.8, phys: { sheen: 0.5, sheenRoughness: 0.45, sheenColor: '#FFB27A' },
    r2: { name: 'cushion_orange', s: 0.2, d: 1.0, n: 0.8 } },
  cushionOchre: { set: 'terlenka', s: 0.2, tint: '#C08A2E', r: 0.85, d: 0.7, n: 0.8, phys: { sheen: 0.5, sheenRoughness: 0.45, sheenColor: '#F4D08C' },
    r2: { name: 'cushion_orange', s: 0.2, d: 0.9, n: 0.8 } },     // the orange weave, re-tinted ochre
  // mosaic floor BASE (honed cream stone). floor_mosaic.js draws the tesserae, grout, bands and rings procedurally on
  // top (colour + roughness replaced, normal ADDED, the base albedo kept at 15 % as grain). So the r2 tesserae field
  // stays faint here (d 0.5) and its grout relief almost off (n 0.12): at full strength its grout grid would sit
  // misaligned under the procedural one. Outside the floor mask this is what shows.
  mosaic: { set: 'trav9', s: 1.2, tint: '#E6D9C3', r: 0.45, d: 0.5, n: 0.25, r2: { name: 'mosaic_field', s: 0.6, d: 0.5, n: 0.12 } },
  linen: { set: 'terlenka', s: 0.27, tint: '#D5C9B4', r: 0.9, d: 0.6, n: 0.8, phys: { sheen: 0.3, sheenRoughness: 0.7, sheenColor: '#EFE6D6' } },
  knitOat: { set: 'cx_knit', s: 0.25, tint: '#C9B497', r: 0.95, d: 0.7, n: 1.0, phys: { sheen: 0.4, sheenRoughness: 0.7, sheenColor: '#E7DACA' } },
  terryWhite: { set: 'cx_terry', s: 0.2, tint: '#ECE7DE', r: 0.95, d: 0.4, n: 0.8, phys: { sheen: 0.4, sheenRoughness: 0.8, sheenColor: '#FFFFFF' } },
  terryGrey: { set: 'cx_terry', s: 0.2, tint: '#A49D93', r: 0.95, d: 0.4, n: 0.8 },
  wovenGrey: { set: 'cx_woven', s: 0.3, tint: '#9E968B', r: 0.9, d: 0.7, n: 1.0 },
  felt: { set: 'fabric30', s: 0.4, tint: '#6E665C', r: 0.95, d: 0.5, n: 0.8 },
  upholstery: { set: 'fabric30', s: 0.3, tint: '#CFC3AE', r: 0.92, d: 0.6, n: 0.9, phys: { sheen: 0.3, sheenRoughness: 0.7, sheenColor: '#EFE6D6' } },
  // Hall K gate carpet: red with orange-red stripes ACROSS the hall, ~0.28 m each (stripe mode 2, second colour = stripeCol)
  carpet: { set: 'carpet13', s: 1.0, tint: '#AE2A1D', r: 0.95, d: 0.6, n: 0.9, stripe: [0.56, 0.0, 0.0, 2], stripeCol: '#D24A26' },
  bronze: { nset: 'metal11', ns: 0.5, tint: '#B48C5A', r: 0.42, m: 1, n: 0.4, rv: 0.25 },
  bronzeDark: { nset: 'metal11', ns: 0.5, tint: '#8C6B45', r: 0.45,   // refs: warm bronze taps/hardware (read black)
    m: 1, n: 0.4, rv: 0.25 },
  brass: { nset: 'metal11', ns: 0.5, tint: '#B8945C', r: 0.25, m: 1, n: 0.35, rv: 0.25 },
  alu: { set: 'metal09', s: 0.6, tint: '#C8CACC', r: 0.3, m: 1, d: 0.5, n: 0.35, rv: 0.4 },        // brushed scan
  stainless: { set: 'metal09', s: 0.6, tint: '#D4D6D8', r: 0.22, m: 1, d: 0.4, n: 0.25, rv: 0.35 },
  steelDark: { set: 'metal09', s: 0.6, tint: '#3A3C3E', r: 0.4, m: 0.8, d: 0.4, n: 0.3, rv: 0.4 },
  // painted steel: the paint is the colour; the scan's chips/scratches drive the normal + roughness
  paintSteel: { nset: 'pmetal04', ns: 1.2, tint: '#E6E6E2', r: 0.42, m: 0, n: 0.2, rv: 0.35 },
  paintDark: { nset: 'pmetal04', ns: 1.2, tint: '#2B2D2F', r: 0.45, m: 0.1, n: 0.25, rv: 0.35 },
  weathered: { nset: 'pmetal04', ns: 1.0, tint: '#9A9C9E', r: 0.55, m: 0, n: 0.6, rv: 0.6 },  // airside: tint = the part's own paint
  sauna: { set: 'hinoki_planks', s: 1.89, tint: '#9C6B3F', r: 0.7, d: 0.7, n: 0.5 },
  stoneDark: { set: 'granite_tile', s: 2.3, tint: '#3D3935', r: 0.5, d: 0.8, n: 0.5 },
  basalt: { set: 'granite_tile', s: 1.2, tint: '#2E2C2A', r: 0.6, d: 0.6, n: 0.6 },
  // the Hall K walkway (M_stone_pale; M_pebble keeps stonePale): very pale grey polished stone, fine grain, glossy (was beige trav, swirly)
  stonePale: { set: 'trav3', s: 1.6, tint: '#CFC6B8', r: 0.5, d: 0.4, n: 0.5 },
  hallStone: { set: 'marble14', s: 0.8, tint: '#F3F2EE', r: 0.08, d: 0.25, n: 0.1, rv: 0.1 },   // glossy (a clearcoat cost ~15 ms on the floor-filling view: dropped)
  stoneRough: { set: 'trav3', nset: 'granite_tile', s: 1.0, ns: 0.8, tint: '#A8A096', r: 0.85, d: 0.5, n: 0.9 },
  concFloor: { set: 'marble14', s: 1.6, tint: '#C3BBAE', r: 0.2, d: 0.8, n: 0.3 },     // polished pale limestone walkway
  concrete: { set: 'concrete_floor_worn_001', s: 3.0, tint: '#A3A099', r: 0.9, d: 1.0, n: 0.6, stripe: [5.0, 0.025, 0.14, 3] },   // apron slabs 5 m (mode 3)
  concretePot: { set: 'concrete_floor_worn_001', s: 1.0, tint: '#B5AEA3', r: 0.85, d: 0.5, n: 0.5 },
  asphalt: { set: 'clean_asphalt', s: 3.0, tint: '#46484A', r: 0.9, d: 1.0, n: 0.6, stripe: [12.0, 0.0, 0.08, 3] },   // no joints, just patching + stains
  hermes: { set: 'leather_white', s: 0.3, tint: '#F37021', r: 0.5, d: 0.3, n: 0.5 },
  silkCarre: { set: 'terlenka', s: 0.08, tint: '#F1E6D2', r: 0.35, d: 0.15, n: 0.1, phys: { sheen: 0.5, sheenRoughness: 0.3, sheenColor: '#FFF4E2' } },
  // the Codex robe print, projected (Tripo robe / shop-window carrés have no clean 1:1 UVs); tint = the print's mean
  silkPrint: { set: 'carre_robe', nset: 'terlenka', s: 0.45, ns: 0.08, tint: '#E8DABF', r: 0.35, d: 1.0, n: 0.1, phys: { sheen: 0.5, sheenRoughness: 0.3, sheenColor: '#FFF4E2' } },
};
const BIND = {
  // stone
  M_travertine_floor: 'travFloor', M_clay_floor: 'travFloor', M_travertine_wall: 'travWall', M_travertine_counter: 'travCounter',
  M_hammam_stone: 'hammam', M_stone_dark: 'stoneDark', M_basalt: 'basalt', M_stone_pale: 'hallStone', M_stone_rough: 'stoneRough',
  M_pebble: 'stonePale',
  // plaster
  M_lime_plaster: 'lime', M_clay_wall: 'lime', M_clay_mass: 'lime', M_clay_plaster: 'lime', M_plaster_neutral: 'lime',
  M_clay_ceiling: 'limeCeil', M_tadelakt_sand: 'tadSand', M_tadelakt_umber: 'tadUmber',
  // wood
  M_walnut: 'walnut', M_clay_walnut: 'walnut', M_clay_joinery: 'walnut', M_walnut_panel: 'walnutPanel', M_frame_walnut: 'frameWalnut', M_birch_veneer: 'birch', M_conc_vault: 'birch',
  M_sauna_thermowood: 'sauna', M_dress_oak: 'oak',
  // soft
  M_leather_saddle: 'saddle', M_tassel_leather: 'tassel', M_wool_ochre: 'woolOchre', M_cushion_orange: 'cushionOrange',
  M_cushion_ochre: 'cushionOchre', M_mosaic_floor: 'mosaic', M_leather_red: 'leatherRed', M_conc_seat: 'leatherRed', M_boucle: 'boucle',
  M_linen: 'linen', M_linen_knit: 'knitOat', M_knit_oat: 'knitOat', M_terry_white: 'terryWhite', M_terry_grey: 'terryGrey',
  M_woven_grey: 'wovenGrey', M_felt: 'felt', M_carpet_red: 'carpet', M_conc_carpet: 'carpet', M_orange_textile: 'hermes',
  M_hermes_orange: 'hermes', M_silk_carre: 'silkPrint', M_silk_twilly: 'silkCarre',
  // metal
  M_bronze_brushed: 'bronze', M_clay_bronze: 'bronze', M_bronze_dark: 'bronzeDark', M_brass_satin: 'brass',
  M_alu_brushed: 'alu', M_alu_channel: 'alu', M_gse_alu: 'alu', M_stainless_satin: 'stainless', M_stainless_polished: 'stainless',
  M_alu_dark: 'steelDark', M_steel_black: 'steelDark', M_steel_painted_white: 'paintSteel', M_metal_white: 'paintSteel',
  M_steel_painted_dark: 'paintDark', M_far_mast: 'weathered', M_clay_furn: 'upholstery',
  // concourse + apron
  M_conc_stone: 'concFloor', M_concourse_floor: 'concFloor', M_ap_concrete: 'concrete', M_jb_concrete: 'concrete',
  M_conc_apron: 'concrete', M_ap_asphalt: 'asphalt', M_ap_taxiway: 'asphalt', M_concrete_pot: 'concretePot',
};
// plain PBR (no texture): [hex, roughness, metalness, extra]
const SOLID = {
  M_clay_dark: ['#2A2B2C', 0.5, 0], M_clay_plant: ['#55604A', 0.85, 0], M_clay_product: ['#BDB3A7', 0.4, 0],
  M_black_matte: ['#1A1A1A', 0.7, 0], M_plastic_black: ['#151515', 0.4, 0], M_rubber_black: ['#121212', 0.9, 0],
  M_silicone_black: ['#141414', 0.6, 0], M_cable_black: ['#111111', 0.5, 0], M_tin_black: ['#1C1C1C', 0.35, 0.6],
  M_steel_black: ['#1E1F20', 0.45, 0.8], M_steel_painted_dark: ['#2B2D2F', 0.5, 0.2], M_steel_painted_white: ['#E8E8E6', 0.45, 0.1],
  M_metal_white: ['#EDEDEB', 0.35, 0.2], M_alu_dark: ['#4A4C4E', 0.35, 1], M_ceramic_white: ['#EFEBE3', 0.25, 0],
  M_solid_surface: ['#EDE8E0', 0.3, 0], M_paper_white: ['#F2EFE8', 0.8, 0], M_paper_label: ['#EDE7DA', 0.75, 0],
  M_grout_travertine: ['#B9A78C', 0.8, 0], M_grout_grey: ['#8E8C88', 0.8, 0], M_soil: ['#3A2E25', 1.0, 0],
  M_bark: ['#6B5A48', 0.85, 0], M_stem: ['#4E5A3A', 0.8, 0], M_plant_stem: ['#4E5A3A', 0.8, 0],
  M_leaf_green: ['#4D6B3C', 0.6, 0], M_leaf_olive: ['#7A8A62', 0.65, 0], M_leaf_eucalyptus: ['#8FA393', 0.6, 0],
  M_leaf_broad: ['#3F5E36', 0.55, 0], M_plant_leaf: ['#4D6B3C', 0.6, 0], M_fern: ['#5A7A40', 0.65, 0],
  M_planter_dark: ['#7E6446', 0.35, 0.85], M_tea: ['#7A3E12', 0.05, 0], M_thread_dark: ['#2A241E', 0.9, 0],
  M_sign_navy: ['#1C2160', 0.4, 0], M_belt_navy: ['#1C2140', 0.6, 0], M_paint_ag_red: ['#B3261E', 0.45, 0],
  M_paint_brick: ['#8A4B3A', 0.8, 0], M_acrylic_white: ['#F4F2EE', 0.15, 0], M_acrylic_amber: ['#D28A2A', 0.15, 0],
  M_acrylic_yellow: ['#F5C800', 0.2, 0], M_ap_grass: ['#5E6B47', 0.95, 0], M_far_trees: ['#45503A', 0.95, 0],
  M_far_building: ['#B8B6B0', 0.7, 0], M_far_mast: ['#9EA2A5', 0.5, 0.6],
  M_conc_aircraft: ['#E9EBEC', 0.35, 0],
  // concourse dresser's untextured props (graybox.glb)
  M_dress_shell_graphite: ['#2C2F33', 0.30, 0], M_dress_shell_sage: ['#8F9784', 0.32, 0], M_dress_shell_ivory: ['#E4DED2', 0.28, 0],
  M_dress_nylon_black: ['#1D1E20', 0.80, 0], M_dress_nylon_navy: ['#232A3B', 0.80, 0], M_dress_pastry: ['#B9803F', 0.70, 0],
  M_dress_steel_dark: ['#2A2C2E', 0.40, 0.3],
  // sourced ground equipment (catering truck, tug, GPU) arrive with their own generic names
  M_Truck: ['#E6E7E5', 0.45, 0], M_Mirror: ['#BFC3C6', 0.1, 1], Material_24: ['#8D9194', 0.5, 0.3], material_0: ['#C9CBCC', 0.5, 0.2],
};
// plain physical (no texture): lacquer and thread are smooth at walking distance
const PHYS = {
  M_lacquer_orange: { color: '#E35A12', roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.0 },
  M_leather_stitch_line: { color: '#E9DCC0', roughness: 0.5, sheen: 0.6, sheenRoughness: 0.35, sheenColor: '#FFF6E6', envMapIntensity: 0.8 },
};
// printed fabric / art on their own UVs (kind 'uvtex', UVs kept through the merge): [r2 art name | null, fallback print]
const UVART = {
  M_silk_art_1: ['silk_art_1', 'carre_a'], M_silk_art_2: ['silk_art_2', 'carre_b'], M_silk_art_3: ['silk_art_3', 'carre_c'],
  M_cushion_carre: [null, 'carre_b'],
};
const GLASSY = {           // cheap glass: opacity + env reflection, never `transmission` (M1)
  M_glass_frame: ['#F4F7F7', 0.02, 0.08],   // carré frames (mod_spa_dress)
  // vitrine fronts + glass shelves (mod_merch rename): vitrine_look.js swaps in its own glass after the bind; this only
  // gives them the glass kind (sorted, never culled) and keeps them off the fallback list
  M_vitrine_glass: ['#F4F7F7', 0.02, 0.06], M_vitrine_shelf: ['#F2F5F3', 0.03, 0.15],
  M_glass: ['#F4F7F7', 0.02, 0.05], M_jb_glass: ['#DCE6E8', 0.06, 0.25], M_far_glass: ['#8FA0A8', 0.1, 0.85],
  M_glass_black: ['#141618', 0.06, 0.85], M_Glass: ['#1E2428', 0.06, 0.8], M_silicone_clear: ['#EEF2F0', 0.1, 0.2], M_src_window: ['#22282C', 0.08, 0.9],
  P_glass: ['#F6FAF8', 0.02, 0.22], P_glass_green: ['#2E8A5A', 0.03, 0.55], P_glass_orange: ['#F2782A', 0.05, 0.55],
  P_glass_pink: ['#F6CFC4', 0.03, 0.4], P_gel_green: ['#3E9E62', 0.05, 0.6],
  P_liq_edov: ['#4AA270', 0.02, 0.5], P_liq_grad: ['#F4E6C8', 0.02, 0.4], P_liq_h24: ['#DDEFA2', 0.02, 0.5], P_liq_terre: ['#F4A848', 0.02, 0.5],
};
// names we have looked at and are happy to keep with their glTF values (products, aircraft, ground equipment, sourced)
const KEEP_PREFIX = ['P_', 'M_dress_', 'M_merch_', 'M_mount_', 'M_ac_', 'M_gse_', 'M_jb_', 'M_src_', 'M_ap_paint_'];

// ------------------------------------------------------------------------------------------------ triplanar patch
const TRI_VERT_PARS = /* glsl */`
varying vec3 vTriP;
varying vec3 vTriN;
`;
const TRI_FRAG_PARS = /* glsl */`
varying vec3 vTriP;
varying vec3 vTriN;
uniform mat3 normalMatrix;
uniform sampler2D tAlb; uniform sampler2D tNor; uniform sampler2D tRgh;
uniform float uScale; uniform float uNScale; uniform vec3 uMean; uniform float uDetail;
uniform float uNStr; uniform float uRVar; uniform float uHasAlb;
uniform sampler2D tScr; uniform float uScrAmt;
uniform vec4 uStripe; uniform vec3 uStripeCol;
float g0h(vec2 i) { return fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453); }
float g0vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(g0h(i), g0h(i + vec2(1.0, 0.0)), f.x), mix(g0h(i + vec2(0.0, 1.0)), g0h(i + vec2(1.0, 1.0)), f.x), f.y); }   // period m, joint m, tone variation, mode (0 off, 1 strips, 2 two-tone)
vec3 triW(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
vec4 triTex(sampler2D t, vec3 p, vec3 w) {
  // walls, floors and ceilings face one axis: one fetch instead of three (blend only on curved / sloped faces)
  if (w.x > 0.97) return texture2D(t, p.zy);
  if (w.y > 0.97) return texture2D(t, p.xz);
  if (w.z > 0.97) return texture2D(t, p.xy);
  return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
}
`;
const STRIPE = /* glsl */`
if (uStripe.w > 2.5) {
  // mode 3 (apron, 2026-12-04, Kai: "outside a bit more texture/detail"): poured slabs on a plan grid of uStripe.x m,
  // each its own tone (uStripe.z), sawn joints uStripe.y m wide, plus big soft stains / tyre-worn patches that keep
  // the ground from reading as one flat sheet at 50-300 m. Joints fade out before they go sub-pixel (no shimmer).
  vec2 g = vTriP.xz / uStripe.x; vec2 sid = floor(g), sf = fract(g);
  vec2 fw2 = max(fwidth(g), vec2(1e-4)); float fwm = max(fw2.x, fw2.y);
  float h = g0h(sid + 3.7);
  diffuseColor.rgb *= 1.0 + (h - 0.5) * uStripe.z * (1.0 - smoothstep(0.6, 1.2, fwm));
  if (uStripe.y > 0.0) {
    vec2 jw = max(vec2(uStripe.y / uStripe.x), fw2);
    vec2 jj = smoothstep(vec2(0.0), jw, sf) * smoothstep(vec2(0.0), jw, 1.0 - sf);
    diffuseColor.rgb *= mix(1.0, mix(0.6, 1.0, jj.x * jj.y), 1.0 - smoothstep(0.12, 0.35, fwm));
  }
  float st = g0vn(vTriP.xz / 26.0) * 0.6 + g0vn(vTriP.xz / 7.5 + 11.0) * 0.4;
  diffuseColor.rgb *= mix(0.8, 1.1, smoothstep(0.15, 0.85, st));
} else if (uStripe.w > 0.5) {               // bands of constant plan-y (three z): across the hall
  // anti-aliased (Kai 2 Dec: "things in the distance flicker"): fw = stripe periods per pixel; the strip detail fades
  // out before it goes sub-pixel, and the carpet's two-tone wave is box-filtered over the pixel footprint
  float zc = vTriP.z / uStripe.x; float sid = floor(zc); float sf = fract(zc);
  float fw = max(fwidth(zc), 1e-4);
  if (uStripe.w < 1.5) {
    float fade = 1.0 - smoothstep(0.15, 0.45, fw);
    float h = fract(sin(sid * 12.9898 + 4.1) * 43758.5453);
    float h2 = fract(sin(sid * 78.233 + 1.7) * 23421.631);
    diffuseColor.rgb *= 1.0 + ((h - 0.5) * uStripe.z + vec3(0.02, 0.0, -0.02) * (h2 - 0.5)) * fade;
    float jw = max(uStripe.y / uStripe.x, fw);
    float j = smoothstep(0.0, jw, sf) * smoothstep(0.0, jw, 1.0 - sf);
    diffuseColor.rgb *= mix(1.0, mix(0.62, 1.0, j), fade);
  } else {
    // integral of step(0.5, fract(x)) = floor(x) * 0.5 + max(fract(x) - 0.5, 0.0)
    float a = zc - fw * 0.5, b = zc + fw * 0.5;
    float Fa = floor(a) * 0.5 + max(fract(a) - 0.5, 0.0), Fb = floor(b) * 0.5 + max(fract(b) - 0.5, 0.0);
    float t = clamp((Fb - Fa) / fw, 0.0, 1.0);
    diffuseColor.rgb *= mix(vec3(1.0), uStripeCol, t);
  }
}
`;
const ALBEDO = /* glsl */`
float triL = length(vTriN);
vec3 triN0 = triL > 1e-5 ? vTriN / triL : vec3(0.0, 1.0, 0.0);   // merged geometry can carry zero normals
vec3 triWt = triW(triN0);
if (uHasAlb > 0.5) {
  vec3 alb = triTex(tAlb, vTriP / uScale, triWt).rgb;
  diffuseColor.rgb *= clamp(mix(vec3(1.0), alb / max(uMean, vec3(1e-3)), uDetail), 0.0, 2.5);
}
`;
const ROUGH = /* glsl */`
float roughnessFactor = roughness;
{ float rr = triTex(tRgh, vTriP / uNScale, triWt).g;
  roughnessFactor = roughness + (rr - 0.5) * uRVar;
  // metals: a real scratch scan (ambientCG Scratches003) adds fine rough lines that catch the light
  if (uScrAmt > 0.0) roughnessFactor += triTex(tScr, vTriP / 0.45, triWt).r * uScrAmt;
  roughnessFactor = clamp(roughnessFactor, 0.04, 1.0); }
`;
const NORMAL = /* glsl */`
{
  vec3 p = vTriP / uNScale;
  vec3 n = triN0;
  vec3 tX = triWt.x > 0.03 ? texture2D(tNor, p.zy).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
  vec3 tY = triWt.y > 0.03 ? texture2D(tNor, p.xz).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
  vec3 tZ = triWt.z > 0.03 ? texture2D(tNor, p.xy).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
  tX.xy *= uNStr; tY.xy *= uNStr; tZ.xy *= uNStr;
  vec3 sg = sign(n);
  tX.x *= sg.x; tY.x *= sg.y; tZ.x *= -sg.z;
  tX = vec3(tX.xy + n.zy, abs(tX.z) * n.x);       // whiteout blend (Golus)
  tY = vec3(tY.xy + n.xz, abs(tY.z) * n.y);
  tZ = vec3(tZ.xy + n.xy, abs(tZ.z) * n.z);
  vec3 on = tX.zyx * triWt.x + tY.xzy * triWt.y + tZ.xyz * triWt.z;
  on = dot(on, on) > 1e-8 ? normalize(on) : triN0;
  if (any(isnan(on))) on = triN0;                   // one NaN pixel poisons the PMREM blur (whole env goes black)
  normal = normalize(normalMatrix * on) * faceDirection;
}
`;

function patchTriplanar(mat, U) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + TRI_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriP = position; vTriN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TRI_FRAG_PARS)
      .replace('#include <map_fragment>', ALBEDO + (U.uStripe && U.uStripe.value.w > 0.5 ? STRIPE : ''))
      .replace('#include <roughnessmap_fragment>', ROUGH)
      .replace('#include <normal_fragment_maps>', NORMAL);
  };
  // stripe code only in the materials that use it (a uniform branch in every triplanar shader cost ~3 ms on the M1)
  mat.customProgramCacheKey = () => 'g0tri' + (mat.isMeshPhysicalMaterial ? 'p' : 's') + (U.uStripe && U.uStripe.value.w > 0.5 ? 'st' : '');
}

// ------------------------------------------------------------------------------------------------ factory
const QS = new URLSearchParams(location.search);
// global normal / roughness-variation gain (Kai: "textures look flat"); tuning: ?nstr= ?rvar=
const NMUL = Number(QS.get('nstr')) || 2, RMUL = Number(QS.get('rvar')) || 1.5;

export function createMaterials(renderer) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texCache = new Map();
  const tex = (file, srgb) => {
    if (texCache.has(file)) return texCache.get(file);
    const t = loader.load(TEX + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texCache.set(file, t); return t;
  };
  const files = (set) => ({ d: `${set}_diff.jpg`, n: `${set}_nor.jpg`, r: `${set}_rough.jpg` });
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;

  const byKey = new Map(), byName = new Map(), fallback = new Set(), seen = new Set();
  // r2 Codex set: which textures exist (r2_manifest.json; {} until they land). No 404s: only listed files load.
  const r2 = fetch(TEX + 'r2_manifest.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const r2Used = new Set();

  function textured(key, tintOverride) {
    const ck = key + (tintOverride ? '|' + tintOverride.getHexString() : '');
    if (byKey.has(ck)) return byKey.get(ck);
    const p = T[key];
    const params = { name: 'g0_' + key, color: tintOverride ? tintOverride.clone() : new THREE.Color(p.tint), roughness: p.r, metalness: p.m || 0,
      side: THREE.DoubleSide, envMapIntensity: 1.0 };
    let mat;
    if (p.phys) {
      mat = new THREE.MeshPhysicalMaterial(params);
      for (const [k, v] of Object.entries(p.phys)) { if (k === 'sheenColor') mat.sheenColor = new THREE.Color(v); else if (k === 'glow') { mat.emissive = new THREE.Color(v[0]); mat.emissiveIntensity = v[1]; } else mat[k] = v; }
    } else mat = new THREE.MeshStandardMaterial(params);
    const ns = p.nset || p.set;
    const m = p.set ? MEAN[p.set].map(s2l) : [1, 1, 1];
    const U = {
      tAlb: { value: p.set ? tex(files(p.set).d, true) : white }, uHasAlb: { value: p.set ? 1 : 0 },
      tNor: { value: tex(files(ns).n, false) }, tRgh: { value: tex(files(ns).r, false) },
      uScale: { value: p.s || 1 }, uNScale: { value: p.ns || p.s || 1 }, uMean: { value: new THREE.Vector3(...m) },
      tScr: { value: tex('scratches03.jpg', false) }, uScrAmt: { value: p.scr ?? ((p.m || p.nset === 'pmetal04') ? 0.35 : 0) },
      uStripe: { value: new THREE.Vector4(...(p.stripe || [1, 0, 0, 0])) },
      uStripeCol: { value: p.stripeCol ? (() => { const a = new THREE.Color(p.stripeCol), b = new THREE.Color(p.tint); return new THREE.Vector3(a.r / b.r, a.g / b.g, a.b / b.b); })() : new THREE.Vector3(1, 1, 1) },
      uDetail: { value: p.d ?? 0.6 }, uNStr: { value: (p.n ?? 0.5) * NMUL }, uRVar: { value: (p.rv ?? 0.35) * RMUL },
    };
    patchTriplanar(mat, U);
    // non-enumerable: Material.clone() JSON-copies userData (baked.js clones), and textures in it would be serialised
    Object.defineProperty(mat.userData, 'g0', { value: { key, uniforms: U, r2: null }, enumerable: false });
    if (p.r2) r2.then((man) => {            // the Codex r2 set landed: swap the maps (uniforms only, no recompile)
      const e = man[p.r2.name]; if (!e) return;
      const f = 'r2_' + p.r2.name;
      U.tAlb.value = tex(f + '_diff.jpg', true); U.uHasAlb.value = 1; U.uMean.value.set(...e.mean.map(s2l));
      if (e.nor) U.tNor.value = tex(f + '_nor.jpg', false);
      if (e.rough) U.tRgh.value = tex(f + '_rough.jpg', false);
      U.uScale.value = U.uNScale.value = p.r2.s; U.uDetail.value = p.r2.d ?? 1.0;
      if (e.nor) U.uNStr.value = (p.r2.n ?? p.n ?? 0.5) * NMUL;
      mat.userData.g0.r2 = p.r2.name; r2Used.add(p.r2.name);
    });
    byKey.set(ck, mat); return mat;
  }

  function glassy(name, [hex, rough, opacity]) {
    // clear glass: faint body + a modest reflection. At envMapIntensity 1.3 every pane (two layers in the hall)
    // mirrored the bright sky and the hall read as fog.
    const clear = name === 'M_glass' || name === 'M_jb_glass';
    return new THREE.MeshPhysicalMaterial({ name, color: new THREE.Color(hex), roughness: rough, metalness: 0, transparent: true,
      opacity, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: clear ? 0.35 : 1.0, specularIntensity: clear ? 0.5 : 1, ior: 1.5 });
  }

  // returns { mat, kind }
  function resolve(src) {
    const n = (src.name || '').replace(/\.\d{3}$/, '');     // Blender duplicates (M_boucle.001 from the Tripo lib)
    if (byName.has(n)) return byName.get(n);
    let out;
    if (n.startsWith('M_emit') || n === 'M_cove_wash') {
      const c = (src.emissive ? src.emissive.clone() : new THREE.Color(1, 0.85, 0.7)).multiplyScalar(src.emissiveIntensity || 1);
      if (n === 'M_cove_wash') c.multiplyScalar(1.1);
      if (n === 'M_emit_downlight') c.multiplyScalar(3.0);
      if (n === 'M_emit_vitrine') c.multiplyScalar(0.3);     // the vitrine light strips: a glow, not a lightbox
      if (n === 'M_emit_shoplight') c.multiplyScalar(0.8);   // neighbour shops (bloom is off in look=bright)
      if (n === 'M_emit_shopsign') c.multiplyScalar(1.1);    // the lit fascia words (hall agent 2026-12-02)
      if (n === 'M_emit_shopceil') c.multiplyScalar(0.85);   // luminous shop ceilings (lit glass fronts, 2 Dec)
      // the hall's end walls stand for 300 m more of Hall K in daylight: a bright haze, NOT a light source
      // (at 6x it was a burnt-out white disc at both ends of the tube that bloomed over everything)
      if (n === 'M_emit_day') c.setRGB(0.62, 0.66, 0.70);
      if (n === 'M_emit_dayfar') c.setRGB(0.46, 0.47, 0.48);   // far Hall K light bands: dimmer = less crawl (hall agent)
      out = { mat: new THREE.MeshBasicMaterial({ name: n, color: c, side: THREE.DoubleSide }), kind: 'emit' };
    } else if (n === 'M_opal_acrylic' || n === 'M_opal_glass') {
      out = { mat: new THREE.MeshBasicMaterial({ name: n, color: new THREE.Color(1.6, 1.32, 1.0), side: THREE.DoubleSide }), kind: 'emit' };
    } else if (/^M_silk_carre_[abc]$/.test(n)) {
      // printed carrés from mod_spa_dress: one square print on 1:1 UVs (kept through the merge as kind 'uvtex')
      const file = { a: 'carre_a', b: 'carre_b', c: 'carre_c' }[n.slice(-1)] + '_diff.jpg';
      const map = tex(file, true); map.flipY = false; map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
      out = { mat: new THREE.MeshPhysicalMaterial({ name: n, map, roughness: 0.35, sheen: 0.6, sheenRoughness: 0.35,
        sheenColor: new THREE.Color(0xfff4e2), side: THREE.DoubleSide, envMapIntensity: 0.8 }), kind: 'uvtex' };
    } else if (UVART[n]) {
      // silk artworks + carré cushion: the print on the mesh's own UVs; the r2 art replaces the fallback print when it lands
      const [art, fb] = UVART[n];
      const uvMap = (file) => { const t = tex(file, true); t.flipY = false; return t; };
      const art1 = n.startsWith('M_silk_art');
      const mat = new THREE.MeshPhysicalMaterial({ name: n, map: uvMap(fb + '_diff.jpg'), roughness: art1 ? 0.42 : 0.6,
        sheen: art1 ? 0.35 : 0.5, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xfff2de), side: THREE.DoubleSide,
        envMapIntensity: art1 ? 0.55 : 0.6 });
      if (art) r2.then((man) => { if (man[art]) { mat.map = uvMap('r2_' + art + '_diff.jpg'); r2Used.add(art); } });
      out = { mat, kind: 'uvtex' };
    } else if (PHYS[n]) {
      const q = { ...PHYS[n] };
      for (const k of ['color', 'sheenColor']) if (q[k]) q[k] = new THREE.Color(q[k]);
      out = { mat: new THREE.MeshPhysicalMaterial({ name: n, metalness: 0, side: THREE.DoubleSide, ...q }), kind: 'static' };
    } else if (GLASSY[n]) {
      out = { mat: glassy(n, GLASSY[n]), kind: 'glass' };
    } else if (n === 'M_glass_frosted') {
      out = { mat: new THREE.MeshStandardMaterial({ name: n, color: 0xe4e8e6, roughness: 0.55, metalness: 0, transparent: true,
        opacity: 0.82, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.6 }), kind: 'glass' };
    } else if (n === 'M_curtain' || n === 'M_silk_sheer' || n === 'M_linen_sheer') {
      out = { mat: new THREE.MeshPhysicalMaterial({ name: n, color: 0xf3e9da, roughness: 0.6, transparent: true, opacity: n === 'M_linen_sheer' ? 0.6 : 0.45,
        depthWrite: false, side: THREE.DoubleSide, emissive: 0x3a3024, sheen: 0.5, sheenColor: new THREE.Color(0xfff4e2), sheenRoughness: 0.4 }),
        kind: 'curtain' };
    } else if (n === 'M_mirror') {
      out = { mat: new THREE.MeshStandardMaterial({ name: n, color: 0xe6e6e6, metalness: 1, roughness: 0.03, envMapIntensity: 1.0 }), kind: 'mirror' };
    } else if (BIND[n]) {
      out = { mat: textured(BIND[n]), kind: 'static' };
    } else if (/^M_(gse_|jb_(steel|roof|floor|bellows))/.test(n) && src.color) {
      // airside equipment and jet bridges: their own paint colour over a weathered painted-metal scan
      out = { mat: textured('weathered', src.color), kind: 'static' };
    } else if (SOLID[n]) {
      const [hex, r, m] = SOLID[n];
      out = { mat: new THREE.MeshStandardMaterial({ name: n, color: new THREE.Color(hex), roughness: r, metalness: m,
        side: THREE.DoubleSide, envMapIntensity: 1.0 }), kind: 'static' };
    } else {
      // keep the glTF (Principled) values: products, aircraft, ground equipment, sourced models, and unknowns
      const mat = src.clone(); mat.side = THREE.DoubleSide; mat.envMapIntensity = mat.metalness > 0.5 ? 1.0 : 0.6;
      if (mat.transparent || mat.opacity < 1) { mat.depthWrite = false; out = { mat, kind: 'glass' }; }
      else out = { mat, kind: 'static' };
      if (!KEEP_PREFIX.some((p) => n.startsWith(p))) fallback.add(n || '(unnamed)');
    }
    byName.set(n, out); return out;
  }

  return {
    bind(mesh) {
      const src = mesh.material;
      if (Array.isArray(src)) { console.warn('[materials] multi-material mesh', mesh.name); return 'static'; }
      seen.add(src.name);
      const { mat, kind } = resolve(src);
      mesh.material = mat;
      if (kind === 'glass') mesh.renderOrder = 2;
      if (kind === 'curtain') mesh.renderOrder = 3;
      return kind;
    },
    report() {
      const fb = [...fallback].sort();
      if (fb.length) console.warn(`[materials] ${fb.length} material name(s) on glTF fallback values:`, fb.join(', '));
      return { names: seen.size, fallback: fb, textures: texCache.size, get r2() { return [...r2Used]; } };
    },
  };
}
