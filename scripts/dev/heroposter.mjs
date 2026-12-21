// node scripts/dev/heroposter.mjs OUT.jpg 'QUERY': lab/heroposter.html (the figurine page's figures, still) saved as a JPEG.
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [OUT, Q] = process.argv.slice(2), PORT = 9353, sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'poster-'))}`, '--use-angle=metal', '--window-size=1800,1200', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Page.navigate', { url: `http://localhost:8797/lab/heroposter.html?${Q}` });
  let p = null; for (let i = 0; i < 90 && !p; i++) { await sleep(1000); p = (await send('Runtime.evaluate', { expression: 'window.poster', returnByValue: true })).result?.result?.value; }
  if (!p) throw new Error('no poster'); writeFileSync(OUT, Buffer.from(p.split(',')[1], 'base64')); console.log(OUT);
} finally { chrome.kill(); }
process.exit(0);
