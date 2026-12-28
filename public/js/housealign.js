// The frames lined up with each other on every surface of a house's model before it is painted (js/housepaint.js). A frame's place is a few centimetres off, and so is the wall it is laid on: a picture's
// edge came out torn, a switch twice. On each sheet every frame's picture is slid along the surface until it agrees with the others': pairs are matched on their fine detail, and all slides solved together.
const G = 0.012, FAR = 10; // metres a sample; how far a pair is looked for, in samples (12 cm)

// One frame's picture on a sheet as fine detail alone (its own light taken out): { x0, y0, w, h, d (Int8Array), ok } from samples v (grey, NaN: not seen)
export function detailOf(v, w, h) {
  const r = 4, sum = new Float32Array(w * h), num = new Float32Array(w * h), run = (a, out, W, H, sx, sy) => { for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W; x++) { if (x + r < W) s += a[(x + r) * sx + y * sy]; if (x - r - 1 >= 0) s -= a[(x - r - 1) * sx + y * sy]; if (x >= 0) out[x * sx + y * sy] = s; } } };
  const a = Float32Array.from(v, q => (q === q ? q : 0)), n = Float32Array.from(v, q => (q === q ? 1 : 0)), t = new Float32Array(w * h); run(a, t, w, h, 1, w); run(t, sum, h, w, w, 1); run(n, t, w, h, 1, w); run(t, num, h, w, w, 1);
  const d = new Int8Array(w * h), ok = new Uint8Array(w * h); for (let i = 0; i < d.length; i++) if (n[i] && num[i] > 20) { ok[i] = 1; d[i] = Math.max(-100, Math.min(100, 1.6 * (a[i] - sum[i] / num[i]))); } return { d, ok };
}
const half = p => { const w = (p.w + 1) >> 1, h = (p.h + 1) >> 1, d = new Int8Array(w * h), ok = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const X = 2 * x + a, Y = 2 * y + b; if (X < p.w && Y < p.h && p.ok[Y * p.w + X]) { s += p.d[Y * p.w + X]; n++; } } if (n > 1) { ok[y * w + x] = 1; d[y * w + x] = s / n; } } return { w, h, x0: p.x0 / 2, y0: p.y0 / 2, d, ok }; };

// How alike a slid by (mx, my) is to b, both on the same samples: [likeness, samples shared]
const like = (a, b, mx, my, step = 1) => { const ox = Math.round(b.x0 - a.x0) + mx, oy = Math.round(b.y0 - a.y0) + my; let n = 0, ab = 0, aa = 0, bb = 0;
  for (let y = Math.max(0, -oy); y < Math.min(b.h, a.h - oy); y += step) for (let x = Math.max(0, -ox), i = y * b.w + x, j = (y + oy) * a.w + x + ox, e = Math.min(b.w, a.w - ox); x < e; x += step, i += step, j += step) if (b.ok[i] && a.ok[j]) { const p = a.d[j], q = b.d[i]; n++; ab += p * q; aa += p * p; bb += q * q; }
  return [ab / Math.sqrt((aa + 40 * n) * (bb + 40 * n) || 1), n]; }; // 40: a bare wall's grain counts for nothing

// The slide that lays a on b: { m: [x, y] in samples, c: how alike, W: [xx, xy, yy] how surely it is known each way } or null
export function paired(a, b) {
  const A = [a], B = [b]; for (let i = 0; i < 2; i++) { A.push(half(A[i])); B.push(half(B[i])); } let m = [0, 0], best = null; const R = Math.ceil(FAR / 4);
  for (let l = 2; l >= 0; l--) { const r = l === 2 ? R : 1, at = l === 2 ? [0, 0] : [2 * m[0], 2 * m[1]], step = l === 0 && a.w * a.h > 60000 ? 2 : 1; best = null; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const [c, n] = like(A[l], B[l], at[0] + x, at[1] + y, step); if (n * step * step * 4 ** l < 500) continue; const s = c - 0.0015 * Math.hypot(at[0] + x, at[1] + y) * 2 ** l; if (!best || s > best.s) best = { s, c, m: [at[0] + x, at[1] + y] }; } if (!best) return null; m = best.m; }
  if (best.c < 0.45 || Math.hypot(...m) > FAR + 2) return null;
  const c0 = best.c, e = (x, y) => like(a, b, m[0] + x, m[1] + y, 2)[0], c = e(0, 0), [l, r, u, d] = [e(-2, 0), e(2, 0), e(0, -2), e(0, 2)], dg = (e(2, 2) + e(-2, -2) - e(2, -2) - e(-2, 2)) / 4, xx = Math.max(0, 2 * c - l - r), yy = Math.max(0, 2 * c - u - d);
  const f = (p, q) => { const k = 2 * c - p - q; return k > 0.02 ? Math.max(-1, Math.min(1, (q - p) / k)) : 0; }; return { m: [m[0] + f(l, r), m[1] + f(u, d)], c: c0, W: [xx, -dg / 2, yy] };
}

// links: [{ a, b, m, W }]; each frame's slide so that s[a] - s[b] = m, near nothing where nothing says otherwise. Links the rest speak against lose their say.
export function solved(n, links, hold = 0.3) {
  const s = Array.from({ length: n }, () => [0, 0]), by = Array.from({ length: n }, () => []); for (const l of links) { by[l.a].push([l, l.b, 1]); by[l.b].push([l, l.a, -1]); l.k = 1; }
  for (let it = 0; it < 300; it++) { for (let i = 0; i < n; i++) { if (!by[i].length) continue; let xx = hold, xy = 0, yy = hold, p = 0, q = 0; for (const [l, o, g] of by[i]) { const X = s[o][0] + g * l.m[0], Y = s[o][1] + g * l.m[1], [a, b, c] = l.W, k = l.k; xx += k * a; xy += k * b; yy += k * c; p += k * (a * X + b * Y); q += k * (b * X + c * Y); } const D = xx * yy - xy * xy; if (D > 1e-9) s[i] = [(p * yy - q * xy) / D, (q * xx - p * xy) / D]; }
    if (it % 30 === 29) for (const l of links) { const e = Math.hypot(s[l.a][0] - s[l.b][0] - l.m[0], s[l.a][1] - s[l.b][1] - l.m[1]); l.k = 1 / (1 + (e / 1.5) ** 2); } }
  return s;
}

// pics: per sheet, a Map of frame -> { x0, y0, w, h, d, ok }. Returns per sheet a Map of frame -> [along U, along V] in samples.
export function slides(pics, { most = 7, log = () => {} } = {}) {
  let pairs = 0, kept = 0; const out = pics.map(P => { const V = [...P.keys()]; if (V.length < 2) return new Map(); const q = V.map(v => P.get(v)), links = [], over = (a, b) => Math.max(0, Math.min(a.x0 + a.w, b.x0 + b.w) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y0 + a.h, b.y0 + b.h) - Math.max(a.y0, b.y0)), done = new Set();
    for (let i = 0; i < V.length; i++) { // those it shares most with: half from right beside it in the film, half from another time
      const C = V.map((v, j) => ({ j, o: over(q[i], q[j]) / Math.min(q[i].w * q[i].h, q[j].w * q[j].h), far: Math.abs(v - V[i]) > 8 })).filter(c => c.j !== i && c.o > 0.2).sort((x, y) => y.o - x.o); for (const c of [...C.filter(c => !c.far).slice(0, most >> 1), ...C.filter(c => c.far).slice(0, most)]) { const k = Math.min(i, c.j) * V.length + Math.max(i, c.j); if (done.has(k)) continue; done.add(k); pairs++; const p = paired(q[i], q[c.j]); if (p) { kept++; links.push({ a: i, b: c.j, ...p }); } } }
    const s = solved(V.length, links); return new Map(V.map((v, i) => [v, s[i]])); });
  log(`frames lined up on ${out.filter(m => m.size).length} surfaces: ${kept} of ${pairs} pairs agree`); return out;
}
export const SAMPLE = G;
