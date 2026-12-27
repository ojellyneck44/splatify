// Empty air over the subject (2026-12-12). A plain sky looks the same from every side, so nothing tells training how far off it
// is, and it stuck patches of it on top of people's heads: where fewer frames looked that high they stood out as a blue funnel
// against the dark (Matthew, the camcorder video). Cutting them off afterwards left rags, since the real sky behind them had
// never been learnt. So nothing may grow there at all: above the subject's top, inside the filming path, away from every point
// the camera solve measured (a branch or a lamp overhead has points; sky has none).
import { isolationBox } from './isolate.js?v=13';
import { center } from './walk.js?v=6';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// cams: { R, t, f?, cx? }, points: [[x, y, z]]. Returns (x, y, z) => whether that's empty air, or null when there's no subject to go by.
// room: share of the subject's height left over its top (hair stands above the highest points measured on it).
// outlines: [{ R, t, f, fy?, cx, cy, fw, fh, tw, th, alpha }], the subject cut out of some frames (js/cutout.js): with them the air
// starts right at the hair, since a fixed gap over the head kept a stub of sky as tall as itself (Matthew again).
export function emptyAir(cams, points, { room = 0.07, near = 0.08, outlines = [] } = {}) {
  const box = isolationBox(cams, points); if (!box) return null;
  const { c, up, r, top } = box, H = top - (box.plane ?? box.floor ?? -r); if (!(H > 0)) return null;
  const at = p => { const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], h = dot(v, up); return [h, Math.hypot(v[0] - h * up[0], v[1] - h * up[1], v[2] - h * up[2])]; };
  const R = cams.map(k => at(center(k))[1]).sort((a, b) => a - b), reach = 0.9 * R[R.length >> 2], low = top + room * H, brim = outlines.length ? top - 0.04 * H : low, g = near * H, key = (x, y, z) => `${Math.floor(x / g)},${Math.floor(y / g)},${Math.floor(z / g)}`, real = new Map();
  for (const p of points) { const [h, d] = at(p); if (h > top && d < reach + g) { const k = key(...p); real.set(k, (real.get(k) || 0) + 1); } }
  return (x, y, z) => {
    const [h, d] = at([x, y, z]); if (h < brim || d > reach) return false;
    if (h < low) { // beside and just over the top: air if most of the views that see it have it outside the subject
      let seen = 0, out = 0;
      for (const k of outlines) {
        const w = k.R[6] * x + k.R[7] * y + k.R[8] * z + k.t[2]; if (w <= 0) continue;
        const u = (k.f * (k.R[0] * x + k.R[1] * y + k.R[2] * z + k.t[0]) / w + k.cx) * k.tw / k.fw, v = ((k.fy ?? k.f) * (k.R[3] * x + k.R[4] * y + k.R[5] * z + k.t[1]) / w + k.cy) * k.th / k.fh; if (u < 0 || v < 0 || u >= k.tw || v >= k.th) continue;
        seen++; if (k.alpha[(v | 0) * k.tw + (u | 0)] < 40) out++;
      }
      return seen >= 4 && out > 0.6 * seen;
    }
    let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) n += real.get(key(x + i * g, y + j * g, z + k * g)) || 0;
    return n < 3; // a point or two alone is a stray
  };
}

// Empty air round a head (2026-12-22): a phone's few splats left pale specks of wall in front of the face and a fin at Gabe's neck, more
// of them the more splats went to the person. A place near the head (a sphere's c and r) is air when at least 3 of the outlines that see
// it, and a quarter of them, have it outside the person: a tenth began to eat shoulders. Outlines as above, with `crop` on close-ups;
// R and t are read each time, since training moves the close-ups after a turning head. Real things beside a head have points: those stay.
// followed (js/headtrack.js): the close-ups know where the head was and the whole frames don't (up to 40 px off), so round the head only they judge
// rim: for the finished splat only: sky or wall colour left just outside the hair, a pale rim against anything darker (Gabe, 2026-12-26). The outlines
// as drawn and a tenth of them, from the middle of the head up: lower down it frayed a hood.
export function headAir(outlines, head, up, points, { share = 0.25, followed = false, rim = false } = {}) {
  if (!head || outlines.filter(o => o.crop).length < 6) return null;
  const { c, r } = head, l = Math.hypot(...up), u = up.map(x => x / l), g = 0.35 * r, key = (x, y, z) => `${Math.floor(x / g)},${Math.floor(y / g)},${Math.floor(z / g)}`, real = new Map();
  const vs = outlines.map(o => ({ o, a: rim ? o.alpha : spread(o.alpha, o.tw, o.th, Math.max(1, Math.round((o.crop ? 0.012 : 0.004) * o.tw))) }));
  const outside = (x, y, z) => {
    const v = [x - c[0], y - c[1], z - c[2]], h = dot(v, u) / r; if (h > 1.9 || h < (rim ? 0 : -2.6) || Math.hypot(v[0] - u[0] * h * r, v[1] - u[1] * h * r, v[2] - u[2] * h * r) > 2.8 * r) return false;
    let seen = 0, out = 0;
    for (const { o, a } of vs) {
      if (o.crop ? h < -1 : followed && h > -0.5) continue; // a close-up's pose follows the head, not the body
      const { R, t } = o, w = R[6] * x + R[7] * y + R[8] * z + t[2]; if (w <= 0) continue;
      const p = Math.floor((o.f * (R[0] * x + R[1] * y + R[2] * z + t[0]) / w + o.cx) * o.tw / o.fw), q = Math.floor(((o.fy ?? o.f) * (R[3] * x + R[4] * y + R[5] * z + t[1]) / w + o.cy) * o.th / o.fh); if (p < 0 || q < 0 || p >= o.tw || q >= o.th) continue;
      seen++; if (a[q * o.tw + p] < 60) out++;
    }
    return out >= 3 && out > (rim ? 0.1 : share) * seen;
  };
  for (const p of points) if (outside(...p)) { const k = key(...p); real.set(k, (real.get(k) || 0) + 1); }
  return (x, y, z) => outside(x, y, z) && !(real.get(key(x, y, z)) >= 3);
}

// A long splat can sit on the lips and still reach out into the air, a pale spike from the chin seen from the side (the owner's Splat 32,
// 2026-12-23). Each axis is shortened until both its ends, 1.5 sigma out, are out of the air. d: the .ply's floats, changed in place.
export function trimTips(d, n, st, names, air) {
  const [x, sc, ro] = ['x', 'scale_0', 'rot_0'].map(k => names.indexOf(k)); let trimmed = 0;
  for (let i = 0; i < n; i++) {
    const o = i * st, p = [d[o + x], d[o + x + 1], d[o + x + 2]], q = [0, 1, 2, 3].map(k => d[o + ro + k]), l = Math.hypot(...q) || 1, [w, a, b, c] = q.map(v => v / l); let cut = false;
    const axes = [[1 - 2 * (b * b + c * c), 2 * (a * b + w * c), 2 * (a * c - w * b)], [2 * (a * b - w * c), 1 - 2 * (a * a + c * c), 2 * (b * c + w * a)], [2 * (a * c + w * b), 2 * (b * c - w * a), 1 - 2 * (a * a + b * b)]];
    for (const [k, e] of axes.entries()) {
      const s = 1.5 * Math.exp(d[o + sc + k]), clear = f => ![-1, 1].some(g => air(p[0] + g * f * s * e[0], p[1] + g * f * s * e[1], p[2] + g * f * s * e[2]));
      const f = [1, 0.7, 0.5, 0.35, 0.25].find(clear) ?? 0.18; if (f < 1) { d[o + sc + k] += Math.log(f); cut = true; }
    }
    if (cut) trimmed++;
  }
  return trimmed;
}

// Veils (2026-12-24): a few huge splats of far background, as big as the person, spread their soft edges through the air the camera walked
// through and laid a grey haze over the back of the head from some sides: 8 of the owner's 115,576. Their centres are far off, so the rules
// here that go by a centre missed them. Returns (x, y, z, scales, quaternion wxyz, opacity) => whether it shows (over 4%) anywhere between the
// subject and the cameras, off the ground; places with 3 or more points of the solve by them are something real and don't count.
export function walkVeil(cams, points) {
  const box = isolationBox(cams, points); if (!box) return null;
  const { c, up, r, top } = box, lo = box.plane ?? box.floor ?? -r, H = top - lo; if (!(H > 0)) return null;
  const R = cams.map(k => { const v = center(k).map((x, i) => x - c[i]), h = dot(v, up); return Math.hypot(v[0] - h * up[0], v[1] - h * up[1], v[2] - h * up[2]); }).sort((a, b) => a - b), ring = R[R.length >> 2], g = 0.1 * ring;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], e = cross(up, Math.abs(up[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0]), l = Math.hypot(...e), e0 = e.map(v => v / l), e1 = cross(up, e0), spots = [];
  for (let k = 0; k < 24; k++) for (const f of [0.45, 0.65, 0.85]) for (const h of [0.25, 0.5, 0.75, 1]) {
    if (f * ring < 1.2 * r) continue; const a = k * Math.PI / 12, p = [0, 1, 2].map(i => c[i] + up[i] * (lo + h * H) + f * ring * (e0[i] * Math.cos(a) + e1[i] * Math.sin(a)));
    let n = 0; for (const q of points) if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < g && ++n > 2) break; if (n < 3) spots.push(p);
  }
  return (x, y, z, s, q, o) => {
    if (o < 0.04 || Math.max(...s) < g) return false;
    const n = Math.hypot(...q) || 1, [w, a, b, d] = q.map(v => v / n), far = 2 * Math.log(o / 0.04);
    const ax = [[1 - 2 * (b * b + d * d), 2 * (a * b + w * d), 2 * (a * d - w * b)], [2 * (a * b - w * d), 1 - 2 * (a * a + d * d), 2 * (b * d + w * a)], [2 * (a * d + w * b), 2 * (b * d - w * a), 1 - 2 * (a * a + b * b)]];
    return spots.some(p => { const v = [p[0] - x, p[1] - y, p[2] - z]; return ax.reduce((t, e, i) => t + (dot(v, e) / s[i]) ** 2, 0) < far; });
  };
}

// an outline grown by n pixels each way (the brightest nearby), so a hair's width of error cuts nothing
function spread(a, w, h, n) {
  for (const [step, next, N, M] of [[1, w, w, h], [w, 1, h, w]]) {
    const o = new Uint8Array(a.length);
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { let m = 0; for (let k = Math.max(0, i - n); k <= Math.min(N - 1, i + n); k++) { const v = a[j * next + k * step]; if (v > m) m = v; } o[j * next + i * step] = m; }
    a = o;
  }
  return a;
}
