// The low wall beside a flight of stairs, whose capped top climbs with them (2026-12-29). Depth can't show it: both sides are the same plain colour. In the photos the cap is a light stripe on a slant, at the same place in frame after frame.
// Found, the stairs stand right behind it, where House 1's plan had them 85 cm off with a corner made up to fill the gap.
import { climb } from './housestairs.js?v=3';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], PX = 40, TALL = 2.9, RISE = 0.18, RUN = 0.26, FLANK = [-12, -10, -8, -6, -5, 5, 6, 8, 10, 12]; /* plain wall for 30 cm on both sides, or the slats of a blind made stripes on any slant */
const within = (P, x, z) => { let on = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) on = !on; return on; };
export const inRooms = (H, x, z) => H.cells.some(P => within(P, x, z));

// A stretch of wall pulled flat out of a photo, in grey: PX a metre along (from s0) and up from the floor; NaN where it doesn't show. a: the axis the wall is across, at: where.
function flat(v, im, S, { a, at, s0, W }, side) {
  const u = S.house.u, b = 2 - a, floor = S.planes.find(p => p.axis === 1 && p.side < 0).at, M = [0, 1, 2].map(r => S.ax.map(q => v.R[3 * r] * q[0] + v.R[3 * r + 1] * q[1] + v.R[3 * r + 2] * q[2])), O = [0, 1, 2].map(k => -(M[0][k] * v.t[0] + M[1][k] * v.t[1] + M[2][k] * v.t[2])), off = (O[a] - at) * side; if (off < 0.5 * u || off > 6 * u) return null;
  const H = TALL * PX, G = new Float32Array(W * H).fill(NaN), step = im.rgba ? 4 : 3, px = im.rgba || im.rgb, q = [0, 0, 0]; let n = 0; q[a] = at;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { q[1] = floor + (y + 0.5) / PX * u; q[b] = s0 + (x + 0.5) / PX * u; const c = [0, 1, 2].map(r => dot(M[r], q) + v.t[r]); if (c[2] < 0.3 * u) continue; const X = Math.floor((c[0] / c[2] * v.fx + v.cx) * im.w), Y = Math.floor((c[1] / c[2] * v.fy + v.cy) * im.h); if (X < 0 || Y < 0 || X >= im.w || Y >= im.h) continue; const o = step * (Y * im.w + X); G[y * W + x] = 0.3 * px[o] + 0.59 * px[o + 1] + 0.11 * px[o + 2]; n++; }
  return n > 0.25 * W * H ? { G, W, H } : null;
}
// The best light stripe on a slant in it: { k (up a metre along), c (height at s0), from, to (metres along), v } or null
export function stripe({ G, W, H }) {
  let best = null; const lit = new Float32Array(W * H).fill(-1), at = (x, y) => (y < 0 || y >= H ? NaN : G[y * W + x]); // how much lighter each spot is than the wall over and under it
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = G[y * W + x]; let m = -Infinity; for (const f of FLANK) { const v = at(x, y + f); if (!(v <= m)) m = v; if (v !== v) break; } lit[y * W + x] = o === o && m === m ? o - m : -1; }
  for (const sign of [1, -1]) for (let k = 0.55; k < 1.01; k += 0.05) for (let c = -2.4 * 1; c < TALL + 3; c += 0.05) {
    let run = 0, miss = 0, start = 0, sum = 0; const end = x => { const len = (run - miss) / PX; if (len >= 0.9) { const v = sum / Math.max(1, run); if (!best || v * Math.sqrt(len) > best.v * Math.sqrt((best.to - best.from))) best = { k: sign * k, c, from: start / PX, to: x / PX, v }; } run = miss = 0; sum = 0; };
    for (let x = 0; x < W; x++) { const y = (c + sign * k * x / PX) * PX; if (y < 0.7 * PX || y > H - 3) { end(x); continue; } const i = Math.floor(y) * W + x, m = Math.max(lit[i - W], lit[i], lit[i + W]);
      if (m > 6) { if (!run) start = x; run++; sum += Math.min(40, m); miss = 0; } else if (run) { run++; if (++miss > 5) end(x - miss); } }
    end(W);
  }
  return best;
}

// view.json's shape, given back with such a wall and the stairs behind it, and how far the photos of those stairs move with them: { shape, moved: [[x, y, z] or null, a frame each] }. photos: housepaint.js readPhotos; maps: the frames themselves, { R, t, w, h, fx, fy, cx, cy, depth }, or else the photos
const PAST = 1.5; // metres past a wall's ends the slant is looked for: house 1's reaches 1.3 m on from where the plan had its wall end
export async function kneed(S, photos, { maps = photos.map(v => ({ ...v, w: v.dw, h: v.dh, fx: v.fx * v.dw, fy: v.fy * v.dh, cx: v.cx * v.dw, cy: v.cy * v.dh })), log = () => {} } = {}) {
  if (!S.house.things.some(t => t.kind === 'stairs')) return { shape: S, moved: [] }; // it only puts stairs the depth found where they belong: a kitchen's cupboards make a slant too (house 2, 3 frames of 4, as many as house 1's real one)
  const u = S.house.u, found = [], ims = new Map(), im = async v => { if (!ims.has(v)) ims.set(v, await v.load()); return ims.get(v); };
  for (const e of S.house.edges) { const a = Math.abs(e[0] - e[2]) < 0.01 * u ? 0 : Math.abs(e[1] - e[3]) < 0.01 * u ? 2 : -1, L = Math.hypot(e[2] - e[0], e[3] - e[1]); if (a < 0 || L < 1.4 * u) continue; const b = 2 - a, at = e[a === 0 ? 0 : 1], p = [e[b === 0 ? 0 : 1], e[b === 0 ? 2 : 3]].sort((x, y) => x - y), m = (p[0] + p[1]) / 2, on = d => (a === 0 ? inRooms(S.house, at + d, m) : inRooms(S.house, m, at + d)), side = on(0.1 * u) ? 1 : on(-0.1 * u) ? -1 : 0; if (!side) continue;
    const wall = { a, at, s0: p[0] - PAST * u, W: Math.round((L / u + 2 * PAST) * PX) }, hits = []; for (const v of photos) { const O = S.ax.map(q => -[0, 1, 2].reduce((s, k) => s + q[k] * (v.R[k] * v.t[0] + v.R[3 + k] * v.t[1] + v.R[6 + k] * v.t[2]), 0)); if ((O[a] - at) * side < 0.5 * u || dot(S.ax[a], [v.R[6], v.R[7], v.R[8]]) * side > -0.35) continue; const G = flat(v, await im(v), S, wall, side), s = G && stripe(G); if (s) hits.push(s); }
    const mid = wall.W / PX / 2, y = s => s.c + s.k * mid, near = s => hits.filter(o => Math.abs(o.k - s.k) < 0.13 && Math.abs(y(o) - y(s)) < 0.2), top = hits.map(near).sort((x, y) => y.length - x.length)[0]; if (!top || top.length < 3 || top.length < 0.4 * hits.length) continue;
    const md = f => { const v = top.map(f).sort((x, y) => x - y); return v[v.length >> 1]; }, k = md(s => s.k), c = md(y) - k * mid, low = k > 0 ? md(s => s.from) : md(s => s.to); found.push({ a, b, at, side, up: Math.sign(k), k: Math.abs(k), low: wall.s0 + low * u, y0: c + k * low, n: top.length, of: hits.length, wall: p });
  }
  let out = S, moved = []; for (const f of found.sort((p, q) => q.n - p.n).slice(0, 1)) { log(`a wall with a slanted top beside stairs (${'x z'[f.a]} ${(f.at / u).toFixed(2)}, from ${(f.low / u).toFixed(2)}): ${f.n} of ${f.of} frames, from ${f.y0.toFixed(2)} m, ${Math.round(Math.atan(f.k) * 180 / Math.PI)} degrees`); out = behind(out, f, log); }
  // the few photos that look up them were placed as far off as the stairs were
  const flight = H => H.things.find(t => t.kind === 'stairs'), was = flight(S.house), now = flight(out.house); if (was && out !== S) { const d = [now.x - was.x, now.z - was.z], a = found[0].a, by = a === 0 ? d[0] : d[1], D = [0, 1, 2].map(k => S.ax[a][k] * by);
    if (Math.abs(by) > 0.1 * u) moved = maps.map(v => { const c = climb(v, S.ax, u), mid = c && (c.w[0] + c.w[1]) / 2, along = c && (c.way[0] || c.way[1]) * (c.l[0] + c.l[1]) / 2; return c && (a === 0) === !c.way[0] && Math.abs(mid * u - (a === 0 ? was.x : was.z)) < 0.5 * u && Math.abs(along * u - (a === 0 ? was.z : was.x)) < 1.2 * u ? D : null; });
    const hit = moved.filter(Boolean).length;
    if (hit >= 6) log(`${hit} frames of the stairs moved ${(by / u).toFixed(2)} m with them`);
    else if (hit) { log(`${hit} stair frame${hit === 1 ? '' : 's'} left in place (too few to shift without ghosting)`); moved = maps.map(() => null); } }
  return { shape: out, moved };
}

// Two outlines made one: the rooms' walls, with the rectangle [x0, z0, x1, z1] opened to them.
export function opened(H, [x0, z0, x1, z1]) {
  const u = H.u, e = 0.015 * u, inR = (x, z) => x > x0 - e && x < x1 + e && z > z0 - e && z < z1 + e, keep = (s, off) => { const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.round(L / (0.01 * u))), out = []; let from = null; for (let i = 0; i <= n; i++) { const t = (i + 0.5) / n, x = s[0] + t * (s[2] - s[0]), z = s[1] + t * (s[3] - s[1]), on = i < n && !off(x, z); if (on && from === null) from = i / n; if (!on && from !== null) { const g = i / n; if ((g - from) * L > 0.025 * u) out.push([from, g].flatMap(w => [s[0] + w * (s[2] - s[0]), s[1] + w * (s[3] - s[1])])); from = null; } } return out; };
  const sides = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]], r = v => Math.round(v * 1e4) / 1e4;
  return { ...H, cells: [...H.cells, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]], edges: [...H.edges.flatMap(s => keep(s, inR)), ...sides.flatMap(([a, b, c, d, nx, nz]) => keep([a, b, c, d], (x, z) => inRooms(H, x + 2 * e * nx, z + 2 * e * nz)))].map(s => s.map(r)) };
}

// The stairs behind such a wall: the flight found earlier (housestairs.js) taken back and put there
function behind(S, { a, b, at, side, up, k, low, y0, wall }, log) {
  let H = S.house; const u = H.u, was = H.things.find(t => t.kind === 'stairs'), T = 0.12 * u;
  let wide, foot, back;
  { const B = was.blocks, xs = B.flatMap(q => [q.x - q.w / 2, q.x + q.w / 2]), zs = B.flatMap(q => [q.z - q.d / 2, q.z + q.d / 2]), box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], across = a === 0 ? [box[0], box[2]] : [box[1], box[3]], along = a === 0 ? [box[1], box[3]] : [box[0], box[2]];
    if (Math.min(...across.map(v => Math.abs(v - at))) > 1.6 * u || along[1] < Math.min(...wall) - u || along[0] > Math.max(...wall) + u) { log('its stairs are elsewhere: left as they were'); return S; }
    wide = Math.min(1.1, Math.max(0.85, (across[1] - across[0]) / u)); foot = up > 0 ? along[0] : along[1]; back = up > 0 ? along[1] : along[0]; if ((foot - low) * up > 0.6 * u) foot = low + up * 0.6 * u; // no flight starts further along beside such a wall
    // the old flight's own room goes, and the wall it had opened comes back
    const near = (x, z) => x > box[0] - 0.08 * u && x < box[2] + 0.08 * u && z > box[1] - 0.08 * u && z < box[3] + 0.08 * u; H = { ...H, cells: H.cells.filter(P => !P.every(([x, z]) => near(x, z))), edges: H.edges.filter(e => !(near(e[0], e[1]) && near(e[2], e[3]))), things: H.things.filter(t => t !== was) };
    const f0 = up > 0 ? box[a === 0 ? 1 : 0] : box[a === 0 ? 3 : 2], line = H.edges.flatMap(e => (Math.abs((a === 0 ? e[1] : e[0]) - f0) < 0.1 * u ? [a === 0 ? e[1] : e[0]] : []))[0] ?? f0; H.edges = [...H.edges, a === 0 ? [across[0], line, across[1], line] : [line, across[0], line, across[1]]]; }
  const far = at - side * (wide * u + T); let start = low - up * 0.05 * u; const front = s => [0.15, 0.5, 0.85].every(t => { const c = at + (far - at) * t; return a === 0 ? inRooms(H, c, s) : inRooms(H, s, c); }); for (let i = 0; i < 16 && !front(start - up * 0.05 * u); i++) start -= up * 0.05 * u;
  const box = [Math.min(at, far), Math.max(at, far), Math.min(start, back), Math.max(start, back)]; H = opened(H, a === 0 ? [box[0], box[2], box[1], box[3]] : [box[2], box[0], box[3], box[1]]);
  const r = v => Math.round(v * 1e4) / 1e4, pt = (c, s) => (a === 0 ? [r(c), r(s)] : [r(s), r(c)]), mid = at - side * T / 2, end = Math.max(...[back, up > 0 ? Math.max(...wall) : Math.min(...wall)].map(v => v * up)) * up, stop = up * Math.min(up * back, up * end); // the slanted wall itself, up to where the stairs end
  const bits = e => [0, 2].every(q => e[q] > Math.min(...(a === 0 ? [at, far] : [low, stop])) - 0.1 * u && e[q] < Math.max(...(a === 0 ? [at, far] : [low, stop])) + 0.1 * u) && [1, 3].every(q => e[q] > Math.min(...(a === 0 ? [low, stop] : [at, far])) - 0.1 * u && e[q] < Math.max(...(a === 0 ? [low, stop] : [at, far])) + 0.1 * u); // pieces of wall the plan had where the flight is
  H.inner = [...H.inner.filter(e => !bits(e)), [...pt(mid, low), ...pt(mid, stop), Math.round(100 * y0) / 100, Math.round(100 * (y0 + k * Math.abs(stop - low) / u)) / 100]];
  const L = Math.abs(back - foot) / u, n = Math.min(14, Math.max(5, Math.floor(L / RUN))), c = (at - side * T + far) / 2, blocks = Array.from({ length: n }, (_, i) => { const s0 = foot + up * i * L / n * u, len = Math.abs(back - s0), [x, z] = pt(c, s0 + up * len / 2); return { h: Math.round(RISE * (i + 1) * 100) / 100, x, z, w: r(a === 0 ? wide * u : len), d: r(a === 0 ? len : wide * u), turn: 0, r: 0 }; }), [x, z] = pt(c, (foot + back) / 2);
  H.things = [...H.things, { ...was, x, z, w: a === 0 ? wide : L, d: a === 0 ? L : wide, turn: 0, tall: blocks.at(-1).h, area: Math.round(L * wide * 1e4) / 1e4, blocks, wall: false }]; return { ...S, house: H };
}
// A camera moved by D: its t, from world to camera
export const shifted = ({ R, t }, D) => t.map((v, r) => v - (R[3 * r] * D[0] + R[3 * r + 1] * D[1] + R[3 * r + 2] * D[2]));
