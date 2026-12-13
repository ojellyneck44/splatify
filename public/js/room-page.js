// Printing a room (the Model export page, js/print-page.js, for a room whose walls were found): how big the real one is, from
// one side the user measured; the scale to print at; and the printer, so a larger model is cut into pieces that fit it.
import { roomSpans } from './room.js?v=2';
const UNITS = { m: ['metres', 1], cm: ['centimetres', 0.01], ft: ['feet', 0.3048], in: ['inches', 0.0254] };
const SCALES = [[12, '1:12', 'doll’s house'], [24, '1:24', 'half of that'], [48, '1:48', 'quarter inch'], [87, '1:87', 'model trains']];
export const PRINTERS = { one: ['In one piece, whatever the size', null], 180: ['180 × 180 × 180 mm', [180, 180, 180]], 220: ['220 × 220 × 250 mm', [220, 220, 250]], prusa: ['250 × 210 × 220 mm', [250, 210, 220]], 256: ['256 × 256 × 256 mm', [256, 256, 256]], 300: ['300 × 300 × 300 mm', [300, 300, 300]], own: ['My printer’s size…', null] };

// "2.45", "2,45", 8'2", 8 ft 2 1/2 in -> metres, or null. unit: what a bare number is in.
export function readLength(text, unit = 'm') {
  const t = String(text).trim().toLowerCase().replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/,/g, '.'), num = s => { const f = s.trim().match(/^(\d*\.?\d+)?(?:\s*(\d+)\/(\d+))?$/); return f && (f[1] || f[2]) ? +(f[1] || 0) + (f[2] ? f[2] / f[3] : 0) : NaN; };
  let m = t.match(/^([\d.]+)\s*(?:'|ft|feet|foot)\s*(?:([\d./ ]+?)\s*(?:"|''|in|inch|inches)?)?$/), v;
  if (m) v = +m[1] * 0.3048 + (m[2] ? num(m[2]) * 0.0254 : 0); else if ((m = t.match(/^([\d./ ]+?)\s*(m|cm|mm|in|"|inches)?$/))) v = num(m[1]) * ({ m: 1, cm: 0.01, mm: 0.001, in: 0.0254, '"': 0.0254, inches: 0.0254 }[m[2]] ?? UNITS[unit][1]);
  return Number.isFinite(v) && v > 0.2 && v < 100 ? v : null;
}
// shape: view.json's; side: 0 height, 1 longer side, 2 shorter; metres: that side in the real room; scale: 24 for 1:24.
// { mmPer (print millimetres for one splat unit), room: [long, short, high] in metres, print: the same in mm }
export function sizesOf(shape, { side, metres, scale }) {
  const [a, up, b] = roomSpans(shape), u = [Math.max(a, b), Math.min(a, b), up], per = metres / [up, u[0], u[1]][side], room = u.map(v => v * per);
  return { mmPer: 1000 * per / scale, room, print: room.map(v => 1000 * v / scale) };
}
// The height a phone is usually held at while filming, about 1.5 m over the floor, says roughly how big the room is until it's measured.
export function guessHeight(view) {
  const { ax, planes } = view.shape, floor = planes.find(p => p.axis === 1 && p.side < 0)?.at, hs = (view.cams || []).map(({ R, t }) => [0, 1, 2].reduce((s, i) => s - ax[1][i] * (R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2]), 0)).sort((x, y) => x - y);
  const eye = floor == null || !hs.length ? 0 : hs[hs.length >> 1] - floor, m = eye > 0 ? 1.5 / eye * roomSpans(view.shape)[1] : 2.5; return Math.round(20 * Math.min(6, Math.max(1.8, m))) / 20;
}

export function mountRoom(el, j, view, { run, save, toast }) {
  const KEY = `splatlet.real.${j.id}`, read = k => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } }, guess = guessHeight(view), home = /-(US|LR|MM)$/i.test(navigator.language) ? 'ft' : 'm';
  const st = { side: 0, unit: home, scale: 24, printer: 'one', own: [220, 220, 250], thicken: false, ...read('splatlet.roomprint'), ...read(KEY) }; st.text ??= ''; let made = null, turn = 0;
  const f = (m, d = 2) => (st.unit === 'ft' || st.unit === 'in' ? (n => `${Math.floor(n / 12)}′ ${n % 12}″`)(Math.round(m / 0.0254)) : `${m.toFixed(d)} m`);
  el.innerHTML = `
    <h2 id="mp-print-h">Print it</h2>
    <p class="muted">Your room like a doll’s house: solid walls and floor, open at the top, in full colour.</p>
    <fieldset class="rm-set"><legend>The real room</legend>
      <p class="muted">Measure one side with a tape and the model is made to scale.</p>
      <div class="rm-row">
        <label class="field"><span>Side</span><select data-k="side"><option value="0">Floor to ceiling</option><option value="1">Longer side</option><option value="2">Shorter side</option></select></label>
        <label class="field"><span>Measured</span><input type="text" inputmode="text" autocomplete="off" data-k="text" aria-describedby="rm-real"></label>
        <label class="field"><span>Unit</span><select data-k="unit">${Object.entries(UNITS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
      </div><p class="rm-note" id="rm-real" aria-live="polite"></p></fieldset>
    <fieldset class="rm-set"><legend>Scale</legend>
      <div class="rm-scales">${SCALES.map(([n, t, d]) => `<label class="method-opt"><input type="radio" name="rm-scale" value="${n}"><span class="m-title">${t}</span><span class="m-sub">${d}</span></label>`).join('')}
        <label class="field rm-own"><span>Any: 1 to</span><input type="number" min="4" max="500" step="any" data-k="scale"></label></div></fieldset>
    <fieldset class="rm-set"><legend>Printer</legend>
      <label class="field"><span>Largest print it can make</span><select data-k="printer">${Object.entries(PRINTERS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <div class="rm-row" data-own hidden>${['Width', 'Depth', 'Height'].map((t, i) => `<label class="field"><span>${t}, mm</span><input type="number" min="80" max="1000" data-own-i="${i}"></label>`).join('')}</div>
      <label class="mp-opt"><input type="checkbox" data-k="thicken"><span><b>Thicken thin parts</b><span class="muted">Table legs, lamps and leaves thinner than 1.5 mm grown so they print and don’t snap</span></span></label></fieldset>
    <p class="rm-note" id="rm-print" aria-live="polite"></p>
    <button class="btn primary big" type="button" data-make>Make the model</button>
    <div class="mp-result" data-out hidden></div>
    <div class="mp-files" data-files hidden></div>`;
  const $ = s => el.querySelector(s), bed = () => (st.printer === 'own' ? st.own.map(Number) : PRINTERS[st.printer]?.[1]);
  const metres = () => readLength(st.text, st.unit), now = () => sizesOf(view.shape, { side: st.text ? +st.side : 0, metres: metres() ?? guess, scale: +st.scale });
  const fits = (p, b) => !b || (Math.max(p[0], p[1]) + 6 <= Math.max(b[0], b[1]) && Math.min(p[0], p[1]) + 6 <= Math.min(b[0], b[1]) && p[2] + 3 <= b[2]);
  const paint = () => {
    el.querySelectorAll('[data-k]').forEach(i => { if (i === document.activeElement && i.type !== 'checkbox' && i.tagName !== 'SELECT') return; if (i.type === 'checkbox') i.checked = !!st[i.dataset.k]; else i.value = st[i.dataset.k]; }); el.querySelectorAll('[name=rm-scale]').forEach(i => { i.checked = +i.value === +st.scale; });
    el.querySelectorAll('[data-own-i]').forEach(i => { if (i !== document.activeElement) i.value = st.own[+i.dataset.ownI]; }); $('[data-own]').hidden = st.printer !== 'own';
    const bad = !!st.text && metres() == null, n = now(), mm = n.print.map(Math.round), input = $('[data-k=text]'); input.placeholder = st.unit === 'ft' ? '8′ 2″' : st.unit === 'in' ? '98' : st.unit === 'cm' ? '245' : '2.45'; input.setAttribute('aria-invalid', bad);
    $('#rm-real').textContent = bad ? 'That doesn’t read as a length. Try 2.45, or 8′ 2″.' : `${st.text ? 'So the room is' : 'Not measured yet. Going by how high a phone is held, it’s roughly'} ${f(n.room[0])} × ${f(n.room[1])}, ${f(n.room[2])} high.`;
    const ok = !bad && +st.scale >= 4 && mm[0] >= 40 && mm[0] <= 1500, b = bed(), whole = fits(n.print, b); $('#rm-print').textContent = !(+st.scale >= 4) ? 'Pick a scale.' : mm[0] < 40 ? 'Too small to print at that scale.' : mm[0] > 1500 ? 'Larger than 1.5 m: pick a smaller scale.' : `At 1:${+st.scale} the model is ${mm[0]} × ${mm[1]} mm, ${mm[2]} mm high.${whole ? '' : ' Too large for that printer, so it’s cut into pieces that fit, with the seams where they show least.'}`;
    const go = $('[data-make]'); go.disabled = !ok; go.textContent = whole ? 'Make the model' : 'Cut it into pieces';
  };
  const changed = () => { const { text, side, unit, ...rest } = st; localStorage.setItem(KEY, JSON.stringify({ text, side, unit })); localStorage.setItem('splatlet.roomprint', JSON.stringify({ ...rest, unit })); turn++; made = null; $('[data-out]').hidden = $('[data-files]').hidden = true; paint(); };
  el.addEventListener('input', e => { const t = e.target; if (t.dataset.k) st[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value; else if (t.name === 'rm-scale') st.scale = +t.value; else if (t.dataset.ownI) st.own[+t.dataset.ownI] = +t.value || 220; else return; changed(); });
  const line = (good, text) => `<li class="${good ? 'ok' : 'warn'}">${text}</li>`;
  $('[data-make]').addEventListener('click', async () => {
    const n = now(), b = bed(), pieces = !fits(n.print, b), mine = ++turn, go = $('[data-make]'), out = $('[data-out]'), print = { mmPer: n.mmPer, sizeMm: Math.max(...n.print), thicken: !!st.thicken, hollow: false, stand: false, ...(pieces ? { bed: b } : {}) };
    go.disabled = true; out.hidden = false; $('[data-files]').hidden = true; out.innerHTML = `<p class="muted">${pieces ? 'Finding where to cut…' : 'Making the model…'} <span data-p>0%</span></p>`;
    try {
      const r = await run({ format: 'check', print }, p => { const e = out.querySelector('[data-p]'); if (e && mine === turn) e.textContent = `${Math.round(100 * p)}%`; }); if (mine !== turn) return; made = print;
      if (pieces) {
        const bad = r.pieces.filter(p => p.check.openEdges || p.check.pinchedEdges || p.check.pieces !== 1), over = r.pieces.filter(p => { const s = p.check.size; return s[2] > b[2] + 0.5 || Math.max(s[0], s[1]) > Math.max(b[0], b[1]) + 0.5 || Math.min(s[0], s[1]) > Math.min(b[0], b[1]) + 0.5; }), cm3 = r.pieces.reduce((s, p) => s + p.check.volume, 0) / 1000, url = URL.createObjectURL(r.map);
        out.innerHTML = `<img class="rm-map" alt="The room from above, with its ${r.pieces.length} numbered pieces" src="${url}"><ul class="mp-check">${line(!bad.length, bad.length ? `Pieces ${bad.map(p => p.name).join(', ')} need repair in your slicer` : `${r.pieces.length} pieces, each closed and ready to print`)}${over.length ? line(false, `Pieces ${over.map(p => p.name).join(', ')} are a little too large for that printer`) : line(true, 'Every piece fits your printer')}${line(true, `${cm3.toFixed(0)} cm³ in all`)}${line(true, 'Seams follow lines in the floor and the edges of furniture. The joints slope inside the floor and walls, so the pieces overlap: slide them together on a flat table')}</ul>`;
      } else { const c = r.check, ok = c.pieces === 1 && !c.openEdges && !c.pinchedEdges; out.innerHTML = `<ul class="mp-check">${line(ok, ok ? 'Ready to print: one closed piece, no holes in its surface' : 'Needs repair in your slicer')}${line(true, `${c.size.map(v => Math.round(v)).join(' × ')} mm, ${(c.volume / 1000).toFixed(0)} cm³`)}${c.longestMm <= 200 ? line(true, `About $${c.estimateUsd.toFixed(0)} from a printing service, plus shipping`) : ''}</ul>`; }
      const files = $('[data-files]'); files.hidden = false; files.innerHTML = pieces ? '<button class="btn primary big" type="button" data-get="3mf">Download the pieces in colour (3MF)</button><div class="mp-row"><button class="btn" type="button" data-get="stl">Shapes only (STL)</button></div><p class="fine">A zip with a file for each piece and the numbered plan.</p>' : '<button class="btn primary big" type="button" data-get="3mf">Download 3MF (colour)</button><div class="mp-row"><button class="btn" type="button" data-get="stl">STL (shape only)</button><button class="btn" type="button" data-get="glb">GLB</button></div>';
    } catch (e) { if (e.message !== 'stopped' && mine === turn) out.innerHTML = `<p class="error">The model couldn’t be made: ${String(e.message).replace(/[&<>]/g, '')}</p>`; } finally { if (mine === turn) paint(); }
  });
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-get]'); if (!b || !made) return; const label = b.textContent, format = b.dataset.get, all = el.querySelectorAll('[data-get]'); all.forEach(x => { x.disabled = true; });
    try { const r = await run({ format, print: made }, p => { b.textContent = `Writing… ${Math.round(100 * p)}%`; }); save(r.blob, `${j.name} 1-${+st.scale}${made.bed ? ` pieces ${format}.zip` : `.${format}`}`); }
    catch (x) { if (x.message !== 'stopped') toast(`The file couldn’t be made: ${x.message}`); } finally { all.forEach(x => { x.disabled = false; }); b.textContent = label; }
  });
  paint();
}
