// Splat viewer: PlayCanvas engine (MIT) loads the .sog straight from the API. A small orbit control spins it
// around the point every camera was aimed at, with "up" taken from the cameras, so it starts the right way up.
const PC = 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs';

export async function mountViewer(stage, { sogUrl, filename = 'splat.sog', viewUrl, onReady, onError }) {
  const pc = await import(PC);
  const canvas = document.createElement('canvas');
  stage.prepend(canvas);
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: false, alpha: false } });
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, 2);
  const fit = () => app.resizeCanvas(stage.clientWidth, stage.clientHeight);
  const ro = new ResizeObserver(fit); ro.observe(stage); fit();
  app.start();

  const view = await fetch(viewUrl).then(r => (r.ok ? r.json() : null)).catch(() => null)
    || { target: [0, 0, 0], eye: [0, 0, -3], up: [0, -1, 0] };
  const V = a => new pc.Vec3(a[0], a[1], a[2]);
  const T = V(view.target), U = V(view.up).normalize();
  // Orbit basis: a and b span the ground plane under "up".
  const toEye = V(view.eye).sub(T), dist0 = Math.max(0.3, toEye.length());
  const a = toEye.clone().sub(U.clone().mulScalar(toEye.dot(U))).normalize();
  const b = new pc.Vec3().cross(U, a).normalize();
  const st = { az: 0, el: Math.asin(Math.max(-1, Math.min(1, toEye.dot(U) / dist0))), dist: dist0, vaz: 0, vel: 0, auto: true };
  const home = { ...st }, minEl = Math.min(0, st.el - 0.3);

  const cam = new pc.Entity('camera');
  cam.addComponent('camera', { clearColor: new pc.Color(0.043, 0.039, 0.035), fov: 60, nearClip: dist0 / 200, farClip: dist0 * 60 });
  app.root.addChild(cam);
  const place = () => {
    const ce = Math.cos(st.el), p = T.clone()
      .add(a.clone().mulScalar(Math.cos(st.az) * ce * st.dist))
      .add(b.clone().mulScalar(Math.sin(st.az) * ce * st.dist))
      .add(U.clone().mulScalar(Math.sin(st.el) * st.dist));
    cam.setPosition(p);
    cam.lookAt(T, U);
  };
  place();

  app.on('update', dt => {
    if (st.auto) st.az += dt * 0.25;
    else { st.az += st.vaz; st.el += st.vel; st.vaz *= 0.92; st.vel *= 0.92; }
    st.el = Math.max(minEl, Math.min(1.35, st.el)); // never far below the height it was filmed from, where splats fall apart
    place();
  });

  // Touch and mouse: one finger spins, two fingers pinch to zoom, double-tap goes back to the start.
  const pts = new Map(); let pinch = 0, lastTap = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return; // the stage's own buttons keep their taps
    stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); st.auto = false; st.vaz = st.vel = 0;
    if (pts.size === 2) { const [p, q] = [...pts.values()]; pinch = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY); }
    const now = performance.now();
    if (pts.size === 1 && now - lastTap < 300) Object.assign(st, home, { auto: false });
    lastTap = now;
  });
  stage.addEventListener('pointermove', e => {
    const prev = pts.get(e.pointerId); if (!prev) return;
    pts.set(e.pointerId, e);
    if (pts.size === 1) {
      st.vaz = -(e.clientX - prev.clientX) * 0.006; st.vel = (e.clientY - prev.clientY) * 0.006;
      st.az += st.vaz; st.el += st.vel; st.vaz *= 0.5; st.vel *= 0.5;
    } else if (pts.size === 2) {
      const [p, q] = [...pts.values()], d = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY);
      if (pinch) st.dist = Math.max(dist0 * 0.15, Math.min(dist0 * 4, st.dist * pinch / d));
      pinch = d;
    }
  });
  const end = e => { pts.delete(e.pointerId); pinch = 0; };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', e => { e.preventDefault(); st.auto = false; st.dist = Math.max(dist0 * 0.15, Math.min(dist0 * 4, st.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });

  const asset = new pc.Asset('splat', 'gsplat', { url: sogUrl, filename });
  asset.on('error', err => onError?.(err));
  asset.ready(() => {
    const e = new pc.Entity('splat');
    e.addComponent('gsplat', { asset });
    app.root.addChild(e);
    onReady?.();
  });
  app.assets.add(asset);
  app.assets.load(asset);

  return { destroy: () => { ro.disconnect(); app.destroy(); canvas.remove(); }, reset: () => Object.assign(st, home, { auto: false }) };
}
