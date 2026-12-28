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
  const c = box.center, H = 2 * Math.max(box.halfExtents.y, 0.75 * box.halfExtents.x, 0.75 * box.halfExtents.z), cam = new pc.Entity('camera', app); cam.addComponent('camera', { clearColor: new pc.Color(0.11, 0.098, 0.086), fov: 36, nearClip: Math.min(H / 200, box.halfExtents.y / 40), farClip: H * 50 }); app.root.addChild(cam);
  const R = Math.hypot(box.halfExtents.x, box.halfExtents.z), whole = () => 1.7 * Math.max(2 * box.halfExtents.y, 2 * R * stage.clientHeight / (stage.clientWidth || 1)) + R; // all of it in view as it turns, a wide thing on a narrow screen too
  const room = tilt > 20, T = c.clone(); // what it turns round
  let yaw = front, pitch = tilt, dist = whole() * (room ? 0.8 : 1) /* a room lies flat in view */, inside = false, touched = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const place = () => { const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180; cam.setPosition(T.x + dist * Math.sin(y) * Math.cos(p), T.y + dist * Math.sin(p), T.z + dist * Math.cos(y) * Math.cos(p)); cam.lookAt(T); }; place();
  // W A S D as in the splat's own viewer (viewer-controls.js).
  const keys = new Set(), move = (x, y, z) => { T.add(cam.right.clone().mulScalar(x)).add(cam.up.clone().mulScalar(y)).add(cam.forward.clone().mulScalar(z)); for (const a of ['x', 'y', 'z']) T[a] = Math.max(c[a] - 4 * H, Math.min(c[a] + 4 * H, T[a])); place(); };
  // in the house or out of it: inside, a drag looks about from where one stands; outside, it turns the house
  const enter = () => { if (!room) return; const e = cam.getPosition(), h = box.halfExtents, within = Math.abs(e.x - c.x) < h.x && Math.abs(e.z - c.z) < h.z && e.y < c.y + 1.3 * h.y && e.y > c.y - 1.5 * h.y; if (within === inside) return; inside = within; dist = inside ? 0.04 * H : e.distance(c); T.copy(e.clone().add(cam.forward.clone().mulScalar(dist))); };
  app.on('update', dt => { if (!touched) { yaw += 18 * dt; place(); } // it turns by itself until it's taken hold of
    if (keys.size) { const k = (...n) => +n.some(v => keys.has(v)), s = Math.min(dt, 0.1) * (room ? 1.6 * box.halfExtents.y /* two metres a second */ : 0.6 * dist) * (k('ShiftLeft', 'ShiftRight') ? 2.5 : 1), x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), y = k('KeyE') - k('KeyQ'), z = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'); if (x || y || z) { move(s * x, s * y, inside ? s * z : 0); if (z && !inside) { dist = Math.max(0.04 * H, dist - s * z); place(); } enter(); } } });
  const pts = new Map(); let pinch = 0; const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }, zoom = k => { if (inside) { move(0, 0, -Math.log(k) * 2 * box.halfExtents.y); return enter(); } dist = Math.min(2 * whole(), Math.max(H * (room ? 0.04 : 0.1), dist * k)); place(); enter(); }; let mid = null, slide = false;
  const on = (n, f, o) => canvas.addEventListener(n, f, o); canvas.style.touchAction = 'none';
  on('pointerdown', e => { touched = true; canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); slide = e.button === 1 || e.button === 2 || e.shiftKey; mid = null; if (pts.size === 2) pinch = gap(); });
  on('pointermove', e => { const l = pts.get(e.pointerId); if (!l) return; const dx = e.clientX - l[0], dy = e.clientY - l[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); const pan = (x, y) => { const s = (inside ? 2 * box.halfExtents.y : dist) / (stage.clientHeight || 1); move(-x * s, y * s, 0); }; if (pts.size === 2) { const [a, b] = [...pts.values()], g = gap(), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (pinch) zoom(pinch / g); if (mid) pan(m[0] - mid[0], m[1] - mid[1]); pinch = g; mid = m; return; } if (slide) return pan(dx, dy); yaw -= dx * 0.4; pitch = Math.max(-80, Math.min(80, pitch + dy * 0.3)); place(); });
  for (const n of ['pointerup', 'pointercancel']) on(n, e => { pts.delete(e.pointerId); pinch = 0; mid = null; }); on('contextmenu', e => e.preventDefault());
  on('wheel', e => { e.preventDefault(); touched = true; zoom(Math.exp(e.deltaY * 0.0015)); }, { passive: false });
  // keys only while the pointer is over the model or it has the focus, and never while typing
  if (!stage.hasAttribute('tabindex')) stage.tabIndex = 0; stage.dataset.viewer = ''; let over = false;
  const come = () => { over = true; }, leave = () => { over = false; keys.clear(); }, onKey = e => { if (e.type === 'keyup') return keys.delete(e.code); if (e.metaKey || e.ctrlKey || e.altKey || !(over || stage.contains(document.activeElement)) || e.target.matches?.('input, textarea, select') || !/^(Key[WASDQE]|Arrow.+|Shift.+)$/.test(e.code)) return; keys.add(e.code); if (!e.code.startsWith('Shift')) { touched = true; e.preventDefault(); } };
  stage.addEventListener('pointerenter', come); stage.addEventListener('pointerleave', leave); addEventListener('keydown', onKey); addEventListener('keyup', onKey); addEventListener('blur', leave);
  const tip = Object.assign(document.createElement('div'), { className: 'sv-help', textContent: matchMedia('(pointer: coarse)').matches ? 'Drag to turn · two fingers to zoom and move' : 'Drag to turn · right-drag to move · scroll to zoom · W A S D to fly · Q E down/up' }); tip.style.cssText = 'position:absolute;left:50%;top:10px;transform:translateX(-50%);padding:8px 14px;border-radius:14px;background:rgba(11,10,9,.6);color:rgba(243,236,226,.8);font:400 calc(.75 * var(--rem, 1rem))/1.35 Geist,system-ui,sans-serif;pointer-events:none;transition:opacity .6s;text-align:center;width:max-content;max-width:calc(100% - 128px)'; stage.append(tip); setTimeout(() => { tip.style.opacity = '0'; }, 6000);
  return {
    // the places worth a look before paying; turn: by this many degrees
    look(where) { touched = true; inside = false; T.copy(c); if (where === 'face') { T.y = c.y + 0.86 * box.halfExtents.y; dist = H * 0.34; pitch = 2; yaw = front; } else if (where === 'back') { dist = whole(); pitch = 6; yaw = front + 180; } else if (where === 'top') { T.y = c.y + 0.6 * box.halfExtents.y; dist = H * 1.1; pitch = 55; yaw = front; } else { dist = whole(); pitch = 6; yaw = front; } place(); },
    turn(d) { touched = true; yaw += d; place(); },
    destroy() { ro.disconnect(); stage.removeEventListener('pointerenter', come); stage.removeEventListener('pointerleave', leave); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('blur', leave); tip.remove(); app.destroy(); canvas.remove(); },
  };
}
