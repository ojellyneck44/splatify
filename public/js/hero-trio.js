const PC = 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs';

// Mounts the three 15 cm hero figurines (no stands) spinning out of sync over the poster image.
export async function mountHeroTrio(wrap) {
  if (!wrap || matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  let alive = true, app = null, ro = null, canvas = null;
  try {
    const pc = await import(PC);
    if (!alive) return () => {};
    canvas = document.createElement('canvas');
    canvas.className = 'fg-hero-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    wrap.append(canvas);
    app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: true } });
    app.setCanvasFillMode(pc.FILLMODE_NONE);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, 2);
    const fit = () => { if (wrap.clientWidth && wrap.clientHeight) app.resizeCanvas(wrap.clientWidth, wrap.clientHeight); };
    ro = new ResizeObserver(fit);
    ro.observe(wrap);
    fit();
    app.start();

    const cam = new pc.Entity('camera', app);
    cam.addComponent('camera', { clearColor: new pc.Color(0.11, 0.098, 0.086, 1), fov: 26, nearClip: 0.01, farClip: 10 });
    cam.setPosition(0, 0.082, 0.46);
    cam.lookAt(new pc.Vec3(0, 0.075, 0));
    app.root.addChild(cam);

    const specs = [
      { url: '/models/hero/nick.glb?v=3', x: -0.105, yaw: -82, speed: 13.5 },
      { url: '/models/hero/stevie.glb?v=3', x: 0, yaw: -116, speed: 19.2 },
      { url: '/models/hero/gabe.glb?v=3', x: 0.105, yaw: -42, speed: 15.8 },
    ];
    const loaded = [];
    await Promise.all(specs.map(async s => {
      const asset = new pc.Asset(s.url, 'container', { url: s.url, filename: 'model.glb' });
      await new Promise((ok, no) => { asset.once('load', ok); asset.once('error', no); app.assets.add(asset); app.assets.load(asset); });
      if (!alive) return;
      const ent = asset.resource.instantiateRenderEntity();
      app.root.addChild(ent);
      for (const r of ent.findComponents('render')) for (const mi of r.meshInstances) {
        const m = mi.material, map = m.diffuseMap || m.emissiveMap;
        m.emissiveMap = map; m.emissive = new pc.Color(1, 1, 1);
        m.diffuseMap = null; m.diffuse = new pc.Color(0, 0, 0); m.useLighting = false; m.update();
      }
      ent.setPosition(s.x, 0, 0);
      ent.setEulerAngles(0, s.yaw, 0);
      loaded.push({ ent, yaw: s.yaw, speed: s.speed });
    }));
    if (!alive) return () => {};
    canvas.classList.add('ready');
    app.on('update', dt => {
      for (const item of loaded) {
        item.yaw += item.speed * dt;
        item.ent.setEulerAngles(0, item.yaw, 0);
      }
    });
  } catch { /* fallback stays on the static figurines.jpg image */ }
  return () => { alive = false; ro?.disconnect(); app?.destroy(); canvas?.remove(); };
}
