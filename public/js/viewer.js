// Splat viewer: PlayCanvas engine (MIT) loads the .sog straight from the API. Camera controls (orbit, pan, zoom, fly,
// auto-orbit, clear view) are in viewer-controls.js, shared with the scans page.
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
  const cam = new pc.Entity('camera');
  cam.addComponent('camera', { clearColor: new pc.Color(0.043, 0.039, 0.035), fov: 60 });
  app.root.addChild(cam);
  const { mountControls } = await import('./viewer-controls.js?v=3');
  const controls = mountControls(pc, app, cam, stage, view);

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

  return { destroy: () => { controls.destroy(); ro.disconnect(); app.destroy(); canvas.remove(); }, reset: () => controls.reset() };
}
