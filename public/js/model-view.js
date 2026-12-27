// A print model on screen, turned by dragging: exactly the file that gets printed (a .glb blob, upright, its colours as they are).
const PC = 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.3/build/playcanvas.mjs';
export async function mountModel(stage, blob, front = 0, tilt = 6) { // front: degrees round to the way it faces; tilt: how far down it's looked at
  const pc = await import(PC), canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); stage.prepend(canvas);
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false } });
  app.setCanvasFillMode(pc.FILLMODE_NONE); app.setCanvasResolution(pc.RESOLUTION_AUTO); app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, 2);
  const fit = () => { if (stage.clientWidth) { app.resizeCanvas(stage.clientWidth, stage.clientHeight); } }, ro = new ResizeObserver(fit); ro.observe(stage); fit(); app.start();
  const url = URL.createObjectURL(blob), asset = new pc.Asset('model', 'container', { url, filename: 'model.glb' });
  await new Promise((ok, no) => { asset.once('load', ok); asset.once('error', e => no(new Error(String(e)))); app.assets.add(asset); app.assets.load(asset); }); URL.revokeObjectURL(url);
  const ent = asset.resource.instantiateRenderEntity(); app.root.addChild(ent);
  const box = new pc.BoundingBox(); let first = true;
  for (const r of ent.findComponents('render')) for (const mi of r.meshInstances) { const m = mi.material, map = m.diffuseMap || m.emissiveMap; m.emissiveMap = map; m.emissive = new pc.Color(1, 1, 1); m.diffuseMap = null; m.diffuse = new pc.Color(0, 0, 0); m.useLighting = false; m.update(); if (first) { box.copy(mi.aabb); first = false; } else box.add(mi.aabb); }
  const c = box.center, H = 2 * Math.max(box.halfExtents.y, 0.75 * box.halfExtents.x, 0.75 * box.halfExtents.z), cam = new pc.Entity('camera', app); cam.addComponent('camera', { clearColor: new pc.Color(0.11, 0.098, 0.086), fov: 36, nearClip: H / 200, farClip: H * 50 }); app.root.addChild(cam);
  const R = Math.hypot(box.halfExtents.x, box.halfExtents.z), whole = () => 1.7 * Math.max(2 * box.halfExtents.y, 2 * R * stage.clientHeight / (stage.clientWidth || 1)) + R; // all of it in view as it turns, a wide thing on a narrow screen too
  let yaw = front, pitch = tilt, dist = whole() * (tilt > 20 ? 0.8 : 1) /* a room lies flat in view */, ty = c.y, touched = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const place = () => { const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180; cam.setPosition(c.x + dist * Math.sin(y) * Math.cos(p), ty + dist * Math.sin(p), c.z + dist * Math.cos(y) * Math.cos(p)); cam.lookAt(new pc.Vec3(c.x, ty, c.z)); }; place();
  app.on('update', dt => { if (!touched) { yaw += 18 * dt; place(); } }); // it turns by itself until it's taken hold of
  const pts = new Map(); let pinch = 0; const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }, zoom = k => { dist = Math.min(2 * whole(), Math.max(H * 0.35, dist * k)); place(); };
  const on = (n, f, o) => canvas.addEventListener(n, f, o); canvas.style.touchAction = 'none';
  on('pointerdown', e => { touched = true; canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) pinch = gap(); });
  on('pointermove', e => { const l = pts.get(e.pointerId); if (!l) return; const dx = e.clientX - l[0], dy = e.clientY - l[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const g = gap(); if (pinch) zoom(pinch / g); pinch = g; return; } yaw -= dx * 0.4; pitch = Math.max(-80, Math.min(80, pitch + dy * 0.3)); place(); });
  for (const n of ['pointerup', 'pointercancel']) on(n, e => { pts.delete(e.pointerId); pinch = 0; });
  on('wheel', e => { e.preventDefault(); touched = true; zoom(Math.exp(e.deltaY * 0.0015)); }, { passive: false });
  return {
    // the places worth a look before paying; turn: by this many degrees
    look(where) { touched = true; if (where === 'face') { ty = c.y + 0.86 * box.halfExtents.y; dist = H * 0.34; pitch = 2; yaw = front; } else if (where === 'back') { ty = c.y; dist = whole(); pitch = 6; yaw = front + 180; } else if (where === 'top') { ty = c.y + 0.6 * box.halfExtents.y; dist = H * 1.1; pitch = 55; yaw = front; } else { ty = c.y; dist = whole(); pitch = 6; yaw = front; } place(); },
    turn(d) { touched = true; yaw += d; place(); },
    destroy() { ro.disconnect(); app.destroy(); canvas.remove(); },
  };
}
