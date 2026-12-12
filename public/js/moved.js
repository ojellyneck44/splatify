// A subject that moved between laps (2026-12-12). Three laps take a minute, and people sway, shift their hands and turn.
// The cameras are placed by the still background, so each lap then shows the subject somewhere slightly else, and the
// splat keeps both: a second arm, a bump at the belly, the shirt's print floating off the chest (the camcorder video;
// trained on its first lap alone, all three were gone). So: see whether the subject moved, and if it did, learn it from
// its best single lap, and everything round it from all of them. The head has its own crops, whose cameras may follow it.
import { center } from './walk.js?v=6';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mulT = (A, B) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[3 * i] * B[3 * j] + A[3 * i + 1] * B[3 * j + 1] + A[3 * i + 2] * B[3 * j + 2])); // A · Bᵀ

// Do features matched between laps fit the cameras on the subject as well as they do on the background? Between two placed
// frames a still point's match lies on a line the cameras give; one that moved falls off it.
// matches: [{ a, b, ia, ib }], features[i].keypoints (6 numbers each, x y first), cams by frame index { R, t } or null,
// K { f, cx, cy }, box: isolationBox's. far: frames apart that count as another lap.
// Returns { subject, around: shares of matches that fit, between laps; subjectNear, aroundNear: within one; n }.
export function movement({ matches, features, cams, K, box, far = 30, tol }) {
  const { c, up } = box, lo = box.floor ?? -Infinity, hi = lo + 0.82 * (box.top - lo), px = tol ?? 1.5 * Math.max(K.cx, K.cy) / 800, n = { s: [0, 0], a: [0, 0], sn: [0, 0], an: [0, 0] };
  const rays = new Map(), ray = i => { // per frame: the camera's place from the subject's middle
    if (!rays.has(i)) { const k = cams[i], C = sub(center(k), c), h = dot(C, up); rays.set(i, { k, h, p: [0, 1, 2].map(j => C[j] - h * up[j]) }); } return rays.get(i);
  };
  const side = (i, x, y) => { // 1: passes through the subject's upright cylinder, 0: well clear of it, -1: neither
    const { k, h, p } = ray(i), d = [0, 1, 2].map(j => k.R[j] * x + k.R[3 + j] * y + k.R[6 + j]), dh = dot(d, up), q = [0, 1, 2].map(j => d[j] - dh * up[j]), qq = dot(q, q), t = -dot(p, q) / qq; if (!(t > 0)) return 0;
    const r = Math.hypot(...p.map((v, j) => v + t * q[j])), H = h + t * dh; return r < 0.8 * box.r && H > lo && H < hi ? 1 : r > 1.7 * box.r ? 0 : -1;
  };
  for (const m of matches) {
    const A = cams[m.a], B = cams[m.b]; if (!A || !B) continue;
    const R = mulT(B.R, A.R), t = [0, 1, 2].map(i => B.t[i] - (R[3 * i] * A.t[0] + R[3 * i + 1] * A.t[1] + R[3 * i + 2] * A.t[2])); if (Math.hypot(...t) < 1e-9) continue;
    const E = [0, 1, 2].map(j => [t[1] * R[6 + j] - t[2] * R[3 + j], t[2] * R[j] - t[0] * R[6 + j], t[0] * R[3 + j] - t[1] * R[j]]), e = (r, col) => E[col][r]; // [t]x R
    const ka = features[m.a].keypoints, kb = features[m.b].keypoints, other = Math.abs(m.a - m.b) >= far;
    for (let i = 0; i < m.ia.length; i++) {
      const x = (ka[6 * m.ia[i]] - K.cx) / K.f, y = (ka[6 * m.ia[i] + 1] - K.cy) / K.f, u = (kb[6 * m.ib[i]] - K.cx) / K.f, v = (kb[6 * m.ib[i] + 1] - K.cy) / K.f;
      const s = side(m.a, x, y); if (s < 0 || side(m.b, u, v) !== s) continue;
      const l = [0, 1, 2].map(r => e(r, 0) * x + e(r, 1) * y + e(r, 2)), g = [0, 1].map(col => e(0, col) * u + e(1, col) * v + e(2, col)), num = u * l[0] + v * l[1] + l[2];
      const off = Math.abs(num) / Math.sqrt(l[0] ** 2 + l[1] ** 2 + g[0] ** 2 + g[1] ** 2) * K.f, at = n[(s ? 's' : 'a') + (other ? '' : 'n')]; at[1]++; if (off < px) at[0]++;
    }
  }
  const share = ([k, of]) => (of ? k / of : null);
  return { subject: share(n.s), around: share(n.a), subjectNear: share(n.sn), aroundNear: share(n.an), n: n.s[1] };
}

// The lap to learn the subject from: the run of cameras going once round it (at least 330°) that sees most of its height
// in the picture, from nearest level. cams in filming order. Returns the first and last index, or null.
export function bestLap(cams, box) {
  const { c, up, r } = box, lo = box.floor ?? -r, ref = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], k0 = dot(ref, up), e1 = ref.map((v, i) => v - k0 * up[i]), l1 = Math.hypot(...e1), u = e1.map(v => v / l1), w = [up[1] * u[2] - up[2] * u[1], up[2] * u[0] - up[0] * u[2], up[0] * u[1] - up[1] * u[0]];
  const turn = []; let sum = 0, last = null;
  const worth = cams.map(k => {
    const d = sub(center(k), c), a = Math.atan2(dot(d, w), dot(d, u)); if (last != null) { let s = a - last; s -= 2 * Math.PI * Math.round(s / (2 * Math.PI)); sum += s; } last = a; turn.push(sum);
    const H = k.cy ? 2 * k.cy : k.h, f = k.fy ?? k.f ?? k.fx; let seen = 0; for (let i = 0; i < 12; i++) { const X = c.map((v, j) => v + (lo + (i + 0.5) / 12 * (box.top - lo)) * up[j]), z = k.R[6] * X[0] + k.R[7] * X[1] + k.R[8] * X[2] + k.t[2], y = f * (k.R[3] * X[0] + k.R[4] * X[1] + k.R[5] * X[2] + k.t[1]) / z + H / 2; if (z > 0 && y > 0 && y < H) seen++; }
    return seen / 12 - 0.5 * Math.abs(Math.sin(Math.atan2(dot(d, up), Math.hypot(...d)) ));
  });
  let best = null;
  for (let i = 0, j = 0; i < cams.length; i++) {
    while (j < cams.length && Math.abs(turn[j] - turn[i]) < 330 * Math.PI / 180) j++;
    if (j >= cams.length) break;
    const score = worth.slice(i, j + 1).reduce((a, b) => a + b, 0) / (j + 1 - i); if (!best || score > best.score) best = { from: i, to: j, score };
  }
  return best;
}

// The subject taken out of every frame outside the lap: those pixels get no loss (Splat.js's -1). alphas: the subject's
// outline in each frame (isolate.js boxAlphas). In a head crop from another lap, the head itself (head: { C, r }) stays.
export function leaveOut(frames, cams, alphas, inLap, head) {
  let n = 0;
  for (const k of cams) {
    const im = frames[k.imgIdx], a = alphas[k.imgIdx]; if (!im?.rgb || !a || inLap(im.name)) continue;
    let disc = null; if (head && /-head\.\w+$/.test(im.name)) { const { R, t } = k, C = head.C, z = R[6] * C[0] + R[7] * C[1] + R[8] * C[2] + t[2], q = im.tw / (k.w ?? im.fw), f = (k.f ?? k.fx) * q; if (z > 0) disc = [f * (R[0] * C[0] + R[1] * C[1] + R[2] * C[2] + t[0]) / z + (k.cx ?? im.fw / 2) * q, f * (R[3] * C[0] + R[4] * C[1] + R[5] * C[2] + t[1]) / z + (k.cy ?? im.fh / 2) * q, (1.05 * f * head.r / z) ** 2]; }
    for (let i = 0; i < im.tw * im.th; i++) if (a[i] > 64 && !(disc && (i % im.tw + 0.5 - disc[0]) ** 2 + (Math.floor(i / im.tw) + 0.5 - disc[1]) ** 2 < disc[2])) im.rgb[3 * i] = -1;
    n++;
  }
  return n;
}
