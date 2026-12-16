// node scripts/dev/motion/film.mjs OUTDIR [w h touch]: needs the dev server on 8797 and these local jobs (change JOBS); then
// python3 scripts/dev/motion/sheet.py OUTDIR/<name>/ for a contact sheet, python3 scripts/dev/motion/trace.py OUTDIR for jumps and timings.
// node film.mjs OUTDIR [w h touch]: every reactive animation on splatify, filmed (CDP screencast: each painted frame, with its time)
// and traced (each animation frame: where the moving elements are, their opacity and transform; layout shifts).
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const OUT = process.argv[2], W = +(process.argv[3] || 390), H = +(process.argv[4] || 844), TOUCH = (process.argv[5] || '1') === '1', HOST = 'http://localhost:8797', PORT = 9390 + (TOUCH ? 0 : 1);
mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'film-'))}`, '--use-angle=metal', '--enable-unsafe-webgpu', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
let n = 0, frames = null; const pend = new Map(), errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data);
  if (m.method === 'Page.screencastFrame') { if (frames) frames.push({ t: m.params.metadata.timestamp * 1000, data: m.params.data }); ws.send(JSON.stringify({ id: ++n, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } })); }
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 160));
  pend.get(m.id)?.(m); pend.delete(m.id); });
const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r?.exceptionDetails) return 'ERR ' + (r.exceptionDetails.exception?.description || '').slice(0, 200); return r?.result?.value; };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: TOUCH });
if (TOUCH) { await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }); }
const JOBS = ['dRaSP_6LoZr4LUnvO9cJqg', 'Sg4YpTxPk3vPQdlhQcMHAA', 'thJgfd2PDV6iz3prlKIIWw', 'AoVD28D32kPE346eAHvB3Q', 'DtSM5-Ma-7mAF98BA617uQ', 'KTQfLtsaZT6v-N5rU5BfpQ'];
await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('splatlet.guide', '1'); localStorage.setItem('splatlet.installSeen', String(Date.now())); const sm = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { if (this.id === 'install-sheet') return; return sm.call(this); };
  // the tracer: each animation frame, the rects, opacity and transform of whatever matches __watch, plus layout shifts
  window.__tr = null; window.__watch = [];
  const loop = () => { if (window.__tr) { const row = { t: performance.now(), els: {} }; for (const s of window.__watch) { const e = document.querySelector(s); if (!e) continue; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); row.els[s] = [Math.round(r.x * 10) / 10, Math.round(r.y * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10, +(+cs.opacity).toFixed(3), cs.transform === 'none' ? '' : cs.transform, cs.clipPath === 'none' ? '' : cs.clipPath.slice(0, 60)]; } window.__tr.push(row); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (window.__tr) (window.__shifts ||= []).push({ t: e.startTime, v: +e.value.toFixed(4), who: e.sources?.map(s => s.node?.id || s.node?.className?.toString?.().slice(0, 30) || s.node?.nodeName).join('|') }); }).observe({ type: 'layout-shift', buffered: false });` });
const seeded = JOBS.map((id, i) => ({ id, name: ['less memory sneaker', 'faster gabe-out', 'faster thomas-in', 'faster sneaker', "today's way thomas-in", 'old way sneaker'][i], status: 'ready', frames: 128, format: 'ply', createdAt: Date.now() - i * 3600e3, saved: true }));
const pt = async sel => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView?.({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const tap = async sel => { const p = await pt(sel); if (!p) return console.log('  (no', sel, ')'); if (TOUCH) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p[0], y: p[1] }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] }); await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p[0], y: p[1], button: 'left', clickCount: 1 }); await sleep(60); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p[0], y: p[1], button: 'left', clickCount: 1 }); } };
const results = [];
async function film(name, watch, act, ms = 1200) {
  await js(`window.__watch = ${JSON.stringify(watch)}; window.__shifts = []; window.__tr = []; 0`);
  frames = []; await send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 1, maxWidth: W, maxHeight: H }); await sleep(120);
  const t0 = Date.now(); await act(); await sleep(ms);
  await send('Page.stopScreencast'); const fr = frames; frames = null;
  const tr = await js(`(() => { const t = window.__tr; window.__tr = null; return JSON.stringify({ tr: t, shifts: window.__shifts }); })()`), d = JSON.parse(tr || '{}');
  const dir = join(OUT, name); mkdirSync(dir, { recursive: true }); const f0 = fr[0]?.t || 0;
  fr.forEach((f, i) => writeFileSync(join(dir, `${String(i).padStart(3, '0')}_${Math.round(f.t - f0)}ms.jpg`), Buffer.from(f.data, 'base64')));
  writeFileSync(join(dir, 'trace.json'), JSON.stringify(d));
  results.push({ name, frames: fr.length, traceRows: d.tr?.length, shifts: d.shifts }); console.log(name, fr.length, 'frames', d.tr?.length, 'trace rows', (d.shifts || []).length, 'shifts');
}
await send('Page.navigate', { url: `${HOST}/?ref=me#/` }); await sleep(1500);
await js(`localStorage.setItem('splatlet.v1', ${JSON.stringify(JSON.stringify(seeded))}); 0`);
await js(`scrollTo(0, 0)`);
await film('01-home-load', ['#home .hero', '#rows', '.dock', '#account-btn'], async () => { await send('Page.reload'); }, 2500);
await film('02-press-row', ['#rows .row-link'], async () => { const p = await pt('#rows .row-link'); if (TOUCH) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p[0], y: p[1] }] }); await sleep(450); await send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); } }, 1300);
await film('03-row-to-splat', ['#splat', '#splat .pass-head', '#stage', '#back'], async () => tap('#rows .row-link'), 1600);
await sleep(4000);
await film('04-fullscreen-in', ['#stage', '#fs'], async () => tap('#fs'), 900);
await film('05-fullscreen-out', ['#stage', '#fs'], async () => tap('#fs'), 1100);
await film('06-account-open', ['#account-sheet', '#account-btn'], async () => tap('#account-btn'), 1100);
await film('07-account-close', ['#account-sheet', '#account-btn'], async () => tap('#account-sheet [data-close]'), 900);
await film('08-back-home', ['#home', '#splat', '#rows'], async () => tap('#back'), 1400);
await film('09-day-fold', ['.day', '.day-rows', '.day summary .chev'], async () => tap('.day summary'), 900);
await film('10-day-unfold', ['.day', '.day-rows', '.day summary .chev'], async () => tap('.day summary'), 900);
await film('11-select-mode', ['#select-bar', '#rows .pick', '#rows'], async () => tap('#select-btn'), 1100);
await film('12-check-pop', ['#rows .pick'], async () => tap('#rows .pick'), 700);
await js(`document.getElementById('select-cancel').click(); 0`); await sleep(800);
await film('13-new-open', ['#new-sheet', '.dock button, #new-btn'], async () => tap('#new-btn'), 1100);
await film('14-tips-fold', ['#tips-fold', '.tips-body'], async () => tap('#tips-fold summary'), 900);
await film('15-new-close', ['#new-sheet'], async () => tap('#new-sheet [data-close]'), 900);
await film('16-guide-open', ['#guide'], async () => tap('#how-open'), 1100);
await film('17-guide-next', ['#guide', '#guide .guide-card, #guide [data-card]'], async () => tap('#guide [data-next]'), 900);
await film('18-guide-close', ['#guide'], async () => tap('#guide [data-skip]'), 900);
console.log(JSON.stringify(results.map(r => [r.name, r.frames]))); console.log('errors', errs);
c.kill(); process.exit(0);
