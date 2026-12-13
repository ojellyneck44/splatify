// node shots.mjs JOBID OUT.jpg [HOST]: one splat from eight sides and from above, then its upper body close up from the
// same sides (VIEWS='[[azimuth, tilt, height 0-1, distance in heights], ...]' for others, PLY=/path on the dev server for another file), in the real viewer (headless Chrome), as one contact sheet. 0° is where the first frame was filmed from.
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [ID, OUT, HOST = 'http://localhost:8797'] = process.argv.slice(2), PORT = +process.env.PORT || 9346, dir = mkdtempSync(join(tmpdir(), 'shots-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}/c`, '--enable-unsafe-webgpu', '--use-angle=metal', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => { const r = (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error'); return r.result?.value; };
  await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 640, deviceScaleFactor: 1, mobile: false }); await send('Page.enable'); await send('Page.navigate', { url: `${HOST}/` }); await sleep(2500);
  await js(`(async () => {
    const pc = await import('https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs'), { mountViewer } = await import(new URL('js/viewer.js', location.origin + '/').href);
    document.body.innerHTML = '<div id="S" style="position:fixed;inset:0;width:480px;height:640px"></div>';
    const v = await fetch('/api/jobs/${ID}/view.json').then(r => r.json()), S = document.getElementById('S');
    await new Promise((res, rej) => mountViewer(S, { sogUrl: '${process.env.PLY || `/api/jobs/${ID}/splat.ply?r=2`}', filename: 'splat.ply', viewUrl: '/api/jobs/${ID}/view.json', onReady: res, onError: rej }).catch(rej));
    for (const c of [...S.children]) if (c.tagName !== 'CANVAS') c.style.display = 'none';
    const app = pc.Application.getApplication(), cam = app.root.findByName('camera'), V = (a, b, k) => a.map((x, i) => x + k * b[i]), dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], cr = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]], nm = a => a.map(x => x / Math.hypot(...a));
    const c0 = v.cams[0], C = [0,1,2].map(i => -(c0.R[i]*c0.t[0] + c0.R[3+i]*c0.t[1] + c0.R[6+i]*c0.t[2])), b = v.box, U = nm(b.up), H = b.top - b.floor, d = V(C, b.c, -1), A = nm(V(d, U, -dot(d, U))), B = cr(U, A);
    // box heights are along its up: from the middle of the box
    const at = h => V(b.c, U, (b.floor + h * H) - (b.floor > 0 || b.top < 0 ? dot(b.c, U) : 0));
    window.__v = { H, box: b }; let pose = null;
    window.__at = (az, el, h, dist) => { const T = at(h), a = az * Math.PI / 180, e = el * Math.PI / 180, dir = V(V(A.map(x => x * Math.cos(a) * Math.cos(e)), B, Math.sin(a) * Math.cos(e)), U, Math.sin(e)); pose = [V(T, dir, dist * H), T]; };
    app.on('prerender', () => { if (!pose) return; cam.camera.fov = 40; cam.setPosition(...pose[0]); cam.lookAt(new pc.Vec3(...pose[1]), new pc.Vec3(...U)); });
  })()`);
  const files = [], views = process.env.VIEWS ? JSON.parse(process.env.VIEWS) : [...[0, 45, 90, 135, 180, 225, 270, 315].map(a => [a, 4, 0.5, 1.75]), [20, 45, 0.5, 1.75], ...[0, 45, 90, 135, 180, 225, 270, 315].map(a => [a, 2, 0.76, 0.8]), [0, 2, 0.9, 0.4]];
  for (const [i, v] of views.entries()) { await js(`__at(${v})`); await sleep(i ? 900 : 4000); const s = await send('Page.captureScreenshot', { format: 'png' }), f = join(dir, `${String(i).padStart(2, '0')}.png`); writeFileSync(f, Buffer.from(s.result.data, 'base64')); files.push(f); }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(dir, '%02d.png'), '-vf', `scale=300:-1,tile=${Math.min(9, views.length)}x${Math.ceil(views.length / 9)}`, '-frames:v', '1', '-q:v', '2', OUT]);
  console.log(OUT, 'full size in', dir, JSON.stringify(await js('__v')));
} finally { chrome.kill(); }
process.exit(0);
