// A house's furniture as prints of its own (2026-12-28, the owner's ask): each thing comes off the printer with no support, is a hair small so it sets
// down between its neighbours, and what's larger than the printer is split with a joint that shows nowhere but from underneath.
// - Tables are printed upside down on their own tops, legs up, once a leg is thick enough to print. Everything else stands on its solid foot.
// - A joint: the first part's knob reaches into a pocket in the second's underside, under its top and behind its sides. The second drops straight down over it.
const LEG = 2, PLAY = 0.2, GAP = 0.12, SKIN = 1.6, CAP = 3, KNOB = 5, STEM = 3, OUT = 7; // mm
const outline = B => B.p || [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => { const c = Math.cos(B.turn || 0), s = Math.sin(B.turn || 0), x = i * B.w / 2, z = j * B.d / 2; return [B.x + x * c - z * s, B.z + x * s + z * c]; });

// t: { name, blocks } in the house's own directions; mm: print millimetres for one unit, bed: the printer's [across, along, up] in mm, or none; floor: its height, u: about a metre;
// tools: js/house.js's { block, eased, net, legged }. Returns [{ mesh, over (printed upside down), dir: [x, z] (along its longer side), at: [x, z] }], positions in the house's own directions.
export function furnitureParts(t, { u, floor, mm, bed, tools: { block, eased, net, legged } }) {
  const m = v => v / mm, over = /able$/.test(t.name) && !t.seat && 0.05 * u * mm >= LEG && legged(t, u) !== t.blocks, blocks = over ? legged(t, u).map(B => ({ ...B, inset: 0, slab: 0, ...(Math.abs(B.w - 0.05 * u) < 1e-9 && B.w === B.d ? { w: Math.max(B.w, m(3)), d: Math.max(B.d, m(3)) } : {}) /* a leg under 3 mm snaps */ })) : t.blocks;
  // blocks that stand edge to edge are one thing: shrunk each by a hair, an island with a raised bar came out with a slit between its two heights
  const sides = blocks.map(() => 0), body = (x, y, z) => { let v = -1e9; blocks.forEach((B, i) => sides[i] = block(B, x, z)); const hair = m(PLAY), met = i => Math.abs(sides[i]) < hair && blocks.some((_, j) => j !== i && Math.abs(sides[j]) < hair && sides[i] + sides[j] > -0.1 * hair); for (const [i, B] of blocks.entries()) { const slant = B.inset ? Math.max(0, Math.min(B.inset * u, floor + (B.h - B.slab) * u - y)) : 0, side = (met(i) ? hair : sides[i]) - slant; v = Math.max(v, B.cone ? Math.min(side, floor + B.h * u * Math.max(0, sides[i]) / B.r - y) : Math.min(eased(side, floor + B.h * u - y, B.e || 0), B.from ? y - floor - B.from * u : 1e9)); } return v - m(PLAY / 2); };
  const foot = floor + Math.min(...blocks.map(B => B.from ?? 0)) * u, top = floor + Math.max(...blocks.map(B => B.h)) * u, one = (x, y, z) => Math.min(body(x, y, z), y - foot);
  // along its own sides: a turned table is packed and split by its own length
  const g = t.blocks[0].turn || 0, d = [Math.cos(g), Math.sin(g)], pts = blocks.flatMap(outline), to = ([x, z]) => [x * d[0] + z * d[1], -x * d[1] + z * d[0]], from = ([a, b]) => [a * d[0] - b * d[1], a * d[1] + b * d[0]], L = pts.map(to), box = [0, 1].map(k => [Math.min(...L.map(p => p[k])), Math.max(...L.map(p => p[k]))]), size = box.map(b => (b[1] - b[0]) * mm);
  let long = size[0] >= size[1] ? 0 : 1; const room = bed ? [Math.max(bed[0], bed[1]) - 8, Math.min(bed[0], bed[1]) - 8] : [1e9, 1e9];
  const split = (side, k, most) => { const need = size[k]; if (need <= most) return [side]; const n = Math.ceil(need / (most - OUT - KNOB)), out = []; let rest = side; for (let i = 1; i < n; i++) { const c = box[k][0] + (box[k][1] - box[k][0]) * i / n, [a, b] = joint(k, c, rest); out.push(a); rest = b; } return [...out, rest]; };
  // a seam across direction k at c: two shapes, the first with the knob. Without room for one the faces meet flat, to be glued
  const joint = (k, c, part) => {
    const at = (a, b, y) => { const p = from(k ? [b, a] : [a, b]); return [p[0], y, p[1]]; }, low = y => Math.max(y, foot + m(CAP)), core = (x, y, z) => Math.min(body(x, low(y), z) - m(SKIN), body(x, low(y) + m(CAP), z)), o = 1 - k; let best = m(KNOB + 0.5), b0 = null;
    for (let b = box[o][0]; b <= box[o][1]; b += m(1)) { let v = 1e9; for (const a of [-4, 0, OUT, OUT + KNOB]) v = Math.min(v, core(...at(c + m(a), b, foot))); if (v > best) { best = v; b0 = b; } }
    const side = (x, y, z) => { const p = to([x, z]), a = p[k] - c; if (b0 == null || a < m(-1) || a > m(OUT + KNOB + 1)) return -a; const b = p[o] - b0, knob = Math.max(m(KNOB) - Math.hypot(a - m(OUT), b), Math.min(m(STEM) - Math.abs(b), m(OUT) - a)); return Math.max(-a, Math.min(knob, core(x, y, z))); };
    return [(x, y, z) => Math.min(part(x, y, z), side(x, y, z) - m(GAP / 2)), (x, y, z) => Math.min(part(x, y, z), -side(x, y, z) - m(GAP / 2))];
  };
  const parts = split(one, long, room[0]).flatMap(p => split(p, 1 - long, room[1])), X = pts.map(p => p[0]), Z = pts.map(p => p[1]), a = [Math.min(...X), Math.min(...Z)], b = [Math.max(...X), Math.max(...Z)];
  const h = Math.max(m(0.7), Math.max(b[0] - a[0], b[1] - a[1], top - foot) / 230), lo = [a[0] - 3 * h, foot - 2.5 * h, a[1] - 3 * h], N = [b[0] - lo[0], top - lo[1], b[1] - lo[2]].map(v => Math.ceil(v / h) + 4);
  return parts.map(one => { const f = new Float32Array(N[0] * N[1] * N[2]); for (let z = 0; z < N[2]; z++) for (let y = 0; y < N[1]; y++) for (let x = 0; x < N[0]; x++) f[x + N[0] * (y + N[1] * z)] = Math.max(-4 * h, Math.min(4 * h, one(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h))); return { mesh: net(f, N, lo, one, h), over, dir: long ? [-d[1], d[0]] : d }; }).filter(p => p.mesh.indices.length);
}

// Meshes laid out side by side on as few print plates as the printer has room for. list: [{ name, mesh (placed: Z up, mm, middle at 0) }], bed: [across, along, up]. Returns [{ names, mesh }].
export function plates(list, bed, { gap = 5, edge = 5 } = {}) {
  const W = bed[0] - 2 * edge, D = bed[1] - 2 * edge, out = [], put = list.map(({ name, mesh }) => { const p = mesh.positions; let w = 0, d = 0; for (let i = 0; i < p.length; i += 3) { w = Math.max(w, 2 * Math.abs(p[i])); d = Math.max(d, 2 * Math.abs(p[i + 1])); } const turn = d > w ? w <= D && d <= W : w > W && w <= D; return { name, mesh, turn, w: turn ? d : w, d: turn ? w : d }; }).sort((a, b) => b.d - a.d || b.w - a.w); // lying along the plate, the deepest first: rows
  for (const q of put) {
    let P = out.find(P => P.rows.some(r => r.x + q.w <= W && q.d <= r.d) || P.y + q.d <= D); if (!P) out.push(P = { rows: [], y: 0, items: [] });
    let r = P.rows.find(r => r.x + q.w <= W && q.d <= r.d); if (!r) { P.rows.push(r = { x: 0, y: P.y, d: q.d }); P.y += q.d + gap; }
    P.items.push({ ...q, x: r.x + q.w / 2 - W / 2, y: r.y + q.d / 2 - D / 2 }); r.x += q.w + gap;
  }
  return out.map(({ items }) => { const n = items.reduce((s, q) => s + q.mesh.positions.length, 0), positions = new Float32Array(n), indices = new Uint32Array(items.reduce((s, q) => s + q.mesh.indices.length, 0)); let v = 0, f = 0;
    for (const { mesh: { positions: p, indices: t }, x, y, turn } of items) { for (const i of t) indices[f++] = i + v / 3; for (let i = 0; i < p.length; i += 3) { positions[v++] = (turn ? -p[i + 1] : p[i]) + x; positions[v++] = (turn ? p[i] : p[i + 1]) + y; positions[v++] = p[i + 2]; } }
    return { names: items.map(q => q.name), mesh: { positions, indices } }; });
}
