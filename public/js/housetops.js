// Table tops and worktops as thick as they really are (js/houseedge.js), for a house's model that's looked at: slabs of their own, exact, since the model's grid has 2.5 cm cells and a worktop is 2 to 4 cm. A worktop stands out over
// its cupboards where someone can stand in front of them. Prints keep the solid blocks.
import { sides, slabbed } from './houseedge.js?v=3';
const LIP = 0.025, inside = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const outline = B => sides(B).map(s => [s[0], s[1]]);

// Each side of a block brought in by its own amount
export function brought(B, by) {
  const S = sides(B), n = S.length; return S.map((b, i) => { const a = S[(i + n - 1) % n], p = by[(i + n - 1) % n], q = by[i], k = a[4] * b[5] - a[5] * b[4]; if (Math.abs(k) < 0.05) return [b[0] - b[4] * Math.max(p, q), b[1] - b[5] * Math.max(p, q)]; return [b[0] - (p * b[5] - q * a[5]) / k, b[1] - (q * a[4] - p * b[4]) / k]; });
}
// things with their tops taken off, and those: { things, slabs: [{ p, from, h }] }, metres up from the floor. A thing's `top` is its measured thickness.
export function tops(things, house) {
  const u = house.u, slabs = [], blocks = things.flatMap(t => t.blocks.map(b => ({ t, p: outline(b), h: b.h, from: b.from || 0 }))), free = (t, x, z, h) => house.cells.some(P => inside(P, x, z)) && !blocks.some(b => b.t !== t && b.h > h - 0.3 && b.from < h && !/^Chair|^Stool/.test(b.t.name || '') && inside(b.p, x, z)) && !blocks.some(b => b.t === t && b.h > h - 0.01 && inside(b.p, x, z));
  return { slabs, things: things.map(t => {
    if (!slabbed(t) || /^Piano/.test(t.name) || t.round || t.blocks.some(b => b.cone || b.r > 0.12 * u)) return t; const legs = /able$/.test(t.name) && !t.solid && t.kind !== 'box' && t.blocks.length === 1 && !t.blocks[0].p, thick = Math.max(0.015, Math.min(0.08, t.top || (legs ? 0.06 : 0.03)));
    if (legs) { const B = t.blocks[0]; slabs.push({ p: outline(B), from: B.h - thick, h: B.h }); return { ...t, slab: thick }; } // house.js legged leaves the top out
    return { ...t, blocks: t.blocks.map(B => { if (B.from || B.h < 0.6) return B; slabs.push({ p: outline(B), from: B.h - thick, h: B.h });
      const by = sides(B).map(([ax, az, bx, bz, nx, nz]) => ([0.25, 0.5, 0.75].filter(q => free(t, ax + (bx - ax) * q + nx * 0.06 * u, az + (bz - az) * q + nz * 0.06 * u, B.h)).length > 1 ? LIP * u : 0.002 * u)); return { ...B, p: brought(B, by), h: B.h - thick / 2 }; }) }; }) };
}
// Triangles of a flat outline, corner by corner
function ears(P) {
  const I = P.map((_, i) => i), out = [], cr = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]), way = Math.sign(P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) || 1;
  while (I.length > 3) { let k = I.findIndex((b, i) => { const a = I[(i + I.length - 1) % I.length], c = I[(i + 1) % I.length]; return way * cr(a, b, c) > 0 && !I.some(q => q !== a && q !== b && q !== c && way * cr(a, b, q) >= 0 && way * cr(b, c, q) >= 0 && way * cr(c, a, q) >= 0); }); if (k < 0) k = 0; const n = I.length; out.push([I[(k + n - 1) % n], I[k], I[(k + 1) % n]]); I.splice(k, 1); }
  out.push([I[0], I[1], I[2]]); return way > 0 ? out : out.map(([a, b, c]) => [a, c, b]);
}
// The slabs added to a mesh in the house's own directions, wound as it is
export function withSlabs(m, slabs, floor, u) {
  if (!slabs.length) return m; const pos = [], tri = [], rims = new Map(), o = m.positions.length / 3, f0 = m.indices.length / 3; // rims: a triangle of a slab's edge -> one of its top's
  for (const s of slabs) { const n = s.p.length, k = o + pos.length / 3, way = s.p.reduce((q, a, i) => { const b = s.p[(i + 1) % n]; return q + a[0] * b[1] - b[0] * a[1]; }, 0) > 0; for (const y of [s.from, s.h]) for (const [x, z] of s.p) pos.push(x, floor + y * u, z);
    const top = f0 + tri.length / 3, add = (a, b, c) => tri.push(...(m.outward ? [a, b, c] : [a, c, b])); for (const [a, b, c] of ears(s.p)) { add(k + n + a, k + n + c, k + n + b); add(k + a, k + b, k + c); } for (let i = 0; i < n; i++) { const a = k + i, b = k + (i + 1) % n, f = f0 + tri.length / 3; rims.set(f, top).set(f + 1, top); if (way) { add(a, a + n, b); add(b, a + n, b + n); } else { add(a, b, a + n); add(b, b + n, a + n); } } }
  const positions = new Float32Array(m.positions.length + pos.length), indices = new Uint32Array(m.indices.length + tri.length); positions.set(m.positions); positions.set(pos, m.positions.length); indices.set(m.indices); indices.set(tri, m.indices.length); return Object.assign(m, { rims, positions, indices, colors: new Float32Array(positions.length) });
}
