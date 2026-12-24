// The Pose page (#/s/<id>/pose, 2026-12-07): a person's 3D model as one surface that bends at 17 joints (js/rig.js
// finds them and ties each point to one bone, or two blended where they meet), posed by picking a part (tap it or pick
// it from the list) and turning it with three sliders, or set dancing to an animation (js/retarget.js, clips in
// /anims), then saved in any format. Offered only for one person standing with both legs and both arms apart from the
// body (the Model export page's check, js/mesh-worker.js poseCheck). The pose is kept per splat (splatlet.pose.<id>).
// The surface bends and stretches round each joint like the rigged figure (the user, 2026-12-07: rigid pieces looked
// segmented).
import { hold } from './wake.js?v=4';
import { poseTransforms } from './figure.js?v=7';
import { retarget, chain } from './retarget.js?v=3';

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
// Mixamo animations baked to joint positions (scripts/bake-anim.mjs), in public/anims
export const CLIPS = [['locking', 'Locking', 'hip hop dance'], ['wave-dance', 'Wave dance', 'hip hop arm wave'], ['samba', 'Samba', 'dance'], ['chicken', 'Chicken dance', 'flap and peck'],
  ['running', 'Goofy run', 'in place'], ['zombie', 'Zombie walk', 'in place'], ['jumping-jacks', 'Jumping jacks', 'exercise'], ['waving', 'Waving', 'hello']];
const FORMATS = [['glb', 'GLB', '3D apps, web'], ['usdz', 'USDZ', 'iPhone, iPad, Mac and AR'], ['zip', 'OBJ', '3D apps'], ['rigged', 'Rigged GLB', 'bends at the joints in any 3D app'], ['3mf', '3MF', 'colour print, 100 mm'], ['stl', 'STL', 'print, no colour, 100 mm']];
let worker = null;

export function renderPosePage(el, j, { toast }) {
  const KEY = `splatlet.pose.${j.id}`;
  let pose = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })(), sel = 'shoulder_L', clipName = null;
  el.innerHTML = `
    <div class="pass"><h1 class="mp-title">Pose ${esc(j.name)}</h1><p class="muted">Pick a part, then turn it, or set it dancing.</p></div>
    <div class="stage pose-stage" id="pose-stage" role="group" aria-label="The 3D model. Drag to turn the view, tap a part to pick it, scroll or pinch to zoom.">
      <div class="loading" id="pose-loading"><div class="pose-wait"><p class="muted" id="pose-progress">Making the model… 0%</p><div class="meter" role="progressbar" aria-labelledby="pose-progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="pose-meter"><i></i></div></div></div>
    </div>
    <section class="mp-card pose-panel" aria-labelledby="pose-part-h" hidden id="pose-panel">
      <h2 id="pose-part-h">Upper arm</h2>
      <p class="fine" id="pose-kept" hidden></p>
      <div class="pose-sliders">${AXES.map(([a, t, d]) => `<label class="pose-slider"><span><b>${t}</b> <span class="muted">${d}</span></span><input type="range" min="-180" max="180" step="1" value="0" data-axis="${a}" aria-label="${t} ${d}"><output data-val="${a}">0°</output></label>`).join('')}</div>
      <div class="pose-actions"><button class="btn ghost" type="button" id="pose-reset-part">Straighten this part</button><button class="btn ghost" type="button" id="pose-reset-all">Back to the scan’s pose</button></div>
      <div class="pose-parts">${PARTS.map(([g, ps]) => `<div class="pose-group"><h3>${g}</h3>${ps.map(([b, t]) => `<button class="pose-part" type="button" data-bone="${b}" aria-pressed="false">${t}</button>`).join('')}</div>`).join('')}</div>
    </section>
    <section class="mp-card" aria-labelledby="pose-anim-h" hidden id="pose-anim">
      <h2 id="pose-anim-h">Animate</h2>
      <div class="mp-apps">${CLIPS.map(([c, t, d]) => `<button class="btn mp-app" type="button" data-clip="${c}" aria-pressed="false"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
      <div class="pose-actions"><button class="btn ghost" type="button" id="pose-stop" disabled>Stop</button><button class="btn" type="button" id="pose-save-anim" disabled>Save it dancing (animated GLB)</button></div>
    </section>
    <section class="mp-card" aria-labelledby="pose-save-h" hidden id="pose-save">
      <h2 id="pose-save-h">Save it in this pose</h2>
      <div class="mp-apps">${FORMATS.map(([f, t, d]) => `<button class="btn mp-app" type="button" data-out="${f}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
    </section>`;
  const stage = el.querySelector('#pose-stage'), $$ = s => el.querySelectorAll(s);
  worker?.terminate(); worker = new Worker(new URL('./mesh-worker.js?v=107', import.meta.url), { type: 'module' });
  const url = `/api/jobs/${j.id}/splat.ply?r=2`, viewUrl = `/api/jobs/${j.id}/view.json`;
  let queue = Promise.resolve(), release = null;
  const run = (msg, onProgress) => { const p = queue.then(() => new Promise((res, rej) => {
    const unhold = hold(), make = () => new Worker(new URL('./mesh-worker.js?v=107', import.meta.url), { type: 'module' }); release = unhold;
    worker ??= make(); worker.onerror = e => { unhold(); worker?.terminate(); worker = null; rej(new Error(e.message || 'this device ran out of room for it')); }; // it died: without this the page waited for ever
    worker.onmessage = ({ data }) => { if (data.progress != null) { onProgress?.(data.progress); return; } unhold(); data.error ? rej(new Error(data.error)) : res(data); };
    worker.postMessage({ url, viewUrl, name: j.name, ...msg });
  })); queue = p.catch(() => {}); return p; };
  const save = (blob, file) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
  let view = null, alive = true, joints = null;
  el.addEventListener('pose-leave', () => { alive = false; release?.(); view?.destroy(); worker?.terminate(); worker = null; }, { once: true });

  run({ format: 'pose' }, p => {
    const pc = Math.round(100 * p), e = el.querySelector('#pose-progress'), m = el.querySelector('#pose-meter');
    if (e) e.textContent = `Making the model… ${pc}%`; if (m) { m.setAttribute('aria-valuenow', pc); m.firstChild.style.width = `${pc}%`; }
  }).then(async ({ pose: F }) => {
    if (!alive) return;
    if (!F?.ok) { el.querySelector('#pose-loading').innerHTML = `<p class="muted">This one can’t be posed: ${esc((F?.why || []).join(', ') || 'no person found')}. Posing needs one person standing.</p>`; return; }
    joints = F.joints;
    const known = new Set(joints.map(jt => jt.name)); for (const k of Object.keys(pose)) if (!known.has(k)) delete pose[k];
    view = await mountPose(stage, F, b => { if (!clipName) pick(b); });
    if (!alive) { view.destroy(); return; }
    el.querySelector('#pose-loading').remove(); for (const id of ['pose-panel', 'pose-anim', 'pose-save']) el.querySelector(`#${id}`).hidden = false;
    // limbs the scan couldn't separate (arms against the body, legs together) move with the body and aren't listed
    const fixed = new Set(F.fixed || []);
    for (const b of $$('.pose-part')) if (fixed.has(b.dataset.bone)) b.hidden = true;
    for (const g of $$('.pose-group')) g.hidden = ![...g.querySelectorAll('.pose-part')].some(b => !b.hidden);
    pose = Object.fromEntries(Object.entries(pose).filter(([k]) => !fixed.has(k)));
    if (F.kept?.length) {
      const many = F.kept.length > 1 || F.kept[0] === 'legs' || F.kept[0] === 'arms', t = el.querySelector('#pose-kept');
      t.textContent = `The ${F.kept.join(' and ')} ${many ? 'move' : 'moves'} with the body: ${many ? 'they were' : 'it was'} against it in the scan, so ${many ? 'they' : 'it'} can't be posed on ${many ? 'their' : 'its'} own.`;
      t.hidden = false;
    }
    if (fixed.has(sel)) sel = [...$$('.pose-part')].find(b => !b.hidden)?.dataset.bone || 'head';
    view.setPose(pose); pick(sel);
  }).catch(e => { if (alive) el.querySelector('#pose-loading').innerHTML = `<p class="error">The model couldn’t be made: ${esc(e.message)}</p>`; });

  function pick(b) {
    sel = b; el.querySelector('#pose-part-h').textContent = LABEL[b] || b;
    for (const x of $$('.pose-part')) x.setAttribute('aria-pressed', String(x.dataset.bone === b));
    const v = pose[b] || [0, 0, 0];
    for (const r of $$('[data-axis]')) { r.value = v[+r.dataset.axis]; el.querySelector(`[data-val="${r.dataset.axis}"]`).textContent = `${r.value}°`; }
    view?.highlight(b);
  }
  const keep = () => { const clean = Object.fromEntries(Object.entries(pose).filter(([, v]) => v.some(x => x))); localStorage.setItem(KEY, JSON.stringify(clean)); };
  const stop = () => { clipName = null; view?.play(null); view?.setPose(pose); view?.highlight(sel); for (const b of $$('[data-clip]')) b.setAttribute('aria-pressed', 'false'); el.querySelector('#pose-stop').disabled = el.querySelector('#pose-save-anim').disabled = true; };
  $$('[data-axis]').forEach(r => r.addEventListener('input', () => {
    if (clipName) stop();
    const v = (pose[sel] ||= [0, 0, 0]); v[+r.dataset.axis] = +r.value;
    el.querySelector(`[data-val="${r.dataset.axis}"]`).textContent = `${r.value}°`; view?.setPose(pose); keep();
  }));
  $$('.pose-part').forEach(b => b.addEventListener('click', () => { if (clipName) stop(); pick(b.dataset.bone); }));
  el.querySelector('#pose-reset-part').addEventListener('click', () => { if (clipName) stop(); delete pose[sel]; view?.setPose(pose); pick(sel); keep(); });
  el.querySelector('#pose-reset-all').addEventListener('click', () => { if (clipName) stop(); pose = {}; view?.setPose(pose); pick(sel); keep(); });
  $$('[data-clip]').forEach(b => b.addEventListener('click', async () => {
    try {
      const c = await fetch(`/anims/${b.dataset.clip}.json?v=3`).then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); });
      clipName = b.dataset.clip; view.play(retarget(joints, c)); view.highlight(null);
      for (const x of $$('[data-clip]')) x.setAttribute('aria-pressed', String(x === b));
      el.querySelector('#pose-stop').disabled = el.querySelector('#pose-save-anim').disabled = false;
    } catch (e) { toast(`The animation couldn’t be loaded: ${e.message}`); }
  }));
  el.querySelector('#pose-stop').addEventListener('click', stop);
  const busy = on => $$('button[data-out], #pose-save-anim').forEach(x => { x.disabled = on || (x.id === 'pose-save-anim' && !clipName); });
  el.querySelector('#pose-save-anim').addEventListener('click', async e => {
    const b = e.currentTarget, label = b.textContent, c = clipName; busy(true); b.textContent = 'Writing…';
    try { const r = await run({ format: 'posed', out: 'animated', anim: c }); save(r.blob, `${j.name} ${c}.glb`); }
    catch (err) { toast(`The file couldn’t be made: ${err.message}`); } finally { b.textContent = label; busy(false); }
  });
  $$('button[data-out]').forEach(b => b.addEventListener('click', async () => {
    const out = b.dataset.out, html = b.innerHTML; busy(true); b.querySelector('span').textContent = 'Writing…';
    try { const r = await run({ format: 'posed', pose, out }); save(r.blob, `${j.name} posed${out === 'rigged' ? ' rigged.glb' : `.${out}`}`); }
    catch (e) { toast(`The file couldn’t be made: ${e.message}`); }
    finally { b.innerHTML = html; busy(false); }
  }));
}

// The surface drawn with PlayCanvas and bent on the CPU each time the pose or the animation's frame changes: each point
// is its rest place about each of its two bones, turned and moved with them, blended by its weights. Drag turns the
// view, a tap picks the part under it (the nearest drawn point there), the wheel or a pinch zooms.
export async function mountPose(stage, F, onPick) {
  const pc = await import(PC), canvas = document.createElement('canvas'); stage.prepend(canvas);
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false } });
  app.setCanvasFillMode(pc.FILLMODE_NONE); app.setCanvasResolution(pc.RESOLUTION_AUTO); app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, 2);
  const fit = () => app.resizeCanvas(stage.clientWidth, stage.clientHeight), ro = new ResizeObserver(fit); ro.observe(stage); fit(); app.start();
  const bm = await createImageBitmap(new Blob([F.jpeg], { type: 'image/jpeg' })), tex = new pc.Texture(app.graphicsDevice, { width: bm.width, height: bm.height, mipmaps: true });
  tex.setSource(bm);
  const S = F.skin, n = S.pos.length / 3, J = F.joints, nj = J.length;
  // each point about its two bones' joints
  const o0 = new Float32Array(3 * n), o1 = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { o0[3 * i + a] = S.pos[3 * i + a] - J[S.j[2 * i]].pos[a]; o1[3 * i + a] = S.pos[3 * i + a] - J[S.j[2 * i + 1]].pos[a]; }
  const cur = Float32Array.from(S.pos), col = new Uint8Array(4 * n).fill(255);
  const mesh = new pc.Mesh(app.graphicsDevice); mesh.setPositions(cur); mesh.setUvs(0, S.st); mesh.setColors32(col); mesh.setIndices(S.idx); mesh.update();
  const mat = new pc.StandardMaterial(); mat.emissiveMap = tex; mat.emissive = new pc.Color(1, 1, 1); mat.emissiveVertexColor = true; mat.diffuse = new pc.Color(0, 0, 0); mat.useLighting = false; mat.cull = pc.CULLFACE_NONE; mat.update();
  const mi = new pc.MeshInstance(mesh, mat); mi.cull = false; // its bounds move as it bends
  const ent = new pc.Entity('figure'); ent.addComponent('render', { meshInstances: [mi] }); app.root.addChild(ent);
  const bend = (W, G) => { // W: 9 per joint, G: 3 per joint
    for (let i = 0; i < n; i++) {
      const b0 = S.j[2 * i], b1 = S.j[2 * i + 1], w0 = S.w[2 * i], w1 = S.w[2 * i + 1];
      for (let a = 0; a < 3; a++) {
        let v = 0;
        if (w0) { const r = 9 * b0 + 3 * a; v += w0 * (W[r] * o0[3 * i] + W[r + 1] * o0[3 * i + 1] + W[r + 2] * o0[3 * i + 2] + G[b0][a]); }
        if (w1) { const r = 9 * b1 + 3 * a; v += w1 * (W[r] * o1[3 * i] + W[r + 1] * o1[3 * i + 1] + W[r + 2] * o1[3 * i + 2] + G[b1][a]); }
        cur[3 * i + a] = v;
      }
    }
    mesh.setPositions(cur); mesh.update(pc.PRIMITIVE_TRIANGLES, false);
  };
  // the camera orbits the figure's middle; it starts in front of it (the figure faces +z)
  let H = 0; for (const jt of J) H = Math.max(H, jt.pos[1]); H = Math.max(H * 1.1, 0.1);
  const target = new pc.Vec3(0, H / 2, 0), cam = new pc.Entity('camera'); cam.addComponent('camera', { clearColor: new pc.Color(0.043, 0.039, 0.035), fov: 40, nearClip: H / 200, farClip: H * 50 }); app.root.addChild(cam);
  let yaw = 0, pitch = 8, dist = H * 2.3; // room for arms overhead (jumping jacks)
  const place = () => { const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180; cam.setPosition(target.x + dist * Math.sin(y) * Math.cos(p), target.y + dist * Math.sin(p), target.z + dist * Math.cos(y) * Math.cos(p)); cam.lookAt(target); };
  place();
  // playing: the clip's frame by the clock, looped
  let clip = null, t0 = 0, lastF = -1;
  app.on('update', () => {
    if (!clip) return;
    const f = Math.floor(((performance.now() - t0) / 1000) * clip.fps) % clip.frames; if (f === lastF) return; lastF = f;
    const Wf = clip.W.subarray(9 * nj * f, 9 * nj * (f + 1)); bend(Wf, chain(J, Wf, [clip.T[3 * f], clip.T[3 * f + 1], clip.T[3 * f + 2]]));
    // the view follows the dancer across the floor (Locking travels a metre or so to each side)
    target.x += 0.2 * (clip.T[3 * f] - target.x); target.z += 0.2 * (clip.T[3 * f + 2] - target.z); place();
  });
  const pts = new Map(); let moved = 0, pinch0 = 0;
  const down = e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
  const move = e => {
    const last = pts.get(e.pointerId); if (!last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) dist = Math.min(H * 6, Math.max(H * 0.3, dist * pinch0 / d)); pinch0 = d; }
    else { yaw -= dx * 0.4; pitch = Math.max(-80, Math.min(80, pitch + dy * 0.3)); }
    place();
  };
  const up = e => {
    const was = pts.has(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0;
    if (!was || moved > 6 || pts.size) return;
    // a tap: the nearest drawn point within 10 px of it, the part that point belongs to
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const vp = new pc.Mat4().mul2(cam.camera.projectionMatrix, cam.camera.viewMatrix).data;
    let best = -1, bz = Infinity;
    for (let i = 0; i < n; i++) {
      const X = cur[3 * i], Y = cur[3 * i + 1], Z = cur[3 * i + 2], w = vp[3] * X + vp[7] * Y + vp[11] * Z + vp[15]; if (w <= 0) continue;
      const sx = ((vp[0] * X + vp[4] * Y + vp[8] * Z + vp[12]) / w * 0.5 + 0.5) * r.width, sy = (0.5 - (vp[1] * X + vp[5] * Y + vp[9] * Z + vp[13]) / w * 0.5) * r.height;
      if (Math.abs(sx - x) > 10 || Math.abs(sy - y) > 10) continue;
      if (w < bz) { bz = w; best = i; }
    }
    if (best >= 0) onPick(J[S.region[best]].name);
  };
  const wheel = e => { e.preventDefault(); dist = Math.min(H * 6, Math.max(H * 0.3, dist * Math.exp(e.deltaY * 0.0015))); place(); };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false }); canvas.style.touchAction = 'none';
  const ix = Object.fromEntries(J.map((jt, i) => [jt.name, i]));
  return {
    setPose(pose) { const { R, G } = poseTransforms(J, pose), W = new Float32Array(9 * nj); R.forEach((m, i) => W.set(m, 9 * i)); bend(W, G); },
    play(c) { clip = c; t0 = performance.now(); lastF = -1; if (!c) { target.x = 0; target.z = 0; place(); } },
    // the picked part tinted lime (its points' colour; the texture is multiplied by it)
    highlight(b) { const k = b == null ? -1 : ix[b]; for (let i = 0; i < n; i++) { const on = S.region[i] === k; col[4 * i] = on ? 210 : 255; col[4 * i + 2] = on ? 140 : 255; } mesh.setColors32(col); mesh.update(pc.PRIMITIVE_TRIANGLES, false); },
    destroy() { ro.disconnect(); app.destroy(); canvas.remove(); bm.close?.(); },
  };
}
