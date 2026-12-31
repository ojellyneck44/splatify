// Touch up (2026-12-29): a healing brush for splats, like Photoshop's spot healing. What's painted over goes, and the surface is closed
// with whole splats copied from beside it: the splat is drawn as it was seen while painting, the patch of that picture whose surroundings
// match the hole's best is found, and the splats behind it are carried over onto the curve of the surface round the hole, turned to lie on it
// (their view-dependent colour with them) and toned to meet its edge. No AI and no server: nothing is made up, it's all from the scan itself.
// The idea of a surface fitted round the hole and whole splats copied is Splat Repair's Fast Fill (github.com/NicolasDrum/splat-repair,
// Apache-2.0); this is written anew for a browser. Works on splatify's packed .ply and leaves every splat not painted over bit for bit.
import { covariances, blur1, middle, readSplats, renderView } from './mesh.js?v=45';
import { compressPly } from './ply-compress.js?v=4';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
// A x = b, small and square
export function solve(A, b) {
  const n = A.length, M = A.map((r, i) => [...r, ...b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; if (k) for (let j = c; j < M[r].length; j++) M[r][j] -= k * M[c][j]; } }
  return M.map((r, i) => r.slice(n).map(v => v / r[i]));
}

// ── View-dependent colour, turned with its splat ── the bands in the order .ply files keep them
const BANDS = [
  ([x, y, z]) => [-y, z, -x],
  ([x, y, z]) => [1.0925485 * x * y, -1.0925485 * y * z, 0.3153916 * (2 * z * z - x * x - y * y), -1.0925485 * x * z, 0.5462742 * (x * x - y * y)],
  ([x, y, z]) => [-0.5900436 * y * (3 * x * x - y * y), 2.8906114 * x * y * z, -0.4570458 * y * (4 * z * z - x * x - y * y), 0.3731764 * z * (2 * z * z - 3 * x * x - 3 * y * y), -0.4570458 * x * (4 * z * z - x * x - y * y), 1.4453057 * z * (x * x - y * y), -0.5900436 * x * (x * x - 3 * y * y)],
];
const DIRS = Array.from({ length: 48 }, (_, i) => { const z = 1 - (2 * i + 1) / 48, a = i * 2.399963, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; });
export const bandsTurned = (R, bands) => BANDS.slice(0, bands).map(f => { // R: rows of the turn. M so that the turned colour seen along d is the old one seen along d turned back
  const at = DIRS.map(f), was = DIRS.map(d => f([0, 1, 2].map(j => R[0][j] * d[0] + R[1][j] * d[1] + R[2][j] * d[2]))), k = at[0].length, sum = (P, Q) => Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => P.reduce((s, p, n) => s + p[i] * Q[n][j], 0)));
  return solve(sum(at, at), sum(at, was));
});
const unit4 = q => { const l = Math.hypot(...q); return l < 1e-6 ? [0, 1, 0, 0] : q.map(v => v / l); };
const quatOf = R => { const t = R[0][0] + R[1][1] + R[2][2]; let q;
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [s / 4, (R[2][1] - R[1][2]) / s, (R[0][2] - R[2][0]) / s, (R[1][0] - R[0][1]) / s]; } else { const i = R[0][0] > R[1][1] ? (R[0][0] > R[2][2] ? 0 : 2) : R[1][1] > R[2][2] ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = 2 * Math.sqrt(Math.max(1e-12, 1 + R[i][i] - R[j][j] - R[k][k])); q = [(R[k][j] - R[j][k]) / s, 0, 0, 0]; q[1 + i] = s / 4; q[1 + j] = (R[j][i] + R[i][j]) / s; q[1 + k] = (R[k][i] + R[i][k]) / s; }
  return q; };
const times = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];

// Known pixels carried smoothly into the holes: each hole the mean of its neighbours, from coarse guesses to settled (js: X in place, k values a pixel)
function spread(X, k, w, h, hole, known) {
  const at = [], m = new Float64Array(k); let c = 0; for (let i = 0; i < w * h; i++) { if (hole[i]) at.push(i); else if (known[i]) { c++; for (let a = 0; a < k; a++) m[a] += X[k * i + a]; } }
  const has = i => hole[i] || known[i]; for (const i of at) for (let a = 0; a < k; a++) X[k * i + a] = m[a] / (c || 1);
  for (let t = 0; t < 400; t++) for (const i of at) { const x = i % w, y = (i / w) | 0; for (let a = 0; a < k; a++) { let q = 0, n = 0; if (x && has(i - 1)) { q += X[k * (i - 1) + a]; n++; } if (x < w - 1 && has(i + 1)) { q += X[k * (i + 1) + a]; n++; } if (y && has(i - w)) { q += X[k * (i - w) + a]; n++; } if (y < h - 1 && has(i + w)) { q += X[k * (i + w) + a]; n++; } if (n) X[k * i + a] += 1.7 * (q / n - X[k * i + a]); } }
}
// Depth without its specks: the middle one of the 25 round each pixel
function calm(z, w, h) { const o = z.slice(), a = new Float32Array(25); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let c = 0; for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) { const v = z[j * w + i]; if (v > 0 && v < Infinity) a[c++] = v; } o[y * w + x] = c > 12 ? middle(a, c) : 0; } return o; }
const BR = 11; // the brush is this many pixels in the picture it works on

// ── A splat being touched up ──
export function openSplat(buf) {
  const S0 = readSplats(buf), head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 16))), end = head.indexOf('end_header\n') + 11, chunks = +(head.match(/element chunk (\d+)/)?.[1] || 0), n0 = S0.n, K = (head.slice(0, end).match(/property uchar f_rest_/g) || []).length;
  if (!chunks) throw new Error('This splat is in an older format that can’t be touched up.');
  const vertsAt = end + chunks * 72, shAt = vertsAt + n0 * 16, sh0 = new Uint8Array(buf, shAt, n0 * K), KC = K / 3, bands = KC >= 15 ? 3 : KC >= 8 ? 2 : KC >= 3 ? 1 : 0;
  let S = S0, cap = n0, sh = null, gone = new Uint8Array(n0); const undo = [], healed = [];
  const room = more => { if (S.n + more <= cap) return; const old = S, from = cap; cap = S.n + more + 20000; const grow = (a, k) => { const b = new Float32Array(cap * k); b.set(a.subarray(0, old.n * k)); return b; }; S = { n: old.n, pos: grow(old.pos, 3), scale: grow(old.scale, 3), rot: grow(old.rot, 4), rgb: grow(old.rgb, 3), alpha: grow(old.alpha, 1) }; const g = new Uint8Array(cap); g.set(gone.subarray(0, from)); gone = g; const s = new Uint8Array((cap - n0) * K); if (sh) s.set(sh); sh = s; };
  const rest = i => (i < n0 ? sh0.subarray(i * K, i * K + K) : sh.subarray((i - n0) * K, (i - n0) * K + K));

  // Where a line from the eye meets the splat: where half its light is stopped
  function pick(o, d, near = 0) {
    const hit = [];
    for (let i = 0; i < S.n; i++) {
      if (gone[i] || S.alpha[i] < 0.08) continue; const x = S.pos[3 * i] - o[0], y = S.pos[3 * i + 1] - o[1], z = S.pos[3 * i + 2] - o[2], t = x * d[0] + y * d[1] + z * d[2]; if (t < near) continue;
      const a = S.scale[3 * i], b = S.scale[3 * i + 1], c = S.scale[3 * i + 2], s = a + b + c - Math.min(a, b, c) - Math.max(a, b, c), e = x * x + y * y + z * z - t * t; if (e < 6 * s * s) hit.push([t, S.alpha[i] * Math.exp(-0.5 * e / (s * s))]);
    }
    hit.sort((p, q) => p[0] - q[0]); let T = 1; for (const [t, a] of hit) { T *= 1 - a; if (T < 0.5) return d.map((v, k) => o[k] + v * t); } return null;
  }

  // dabs: [x, y, z] on the surface, all r wide; eye: where they were painted from; erase: take away and close nothing
  function stroke(dabs, r, eye, erase = false) {
    const step = { n: S.n, gone: [], healed: healed.length }, open = [];
    const lo = [0, 1, 2].map(a => Math.min(...dabs.map(d => d[a])) - r), hi = [0, 1, 2].map(a => Math.max(...dabs.map(d => d[a])) + r);
    for (let i = 0; i < S.n; i++) { if (gone[i]) continue; const x = S.pos[3 * i], y = S.pos[3 * i + 1], z = S.pos[3 * i + 2]; if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) continue; if (dabs.some(d => (x - d[0]) ** 2 + (y - d[1]) ** 2 + (z - d[2]) ** 2 < r * r)) open.push(i); }
    if (!open.length) return { changed: 0 };
    const news = erase ? [] : patch(dabs, r, eye, new Set(open)); if (!news) return { changed: 0, why: 'Nothing clean enough beside it to copy. Try a smaller brush.' };
    for (const i of open) { gone[i] = 1; step.gone.push(i); }
    room(news.length);
    for (const q of news) { const j = S.n++, to = rest(j); S.pos.set(q.p, 3 * j); S.scale.set(q.s, 3 * j); S.rgb.set(q.rgb, 3 * j); S.rot.set(q.q, 4 * j); S.alpha[j] = q.alpha; if (q.i < 0) { to.fill(128); continue; }
      const was = rest(q.i); for (let c = 0; c < 3; c++) { let at = c * KC; for (const m of q.M) { for (let x = 0; x < m.length; x++) { let e = 0; for (let y = 0; y < m.length; y++) e += m[x][y] * (was[at + y] - 127.5); to[at + x] = Math.max(0, Math.min(255, Math.round(e + 127.5))); } at += m.length; } } }
    for (const d of dabs) healed.push([...d, r].map(v => +v.toPrecision(5))); undo.push(step); return { changed: open.length, added: news.length };
  }
  // The splats that close a stroke: { i: copied from (-1: none), p, s, q, rgb, alpha, M (its view-dependent colour's turn) }, or null
  function patch(dabs, r, eye, open) {
    const mid = [0, 1, 2].map(a => dabs.reduce((s, d) => s + d[a], 0) / dabs.length), Z = unit([0, 1, 2].map(a => mid[a] - eye[a])), X = unit(cross(Math.abs(Z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], Z)), Y = cross(Z, X), far = Math.hypot(...mid.map((v, a) => v - eye[a]));
    const f = BR * far / r, to = p => { const d = [0, 1, 2].map(a => p[a] - eye[a]), z = dot(d, Z); return [f * dot(d, X) / z, f * dot(d, Y) / z, z]; }, D = dabs.map(to);
    const more = 5 * BR, x0 = Math.floor(Math.min(...D.map(d => d[0])) - more), y0 = Math.floor(Math.min(...D.map(d => d[1])) - more), w = Math.ceil(Math.max(...D.map(d => d[0])) + more) - x0, h = Math.ceil(Math.max(...D.map(d => d[1])) + more) - y0;
    // only what's about as near as the stroke: what is far in front of it hides it from here, and was looked past
    const cam = { R: [...X, ...Y, ...Z], t: [X, Y, Z].map(v => -dot(v, eye)), w, h, f, fy: f, fx: f, cx: -x0, cy: -y0 }, ids = [], front = Math.min(...D.map(d => d[2])) - 4 * r, back = Math.max(...D.map(d => d[2])) + 8 * r;
    for (let i = 0; i < S.n; i++) { if (gone[i] || S.alpha[i] < 0.02) continue; const z = (S.pos[3 * i] - eye[0]) * Z[0] + (S.pos[3 * i + 1] - eye[1]) * Z[1] + (S.pos[3 * i + 2] - eye[2]) * Z[2]; if (z < front || z > back) continue; const u = f * ((S.pos[3 * i] - eye[0]) * X[0] + (S.pos[3 * i + 1] - eye[1]) * X[1] + (S.pos[3 * i + 2] - eye[2]) * X[2]) / z - x0, v = f * ((S.pos[3 * i] - eye[0]) * Y[0] + (S.pos[3 * i + 1] - eye[1]) * Y[1] + (S.pos[3 * i + 2] - eye[2]) * Y[2]) / z - y0, m = 3 * f * Math.max(S.scale[3 * i], S.scale[3 * i + 1], S.scale[3 * i + 2]) / z; if (u > -m && v > -m && u < w + m && v < h + m) ids.push(i); }
    const pic = renderView(S, ids, covariances(S, ids), cam, w, { maxRad: 4 * BR }), n = w * h, px = r / BR; if (pic.w !== w || pic.h !== h) throw new Error('drawn at another size');
    pic.depth = calm(pic.depth, w, h);
    const near = new Float32Array(n), who = new Int16Array(n).fill(-1); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let b = 1e9; D.forEach((d, k) => { const e = Math.hypot(x + 0.5 + x0 - d[0], y + 0.5 + y0 - d[1]); if (e < b) { b = e; who[i] = k; } }); near[i] = b; }
    const there = Uint8Array.from({ length: n }, (_, i) => { const z = pic.depth[i]; return z > 0 && z < Infinity ? 1 : 0; }), hole = Uint8Array.from({ length: n }, (_, i) => (near[i] < BR + 1 && there[i] && Math.abs(pic.depth[i] - D[who[i]][2]) < 2.5 * r ? 1 : 0));
    // the surface round it: joined to the hole without a leap in depth
    const same = new Uint8Array(n), line = []; for (let i = 0; i < n; i++) if (hole[i]) line.push(i);
    const steep = 5 * px; for (let k = 0; k < line.length; k++) { const i = line[k], x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) { if (j < 0 || j >= n || same[j] || hole[j] || !there[j] || Math.abs(pic.depth[j] - pic.depth[i]) > steep) continue; same[j] = 1; line.push(j); } }
    // its shape under the hole: a gentle curve through what's round it, and what that leaves over carried in from the edge
    const shape = todo => {
      const z = new Float32Array(n), A = Array.from({ length: 6 }, () => new Array(6).fill(0)), b = Array.from({ length: 6 }, () => [0]), cx = w / 2, cy = h / 2, T = i => { const u = ((i % w) - cx) / BR, v = (((i / w) | 0) - cy) / BR; return [1, u, v, u * u, u * v, v * v]; }; let c = 0;
      const ring = new Uint8Array(n); for (let i = 0; i < n; i++) if (same[i] && !hole[i] && near[i] < 2.6 * BR) { ring[i] = 1; c++; const t = T(i); for (let a = 0; a < 6; a++) { b[a][0] += t[a] * pic.depth[i]; for (let e = 0; e < 6; e++) A[a][e] += t[a] * t[e]; } }
      if (c < 40) return null; for (let a = 0; a < 6; a++) A[a][a] += (a < 3 ? 1e-6 : 0.02) * c; const q = solve(A, b); if (!q) return null; const fit = i => T(i).reduce((s, t, a) => s + t * q[a][0], 0);
      for (let i = 0; i < n; i++) z[i] = same[i] ? pic.depth[i] - fit(i) : 0; spread(z, 1, w, h, todo, ring); for (let i = 0; i < n; i++) z[i] = same[i] || todo[i] ? z[i] + fit(i) : 0; return z;
    };
    const depth = shape(hole); if (!depth) return null;
    // evened over about half a brush: the lie of the surface without its relief
    const flat = (() => { let a = depth, on = i => same[i] || hole[i]; for (let t = 0; t < 14; t++) { const b = a.slice(); for (let i = 0; i < n; i++) { if (!on(i)) continue; const x = i % w; let q = a[i], c = 1; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && on(j)) { q += a[j]; c++; } b[i] = q / c; } a = b; } return a; })();
    // what a plain fill would be: the colours round the hole carried across it. What's copied shouldn't stray far from that: beside a cheek is a mouth
    const rimOf = k => Uint8Array.from({ length: n }, (_, i) => (same[i] && !hole[i] && near[i] < BR + 4 && (k < 0 || side[i] === k) ? 1 : 0)), plain = pic.rgb.slice(); let side = null; spread(plain, 3, w, h, hole, rimOf(-1));
    // Where no patch fits a rim of two things (hair, and the forehead under a gap in it), the line between them is carried on across the hole and each
    // side closed from its own kind: averaged over both, the owner's hair came out pale and blurred (2026-12-29)
    const twoSides = () => {
      if (side) return false; side = new Int8Array(n).fill(-1); const rim = [], at = i => [pic.rgb[3 * i], pic.rgb[3 * i + 1], pic.rgb[3 * i + 2]], d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), light = i => pic.rgb[3 * i] + pic.rgb[3 * i + 1] + pic.rgb[3 * i + 2]; for (let i = 0; i < n; i++) if (same[i] && !hole[i] && near[i] < 1.7 * BR) rim.push(i); if (rim.length < 80) return false;
      rim.sort((a, b) => light(a) - light(b)); let c = [at(rim[rim.length >> 3]), at(rim[rim.length - 1 - (rim.length >> 3)])], g; for (let t = 0; t < 8; t++) { g = [[], []]; for (const i of rim) g[d(at(i), c[0]) <= d(at(i), c[1]) ? 0 : 1].push(i); if (g[0].length < 40 || g[1].length < 40) return false; c = g.map(l => [0, 1, 2].map(a => l.reduce((q, i) => q + pic.rgb[3 * i + a], 0) / l.length)); }
      const apart = d(c[0], c[1]), loose = g.reduce((q, l, k) => q + l.reduce((e, i) => e + d(at(i), c[k]), 0), 0) / rim.length; if (apart < 0.15 || apart < 2.5 * loose) return false;
      const lean = new Float32Array(n), known = rimOf(-1); g.forEach((l, k) => { for (const i of l) { side[i] = k; lean[i] = k; } }); spread(lean, 1, w, h, hole, known); for (let i = 0; i < n; i++) if (hole[i]) side[i] = lean[i] > 0.5 ? 1 : 0;
      for (const k of [0, 1]) { const q = pic.rgb.slice(); spread(q, 3, w, h, hole, rimOf(k)); for (let i = 0; i < n; i++) if (hole[i] && side[i] === k) for (let a = 0; a < 3; a++) plain[3 * i + a] = q[3 * i + a]; } return true;
    };
    const softened = k => [0, 1, 2].map(a => { const v = new Float32Array(n), m = new Float32Array(n); for (let i = 0; i < n; i++) if (same[i] && !hole[i] && (k < 0 || side[i] === k)) { v[i] = pic.rgb[3 * i + a]; m[i] = 1; } const p = blur1(v, w, h, 9), q = blur1(m, w, h, 9); return p.map((x, i) => x / (q[i] || 1)); });
    const out = [], want = new Float32Array(3 * n), ok = i => same[i] && !hole[i];
    const close = (part, k = -1) => { // part: the dabs closed from one place; more than one place where no single one fits. k: only that side
      const mask = [], edge = []; for (let i = 0; i < n; i++) { const at = part.includes(who[i]) && (k < 0 || side[i] === k); if (at && hole[i]) mask.push(i); else if (at && ok(i) && near[i] < 1.7 * BR) edge.push(i); }
      if (!mask.length) return true; let best = null;
      if (edge.length >= 20) for (let dy = -4 * BR; dy <= 4 * BR; dy += 2) for (let dx = -4 * BR; dx <= 4 * BR; dx += 2) {
        if (Math.hypot(dx, dy) < 1.2 * BR) continue; const o = dy * w + dx, fine = i => { const x = (i % w) + dx, y = ((i / w) | 0) + dy; return x >= 0 && y >= 0 && x < w && y < h && ok(i + o); };
        let c = 0, bad = 0; for (let k = 0; k < mask.length; k += 3) if (!fine(mask[k]) && ++bad > 0.02 * mask.length) break; if (bad > 0.02 * mask.length) continue; // 6% of it at most
        let m = [0, 0, 0], e = 0, rough = 0; for (let k = 0; k < edge.length; k += 2) { const i = edge[k]; if (!fine(i)) continue; c++; for (let a = 0; a < 3; a++) m[a] += pic.rgb[3 * i + a] - pic.rgb[3 * (i + o) + a]; } if (c < 0.3 * edge.length) continue; m = m.map(v => v / c);
        for (let k = 0; k < edge.length; k += 2) { const i = edge[k]; if (!fine(i)) continue; for (let a = 0; a < 3; a++) e += (pic.rgb[3 * i + a] - pic.rgb[3 * (i + o) + a] - m[a]) ** 2; rough += 0.2 * (((pic.depth[i] - flat[i]) - (pic.depth[i + o] - flat[i + o])) / r) ** 2; }
        let g = 0, gc = 0; for (let k = 0; k < mask.length; k += 5) { const i = mask[k]; if (!fine(i)) continue; gc++; for (let a = 0; a < 3; a++) g += (pic.rgb[3 * (i + o) + a] + m[a] - plain[3 * i + a]) ** 2; }
        const fit = e / c + 0.7 * g / gc; e = (e + rough) / c + 0.6 * dot(m, m) + 0.7 * g / gc + 2e-5 * Math.hypot(dx, dy) / BR; if (!best || e < best.e) best = { e, o, dx, dy, fit, rough: rough / c };
      }
      if (!best && part.length > 1 && edge.length >= 20) { const m = part.length >> 1, a = close(part.slice(0, m), k), b = close(part.slice(m), k); return a && b; }
      if (edge.length < 20) return false;
      // A copy can't match closer than it's uneven there, strands of hair and all: the middle of the rim's, or the sideburn at a cheek's edge let a dark patch
      // onto the cheek. A difference in tone doesn't count, as it's made up for below
      const soft = softened(k), middling = f => { const v = edge.map(f).sort((a, b) => a - b); return 1.8 * v[v.length >> 1]; }, grain = middling(i => [0, 1, 2].reduce((e, a) => e + (pic.rgb[3 * i + a] - soft[a][i]) ** 2, 0)), relief = middling(i => 0.2 * ((pic.depth[i] - flat[i]) / r) ** 2);
      const copied = best && best.fit < (k < 0 ? 3 : 4) * grain + 4e-4 && best.rough < 3 * relief + 1e-3; if (!copied && k < 0 && twoSides()) { const a = close(part, 0), b = close(part, 1); return a || b; }
      if (!copied) best = { o: 0, dx: 0, dy: 0 }; // nothing like it nearby: filled plainly
      // tone: the step between the two at the edge, carried smoothly across
      const { o, dx, dy } = best, tone = new Float32Array(3 * n), known = new Uint8Array(n), todo = new Uint8Array(n); for (const i of mask) todo[i] = 1; for (const i of edge) { const x = (i % w) + dx, y = ((i / w) | 0) + dy; if (near[i] < BR + 5 && x >= 0 && y >= 0 && x < w && y < h && ok(i + o)) { known[i] = 1; if (copied) for (let a = 0; a < 3; a++) tone[3 * i + a] = pic.rgb[3 * i + a] - pic.rgb[3 * (i + o) + a]; } }
      spread(tone, 3, w, h, todo, known);
      if (!copied) for (const i of mask) for (let a = 0; a < 3; a++) want[3 * i + a] = plain[3 * i + a]; else for (const i of mask) { const j = ok(i + o) ? i + o : -1; for (let a = 0; a < 3; a++) want[3 * i + a] = j < 0 ? -1 : pic.rgb[3 * j + a] + tone[3 * i + a]; }
      const lie = i => { const x = i % w, y = (i / w) | 0, z = flat, on = j => j >= 0 && j < n && (same[j] || hole[j]), g = (a, b) => (on(a) && on(b) ? z[b] - z[a] : 0) / 2 / px, a = x > 1 && x < w - 2 ? g(i - 2, i + 2) / 2 : 0, b = g(i - 2 * w, i + 2 * w) / 2; const s = Math.min(1, 1.5 / (Math.hypot(a, b) || 1)); return unit([s * a, s * b, -1]); }; // which way it faces, in the picture's axes
      const world = v => [0, 1, 2].map(a => v[0] * X[a] + v[1] * Y[a] + v[2] * Z[a]), turns = new Map();
      if (copied) for (const i of ids) {
        const d = [0, 1, 2].map(a => S.pos[3 * i + a] - eye[a]), z = dot(d, Z), u = f * dot(d, X) / z - x0, v = f * dot(d, Y) / z - y0, x = Math.floor(u - dx), y = Math.floor(v - dy); if (x < 0 || y < 0 || x >= w || y >= h) continue; const j = y * w + x; if (!todo[j]) continue;
        const hi = z - pic.depth[j + o]; if (hi < -0.7 * r || hi > 0.7 * r || Math.max(S.scale[3 * i], S.scale[3 * i + 1], S.scale[3 * i + 2]) > 1.2 * r) continue;
        const z2 = flat[j] + (z - flat[j + o]), a = (u - dx + x0) / f * z2, b = (v - dy + y0) / f * z2, p = [0, 1, 2].map(k => eye[k] + a * X[k] + b * Y[k] + z2 * Z[k]);
        const key = (x >> 2) + 1000 * (y >> 2); let q = turns.get(key); if (!q) { const from = world(lie(j + o)), to = world(lie(j)), c = cross(from, to), g = dot(from, to), k = 1 / (1 + g), R = [[g + k * c[0] * c[0], k * c[0] * c[1] - c[2], k * c[0] * c[2] + c[1]], [k * c[0] * c[1] + c[2], g + k * c[1] * c[1], k * c[1] * c[2] - c[0]], [k * c[0] * c[2] - c[1], k * c[1] * c[2] + c[0], g + k * c[2] * c[2]]]; turns.set(key, q = { q: quatOf(R), M: bandsTurned(R, bands) }); }
        out.push({ i, j, p, s: [0, 1, 2].map(a => S.scale[3 * i + a] * z2 / z), rgb: [0, 1, 2].map(a => S.rgb[3 * i + a] + tone[3 * j + a]), alpha: S.alpha[i], q: times(q.q, S.rot.subarray(4 * i, 4 * i + 4)), M: q.M });
      }
      // and a layer of discs just under them, so that nothing shines through where what was copied is thin
      for (const j of mask) { const x = j % w, y = (j / w) | 0; if (x % 3 || (y + (x / 3) % 2) % 3 || want[3 * j] < 0) continue; const N = world(lie(j)), z = copied ? flat[j] + 0.1 * r : depth[j], a = (x + 0.5 + x0) / f * z, b = (y + 0.5 + y0) / f * z, q = unit4([1 + N[2], -N[1], N[0], 0]); out.push({ i: -1, j, p: [0, 1, 2].map(k => eye[k] + a * X[k] + b * Y[k] + z * Z[k]), s: [2.2 * px, 2.2 * px, 0.2 * px], rgb: [0, 1, 2].map(a => want[3 * j + a]), alpha: 0.9, q }); }
      return true;
    };
    if (!close(dabs.map((_, k) => k)) || !out.length) return null;
    // drawn again with them in place, and their colours moved by what is still off
    const left = ids.filter(i => !open.has(i)), m = left.length + out.length, Q = { pos: new Float32Array(3 * m), scale: new Float32Array(3 * m), rot: new Float32Array(4 * m), rgb: new Float32Array(3 * m), alpha: new Float32Array(m) }, all = Array.from({ length: m }, (_, k) => k);
    left.forEach((i, k) => { for (let a = 0; a < 3; a++) { Q.pos[3 * k + a] = S.pos[3 * i + a]; Q.scale[3 * k + a] = S.scale[3 * i + a]; Q.rgb[3 * k + a] = S.rgb[3 * i + a]; } for (let a = 0; a < 4; a++) Q.rot[4 * k + a] = S.rot[4 * i + a]; Q.alpha[k] = S.alpha[i]; });
    out.forEach((q, e) => { const k = left.length + e; Q.pos.set(q.p, 3 * k); Q.scale.set(q.s, 3 * k); Q.rot.set(q.q, 4 * k); Q.alpha[k] = q.alpha; });
    const cov = covariances(Q, all); for (const q of out) q.own = q.rgb.slice(); // no further than 0.12 from its own: more only looks right from here
    for (let t = 0; t < 4; t++) {
      out.forEach((q, e) => Q.rgb.set(q.rgb, 3 * (left.length + e))); const now = renderView(Q, all, cov, cam, w, { maxRad: 4 * BR }), off = [0, 1, 2].map(a => blur1(Float32Array.from({ length: n }, (_, i) => (hole[i] && want[3 * i] >= 0 ? want[3 * i + a] - now.rgb[3 * i + a] : 0)), w, h, 1.5));
      for (const q of out) for (let a = 0; a < 3; a++) q.rgb[a] = Math.max(-0.05, q.own[a] - 0.12, Math.min(1.05, q.own[a] + 0.12, q.rgb[a] + 0.9 * off[a][q.j]));
    }
    return out;
  }
  function back() { const s = undo.pop(); if (!s) return false; for (const i of s.gone) gone[i] = 0; gone.fill(0, s.n, S.n); S.n = s.n; healed.length = s.healed; return true; }

  // The file again: what was there as it was, painted-over splats fully clear, new ones in chunks of their own at the end
  function save() {
    const extra = []; for (let i = n0; i < S.n; i++) if (!gone[i]) extra.push(i);
    const props = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', ...Array.from({ length: K }, (_, i) => `f_rest_${i}`), 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'], P = props.length, data = new Float32Array(extra.length * P);
    extra.forEach((i, k) => { const b = k * P, a = Math.min(0.998, Math.max(0.002, S.alpha[i])), f = rest(i); data.set(S.pos.subarray(3 * i, 3 * i + 3), b); for (let c = 0; c < 3; c++) { data[b + 3 + c] = (S.rgb[3 * i + c] - 0.5) / 0.28209479177387814; data[b + 7 + K + c] = Math.log(S.scale[3 * i + c]); } for (let c = 0; c < K; c++) data[b + 6 + c] = (f[c] / 255 - 0.5) * 8; data[b + 6 + K] = Math.log(a / (1 - a)); data.set(S.rot.subarray(4 * i, 4 * i + 4), b + 10 + K); });
    const more = extra.length ? compressPly({ n: extra.length, props, data }) : null, add = more?.n || 0, pad = add ? chunks * 256 - n0 : 0, n = n0 + pad + add;
    const v = new Uint32Array(buf.slice(vertsAt, shAt)); for (let i = 0; i < n0; i++) if (gone[i]) v[4 * i + 3] = (v[4 * i + 3] & 0xffffff00) >>> 0;
    const text = head.slice(0, end).replace(/element chunk \d+/, `element chunk ${chunks + (more?.chunks || 0)}`).replace(/element vertex \d+/, `element vertex ${n}`).replace(/element sh \d+/, `element sh ${n}`);
    return new Blob([text, new Uint8Array(buf, end, chunks * 72), ...(more ? [more.parts[1]] : []), v, new Uint8Array(pad * 16), ...(more ? [more.parts[2]] : []), ...(K ? [sh0, new Uint8Array(pad * K), ...(more ? [more.parts[3]] : [])] : [])], { type: 'application/octet-stream' });
  }
  return { pick, stroke, undo: back, save, get steps() { return undo.length; }, get healed() { return healed; }, get splats() { return S; }, gone: i => !!gone[i] };
}
