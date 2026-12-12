// How well do room scans work? A made-up furnished room, filmed the way the guide says (three laps near its edge facing
// in: level, tilted up, tilted down), where every camera's true place is known.
//   node roomtest.mjs make DIR          films it: DIR/room.mp4, truth.json and the views nobody filmed (true-N.png)
//   ROOM=1 node apptest.mjs computer DIR/room.mp4 chisel "Room test"     the real app makes a splat of it
//   node roomtest.mjs score DIR JOBID   frames placed, how far their places are out (share of the room's width, degrees),
//                                       and the splat against the truth from the unfilmed views: PSNR and DIR/JOBID.jpg
// The dev server must be on :8797. It has no people, clutter or blur: a floor to keep above, not proof about real rooms.
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'; import { join, resolve } from 'node:path'; import { tmpdir } from 'node:os';
const [CMD, DIR0, ID] = process.argv.slice(2), DIR = resolve(DIR0), HOST = 'http://localhost:8797', PORT = 9348, sleep = ms => new Promise(r => setTimeout(r, ms)); mkdirSync(DIR, { recursive: true });
const W = 720, H = 1280, FPS = 30, SECONDS = 60, FOV = 2 * Math.atan(0.5 / 0.87) * 180 / Math.PI, SIZE = [5.6, 2.6, 4.6]; // an iPhone's main camera, held upright
const PC = 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs';
// true poses: eye, where it looks (unit), metres, y up
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const walk = n => Array.from({ length: n }, (_, i) => { const t = i / n, lap = Math.min(2, Math.floor(3 * t)), a = 6 * Math.PI * t + 0.3, tilt = [-0.12, 0.42, -0.62], k = (3 * t) % 1, ease = lap && k < 0.08 ? k / 0.08 : 1, up = tilt[lap] * ease + (lap ? tilt[lap - 1] * (1 - ease) : 0);
  const eye = [1.75 * Math.cos(a) + 0.02 * Math.sin(41 * a), 1.5 + 0.02 * Math.sin(57 * a), 1.3 * Math.sin(a)], flat = unit([-eye[0] + 0.3 * Math.sin(3 * a), 0, -eye[2]]); return { eye, fwd: unit([flat[0], Math.tan(up), flat[2]]) }; });
const unfilmed = Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return { eye: [0.35 * Math.cos(a + 2), 1.4, 0.35 * Math.sin(a + 2)], fwd: unit([Math.cos(a), -0.12, Math.sin(a)]) }; }); // from the middle, looking out

const tmp = mkdtempSync(join(tmpdir(), 'room-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${tmp}`, '--enable-unsafe-webgpu', '--use-angle=metal', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
async function page(w, h) {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => 1).catch(() => 0)) break; }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let n = 0; const pend = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); });
  const send = (method, params = {}) => new Promise(res => { pend.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => { const r = (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error'); return r.result?.value; };
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await send('Page.enable'); await send('Page.navigate', { url: `${HOST}/` }); await sleep(2500);
  return { send, js, shot: async f => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(f, Buffer.from(s.result.data, 'base64')); } };
}

// runs in the page: the room
async function build(PC, SIZE, FOV, W, H) {
  const pc = await import(PC); document.body.innerHTML = `<canvas id="C" style="position:fixed;left:0;top:0;width:${W}px;height:${H}px"></canvas>`;
  const canvas = document.getElementById('C'), app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false, preserveDrawingBuffer: true } });
  app.graphicsDevice.maxPixelRatio = 1; app.setCanvasFillMode(pc.FILLMODE_NONE); app.setCanvasResolution(pc.RESOLUTION_FIXED, W, H);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h); const t = new pc.Texture(app.graphicsDevice, { width: w, height: h, mipmaps: true, anisotropy: 8, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR }); t.setSource(c); return t; };
  const noise = (g, w, h, n, a, s = 6) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${a * rnd()})`; g.fillRect(rnd() * w, rnd() * h, 1 + s * rnd(), 1 + s * rnd()); } };
  const plain = (c, a = 0.05) => tex(1024, 1024, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, a); });
  const wood = (c1, c2, nx = 8) => tex(2048, 2048, (g, w, h) => { for (let x = 0; x < nx; x++) for (let y = -1; y < 4; y++) { g.fillStyle = rnd() < 0.5 ? c1 : c2; g.fillRect(x * w / nx, (y + (x % 3) / 3) * h / 3, w / nx - 3, h / 3 - 3); } for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(40,20,5,${0.16 * rnd()})`; g.fillRect(rnd() * w, rnd() * h, 2, 30 + 160 * rnd()); } });
  const art = () => tex(512, 512, (g, w, h) => { g.fillStyle = `hsl(${360 * rnd()},45%,65%)`; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = `hsla(${360 * rnd()},65%,${25 + 50 * rnd()}%,.85)`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 10 + 70 * rnd(), 10 + 50 * rnd(), 3 * rnd(), 0, 7); g.fill(); } });
  const books = () => tex(1024, 1024, (g, w, h) => { g.fillStyle = '#3a2a1c'; g.fillRect(0, 0, w, h); for (let r = 0; r < 5; r++) for (let x = 12; x < w - 30;) { const bw = 12 + 26 * rnd(), bh = 110 + 60 * rnd(); g.fillStyle = `hsl(${360 * rnd()},${20 + 50 * rnd()}%,${20 + 50 * rnd()}%)`; g.fillRect(x, (r + 1) * h / 5 - 14 - bh, bw - 2, bh); g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x + 3, (r + 1) * h / 5 - bh + 10, bw - 8, 5 + 14 * rnd()); x += bw; } });
  const rug = tex(1024, 1024, (g, w, h) => { g.fillStyle = '#7d2f2a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { g.strokeStyle = ['#e2c58b', '#27415e', '#caa24f'][i % 3]; g.lineWidth = 9; g.strokeRect(20 + 38 * i, 20 + 38 * i, w - 40 - 76 * i, h - 40 - 76 * i); } noise(g, w, h, 30000, 0.2, 4); });
  const mat = t => { const m = new pc.StandardMaterial(); m.diffuseMap = t; m.gloss = 0.15; m.update(); return m; };
  const box = (size, pos, m, rot = 0, type = 'box') => { const e = new pc.Entity(); e.addComponent('render', { type, castShadows: true, receiveShadows: true }); e.render.material = m; e.setLocalScale(...size); e.setPosition(...pos); e.setEulerAngles(0, rot, 0); app.root.addChild(e); return e; };
  const [X, Y, Z] = SIZE, wall = mat(plain('#d8d0c2')), blank = mat(plain('#e6e3dc', 0.02)), dark = mat(wood('#5b3d26', '#4a301d', 4)), cloth = c => mat(plain(c, 0.16));
  box([X, 0.1, Z], [0, -0.05, 0], mat(wood('#b98a58', '#a87a4a', 12))); box([X, 0.1, Z], [0, Y + 0.05, 0], blank);
  box([X, Y, 0.1], [0, Y / 2, -Z / 2 - 0.05], wall); box([X, Y, 0.1], [0, Y / 2, Z / 2 + 0.05], wall); box([0.1, Y, Z], [-X / 2 - 0.05, Y / 2, 0], wall); box([0.1, Y, Z], [X / 2 + 0.05, Y / 2, 0], blank); // one bare wall, the hard part of real rooms
  box([2, 0.02, 1.4], [0, 0.01, 0], mat(rug)); box([0.9, 0.05, 0.6], [0, 0.42, 0], dark); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box([0.05, 0.4, 0.05], [0.4 * a, 0.2, 0.25 * b], dark);
  box([0.25, 0.04, 0.18], [0.15, 0.465, 0.05], mat(art()), 20); box([0.14, 0.2, 0.14], [-0.2, 0.545, -0.05], cloth('#c96f3b'), 0, 'cylinder');
  const sofa = cloth('#39566b'); box([2, 0.4, 0.75], [-0.3, 0.2, -Z / 2 + 0.42], sofa); box([2, 0.85, 0.2], [-0.3, 0.42, -Z / 2 + 0.12], sofa); for (const s of [-1, 1]) box([0.2, 0.6, 0.75], [-0.3 + s, 0.3, -Z / 2 + 0.42], sofa); box([0.4, 0.4, 0.15], [-0.9, 0.58, -Z / 2 + 0.34], mat(art()), 12); box([0.4, 0.4, 0.15], [0.3, 0.58, -Z / 2 + 0.34], mat(art()), -10);
  box([0.3, 2, 1.5], [-X / 2 + 0.16, 1, 0.3], mat(books())); box([0.45, 0.75, 1.2], [X / 2 - 0.25, 0.375, 0.5], dark); box([0.05, 0.6, 0.9], [X / 2 - 0.3, 1.07, 0.5], mat(plain('#15171a', 0.03)));
  box([1.3, 0.9, 0.45], [0.7, 0.45, Z / 2 - 0.25], dark); box([0.2, 0.35, 0.2], [0.35, 1.07, Z / 2 - 0.25], cloth('#e0b23c'), 0, 'cylinder'); box([0.35, 0.5, 0.35], [X / 2 - 0.35, 0.25, -Z / 2 + 0.35], cloth('#9a5b3a'), 0, 'cylinder');
  const leaf = cloth('#3c6b35'); for (let i = 0; i < 16; i++) box([0.12 + 0.16 * rnd(), 0.1 + 0.2 * rnd(), 0.12 + 0.12 * rnd()], [X / 2 - 0.4 + 0.45 * (rnd() - 0.6), 0.65 + 0.7 * rnd(), -Z / 2 + 0.4 + 0.45 * (rnd() - 0.4)], leaf, 180 * rnd(), 'sphere');
  for (const [w, h, p, r] of [[0.9, 0.65, [-1.2, 1.6, -Z / 2 + 0.02], 0], [0.5, 0.7, [0.6, 1.6, -Z / 2 + 0.02], 0], [0.7, 0.5, [-1.6, 1.5, Z / 2 - 0.02], 0], [0.6, 0.8, [0.7, 1.75, Z / 2 - 0.02], 0], [0.5, 0.5, [-X / 2 + 0.02, 1.6, -1.2], 90]]) { box([w + 0.07, h + 0.07, 0.02], p, dark, r); box([w, h, 0.035], p, mat(art()), r); }
  box([0.5, 0.06, 0.5], [0, Y - 0.04, 0], cloth('#f3ead2'), 0, 'cylinder'); app.scene.ambientLight = new pc.Color(0.5, 0.49, 0.47);
  for (const [p, i] of [[[0.3, Y - 0.35, 0.2], 1.1], [[-1.8, 1.9, -1.2], 0.4]]) { const l = new pc.Entity(); l.addComponent('light', { type: 'omni', range: 9, intensity: i, castShadows: i > 1, color: new pc.Color(1, 0.95, 0.86), shadowBias: 0.2, normalOffsetBias: 0.05 }); l.setPosition(...p); app.root.addChild(l); }
  const cam = new pc.Entity('camera'); cam.addComponent('camera', { fov: FOV, nearClip: 0.05, farClip: 30, clearColor: new pc.Color(0, 0, 0) }); app.root.addChild(cam);
  app.autoRender = false; app.start(); await new Promise(r => setTimeout(r, 500));
  window.__draw = ({ eye, fwd }) => new Promise(res => { cam.setPosition(...eye); cam.lookAt(eye[0] + fwd[0], eye[1] + fwd[1], eye[2] + fwd[2]); app.renderNextFrame = true; app.once('frameend', res); });
  window.__canvas = canvas;
}
async function film(MB, poses, W, H, FPS) {
  const mb = await import(MB), out = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() }), src = new mb.CanvasSource(window.__canvas, { codec: 'avc', bitrate: 14e6, keyFrameInterval: 1 });
  out.addVideoTrack(src, { frameRate: FPS }); await out.start();
  for (let i = 0; i < poses.length; i++) { await window.__draw(poses[i]); await src.add(i / FPS, 1 / FPS); }
  await out.finalize(); Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([out.target.buffer], { type: 'video/mp4' })), download: 'room.mp4' }).click();
}

const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const mat = p => { const z = p.fwd, x = unit(cross(z, [0, 1, 0])), y = cross(z, x); return [...x, ...y, ...z]; }; // world to camera, x right, y down, z forward
const mul = (Q, v) => [0, 1, 2].map(i => Q[3 * i] * v[0] + Q[3 * i + 1] * v[1] + Q[3 * i + 2] * v[2]);
const orth = M => { for (let k = 0; k < 40; k++) { const a = M.slice(0, 3), b = M.slice(3, 6), c = M.slice(6), d = dot(a, cross(b, c)), I = [...cross(b, c), ...cross(c, a), ...cross(a, b)].map(v => v / d); M = M.map((v, i) => (v + I[i]) / 2); } return M; };
// truth -> splat: the turn from the cameras' own headings, then scale and shift by least squares
function align(S, G) {
  const M = Array(9).fill(0); S.forEach((s, k) => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let r = 0; r < 3; r++) M[3 * i + j] += s.R[3 * r + i] * G[k].R[3 * r + j]; });
  const Q = orth(M.map(v => v / S.length)), mean = a => [0, 1, 2].map(i => a.reduce((x, p) => x + p[i], 0) / a.length), g = G.map(x => mul(Q, x.C)), mg = mean(g), ms = mean(S.map(x => x.C)); let a = 0, b = 0;
  S.forEach((s, i) => { const u = sub(g[i], mg); a += dot(u, sub(s.C, ms)); b += dot(u, u); }); const k = a / b; return { Q, k, t: sub(ms, mg.map(v => v * k)) };
}
const angle = (A, B) => Math.acos(Math.max(-1, Math.min(1, (A.reduce((x, v, i) => x + v * B[i], 0) - 1) / 2))) * 180 / Math.PI;

try {
  if (CMD === 'make') {
    const poses = walk(FPS * SECONDS), p = await page(W, H); writeFileSync(join(DIR, 'truth.json'), JSON.stringify({ poses, unfilmed, SIZE, FOV }));
    await p.js(`(${build})(${JSON.stringify(PC)}, ${JSON.stringify(SIZE)}, ${FOV}, ${W}, ${H})`);
    for (const [i, v] of unfilmed.entries()) { await p.js(`__draw(${JSON.stringify(v)})`); await sleep(150); await p.shot(join(DIR, `true-${i}.png`)); }
    const F = join(DIR, 'room.mp4'); rmSync(F, { force: true }); await p.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DIR });
    await p.js(`(${film})('/vendor/splatjs-a84620c/vendor/mediabunny.min.mjs', ${JSON.stringify(poses)}, ${W}, ${H}, ${FPS})`); for (let i = 0; i < 120 && !existsSync(F); i++) await sleep(500); await sleep(1000); console.log('made', F);
  } else {
    const T = JSON.parse(readFileSync(join(DIR, 'truth.json'))), v = await fetch(`${HOST}/api/jobs/${ID}/view.json`).then(r => r.json()), j = await fetch(`${HOST}/api/jobs/${ID}`).then(r => r.json()), G = T.poses.map(p => ({ C: p.eye, R: mat(p) }));
    const S = v.cams.map(c => ({ R: c.R, C: [0, 1, 2].map(i => -(c.R[i] * c.t[0] + c.R[3 + i] * c.t[1] + c.R[6 + i] * c.t[2])) }));
    // which true frame each camera was isn't saved: start from their order, then each takes the true pose nearest its own
    let pick = S.map((_, k) => Math.round(k * (G.length - 1) / (S.length - 1))), A, best = null;
    const where = s => { const inv = sub(s.C, A.t).map(x => x / A.k), C = [0, 1, 2].map(i => A.Q[i] * inv[0] + A.Q[3 + i] * inv[1] + A.Q[6 + i] * inv[2]), R = [0, 1, 2].flatMap(r => [0, 1, 2].map(c => s.R[3 * r] * A.Q[c] + s.R[3 * r + 1] * A.Q[3 + c] + s.R[3 * r + 2] * A.Q[6 + c])); return { C, R }; };
    // the path is nearly a circle, so that can settle a few degrees round from the truth: from many starts, the best fit wins
    const first = pick, fit = p => { for (let it = 0; it < 25; it++) { A = align(S, p.map(i => G[i])); let cost = 0; p = S.map(s => { const w = where(s); let b = 0, e = 1e9; G.forEach((g, i) => { const d = Math.hypot(...sub(g.C, w.C)) + angle(g.R, w.R) / 30; if (d < e) { e = d; b = i; } }); cost += Math.min(e, 0.5); return b; }); best = !best || cost < best.cost ? { cost, pick: p } : best; } };
    for (let o = -120; o <= 120; o += 12) fit(first.map(i => Math.max(0, Math.min(G.length - 1, i + o)))); pick = best.pick;
    A = align(S, pick.map(i => G[i])); const off = S.map((s, i) => { const w = where(s), g = G[pick[i]]; return [Math.hypot(...sub(g.C, w.C)) / T.SIZE[0] * 100, angle(g.R, w.R)]; }), third = G.length / 3;
    const p = await page(W, H), up = mul(A.Q, [0, 1, 0]);
    await p.js(`(async () => { localStorage.setItem('splatlet.clear', '0'); localStorage.setItem('splatlet.orbit', '0'); const pc = await import('${PC}'), { mountViewer } = await import(new URL('js/viewer.js', location.origin + '/').href);
      document.body.innerHTML = '<div id="S" style="position:fixed;inset:0;width:${W}px;height:${H}px"></div>'; const S = document.getElementById('S');
      await new Promise((res, rej) => mountViewer(S, { sogUrl: '/api/jobs/${ID}/splat.ply?r=2', filename: 'splat.ply', viewUrl: '/api/jobs/${ID}/view.json', onReady: res, onError: rej }).catch(rej)); S.insertAdjacentHTML('afterbegin', '<style>#S > :not(canvas) { display: none !important; }</style>');
      const app = pc.Application.getApplication(), cam = app.root.findByName('camera'); let pose = null; window.__at = p => { pose = p; }; app.on('prerender', () => { if (!pose) return; cam.camera.fov = ${T.FOV}; cam.setPosition(...pose[0]); cam.lookAt(new pc.Vec3(...pose[1]), new pc.Vec3(...pose[2])); }); })()`);
    const db = [], rows = [];
    if (process.env.DEBUG) console.log(await p.js(`JSON.stringify([...document.querySelectorAll('canvas')].map(c => [c.width, c.height, c.getBoundingClientRect().toJSON()]).concat([[innerWidth, innerHeight, document.documentElement.scrollWidth]]))`));
    for (const [i, u] of T.unfilmed.entries()) {
      const eye = mul(A.Q, u.eye).map((x, a) => x * A.k + A.t[a]), f = mul(A.Q, u.fwd); await p.js(`__at(${JSON.stringify([eye, eye.map((x, a) => x + f[a] * A.k), up])})`); await sleep(i ? 1200 : 4000); const o = join(tmp, `s-${i}.png`); await p.shot(o); rows.push(o);
      const raw = f2 => execFileSync('ffmpeg', ['-v', 'error', '-i', f2, '-vf', 'scale=360:-1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 }), x = raw(join(DIR, `true-${i}.png`)), y = raw(o); let e = 0; for (let k = 0; k < x.length; k++) e += (x[k] - y[k]) ** 2; db.push(10 * Math.log10(65025 / (e / x.length)));
    }
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...T.unfilmed.flatMap((_, i) => ['-i', join(DIR, `true-${i}.png`)]), ...rows.flatMap(r => ['-i', r]), '-filter_complex', `${Array.from({ length: 16 }, (_, i) => `[${i}]scale=240:-1[a${i}]`).join(';')};${[0, 8].map(o => `${Array.from({ length: 8 }, (_, i) => `[a${i + o}]`).join('')}hstack=8[r${o}]`).join(';')};[r0][r8]vstack`, '-q:v', '2', join(DIR, `${ID}.jpg`)]);
    console.log(JSON.stringify({ id: ID, frames: j.frames, placed: v.registered, checked: S.length, perLap: [0, 1, 2].map(l => pick.filter(i => Math.floor(i / third) === l).length), offPct: +med(off.map(o => o[0])).toFixed(2), offDeg: +med(off.map(o => o[1])).toFixed(2), bad: off.filter(o => o[0] > 5 || o[1] > 5).length, unfilmedPSNR: +(db.reduce((a, b) => a + b) / db.length).toFixed(2), each: db.map(d => +d.toFixed(1)) })); console.log(join(DIR, `${ID}.jpg`));
  }
} finally { chrome.kill(); }
process.exit(0);
