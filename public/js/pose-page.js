// The Pose page (#/s/<id>/pose, 2026-12-07): a person's 3D model in rigid pieces that turn at their joints (js/rig.js
// finds 17 joints, js/figure.js cuts the pieces and rounds their caps), posed by picking a part (tap it or pick it from
// the list) and turning it with three sliders, then saved in any format with the pose. Offered only for one person
// standing with both legs and both arms apart from the body (the Model export page's check, js/mesh-worker.js
// poseCheck). The pose is kept on this device per splat (splatlet.pose.<id>).
import { hold } from './wake.js?v=3';
import { turn3, quat3 } from './figure.js?v=4';

const PC = 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// the parts as people call them, in the list's order (the figure's left is the person's own left)
const PARTS = [
  ['Body', [['hips', 'Whole body'], ['spine', 'Waist'], ['chest', 'Chest'], ['neck', 'Neck'], ['head', 'Head']]],
  ['Left arm', [['shoulder_L', 'Upper arm'], ['elbow_L', 'Forearm'], ['wrist_L', 'Hand']]],
  ['Right arm', [['shoulder_R', 'Upper arm'], ['elbow_R', 'Forearm'], ['wrist_R', 'Hand']]],
  ['Left leg', [['hip_L', 'Thigh'], ['knee_L', 'Shin'], ['ankle_L', 'Foot']]],
  ['Right leg', [['hip_R', 'Thigh'], ['knee_R', 'Shin'], ['ankle_R', 'Foot']]],
];
const LABEL = Object.fromEntries(PARTS.flatMap(([g, ps]) => ps.map(([b, t]) => [b, g === 'Body' ? t : `${g.replace(' arm', '').replace(' leg', '')} ${t.toLowerCase()}`])));
// x bends forward and back, z raises to the side, y twists (js/figure.js turn3), each about the part's own joint
const AXES = [[0, 'Bend', 'forward and back'], [2, 'Raise', 'out to the side'], [1, 'Twist', 'round its own length']];
const FORMATS = [['glb', 'GLB', '3D apps, web'], ['usdz', 'USDZ', 'iPhone, iPad, Mac and AR'], ['zip', 'OBJ', '3D apps'], ['parts', 'Posable GLB', 'still in pieces, opens in this pose'], ['3mf', '3MF', 'colour print, 100 mm'], ['stl', 'STL', 'print, no colour, 100 mm']];
let worker = null;

export function renderPosePage(el, j, { toast }) {
  const KEY = `splatlet.pose.${j.id}`;
  let pose = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })(), sel = 'shoulder_L';
  el.innerHTML = `
    <div class="pass"><h1 class="mp-title">Pose ${esc(j.name)}</h1><p class="muted">Pick a part, then turn it. Each part turns at its joint as one solid piece.</p></div>
    <div class="stage pose-stage" id="pose-stage" role="group" aria-label="The 3D model. Drag to turn the view, tap a part to pick it, scroll or pinch to zoom.">
      <div class="loading" id="pose-loading"><div class="pose-wait"><p class="muted" id="pose-progress">Making the model… 0%</p><div class="meter" role="progressbar" aria-labelledby="pose-progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="pose-meter"><i></i></div></div></div>
    </div>
    <section class="mp-card pose-panel" aria-labelledby="pose-part-h" hidden id="pose-panel">
      <h2 id="pose-part-h">Upper arm</h2>
      <div class="pose-sliders">${AXES.map(([a, t, d]) => `<label class="pose-slider"><span><b>${t}</b> <span class="muted">${d}</span></span><input type="range" min="-180" max="180" step="1" value="0" data-axis="${a}" aria-label="${t} ${d}"><output data-out="${a}">0°</output></label>`).join('')}</div>
      <div class="pose-actions"><button class="btn ghost" type="button" id="pose-reset-part">Straighten this part</button><button class="btn ghost" type="button" id="pose-reset-all">Back to the scan’s pose</button></div>
      <div class="pose-parts">${PARTS.map(([g, ps]) => `<div class="pose-group"><h3>${g}</h3>${ps.map(([b, t]) => `<button class="pose-part" type="button" data-bone="${b}" aria-pressed="false">${t}</button>`).join('')}</div>`).join('')}</div>
    </section>
    <section class="mp-card" aria-labelledby="pose-save-h" hidden id="pose-save">
      <h2 id="pose-save-h">Save it in this pose</h2>
      <div class="mp-apps">${FORMATS.map(([f, t, d]) => `<button class="btn mp-app" type="button" data-out="${f}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
    </section>`;
  const stage = el.querySelector('#pose-stage'), panel = el.querySelector('#pose-panel'), saveCard = el.querySelector('#pose-save');
  worker?.terminate(); worker = new Worker(new URL('./mesh-worker.js?v=40', import.meta.url), { type: 'module' });
  const url = `/api/jobs/${j.id}/splat.ply?r=2`, viewUrl = `/api/jobs/${j.id}/view.json`;
  let queue = Promise.resolve();
  const run = (msg, onProgress) => { const p = queue.then(() => new Promise((res, rej) => {
    const unhold = hold();
    worker.onmessage = ({ data }) => { if (data.progress != null) { onProgress?.(data.progress); return; } unhold(); data.error ? rej(new Error(data.error)) : res(data); };
    worker.postMessage({ url, viewUrl, name: j.name, ...msg });
  })); queue = p.catch(() => {}); return p; };
  const save = (blob, file) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
  let view = null, alive = true;
  el.addEventListener('pose-leave', () => { alive = false; view?.destroy(); worker?.terminate(); worker = null; }, { once: true });

  run({ format: 'pose' }, p => {
    const pc = Math.round(100 * p), e = el.querySelector('#pose-progress'), m = el.querySelector('#pose-meter');
    if (e) e.textContent = `Making the model… ${pc}%`; if (m) { m.setAttribute('aria-valuenow', pc); m.firstChild.style.width = `${pc}%`; }
  }).then(async ({ pose: F }) => {
    if (!alive) return;
    if (!F?.ok) { el.querySelector('#pose-loading').innerHTML = `<p class="muted">This one can’t be posed: ${esc((F?.why || []).join(', ') || 'no person found')}. Posing needs one person standing, legs apart and arms away from the body.</p>`; return; }
    const known = new Set(F.joints.map(jt => jt.name)); for (const k of Object.keys(pose)) if (!known.has(k)) delete pose[k];
    view = await mountPose(stage, F, b => pick(b));
    if (!alive) { view.destroy(); return; }
    el.querySelector('#pose-loading').remove(); panel.hidden = false; saveCard.hidden = false;
    for (const b of el.querySelectorAll('.pose-part')) if (!F.pieces.some(p => p.name === b.dataset.bone)) b.hidden = true;
    view.setPose(pose); pick(sel);
  }).catch(e => { if (alive) el.querySelector('#pose-loading').innerHTML = `<p class="error">The model couldn’t be made: ${esc(e.message)}</p>`; });

  function pick(b) {
    sel = b; el.querySelector('#pose-part-h').textContent = LABEL[b] || b;
    for (const x of el.querySelectorAll('.pose-part')) x.setAttribute('aria-pressed', String(x.dataset.bone === b));
    const v = pose[b] || [0, 0, 0];
    for (const r of el.querySelectorAll('[data-axis]')) { r.value = v[+r.dataset.axis]; el.querySelector(`[data-out="${r.dataset.axis}"]`).textContent = `${r.value}°`; }
    view?.highlight(b);
  }
  const keep = () => { const clean = Object.fromEntries(Object.entries(pose).filter(([, v]) => v.some(x => x))); localStorage.setItem(KEY, JSON.stringify(clean)); };
  el.querySelectorAll('[data-axis]').forEach(r => r.addEventListener('input', () => {
    const v = (pose[sel] ||= [0, 0, 0]); v[+r.dataset.axis] = +r.value;
    el.querySelector(`[data-out="${r.dataset.axis}"]`).textContent = `${r.value}°`; view?.setPose(pose); keep();
  }));
  el.querySelectorAll('.pose-part').forEach(b => b.addEventListener('click', () => pick(b.dataset.bone)));
  el.querySelector('#pose-reset-part').addEventListener('click', () => { delete pose[sel]; view?.setPose(pose); pick(sel); keep(); });
  el.querySelector('#pose-reset-all').addEventListener('click', () => { pose = {}; view?.setPose(pose); pick(sel); keep(); });
  el.querySelectorAll('[data-out]').forEach(b => b.tagName === 'BUTTON' && b.addEventListener('click', async () => {
    const out = b.dataset.out, html = b.innerHTML; el.querySelectorAll('button[data-out]').forEach(x => { x.disabled = true; }); b.querySelector('span').textContent = 'Writing…';
    try { const r = await run({ format: 'posed', pose, out }); save(r.blob, `${j.name} posed${out === 'parts' ? ' pieces.glb' : `.${out}`}`); }
    catch (e) { toast(`The file couldn’t be made: ${e.message}`); }
    finally { b.innerHTML = html; el.querySelectorAll('button[data-out]').forEach(x => { x.disabled = false; }); }
  }));
}

// The pieces drawn with PlayCanvas: a node per joint (turned by the pose), each piece hanging from its joint. Drag turns
// the view, a tap picks the part under it, the wheel or a pinch zooms.
async function mountPose(stage, F, onPick) {
  const pc = await import(PC), canvas = document.createElement('canvas'); stage.prepend(canvas);
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false, preserveDrawingBuffer: true } });
  app.setCanvasFillMode(pc.FILLMODE_NONE); app.setCanvasResolution(pc.RESOLUTION_AUTO); app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, 2);
  const fit = () => app.resizeCanvas(stage.clientWidth, stage.clientHeight), ro = new ResizeObserver(fit); ro.observe(stage); fit(); app.start();
  const bm = await createImageBitmap(new Blob([F.jpeg], { type: 'image/jpeg' })), tex = new pc.Texture(app.graphicsDevice, { width: bm.width, height: bm.height, mipmaps: true });
  tex.setSource(bm);
  const mat = tint => { const m = new pc.StandardMaterial(); m.emissiveMap = tex; m.emissive = tint; m.diffuse = new pc.Color(0, 0, 0); m.useLighting = false; m.update(); return m; };
  const plain = mat(new pc.Color(1, 1, 1)), lit = mat(new pc.Color(0.82, 1, 0.55)); // the picked part, tinted lime
  const nodes = F.joints.map(jt => new pc.Entity(jt.name));
  F.joints.forEach((jt, i) => { const par = jt.parent >= 0 ? F.joints[jt.parent].pos : [0, 0, 0]; nodes[i].setLocalPosition(...jt.pos.map((v, a) => v - par[a])); (jt.parent >= 0 ? nodes[jt.parent] : app.root).addChild(nodes[i]); });
  const byInstance = new Map(), instOf = new Map();
  for (const p of F.pieces) {
    const m = new pc.Mesh(app.graphicsDevice); m.setPositions(p.pos); m.setNormals(p.nrm); m.setUvs(0, p.st); m.setIndices(p.idx); m.update();
    const mi = new pc.MeshInstance(m, plain), e = new pc.Entity(`${p.name} piece`); e.addComponent('render', { meshInstances: [mi] });
    nodes[p.b].addChild(e); byInstance.set(mi, p.name); instOf.set(p.name, mi);
  }
  // the camera orbits the figure's middle; it starts in front of it (the figure faces +z)
  let H = 0; for (const jt of F.joints) H = Math.max(H, jt.pos[1]); H = Math.max(H * 1.1, 0.1);
  const target = new pc.Vec3(0, H / 2, 0), cam = new pc.Entity('camera'); cam.addComponent('camera', { clearColor: new pc.Color(0.043, 0.039, 0.035), fov: 40, nearClip: H / 200, farClip: H * 50 }); app.root.addChild(cam);
  let yaw = 0, pitch = 8, dist = H * 1.9;
  const place = () => { const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180; cam.setPosition(target.x + dist * Math.sin(y) * Math.cos(p), target.y + dist * Math.sin(p), target.z + dist * Math.cos(y) * Math.cos(p)); cam.lookAt(target); };
  place();
  const picker = new pc.Picker(app, 1, 1), pts = new Map(); let moved = 0, pinch0 = 0;
  const down = e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
  const move = e => {
    const last = pts.get(e.pointerId); if (!last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) dist = Math.min(H * 6, Math.max(H * 0.3, dist * pinch0 / d)); pinch0 = d; }
    else { yaw -= dx * 0.4; pitch = Math.max(-80, Math.min(80, pitch + dy * 0.3)); }
    place();
  };
  const up = async e => {
    const was = pts.has(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0;
    if (!was || moved > 6 || pts.size) return;
    // a tap: the part under it
    const r = canvas.getBoundingClientRect(), s = app.graphicsDevice.width / r.width, w = app.graphicsDevice.width, h = app.graphicsDevice.height;
    picker.resize(w, h); picker.prepare(cam.camera, app.scene);
    const x = Math.round((e.clientX - r.left) * s), y = Math.round((e.clientY - r.top) * s);
    const got = picker.getSelectionAsync ? await picker.getSelectionAsync(x, y, 1, 1) : picker.getSelection(x, y, 1, 1);
    const name = got?.[0] && byInstance.get(got[0]); if (name) onPick(name);
  };
  const wheel = e => { e.preventDefault(); dist = Math.min(H * 6, Math.max(H * 0.3, dist * Math.exp(e.deltaY * 0.0015))); place(); };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false }); canvas.style.touchAction = 'none';
  return {
    setPose(pose) { F.joints.forEach((jt, i) => { const q = quat3(turn3(pose[jt.name] || [0, 0, 0])); nodes[i].setLocalRotation(new pc.Quat(q[0], q[1], q[2], q[3])); }); },
    highlight(b) { for (const [name, mi] of instOf) mi.material = name === b ? lit : plain; },
    destroy() { ro.disconnect(); app.destroy(); canvas.remove(); bm.close?.(); },
  };
}
