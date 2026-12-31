// The Model export page (#/s/<id>/model, 2026-12-06): a splat's 3D model made ready to print (js/print.js) at the size
// chosen, with its print check and price (Otto's, when splatify has an Otto key: functions/api/print/price.js; else an
// estimate), and the files for 3D apps that the splat page used to list. The model is made in a worker
// (js/mesh-worker.js), once per size and settings.
import { mountWait } from './ghost.js?v=1';
import { toScale, scaleNote, LOCAL } from './to-scale.js?v=1';
import { showProgress, endProgress, tellDone } from './done.js?v=1';
import { hold } from './wake.js?v=5';
import { anim } from './motion.js?v=9';

const SIZES = [50, 75, 100, 150, 200], FIG_SIZES = [75, 100, 150]; // FIG_SIZES: what the figurine page sells (js/figurine.js SIZES) // mm tall; Otto prints 30-200 mm online
// Every file in one list (the owner, 2026-12-22: two lists, a GLB in each, and the formats' names said nothing to most people):
// for printing at the height chosen, and for 3D apps, each with what it's for in plain words
const PRINTS = [['3mf', '3MF', 'Full colour, for colour printers and print services'], ['stl', 'STL', 'The shape only, for one-colour printers']];
const APPS = [['glb', 'GLB', 'A solid model in full colour: Blender, games, the web'], ['usdz', 'USDZ', 'A solid model for AR on iPhone, iPad and Mac'], ['zip', 'OBJ', 'A solid model with its texture, for older 3D apps']];
const SPLAT = ['splatglb', 'Splat GLB', 'Not a solid model: the scan as you see it here, for Gaussian splat viewers'];
const row = (attr, [f, t, d]) => `<button class="mp-file" type="button" ${attr}="${f}" disabled><b>${t}</b><span>${d}</span></button>`;
const PREF = 'splatlet.print';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let worker = null, busy = false, current = null, turn = 0, previewView = null; // current: the request being made, whichever page asked
const WORKER = './mesh-worker.js?v=220', fresh = () => new Worker(new URL(WORKER, import.meta.url), { type: 'module' });
// the export's version in each price's key (functions/api/print/price.js keeps a price for good): a price made before the export
// changed is never shown for the model it makes now (Splat 23 kept the $135.19 of the ground disc its old model was, 2026-12-22)
const MADE_BY = `m${(WORKER.match(/v=([\w-]+)/)?.[1] || '0').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)}`; // the deploy turns ?v=81 into ?v=<commit>-<stamp> (it crashed the page on the live site when read as digits, 2026-12-22)
const stop = (why = 'stopped') => { worker?.terminate(); worker = null; busy = false; window.__splatifyGenerating = false; turn++; const c = current; current = null; c?.rej(new Error(why)); };
// Left the page: a model only being looked at is dropped (it went on, and was then sent to Otto for a price); a file asked for is finished.
export const leaveModelPage = () => { previewView?.destroy(); previewView = null; if (current?.look) stop(); };

export function renderModelPage(el, j, { toast, room, whole = null }) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(PREF) || '{}'); } catch { return {}; } })();
  if (whole) Object.assign(saved, { hollow: false, stand: false }); // a room is solid and stands by itself
  const st = { sizeMm: saved.sizeMm >= 30 && saved.sizeMm <= 200 ? Math.round(saved.sizeMm) : 100, /* any size Otto prints (30-200 mm), typed under Other */ hollow: saved.hollow ?? true, thicken: saved.thicken ?? false, stand: saved.stand ?? false, fine: saved.fine ?? false, grass: false, seat: false, costume: false, relief: false, headOnly: false /* one scan's choices: not kept for the next */ };
  // Print to scale: the other print is remembered for every splat, this one's real height for this splat. While it's set it decides the size; picking a size clears it
  const SCALE = 'splatlet.toscale', scale = { as: LOCAL.as, mm: 100, of: {}, ...(() => { try { return JSON.parse(localStorage.getItem(SCALE) || '{}'); } catch { return {}; } })() }, own = { mm: st.sizeMm };
  const asked = () => ({ real: scale.of[j.id], as: scale.as, mm: scale.mm, standMm: st.stand ? 3 : 0 }), scaled = () => { const s = toScale(asked()); return s.why ? null : s.mm; };
  if (!whole && scaled()) st.sizeMm = scaled();
  const custom = !SIZES.includes(st.sizeMm);
  el.innerHTML = `
    <div class="pass"><h1 class="mp-title">${esc(j.name)}</h1><p class="muted">3D model, printing and files</p></div>
    <section class="mp-card" aria-labelledby="mp-print-h">
      <h2 id="mp-print-h">Print it</h2>
      <p class="muted">A solid model in full colour, checked and made ready to print.</p>
      <div class="mp-result" id="mp-result" aria-live="polite"><p class="muted">Making the model…</p></div>
      <fieldset class="mp-sizes"><legend>Height<span class="mm-head"> in mm</span></legend>${SIZES.map(v => `<label class="method-opt"><input type="radio" name="mp-size" value="${v}"${v === st.sizeMm ? ' checked' : ''}><span class="m-title">${v}<span class="mm"> mm</span></span></label>`).join('')}<label class="method-opt mp-other${custom ? ' on' : ''}"><input type="number" id="mp-size-other" min="30" max="200" step="1" inputmode="numeric" enterkeyhint="done" placeholder="Other" aria-label="Other height in millimetres, 30 to 200" value="${custom ? st.sizeMm : ''}"></label></fieldset>
      ${whole ? '' : `<details class="drop" id="mp-scale"><summary><span class="day-name">Print to scale</span><span class="day-count" id="mp-scale-on"></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></summary>
      <div class="rm-set rm-in"><p class="muted">Print people in proportion to each other. The scale is kept for your next splats.</p>
        <div class="rm-row"><label class="field"><span>Their real height</span><input type="text" autocomplete="off" enterkeyhint="done" data-s="real" placeholder="${LOCAL.eg}" value="${esc(scale.of[j.id] || '')}" aria-describedby="mp-scale-note"></label><label class="field"><span>Same scale as</span><input type="text" autocomplete="off" enterkeyhint="done" data-s="as" value="${esc(scale.as)}" aria-label="Same scale as someone this tall" aria-describedby="mp-scale-note"></label><label class="field"><span>Printed at, mm</span><input type="number" min="10" max="1000" inputmode="numeric" enterkeyhint="done" data-s="mm" value="${esc(scale.mm)}" aria-describedby="mp-scale-note"></label></div>
        <p class="rm-note" id="mp-scale-note" aria-live="polite"></p></div>
      </details>`}
      <details class="drop" id="mp-more"><summary><span class="day-name">Options</span><span class="day-count" id="mp-on"></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></summary>
      <div class="mp-opts">
        ${[['fine', 'High detail', 'A finer model: more shape in hair, eyes and folds, about twice the triangles. Takes longer to make and download'], ['headOnly', 'Head only', 'Crops cleanly at the neck and keeps just the head (great for a bust, topper or cover)'], ['relief', 'Carve detail (experimental)', 'Uses the photos’ shading to carve folds, seams and hair into the surface. Black and white patterns can get carved too'], ['seat', 'Sitting on something', 'Filmed on a stool, a box or a post? It’s taken off, so they sit on nothing. Leave it off to keep the seat'], ['grass', 'Shoes in grass', 'Filmed standing in grass? It hides the shoes, which come out thin. This builds them solid down to the ground. Leave it off if the feet look right'], ['costume', 'Costume or mask', 'For a head that isn’t a bare human face: a mask, an animal head, a helmet. It’s made as scanned, with no human face fitted to it'], ['hollow', 'Hollow', 'A 2 mm shell with a drain hole underneath: less resin, a lower price'], ['thicken', 'Thicken thin parts', 'Anything thinner than 1.5 mm (fingers, hair, stems, handles, straps) grown so it prints and doesn’t snap'], ['stand', 'Stand', 'A round base underneath, 3 mm thick, so it stands up']].filter(([k]) => !whole || k === 'thicken').map(([k, t, d]) => `<label class="mp-opt"><input type="checkbox" data-opt="${k}"${st[k] ? ' checked' : ''}><span><b>${t}</b><span class="muted">${d}</span></span></label>`).join('')}
      </div>
      </details>
      ${!whole && j.size && j.size < 8e6 ? `<p class="fine mp-phone">${j.video ? 'Made on a phone. For the most detailed model, open this splat on a computer signed in to your account and press Remake from the video: a computer trains it with far more detail.' : 'Made on a phone. For the most detailed model, choose Another device when you make a splat, and let a computer train it.'}</p>` : '' /* a phone's splat (about 2 MB; a computer's is 20 MB or more) holds far less detail: the way to a model like a computer's (the owner, 2026-12-22) */}
    </section>
    <section class="mp-card mp-dl" aria-labelledby="mp-dl-h">
      <h2 id="mp-dl-h">${whole ? 'The scan' : 'Download'}</h2>
      ${whole ? '' : '<p class="muted mp-wait" id="mp-wait">Ready once the model is made.</p>'}
      <div class="mp-group" id="mp-files"${whole ? ' hidden' : ''}>
        <h3>To print it yourself</h3>
        <div class="mp-list">${PRINTS.map(x => row('data-print', x)).join('')}</div>
      </div>
      <div class="mp-group"${whole ? ' hidden' : '' /* a room's files are all in its own list (js/room-page.js) */}>
        <h3>For 3D apps and AR</h3>
        <div class="mp-seg" role="radiogroup" aria-label="What the file includes">${[['subject', 'Just the subject'], ['scene', 'The whole scene']].map(([v, t]) => `<label><input type="radio" name="model-scope" value="${v}"${v === (room ? 'scene' : 'subject') ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>
        <div class="mp-list">${APPS.map(x => row('data-model', x)).join('')}</div>
      </div>
      <div class="mp-group">
        <h3>The splat itself</h3>
        <div class="mp-list"><a class="mp-file" href="/api/jobs/${j.id}/splat.ply?r=2" download="${esc(j.name)}.ply"><b>PLY</b><span>The scan itself, for SuperSplat, Blender add-ons and other splat apps</span></a>${row('data-model', SPLAT)}</div>
      </div>
      <!-- the Pose page (js/pose-page.js): only once the check finds one person standing with arms and legs apart -->
      <a class="nav-row" id="mp-pose" href="#/s/${j.id}/pose" hidden><span class="nav-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M12 9l-5 3M12 9l5-2M12 14l-3 7M12 14l4 6"/></svg></span><span class="nav-text"><b>Pose it</b><span>Move the arms, legs and head, then save it in that pose</span></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></a>
    </section>`;
  // the files wait for the model (a click before it was made only got a "not yet"): greyed and not clickable till then
  const ready = on => { el.querySelectorAll('[data-print], [data-model]').forEach(b => { b.disabled = !on; }); const w = el.querySelector('#mp-wait'); if (w) w.hidden = on; };
  const url = `/api/jobs/${j.id}/splat.ply?r=2`, viewUrl = `/api/jobs/${j.id}/view.json`;
  if (busy) stop(); // another page's model: its reply would be taken for this one's
  let last = null, wait = null, pricing = 0, queue = Promise.resolve();
  // one request at a time: the worker's reply is matched to the request in front of the queue
  const run = (msg, onProgress) => { const asked = turn, p = queue.then(() => new Promise((res, rej) => {
    if (asked !== turn) return rej(new Error('stopped')); // what it waited behind was stopped, and it with it
    const unhold = hold(); busy = true; const look = msg.format === 'check' || !!msg.look; window.__splatifyGenerating = !look; /* only a file someone asked for is worth stopping them at the door for */ current = { look, rej: e => { unhold(); rej(e); } };
    worker ??= fresh(); worker.onerror = e => stop(e.message || 'this device ran out of room for it'); // it died: without this the page waited for ever
    worker.onmessage = ({ data }) => { if (data.debug) window.__splatifyDebug = { ...window.__splatifyDebug, ...data.debug }; if (data.progress != null) { onProgress?.(data.progress, data.ghost); return; } busy = false; window.__splatifyGenerating = false; unhold(); current = null; data.error ? rej(new Error(data.error)) : res(data); };
    const { look: _, ...ask } = msg; worker.postMessage({ url, viewUrl, name: j.name, ...ask });
  })); queue = p.catch(() => {}); return p; };
  const save = (blob, file) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
  const opts = () => `${MADE_BY}-${st.sizeMm}-${st.hollow ? 'h' : ''}${st.thicken ? 't' : ''}${st.stand ? 's' : ''}${st.fine ? 'f' : ''}${st.grass ? 'g' : ''}${st.seat ? 'u' : ''}${st.costume ? 'c' : ''}${st.relief ? 'r' : ''}${st.headOnly ? 'b' : ''}`;
  const result = el.querySelector('#mp-result');
  let lastBlob = null;
  const showPreview = async blob => {
    const stage = result.querySelector('#mp-preview');
    if (!stage || !blob) return;
    previewView?.destroy(); previewView = null;
    try {
      const { mountModel } = await import('./model-view.js?v=8');
      if (!stage.isConnected) return;
      previewView = await mountModel(stage, blob);
    } catch { stage.remove(); }
  };
  const show = (check, price) => {
    const ok = check.pieces === 1 && check.openEdges === 0 && check.pinchedEdges === 0, mm = check.size.map(v => Math.round(v));
    const p = check.prep || {}, line = (good, text) => `<li class="${good ? 'ok' : 'warn'}">${text}</li>`;
    result.innerHTML = `
      ${!whole ? '<div class="stage rm-stage" id="mp-preview" role="group" aria-label="3D preview of your model. Drag to turn, pinch or scroll to zoom."></div>' : ''}
      ${(() => { // what ordering it here costs (functions/_lib/orders.js customerPrice); what printing it costs us isn't shown (the owner, 2026-12-22)
        if (whole) return '';
        const exact = price?.usd != null, ours = Math.max(49, Math.ceil(((exact ? price.usd : check.estimateUsd) * 1.6 + 25) / 10) * 10 - 1);
        return FIG_SIZES.includes(st.sizeMm)
          ? `<div class="mp-price"><b>${exact ? '' : 'about '}$${ours}</b><span>Printed in full colour and posted to you, US shipping included</span></div><a class="btn big primary fig-only mp-order" href="#/s/${j.id}/figurine">Order it</a>`
          : `<p class="fine fig-only">Figurines come in ${FIG_SIZES.map(v => v / 10).join(', ')} cm: <a href="#/s/${j.id}/figurine">order one</a>.</p>`;
      })()}
      <ul class="mp-check">
        ${line(ok, ok ? 'Ready to print: one closed piece, no holes in its surface' : `May not print: the surface ${[check.openEdges && 'has gaps in it', check.pieces > 1 && `is in ${check.pieces} separate pieces`, check.pinchedEdges && 'pinches to nothing in places'].filter(Boolean).join(' and ')}`)}
        ${line(true, `${mm[0]} × ${mm[1]} × ${mm[2]} mm, ${(check.volume / 1000).toFixed(1)} cm³ of resin`)}
        ${p.headOnly ? line(true, 'Head only: cropped cleanly at the neck') : ''}
        ${p.hollow?.cells ? line(true, `Hollow, with ${p.hollow.holes.length > 1 ? `${p.hollow.holes.length} ${p.hollow.holeMm} mm drain holes` : `a ${p.hollow.holeMm} mm drain hole`} (${[...new Set(p.hollow.holes.map(w => (w === 'down' ? 'underneath' : `at the ${w}`)))].join(', ')})`)   : st.hollow && !whole ? line(true, 'Too slender to hollow: solid throughout') : ''}
        ${st.thicken ? line(true, p.grownCells ? 'Thin parts thickened to 1.5 mm' : 'No part thinner than 1.5 mm') : p.thinCells ? line(false, 'Some parts are thinner than 1.5 mm and may break: Thicken thin parts fixes that') : line(true, 'No part thinner than 1.5 mm')}
        ${p.standMm ? line(true, `Stand ${p.standMm.diameter} mm across`) : ''}
        ${line(true, `${check.triangles.toLocaleString()} triangles`)}
      </ul>`;
    if (lastBlob) showPreview(lastBlob);
  };
  async function prepare() { if (whole) return;
    if (!whole) localStorage.setItem(PREF, JSON.stringify({ ...st, sizeMm: own.mm, grass: undefined, seat: undefined, costume: undefined, relief: undefined, headOnly: undefined }));
    // a change while a model is being made: that one is stopped (the worker replaced), not waited for
    if (busy) { stop(); queue = Promise.resolve(); }
    previewView?.destroy(); previewView = null; lastBlob = null;
    const mine = opts(); ready(false); last = null; pricing++; /* a price still on its way is for the old choices */
    wait?.end(); wait = mountWait(result, `Making the model at ${st.sizeMm} mm…`);
    try {
      // Generate the GLB directly so we get BOTH check metadata AND the live 3D preview right away.
      const r = await run({ format: 'glb', print: { ...st }, look: true }, (p, ghost) => { showProgress(p, `${j.name} model`); wait.update(p, ghost); });
      if (opts() !== mine) return; // changed meanwhile
      wait.end(); last = r.check; lastBlob = r.blob; show(r.check); ready(true); tellDone(`${j.name}’s 3D model is ready`, location.hash);
      anim(result, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3 });
      const poseEl = el.querySelector('#mp-pose'); poseEl.hidden = !r.check.pose?.ok;
      if (!poseEl.hidden) anim(poseEl, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3 });
      if (FIG_SIZES.includes(st.sizeMm)) price(mine); // only the sizes splatify sells show a price
    } catch (e) { if (e.message !== 'stopped' && opts() === mine) endProgress(); if (e.message !== 'stopped' && opts() === mine) result.innerHTML = `<p class="error">The model couldn’t be made: ${esc(e.message)}</p>`; }
  }
  // Otto's own price: the 3MF sent once (per splat and settings) to splatify's server, which asks Otto; checked again
  // every 6 s while Otto reads it. No Otto key on the server: the estimate stays.
  async function price(mine) {
    const n = ++pricing, gone = () => el.hidden || !result.isConnected, longest = last.longestMm, q = `job=${j.id}&opts=${mine}&mm=${Math.min(200, Math.max(30, Math.round(longest)))}`;
    let r = await fetch(`/api/print/price?${q}`).then(x => x.json().then(b => ({ s: x.status, b }))).catch(() => null);
    if (!r || r.b.status === 'no_key' || gone()) return;
    if (r.b.status === 'not_sent') {
      // GLB for Otto: Y up, as its previews read it (a Z-up 3MF showed the figure lying down)
      const m = await run({ format: 'glb', print: { ...st } }).catch(() => null); if (!m || n !== pricing || gone()) return;
      r = await fetch(`/api/print/price?${q}`, { method: 'POST', body: m.blob }).then(x => x.json().then(b => ({ s: x.status, b }))).catch(() => null);
    }
    for (let k = 0; k < 40 && r && n === pricing && !gone(); k++) {
      if (r.b.status === 'ready') { show(last, r.b.prices[0]); return; }
      if (r.b.status !== 'processing') return; // refused or busy: the estimate stays
      await new Promise(res => setTimeout(res, 6000));
      r = await fetch(`/api/print/price?${q}`).then(x => x.json().then(b => ({ s: x.status, b }))).catch(() => null);
    }
  }
  // Other: any whole size from 30 to 200 mm (what Otto prints), one cell like the sizes (a field with 'Other' as its hint), taken when
  // typed and confirmed, brought into range if outside it; while it's the size, the cell looks chosen and no size button does
  const other = el.querySelector('#mp-size-other'), otherCell = other?.closest('.mp-other');
  const useOther = () => { const v = Math.round(+other.value); if (!other.value || !Number.isFinite(v)) { if (!SIZES.includes(st.sizeMm)) other.value = st.sizeMm; return; } const c = Math.min(200, Math.max(30, v)); other.value = c; otherCell.classList.add('on'); el.querySelectorAll('input[name=mp-size]').forEach(i => { i.checked = false; }); unscale(); own.mm = c; if (c !== st.sizeMm) { st.sizeMm = c; prepare(); } };
  el.querySelectorAll('input[name=mp-size]').forEach(i => i.addEventListener('change', () => { other.value = ''; otherCell.classList.remove('on'); unscale(); own.mm = st.sizeMm = +i.value; prepare(); }));
  other?.addEventListener('change', useOther);
  other?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); other.blur(); } });
  const boxes = [...el.querySelectorAll('[data-s]')], tellScale = () => {
    if (!boxes.length) return; const q = asked(), s = toScale(q), set = !!String(q.real ?? '').trim(); el.querySelector('#mp-scale-note').textContent = scaleNote(q, s); el.querySelector('#mp-scale-on').textContent = set && !s.why ? `${q.real.trim()} at ${s.mm} mm` : '';
    boxes.forEach(b => b.setAttribute('aria-invalid', String(set && s.why === b.dataset.s)));
  };
  const keepScale = () => { try { localStorage.setItem(SCALE, JSON.stringify(scale)); } catch {} };
  const unscale = () => { if (whole || !scale.of[j.id]) return; delete scale.of[j.id]; keepScale(); boxes.find(b => b.dataset.s === 'real').value = ''; tellScale(); };
  const sizeShown = mm => { const std = SIZES.includes(mm); el.querySelectorAll('input[name=mp-size]').forEach(i => { i.checked = +i.value === mm; }); other.value = std ? '' : mm; otherCell.classList.toggle('on', !std); st.sizeMm = mm; };
  boxes.forEach(b => {
    b.addEventListener('input', () => { const v = b.value; if (b.dataset.s === 'real') { if (v.trim()) scale.of[j.id] = v; else delete scale.of[j.id]; } else scale[b.dataset.s] = b.dataset.s === 'mm' ? +v : v; tellScale(); });
    b.addEventListener('change', () => { keepScale(); const mm = scale.of[j.id] ? scaled() : own.mm; if (mm && mm !== st.sizeMm) { sizeShown(mm); prepare(); } });
    b.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); b.blur(); } });
  });
  tellScale();
  const named = () => { el.querySelector('#mp-on').textContent = [['fine', 'High detail'], ['headOnly', 'Head only'], ['relief', 'Carved'], ['seat', 'Seat off'], ['grass', 'Grass'], ['costume', 'Costume'], ['hollow', 'Hollow'], ['thicken', 'Thickened'], ['stand', 'Stand']].filter(([k]) => st[k]).map(x => x[1]).join(', ') || 'None on'; };
  named(); el.querySelectorAll('[data-opt]').forEach(i => i.addEventListener('change', () => { st[i.dataset.opt] = i.checked; named(); if (i.dataset.opt === 'stand' && !whole && scaled()) { sizeShown(scaled()); tellScale(); } prepare(); }));
  el.querySelectorAll('[data-print]').forEach(b => b.addEventListener('click', async () => {
    const span = b.querySelector('span'), label = span.textContent; ready(false); span.textContent = 'Writing the file…';
    try { const r = await run({ format: b.dataset.print, print: { ...st } }); save(r.blob, `${j.name} ${st.sizeMm} mm.${b.dataset.print}`); }
    catch (e) { if (e.message !== 'stopped') toast(`The file couldn’t be made: ${e.message}`); } finally { span.textContent = label; ready(true); }
  }));
  el.querySelectorAll('[data-model]').forEach(b => b.addEventListener('click', async () => {
    const format = b.dataset.model, html = b.innerHTML, scope = el.querySelector('input[name=model-scope]:checked')?.value || 'subject';
    ready(false);
    try {
      const r = await run({ format, scope, fine: st.fine, grass: st.grass, seat: st.seat, costume: st.costume, relief: st.relief, ...(st.headOnly && format !== 'splatglb' && format !== 'figure' ? { print: { ...st } } : {}) }, p => { b.querySelector('span').textContent = `${Math.round(100 * p)}%`; });
      save(r.blob, format === 'figure' ? `${j.name} figure.glb` : format === 'splatglb' ? `${j.name} splat.glb` : `${j.name}${st.headOnly ? ' head' : ''}${scope === 'scene' ? ' scene' : ''}.${format}`);
    } catch (e) { if (e.message !== 'stopped') toast(format === 'figure' && /^This doesn't look like a person/.test(e.message) ? e.message : `The 3D model couldn't be made: ${e.message}`); }
    finally { b.innerHTML = html; ready(true); }
  }));
  if (whole) ready(true);
  if (whole) import('./room-page.js?v=78').then(m => m.mountRoom(el.querySelector('section'), j, whole, { run, save, toast })); // a room: its real size, a scale, pieces
  else prepare();
}
