// node scripts/dev/glbshots.mjs MODEL.glb OUT.jpg ['yaws=0,90,180,270&h=0.85&zoom=3']: a GLB drawn unlit from several sides
// (lab/glbshot.html, the figurine page's way of drawing it), side by side in one image. The GLB is copied under _bench to be served.
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'; import { join, basename, resolve } from 'node:path'; import { tmpdir } from 'node:os';
const [GLB, OUT, Q = ''] = process.argv.slice(2), PORT = +process.env.PORT || 9352, sleep = ms => new Promise(r => setTimeout(r, ms)), dir = mkdtempSync(join(tmpdir(), 'glbshots-'));
const serve = resolve(new URL('../../public/lab/_bench/glbshots', import.meta.url).pathname); mkdirSync(serve, { recursive: true });
const name = `${Date.now()}-${basename(GLB).replace(/[^\w.-]/g, '_')}`; copyFileSync(GLB, join(serve, name));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}/c`, '--use-angle=metal', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Page.navigate', { url: `http://localhost:8797/lab/glbshot.html?glb=/lab/_bench/glbshots/${name}${Q ? '&' + Q : ''}` });
  let shots = null; for (let i = 0; i < 120 && !shots; i++) { await sleep(1000); shots = (await send('Runtime.evaluate', { expression: 'window.shots', returnByValue: true })).result?.result?.value; }
  if (!shots) throw new Error('no shots');
  const files = shots.map((s, i) => { const f = join(dir, `${i}.jpg`); writeFileSync(f, Buffer.from(s.split(',')[1], 'base64')); return f; });
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap(f => ['-i', f]), '-filter_complex', `hstack=inputs=${files.length}`, OUT]);
  console.log(OUT, files.length, 'views');
} finally { chrome.kill(); }
process.exit(0);
