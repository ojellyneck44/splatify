// node roomsolve.mjs VIDEO OUT.json: just the app's frames and camera solve for a room, no training: { cams, points }.
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [VIDEO, OUT] = process.argv.slice(2), PORT = 9349, dir = mkdtempSync(join(tmpdir(), 'solve-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, '--enable-unsafe-webgpu', '--use-angle=metal', '--disable-background-timer-throttling', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => { const r = (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error'); return r.result?.value; };
  await send('Page.enable'); await send('DOM.enable'); await send('Page.navigate', { url: 'http://127.0.0.1:8797/' }); await sleep(3000);
  await js(`document.body.innerHTML = '<input type=file id=F>'; 1`); const { root } = (await send('DOM.getDocument')).result, { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#F' })).result; await send('DOM.setFileInputFiles', { nodeId, files: [VIDEO] });
  await js(`window.__log = []; (async () => { try {
    const { pickSharpFrames } = await import('/js/frames.js?v=20'), { appCameras } = await import('/js/colmap.js?v=110'), f = document.getElementById('F').files[0], d = await new Promise(r => { const v = document.createElement('video'); v.onloadedmetadata = () => r(v.duration); v.src = URL.createObjectURL(f); });
    const p = await pickSharpFrames(f, () => {}, undefined, d, true), files = []; for await (const b of p.frames) files.push(new File([b], String(files.length).padStart(4, '0') + '.jpg', { type: 'image/jpeg', lastModified: files.length })); __log.push(p.how);
    const c = await appCameras(files, { kind: 'video', room: true, probe: 60, max: 250, crops: false, sift: {}, log: m => { if (!/^colmap: \\[|Marked|Ceres/.test(m)) __log.push(m); }, onProgress: () => {} });
    if (!c.cams) { __log.push('NO CAMS: placed ' + c.placed + ' of ' + c.of); window.__err = __log.join('\\n'); return; }
    window.__out = JSON.stringify({ cams: c.cams.map(k => ({ name: k.name, R: [...k.R], t: [...k.t], f: k.f ?? k.fx, cx: k.cx, cy: k.cy, w: k.width ?? k.w, h: k.height ?? k.h })), points: c.points.map(p => [...p.X.map(v => +v.toFixed(5)), ...p.rgb.map(v => +v.toFixed(3)), +p.s.toFixed(5)]) });
  } catch (e) { window.__err = String(e.stack || e); } })(); 1`);
  for (let i = 0; i < 400; i++) { await sleep(3000); const s = await js(`window.__err || (window.__out ? 'ok' : '')`); if (s === 'ok') { writeFileSync(OUT, await js('window.__out')); break; } if (s) throw new Error(s); }
  console.log((await js(`__log.filter(l => /placed|lens|frames|PnP|sub-recon|merged/.test(l)).join('\\n')`)));
} finally { chrome.kill(); }
process.exit(0);
