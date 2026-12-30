// Figurines by mail (2026-12-14): what they are (#/figurine), ordering one from a scan (#/s/<id>/figurine: look at it, pick a size,
// pay), following it (#/order/<id>), and the owner's list (#/orders). Orders and prices: functions/api/orders. The card and the
// address are only ever typed on Stripe's page.
import { mountWait } from './ghost.js?v=1';
import { hold } from './wake.js?v=5';
import { showProgress, endProgress, tellDone } from './done.js?v=1';
import { anim } from './motion.js?v=9';
import { coverage } from './coverage.js?v=1';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), KEY = 'splatlet.orders', usd = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const SIZES = [[75, 'Small', 'a little shorter than a credit card'], [100, 'Medium', 'a little shorter than a soda can'], [150, 'Large', 'as tall as a dollar bill is long']];
const about = est => Math.max(4900, Math.ceil((est * 160 + 2500) / 1000) * 1000 - 100); // functions/_lib/orders.js customerPrice, from the estimate in dollars
// Otto's estimate (print.js estimateUsd) ran low for figurines: "about $89" became $99 at checkout (2026-12-15). With the margin the
// exact price comes in at or under the guess. Sizes not made yet are scaled from one that was: a hollow shell grows about as its area.
const GUESS = 1.15, guess = (made, v, o) => { const m = made.get(o); if (!m) return null; return about(GUESS * (15 + 0.97 * m.check.volume * (v / m.baseMm) ** 2.3 / 1000)); };
// The same choices as the 3D model page: hollow on, thicken and stand off, so it's just them (a stand under every figurine looked like
// a statue's plinth: the owner, 2026-12-15). Kept for next time.
const OPTS = 'splatlet.figOpts', OPT = [['seat', 'Sitting on something', 'Filmed on a stool, a box or a post? It’s taken off, so they sit on nothing. Leave it off to keep the seat'], ['grass', 'Shoes in grass', 'Filmed standing in grass? It hides the shoes, which come out thin. This builds them solid down to the ground. Leave it off if the feet look right'], ['costume', 'Costume or mask', 'For a head that isn’t a bare human face: a mask, an animal head, a helmet. It’s made as scanned, with no human face fitted to it'], ['hollow', 'Hollow', 'A 2 mm shell with a drain hole underneath: less resin, a lower price'], ['thicken', 'Thicken thin parts', 'Anything thinner than 1.5 mm (fingers, hair, straps) grown so it prints and doesn’t snap'], ['stand', 'Stand', 'A round base underneath, 3 mm thick. Without one, a figure on small feet may not stand up by itself']];
const savedOpts = () => { try { return { hollow: true, thicken: false, stand: false, ...JSON.parse(localStorage.getItem(OPTS) || '{}') }; } catch { return { hollow: true, thicken: false, stand: false }; } };
const LEAD = 'Printing takes about two weeks, then it’s shipped.'; // Otto's own is 10 business days at the holidays (2026-12-14)
export const myOrders = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const keepOrder = o => { try { localStorage.setItem(KEY, JSON.stringify([{ id: o.id, job: o.job, name: o.name, status: o.status }, ...myOrders().filter(x => x.id !== o.id)].slice(0, 50))); } catch {} };
const api = async (path, init) => { const r = await fetch(`/api/orders${path}`, init), b = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(b.error || 'Something went wrong. Try again.'), { status: r.status }); return b; };
let config = null; export const shop = () => (config ??= api('/config').catch(() => { config = null; return { open: false, owner: false }; }));
const chev = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

const STEPS = ['Look at it', 'Pick a size', 'Order'];
const bar = n => `<ol class="fg-steps" aria-label="Steps">${STEPS.map((t, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}"${i === n ? ' aria-current="step"' : ''}><span>${i < n ? '✓' : i + 1}</span>${t}</li>`).join('')}</ol>`;

// What it is, what it takes, and where to start.
export async function renderIntro(el, { scans, start, guide }) {
  const s = await shop(), orders = myOrders().filter(o => ['paid', 'printing', 'shipped', 'refunded'].includes(o.status)), WORD = { paid: 'Ordered', printing: 'Being printed', shipped: 'Shipped', refunded: 'Refunded' };
  el.innerHTML = `<div class="pass"><h1 class="mp-title">Real-life 3D figurines, from a quick video</h1><p class="muted">Walk round someone for a minute, turn their full-colour 3D model round from every angle, and get it printed and mailed to you.</p><div class="fg-hero-wrap" id="fg-hero-wrap"><img class="fg-hero" src="/media/figurines.jpg?v=4" width="1600" height="974" alt="Three full-colour 15 cm figurine models of real people without stands"></div>${s.open ? '' : '<p class="callout"><strong>Ordering isn’t open yet.</strong> You can make the scan now and see how the figurine would look.</p>'}</div>
    ${orders.length ? `<section class="mp-card" aria-labelledby="fg-mine"><h2 id="fg-mine">Your orders</h2><ul class="fg-scans">${orders.map(o => `<li><a class="nav-row" href="#/order/${o.id}"><span class="nav-text"><b>${esc(o.name)}</b><span>${WORD[o.status]}</span></span>${chev}</a></li>`).join('')}</ul></section>` : ''}
    <section class="mp-card" aria-labelledby="fg-how"><h2 id="fg-how">How it works</h2>
      <ol class="how fg-how"><li><span class="n">1</span><div><strong>Film them</strong><p>About a minute, walking round them three times.</p></div></li><li><span class="n">2</span><div><strong>Wait for the scan</strong><p>Usually 10 to 30 minutes, depending on the device: your own phone or computer. A computer gives a better face.</p></div></li><li><span class="n">3</span><div><strong>See the figurine before you pay</strong><p>Turn it round on screen and pick a size. If it isn’t right, film again for free.</p></div></li><li><span class="n">4</span><div><strong>It comes in the mail</strong><p>We check every one by eye before printing. ${LEAD} United States only for now.</p></div></li></ol>
      <button class="btn" type="button" id="fg-guide">See how to film them well</button></section>
    <section class="mp-card" aria-labelledby="fg-start"><h2 id="fg-start">${scans.length ? 'Start from a scan' : 'Start here'}</h2>
      <button class="btn big primary" type="button" id="fg-new">Film someone new</button>
      ${scans.length ? `<ul class="fg-scans">${scans.slice(0, 12).map(j => `<li><a class="nav-row" href="#/s/${j.id}/figurine"><img class="thumb" src="/api/jobs/${j.id}/pic.jpg" alt=""><span class="nav-text"><b>${esc(j.name)}</b></span>${chev}</a></li>`).join('')}</ul>` : '<p class="muted">Your first step is the video. You don’t pay anything until you’ve seen the figurine.</p>'}</section>${s.owner ? `<a class="nav-row" href="#/orders"><span class="nav-text"><b>Orders to make</b><span>Only you see this</span></span>${chev}</a>` : ''}`;
  el.querySelector('#fg-new').addEventListener('click', start); el.querySelector('#fg-guide').addEventListener('click', guide);
  let stopTrio = null;
  import('./hero-trio.js?v=5').then(m => m.mountHeroTrio(el.querySelector('#fg-hero-wrap'))).then(fn => { stopTrio = fn; }).catch(() => {});
  return () => stopTrio?.();
}

// One scan made into a figurine, a step at a time. Returns a function that tidies up on leaving.
export function renderFigurine(el, j, { room }) {
  if (room) { el.innerHTML = `<div class="pass"><h1 class="mp-title">${esc(j.name)}</h1><p class="muted">This is a scan of a room. Figurines are for people, pets and things.</p><a class="btn big" href="#/s/${j.id}/model">Print the room instead</a></div>`; return () => {}; }
  let alive = true, asking = false, view = null, wait = null, step = 0, mm = 100, own = false, order = null, agreed = false, agreed2 = false, worker = null, stopJob = null, cover = null, note = ''; const made = new Map(), q = s => el.querySelector(s), opts = savedOpts(), tag = () => `${+opts.hollow}${+opts.thicken}${+opts.stand}${+!!opts.grass}${+!!opts.costume}${+!!opts.seat}`, key = () => tag(); let shownKey = ''; // made: tag -> { baseMm, check, blob }
  const scaledCheck = (m, size = mm) => { if (!m) return null; const s = size / m.baseMm; return { ...m.check, longestMm: Math.round(m.check.longestMm * s), volume: m.check.volume * s ** 3 }; };
  const url = `/api/jobs/${j.id}/splat.ply?r=2`, viewUrl = `/api/jobs/${j.id}/view.json`;
  // a figurine from a phone's splat (about 2 MB; a computer's is 20 MB or more) is always made at High detail (the model page's
  // option: a finer grid, about twice the triangles, about a fifth longer to make), at the owner's word (2026-12-22)
  const phoneMade = !!(j.size && j.size < 8e6);
  const ask = (msg, onP) => new Promise((ok, no) => { const un = hold(); window.__splatifyGenerating = true; stopJob = () => { window.__splatifyGenerating = false; un(); worker?.terminate(); worker = null; no(new Error('stopped')); }; worker ??= new Worker(new URL('./mesh-worker.js?v=218', import.meta.url), { type: 'module' }); worker.onerror = e => { window.__splatifyGenerating = false; stopJob = null; un(); worker?.terminate(); worker = null; no(new Error(e.message || 'this device ran out of room for it')); }; worker.onmessage = ({ data: d }) => { if (d.progress != null) return onP?.(d.progress, d.ghost); window.__splatifyGenerating = false; stopJob = null; un(); d.error ? no(new Error(d.error)) : ok(d); }; worker.postMessage({ url, viewUrl, name: j.name, ...msg }); });
  const make = async onP => { if (made.has(key())) return made.get(key()); stopJob?.(); const size = mm, k = key(), r = await ask({ format: 'glb', print: { sizeMm: size, ...opts, ...(phoneMade ? { fine: true } : {}) } }, onP), m = { baseMm: size, check: r.check, blob: r.blob }; made.set(k, m); return m; }; // kept by options; sizes rescale cleanly
  const good = c => c.pieces === 1 && !c.openEdges && !c.pinchedEdges && c.facePhoto !== false;
  el.innerHTML = `<div class="pass"><h1 class="mp-title">${esc(j.name)} as a figurine</h1><div id="fg-bar"></div></div><div class="stage fg-stage" id="fg-stage" role="group" aria-label="Your figurine in 3D. Drag to turn it, pinch or scroll to zoom, or use the buttons."><div class="loading" id="fg-load"></div></div><section class="mp-card" id="fg-panel" aria-live="polite"></section>`;

  let more = false; // the options stay open while one is changed
  async function show() { // the model at the options chosen, on the stage
    const want = key();
    if (view && shownKey !== want) { view.destroy(); view = null; } // hide/destroy old model before showing progress
    let load = q('#fg-load'); if (!load) { load = document.createElement('div'); load.className = 'loading'; load.id = 'fg-load'; q('#fg-stage').append(load); }
    wait?.end(); wait = mountWait(load, 'Making your figurine…', 'Nothing is ordered yet.');
    try {
      const m = await make((p, ghost) => { showProgress(p, `${j.name} figurine`); wait.update(p, ghost); }); if (!alive || want !== key()) return;
      shownKey = want; tellDone(`${j.name}’s figurine is ready to look at`, location.hash);
      if (!view) { const { mountModel } = await import('./model-view.js?v=8'); const v = await mountModel(q('#fg-stage'), m.blob, m.check.front); if (!alive) return v.destroy(); view = v; }
      wait.end(); q('#fg-load')?.remove(); paint();
    } catch (e) { if (e.message === 'stopped' || !alive) return; endProgress(); wait.end(); q('#fg-load').innerHTML = `<div class="pose-wait"><p class="error">The figurine couldn’t be made: ${esc(e.message)}</p><button class="btn" type="button" id="fg-retry">Try again</button></div>`; q('#fg-retry').addEventListener('click', show); }
  }
  const go = n => { step = n; note = ''; paint(); anim(q('#fg-panel'), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.25 }); q('#fg-panel h2')?.focus(); };
  const warnings = c => [...(cover && cover.sides < 10 ? [`Only ${cover.sides} of 12 sides were filmed, so part of it is guessed. Turn it all the way round and check.`] : []), ...(cover && cover.top < 20 ? ['Nobody filmed the head from above, so the top can look thin. Check it with the Top button.'] : []), ...(c?.facePhoto === false ? ['The sharp photo of the face didn’t load, so this face is softer than it should be. Reload the page to try again.'] : c && !good(c) ? ['This one has a gap in its surface that the printer can’t take. Filming again, slower, usually fixes it.'] : [])];

  function paint() {
    const m = made.get(key()), c = scaledCheck(m), p = q('#fg-panel'); q('#fg-bar').innerHTML = bar(step);
    q('#fg-stage').style.display = asking ? 'none' : ''; // nothing to look at yet
    if (asking) {
      p.innerHTML = `<h2 tabindex="-1">They’re sitting down. What about the seat?</h2><p class="muted">A stool, a box or a post can be taken off, so the figurine can sit on the edge of a shelf. A chair’s back or arms can’t.</p><div class="actions"><button class="btn big primary" type="button" data-seat="1">Take the seat off</button><button class="btn big ghost" type="button" data-seat="">Keep the seat</button></div>`;
      p.querySelectorAll('[data-seat]').forEach(b => b.addEventListener('click', () => { opts.seat = !!b.dataset.seat; asking = false; paint(); show(); }));
    } else if (step === 0 && !m) p.innerHTML = `<h2 tabindex="-1">First, we make the figurine</h2><p class="muted">In about two minutes you can turn it round and look at the face, the back and the top. You only pay if you like it.</p>`;
    else if (step === 0) {
      const w = warnings(c);
      p.innerHTML = `<h2 tabindex="-1">Is this how you want it?</h2><p class="muted">What you see here is what gets printed.</p>
        <div class="fg-look" role="group" aria-label="Look at">${[['front', 'Front'], ['face', 'Face'], ['back', 'Back'], ['top', 'Top']].map(([k, t]) => `<button class="btn" type="button" data-look="${k}"${m ? '' : ' disabled'}>${t}</button>`).join('')}</div>
        <details class="drop" id="fg-more"${more ? ' open' : ''}><summary><span class="day-name">How it’s made</span><span class="day-count">${OPT.filter(([k]) => opts[k]).map(x => x[1]).join(', ')}</span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></summary><div class="mp-opts" role="group" aria-label="How it’s made">${OPT.map(([k, t, d]) => `<label class="mp-opt"><input type="checkbox" data-opt="${k}"${opts[k] ? ' checked' : ''}${m ? '' : ' disabled'}><span><b>${t}</b><span class="muted">${d}</span></span></label>`).join('')}</div></details>
        ${c && !opts.thicken && c.prep?.thinCells ? '<p class="callout warn">Some parts are thinner than the printer can make strong, so they may break. “Thicken thin parts” fixes that.</p>' : ''}
        ${c?.seat === false ? '<p class="callout warn">No seat was found under them, so nothing was taken off. It works for a stool, a box or a post, not for a chair’s back or arms.</p>' : ''}
        ${w.map(t => `<p class="callout warn">${t}</p>`).join('')}
        <div class="actions"><button class="btn big primary" type="button" id="fg-next"${m && good(c) ? '' : ' disabled'}>It looks right</button><a class="btn big ghost" href="#/figurine">Not right? Film it again</a></div>`;
      q('#fg-more').addEventListener('toggle', e => { more = e.target.open; });
      p.querySelectorAll('[data-look]').forEach(b => b.addEventListener('click', () => view?.look(b.dataset.look))); p.querySelectorAll('[data-opt]').forEach(i => i.addEventListener('change', () => { opts[i.dataset.opt] = i.checked; order = null; try { localStorage.setItem(OPTS, JSON.stringify({ ...opts, grass: undefined, costume: undefined, seat: undefined })); } catch {} if (made.has(key())) { show(); } else { paint(); show(); } })); q('#fg-next').addEventListener('click', () => go(1));
    } else if (step === 1) {
      p.innerHTML = `<h2 tabindex="-1">How big?</h2><fieldset class="method"><legend>Height${opts.stand ? ', stand included' : ''}</legend>${SIZES.map(([v, t, d]) => `<label class="method-opt"><input type="radio" name="fg-size" value="${v}"${!own && v === mm ? ' checked' : ''}><span class="m-title">${t}, ${v / 10} cm</span><span class="m-eta">${made.size ? `about ${usd(guess(made, v, tag()))}` : ''}</span><span class="m-note">${d[0].toUpperCase() + d.slice(1)}</span></label>`).join('')}<label class="method-opt"><input type="radio" name="fg-size" value="own"${own ? ' checked' : ''}><span class="m-title">Your own size</span><span class="m-eta">${own && made.size ? `about ${usd(guess(made, mm, tag()))}` : ''}</span><span class="m-note">To match a figurine you have, or to fit a space</span></label></fieldset>
        ${own ? `<label class="field"><span>Height in millimetres, 50 to 200</span><input id="fg-own" type="number" inputmode="numeric" min="50" max="200" step="1" value="${mm}"></label><p class="fine">Someone sitting is shorter than standing. To match a standing figurine, give the height they’d have sitting down.</p>` : ''}
        ${c?.longestMm > 200 ? '<p class="callout warn">At this height it’s wider than the 20 cm the printer can make. Pick a smaller size.</p>' : ''}<p class="fine">Bigger keeps more of the face. Shipping in the US is included. ${m ? 'The exact price comes next: to get it, your 3D model is sent to the company that prints it.' : 'Working out this size…'}</p>
        <div class="actions"><button class="btn big primary" type="button" id="fg-next"${m && good(c) && c.longestMm <= 200 ? '' : ' disabled'}>${m ? 'Go on' : 'Working out this size…'}</button><button class="btn big ghost" type="button" id="fg-back">Back</button></div>`;
      p.querySelectorAll('[name=fg-size]').forEach(r => r.addEventListener('change', () => { own = r.value === 'own'; if (!own) mm = +r.value; order = null; paint(); (own ? q('#fg-own') : p.querySelector(`[name=fg-size][value="${mm}"]`))?.focus(); }));
      // drawn again only if the number has to be put right, or is too wide to print: doing it always lost the click on Go on that ended the typing
      const wide = () => scaledCheck(made.get(key()))?.longestMm > 200, was = wide(); q('#fg-own')?.addEventListener('input', e => { const v = +e.target.value; if (!Number.isInteger(v) || v < 50 || v > 200) return; mm = v; order = null; const eta = p.querySelector('[name=fg-size][value=own]').closest('label').querySelector('.m-eta'); if (made.size) eta.textContent = `about ${usd(guess(made, mm, tag()))}`; });
      q('#fg-own')?.addEventListener('change', e => { const v = Math.min(200, Math.max(50, Math.round(+e.target.value) || 100)); if (v === mm && +e.target.value === v && wide() === was) return; mm = v; order = null; paint(); });
      q('#fg-next').addEventListener('click', () => { go(2); price(); }); q('#fg-back').addEventListener('click', () => go(0));
    } else {
      const t = own ? 'Your own size' : SIZES.find(([v]) => v === mm)[1], ready = order?.status === 'quoted';
      p.innerHTML = `<h2 tabindex="-1">Your order</h2><dl class="fg-sum"><div><dt>${esc(j.name)}</dt><dd>${t}, ${mm / 10} cm${opts.hollow ? ', hollow' : ''}${opts.thicken ? ', thin parts thickened' : ''}${opts.stand ? ', on a stand' : ''}${opts.seat ? ', seat taken off' : ''}${opts.grass ? ', shoes built for grass' : ''}${opts.costume ? ', costume head as scanned' : ''}</dd></div><div><dt>Shipping in the US</dt><dd>Included</dd></div><div><dt>When</dt><dd>${LEAD}</dd></div><div class="fg-total"><dt>Total</dt><dd>${ready ? usd(order.price) : order?.status === 'closed' ? `about ${usd(guess(made, mm, tag()))}` : order ? 'Not available' : '<span class="muted">Getting the exact price…</span>'}</dd></div></dl>
        ${order?.status === 'closed' ? '<p class="callout"><strong>Ordering isn’t open yet.</strong> Your scan is kept, so you can come back and order this one later.</p>' : order?.status === 'failed' ? `<p class="callout bad" role="alert"><strong>The printer can’t take this one.</strong> ${esc(order.reason || '')}</p>` : `
        <ol class="fg-after"><li>You pay and give the address on Stripe’s secure page.</li><li>We check your model by eye. If it won’t print well, you get your money back.</li><li>We print it and ship it, and email you when it’s on its way.</li></ol>
        <div class="callout fg-policy"><strong>It’s made just for you, so it can’t be returned.</strong> You can cancel for a full refund until we start printing. If it arrives broken, tell us within 7 days with photos of it and its box, and we reprint it. Details are in the terms.</div>
        <label class="mp-opt"><input type="checkbox" id="fg-ok2"${agreed2 ? ' checked' : ''}><span><b>I’ve looked at it all round</b><span class="muted">It’s printed as shown here. No refunds for a change of mind once printing starts.</span></span></label>
        <label class="mp-opt"><input type="checkbox" id="fg-ok"${agreed ? ' checked' : ''}><span><b>I’m allowed to have this made</b><span class="muted">It’s me, or the person in it said yes. For a child, I’m their parent or guardian, or have that person’s OK.</span></span></label>`}
        ${ready && !order.atCost ? '<form class="actions" id="fg-code"><label class="field"><span>Discount code</span><input type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40"></label><button class="btn" type="submit">Apply</button></form>' : ready ? '<p class="callout" role="status"><strong>Beta price.</strong> You pay only what the print, its shipping and the card fee cost.</p>' : ''}
        <p class="error" id="fg-err" role="alert">${esc(note)}</p>
        <div class="actions">${order?.status === 'closed' || order?.status === 'failed' ? '' : `<button class="btn big primary" type="button" id="fg-pay"${ready ? '' : ' disabled'}>${ready ? `Pay ${usd(order.price)}` : 'Getting the price…'}</button>`}<button class="btn big ghost" type="button" id="fg-back">Back to sizes</button></div>`;
      q('#fg-ok')?.addEventListener('change', e => { agreed = e.target.checked; if (agreed && agreed2) q('#fg-err').textContent = ''; }); q('#fg-ok2')?.addEventListener('change', e => { agreed2 = e.target.checked; if (agreed && agreed2) q('#fg-err').textContent = ''; }); q('#fg-back').addEventListener('click', () => go(1)); q('#fg-pay')?.addEventListener('click', pay); q('#fg-code')?.addEventListener('submit', code);
    }
  }
  async function price() { // sent to the printer for its price; the model sent is the one that gets printed
    if (order && order.mm === mm && order.status === 'quoted') return paint();
    const size = mm, m = made.get(key()), c = scaledCheck(m, size); order = null; paint();
    try {
      if (!(await shop()).open) { order = { status: 'closed', mm }; return alive && step === 2 && paint(); }
      let o = await api(`?job=${j.id}&mm=${size}&longest=${Math.ceil(Math.max(size, c.longestMm))}`, { method: 'POST', headers: { 'content-type': 'model/gltf-binary' }, body: m.blob }); const id = o.id;
      for (let k = 0; k < 100 && alive && size === mm; k++) { o = await api(`/${id}`); if (o.status !== 'pricing') break; await new Promise(r => setTimeout(r, 4000)); }
      if (!alive || size !== mm) return; if (o.status === 'pricing') throw new Error('The price is taking longer than it should. Go back and try again.');
      order = o; if (step === 2) paint();
    } catch (e) { if (!alive || size !== mm) return; order = { status: 'failed', reason: e.message, mm }; if (step === 2) paint(); }
  }
  async function code(e) {
    e.preventDefault(); const v = q('#fg-code input').value.trim(), b = q('#fg-code button'), mine = order; if (!v) return; b.disabled = true;
    try { const o = await api(`/${mine.id}/code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: v }) }); if (!alive || order !== mine) return; order = o; note = ''; paint(); q('#fg-pay')?.focus(); }
    catch (x) { if (!alive || order !== mine) return; b.disabled = false; q('#fg-err').textContent = x.message; q('#fg-code input').focus(); }
  }
  async function pay() {
    const b = q('#fg-pay'); if (!agreed || !agreed2) { q('#fg-err').textContent = 'Please tick both boxes above first.'; q(agreed ? '#fg-ok2' : '#fg-ok').focus(); return; }
    b.disabled = true; b.textContent = 'Opening the payment page…';
    try { const { url } = await api(`/${order.id}/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agreed: true }) }); keepOrder({ ...order, name: j.name, job: j.id }); location.href = url; }
    catch (e) { note = e.message; paint(); }
  }
  // someone sitting: asked before it's made, as each time takes a minute or more
  paint(); fetch(viewUrl).then(r => r.json()).then(v => { cover = coverage(v); if (v.sat) { more = true; asking = true; } }).catch(() => {}).finally(() => { if (!alive) return; paint(); if (!asking) show(); });
  return () => { alive = false; endProgress(); window.__splatifyGenerating = false; stopJob?.(); worker?.terminate(); view?.destroy(); };
}

const PATH = [['paid', 'Ordered and paid'], ['check', 'We check your model by eye'], ['printing', 'Being printed'], ['shipped', 'Shipped']], AT = { paid: 1, printing: 2, shipped: 4 };
// Following an order. Returns a function that stops asking.
export function renderOrder(el, id) {
  let alive = true, timer = null, tries = 0; el.innerHTML = '<p class="muted">Finding your order…</p>';
  const ask = async () => {
    let o; try { o = await api(`/${id}`); } catch (e) { if (alive && (e.status === 404 || !el.querySelector('.pass'))) el.innerHTML = `<div class="pass"><h1 class="mp-title">No order here</h1><p class="muted">${esc(e.message)}</p><a class="btn big" href="#/figurine">Figurines</a></div>`; if (alive && e.status !== 404) timer = setTimeout(ask, 10000); return; }
    if (!alive) return; const unpaid = ['pricing', 'quoted', 'failed'].includes(o.status), coming = unpaid && tries < 20; keepOrder(o); // back from paying, Stripe's word can take a few seconds
    el.innerHTML = `<div class="pass"><h1 class="mp-title">${o.status === 'refunded' ? 'This order was refunded' : o.status === 'shipped' ? `${esc(o.name)} is on the way` : unpaid ? (coming ? 'Confirming your payment…' : 'This order isn’t paid for yet') : 'Thank you. It’s ordered.'}</h1><p class="muted">${esc(o.name)}, ${o.mm / 10} cm figurine${o.price ? `, ${usd(o.price)}` : ''}</p>
      ${unpaid ? (coming ? '<p class="fine">This takes a few seconds.</p>' : `<p class="fine">If you did pay, your receipt is in your email and this page will catch up. Otherwise, nothing was charged.</p><a class="btn big primary" href="#/s/${o.job}/figurine">Back to the figurine</a>`) : o.status === 'refunded' ? '<p>The money goes back to the card you paid with, usually within 5 to 10 days.</p>' : `<ol class="steps" aria-label="Progress">${PATH.map(([, t], i) => `<li class="${i < AT[o.status] ? 'done' : i === AT[o.status] ? 'now' : ''}"><span class="mark">${i < AT[o.status] ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>' : ''}</span>${t}</li>`).join('')}</ol>${o.tracking ? `<a class="btn big primary" href="${esc(o.tracking)}" rel="noopener" target="_blank">Track the parcel</a>` : `<p class="fine">${LEAD} We email you when it ships. This page is yours to keep: bookmark it, or find it under Figurines on this device.</p>`}`}</div>`;
    if (coming) { tries++; timer = setTimeout(ask, 3000); } else if (!['shipped', 'refunded'].includes(o.status)) timer = setTimeout(ask, 60000);
  };
  ask(); return () => { alive = false; clearTimeout(timer); };
}

// The owner's list: check the model, order the print from Otto, and say where each one has got to.
export async function renderOrders(el, { toast }) {
  let list; try { list = (await api('')).orders; } catch { el.innerHTML = '<div class="pass"><h1 class="mp-title">Orders</h1><p class="muted">Sign in with the owner’s account to see these.</p></div>'; return; }
  const WORD = { paid: 'Paid. The print isn’t ordered yet', printing: 'Being printed', shipped: 'Shipped', refunded: 'Refunded' };
  // paying orders nothing from the printer: each step is the owner's, and its button tells the buyer (the owner took the buttons for questions already answered, 2026-12-30)
  const TODO = { paid: o => `<ol class="fg-after"><li>Download the model and look at it all round.</li><li>Order the print on the printer’s site. The model is already there, named “splatify order ${o.id}”. Send it to the address in Stripe.</li><li>Come back and tap the button, so the buyer’s page says it’s being printed.</li></ol><button class="btn primary" type="button" data-to="printing">Mark as being printed</button>`,
    printing: () => '<p class="fine">When the printer has sent it, add the tracking link if there is one and tap the button. The buyer gets an email.</p><label class="field"><span>Tracking link (optional)</span><input type="url" inputmode="url" placeholder="https://" data-track></label><button class="btn primary" type="button" data-to="shipped">Mark as shipped</button>' };
  const CANCEL = '<details class="tips-fold"><summary>Cancel this order</summary><div class="actions"><p class="fine">Refund the payment in Stripe first. This button moves no money: it only makes the buyer’s page say the order was refunded.</p><button class="btn" type="button" data-to="refunded">Mark as refunded</button></div></details>';
  el.innerHTML = `<div class="pass"><h1 class="mp-title">Orders</h1><p class="muted">${list.filter(o => o.status === 'paid').length} to order from the printer.</p></div>${list.map(o => `<section class="mp-card" data-id="${o.id}"><div class="pass-head"><img class="thumb" src="/api/jobs/${o.job}/pic.jpg" alt=""><div><h2>${esc(o.name)}, ${o.mm / 10} cm</h2><p class="muted">${WORD[o.status]} · ${new Date(o.createdAt).toLocaleDateString()} · ${usd(o.price)}</p></div></div>
    <div class="mp-row"><a class="btn" href="/api/orders/${o.id}/model" aria-label="Download the model">Download</a><a class="btn" href="#/s/${o.job}">See the Splat</a></div>${o.payment ? `<a class="btn ghost" target="_blank" rel="noopener" href="https://dashboard.stripe.com/payments/${encodeURIComponent(o.payment)}">Address and payment in Stripe</a>` : ''}
    ${TODO[o.status]?.(o) || ''}${o.next.includes('refunded') ? CANCEL : ''}</section>`).join('') || '<p class="muted">No orders yet.</p>'}`;
  // the pause switch: nothing that costs money is started while it's on (new scans, kept videos, print prices)
  const pause = (body) => fetch('/api/pause', body ? { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}).then(r => { if (!r.ok) throw new Error('That didn’t save. Try again.'); return r.json(); });
  pause().then(({ paused }) => {
    el.insertAdjacentHTML('beforeend', `<section class="mp-card"><h2>Emergency stop</h2><label class="mp-opt"><input type="checkbox" id="fg-pause"${paused ? ' checked' : ''}><span><b>Pause new scans for everyone</b><span class="muted">Leave this off. Storing scans and videos costs you a little each time, so if someone ever floods the site, turn it on to stop new ones. Splats already made still open, and orders still work.</span></span></label></section>`);
    el.querySelector('#fg-pause').addEventListener('change', async e => { const i = e.target; i.disabled = true; try { toast((await pause({ on: i.checked })).paused ? 'New scans are paused' : 'New scans are open'); } catch (x) { i.checked = !i.checked; toast(x.message); } i.disabled = false; });
  }).catch(() => {});
  el.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', async () => { const box = b.closest('[data-id]'); b.disabled = true; try { await api(`/${box.dataset.id}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: b.dataset.to, tracking: box.querySelector('[data-track]')?.value }) }); toast('Saved'); renderOrders(el, { toast }); } catch (e) { toast(e.message); b.disabled = false; } }));
}
