// looks.js: post-material "look" passes, applied once after every glb is in the scene.
// Owners (redesign workflow, 2026-12-02): floor_mosaic.js = floors agent, vitrine_look.js = vitrines agent.
// Each pass must be safe to call when the baked lightmaps are on or off, and must CHAIN any existing
// onBeforeCompile (triplanar / lightmap) instead of replacing it.
import { applyFloorMosaic } from './floor_mosaic.js';
import { applyVitrineLook } from './vitrine_look.js';
import { applyCoveGlow } from './cove_glow.js';

export async function applyLooks(ctx) {
  for (const [name, fn] of [['floor_mosaic', applyFloorMosaic], ['vitrine_look', applyVitrineLook], ['cove_glow', applyCoveGlow]]) {
    if (ctx.Q && ctx.Q.has('no_' + name)) continue;          // ?no_floor_mosaic / ?no_vitrine_look to compare
    try { await fn(ctx); } catch (e) { console.warn('[looks] ' + name + ' failed', e); }
  }
}
