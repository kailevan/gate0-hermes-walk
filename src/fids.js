// fids.js: the CDG departures boards (FIDS) and gate screens as canvas textures.
// Owner: AIRPORT TRACK (spec/AIRPORT.md §6). Reproduces the 2022 Paris Aéroport board language
// (research/concourse/07, 08): navy header with italic "Départs / Departures", alternating mid-blue / navy rows,
// white text, yellow gate column, light-blue "Boarding", live clock. No Paris Aéroport logo: a plain tower glyph.
//
//   import { attachFids, createScreen } from './fids.js';
//   const fids = attachFids(gltf.scene);     // BEFORE mergeStatic; marks screens userData.kind = 'screen'
//   ... each frame: fids.update(performance.now());
//
// Screen kinds (Blender mesh custom prop g0_screen): 'fids' (9:16 portrait), 'fids_land' (16:9 three columns),
// 'gate' (16:9 gate-desk screen), 'gate_oval' (16:9 inset in the oval gate sign).
// URL: ?fidsclock=16:24 runs the board clock from 16:24 (default: the real local time). Flight times are always
// laid out around "now", so the board is plausible whatever time Kai presents at.

import * as THREE from 'three';

// ---------------------------------------------------------------------------------------------- palette & type
const C = {
  header: '#1C2160', colhead: '#141A52', rowA: '#1E78E0', rowB: '#1B2A6B', rule: '#E8ECF6',
  white: '#FFFFFF', yellow: '#F5C800', board: '#9FD0FF', red: '#FF3B30', dim: '#C9D6F2',
};
const FAMILY = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';
const FONT_FILES = [
  ['500', 'normal', 'BarlowSemiCondensed-Medium.ttf'], ['500', 'italic', 'BarlowSemiCondensed-MediumItalic.ttf'],
  ['600', 'normal', 'BarlowSemiCondensed-SemiBold.ttf'], ['600', 'italic', 'BarlowSemiCondensed-SemiBoldItalic.ttf'],
  ['700', 'normal', 'BarlowSemiCondensed-Bold.ttf'],
];
const FONT_BASE = new URL('../assets/fonts/', import.meta.url).href;
let fontsReady = null;
export function loadFidsFonts() {
  if (fontsReady) return fontsReady;
  fontsReady = Promise.all(FONT_FILES.map(([weight, style, file]) => {
    const f = new FontFace('Barlow Semi Condensed', `url(${FONT_BASE}${file})`, { weight, style });
    return f.load().then((ff) => { document.fonts.add(ff); }).catch(() => {});
  }));
  return fontsReady;
}

// ---------------------------------------------------------------------------------------------- flights
// Real destinations served from CDG 2E (Air France long-haul + SkyTeam partners that use 2E). Flight numbers are
// invented. dt = minutes after "now" (rounded to 5 min). Codeshare = second line.
const OUR_GATE = 'K47';
const FLIGHTS = [
  { dt: -10, dest: 'Montréal', fr: 'Montréal', f: ['AF 348', 'DL 8580'], gate: 'K43', st: 'gone' },
  { dt: -5, dest: 'São Paulo', fr: 'São Paulo', f: ['AF 456'], gate: 'L33', st: 'closed' },
  { dt: 0, dest: 'Seoul Incheon', fr: 'Séoul Incheon', f: ['KE 902', 'AF 5094'], gate: 'K51', st: 'closed' },
  { dt: 10, dest: 'New York JFK', fr: 'New York JFK', f: ['AF 006', 'DL 8656'], gate: 'K45', st: 'last' },
  { dt: 20, dest: 'Singapore', fr: 'Singapour', f: ['AF 256', 'KL 2256'], gate: 'L37', st: 'boarding' },
  { dt: 25, dest: 'Tokyo Haneda', fr: 'Tokyo Haneda', f: ['AF 276', 'JL 5052'], gate: OUR_GATE, st: 'boarding', ours: true },
  { dt: 30, dest: 'Atlanta', fr: 'Atlanta', f: ['DL 85', 'AF 3605'], gate: 'K39', st: 'boarding' },
  { dt: 35, dest: 'Mexico City', fr: 'Mexico', f: ['AM 6', 'AF 3830'], gate: 'K53', st: 'ontime' },
  { dt: 40, dest: 'Shanghai Pudong', fr: 'Shanghai Pudong', f: ['MU 554', 'AF 4400'], gate: 'L41', st: 'ontime' },
  { dt: 45, dest: 'Johannesburg', fr: 'Johannesburg', f: ['AF 990'], gate: 'K49', st: 'ontime' },
  { dt: 50, dest: 'Los Angeles', fr: 'Los Angeles', f: ['AF 066', 'DL 8622'], gate: 'L45', st: 'ontime' },
  { dt: 55, dest: 'Abidjan', fr: 'Abidjan', f: ['AF 702'], gate: 'K35', st: 'delayed', exp: 85 },
  { dt: 60, dest: 'Hanoi', fr: 'Hanoï', f: ['VN 18', 'AF 4114'], gate: 'M27', st: 'ontime' },
  { dt: 65, dest: 'Toronto', fr: 'Toronto', f: ['AF 356', 'KL 2356'], gate: 'K41', st: 'ontime' },
  { dt: 70, dest: 'Bangkok', fr: 'Bangkok', f: ['AF 166'], gate: 'M31', st: 'ontime' },
  { dt: 75, dest: 'Dakar', fr: 'Dakar', f: ['AF 718'], gate: 'K37', st: 'cancelled' },
  { dt: 80, dest: 'Boston', fr: 'Boston', f: ['AF 334', 'DL 8510'], gate: 'L35', st: 'ontime' },
  { dt: 85, dest: 'Mumbai', fr: 'Mumbai', f: ['AF 218', 'KL 2218'], gate: 'M35', st: 'ontime' },
  { dt: 90, dest: 'Nairobi', fr: 'Nairobi', f: ['KQ 113', 'AF 4180'], gate: 'K33', st: 'ontime' },
  { dt: 95, dest: 'Washington Dulles', fr: 'Washington Dulles', f: ['AF 054', 'DL 8691'], gate: 'L39', st: 'ontime' },
  { dt: 100, dest: 'Osaka Kansai', fr: 'Osaka Kansai', f: ['AF 292'], gate: 'M29', st: 'ontime' },
  { dt: 105, dest: 'Rio de Janeiro', fr: 'Rio de Janeiro', f: ['AF 442'], gate: 'K55', st: 'ontime' },
  { dt: 110, dest: 'Chicago', fr: 'Chicago', f: ['AF 136', 'DL 8530'], gate: 'L43', st: 'ontime' },
  { dt: 115, dest: 'Bogotá', fr: 'Bogota', f: ['AF 422'], gate: 'K36', st: 'ontime' },
  { dt: 120, dest: 'Ho Chi Minh City', fr: 'Hô Chi Minh-Ville', f: ['VN 12', 'AF 4116'], gate: 'M33', st: 'ontime' },
  { dt: 125, dest: 'Cancún', fr: 'Cancun', f: ['AF 090'], gate: 'K42', st: 'ontime' },
  { dt: 130, dest: 'Miami', fr: 'Miami', f: ['AF 094', 'DL 8546'], gate: 'L31', st: 'ontime' },
  { dt: 135, dest: 'Douala', fr: 'Douala', f: ['AF 900'], gate: 'K38', st: 'ontime' },
  { dt: 140, dest: 'Beijing Daxing', fr: 'Pékin Daxing', f: ['AF 128', 'MU 8662'], gate: 'M37', st: 'ontime' },
  { dt: 145, dest: 'Lagos', fr: 'Lagos', f: ['AF 148'], gate: 'K34', st: 'ontime' },
  { dt: 150, dest: 'San Francisco', fr: 'San Francisco', f: ['AF 084', 'DL 8476'], gate: 'L47', st: 'ontime' },
  { dt: 155, dest: 'Pointe-à-Pitre', fr: 'Pointe-à-Pitre', f: ['AF 792'], gate: 'K40', st: 'ontime' },
];
const STATUS = {
  ontime: { fr: "À l'heure", en: 'On time', col: C.white },
  boarding: { fr: 'Embarquement', en: 'Boarding', col: C.board },
  last: { fr: 'Dernier appel', en: 'Last call', col: C.board, blink: true },
  closed: { fr: 'Clôturé', en: 'Gate closed', col: C.dim },
  gone: { fr: 'Parti', en: 'Departed', col: C.dim },
  delayed: { fr: 'Retardé', en: 'Expected', col: C.yellow },
  cancelled: { fr: 'Annulé', en: 'Cancelled', col: C.red },
};

// ---------------------------------------------------------------------------------------------- clock
function clockStart() {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fidsclock') : null;
  if (!q) return () => new Date();
  const [h, m] = q.split(':').map(Number);
  const t0 = new Date(); t0.setHours(h || 0, m || 0, 0, 0);
  const wall0 = Date.now();
  return () => new Date(t0.getTime() + (Date.now() - wall0));
}
const now = clockStart();
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function flightsAt(d) {
  const base = new Date(d); base.setSeconds(0, 0); base.setMinutes(Math.floor(base.getMinutes() / 5) * 5);
  return FLIGHTS.map((f) => {
    const t = new Date(base.getTime() + f.dt * 60000);
    const exp = f.exp != null ? hhmm(new Date(base.getTime() + f.exp * 60000)) : null;
    return { ...f, time: hhmm(t), exp };
  });
}

// ---------------------------------------------------------------------------------------------- drawing helpers
function font(ctx, px, weight = 500, italic = false) { ctx.font = `${italic ? 'italic ' : ''}${weight} ${px}px ${FAMILY}`; }
function text(ctx, s, x, y, col, align = 'left') { ctx.fillStyle = col; ctx.textAlign = align; ctx.fillText(s, x, y); }
function fit(ctx, s, maxW) {                // shrink-to-fit by horizontal squeeze (boards condense long names)
  const w = ctx.measureText(s).width; return w > maxW ? maxW / w : 1;
}
function textFit(ctx, s, x, y, maxW, col, align = 'left') {
  const k = fit(ctx, s, maxW);
  if (k === 1) return text(ctx, s, x, y, col, align);
  ctx.save(); ctx.translate(x, y); ctx.scale(k, 1); text(ctx, s, 0, 0, col, align); ctx.restore();
}
// a plain Eiffel-tower glyph (not the Paris Aéroport mark): two curved legs, arch, platforms, spire
function tower(ctx, cx, top, h, col) {
  const w = h * 0.42;
  ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, top + h);
  ctx.quadraticCurveTo(cx - w * 0.16, top + h * 0.55, cx - w * 0.05, top + h * 0.12);
  ctx.lineTo(cx + w * 0.05, top + h * 0.12);
  ctx.quadraticCurveTo(cx + w * 0.16, top + h * 0.55, cx + w / 2, top + h);
  ctx.lineTo(cx + w * 0.30, top + h);
  ctx.quadraticCurveTo(cx, top + h * 0.72, cx - w * 0.30, top + h);
  ctx.closePath(); ctx.fill();
  ctx.lineWidth = Math.max(1, h * 0.018);
  ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, top + h * 0.14); ctx.stroke();
  ctx.fillRect(cx - w * 0.26, top + h * 0.62, w * 0.52, h * 0.035);
  ctx.fillRect(cx - w * 0.14, top + h * 0.38, w * 0.28, h * 0.028);
  ctx.restore();
}
function headerBar(ctx, W, H, d, title = true) {
  ctx.fillStyle = C.header; ctx.fillRect(0, 0, W, H);
  tower(ctx, H * 0.62, H * 0.14, H * 0.72, C.white);
  font(ctx, H * 0.36, 600, true);
  const clock = `${hhmm(d)}:${pad(d.getSeconds())}`, cw = ctx.measureText('00:00:00').width;
  text(ctx, clock, W - H * 0.3, H * 0.64, C.white, 'right');
  if (title) {                                  // "Départs   Departures" centred in the space between glyph and clock
    const left = H * 1.25, right = W - H * 0.3 - cw - H * 0.3;
    let px = H * 0.5; font(ctx, px, 600, true);
    const gap = () => px * 1.1, w = () => ctx.measureText('Départs').width + ctx.measureText('Departures').width + gap();
    while (w() > right - left && px > 10) { px -= 1; font(ctx, px, 600, true); }
    const x0 = (left + right) / 2 - w() / 2;
    text(ctx, 'Départs', x0, H * 0.68, C.white);
    text(ctx, 'Departures', x0 + ctx.measureText('Départs').width + gap(), H * 0.68, C.white);
  }
  ctx.fillStyle = C.rule; ctx.fillRect(0, H - 3, W, 3);
}

// ---------------------------------------------------------------------------------------------- board layouts
// portrait 1080 × 1920 (55" portrait screens on the FIDS pylon)
function drawPortrait(ctx, W, Hc, d, page, reveal, blinkOn) {
  const HEAD = Math.round(Hc * 0.078), COLH = Math.round(Hc * 0.05), ROWS = 16;
  const RH = (Hc - HEAD - COLH) / ROWS;
  headerBar(ctx, W, HEAD, d);
  // column headers: bilingual, two lines, italic (ref 08); the gate column in yellow (ref 07's terminal column)
  ctx.fillStyle = C.colhead; ctx.fillRect(0, HEAD, W, COLH);
  const X = { time: W * 0.035, dest: W * 0.17, flt: W * 0.555, gate: W * 0.715, rem: W * 0.80 };
  font(ctx, COLH * 0.36, 500, true);
  const hy1 = HEAD + COLH * 0.44, hy2 = HEAD + COLH * 0.84;
  for (const [k, a, b, col] of [['time', 'Heure', 'Time', C.white], ['dest', 'Destination', 'Destination', C.white],
    ['flt', 'Vol', 'Flight', C.white], ['gate', 'Porte', 'Gate', C.yellow], ['rem', 'Remarques', 'Remarks', C.white]]) {
    text(ctx, a, X[k], hy1, col); text(ctx, b, X[k], hy2, col);
  }
  const fl = flightsAt(d), start = page * ROWS;
  for (let i = 0; i < ROWS; i++) {
    const y0 = HEAD + COLH + i * RH;
    ctx.fillStyle = i % 2 ? C.rowB : C.rowA; ctx.fillRect(0, y0, W, RH);
    const r = reveal(i); if (r <= 0) continue;
    const f = fl[(start + i) % fl.length];
    ctx.save();
    ctx.beginPath(); ctx.rect(0, y0, W, RH); ctx.clip();
    ctx.translate(0, y0 + RH / 2); ctx.scale(1, r); ctx.translate(0, -(y0 + RH / 2));
    const two = f.f.length > 1, yA = y0 + RH * (two ? 0.47 : 0.64), yB = y0 + RH * 0.86;
    font(ctx, RH * 0.40, 600); text(ctx, f.time, X.time, y0 + RH * 0.64, C.white);
    font(ctx, RH * 0.42, 500); textFit(ctx, f.dest, X.dest, y0 + RH * 0.64, W * 0.37, C.white);
    font(ctx, RH * (two ? 0.31 : 0.38), 500); text(ctx, f.f[0], X.flt, yA, C.white);
    if (two) text(ctx, f.f[1], X.flt, yB, C.white);
    font(ctx, RH * 0.42, 600); text(ctx, f.gate, X.gate, y0 + RH * 0.64, C.yellow);
    const s = STATUS[f.st];
    if (!(s.blink && !blinkOn) && !(f.ours && !blinkOn)) {
      font(ctx, RH * 0.30, 500, f.st === 'boarding' || f.st === 'last');
      const en = f.st === 'delayed' ? `${s.en} ${f.exp}` : s.en;
      text(ctx, s.fr, X.rem, y0 + RH * 0.45, s.col); text(ctx, en, X.rem, y0 + RH * 0.82, s.col);
    }
    ctx.restore();
  }
}

// landscape 1920 × 1080: three columns of flights (ref 07 without the advert panel)
function drawLandscape(ctx, W, Hc, d, page, reveal, blinkOn) {
  const HEAD = Math.round(Hc * 0.1), COLH = Math.round(Hc * 0.05), ROWS = 19, COLS = 3;
  const RH = (Hc - HEAD - COLH) / ROWS, CW = W / COLS;
  headerBar(ctx, W, HEAD, d);
  ctx.fillStyle = C.colhead; ctx.fillRect(0, HEAD, W, COLH);
  const fl = flightsAt(d);
  for (let c = 0; c < COLS; c++) {
    const x0 = c * CW, X = { time: x0 + CW * 0.03, dest: x0 + CW * 0.15, flt: x0 + CW * 0.50, gate: x0 + CW * 0.70, rem: x0 + CW * 0.80 };
    font(ctx, COLH * 0.5, 600, true);
    for (const [k, s, col] of [['dest', 'Destination', C.white], ['flt', 'Flight', C.white], ['gate', 'Gate', C.yellow]]) text(ctx, s, X[k], HEAD + COLH * 0.72, col);
    for (let i = 0; i < ROWS; i++) {
      const y0 = HEAD + COLH + i * RH;
      ctx.fillStyle = i % 2 ? C.rowB : C.rowA; ctx.fillRect(x0, y0, CW, RH);
      const r = reveal(c * ROWS + i); if (r <= 0) continue;
      const f = fl[(page * COLS * ROWS + c * ROWS + i) % fl.length];
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, CW, RH); ctx.clip();
      ctx.translate(0, y0 + RH / 2); ctx.scale(1, r); ctx.translate(0, -(y0 + RH / 2));
      const y = y0 + RH * 0.7;
      font(ctx, RH * 0.55, 600, true); text(ctx, f.time, X.time, y, C.white);
      font(ctx, RH * 0.55, 500, true); textFit(ctx, f.dest, X.dest, y, CW * 0.33, C.white);
      font(ctx, RH * 0.5, 500, true); textFit(ctx, f.f.join('  '), X.flt, y, CW * 0.175, C.white);
      font(ctx, RH * 0.55, 600, true); text(ctx, f.gate, X.gate, y, C.yellow);
      const s = STATUS[f.st];
      if (!(s.blink && !blinkOn) && !(f.ours && !blinkOn)) { font(ctx, RH * 0.48, 500, true); textFit(ctx, f.st === 'delayed' ? `${s.en} ${f.exp}` : s.en, X.rem, y, CW * 0.19, s.col); }
      ctx.restore();
    }
    if (c) { ctx.fillStyle = C.rule; ctx.fillRect(x0 - 2, HEAD, 3, Hc - HEAD); }
  }
}

// gate-desk screen 1920 × 1080: K47, the flight, boarding status (same visual language)
function drawGate(ctx, W, Hc, d, blinkOn, compact = false) {
  const f = flightsAt(d).find((x) => x.ours);
  ctx.fillStyle = C.rowB; ctx.fillRect(0, 0, W, Hc);
  const HEAD = Hc * 0.16;
  ctx.fillStyle = C.header; ctx.fillRect(0, 0, W, HEAD);
  tower(ctx, HEAD * 0.62, HEAD * 0.14, HEAD * 0.72, C.white);
  font(ctx, HEAD * 0.5, 600, true); text(ctx, 'Porte  Gate', HEAD * 1.3, HEAD * 0.68, C.yellow);
  font(ctx, HEAD * 0.42, 600, true); text(ctx, `${hhmm(d)}:${pad(d.getSeconds())}`, W - HEAD * 0.3, HEAD * 0.66, C.white, 'right');
  ctx.fillStyle = C.rule; ctx.fillRect(0, HEAD - 3, W, 3);
  // left: the big gate code, right: the flight
  ctx.fillStyle = C.rowA; ctx.fillRect(0, HEAD, W * 0.36, Hc - HEAD);
  font(ctx, Hc * (compact ? 0.38 : 0.36), 700); text(ctx, OUR_GATE, W * 0.18, HEAD + (Hc - HEAD) * 0.64, C.white, 'center');
  const x = W * 0.40;
  font(ctx, Hc * 0.11, 600); text(ctx, f.dest, x, HEAD + Hc * 0.15, C.white);
  font(ctx, Hc * 0.065, 500, true); text(ctx, f.fr !== f.dest ? f.fr : 'Japon · Japan', x, HEAD + Hc * 0.25, C.dim);
  font(ctx, Hc * 0.075, 500); text(ctx, f.f.join('   '), x, HEAD + Hc * 0.40, C.white);
  font(ctx, Hc * 0.06, 500, true); text(ctx, 'Départ  Departure', x, HEAD + Hc * 0.54, C.yellow);
  font(ctx, Hc * 0.11, 600); text(ctx, f.time, x, HEAD + Hc * 0.67, C.white);
  if (blinkOn) { font(ctx, Hc * 0.085, 600, true); text(ctx, 'Embarquement  Boarding', x, HEAD + Hc * 0.80, C.board); }
}

// ---------------------------------------------------------------------------------------------- screen objects
const SIZES = { fids: [1080, 1920], fids_land: [1920, 1080], gate: [1920, 1080], gate_oval: [1280, 720] };
const PAGE_MS = 8000, ROW_MS = 38, ROW_FLIP = 180;

export function createScreen(kind = 'fids', opts = {}) {
  const [W, H] = opts.size || SIZES[kind] || SIZES.fids;
  const canvas = opts.canvas || document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = typeof THREE !== 'undefined' && !opts.noTexture ? new THREE.CanvasTexture(canvas) : null;
  if (texture) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;                       // glTF UV convention (top-left origin)
    texture.anisotropy = opts.anisotropy || 8;
    texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  const phase = opts.phase || 0;                  // offset the paging of side-by-side boards
  let lastKey = '', page = 0, pageT0 = performance.now() + phase;
  const pages = kind === 'fids' ? 2 : kind === 'fids_land' ? 1 : 1;

  function draw(t, staticFrame = false) {
    const d = now();
    const blinkOn = staticFrame || (Math.floor(t / 600) % 2 === 0);
    let since = t - pageT0;
    if (!staticFrame && pages > 1 && since > PAGE_MS) { page = (page + 1) % pages; pageT0 = t; since = 0; }
    const reveal = (i) => {
      if (staticFrame) return 1;
      const s = (since - i * ROW_MS) / ROW_FLIP; return s >= 1 ? 1 : s <= 0 ? 0 : 0.5 - 0.5 * Math.cos(Math.PI * s);
    };
    const animating = !staticFrame && since < ROW_MS * 60 + ROW_FLIP;
    const key = `${d.getSeconds()}|${blinkOn}|${page}`;
    if (!staticFrame && !animating && key === lastKey) return false;
    lastKey = key;
    ctx.clearRect(0, 0, W, H);
    if (kind === 'fids') drawPortrait(ctx, W, H, d, page, reveal, blinkOn);
    else if (kind === 'fids_land') drawLandscape(ctx, W, H, d, page, reveal, blinkOn);
    else drawGate(ctx, W, H, d, blinkOn, kind === 'gate_oval');
    if (texture) texture.needsUpdate = true;
    return true;
  }
  return { kind, canvas, texture, update: (t = performance.now()) => draw(t), drawStatic: () => draw(performance.now(), true) };
}

// screen brightness: crisp under AgX, under the bloom threshold (1.05) — spec/AIRPORT.md §6.3
export const SCREEN_LEVEL = 0.92;

// Find every mesh tagged g0_screen (glTF extras land on the mesh or its parent), give it a live canvas.
export function attachFids(root, { renderer } = {}) {
  const screens = [];
  const aniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 8;
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const kind = o.userData.g0_screen || o.parent?.userData?.g0_screen;
    if (!kind) return;
    const s = createScreen(kind, { anisotropy: aniso, phase: (n++ % 2) * 2600 });
    o.material = new THREE.MeshBasicMaterial({ name: `M_screen_${kind}`, map: s.texture, toneMapped: false });
    o.material.color.setScalar(SCREEN_LEVEL);
    o.userData.kind = 'screen';
    screens.push(s);
  });
  loadFidsFonts().then(() => screens.forEach((s) => s.drawStatic()));
  return { screens, update: (t) => { for (const s of screens) s.update(t); } };
}
