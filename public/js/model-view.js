// A print model on screen, turned by dragging: exactly the file that gets printed (a .glb blob, upright, its colours as they are).
import { holdView } from './viewer-controls.js?v=37';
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
  const move = (x, y, z) => { T.add(cam.right.clone().mulScalar(x)).add(cam.up.clone().mulScalar(y)).add(cam.forward.clone().mulScalar(z)); for (const a of ['x', 'y', 'z']) T[a] = Math.max(c[a] - 4 * H, Math.min(c[a] + 4 * H, T[a])); place(); };
  // in the house or out of it: inside, a drag looks about from where one stands; outside, it turns the house
  const enter = () => { if (!room) return; const e = cam.getPosition(), h = box.halfExtents, within = Math.abs(e.x - c.x) < h.x && Math.abs(e.z - c.z) < h.z && e.y < c.y + 1.3 * h.y && e.y > c.y - 1.5 * h.y; if (within === inside) return; inside = within; dist = inside ? 0.04 * H : e.distance(c); T.copy(e.clone().add(cam.forward.clone().mulScalar(dist))); };
  const zoom = k => { if (inside) { move(0, 0, -Math.log(k) * 2 * box.halfExtents.y); return enter(); } dist = Math.min(2 * whole(), Math.max(H * (room ? 0.04 : 0.1), dist * k)); place(); enter(); };
  const home = () => { inside = false; T.copy(c); yaw = front; pitch = tilt; dist = whole() * (room ? 0.8 : 1); place(); };
  // held as the splat's own viewer is
  const grip = holdView(stage, canvas, { held: () => { touched = true; }, zoom, reset: home, turn: (dx, dy) => { yaw -= dx * 0.4; pitch = Math.max(-80, Math.min(80, pitch + dy * 0.3)); place(); },
    pan: (dx, dy) => { const s = (inside ? 2 * box.halfExtents.y : 0.65 * dist /* so it stays under the pointer */) / (stage.clientHeight || 1); move(-dx * s, dy * s, 0); },
    fly: (dt, x, y, z) => { const s = dt * (room ? 1.6 * box.halfExtents.y /* two metres a second */ : 0.6 * dist); move(s * x, s * y, inside ? s * z : 0); if (z && !inside) { dist = Math.max(0.04 * H, dist - s * z); place(); } enter(); } });
  app.on('update', dt => { if (!touched) { yaw += 18 * dt; place(); } grip.tick(dt); }); // it turns by itself until it's taken hold of
  return {
    // the places worth a look before paying; turn: by this many degrees
    look(where) { touched = true; inside = false; T.copy(c); if (where === 'face') { T.y = c.y + 0.86 * box.halfExtents.y; dist = H * 0.34; pitch = 2; yaw = front; } else if (where === 'back') { dist = whole(); pitch = 6; yaw = front + 180; } else if (where === 'top') { T.y = c.y + 0.6 * box.halfExtents.y; dist = H * 1.1; pitch = 55; yaw = front; } else { dist = whole(); pitch = 6; yaw = front; } place(); },
    turn(d) { touched = true; yaw += d; place(); },
    destroy() { ro.disconnect(); grip.destroy(); app.destroy(); canvas.remove(); },
  };
}
