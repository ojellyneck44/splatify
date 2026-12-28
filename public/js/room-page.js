// Printing a room (the Model export page, js/print-page.js, for a room whose walls were found): how big the real one is, from
// one side the user measured; the scale to print at; and the printer, so a larger model is cut into pieces that fit it.
import { roomSpans } from './room.js?v=15';
import { mountWait } from './ghost.js?v=1';
import { planOf } from './room-plan.js?v=48';
import { readLength, UNITS } from './to-scale.js?v=1'; export { readLength };
const SCALES = [[87, 'Small'], [48, 'Medium'], [24, 'Large'], [12, 'Doll’s house']];
// Named as people know them. A resin printer brings its own, finer joints; the first fits on nearly every home printer
export const PRINTERS = { common: ['Most home printers (220 mm)', [220, 220, 250]], a1mini: ['Bambu Lab A1 mini', [180, 180, 180]], bambu: ['Bambu Lab A1, P1 or X1', [256, 256, 256]], ender: ['Creality Ender 3', [220, 220, 250]], prusa: ['Prusa MK4 or MK3', [250, 210, 220]], big: ['Large printers (300 mm)', [300, 300, 300]], mars: ['Small resin printer', [143, 89, 165], 'resin'], saturn: ['Medium resin printer', [218, 123, 220], 'resin'], jupiter: ['Large resin printer', [300, 165, 300], 'resin'], own: ['Another size…', null], one: ['A print service, in one piece', null] };

// shape: view.json's; side: 0 height, 1 longer side, 2 shorter; metres: that side in the real room; scale: 24 for 1:24.
const WHAT = [['in', 'Furnished', 'Everything fixed in its place'], ['apart', 'Furniture separate', 'Every chair, table and counter loose, to arrange or paint'], ['out', 'Empty rooms', 'Just the walls and floor']];
const HOW = [['in', 'Fixed in place'], ['apart', 'Loose'], ['out', 'Left out']];
// The joints' play, from too tight to too loose.
const FIT = [[-1, 'Tighter'], [0, 'Usual'], [1, 'Looser']];
// { mmPer (print millimetres for one splat unit), room: [long, short, high] in metres, print: the same in mm }
export function sizesOf(shape, { side, metres, scale }) {
  const [a, up, b] = roomSpans(shape), u = [Math.max(a, b), Math.min(a, b), up], per = metres / [up, u[0], u[1]][side], room = u.map(v => v * per), E = shape.house?.edges;
  // printed, a wall 2.5 mm thick (mesh-worker.js) stands outside all round, and a house's outline may reach past its box: a printer's plate has to hold that too
  const far = (k, v) => { if (!E) return v; const q = E.flatMap(e => [e[k], e[k + 2]]); return Math.max(...q) - Math.min(...q); }, out = [far(0, a), far(1, b)].map(v => 1000 * v * per / scale + 5).sort((x, y) => y - x);
  return { mmPer: 1000 * per / scale, room, sizeMm: 1000 * room[0] / scale, print: [...out, 1000 * room[2] / scale] };
}
// The height a phone is held at on the eye-level lap (the top quarter of the filming: half of a room's is done at knee height, which made one 4 m high), about 1.5 m over the floor, says roughly how big the room is until it's measured.
export function guessHeight(view) {
  const { ax, planes } = view.shape, floor = planes.find(p => p.axis === 1 && p.side < 0)?.at, hs = (view.cams || []).map(({ R, t }) => [0, 1, 2].reduce((s, i) => s - ax[1][i] * (R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2]), 0)).sort((x, y) => x - y);
  const eye = floor == null || !hs.length ? 0 : hs[Math.floor(0.75 * (hs.length - 1))] - floor, m = eye > 0 ? 1.5 / eye * roomSpans(view.shape)[1] : 2.5; return Math.round(20 * Math.min(6, Math.max(1.8, m))) / 20;
}

// The sides that can be measured: those with a surface found at both ends (a ceiling with nothing on it may not be). [[side, words]]
export function sidesOf({ planes, ...shape }) {
  const both = a => planes.filter(p => p.axis === a).length === 2, [a, , b] = roomSpans({ planes, ...shape }), [long, short] = a >= b ? [0, 2] : [2, 0];
  return [[0, 'Floor to ceiling', 1], [1, 'Longer side', long], [2, 'Shorter side', short]].filter(([, , axis]) => both(axis)).map(([side, words]) => [side, words]);
}

export function mountRoom(el, j, view, { run, save, toast }) {
  const KEY = `splatlet.real.${j.id}`, read = k => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } }, guess = guessHeight(view), home = /-(US|LR|MM)$/i.test(navigator.language) ? 'ft' : 'm';
  const st = { all: 'apart', at: [], ceiling: false, side: 0, unit: home, scale: 48, printer: 'common', own: [220, 220, 250], thicken: false, lines: true, fit: 0, ...read('splatlet.roomprint'), ...read(KEY) }; st.text ??= ''; if (!st.v) Object.assign(st, { v: 2, printer: 'common', all: 'apart' }); /* saved by the page before this one, whose printer was "one piece" until changed */ if (!PRINTERS[st.printer]) st.printer = 'common'; const sides = sidesOf(view.shape); if (!sides.some(([s]) => s === +st.side)) { st.side = sides[0]?.[0] ?? 0; st.text = ''; } let made = null, turn = 0;
  const f = (m, d = 2) => (st.unit === 'ft' || st.unit === 'in' ? (n => `${Math.floor(n / 12)}′ ${n % 12}″`)(Math.round(m / 0.0254)) : `${m.toFixed(d)} m`);
  const drop = (title, note, body) => `<details class="drop"><summary><span class="day-name">${title}</span><span class="day-count" ${note}></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></summary><div class="rm-set rm-in">${body}</div></details>`, file = ([k, t, d]) => `<button class="mp-file" type="button" data-get="${k}" ><b>${t}</b><span>${d}</span></button>`;
  el.innerHTML = `
    <h2 id="mp-print-h">Print it</h2>
    <div class="rm-plan" data-plan hidden></div>
    <fieldset class="rm-set"><legend>What to print</legend>
      <div class="rm-what">${WHAT.map(([v, t, d]) => `<label class="method-opt"><input type="radio" name="rm-what" value="${v}"><span class="m-title">${t}</span><span class="m-sub">${d}</span></label>`).join('')}</div></fieldset>
    <fieldset class="rm-set"><legend>How big</legend>
      <div class="rm-scales">${SCALES.map(([n, t]) => `<label class="method-opt"><input type="radio" name="rm-scale" value="${n}"><span class="m-title">${t}</span><span class="m-sub" data-long="${n}"></span></label>`).join('')}</div></fieldset>
    <fieldset class="rm-set"><legend>Your printer</legend>
      <label class="field"><select data-k="printer" aria-label="Your printer">${Object.entries(PRINTERS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <div class="rm-row" data-own hidden>${['Width', 'Depth', 'Height'].map((t, i) => `<label class="field"><span>${t}, mm</span><input type="number" inputmode="numeric" min="80" max="1000" data-own-i="${i}"></label>`).join('')}</div></fieldset>
    <p class="rm-sum" id="rm-print" aria-live="polite"></p>
    <button class="btn primary big" type="button" data-make>Get the print files</button>
    <div class="mp-result" data-out hidden></div>
    <div class="rm-files" data-files hidden></div>
    ${drop('Exact scale', 'data-sum="real"', `
      <p class="muted">Measure one side of the real room, wall to wall${sides.some(([s]) => s === 0) ? ' or floor to ceiling' : ''}, and the model is made to scale.</p>
      <div class="rm-row">
        <label class="field"><span>Side</span><select data-k="side">${sides.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label class="field"><span>Measured</span><input type="text" inputmode="text" autocomplete="off" data-k="text" aria-describedby="rm-real"></label>
        <label class="field"><span>Unit</span><select data-k="unit">${Object.entries(UNITS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
      </div><p class="rm-note" id="rm-real" aria-live="polite"></p>
      <label class="field rm-own"><span>Scale, 1 to</span><input type="number" min="4" max="500" step="any" data-k="scale"></label>`)}
    ${drop('Extras', 'data-sum="extras"', `
      <label class="mp-opt"><input type="checkbox" data-k="ceiling"><span><b>Add a ceiling</b><span class="muted">A flat lid to lay on top</span></span></label>
      <label class="mp-opt"><input type="checkbox" data-k="thicken"><span><b>Thicken thin parts</b><span class="muted">Anything thinner than 1.5 mm is grown so it doesn’t snap</span></span></label>
      <label class="mp-opt"><input type="checkbox" data-k="lines"><span><b>Engrave the floor’s lines</b><span class="muted">Boards and tiles as fine grooves, on a model in pieces</span></span></label>`)}
    <div class="rm-files"><h3>For 3D apps and AR</h3><div class="mp-list">${[['glb', 'GLB', 'Full colour, for 3D apps, games and the web'], ['usdz', 'USDZ', 'Full colour, for AR on iPhone, iPad and Mac'], ['obj', 'OBJ', 'The shape only, for older 3D apps']].map(file).join('')}</div></div>`;
  const $ = s => el.querySelector(s), bed = () => (st.printer === 'own' ? st.own.map(Number) : PRINTERS[st.printer][1]), material = () => PRINTERS[st.printer][2] || 'filament';
  const short = mm => (st.unit === 'ft' || st.unit === 'in' ? `${Math.round(mm / 25.4)} in` : `${Math.round(mm / 10)} cm`);
  const metres = () => readLength(st.text, st.unit), now = () => sizesOf(view.shape, { side: st.text ? +st.side : 0, metres: metres() ?? guess, scale: +st.scale });
  const fits = (p, b) => !b || (Math.max(p[0], p[1]) + 6 <= Math.max(b[0], b[1]) && Math.min(p[0], p[1]) + 6 <= Math.min(b[0], b[1]) && p[2] + 3 <= b[2]);
  const about = (p, b) => { const n = (w, d) => Math.ceil(p[0] / (w - 12)) * Math.ceil(p[1] / (d - 12)) /* a piece brings its joints */; return Math.min(n(b[0], b[1]), n(b[1], b[0])) * Math.ceil((p[2] + 3) / b[2]); };
  let going = false; const paint = () => {
    el.querySelectorAll('[data-k]').forEach(i => { if (i === document.activeElement && i.type !== 'checkbox' && i.tagName !== 'SELECT') return; if (i.type === 'checkbox') i.checked = !!st[i.dataset.k]; else i.value = st[i.dataset.k]; }); el.querySelectorAll('[name=rm-scale]').forEach(i => { i.checked = +i.value === +st.scale; }); el.querySelectorAll('[name=rm-what]').forEach(i => { i.checked = i.value === st.all; });
    el.querySelectorAll('[data-own-i]').forEach(i => { if (i !== document.activeElement) i.value = st.own[+i.dataset.ownI]; }); $('[data-own]').hidden = st.printer !== 'own';
    const bad = !!st.text && metres() == null, n = now(), mm = n.print.map(Math.round), input = $('[data-k=text]'); input.placeholder = st.unit === 'ft' ? '8′ 2″' : st.unit === 'in' ? '98' : st.unit === 'cm' ? '245' : '2.45'; input.setAttribute('aria-invalid', bad);
    el.querySelectorAll('[data-long]').forEach(e => { const v = n.print[0] * +st.scale / +e.dataset.long; e.textContent = `${short(v)} long`; });
    $('[data-sum=real]').textContent = st.text ? (bad ? '' : 'Measured') : 'Estimated'; $('[data-sum=extras]').textContent = [['ceiling', 'Ceiling'], ['thicken', 'Thickened']].filter(([k]) => st[k]).map(v => v[1]).join(', ');
    $('#rm-real').textContent = bad ? 'That doesn’t read as a length. Try 2.45, or 8′ 2″.' : `${st.text ? 'So the room is' : 'Not measured yet. Going by how high a phone is held, it’s roughly'} ${f(n.room[0])} × ${f(n.room[1])}, ${f(n.room[2])} high.`;
    const ok = !bad && +st.scale >= 4 && mm[0] >= 40 && mm[0] <= 1500, b = bed(), whole = fits(n.print, b); $('#rm-print').textContent = !(+st.scale >= 4) ? 'Pick a size.' : mm[0] < 40 ? 'Too small to print at that size.' : mm[0] > 1500 ? 'Larger than 1.5 m: pick a smaller size.' : `${short(mm[0])} × ${short(mm[1])}, ${short(mm[2])} high. ${whole ? b ? 'Fits your printer in one go.' : 'In one piece.' : `Too big for your printer in one go, so it comes in about ${about(n.print, b)} pieces that lock together like a puzzle. No glue, and the joints don’t show.`}`;
    const go = $('[data-make]'); go.disabled = !ok || going;
  };
  const changed = () => { const { text, side, unit, at, ...rest } = st; localStorage.setItem(KEY, JSON.stringify({ text, side, unit, at })); localStorage.setItem('splatlet.roomprint', JSON.stringify({ ...rest, unit })); turn++; made = null; going = false; $('[data-out]').hidden = true; offer(false); draw(); paint(); };
  // a changed fit goes into the files made next, the fit test or the pieces (cut again by themselves): nothing is put away for it
  el.addEventListener('input', e => { const t = e.target; if (t.name === 'rm-how') { const p = plan?.things.find(v => v.id === chosen); if (p) st.at = [...st.at.filter(c => !same(c, p)), { x: p.x, z: p.z, how: t.value }]; changed(); el.querySelector('[name=rm-how]:checked')?.focus(); return; } if (t.name === 'rm-what') { st.all = t.value; st.at = []; /* one choice for everything takes back the single ones */ } else if (t.dataset.k) st[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value; else if (t.name === 'rm-scale') st.scale = +t.value; else if (t.name === 'rm-fit') { st.fit = +t.value; if (made) made = { ...made, fit: st.fit }; const { text, side, at, ...rest } = st; localStorage.setItem('splatlet.roomprint', JSON.stringify(rest)); return; } else if (t.dataset.ownI) st.own[+t.dataset.ownI] = +t.value || 220; else return; changed(); });
  // the room from above: tap a thing and say what to do with it. chosen: its id, or null for all of it
  let plan = planOf(view.shape), chosen = null; const same = (c, t) => Math.hypot(c.x - t.x, c.z - t.z) < 0.12 * roomSpans(view.shape)[1], howOf = t => st.at.find(c => same(c, t))?.how ?? st.all;
  const draw = () => {
    const box = $('[data-plan]'); box.hidden = !plan; if (!plan) return; const T = plan.things.filter(t => !t.small), t = T.find(v => v.id === chosen), per = now().room[2] / 2.5, pts = P => P.map(p => p.join()).join(' '), how = t && howOf(t); if (!t) chosen = null;
    box.innerHTML = `<svg class="rm-svg" viewBox="0 0 ${plan.w} ${plan.h}" role="group" aria-label="The room from above">${plan.cells.map(c => `<polygon class="rp-floor" points="${pts(c)}"/>`).join('')}${T.map(v => `<g class="rp-thing ${howOf(v)}" data-id="${v.id}" role="button" tabindex="0" aria-pressed="${v === t}" aria-label="${v.name}, ${HOW.find(h => h[0] === howOf(v))[1]}"><title>${v.name}</title>${v.shapes.map(q => `<polygon points="${pts(q.p)}"/>`).join('')}</g>`).join('')}${plan.walls.map(w => `<line class="rp-wall" x1="${w[0]}" y1="${w[1]}" x2="${w[2]}" y2="${w[3]}"/>`).join('')}${(plan.labels || []).map(l => `<text class="rp-name" x="${l.x}" y="${l.y}" font-size="${plan.label}" aria-hidden="true">${l.text}</text>`).join('')}</svg>
      ${t ? `<div class="rm-pick"><p><b>${t.name}</b><span class="muted">${f(t.w * per, 1)} × ${f(t.d * per, 1)}, ${f(t.tall * per, 1)} high</span></p><div class="mp-seg" role="radiogroup" aria-label="What to do with it">${HOW.map(([v, n]) => `<label><input type="radio" name="rm-how" value="${v}"${v === how ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>` : T.length ? '<p class="fine rm-hint">Tap something to choose for it alone</p>' : ''}`;
  };
  const pick = (e, by) => { const g = e.target.closest('.rp-thing'), svg = e.target.closest('.rm-svg'); if (!svg) return; chosen = g && +g.dataset.id !== chosen ? +g.dataset.id : null; draw(); if (by && g) $(`[data-id="${g.dataset.id}"]`)?.focus(); };
  $('[data-plan]').addEventListener('click', e => pick(e)); $('[data-plan]').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.rp-thing')) { e.preventDefault(); pick(e, true); } });
  const showThings = T => { if (!T) return; if (!view.shape.house) plan = planOf(view.shape, T.list); draw(); };
  // the files: the button saves the ones to print; here they are again, in colour, and whole for 3D apps
  const offer = (on, cut = false) => {
    const box = $('[data-files]'); box.hidden = !on; if (!on) return;
    box.innerHTML = `<div class="mp-list">${[['stl', 'Save the print files again', 'STL, for one colour'], ['3mf', 'Print files in full colour', '3MF, for colour printers and print services']].map(file).join('')}</div>
      ${cut ? `<div class="rm-test"><b>Check the fit first</b><p class="muted">Two small parts with the same joints. They should push together by hand and stay. If not, change the fit, then save the print files again.</p><div class="rm-fit">${FIT.map(([v, t]) => `<label class="method-opt"><input type="radio" name="rm-fit" value="${v}"${v === +st.fit ? ' checked' : ''}><span class="m-title">${t}</span></label>`).join('')}</div><button class="btn" type="button" data-get="fittest">Save the fit test</button></div>` : ''}`;
  };
  const asked = () => { const n = now(), b = bed(), pieces = !fits(n.print, b); return { mmPer: n.mmPer, sizeMm: n.sizeMm, thicken: !!st.thicken, floorPlan: false, lines: !!st.lines, ceiling: !!st.ceiling, things: { all: st.all, at: st.at }, hollow: false, stand: false, ...(b ? { plate: b } : {}), ...(pieces ? { bed: b, material: material(), fit: st.fit } : {}) }; };
  // whole and furnished, as it's looked at: whatever the printer
  const asSeen = p => { const { bed, plate, material, ...rest } = p, fix = h => (h === 'apart' ? 'in' : h); return { ...rest, ceiling: false, things: { all: fix(p.things.all), at: p.things.at.map(c => ({ ...c, how: fix(c.how) })) } }; };
  // the model itself, in its colours, as soon as it's made; its files wait in the same queue
  let look = null; const seen = async (mine, print) => {
    const box = $('.rm-stage'), gone = () => mine !== turn || !box.isConnected;
    try { const r = await run({ format: 'glb', print: asSeen(print), look: true }, p => { const e = box.querySelector('[data-q]'); if (e) e.textContent = `${Math.round(100 * p)}%`; }); if (gone()) return; const { mountModel } = await import('./model-view.js?v=7'), v = await mountModel(box, r.blob, 30, 42); if (gone()) return v.destroy(); look = v; box.querySelector('.loading')?.remove(); const go = new MutationObserver(() => { if (!box.isConnected) { go.disconnect(); v.destroy(); if (look === v) look = null; } }); go.observe(document.body, { childList: true, subtree: true }); }
    catch { box.remove(); } // the files are there all the same
  };
  const steps = (cut, loose) => `<ol class="rm-steps"><li>Print the files as they lie. They’re turned so nothing needs supports.</li>${cut ? '<li>On a flat table, drop each piece straight down into place, in the order of its number.</li>' : ''}${loose ? '<li>Set the furniture wherever you like.</li>' : ''}</ol>`;
  const line = (good, text) => `<li class="${good ? 'ok' : 'warn'}">${text}</li>`;
  $('[data-make]').addEventListener('click', async () => {
    const n = now(), b = bed(), pieces = !fits(n.print, b), mine = ++turn, out = $('[data-out]'), print = asked(), loose = st.all === 'apart' || st.at.some(c => c.how === 'apart');
    going = true; paint(); out.hidden = false; offer(false); const wait = mountWait(out, pieces ? 'Finding where to cut…' : 'Making the model…');
    try {
      const r = await run({ format: 'check', print }, (p, ghost) => { if (mine === turn) wait.update(p, ghost); }).finally(() => wait.end()); if (mine !== turn) return; made = print; showThings(r.things);
      if (pieces) {
        const bad = r.pieces.filter(p => p.check.openEdges || p.check.pinchedEdges || p.check.pieces !== 1), over = r.pieces.filter(p => { const s = p.check.size; return s[2] > b[2] + 0.5 || Math.max(s[0], s[1]) > Math.max(b[0], b[1]) + 0.5 || Math.min(s[0], s[1]) > Math.min(b[0], b[1]) + 0.5; }), url = URL.createObjectURL(r.map);
        out.innerHTML = `<img class="rm-map" alt="The room from above, with its ${r.pieces.length} numbered pieces" src="${url}"><ul class="mp-check">${line(!bad.length, bad.length ? `Pieces ${bad.map(p => p.name).join(', ')} need repair in your slicer` : `${r.pieces.length} pieces, each closed and ready to print`)}${over.length ? line(false, `Pieces ${over.map(p => p.name).join(', ')} are a little too large for that printer`) : line(true, 'Every piece fits your printer')}</ul>${steps(true, loose)}`;
      } else { const c = r.check, ok = c.pieces === 1 && !c.openEdges && !c.pinchedEdges; look?.destroy(); look = null; out.innerHTML = `<div class="stage rm-stage" role="group" aria-label="The model in 3D. Drag to turn it, pinch or scroll to zoom."><div class="loading"><p>Painting it from your video… <span data-q>0%</span></p></div></div><ul class="mp-check">${line(ok, ok ? 'Ready to print: one closed piece, no holes in its surface' : 'Needs repair in your slicer')}${line(true, `${c.size.map(v => Math.round(v)).join(' × ')} mm, ${(c.volume / 1000).toFixed(0)} cm³`)}</ul>${loose ? steps(false, true) : ''}`; }
      offer(true, pieces); if (mine === turn) await get('stl'); if (mine === turn && !pieces) seen(mine, print);
    } catch (e) { if (e.message !== 'stopped' && mine === turn) out.innerHTML = `<p class="error">The model couldn’t be made: ${String(e.message).replace(/[&<>]/g, '')}</p>`; } finally { if (mine === turn) { going = false; paint(); } }
  });
  const get = async format => {
    const b = $(`[data-get="${format}"]`), word = b.querySelector('span') || b, label = word.textContent, all = el.querySelectorAll('[data-get]'), mine = made || asked(), print = ['glb', 'usdz', 'obj'].includes(format) ? asSeen(mine) : mine; all.forEach(x => { x.disabled = true; });
    try { const r = await run({ format, print }, p => { word.textContent = `Writing… ${Math.round(100 * p)}%`; }); save(r.blob, format === 'fittest' ? `${j.name} fit test.zip` : `${j.name} 1-${+st.scale}${r.zipped || print.bed ? ` ${format}.zip` : `.${format}`}`); }
    catch (x) { if (x.message !== 'stopped') toast(`The file couldn’t be made: ${x.message}`); } finally { all.forEach(x => { x.disabled = false; }); word.textContent = label; }
  };
  el.addEventListener('click', e => { const b = e.target.closest('[data-get]'); if (b) get(b.dataset.get); });
  offer(false); draw(); paint();
}
