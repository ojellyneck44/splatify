// Splat viewer: PlayCanvas engine (MIT) loads the .sog straight from the API. Camera controls (orbit, pan, zoom, fly,
// auto-orbit, clear view) are in viewer-controls.js, shared with the scans page.
const PC = 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs';

export async function mountViewer(stage, { sogUrl, filename = 'splat.sog', name, viewUrl, onReady, onError, say, video: withVideo = true }) {
  const pc = await import(PC);
  const canvas = document.createElement('canvas');
  stage.prepend(canvas);
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: false, alpha: false } });
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  const dev = app.graphicsDevice, sharp = Math.min(devicePixelRatio, 2); dev.maxPixelRatio = sharp;
  const fit = () => { app.resizeCanvas(stage.clientWidth, stage.clientHeight); app.renderNextFrame = true; }; // resizing clears the canvas, so it's drawn even when nothing else is
  const ro = new ResizeObserver(fit); ro.observe(stage); fit();
  app.start();

  const view = await fetch(viewUrl).then(r => (r.ok ? r.json() : null)).catch(() => null)
    || { target: [0, 0, 0], eye: [0, 0, -3], up: [0, -1, 0] };
  const cam = new pc.Entity('camera', app);
  cam.addComponent('camera', { clearColor: new pc.Color(0.043, 0.039, 0.035), fov: 60 });
  app.root.addChild(cam);
  const { mountControls, roomWalls } = await import('./viewer-controls.js?v=37');
  const controls = mountControls(pc, app, cam, stage, view);

  // Drawn only while something changes, and never behind an open sheet: a still splat was drawn over and over, which kept a phone
  // too busy to answer a tap (and warm). Its splats are sorted for a new view a little after it's drawn, so a few more draws follow.
  let last = [], since = 0, frames = 0, seen = 0, dead = false;
  const wake = () => { since = performance.now(); frames = 0; };
  const idle = () => {
    const covered = !!document.querySelector('dialog[open]'), now = [...cam.getWorldTransform().data, cam.camera.nearClip, controls.state.clear], d = controls.state.dist;
    const t = performance.now(); if (t - seen > 1000) wake(); seen = t; // back from another tab or app, which can lose what was drawn
    app.timeScale = covered ? 0 : 1;
    if (covered) { app.autoRender = false; wake(); return; }
    if (now.some((v, i) => !(Math.abs(v - last[i]) < (i > 11 ? 1e-4 * d : 1e-4))) || controls.bar.classList.contains('busy') || stage.style.clipPath) { last = now; wake(); } // clipPath: going in or out of full screen, which iPhone Safari doesn't show over a canvas that isn't being drawn (it froze, then jumped)
    app.autoRender = performance.now() - since < 1500 || ++frames < 8;
  };
  app.on('update', idle);
  // A phone that can't keep up draws at fewer pixels while the view moves, and sharp again once it stops. Full screen on a phone is
  // about twice the pixels of the card: frames there took so long that a tap on the way out waited seconds (the user, 2026-12-14).
  let moving = sharp, slow = 0, fast = 0, still = false;
  const ratio = r => { if (dev.maxPixelRatio !== r) { dev.maxPixelRatio = r; fit(); } };
  app.on('frameupdate', ms => {
    if (controls.bar?.classList.contains('busy')) return; // the 360° video sets its own size
    if (!app.autoRender) { if (!still) { still = true; ratio(sharp); } return; }
    if (still) { still = false; ratio(moving); slow = fast = 0; return; }
    if (ms > 1000) return; // back from elsewhere, not slow
    if (ms > 45) { fast = 0; if (++slow >= 5 && moving > 1) { moving = Math.max(1, moving * 0.75); slow = 0; ratio(moving); } }
    else if (ms < 22) { slow = 0; if (++fast >= 120 && moving < sharp) { moving = Math.min(sharp, moving / 0.75); fast = 0; ratio(moving); } }
  });

  // A room's floor gets its backing the first time you look from outside or above, and only while you do (js/floor-back.js)
  const outside = roomWalls(view); let back = null, backer = null, backUrl = null, asked = !/\.ply$/.test(filename) || !view.shape, soon = false;
  const underFloor = () => {
    const p = cam.getPosition(), out = outside([p.x, p.y, p.z]).some(w => w.some(Boolean)); if (back && back.enabled !== out) { back.enabled = out; wake(); }
    if ((out || soon) && !asked) { asked = true; make(); }
  };
  const make = () => {
    backer = new Worker(new URL('./floor-back-worker.js?v=24', import.meta.url), { type: 'module' });
    backer.onmessage = ({ data }) => {
      backer.terminate(); if (!data || dead) return; backUrl = URL.createObjectURL(data);
      const a = new pc.Asset('floor', 'gsplat', { url: backUrl, filename: 'floor.ply' });
      a.ready(() => { URL.revokeObjectURL(backUrl); if (dead) return; back = new pc.Entity('floor', app); back.addComponent('gsplat', { asset: a }); app.root.addChild(back); wake(); }); app.assets.add(a); app.assets.load(a);
    };
    backer.postMessage({ url: new URL(sogUrl, location.href).href, shape: view.shape });
  };

  const asset = new pc.Asset('splat', 'gsplat', { url: sogUrl, filename });
  asset.on('error', err => onError?.(err));
  let video = null;
  asset.ready(async () => {
    if (dead) return;
    const e = new pc.Entity('splat', app); // named: the "current" view PlayCanvas would take can be none while another closes, and the splat never showed
    e.addComponent('gsplat', { asset });
    app.root.addChild(e); wake(); app.on('update', underFloor); if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => { soon = true; }, 1500); // a phone waits until it's needed: a big room's file is read a second time
    onReady?.();
    if (!withVideo) return; // no film-making in a frame on someone else's page
    const { orbitVideo, flyVideo, orbitButton } = await import('./orbit-video.js?v=3'), u = new pc.Vec3(...view.up).normalize(), T = controls.state.T, st = controls.state;
    const pivot = () => (view.room ? [T.x, T.y, T.z] : view.box?.c || view.target); // round the subject; a room has none, so round what you're looking at
    if (dead) return;
    video = orbitButton({ bar: controls.bar, before: controls.bar.querySelector('.sv-reset'), name, say, view: () => ({ T: [st.T.x, st.T.y, st.T.z], az: st.az, el: st.el, dist: st.dist }), make: o => (o.kind === 'fly' ? flyVideo({ pc, app, controls, canvas, stage, ...o }) : orbitVideo({ pc, app, controls, canvas, stage, pivot: pivot(), up: [u.x, u.y, u.z], ...o })) });
  });
  app.assets.add(asset);
  app.assets.load(asset);

  // Another file in the splat's place (js/heal-brush.js): a blob, or null for the one it opened with
  let shown = null, held = null;
  const swap = blob => new Promise((res, rej) => {
    const url = blob && URL.createObjectURL(blob), a = blob ? new pc.Asset('splat', 'gsplat', { url, filename: 'splat.ply' }) : asset, now = app.root.findByName('splat');
    const put = () => { if (url) URL.revokeObjectURL(url); if (dead) return res(); const e = new pc.Entity('splat', app); e.addComponent('gsplat', { asset: a }); app.root.addChild(e); wake(); setTimeout(() => { if (dead) return res(); (shown || now).destroy(); shown = e; if (held) { app.assets.remove(held); held.unload(); } held = blob ? a : null; wake(); res(); }, 120); }; // the old one goes once the new one is sorted, or it blinks
    if (!blob) return put(); a.ready(put); a.on('error', rej); app.assets.add(a); app.assets.load(a);
  });
  let brush = null;
  // o: { save(blob, spots), restore(), onEnd() }
  const touchUp = async o => { if (brush || !app.root.findByName('splat')) return; brush = true; const { mountHeal } = await import('./heal-brush.js?v=10'); if (dead) return; brush = mountHeal({ pc, cam, controls, stage, url: sogUrl, healed: view.healed, swap, ...o, onEnd: () => { brush = null; o.onEnd?.(); } }); };

  return { app, touchUp, destroy: () => { dead = true; brush?.destroy?.(); backer?.terminate(); video?.destroy(); controls.destroy(); ro.disconnect(); app.destroy(); canvas.remove(); }, reset: () => controls.reset() };
}
