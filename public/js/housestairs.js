// A flight of stairs behind a wall's line. Nobody walks up it while filming, so the plan closes it off as a wall and house 1 had none (2026-12-28), though two frames look straight up it.
// A frame shows one when over half of its picture is a single plane that climbs along the walls' ways. Sofas seen from afar do so too, so: two frames must agree, the recogniser must have named
// stairs within three frames of them, and most of the climb must lie where the plan has no room.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], NAMED = new Set([146, 161, 185]), WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]], RISE = 0.18, RUN = 0.26;
const within = (P, x, z) => { let on = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) on = !on; return on; };
const span = (v, a = 0.05, b = 0.95) => { v.sort((x, y) => x - y); return [v[Math.floor(a * v.length)], v[Math.floor(b * v.length)]]; };

// { way, l: [from, to] along it, w: [from, to] across it } in metres, or null
export function climb(m, ax, u, step = 11) {
  const P = []; for (let Y = 5; Y < m.h; Y += step) for (let X = 5; X < m.w; X += step) { const d = m.depth[Y * m.w + X]; if (!(d > 0)) continue; const c = [(X + 0.5 - m.cx) / m.fx * d - m.t[0], (Y + 0.5 - m.cy) / m.fy * d - m.t[1], d - m.t[2]], w = [0, 1, 2].map(a => m.R[a] * c[0] + m.R[3 + a] * c[1] + m.R[6 + a] * c[2]); P.push(ax.map(a => dot(a, w) / u)); }
  if (P.length < 200) return null; let best = { n: 0 };
  for (const way of WAYS) for (let s = 0.4; s < 0.86; s += 0.05) { const B = new Map(); for (const p of P) { const k = Math.round((p[1] - s * (way[0] * p[0] + way[1] * p[2])) / 0.05); B.set(k, (B.get(k) || 0) + 1); } for (const k of B.keys()) { let n = 0; for (let e = -2; e <= 2; e++) n += B.get(k + e) || 0; if (n > best.n) best = { n, way, s, k }; } }
  const { way, s, k } = best, on = P.filter(p => Math.abs(p[1] - s * (way[0] * p[0] + way[1] * p[2]) - k * 0.05) < 0.125), l = span(on.map(p => way[0] * p[0] + way[1] * p[2])), w = span(on.map(p => (way[0] ? p[2] : p[0]))), y = span(on.map(p => p[1]));
  return on.length < 0.5 * P.length || l[1] - l[0] < 1.2 || y[1] - y[0] < 0.7 || w[1] - w[0] < 0.7 || w[1] - w[0] > 1.6 ? null : { way, l, w };
}

// shape: houseShape's, given back with the stairwell in its house: the wall open across the flight, floor and walls round it, and the steps
export function stairwell(maps, shape, { log = () => {} } = {}) {
  const H = shape.house, u = H.u; if (H.things.some(t => t.kind === 'stairs')) return shape;
  const named = maps.map(m => !!m.see?.segs?.some(s => NAMED.has(s.k))), near = maps.map((_, i) => named.slice(Math.max(0, i - 3), i + 4).some(Boolean)), room = (x, z) => H.cells.some(P => within(P, x * u, z * u));
  const C = maps.map((m, i) => near[i] && climb(m, shape.ax, u)).filter(Boolean).filter(({ way: [a, b], l, w }) => { let out = 0; for (let i = 0; i < 10; i++) for (let j = 0; j < 5; j++) { const s = l[0] + (i + 0.5) / 10 * (l[1] - l[0]), t = w[0] + (j + 0.5) / 5 * (w[1] - w[0]); if (!room(a ? a * s : t, a ? t : b * s)) out++; } return out >= 30; });
  for (const c of C) {
    const same = C.filter(o => o.way === c.way && Math.min(o.l[1], c.l[1]) - Math.max(o.l[0], c.l[0]) > 0.8 && Math.min(o.w[1], c.w[1]) - Math.max(o.w[0], c.w[0]) > 0.5); if (same.length < 2) continue;
    const [a, b] = c.way, mid = v => v.sort((x, y) => x - y)[v.length >> 1], along = (x, z) => a * x + b * z, across = (x, z) => (a ? z : x), W = [mid(same.map(o => o.w[0])), mid(same.map(o => o.w[1]))], end = Math.max(...same.map(o => o.l[1])) + 0.15, foot = Math.min(...same.map(o => o.l[0]));
    // the wall it starts behind: straight across the way up, nearest its foot, with the room on the near side
    const lines = H.edges.map((e, i) => ({ i, s: along(e[0], e[1]) / u, s2: along(e[2], e[3]) / u, t: [across(e[0], e[1]) / u, across(e[2], e[3]) / u].sort((x, y) => x - y) })).filter(e => Math.abs(e.s - e.s2) < 0.02 && e.t[1] > W[0] && e.t[0] < W[1]), at = lines.filter(e => { const t = (Math.max(e.t[0], W[0]) + Math.min(e.t[1], W[1])) / 2, s = e.s - 0.1; return Math.abs(e.s - foot) < 1 && room(a ? a * s : t, a ? t : b * s); }).sort((x, y) => Math.abs(x.s - foot) - Math.abs(y.s - foot))[0]?.s; if (at === undefined) continue;
    const row = lines.filter(e => Math.abs(e.s - at) < 0.02), lo = Math.max(W[0], Math.min(...row.map(e => e.t[0]))), hi = Math.min(W[1], Math.max(...row.map(e => e.t[1]))); if (hi - lo < 0.7) continue;
    // up to the wall at its back, but not into the room behind that
    let to = at + 0.1; while (to < end && ![0.1, 0.5, 0.9].some(k => { const t = lo + k * (hi - lo), s = to + 0.15; return room(a ? a * s : t, a ? t : b * s); })) to += 0.05; const n = Math.min(12, Math.floor((to - at) / RUN)); if (n < 5) continue;
    const r = v => Math.round(v * u * 1e4) / 1e4, pt = (s, t) => (a ? [r(a * s), r(t)] : [r(t), r(b * s)]), line = (p, q) => [...pt(...p), ...pt(...q)], keep = H.edges.filter((_, i) => !row.some(e => e.i === i));
    for (const e of row) { if (e.t[0] < lo - 0.01) keep.push(line([at, e.t[0]], [at, Math.min(lo, e.t[1])])); if (e.t[1] > hi + 0.01) keep.push(line([at, Math.max(hi, e.t[0])], [at, e.t[1]])); } keep.push(line([at, lo], [to, lo]), line([to, lo], [to, hi]), line([to, hi], [at, hi]));
    const first = at + 0.05 /* or its lowest riser is one with the wall, and painted so */, L = to - first, wide = hi - lo, t = (lo + hi) / 2, blocks = Array.from({ length: n }, (_, i) => { const from = first + i * L / n, len = to - from, [x, z] = pt(from + len / 2, t); return { h: Math.round(RISE * (i + 1) * 100) / 100, x, z, w: r(a ? len : wide), d: r(a ? wide : len), turn: 0, r: 0 }; }), [x, z] = pt(first + L / 2, t);
    log(`stairs behind a wall: ${same.length} frames, ${n} steps, ${wide.toFixed(2)} by ${L.toFixed(2)} m`);
    return { ...shape, house: { ...H, cells: [...H.cells, [pt(at, lo), pt(to, lo), pt(to, hi), pt(at, hi)]], edges: keep, things: [...H.things, { kind: 'stairs', name: 'Stairs', frames: same.length, x, z, w: a ? L : wide, d: a ? wide : L, turn: 0, tall: blocks.at(-1).h, area: Math.round(L * wide * 1e4) / 1e4, blocks, wall: false, id: H.things.length + 1 }] } };
  }
  return shape;
}
