// node benchrun.mjs 'QUERY' [HOST]: (a saved splat goes to the owner's account, see acct_add.py; NOACCT=1 to skip) runs /lab/bench.html?QUERY in headless Chrome until it finishes; prints its result and
// the end of its log. E.g. 'engine=computer&version=stamp&images=room_pg5&known=1&save=room-pg5' (frames in _bench/room_pg5).
import { spawn, execSync } from 'node:child_process'; import { mkdtempSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [Q, HOST = 'http://localhost:8797'] = process.argv.slice(2), PORT = +process.env.PORT || 9348, dir = mkdtempSync(join(tmpdir(), 'bench-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, '--enable-unsafe-webgpu', '--use-angle=metal', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value;
  await send('Page.enable'); await send('Page.navigate', { url: `${HOST}/lab/bench.html?${Q}` });
  const t0 = Date.now(); let last = '';
  for (;;) { await sleep(15000); const r = await js('window.benchResult && JSON.stringify(window.benchResult)'); const l = (await js(`document.getElementById('log')?.textContent.trim().split('\\n').at(-1)`)) || ''; if (l !== last) { console.log(`${Math.round((Date.now() - t0) / 1000)}s ${l.slice(0, 200)}`); last = l; } if (r) { console.log('RESULT', r); const sid = JSON.parse(r).saved?.id; if (sid && !process.env.NOACCT) try { console.log(execSync(`python3 ${new URL('acct_add.py', import.meta.url).pathname} ${sid}`, { encoding: 'utf8', env: { ...process.env, ...(JSON.parse(r).psnrTest ? { SCORE: `${JSON.parse(r).psnrTest}:${JSON.parse(r).testFrames || 0}` } : {}) } }).trim()); } catch (e) { console.log('account: not added', (e.stdout || e.message).slice(-300)); } console.log((await js(`document.getElementById('log').textContent`)).split('\n').slice(-25).join('\n')); break; } }
} finally { chrome.kill(); }
process.exit(0);
