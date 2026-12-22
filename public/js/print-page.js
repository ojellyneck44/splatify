// The Model export page (#/s/<id>/model, 2026-12-06): a splat's 3D model made ready to print (js/print.js) at the size
// chosen, with its print check and price (Otto's, when splatify has an Otto key: functions/api/print/price.js; else an
// estimate), and the files for 3D apps that the splat page used to list. The model is made in a worker
// (js/mesh-worker.js), once per size and settings.
import { hold } from './wake.js?v=4';
import { anim } from './motion.js?v=8';

const SIZES = [50, 75, 100, 150, 200], FIG_SIZES = [75, 100, 150]; // FIG_SIZES: what the figurine page sells (js/figurine.js SIZES) // mm tall; Otto prints 30-200 mm online
const APPS = [['usdz', 'USDZ', 'iPhone, iPad, Mac and AR'], ['glb', 'GLB', '3D apps, web'], ['zip', 'OBJ', '3D apps'], ['splatglb', 'Splat GLB', 'the splat itself, glTF’s splat standard']];
const PREF = 'splatlet.print';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let worker = null, busy = false, current = null, turn = 0; // current: the request being made, whichever page asked
const WORKER = './mesh-worker.js?v=85', fresh = () => new Worker(new URL(WORKER, import.meta.url), { type: 'module' });
// the export's version in each price's key (functions/api/print/price.js keeps a price for good): a price made before the export
// changed is never shown for the model it makes now (Splat 23 kept the $135.19 of the ground disc its old model was, 2026-12-22)
const MADE_BY = `m${(WORKER.match(/v=([\w-]+)/)?.[1] || '0').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)}`; // the deploy turns ?v=81 into ?v=<commit>-<stamp> (it crashed the page on the live site when read as digits, 2026-12-22)
const stop = (why = 'stopped') => { worker?.terminate(); worker = null; busy = false; window.__splatifyGenerating = false; turn++; const c = current; current = null; c?.rej(new Error(why)); };
// Left the page: a model only being looked at is dropped (it went on, and was then sent to Otto for a price); a file asked for is finished.
export const leaveModelPage = () => { if (current?.look) stop(); };

export function renderModelPage(el, j, { toast, room, whole = null }) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(PREF) || '{}'); } catch { return {}; } })();
  if (whole) Object.assign(saved, { hollow: false, stand: false }); // a room is solid and stands by itself
  const st = { sizeMm: saved.sizeMm >= 30 && saved.sizeMm <= 200 ? Math.round(saved.sizeMm) : 100, /* any size Otto prints (30-200 mm), typed under Other */ hollow: saved.hollow ?? true, thicken: saved.thicken ?? false, stand: saved.stand ?? false };
  el.innerHTML = `
    <div class="pass"><h1 class="mp-title">${esc(j.name)}</h1><p class="muted">3D model and printing</p></div>
    <section class="mp-card" aria-labelledby="mp-print-h">
      <h2 id="mp-print-h">Print it</h2>
      <p class="muted">${whole ? 'Your room like a doll’s house: solid walls and floor, open at the top, in full colour. Made ready for a 3D printing service.' : 'A solid model in full colour, checked and made ready for a 3D printing service.'}</p>
      <fieldset class="mp-sizes"><legend>${whole ? 'Longest side' : 'Height'}<span class="mm-head"> in mm</span></legend>${SIZES.map(v => `<label class="method-opt"><input type="radio" name="mp-size" value="${v}"${v === st.sizeMm ? ' checked' : ''}><span class="m-title">${v}<span class="mm"> mm</span></span></label>`).join('')}<label class="method-opt mp-other"><input type="radio" name="mp-size" value="other"${SIZES.includes(st.sizeMm) ? '' : ' checked'}><span class="m-title">Other</span><input type="number" id="mp-size-other" min="30" max="200" step="1" inputmode="numeric" enterkeyhint="done" placeholder="mm" aria-label="Other size in millimetres, 30 to 200" value="${SIZES.includes(st.sizeMm) ? '' : st.sizeMm}"></label></fieldset>
      <div class="mp-opts">
        ${[['hollow', 'Hollow', 'A 2 mm shell with a drain hole underneath: less resin, a lower price'], ['thicken', 'Thicken thin parts', 'Anything thinner than 1.5 mm (fingers, hair, stems, handles, straps) grown so it prints and doesn’t snap'], ['stand', 'Stand', 'A round base underneath, 3 mm thick, so it stands up']].filter(([k]) => !whole || k === 'thicken').map(([k, t, d]) => `<label class="mp-opt"><input type="checkbox" data-opt="${k}"${st[k] ? ' checked' : ''}><span><b>${t}</b><span class="muted">${d}</span></span></label>`).join('')}
      </div>
      <div class="mp-result" id="mp-result" aria-live="polite"><p class="muted">Making the model…</p></div>
      <div class="mp-files" id="mp-files" hidden>
        <button class="btn primary big" data-print="3mf">Download 3MF (colour)</button>
        <div class="mp-row"><button class="btn" data-print="stl">STL (one-colour print)</button><button class="btn" data-print="obj">OBJ (one-colour)</button></div>
        <button class="btn" data-print="glb">GLB (full colour)</button>
        <p class="fine">3MF keeps the full-colour texture for colour printers and services like Otto (ottomfg.com, which also takes the GLB). STL is the shape alone, for single-colour printers.</p>
      </div>
    </section>
    <section class="mp-card" aria-labelledby="mp-apps-h">
      <h2 id="mp-apps-h">For 3D apps</h2>
      <div class="models-scope">${[['subject', 'Just the subject'], ['scene', 'Whole scene']].map(([v, t]) => `<label class="method-opt"><input type="radio" name="model-scope" value="${v}"${v === (room ? 'scene' : 'subject') ? ' checked' : ''}><span class="m-title">${t}</span></label>`).join('')}</div>
      <div class="mp-apps">${APPS.map(([f, t, d]) => `<button class="btn mp-app" type="button" data-model="${f}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
      <!-- the Pose page (js/pose-page.js): only once the check finds one person standing with arms and legs apart -->
      <a class="nav-row" id="mp-pose" href="#/s/${j.id}/pose" hidden><span class="nav-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M12 9l-5 3M12 9l5-2M12 14l-3 7M12 14l4 6"/></svg></span><span class="nav-text"><b>Pose it</b><span>Move the arms, legs and head, then save it in that pose</span></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></a>
    </section>`;
  const url = `/api/jobs/${j.id}/splat.ply?r=2`, viewUrl = `/api/jobs/${j.id}/view.json`;
  if (busy) stop(); // another page's model: its reply would be taken for this one's
  let last = null, pricing = 0, queue = Promise.resolve();
  // one request at a time: the worker's reply is matched to the request in front of the queue
  const run = (msg, onProgress) => { const asked = turn, p = queue.then(() => new Promise((res, rej) => {
    if (asked !== turn) return rej(new Error('stopped')); // what it waited behind was stopped, and it with it
    const unhold = hold(); busy = true; window.__splatifyGenerating = true; current = { look: msg.format === 'check', rej: e => { unhold(); rej(e); } };
    worker ??= fresh(); worker.onerror = e => stop(e.message || 'this device ran out of room for it'); // it died: without this the page waited for ever
    worker.onmessage = ({ data }) => { if (data.debug) window.__splatifyDebug = data.debug; if (data.progress != null) { onProgress?.(data.progress); return; } busy = false; window.__splatifyGenerating = false; unhold(); current = null; data.error ? rej(new Error(data.error)) : res(data); };
    worker.postMessage({ url, viewUrl, name: j.name, ...msg });
  })); queue = p.catch(() => {}); return p; };
  const save = (blob, file) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
  const opts = () => `${MADE_BY}-${st.sizeMm}-${st.hollow ? 'h' : ''}${st.thicken ? 't' : ''}${st.stand ? 's' : ''}`;
  const result = el.querySelector('#mp-result'), files = el.querySelector('#mp-files');
  const show = (check, price) => {
    const ok = check.pieces === 1 && check.openEdges === 0 && check.pinchedEdges === 0, mm = check.size.map(v => Math.round(v));
    const p = check.prep || {}, line = (good, text) => `<li class="${good ? 'ok' : 'warn'}">${text}</li>`;
    result.innerHTML = `
      ${(() => { // splatify's own price first (what ordering it here costs: functions/_lib/orders.js customerPrice), Otto's own under it (the owner, 2026-12-22)
        const otto = price?.usd != null ? price.usd : check.estimateUsd, exact = price?.usd != null, ours = Math.max(49, Math.ceil((otto * 1.6 + 25) / 10) * 10 - 1), sells = !whole && FIG_SIZES.includes(st.sizeMm);
        const self = exact ? `$${price.usd.toFixed(2)}${price.repairUsd ? ` and a $${price.repairUsd.toFixed(2)} repair fee` : ''}` : `about $${check.estimateUsd.toFixed(2)}${price?.status === 'processing' ? ' (Otto is reading the model…)' : ''}`;
        return sells
          ? `<div class="mp-price"><b>${exact ? '' : 'about '}$${ours}</b><span>ordered from splatify: printed in full colour and posted to you, US shipping included</span></div><a class="btn big primary fig-only mp-order" href="#/s/${j.id}/figurine">Order it from splatify</a><p class="fine mp-self">Printing it yourself through Otto: ${self}, plus shipping</p>`
          : `<div class="mp-price"><b>${self}</b><span>Otto’s price for printing it yourself, plus shipping</span></div>${whole ? '' : `<p class="fine fig-only">splatify’s own figurines come in ${FIG_SIZES.map(v => v / 10).join(', ')} cm: <a href="#/s/${j.id}/figurine">order one</a>.</p>`}`;
      })()}
      <ul class="mp-check">
        ${line(ok, ok ? 'Ready to print: one closed piece, no holes in its surface' : `Needs repair: ${check.pieces} pieces, ${check.openEdges} open edges, ${check.pinchedEdges} pinched`)}
        ${line(true, `${mm[0]} × ${mm[1]} × ${mm[2]} mm, ${(check.volume / 1000).toFixed(1)} cm³ of resin`)}
        ${p.hollow?.cells ? line(true, `Hollow, with ${p.hollow.pockets > 1 ? `${p.hollow.pockets} ${p.hollow.holeMm} mm drain holes` : `a ${p.hollow.holeMm} mm drain hole`} (${[...new Set(p.hollow.holes.map(w => (w === 'down' ? 'underneath' : `at the ${w}`)))].join(', ')})`)   : st.hollow && !whole ? line(true, 'Too slender to hollow: solid throughout') : ''}
        ${st.thicken ? line(true, p.grownCells ? 'Thin parts thickened to 1.5 mm' : 'No part thinner than 1.5 mm') : line(!p.thinCells, 'Thin parts left as they are: they may break')}
        ${p.standMm ? line(true, `Stand ${p.standMm.diameter} mm across`) : ''}
        ${line(true, `${check.triangles.toLocaleString()} triangles`)}
      </ul>`;
  };
  async function prepare() { if (whole) return;
    if (!whole) localStorage.setItem(PREF, JSON.stringify(st));
    // a change while a model is being made: that one is stopped (the worker replaced), not waited for
    if (busy) { stop(); queue = Promise.resolve(); pricing++; }
    const mine = opts(); files.hidden = true; last = null;
    result.innerHTML = `<p class="muted" id="mp-progress">Making the model at ${st.sizeMm} mm… 0%</p><div class="meter" role="progressbar" aria-labelledby="mp-progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="mp-meter"><i></i></div><div class="mp-skel" aria-hidden="true"><span class="skeleton skel-price"></span><span class="skeleton skel-line"></span><span class="skeleton skel-line short"></span></div>`;
    try {
      const r = await run({ format: 'check', print: { ...st } }, p => {
        const pc = Math.round(100 * p), e = el.querySelector('#mp-progress'), m = el.querySelector('#mp-meter');
        if (e) e.textContent = `Making the model at ${st.sizeMm} mm… ${pc}%`;
        if (m) { m.setAttribute('aria-valuenow', pc); m.firstChild.style.width = `${pc}%`; }
      });
      if (opts() !== mine) return; // changed meanwhile
      last = r.check; show(r.check); files.hidden = false;
      anim([result, files], { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3, stagger: 0.05 });
      const poseEl = el.querySelector('#mp-pose'); poseEl.hidden = !r.check.pose?.ok;
      if (!poseEl.hidden) anim(poseEl, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3 });
      price(mine);
    } catch (e) { if (e.message !== 'stopped' && opts() === mine) result.innerHTML = `<p class="error">The model couldn’t be made: ${esc(e.message)}</p>`; }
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
      if (r.b.status !== 'processing') return;
      show(last, { status: 'processing' });
      await new Promise(res => setTimeout(res, 6000));
      r = await fetch(`/api/print/price?${q}`).then(x => x.json().then(b => ({ s: x.status, b }))).catch(() => null);
    }
  }
  // Other: any whole size from 30 to 200 mm (what Otto prints), taken when typed and confirmed; out of range it's brought into it
  const other = el.querySelector('#mp-size-other'), otherRadio = el.querySelector('input[name=mp-size][value=other]');
  const useOther = () => { const v = Math.round(+other.value); if (!other.value || !Number.isFinite(v)) return; const c = Math.min(200, Math.max(30, v)); other.value = c; otherRadio.checked = true; if (c !== st.sizeMm) { st.sizeMm = c; prepare(); } };
  el.querySelectorAll('input[name=mp-size]').forEach(i => i.addEventListener('change', () => { if (i.value === 'other') { if (other.value) useOther(); else other.focus(); return; } other.value = ''; st.sizeMm = +i.value; prepare(); }));
  other?.addEventListener('change', useOther); other?.addEventListener('focus', () => { otherRadio.checked = true; });
  other?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); other.blur(); } });
  el.querySelectorAll('[data-opt]').forEach(i => i.addEventListener('change', () => { st[i.dataset.opt] = i.checked; prepare(); }));
  el.querySelectorAll('[data-print]').forEach(b => b.addEventListener('click', async () => {
    const label = b.textContent; b.disabled = true; b.textContent = 'Writing…';
    try { const r = await run({ format: b.dataset.print, print: { ...st } }); save(r.blob, `${j.name} ${st.sizeMm} mm.${b.dataset.print}`); }
    catch (e) { if (e.message !== 'stopped') toast(`The file couldn’t be made: ${e.message}`); } finally { b.disabled = false; b.textContent = label; }
  }));
  el.querySelectorAll('[data-model]').forEach(b => b.addEventListener('click', async () => {
    if (busy) return toast('One model at a time: the print model is still being made');
    const format = b.dataset.model, html = b.innerHTML, scope = el.querySelector('input[name=model-scope]:checked')?.value || 'subject';
    el.querySelectorAll('[data-model]').forEach(x => { x.disabled = true; });
    try {
      const r = await run({ format, scope }, p => { b.querySelector('span').textContent = `${Math.round(100 * p)}%`; });
      save(r.blob, format === 'figure' ? `${j.name} figure.glb` : format === 'splatglb' ? `${j.name} splat.glb` : `${j.name}${scope === 'scene' ? ' scene' : ''}.${format}`);
    } catch (e) { if (e.message !== 'stopped') toast(format === 'figure' && /^This doesn't look like a person/.test(e.message) ? e.message : `The 3D model couldn't be made: ${e.message}`); }
    finally { b.innerHTML = html; el.querySelectorAll('[data-model]').forEach(x => { x.disabled = false; }); }
  }));
  if (whole) import('./room-page.js?v=9').then(m => m.mountRoom(el.querySelector('section'), j, whole, { run, save, toast })); // a room: its real size, a scale, pieces
  else prepare();
}
