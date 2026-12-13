// Lines a splat's cameras up with the made-up room's true ones (roomtest.mjs), though which frame each was isn't saved.
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
export const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
export const mat = p => { const z = p.fwd, x = unit(cross(z, [0, 1, 0])), y = cross(z, x); return [...x, ...y, ...z]; }; // world to camera, x right, y down, z forward
export const mul = (Q, v) => [0, 1, 2].map(i => Q[3 * i] * v[0] + Q[3 * i + 1] * v[1] + Q[3 * i + 2] * v[2]);
const orth = M => { for (let k = 0; k < 40; k++) { const a = M.slice(0, 3), b = M.slice(3, 6), c = M.slice(6), d = dot(a, cross(b, c)), I = [...cross(b, c), ...cross(c, a), ...cross(a, b)].map(v => v / d); M = M.map((v, i) => (v + I[i]) / 2); } return M; };
// truth -> splat: the turn from the cameras' own headings, then scale and shift by least squares
function align(S, G) {
  const M = Array(9).fill(0); S.forEach((s, k) => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let r = 0; r < 3; r++) M[3 * i + j] += s.R[3 * r + i] * G[k].R[3 * r + j]; });
  const Q = orth(M.map(v => v / S.length)), mean = a => [0, 1, 2].map(i => a.reduce((x, p) => x + p[i], 0) / a.length), g = G.map(x => mul(Q, x.C)), mg = mean(g), ms = mean(S.map(x => x.C)); let a = 0, b = 0;
  S.forEach((s, i) => { const u = sub(g[i], mg); a += dot(u, sub(s.C, ms)); b += dot(u, u); }); const k = a / b; return { Q, k, t: sub(ms, mg.map(v => v * k)) };
}
export const angle = (A, B) => Math.acos(Math.max(-1, Math.min(1, (A.reduce((x, v, i) => x + v * B[i], 0) - 1) / 2))) * 180 / Math.PI;

// S: the splat's cameras [{ R, C }], G: the true ones. Returns { A (truth -> splat: turn Q, scale k, shift t), pick (each
// camera's true frame), where (a camera in the true room) }.
export function lineUp(S, G) {
  // which true frame each camera was isn't saved: start from their order, then each takes the true pose nearest its own
  let pick = S.map((_, k) => Math.round(k * (G.length - 1) / (S.length - 1))), A, best = null;
  const where = s => { const inv = sub(s.C, A.t).map(x => x / A.k), C = [0, 1, 2].map(i => A.Q[i] * inv[0] + A.Q[3 + i] * inv[1] + A.Q[6 + i] * inv[2]), R = [0, 1, 2].flatMap(r => [0, 1, 2].map(c => s.R[3 * r] * A.Q[c] + s.R[3 * r + 1] * A.Q[3 + c] + s.R[3 * r + 2] * A.Q[6 + c])); return { C, R }; };
  // the path is nearly a circle, so that can settle a few degrees round from the truth: from many starts, the best fit wins
  const first = pick, fit = p => { for (let it = 0; it < 25; it++) { A = align(S, p.map(i => G[i])); let cost = 0; p = S.map(s => { const w = where(s); let b = 0, e = 1e9; G.forEach((g, i) => { const d = Math.hypot(...sub(g.C, w.C)) + angle(g.R, w.R) / 30; if (d < e) { e = d; b = i; } }); cost += Math.min(e, 0.5); return b; }); best = !best || cost < best.cost ? { cost, pick: p } : best; } };
  for (let o = -120; o <= 120; o += 12) fit(first.map(i => Math.max(0, Math.min(G.length - 1, i + o)))); pick = best.pick;
A = align(S, pick.map(i => G[i]));
  // a camera or two can be placed wrong, and pulled the whole fit 2 cm off in the second room: those left out, fitted again
  for (let r = 0; r < 4; r++) { const e = S.map((s, i) => Math.hypot(...sub(G[pick[i]].C, where(s).C))), m = med(e), ok = S.map((_, i) => i).filter(i => e[i] <= 3 * m + 1e-4); if (ok.length < 8) break; A = align(ok.map(i => S[i]), ok.map(i => G[pick[i]])); pick = S.map(s => { const w = where(s); let b = 0, d0 = 1e9; G.forEach((g, i) => { const d = Math.hypot(...sub(g.C, w.C)) + angle(g.R, w.R) / 30; if (d < d0) { d0 = d; b = i; } }); return b; }); }
  return { A, pick, where };
}
