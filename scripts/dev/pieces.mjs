// node scripts/dev/pieces.mjs DUMP OUT.json [QUERY]: lab/pieces.html in headless Chrome on public/lab/_bench/DUMP (apptest DUMP=):
// COLMAP's mapper on overlapping chunks of a room's frames (js/colmap.js roomPieces). OUT.json is for roomreplay.mjs PIECES=.
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [DUMP, OUT, Q = ''] = process.argv.slice(2), PORT = 9349, sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'pieces-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value;
  await send('Page.navigate', { url: `http://localhost:8797/lab/pieces.html?dump=${DUMP}${Q ? '&' + Q : ''}` });
  let shown = 0;
  for (;;) {
    await sleep(5000); const log = (await js(`document.getElementById('log').textContent`)) || '', lines = log.split('\n').filter(Boolean);
    for (; shown < lines.length; shown++) console.log(lines[shown]);
    const r = await js('window.piecesResult && JSON.stringify(window.piecesResult)'); if (r) { writeFileSync(OUT, r); console.log('wrote', OUT); break; }
    if (/Error|error/.test(log)) { console.log('stopped on an error'); break; }
  }
} finally { chrome.kill(); }
process.exit(0);
