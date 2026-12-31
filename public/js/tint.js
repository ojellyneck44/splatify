// One light for the whole film (2026-12-25). An iPhone changes its white balance and exposure as it's carried from a warm room into a bright kitchen: the same tile
// was cream in one frame and blue in the next. The splat learnt both, each for its own direction, as patches of blue that slid over the floor like a shine.
// Each frame's red, green and blue are evened to what the other frames make of the same places.

// frames: [{ rgb: 0 to 255, or 0 to 1 with of1, n: numbers a pixel, w, h, at: [[id, x, y]] } or null], x and y 0 to 1: where the solve's points are in it.
// Linking frames by their depth as well was tried for rooms whose points are seen once (houses 1 and 2): cameras a little off sent whole rooms dark or bright.
// Returns { gain: [[r, g, b]], spread } (spread: how far apart the frames were in red against blue, the 90th percentile less the 10th), or null.
export function tints(frames, { least = 25, most = 2 } = {}) {
  const places = new Map(); frames.forEach((f, i) => { if (!f) return; const r = Math.max(1, Math.round(f.w / 240)); for (const [id, x, y] of f.at) { const px = Math.round(x * f.w), py = Math.round(y * f.h); if (px < r || py < r || px >= f.w - r || py >= f.h - r) continue; const c = [0, 0, 0]; let m = 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const o = f.n * ((py + b) * f.w + px + a); for (let k = 0; k < 3; k++) c[k] += f.of1 ? 255 * f.rgb[o + k] : f.rgb[o + k]; m++; } if (c.some(v => v / m < 16 || v / m > 243)) continue; /* burnt out or black: no colour to go by */ let p = places.get(id); if (!p) places.set(id, p = []); p.push([i, c.map(v => Math.log(v / m))]); } });
  const P = [...places.values()].filter(p => p.length > 1), G = frames.map(() => [0, 0, 0]), mid = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; }; if (P.length < 200) return null; const n = frames.map(() => 0); for (const p of P) for (const [i] of p) n[i]++;
  // bright places say more about the light than dark ones, whose blue is mostly noise: each weighs as much as it is bright
  const heavy = a => { a.sort((x, y) => x[0] - y[0]); let s = 0; for (const v of a) s += v[1]; let q = 0; for (const v of a) { q += v[1]; if (q >= s / 2) return v[0]; } return 0; };
  for (let it = 0; it < 60; it++) { const R = frames.map(() => [[], [], []]); for (const p of P) { const w = p.map(([, c]) => Math.exp((c[0] + c[1] + c[2]) / 3)); for (let k = 0; k < 3; k++) { let s = 0; for (const [i, c] of p) s += c[k] + G[i][k]; p.forEach(([i, c], q) => R[i][k].push([(s - c[k] - G[i][k]) / (p.length - 1) - c[k], w[q]])); } }
    let far = 0; G.forEach((g, i) => { if (n[i] < least) return; for (let k = 0; k < 3; k++) { const v = heavy(R[i][k]); far = Math.max(far, Math.abs(v - g[k])); g[k] += 0.7 * (v - g[k]); } }); if (far < 0.003) break; }
  // how far a place's colours are apart from frame to frame, before and after: no nearer means the places are wrong, not the light
  const apart = g => { let a = 0; for (const p of P) for (let k = 0; k < 3; k++) { const v = p.map(([i, c]) => c[k] + (g ? G[i][k] : 0)); a += Math.max(...v) - Math.min(...v); } return a / (3 * P.length); }, was = apart(false), now = apart(true); if (now > 0.9 * was) return null;
  // a frame with too little to go by takes its neighbours' in time; all together the film keeps the look most of it has
  const good = G.map((g, i) => (n[i] >= least ? i : -1)).filter(i => i >= 0); if (good.length < 0.5 * frames.filter(Boolean).length) return null; const c = [0, 1, 2].map(k => mid(good.map(i => G[i][k])));
  const gain = G.map((g, i) => {
    if (n[i] < least) { const a = good.filter(j => j < i).at(-1), b = good.find(j => j > i); g = a == null ? G[b] : b == null ? G[a] : G[a].map((v, k) => v + (G[b][k] - v) * (i - a) / (b - a)); }
    const raw = g.map((v, k) => Math.min(most, Math.max(1 / most, Math.exp(v - c[k]))));
    // Clamp per-channel tint drift relative to the frame's exposure so noisy dark/corner frames can never turn neon magenta or cyan.
    const even = (raw[0] + raw[1] + raw[2]) / 3;
    return raw.map(v => Math.min(even * 1.38, Math.max(even * 0.72, v)));
  });
  const d = good.map(i => Math.log(gain[i][0] / gain[i][2])).sort((a, b) => a - b); return { gain, was, now, spread: d[Math.floor(0.9 * (d.length - 1))] - d[Math.floor(0.1 * (d.length - 1))] };
}
// The frame's own pixels, changed in place. What is burnt out to white stays white: only its brightness follows.
export function retint(rgb, n, g) {
  const even = (g[0] + g[1] + g[2]) / 3, T = g.map(v => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) t[i] = i * v; return t; });
  for (let o = 0; o + 2 < rgb.length; o += n) { const w = Math.min(1, Math.max(0, (Math.min(rgb[o], rgb[o + 1], rgb[o + 2]) - 190) / 50)); for (let k = 0; k < 3; k++) rgb[o + k] = Math.min(255, Math.max(0, T[k][rgb[o + k]] * (1 - w) + w * even * rgb[o + k] + 0.5)); }
  return rgb;
}

// The same for the frames training holds (Splat.js: rgb 0 to 1, under 0 where nothing is learnt). cams: [{ name, R, t, fx, fy, cx, cy }] for a frame fw by fh, points: [{ X, v: [names] }].
export function tintsOf(frames, cams, points) {
  const cam = new Map(cams.map(c => [c.name, c])), at = new Map(); points.forEach((p, i) => { for (const n of p.v || []) { if (!at.has(n)) at.set(n, []); at.get(n).push(i); } });
  const r = tints(frames.map(f => { const c = cam.get(f.name); if (!c || !f.rgb) return null; const { R, t } = c, fx = c.fx ?? c.f, fy = c.fy ?? fx, W = c.w ?? f.srcW ?? f.fw, H = c.h ?? f.srcH ?? f.fh, cx = c.cx ?? W / 2, cy = c.cy ?? H / 2, l = []; /* cameras are in the picture's own pixels, fw is Splat.js's smaller copy */ for (const i of at.get(f.name) || []) { const X = points[i].X, z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]; if (z > 0) l.push([i, (fx * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0]) / z + cx) / W, (fy * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1]) / z + cy) / H]); } return { rgb: f.rgb, of1: true, n: 3, w: f.tw, h: f.th, at: l }; }));
  return r && { spread: r.spread, was: r.was, now: r.now, by: Object.fromEntries(frames.map((f, i) => [f.name, r.gain[i].map(v => Math.round(1e3 * v) / 1e3)])) };
}
export function evened(frames, by) { for (const f of frames) { const g = by[f.name], a = f.rgb; if (!g || !a) continue; const even = (g[0] + g[1] + g[2]) / 3; for (let o = 0; o < a.length; o += 3) { if (a[o] < 0) continue; const w = Math.min(1, Math.max(0, (255 * Math.min(a[o], a[o + 1], a[o + 2]) - 190) / 50)); for (let k = 0; k < 3; k++) a[o + k] = Math.min(1, a[o + k] * (g[k] + (even - g[k]) * w)); } } }
