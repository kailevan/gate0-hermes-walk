// preset.js: whole-look presets (Kai 2026-12-02: "doesn't look good, flat, dark, the hall light is gone").
// ?look=morning | bright | bake  (default: morning). A preset only fills in URL params that aren't given,
// so any single dial can still be overridden on top. main.js and lighting.js both read THIS Q.
export const LOOKS = {
  // exactly what Kai picked this morning (light=live&hwarm=0.73&hstr=0.97&hlamp=0.4&hexp=0.76, AgX, bloom, sun with
  // shadows, the original fills and grade), plus only the fixes he asked for since (cove-lit ceiling, even lounge walls)
  morning: { light: 'live', tm: 'agx', bloom: '1', bloomres: '1', sunshadow: '1', sun: '3.2', hallfill: '0.18', expo_c: '0.8',
    hemi: '0.3', hemisky: 'ffe9d2', hemignd: '6a5440', capwarm: 'ffc48a', lights: '2', hlamp: '0.4', hexp: '0.9',   // 0.76 + the sun's share: the sun no longer leaks through the spa walls (that was the uneven lounge)
   
    hwarm: '0.73', hstr: '0.97', gcon: '0.15', gsat: '1.05', gvig: '0', ggold: '0', gamb: '1', wbh: '1,1,1', gconh: '0', gvigh: '0', ggoldh: '0' },
  // this afternoon's bright, even version (Neutral tone mapping, no bloom, no sun stripes)
  bright: { light: 'live', tm: 'neutral' },
  // the Cycles bake (real bounce light + soft contact shadows) with Neutral tone mapping, a brighter lightmap, the
  // hall like 'morning' but without the haze
  bake: { light: 'baked', tm: 'neutral', lmgain: '1.35', lmgains: 'TRT_N:3,TRT_S:3,WET_N:1.6,WET_S:1.6', sun: '2.2', sunshadow: '1', hallfill: '0.4', expo_c: '0.9',
    hwarm: '0.4', gcon: '0.08', gvig: '0' },
};
export const Q = new URLSearchParams(location.search);
export const LOOK = LOOKS[Q.get('look')] ? Q.get('look') : 'bright';   // Kai 2026-12-02 picked bright
for (const [k, v] of Object.entries(LOOKS[LOOK])) if (!Q.has(k)) Q.set(k, v);
