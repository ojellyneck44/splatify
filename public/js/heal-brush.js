// The Touch up tools over a splat (js/heal.js does the work, in a worker). One finger or the mouse paints; Turn gives the view its drag back.
const STYLE = `
.hb { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); z-index: 3; box-sizing: border-box; width: min(400px, calc(100% - 20px)); display: grid; gap: 10px; padding: 10px; border-radius: 20px;
  background: rgba(11, 10, 9, .9); border: 1px solid rgba(243, 236, 226, .16); color: #f3ece2; font: 500 14px/1.2 "Geist", system-ui, sans-serif; touch-action: none; }
.hb div { display: flex; align-items: center; gap: 8px; }
.hb button { all: unset; box-sizing: border-box; min-height: 44px; padding: 0 12px; border-radius: 12px; display: grid; place-items: center; cursor: pointer; flex: 1; border: 1px solid rgba(243, 236, 226, .2); white-space: nowrap; }
.hb button[aria-pressed="true"], .hb .hb-save { background: #c6f24e; color: #1e2a00; border-color: transparent; }
.hb button:disabled { opacity: .4; cursor: default; } .hb button:focus-visible, .hb input:focus-visible { outline: 2px solid #c6f24e; outline-offset: 2px; }
.hb label { display: flex; align-items: center; gap: 8px; flex: 2; } .hb input { flex: 1; min-width: 0; height: 44px; margin: 0; accent-color: #c6f24e; }
.hb p { margin: 0; min-height: 1.2em; text-align: center; font-size: 13px; color: rgba(243, 236, 226, .8); }
.hb-paint { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 2; touch-action: none; cursor: none; } .hb-paint.off { pointer-events: none; }
.hb-on .sv-bar, .hb-on .sv-panel, .hb-on .sv-help, .hb-on .sv-unfilmed { visibility: hidden; }`;
const HINT = { turn: 'Turn it to face the spot, then choose Heal', heal: 'Paint over a spot: it’s closed from what’s round it', erase: 'Paint over anything that should just go' };

// swap(blob): shows that file in the splat's place (null: the one it opened with). save(blob, healed), restore(): promises. healed: spots touched up before
export function mountHeal({ pc, cam, controls, stage, url, healed = [], swap, save, restore, onEnd }) {
  if (!document.getElementById('hb-style')) document.head.append(Object.assign(document.createElement('style'), { id: 'hb-style', textContent: STYLE }));
  const ui = document.createElement('div'), paint = document.createElement('canvas'), g = paint.getContext('2d'); ui.className = 'hb'; paint.className = 'hb-paint off'; ui.setAttribute('role', 'group'); ui.setAttribute('aria-label', 'Touch up');
  ui.innerHTML = `<p role="status">Getting the splat ready…</p>
    <div><button type="button" data-m="turn">Turn</button><button type="button" data-m="heal">Heal</button><button type="button" data-m="erase">Erase</button></div>
    <div><label>Size<input type="range" min="10" max="90" value="34" aria-label="Brush size"></label><button type="button" class="hb-undo" disabled>Undo</button></div>
    <div><button type="button" class="hb-off">Cancel</button>${healed.length ? '<button type="button" class="hb-first">Original</button>' : ''}<button type="button" class="hb-save" disabled>Save</button></div>`;
  stage.classList.add('hb-on'); stage.append(paint, ui); controls.setAuto(false);
  const $ = s => ui.querySelector(s), note = $('p'), size = $('input'), W = new Worker(new URL('./heal-worker.js?v=5', import.meta.url), { type: 'module' });
  let mode = 'turn', busy = true, line = null, at = null, blob = null, steps = 0, spots = [], sure = false;
  const say = t => { note.textContent = t; }, set = m => { mode = m; for (const b of ui.querySelectorAll('[data-m]')) b.setAttribute('aria-pressed', String(b.dataset.m === m)); paint.classList.toggle('off', m === 'turn'); at = null; draw(); if (!busy) say(HINT[m]); };
  const paintUi = () => { $('.hb-undo').disabled = busy || !steps; $('.hb-save').disabled = busy || !steps; const f = $('.hb-first'); if (f) f.disabled = busy; };
  const draw = () => {
    const k = Math.min(devicePixelRatio, 2), w = stage.clientWidth, h = stage.clientHeight; if (paint.width !== Math.round(w * k) || paint.height !== Math.round(h * k)) { paint.width = Math.round(w * k); paint.height = Math.round(h * k); } g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    if (line) { g.globalAlpha = busy ? 0.3 : 0.5; g.strokeStyle = g.fillStyle = mode === 'erase' ? '#ff7a59' : '#c6f24e'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = +size.value; g.beginPath(); line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (line.length < 2) g.lineTo(line[0][0] + 0.01, line[0][1]); g.stroke(); g.globalAlpha = 1; }
    if (at && !busy) for (const [c, r] of [['rgba(0,0,0,.7)', 1], ['#fff', 0]]) { g.strokeStyle = c; g.lineWidth = 1.5; g.beginPath(); g.arc(at[0], at[1], size.value / 2 + r, 0, 7); g.stroke(); }
  };
  const ray = (x, y) => { const o = cam.getPosition(), far = cam.camera.screenToWorld(x, y, 1), d = far.sub(o).normalize(), c = d.dot(cam.forward); return [[o.x, o.y, o.z], [d.x, d.y, d.z], cam.camera.nearClip / Math.max(0.2, c)]; };
  const where = e => { const b = paint.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const go = m => { busy = true; paintUi(); draw(); W.postMessage(m); };
  const stroke = () => {
    const step = 0.35 * size.value, P = [line[0]]; for (const p of line) { let q = P[P.length - 1], d = Math.hypot(p[0] - q[0], p[1] - q[1]); while (d >= step) { q = [q[0] + (p[0] - q[0]) * step / d, q[1] + (p[1] - q[1]) * step / d]; P.push(q); d -= step; } }
    if (P.length > 60) { line = null; draw(); return say('That’s a long stroke: paint a shorter one.'); }
    say(mode === 'erase' ? 'Erasing…' : 'Healing…'); go({ rays: P.map(p => ray(...p)), wide: size.value / 2 / stage.clientHeight * 2 * Math.tan(cam.camera.fov * Math.PI / 360), erase: mode === 'erase' });
  };
  let finger = null;
  paint.onpointerdown = e => { if (busy || finger != null || e.button) return; finger = e.pointerId; paint.setPointerCapture(finger); at = where(e); line = [at]; draw(); };
  paint.onpointermove = e => { if (finger != null && e.pointerId !== finger) return; at = where(e); if (finger != null) line.push(at); draw(); };
  paint.onpointerup = e => { if (e.pointerId !== finger) return; finger = null; if (e.pointerType !== 'mouse') at = null; stroke(); };
  paint.onpointercancel = e => { if (e.pointerId === finger) { finger = null; line = at = null; draw(); } };
  paint.onpointerleave = () => { if (finger == null) { at = null; draw(); } };
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'wheel']) { ui.addEventListener(t, e => e.stopPropagation()); if (t !== 'wheel') paint.addEventListener(t, e => e.stopPropagation()); } // or the view turns under the brush; the wheel still zooms
  size.oninput = () => { at = [stage.clientWidth / 2, stage.clientHeight / 2]; draw(); }; size.onchange = () => { at = null; draw(); };
  const drop = () => { W.terminate(); ui.remove(); paint.remove(); stage.classList.remove('hb-on'); ro.disconnect(); }, end = () => { drop(); onEnd?.(); }, ro = new ResizeObserver(draw); ro.observe(stage);
  const fail = t => { busy = false; line = null; draw(); paintUi(); say(t); };
  W.onerror = () => fail('Touch up couldn’t start here. Try again after reloading the page.');
  W.onmessage = async ({ data: d }) => {
    if (d.error) return fail(d.error);
    if (d.open) { busy = false; paintUi(); return set('turn'); }
    if (d.why) return fail(d.why);
    ({ steps } = d); spots = d.healed; blob = d.blob; sure = false; $('.hb-off').textContent = 'Cancel'; const f = $('.hb-first'); if (f) { f.textContent = 'Original'; delete f.dataset.sure; } await swap(steps ? blob : null); line = null; busy = false; draw(); paintUi(); say(HINT[mode]);
  };
  $('.hb-undo').onclick = () => { say('Undoing…'); go({ undo: true }); };
  $('.hb-off').onclick = async () => { if (steps && !sure) { sure = true; $('.hb-off').textContent = 'Drop changes'; return say('Your touch-ups aren’t saved yet.'); } if (steps) await swap(null); end(); };
  const keep = async (doing, f, done) => { busy = true; paintUi(); $('.hb-off').disabled = true; say(doing); try { await f(); end(); done?.(); } catch (e) { $('.hb-off').disabled = false; fail(e.message || 'That didn’t reach the server. Try again.'); } };
  $('.hb-save').onclick = () => keep('Saving…', () => save(blob, [...healed, ...spots]));
  if (healed.length) $('.hb-first').onclick = () => { if (!$('.hb-first').dataset.sure) { $('.hb-first').dataset.sure = 1; $('.hb-first').textContent = 'Yes, go back'; return say('Every touch-up on this splat goes, saved ones too.'); } keep('Putting the original back…', restore); };
  for (const b of ui.querySelectorAll('[data-m]')) b.onclick = () => set(b.dataset.m);
  set('turn'); paintUi(); say('Getting the splat ready…'); W.postMessage({ open: new URL(url, location.href).href });
  return { destroy: drop };
}
