// node e2e-model.mjs JOBID FORMAT...: the real app's splat page in headless Chrome; clicks each 3D model button in turn
// and waits for its download; prints each file's size (and a toast if one came instead).
import { spawn } from 'node:child_process'; import { mkdtempSync, readdirSync, statSync, mkdirSync } from 'node:fs'; import { join } from 'node:path';
const [JOB, ...FORMATS] = process.argv.slice(2), PORT = +process.env.PORT || 9391, sleep = ms => new Promise(r => setTimeout(r, ms)), DL = mkdtempSync(join(process.env.TMPDIR, 'dl-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(process.env.TMPDIR, 'e2e-'))}`, '--enable-unsafe-webgpu', '--use-angle=metal', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
const v = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(r => r.json()), bws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => bws.addEventListener('open', r));
let bid = 0; const bsend = (method, params = {}) => new Promise(res => { const i = ++bid; const h = e => { const m = JSON.parse(e.data); if (m.id === i) { bws.removeEventListener('message', h); res(m); } }; bws.addEventListener('message', h); bws.send(JSON.stringify({ id: i, method, params })); });
await bsend('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), errs = []; ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errs.push(JSON.stringify(m.params).slice(0, 300)); if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value;
await send('Runtime.enable'); await send('Page.enable');
// PRINT='{"fine":true}' (or any model page settings): set before the page opens, as if chosen there
// LS='{"splatlet.modeltest":"{\\"noFacePhoto\\":true}"}': any localStorage switches, set before the page opens
if (process.env.LS) { await send('Page.navigate', { url: `${process.env.HOST || 'http://localhost:8797'}/about` }); await sleep(1500); for (const [k, v] of Object.entries(JSON.parse(process.env.LS))) await js(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(String(v))})`); }
if (process.env.PRINT) { await send('Page.navigate', { url: `${process.env.HOST || 'http://localhost:8797'}/about` }); await sleep(1500); await js(`localStorage.setItem('splatlet.print', JSON.stringify({ sizeMm: 100, hollow: true, ...${process.env.PRINT} }))`); }
const tPage = Date.now(); await send('Page.navigate', { url: `${process.env.HOST || 'http://localhost:8797'}/#/s/${JOB}/model` });
// TICK=grass (or any data-opt, several with commas): ticks that option once the page is open, as a visitor would
for (const opt of (process.env.TICK || '').split(',').filter(Boolean)) { for (let k = 0; k < 60 && !(await js(`!!document.querySelector('[data-opt=${opt}]')`)); k++) await sleep(500); await js(`(i => { i.checked = true; i.dispatchEvent(new Event('change')); })(document.querySelector('[data-opt=${opt}]'))`); await sleep(500); }
for (let k = 0; k < 600 && !(await js(`!!document.querySelector('.mp-check, [data-model="glb"]:not(:disabled)')`)); k++) await sleep(500);
console.log('model made in', ((Date.now() - tPage) / 1000).toFixed(0), 's;', await js(`[...document.querySelectorAll('.mp-check li')].map(l => l.textContent).find(t => /triangles/.test(t)) || ''`));
for (const f of FORMATS) {
  const before = readdirSync(DL).length, t0 = Date.now();
  const sel = f.startsWith('print:') ? `[data-print="${f.slice(6)}"]` : `[data-model="${f}"]`;
  for (let k = 0; k < 300 && !(await js(`(() => { const b = document.querySelector('${sel}'); return !!b && !b.disabled; })()`)); k++) await sleep(1000); // the files wait for the print model (2026-12-22)
  const ok = await js(`(() => { const b = document.querySelector('${sel}'); if (!b) return false; b.click(); return true; })()`);
  if (!ok) { console.log(f, 'no button'); continue; }
  let got = null; while (Date.now() - t0 < 8 * 60_000) { await sleep(1000); const all = readdirSync(DL), files = all.filter(x => !x.endsWith('.crdownload') && x !== 'downloads.html'); if (files.length > before && !all.some(x => x.endsWith('.crdownload'))) { got = files.sort((a, b) => statSync(join(DL, b)).mtimeMs - statSync(join(DL, a)).mtimeMs)[0]; break; } const toast = await js(`(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : '' })()`), lbl = await js(`document.querySelector('[data-model="${f}"]').textContent`); if (toast) { console.log(f, 'toast:', toast); break; } if ((Date.now() - t0) % 30000 < 1100) console.log(f, 'button says', lbl); }
  if (got && process.env.OUT) (await import('node:fs')).copyFileSync(join(DL, got), `${process.env.OUT}.${f}`); // OUT=path: keep the file
  if (got) console.log(f, got, (statSync(join(DL, got)).size / 1048576).toFixed(1), 'MB', ((Date.now() - t0) / 1000).toFixed(0), 's');
}
console.log('debug', await js('JSON.stringify(window.__splatifyDebug || null)'));
console.log('downloads in', DL); console.log(errs.slice(0, 3).join('\n') || 'no page errors'); chrome.kill(); process.exit(0);
