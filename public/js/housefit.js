// A house's passes brought onto each other by what hangs on its walls (2026-12-29). House 1's front door stood there twice, 60 cm apart, as its two passes shared no point of the solve: white doors on cream walls have none.
// But the walls are known by now (house.js). Pulled flat out of each frame, a door is the same size and the right way up in all of them, so two frames of one wall need only be slid over each other, up to 1.2 m, to be matched.
// Where many such pairs say of one stretch of the film that it lies half a metre along from what every other pass shows, it was put down in the wrong place, and is moved there whole. Everything else stays exactly where the solve has it:
// nudging frames by the few centimetres their pictures differ by made houses 1 and 2 worse, as the solve's points know better.
import { clash } from './misplaced.js?v=5';
import { detailOf } from './housealign.js?v=2';
const G = 0.025, TALL = 2.5, MORE = 1, FAR = 1.2, UP = 0.35, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; // metres: a sample; the wall's height used; past its ends; how far a pair is looked for along it, and up or down

// The walls as long straight stretches, each seen from one side: [{ a (0 or 2, the way it faces), at, side, p0, p1 }]
export function stretches(H, inRooms) {
  const u = H.u, E = []; for (const e of H.edges) { const a = Math.abs(e[0] - e[2]) < 0.01 * u ? 0 : Math.abs(e[1] - e[3]) < 0.01 * u ? 2 : -1; if (a < 0) continue; const b = 2 - a, at = e[a ? 1 : 0], p = [e[b ? 1 : 0], e[b ? 3 : 2]].sort((x, y) => x - y), m = (p[0] + p[1]) / 2, on = d => (a ? inRooms(H, m, at + d) : inRooms(H, at + d, m)), side = on(0.1 * u) ? 1 : on(-0.1 * u) ? -1 : 0; if (side) E.push({ a, at, side, p0: p[0], p1: p[1] }); }
  for (let i = 0; i < E.length; i++) for (let j = E.length - 1; j > i; j--) if (E[i].a === E[j].a && E[i].side === E[j].side && Math.abs(E[i].at - E[j].at) < 0.12 * u && Math.max(E[i].p0, E[j].p0) - Math.min(E[i].p1, E[j].p1) < 0.3 * u) { E[i].p0 = Math.min(E[i].p0, E[j].p0); E[i].p1 = Math.max(E[i].p1, E[j].p1); E.splice(j, 1); j = E.length; }
  return E.filter(w => w.p1 - w.p0 > 0.6 * u);
}

// One wall in one frame, flat: { w, h, x0 (samples from the wall's start), y0, d, ok, dist (metres to it) } or null
function pulled(v, im, S, wall) {
  const u = S.house.u, { a, at, side, p0, p1 } = wall, b = 2 - a, floor = S.planes.find(p => p.axis === 1 && p.side < 0).at, M = [0, 1, 2].map(r => S.ax.map(q => v.R[3 * r] * q[0] + v.R[3 * r + 1] * q[1] + v.R[3 * r + 2] * q[2])), O = [0, 1, 2].map(k => -(M[0][k] * v.t[0] + M[1][k] * v.t[1] + M[2][k] * v.t[2])), off = (O[a] - at) * side / u; if (off < 0.4 || off > 5.5 || M[2][a] * side > -0.3) return null;
  const s0 = p0 / u - MORE, W = Math.ceil(((p1 - p0) / u + 2 * MORE) / G), H = Math.round(TALL / G), g = new Float32Array(W * H).fill(NaN), step = im.rgba ? 4 : 3, px = im.rgba || im.rgb; let n = 0, X0 = W, X1 = 0, Y0 = H, Y1 = 0; const q = [0, 0, 0]; q[a] = at;
  for (let y = 0; y < H; y++) { q[1] = floor + (y + 0.5) * G * u; for (let x = 0; x < W; x++) { q[b] = (s0 + (x + 0.5) * G) * u; const z = dot(M[2], q) + v.t[2]; if (z < 0.3 * u) continue; const X = (dot(M[0], q) + v.t[0]) / z * v.fx + v.cx, Y = (dot(M[1], q) + v.t[1]) / z * v.fy + v.cy; if (X < 0.01 || Y < 0.01 || X > 0.99 || Y > 0.99) continue;
    const d = v.depth[Math.floor(Y * v.dh) * v.dw + Math.floor(X * v.dw)]; if (!(d > 0.78 * z && d < 1.35 * z)) continue; // something stands before it, or it isn't there
    const o = Math.floor(Y * im.h) * im.w + Math.floor(X * im.w); g[y * W + x] = im.grey ? im.grey[o] : 0.3 * px[step * o] + 0.59 * px[step * o + 1] + 0.11 * px[step * o + 2]; n++; if (x < X0) X0 = x; if (x > X1) X1 = x; if (y < Y0) Y0 = y; if (y > Y1) Y1 = y; } }
  if (n < 900) return null; const w = X1 - X0 + 1, h = Y1 - Y0 + 1, c = new Float32Array(w * h); for (let y = 0; y < h; y++) c.set(g.subarray((y + Y0) * W + X0, (y + Y0) * W + X1 + 1), y * w);
  const D = detailOf(c, w, h); let e = 0; for (const t of D.d) e += t * t; return e < 12 * n ? null : { w, h, x0: X0, y0: Y0, ...D, dist: off, mid: (s0 + (X0 + X1) / 2 * G) - O[b] / u, g: c };
}
const half = p => { const w = Math.floor((p.x0 + p.w - 1) / 2) - Math.floor(p.x0 / 2) + 1, h = Math.floor((p.y0 + p.h - 1) / 2) - Math.floor(p.y0 / 2) + 1, x0 = Math.floor(p.x0 / 2), y0 = Math.floor(p.y0 / 2), s = new Float32Array(w * h), n = new Uint8Array(w * h); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = y * p.w + x; if (!p.ok[i]) continue; const o = (((y + p.y0) >> 1) - y0) * w + ((x + p.x0) >> 1) - x0; s[o] += p.d[i]; n[o]++; } return { w, h, x0, y0, d: Int8Array.from(s, (v, i) => (n[i] ? v / n[i] : 0)), ok: Uint8Array.from(n, v => (v > 1 ? 1 : 0)) }; };
const like = (a, b, mx, my) => { const ox = b.x0 - a.x0 + mx, oy = b.y0 - a.y0 + my; let n = 0, ab = 0, aa = 0, bb = 0; for (let y = Math.max(0, -oy); y < Math.min(b.h, a.h - oy); y++) for (let x = Math.max(0, -ox), i = y * b.w + x, j = (y + oy) * a.w + x + ox, e = Math.min(b.w, a.w - ox); x < e; x++, i++, j++) if (b.ok[i] && a.ok[j]) { const p = a.d[j], q = b.d[i]; n++; ab += p * q; aa += p * p; bb += q * q; } return [ab / Math.sqrt((aa + 25 * n) * (bb + 25 * n) || 1), n]; };
// How far along b's picture has to be slid to lie on a's, in samples; null: too little alike, or as alike somewhere else (a door's two jambs, one window for the next)
export function matched(a, b) {
  const A = half(a), B = half(b), X = Math.ceil(FAR / G / 2), Y = Math.ceil(UP / G / 2), w = 2 * X + 1, C = new Float32Array(w * (2 * Y + 1)).fill(-1), least = 0.45 * Math.min(A.ok.reduce((s, v) => s + v, 0), B.ok.reduce((s, v) => s + v, 0)); let top = null;
  for (let y = -Y; y <= Y; y++) for (let x = -X; x <= X; x++) { const [c, n] = like(A, B, x, y); if (n < least || n < 200) continue; C[(y + Y) * w + x + X] = c; if (!top || c > top.c) top = { c, x, y }; }
  if (!top || top.c < 0.45 || Math.abs(2 * top.x * G) > FAR - 0.15 /* at the edge of the search the real place may lie past it */) return null; for (let y = -Y; y <= Y; y++) for (let x = -X; x <= X; x++) if (Math.abs(x - top.x) > 3 && C[(y + Y) * w + x + X] > 0.72 * top.c) return null; return 2 * top.x;
}

// Frames that share points of the solve, or whose neighbours do: they can't lie far apart. A Set of i * 1e5 + j, i < j
export function together(maps) {
  const P = new Map(), N = new Map(), out = new Set(); maps.forEach((m, i) => { for (const p of m.seen || []) { const k = p.join(); if (!P.has(k)) P.set(k, []); P.get(k).push(i); } }); for (const L of P.values()) for (let a = 0; a < L.length; a++) for (let b = a + 1; b < Math.min(L.length, a + 40); b++) { const k = L[a] * 1e5 + L[b]; N.set(k, (N.get(k) || 0) + 1); }
  for (const [k, n] of N) if (n > 24) { const i = Math.floor(k / 1e5), j = k % 1e5; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) out.add(Math.min(i + a, j + b) * 1e5 + Math.max(i + a, j + b)); } return out;
}

// links: [{ i, j, k: which way (0 or 2), d: metres i has to move more than j }]. The stretch of film most of them agree is off: { a, b, k, d, yes, no } or null
export function strayed(links, n) {
  let best = null; for (const k of [0, 2]) { const says = links.flatMap(l => (l.k !== k ? [] : [{ v: l.i, o: l.j, d: l.d }, { v: l.j, o: l.i, d: -l.d }])).sort((p, q) => p.v - q.v); for (const s of says) { if (Math.abs(s.d) < 0.2) continue;
      const L = says.filter(q => Math.abs(q.d - s.d) < 0.1), at = L.indexOf(s); let a = at, b = at; while (a > 0 && L[a].v - L[a - 1].v < 13) a--; while (b + 1 < L.length && L[b + 1].v - L[b].v < 13) b++; const A = L[a].v, B = L[b].v; if (B - A > n / 4) continue; // a pass, not the house
      const out = says.filter(q => q.v >= A && q.v <= B && (q.o < A - 6 || q.o > B + 6)), yes = out.filter(q => Math.abs(q.d - s.d) < 0.1), no = out.filter(q => Math.abs(q.d) < 0.12).length; if (yes.length < 5 || yes.length < 3 * no || new Set(yes.map(q => q.v)).size < 3 || new Set(yes.map(q => q.o)).size < 3) continue; if (!best || yes.length - no > best.yes - best.no) best = { a: A, b: B, k, d: yes.map(q => q.d).sort((p, q) => p - q)[yes.length >> 1], yes: yes.length, no }; } }
  return best;
}

// Two frames of one wall, for every pair worth looking at: [{ i, j, k, d }]. maps as js/house.js takes them, depth as its plan S has it; pictures(i) => { grey, w, h } or { rgb or rgba }
export async function pairs(S, maps, inRooms, pictures, { most = 10, log = () => {} } = {}) {
  const walls = stretches(S.house, inRooms), pics = walls.map(() => new Map()), tied = together(maps), links = []; for (const [i, m] of maps.entries()) { const im = await pictures(i), v = { R: m.R, t: m.t, fx: m.fx / m.w, fy: m.fy / m.h, cx: m.cx / m.w, cy: m.cy / m.h, dw: m.w, dh: m.h, depth: m.depth }; walls.forEach((w, k) => { const p = pulled(v, im, S, w); if (p) pics[k].set(i, p); }); }
  let tried = 0; pics.forEach((P, k) => { const V = [...P.keys()], done = new Set(); for (const i of V) { const a = P.get(i), C = V.filter(j => Math.abs(i - j) > 6).map(j => { const q = P.get(j), o = Math.min(a.x0 + a.w, q.x0 + q.w) - Math.max(a.x0, q.x0), r = Math.max(a.dist, q.dist) / Math.min(a.dist, q.dist); return { j, s: o / Math.min(a.w, q.w) - 0.2 * (r - 1) }; }).filter(c => c.s > 0.15).sort((x, y) => y.s - x.s);
      for (const { j } of C.slice(0, most)) { const id = Math.min(i, j) * 1e5 + Math.max(i, j); if (done.has(id)) continue; done.add(id); tried++; const m = matched(a, P.get(j)); if (!m) continue; const d = -m * G; if (Math.abs(d) < 0.2 || !tied.has(id)) links.push({ i, j, k: 2 - walls[k].a, d, wall: k }); } } }); // a at x + m shows what b shows at x
  log(`${links.length} of ${tried} pairs of frames from different passes matched on ${walls.length} walls`); return Object.assign(links, { pics, walls });
}

// Where a point goes when the cameras that see it (their places in was and now) move: the middle of what they'd each do to it
export function carry(p, ids, was, now) {
  const L = ids.map(i => { const m = was[i], q = now[i], c = [0, 1, 2].map(k => m.R[3 * k] * p[0] + m.R[3 * k + 1] * p[1] + m.R[3 * k + 2] * p[2] + m.t[k] - q.t[k]); return [0, 1, 2].map(k => q.R[k] * c[0] + q.R[3 + k] * c[1] + q.R[6 + k] * c[2]); });
  return [0, 1, 2].map(a => L.map(q => q[a]).sort((x, y) => x - y)[L.length >> 1]);
}
// Whether frame v's pictures lie better on the other passes' moved d along way k than as they are: 1 yes, -1 no, 0 can't tell
export function better({ pics, walls }, v, k, d, inside) {
  let up = 0, n = 0; pics.forEach((P, w) => { const p = P.get(v); if (!p || 2 - walls[w].a !== k) return; const A = half(p), X = Math.round(-d / G / 2), least = 0.35 * A.ok.reduce((s, o) => s + o, 0); for (const [j, q] of P) { if (inside(j) || Math.abs(j - v) < 7) continue; const B = half(q), top = x0 => { let c = null; for (let x = x0 - 2; x <= x0 + 2; x++) for (let y = -4; y <= 4; y++) { const [l, m] = like(A, B, x, y); if (m >= Math.max(150, least) && (c === null || l > c)) c = l; } return c; }, a = top(0), b = top(X); if (a === null || b === null || Math.max(a, b) < 0.35) continue; up += b - a; n++; } });
  const least = n < 3 ? 0.25 : 0.12; return !n ? 0 : up / n > least ? 1 : up / n < -least ? -1 : 0; // one alone has to be plain
}

// The whole of it. Returns the cameras' places [{ R, t }], or null where every pass stands where it should
export async function aligned(S, maps, inRooms, pictures, { log = () => {} } = {}) {
  const u = S.house.u, mean = L => { const q = L.filter(v => v != null); return q.length ? q.reduce((a, v) => a + v, 0) / q.length : 0; }; let links = await pairs(S, maps, inRooms, pictures, { log }), to = maps, any = false;
  for (let turn = 0; turn < 8; turn++) { const m = strayed(links, maps.length); if (!m) break; const { k, d } = m; let { a, b } = m; const own = [a, b], inside = i => i >= own[0] - 8 && i <= own[1] + 8, reach = (e, g) => { let at = e; for (let q = e + g; q >= 0 && q < maps.length && Math.abs(q - e) <= 8; q += g) { const t = better(links, q, k, d, inside); if (t < 0) break; if (t > 0) at = q; } return at; }; a = reach(a, -1); b = reach(b, 1); // the frames at its ends that nothing was matched to
    const next = to.map((v, i) => (i < a || i > b ? v : { ...v, t: v.t.map((t, r) => t - d * u * (v.R[3 * r] * S.ax[k][0] + v.R[3 * r + 1] * S.ax[k][1] + v.R[3 * r + 2] * S.ax[k][2])) })), only = new Set(Array.from({ length: b - a + 1 }, (_, i) => a + i)), was = mean(clash(to, u, { only })), now = mean(clash(next, u, { only })), unanimous = m.yes >= 10 && m.no === 0, ok = now <= was + (unanimous ? 0.015 : Math.abs(d) > 0.35 ? 0 : 0.02); // unanimous 10-0+ wall matches tolerate tiny clash noise; other large shifts (>35 cm) still must not increase clash
    log(`frames ${a} to ${b} lie ${Math.round(100 * Math.abs(d))} cm off along a wall by ${m.yes} pairs against ${m.no}; looked through ${(100 * was).toFixed(0)} -> ${(100 * now).toFixed(0)}%: ${ok ? 'moved' : 'left'}`); const on = i => i >= a && i <= b;
    if (ok) { to = next; any = true; links = Object.assign(links.map(l => (l.k === k && on(l.i) !== on(l.j) ? { ...l, d: l.d + (on(l.i) ? -d : d) } : l)), { pics: links.pics, walls: links.walls }); } else links = Object.assign(links.filter(l => l.k !== k || on(l.i) === on(l.j) || Math.abs(l.d) < 0.2), { pics: links.pics, walls: links.walls }); }
  return any ? to.map(({ R, t }) => ({ R, t })) : null;
}
