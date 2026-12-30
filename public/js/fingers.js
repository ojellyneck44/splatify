// Hands with fingers (2026-12-29, the owner's hands on his knees: "make sure they're not just a texture applied to my leg"). A splat holds a hand
// that lies on something as one flat mitt, but the photos show dark between the fingers. There the surface goes in, and each finger is rounded.
// Only where such gaps are seen: a bare arm, a fist or a hand in a pocket stays as it is.
// shortcut: told by colour, so a hand on something skin-coloured keeps its mitt.
import { finer, normalsOf, depths } from './hair.js?v=23';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mid = A => A.sort((a, b) => a - b)[A.length >> 1];

// mesh: with its face found (mesh.face, mesh.faceW). bodies: the body photos' cameras, each with rgba, its picture at the camera's own w x h.
// tall: the print's height in mm when it's for one (the gaps are made wide enough to print). Returns the mesh, or a new one with
// mesh.fingers, its points before the gaps went in (mesh.was), how much each is skin (mesh.flesh) and hand(x, y, z) => the photos that hand was read from, best first (texture.js).
// apart from the rest: what the painter asks later must not keep all this step worked with (300 MB, photos too: the owner's iPhone ran out, 2026-12-30)
const keyOf = cell => (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
const nearestHand = (spots, cell, P0) => { const key = keyOf(cell); return (x, y, z) => { let d = cell * cell, r = -1; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const l = spots.get(key(x + a * cell, y + b * cell, z + c * cell)); if (l) for (let k = 0; k < l.length; k += 2) { const i = l[k], e = (P0[3 * i] - x) ** 2 + (P0[3 * i + 1] - y) ** 2 + (P0[3 * i + 2] - z) ** 2; if (e < d) { d = e; r = l[k + 1]; } } } return r; }; };
const photosOf = (of, from) => (x, y, z) => from.get(of(x, y, z));
export function fingersOnto(mesh, bodies, { deep = 7, tall = 0, log = () => {} } = {}) {
  const F = mesh.face; if (!F || !mesh.faceW || !(bodies?.length >= 4)) return mesh; const mm = F.size / 200; if (tall) deep *= clamp(1750 / tall / 14, 1, 1.4);
  // each point's colour in every photo that sees it: [photo, how squarely, r, g, b]
  const seenBy = (m, ok) => { const { positions: P, indices: T } = m, n = P.length / 3, N = normalsOf(P, T), out = Array.from({ length: n }, () => null);
    bodies.forEach((V, k) => { const { R, t, f } = V, fy = V.fy ?? f, z = depths(P, T, V, V.w, V.h), eye = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2]));
      for (let i = 0; i < n; i++) { if (!ok(i)) continue; const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2], q = R[6] * X + R[7] * Y + R[8] * Z + t[2], x = Math.round(f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q + V.cx - 0.5), y = Math.round(fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q + V.cy - 0.5); if (!(q > 0 && x > 0 && y > 0 && x < V.w - 1 && y < V.h - 1) || q > z[y * V.w + x] + 6 * mm) continue;
        const v = [eye[0] - X, eye[1] - Y, eye[2] - Z], cs = (v[0] * N[3 * i] + v[1] * N[3 * i + 1] + v[2] * N[3 * i + 2]) / Math.hypot(...v); if (cs < 0.25) continue; const o = 4 * (y * V.w + x); (out[i] ??= []).push([k, cs * f / q, V.rgba[o], V.rgba[o + 1], V.rgba[o + 2]]); } }); return out; };
  const best = l => { if (!l) return null; let b = l[0]; for (const c of l) if (c[1] > b[1]) b = c; return b; }, lum = c => 0.3 * c[2] + 0.6 * c[3] + 0.1 * c[4];
  const near = seenBy(mesh, () => true), n0 = near.length, P0 = mesh.positions, cheeks = []; for (let i = 0; i < n0; i++) if (mesh.faceW[i] > 0.8) { const c = best(near[i]); if (c) cheeks.push(c); }
  if (cheeks.length < 30) return mesh; const ref = [2, 3, 4].map(a => mid(cheeks.map(c => c[a])));
  const tint = c => Math.hypot(Math.log((c[2] + 8) / (c[3] + 8)) - Math.log((ref[0] + 8) / (ref[1] + 8)), Math.log((c[4] + 8) / (c[3] + 8)) - Math.log((ref[2] + 8) / (ref[1] + 8))), bright = lum([0, 0, ...ref]), skinny = c => tint(c) < 0.22 && lum(c) > 0.4 * bright;
  // pieces of skin away from the head, the size of a hand
  const up = Int32Array.from({ length: n0 }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, on = Uint8Array.from({ length: n0 }, (_, i) => { const c = near[i] && best(near[i]); return c && skinny(c) && Math.hypot(P0[3 * i] - F.centre[0], P0[3 * i + 1] - F.centre[1], P0[3 * i + 2] - F.centre[2]) > 1.3 * F.size ? 1 : 0; }), T0 = mesh.indices, area = new Map();
  for (let f = 0; f < T0.length; f += 3) for (let j = 0; j < 3; j++) { const a = T0[f + j], b = T0[f + (j + 1) % 3]; if (on[a] && on[b]) up[root(a)] = root(b); }
  for (let f = 0; f < T0.length; f += 3) { const [a, b, c] = [T0[f], T0[f + 1], T0[f + 2]]; if (!(on[a] && on[b] && on[c])) continue; const e = [0, 1, 2].map(k => P0[3 * b + k] - P0[3 * a + k]), g = [0, 1, 2].map(k => P0[3 * c + k] - P0[3 * a + k]), r = root(a); area.set(r, (area.get(r) || 0) + Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) / 2 / (100 * mm * mm)); }
  const hands = [...area].filter(([, a]) => a > 35 && a < 900).map(([r]) => r); if (!hands.length) return mesh;
  // within 3 cm of one: split fine
  const cell = 30 * mm, spots = new Map(), key = keyOf(cell); for (let i = 0; i < n0; i++) if (on[i] && hands.includes(root(i))) { const k = key(P0[3 * i], P0[3 * i + 1], P0[3 * i + 2]); (spots.get(k) || spots.set(k, []).get(k)).push(i, root(i)); }
  const of = nearestHand(spots, cell, P0);
  const m = finer(mesh, (x, y, z) => of(x, y, z) >= 0, 1.8 * mm, 4), P = Float32Array.from(m.positions), T = m.indices, n = P.length / 3, whose = Int32Array.from({ length: n }, (_, i) => of(P[3 * i], P[3 * i + 1], P[3 * i + 2]));
  const sees = seenBy(m, i => whose[i] >= 0), skin = new Float32Array(n), from = new Map();
  const to = Array.from({ length: n }, () => null); for (let f = 0; f < T.length; f += 3) for (let j = 0; j < 3; j++) { const a = T[f + j], b = T[f + (j + 1) % 3]; if (whose[a] >= 0 && whose[b] >= 0) { const d = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]) / mm; (to[a] ??= []).push(b, d); (to[b] ??= []).push(a, d); } }
  const evenly = (X, times) => { for (let t = 0; t < times; t++) { const Y = X.slice(); for (let i = 0; i < n; i++) if (to[i]) { let s = 0; for (let k = 0; k < to[i].length; k += 2) s += X[to[i][k]]; Y[i] = (X[i] + 2 * s / to[i].length) / 2; } X = Y; } return X; };
  // mm along the surface from the nearest of the points in `from`, out to `far`
  const away = (from, far) => { const D = new Float32Array(n).fill(far); let edge = []; for (let i = 0; i < n; i++) if (to[i] && from(i)) { D[i] = 0; edge.push(i); } while (edge.length) { const next = new Set(); for (const i of edge) for (let k = 0; k < to[i].length; k += 2) { const j = to[i][k], d = D[i] + to[i][k + 1]; if (d < D[j] - 1e-4) { D[j] = d; next.add(j); } } edge = [...next]; } return D; };
  // where the fingers part, by how much each point is skin: a gap is not skin, but shut in by it when the skin is let grow 9 mm and shrink again
  const part = skin => { const s = evenly(skin, 1), is = i => s[i] > 0.5, off = away(is, 30), out = away(i => off[i] > 9, 30); return { s, is, off, gap: i => !is(i) && out[i] > 9.5 }; };
  // the pieces `mine` falls into: [yes or no, its points]
  const pieces = (mine, yes) => { const seen = new Uint8Array(n), lots = []; for (const i of mine) if (!seen[i]) { const y = yes(i), lot = [i]; seen[i] = 1; for (let k = 0; k < lot.length; k++) for (let e = 0; e < (to[lot[k]]?.length || 0); e += 2) { const j = to[lot[k]][e]; if (!seen[j] && whose[j] === whose[i] && yes(j) === y) { seen[j] = 1; lot.push(j); } } lots.push([y, lot]); } return lots; };
  // of a hand's points `mine`: skin in one piece, so a pink speck on the cloth isn't a finger and a ring's shadow no hole
  const whole = (skin, mine) => { const lots = pieces(mine, i => skin[i] > 0.5),
      main = Math.max(...lots.map(([yes, l]) => (yes ? l.length : 0))); for (const [yes, l] of lots) if (yes ? l.length < main : l.length < 150) for (const i of l) skin[i] = yes ? 0 : 1; };
  // one photo a hand, of the four that see most of it best the first that shows the most separate gaps (from the side one finger hides the next); where
  // that one can't see, the next: two photos a few mm apart would close the gaps
  for (const h of hands) { const score = new Map(), mine = []; for (let i = 0; i < n; i++) if (whose[i] === h && sees[i]) { mine.push(i); for (const c of sees[i]) score.set(c[0], (score.get(c[0]) || 0) + c[1]); }
    const order = [...score].sort((a, b) => b[1] - a[1]).map(([k]) => k); let most = -1;
    for (const first of order.slice(0, 4)) { const list = [first, ...order.filter(k => k !== first)], rank = new Map(list.map((k, r) => [k, r])), got = mine.map(i => sees[i].reduce((a, b) => (rank.get(b[0]) < rank.get(a[0]) ? b : a))), light = mid(got.filter(skinny).map(lum)), own = new Float32Array(n);
      mine.forEach((i, k) => { const c = got[k]; own[i] = clamp((lum(c) / light - 0.42) / 0.16, 0, 1) * clamp((0.34 - tint(c)) / 0.12, 0, 1); }); whole(own, mine);
      const { gap } = part(own); let g = pieces(mine, gap).filter(([y, l]) => y && l.length > 100).length; if (g > 4) g = 0; /* more than five fingers: misread */ if (g > most) { most = g; for (const i of mine) skin[i] = own[i]; from.set(h, list.map(k => bodies[k].file)); } } }
  const { s, is, off, gap } = part(skin);
  let gaps = 0; for (let i = 0; i < n; i++) if (to[i] && gap(i)) gaps++; log(`fingers: ${hands.length} hands, read from ${hands.map(h => from.get(h).slice(0, 3).join(' ')).join(' and ')}, ${gaps} points between fingers`); if (gaps < 40) return mesh;
  const by = away(gap, 40), into = away(i => !is(i), 30), R = 8; let move = new Float32Array(n);
  for (let i = 0; i < n; i++) if (to[i]) { const w = clamp((38 - by[i]) / 14, 0, 1), d = is(i) ? (e => 1 - Math.sqrt(1 - e * e))(1 - Math.min(into[i], R) / R) : gap(i) ? 1 : clamp(1 - off[i] / 12, 0, 1) ** 2 * (3 - 2 * clamp(1 - off[i] / 12, 0, 1)); move[i] = -deep * w * d; }
  move = evenly(move, 2); let N = normalsOf(P, T); { const A = [0, 1, 2].map(a => evenly(Float32Array.from({ length: n }, (_, i) => N[3 * i + a]), 25)); N = N.map((_, k) => A[k % 3][(k / 3) | 0]); }
  for (let i = 0; i < n; i++) if (move[i]) { const l = Math.hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2]) || 1; for (let a = 0; a < 3; a++) P[3 * i + a] += move[i] * mm * N[3 * i + a] / l; }
  return { ...m, positions: P, was: m.positions, flesh: s, hand: photosOf(of, from), fingers: hands.length };
}
