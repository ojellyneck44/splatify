// The real app, end to end, in headless Chrome (the local dev server):
//   node apptest.mjs ROUTE VIDEO VERSION NAME
//   ROUTE  phone     an iPhone (user agent, touch) films... picks the video and makes the splat itself ("This phone")
//          link      the iPhone sends it to another device; a computer opens the link and makes it
//          computer  a computer picks the video and makes the splat
// Prints the job id and the device's log; the splat stays as a local job (/api/jobs/<id>/splat.ply).
import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'; import { join } from 'node:path'; import { homedir } from 'node:os';
const [ROUTE, VIDEO, VERSION = 'chisel', NAME = 'apptest'] = process.argv.slice(2), PORT = +process.env.PORT || 9345;
const UDD = mkdtempSync(join(process.env.TMPDIR, 'app-'));
// peak memory (MB) of this Chrome's renderers (the page, its workers) and of all its processes, sampled every 2 s
let peakR = 0, peakAll = 0, peakStage = '';
const mem = () => { try { const rows = execSync('ps -axo rss=,command=', { maxBuffer: 1 << 26 }).toString().split('\n').filter(l => l.includes(UDD)); let r = 0, a = 0; for (const l of rows) { const kb = +l.trim().split(/\s+/)[0]; a += kb; if (l.includes('--type=renderer')) r = Math.max(r, kb); } return [r / 1024, a / 1024]; } catch { return [0, 0]; } };
let curStage = ''; setInterval(() => { const [r, a] = mem(); if (r > peakR) { peakR = r; peakStage = curStage; } peakAll = Math.max(peakAll, a); }, 2000);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${UDD}`,
  '--enable-unsafe-webgpu', '--use-angle=metal', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LIVE = join(homedir(), '.splattle', 'bench-live.json'); mkdirSync(join(homedir(), '.splattle'), { recursive: true });
const queued = () => { try { return +readFileSync(join(homedir(), '.splattle', 'queued'), 'utf8') || 0; } catch { return 0; } }; // runs waiting behind this one, written by whatever queues them
const beat = running => writeFileSync(LIVE, JSON.stringify({ running, index: 1, total: 1 + queued(), at: Date.now() })); beat(1); const hb = setInterval(() => beat(1), 20_000);
for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
// DUMP=dir: the room solve's inputs and frames are saved there (splatlet.roomdump, js/colmap.js dumpRoom) for scripts/dev/roomreplay.mjs
if (process.env.DUMP) { mkdirSync(process.env.DUMP, { recursive: true }); const v = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(r => r.json()), bw = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => bw.addEventListener('open', r)); bw.send(JSON.stringify({ id: 1, method: 'Browser.setDownloadBehavior', params: { behavior: 'allow', downloadPath: process.env.DUMP } })); await sleep(300); }
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
async function tab(url, phone) {
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); } });
  const send = (method, params = {}) => Promise.race([new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(60_000).then(() => ({}))]);
  const js = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
  if (phone) { await send('Emulation.setUserAgentOverride', { userAgent: IPHONE }); await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); }
  await send('Page.enable'); await send('DOM.enable'); await send('Page.navigate', { url }); await sleep(4000);
  return { send, js };
}
const pick = async (d, file) => { const { root } = (await d.send('DOM.getDocument')).result; const { nodeId } = (await d.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#library' })).result; await d.send('DOM.setFileInputFiles', { nodeId, files: [file] }); };
const jobOf = id => fetch(`http://localhost:8797/api/jobs/${id}`).then(r => r.json());

const sender = await tab((ROUTE === 'computer' ? 'http://127.0.0.1:8797/' : 'http://localhost:8797/') + (process.env.SOLVER ? `#solver=${process.env.SOLVER}` : ''), ROUTE !== 'computer');
if (process.env.SOLVER) console.log('solver', await sender.js("localStorage.getItem('splatlet.solver')"));
if (process.env.ISOLATE) { await sender.js(`localStorage.setItem('splatlet.isolate', '1'); document.getElementById('isolate').checked = true`); console.log('isolate on'); }
if (process.env.ANISO != null) { await sender.js(`localStorage.setItem('splatlet.aniso', '${process.env.ANISO}')`); console.log('aniso', process.env.ANISO); }
if (process.env.FLAT != null) { await sender.js(`localStorage.setItem('splatlet.flat', '${process.env.FLAT}')`); console.log('flat', process.env.FLAT); }
if (process.env.HEADFREE) { await sender.js(`localStorage.setItem('splatlet.headfree', '1')`); console.log('headfree on'); }
if (process.env.GHOST != null) { await sender.js(`localStorage.setItem('splatlet.ghost', '${process.env.GHOST}')`); console.log('ghost', process.env.GHOST); }
if (process.env.ROBUST != null) { await sender.js(`localStorage.setItem('splatlet.robust', '${process.env.ROBUST}')`); console.log('robust', process.env.ROBUST); }
if (process.env.ROOM) { await sender.js(`const r = document.querySelector('input[name=what][value=room]'); r.checked = true; r.dispatchEvent(new Event('change'))`); console.log('room'); }
if (process.env.DUMP) await sender.js(`localStorage.setItem('splatlet.roomdump', '1')`);
for (const k of ['ONELAP', 'GROUND', 'ROOMSOLVE', 'DEPTHW', 'ROOMCAP', 'LOSEGPU', 'IOSSDR', 'ITERS']) if (process.env[k] != null) { await sender.js(`localStorage.setItem('splatlet.${k.toLowerCase()}', '${process.env[k]}')`); console.log(k, process.env[k]); }
// LS='{"splatlet.focus":"4"}': any localStorage switches for the run
if (process.env.LS) for (const [k, v] of Object.entries(JSON.parse(process.env.LS))) await sender.js(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(String(v))})`);
if (process.env.SESSION) await sender.js(`localStorage.setItem('splatlet.session', ${JSON.stringify(process.env.SESSION)})`);
if (process.env.TRAINER) { await sender.js(`localStorage.setItem('splatlet.trainer', ${JSON.stringify(process.env.TRAINER)})`); console.log('trainer', process.env.TRAINER); }
await sender.js(`localStorage.setItem('splatlet.guide', '1')`); // the newcomer's tour opens instead of the new-splat sheet on a profile with no splats
await sender.js(`document.getElementById('new-btn').click()`); await sleep(800);
if (ROUTE !== 'computer') await sender.js(`document.querySelector('input[name=where][value=${ROUTE === 'phone' ? 'here' : 'link'}]')?.click()`);
await sender.js(`document.querySelector('input[name=version][value=${VERSION}]')?.click(); const n = document.getElementById('name'); if (n) n.value = ${JSON.stringify(NAME)};`);
await pick(sender, VIDEO);
let hash = ''; for (let i = 0; i < 900 && !hash.startsWith('#/s/'); i++) // up to 30 min: a long room video's sharp-frame scan comes before the job
  { await sleep(2000); hash = await sender.js('location.hash') || ''; const no = await sender.js(`[...document.querySelectorAll('dialog[open]')].map(d => d.innerText).find(t => t.includes("That didn't send")) || ''`); if (no) { console.log(no.replace(/\s+/g, ' ')); process.exit(1); } }
const id = hash.slice(4); if (!id) { console.log('never reached a splat page:', await sender.js("document.body.innerText.slice(0, 400)")); process.exit(1); }
console.log('job', id);
let maker = sender;
if (ROUTE === 'link') { const token = await sender.js(`localStorage.getItem('splatlet.t.${id}')`); maker = await tab(`http://127.0.0.1:8797/#/make/${id}/${token}`, false); }
const t0 = Date.now(); let j = await jobOf(id), snap = [];
const grab = async () => { const l = await maker.js('JSON.stringify(window.__splatlet?.running?.log || [])').then(x => JSON.parse(x || '[]')).catch(() => []); if (l.length >= snap.length) snap = l; };
let reloaded = !process.env.RELOAD; // RELOAD=2504 (or any words from the log): reload the page once that refine step is logged, as an iPhone does to a tab short of memory
while (j.status !== 'ready' && j.status !== 'failed' && Date.now() - (j.updatedAt || t0) < 20 * 60_000) { /* gives up when nothing has moved for 20 min, however long the run */ await sleep(reloaded ? 15_000 : 3000); await grab(); if (!reloaded && snap.some(l => l.includes(/^\d+$/.test(process.env.RELOAD) ? `refine @${process.env.RELOAD}` : process.env.RELOAD))) { reloaded = true; writeFileSync(`apptest-${id}-1.log`, snap.join('\n')); snap = []; console.log('\nreloading the page'); await maker.send('Page.reload'); } j = await jobOf(id); curStage = `${j.stage} ${(j.detail || '').slice(0, 40)}`; process.stdout.write(`\r  ${Math.round((Date.now() - t0) / 1000)}s ${j.status} ${j.stage} ${(j.detail || '').slice(0, 60)}        `); }
const log = await fetch(`http://localhost:8797/api/jobs/${id}/log.txt`).then(r => (r.ok ? r.text() : '')).catch(() => '');
await grab(); const live = snap; writeFileSync(`apptest-${id}.log`, live.join('\n'));
console.log(`\nRESULT ${JSON.stringify({ route: ROUTE, id, status: j.status, error: j.error, minutes: +((Date.now() - t0) / 60000).toFixed(1), mb: j.size ? +(j.size / 1048576).toFixed(1) : null, pick: j.pick, frames: j.frames, worker: j.worker, peakRendererMB: Math.round(peakR), peakAt: peakStage, peakAllMB: Math.round(peakAll) })}`);
console.log((log || live.join('\n')).split('\n').filter(l => /colmap|lens|walk|head|placed|solve|frames|register|known|train|isolat|error|fail/i.test(l)).slice(-40).join('\n'));
// every finished run goes to the owner's account (acct_add.py: ACCT_EMAIL or ~/.splatlet-acct; NOACCT=1 to skip)
if (j.status === 'ready' && !process.env.NOACCT) try { console.log(execSync(`python3 ${new URL('acct_add.py', import.meta.url).pathname} ${id}`, { encoding: 'utf8' }).trim()); } catch (e) { console.log('account: not added', (e.stdout || e.message).slice(-300)); }
clearInterval(hb); beat(0); chrome.kill(); process.exit(0);
