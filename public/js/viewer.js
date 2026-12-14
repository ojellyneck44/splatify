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
  app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, 2);
  const fit = () => app.resizeCanvas(stage.clientWidth, stage.clientHeight);
  const ro = new ResizeObserver(fit); ro.observe(stage); fit();
  app.start();

  const view = await fetch(viewUrl).then(r => (r.ok ? r.json() : null)).catch(() => null)
    || { target: [0, 0, 0], eye: [0, 0, -3], up: [0, -1, 0] };
  const cam = new pc.Entity('camera');
  cam.addComponent('camera', { clearColor: new pc.Color(0.043, 0.039, 0.035), fov: 60 });
  app.root.addChild(cam);
  const { mountControls } = await import('./viewer-controls.js?v=8');
  const controls = mountControls(pc, app, cam, stage, view);

  const asset = new pc.Asset('splat', 'gsplat', { url: sogUrl, filename });
  asset.on('error', err => onError?.(err));
  let video = null;
  asset.ready(async () => {
    const e = new pc.Entity('splat');
    e.addComponent('gsplat', { asset });
    app.root.addChild(e);
    onReady?.();
    if (!withVideo) return; // no film-making in a frame on someone else's page
    const { orbitVideo, orbitButton } = await import('./orbit-video.js?v=2'), u = new pc.Vec3(...view.up).normalize(), T = controls.state.T;
    const pivot = () => (view.room ? [T.x, T.y, T.z] : view.box?.c || view.target); // round the subject; a room has none, so round what you're looking at
    video = orbitButton({ bar: controls.bar, before: controls.bar.querySelector('.sv-reset'), name, say, make: o => orbitVideo({ pc, app, controls, canvas, stage, pivot: pivot(), up: [u.x, u.y, u.z], ...o }) });
  });
  app.assets.add(asset);
  app.assets.load(asset);

  return { destroy: () => { video?.destroy(); controls.destroy(); ro.disconnect(); app.destroy(); canvas.remove(); }, reset: () => controls.reset() };
}
