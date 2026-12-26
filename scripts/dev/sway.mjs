// node sway.mjs JOBID NAME [HOST]: how much of a room changes, rather than slides past, as you sway sideways: nine places 2 cm apart round N cameras (CAMS= as in roomshots.mjs).
// Share of the picture, %. House 2 went from 4.8 to 0.4 with its good cameras held.

import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [ID, OUT, HOST = 'http://localhost:8797'] = process.argv.slice(2), PORT = +process.env.PORT || 9347, N = +process.env.N || 6, SHIFT = +process.env.SHIFT || 0.06, dir = mkdtempSync(join(tmpdir(), 'roomshots-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const W = 270, H = 480;
// CAMS=path/cameras.json: a bench folder's cameras, for splats saved without them (lab/bench.html save=)
const CAMS = process.env.CAMS ? JSON.parse(readFileSync(process.env.CAMS)).cameras.map(c => ({ R: c.R_w2c_rowmajor, t: c.t_w2c, fy: c.fy, h: c.height })) : null;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}/c`, '--enable-unsafe-webgpu', '--use-angle=metal', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => { const r = (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error'); return r.result.value; };
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }); await send('Page.enable'); await send('Page.navigate', { url: `${HOST}/` }); await sleep(2500);
  const count = await js(`(async () => {
    const pc = await import('https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs'), { mountViewer } = await import(new URL('js/viewer.js', location.origin + '/').href);
    document.body.innerHTML = '<div id="S" style="position:fixed;inset:0;width:${W}px;height:${H}px"></div>';
    const v = await fetch('/api/jobs/${ID}/view.json').then(r => r.json()), S = document.getElementById('S'); ${CAMS ? `v.cams = ${JSON.stringify(CAMS)};` : ''}
    await new Promise((res, rej) => mountViewer(S, { sogUrl: '${process.env.PLY || `/api/jobs/${ID}/splat.ply?r=2`}', filename: 'splat.ply', viewUrl: '/api/jobs/${ID}/view.json', onReady: res, onError: rej }).catch(rej));
    for (const c of [...S.children]) if (c.tagName !== 'CANVAS') c.style.display = 'none';
    const app = pc.Application.getApplication(), cam = app.root.findByName('camera'), V = (a, b, k) => a.map((x, i) => x + k * b[i]);
    const centre = c => [0, 1, 2].map(i => -(c.R[i] * c.t[0] + c.R[3 + i] * c.t[1] + c.R[6 + i] * c.t[2])), C = v.cams.map(centre);
    const lo = [0, 1, 2].map(i => Math.min(...C.map(c => c[i]))), hi = [0, 1, 2].map(i => Math.max(...C.map(c => c[i]))), M = 1, size = Math.max(0.5, Math.hypot(...hi.map((x, i) => x - lo[i])));
    let pose = null; const metre = (await import(new URL('js/viewer-controls.js', location.origin + '/').href)).roomMetre(v) || 1;
    // kind: 0 camera, 1 left, 2 right, 3 back, 4 up, 5 wide
    window.__at = (k, kind) => { const c = v.cams[k], O = C[k], X = [c.R[0], c.R[1], c.R[2]], Y = [c.R[3], c.R[4], c.R[5]], Z = [c.R[6], c.R[7], c.R[8]], s = ${SHIFT} * size;
      const P = V(O, X, (kind - 4) * 0.02 * metre);
      pose = { P, T: V(P, Z, 1), U: Y.map(x => -x), fov: 2 * Math.atan(c.h / 2 / c.fy) * 180 / Math.PI }; };
    setInterval(() => { app.renderNextFrame = true; }, 50); // the viewer draws only while something changes
    app.on('prerender', () => { if (!pose) return; cam.camera.horizontalFov = false; cam.camera.fov = pose.fov; cam.setPosition(...pose.P); cam.lookAt(new pc.Vec3(...pose.T), new pc.Vec3(...pose.U)); });
    return v.cams.length;
  })()`);
  const picks = Array.from({ length: N }, (_, i) => Math.round((i + 0.5) * count / N)), files = [];
  for (const [r, k] of picks.entries()) for (let kind = 0; kind < 9; kind++) {
    await js(`__at(${k}, ${kind})`); await sleep(files.length ? 380 : 4000);
    const s = await send('Page.captureScreenshot', { format: 'png' }), f = join(dir, `${String(files.length).padStart(3, '0')}.png`); writeFileSync(f, Buffer.from(s.result.data, 'base64')); files.push(f);
  }
  // churn: 9 places 2 cm apart sideways. Each 15 px block of one picture is looked for in the next, up to 18 px along; what can't be found has changed, not slid. Share of blocks changed by more than 10 of 255, %
  const g = files.map(f => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'gblur=0.7,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 })), B = 15, row = [];
  const churn = (a, b) => { let sum = 0, n = 0, bad = 0; for (let y = 15; y + B < H - 15; y += B) for (let x = 18; x + B < W - 18; x += B) { let best = 1e9; for (let dy = -2; dy <= 2; dy++) for (let dx = -18; dx <= 18; dx++) { let d = 0; for (let j = 0; j < B && d < best; j += 2) for (let i = 0; i < B; i += 2) d += Math.abs(a[(y + j) * W + x + i] - b[(y + j + dy) * W + x + i + dx]); if (d < best) best = d; } sum += best / 64; n++; if (best / 64 > 10) bad++; } return [100 * sum / n / 255, 100 * bad / n]; };
  for (let k = 0; k < N; k++) { let t = 0; for (let q = 0; q < 8; q++) t += churn(g[9 * k + q], g[9 * k + q + 1])[1] / 8; row.push(t); }
  const so = [...row].sort((x, y) => x - y); console.log(OUT, 'churn mean', (row.reduce((x, y) => x + y) / N).toFixed(2), 'middle', so[N >> 1].toFixed(2), '|', row.map(x => x.toFixed(1)).join(' '));
} finally { chrome.kill(); }
process.exit(0);
