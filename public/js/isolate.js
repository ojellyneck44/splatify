// Object isolation: keep only the filmed object, without floor, walls or things around it. Works from the camera solve
// alone (no download, any device): the cameras circle the object, so its middle is where they look (walk.js
// lookTarget). "Up" is the phones' own up, averaged round the walk. The floor is the dense layer of sparse points just
// under the object; the object is what stands on it near the middle, and its footprint and height come from those
// points. Every splat outside that space (below the floor, beyond the footprint, above the top) is dropped.
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
import { lookTarget, center } from './walk.js?v=2';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// The space the object takes: { c (middle), up, floor (height of the floor below c, or null), r (footprint radius),
// top (height of its top) }, all relative to c along `up`. null when there's too little to go on.
export function isolationBox(cams, points) {
  if (cams.length < 6 || points.length < 50) return null;
  const c = lookTarget(cams, points);
  const up = norm(cams.reduce((s, k) => [s[0] - k.R[3], s[1] - k.R[4], s[2] - k.R[5]], [0, 0, 0])); // camera y points down
  const reach = pct(cams.map(k => { const v = sub(center(k), c), h = dot(v, up); return Math.hypot(...sub(v, up.map(u => u * h))); }), 0.5);
  const at = points.map((P, i) => { const v = sub(P, c), h = dot(v, up); return { i, h, r: Math.hypot(...sub(v, up.map(u => u * h))) }; });
  const inner = at.filter(p => p.r < 0.7 * reach); // inside the cameras' circle; walls and the room lie beyond it
  // The floor: the densest thin layer below the middle (bins of 2% of the walk's radius).
  const bin = 0.02 * reach, counts = new Map();
  for (const p of inner) if (p.h < 0) { const k = Math.floor(p.h / bin); counts.set(k, (counts.get(k) || 0) + 1); }
  let floor = null, best = 0, peak = 0;
  for (const [k, n] of counts) { const n3 = n + (counts.get(k - 1) || 0) + (counts.get(k + 1) || 0); if (n3 > best) { best = n3; peak = k; } }
  if (best >= 15 && best >= 0.1 * inner.filter(p => p.h < 0).length) { // else no clear floor (held in the air, or a wall)
    const near = inner.filter(p => Math.abs(p.h / bin - (peak + 0.5)) <= 1.5), ring = near.filter(p => p.r > 0.25 * reach);
    const layer = (ring.length >= 15 ? ring : near).map(p => p.h); // the floor away from the object, so its bottom doesn't thicken it
    floor = pct(layer, 0.5) + 2 * Math.max(pct(layer, 0.84) - pct(layer, 0.5), 0.1 * bin); // its middle, plus twice its thickness
  }
  const lift = 0, onFloor = p => floor == null || p.h > floor + lift;
  const body = inner.filter(p => onFloor(p) && p.r < 0.6 * reach);
  if (body.length < 20) return null;
  // The object is what stays in the middle of the picture all the way round; something standing nearby is in the middle
  // only from a few sides. For each point: the share of cameras (that have it in front) where it falls in the middle 40%
  // of the frame's width (height doesn't count, so a tall subject still qualifies). A portrait iPhone video is only about
  // 35° wide, so this has to come from each camera's own focal length (f, and cx = half the width), not a fixed angle.
  const cell = 0.025 * reach; // a margin round the object
  const views = cams.map(k => ({ C: center(k), f: [k.R[6], k.R[7], k.R[8]], x: [k.R[0], k.R[1], k.R[2]], tanMax: k.f && k.cx ? 0.4 * k.cx / k.f : Math.tan(10 * Math.PI / 180) }));
  const centred = p => {
    const P = points[p.i]; let seen = 0, mid = 0;
    for (const v of views) {
      const d = sub(P, v.C), z = dot(d, v.f); if (z <= 0) continue;
      seen++; if (Math.abs(dot(d, v.x)) <= v.tanMax * z) mid++;
    }
    return seen ? mid / seen : 0;
  };
  const scored = body.map(p => ({ ...p, share: centred(p) }));
  const obj0 = scored.filter(p => p.share >= 0.6), obj = obj0.length >= 20 ? obj0 : body; // nothing centred: keep the rough box
  const r = Math.min(0.6 * reach, 1.1 * pct(obj.map(p => p.r), 0.98) + cell);
  const top = pct(obj.map(p => p.h), 0.99) + cell;
  return { c, up, floor: floor == null ? null : floor + lift, r, top, reach };
}

// Whether to keep each of n splats, given their positions (xyz at offset `o` of every `stride` floats).
export function insideBox(box, xyz, n, stride = 3, o = 0) {
  const keep = new Uint8Array(n), { c, up, floor, r, top } = box;
  for (let i = 0; i < n; i++) {
    const b = i * stride + o, v = [xyz[b] - c[0], xyz[b + 1] - c[1], xyz[b + 2] - c[2]], h = dot(v, up);
    const rr = Math.hypot(v[0] - up[0] * h, v[1] - up[1] * h, v[2] - up[2] * h);
    keep[i] = rr <= r && h <= top && (floor == null || h >= floor) ? 1 : 0;
  }
  return keep;
}

// A float-only binary .ply (as Splat.js exports it) with only the splats inside the box.
export async function isolatePly(blob, box) {
  const buf = await blob.arrayBuffer(), bytes = new Uint8Array(buf), end = new TextDecoder().decode(bytes.subarray(0, 4096)).indexOf('end_header\n') + 11;
  const header = new TextDecoder().decode(bytes.subarray(0, end)), props = header.split('\n').filter(l => l.startsWith('property'));
  if (!props.every(l => l.startsWith('property float '))) throw new Error('isolatePly expects a float-only .ply');
  const n = +header.match(/element vertex (\d+)/)[1], stride = props.length, names = props.map(l => l.split(' ').pop());
  const data = new Float32Array(buf.slice(end, end + n * stride * 4)), keep = insideBox(box, data, n, stride, names.indexOf('x'));
  const kept = keep.reduce((a, b) => a + b, 0), out = new Float32Array(kept * stride);
  for (let i = 0, w = 0; i < n; i++) if (keep[i]) out.set(data.subarray(i * stride, (i + 1) * stride), w++ * stride);
  return { blob: new Blob([header.replace(/element vertex \d+/, `element vertex ${kept}`), out.buffer], { type: 'application/octet-stream' }), kept, of: n };
}
