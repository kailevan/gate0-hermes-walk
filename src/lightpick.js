// lightpick.js: in-browser lighting picker (Kai 2026-12-02: "unsure about the bake, I want to choose").
// A small panel, top right. L hides/shows it, ?nopanel removes it (presentation).
// Mode buttons reload the page (baked and real-time can't share one scene) and keep where you stand.
// Everything else (HDRI, exposure, warmth, strength, rotation, lamps, bake shadows) is live, and every change is
// written into the URL, so "copy link" gives the exact look to bake into the defaults.
import { LIGHT_MODES, INTERIOR_HDRIS } from './lighting.js';

const POSE_KEY = 'g0pose';

export function savePose(camera, extra) {
  sessionStorage.setItem(POSE_KEY, JSON.stringify({ p: camera.position.toArray(), q: camera.quaternion.toArray(), ...extra }));
}
export function takePose() {
  const s = sessionStorage.getItem(POSE_KEY); sessionStorage.removeItem(POSE_KEY);
  try { return s ? JSON.parse(s) : null; } catch { return null; }
}

export function mountLightPicker({ lighting, baked, mode, Q, camera, getState }) {
  if (!Q.has('panel')) return;   // Kai picked his look 2026-12-02: the panel is opt-in now (?panel)
  const st = lighting.settings;
  const useHdri = mode === 'hdri' || mode === 'hybrid';
  const el = document.createElement('aside');
  el.id = 'lightpick';
  const modes = LIGHT_MODES.map(([id, name, sub]) =>
    `<button type="button" data-mode="${id}" class="${id === mode ? 'on' : ''}" title="${sub}"><b>${name}</b><span>${sub}</span></button>`).join('');
  const hdris = INTERIOR_HDRIS.map(([id, name]) => `<option value="${id}"${id === st.hdri ? ' selected' : ''}>${name}</option>`).join('');
  const slider = (k, label, min, max, step, v, show = true) => show ? `<label class="lp-row"><span>${label}</span>
      <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${(+v).toFixed(2)}</output></label>` : '';
  el.innerHTML = `
    <p class="lp-head">Lighting <em>L hides</em></p>
    <div class="lp-modes">${modes}</div>
    ${useHdri ? `<label class="lp-row lp-sel"><span>HDRI</span><select data-k="hdri">${hdris}</select></label>` : ''}
    ${slider('hexp', 'Exposure', 0.3, 2.5, 0.01, st.hexp)}
    ${slider('hwarm', 'Warmth', -1, 1.5, 0.01, st.hwarm)}
    ${slider('hstr', useHdri ? 'HDRI strength' : 'Reflections', 0, 3, 0.01, st.hstr)}
    ${slider('hrot', 'HDRI turn', 0, 360, 1, st.hrot, useHdri)}
    ${slider('hlamp', 'Lamps', 0, 4, 0.05, st.hlamp, mode !== 'baked')}
    ${slider('hocc', 'Bake shadows', 0, 1, 0.01, Q.has('hocc') ? Q.get('hocc') : 1, mode === 'hybrid' && !!baked)}
    ${slider('lmgain', 'Bake brightness', 0.3, 2.5, 0.01, Q.get('lmgain') || 1, mode === 'baked' && !!baked)}
    <div class="lp-foot"><button type="button" data-act="reset">Reset</button><button type="button" data-act="copy">Copy link</button></div>
    ${(mode === 'baked' || mode === 'hybrid') && !baked ? '<p class="lp-note">No bake found: showing real time.</p>' : ''}`;
  document.body.appendChild(el);

  const url = new URL(location.href);
  const writeUrl = () => history.replaceState(null, '', url.toString());
  // keep keys and clicks inside the panel (arrows on a slider must not move the tour; clicks must not lock the mouse)
  for (const ev of ['keydown', 'keyup', 'mousedown', 'pointerdown', 'click', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation());

  el.addEventListener('input', async (e) => {
    const k = e.target.dataset.k; if (!k) return;
    const v = e.target.value;
    if (e.target.type === 'range') e.target.nextElementSibling.textContent = (+v).toFixed(2);
    url.searchParams.set(k, v); writeUrl();
    if (k === 'hdri') { el.classList.add('busy'); await lighting.setHdri(v); el.classList.remove('busy'); }
    else if (k === 'hrot') { clearTimeout(el._rt); el._rt = setTimeout(() => lighting.setHdri(lighting.settings.hdri, +v), 120); }
    else if (k === 'hocc') baked?.setOcc(+v);
    else if (k === 'lmgain') baked?.setGain(+v);
    else lighting.set(k, +v);
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mode && b.dataset.mode !== mode) {
      url.searchParams.set('light', b.dataset.mode);
      url.searchParams.delete('bake');
      savePose(camera, getState());
      location.replace(url.toString());
    } else if (b.dataset.act === 'reset') {
      for (const k of ['hdri', 'hexp', 'hwarm', 'hstr', 'hrot', 'hlamp', 'hocc', 'lmgain']) url.searchParams.delete(k);
      savePose(camera, getState());
      location.replace(url.toString());
    } else if (b.dataset.act === 'copy') {
      navigator.clipboard?.writeText(location.href).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy link'; }, 1200); });
    }
  });
  addEventListener('keydown', (e) => { if (e.code === 'KeyL' && !e.repeat) el.classList.toggle('hidden'); });
}
