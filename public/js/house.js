// A house as a clean solid (2026-12-25): the walls and things js/houseplan.js and js/housethings.js found, as exact shapes. A model carved from depth
// was lumpy and square on the outside whatever the house's shape; here a wall is a plane and a corner is a corner.
import { tops, withSlabs } from './housetops.js?v=3';
import { housePlan, lineUp, slots } from './houseplan.js?v=11';
import { heights, things, inBlock, inPoly } from './housethings.js?v=1';
import { looker, trimmed, worktops, phantoms, filled, reseat, unseen, overlooked } from './houselook.js?v=13';
import { furnitureParts } from './house-furniture.js?v=3';
import { flatten } from './flatten.js?v=2';
import { carve } from './housecarve.js?v=2';
import { dropLoose } from './room-pieces.js?v=28';
import { solids, extras, joined, backed } from './housesolid.js?v=4';
import { stairwell } from './housestairs.js?v=3';
import { stripClosed } from './houseclosed.js?v=4';
import { label, anchor, furnish, tidy, whole, places, spotted } from './houseseen.js?v=22';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], round = v => Math.round(v * 1e4) / 1e4;

// From the filming frames' measured depth: { shape } with `house` in it, its directions along the walls and its planes round the whole of it, or null when there's too little to go by.
// maps: [{ R, t, fx, fy, cx, cy, w, h, depth, seen: the solve's points matched in this frame }]; their depth is put right (lineUp).
export function houseShape(maps, shape, { log = () => {}, tell = () => {} } = {}) { // tell(plan, scales): what ontoPlanes needs, and how much each frame's depth was moved
  // frames that share next to nothing with the rest were placed by turning alone, up to half a metre out: they'd smear the walls
  const every = maps, sure = maps.filter(m => (m.seen || []).length >= 15); if (sure.length > 0.4 * maps.length) maps = sure; if (maps !== every) log(`${maps.length} of ${every.length} frames are placed well enough to draw the house from`);
  shape = levels(maps, shape, log); const pl = (a, s) => shape.planes.find(p => p.axis === a && p.side === s); if (!pl(1, -1) || !pl(1, 1) || maps.length < 12) return null;
  const scales = lineUp(maps, shape, { log }), first = housePlan(maps, shape, { log }), look = looker(maps, shape, first), again = housePlan(maps, shape, { look: looker(maps, shape, first, 0.03), known: first.walls, log }), plan = again.cells.some(c => c.room) && again.walls.length > 3 ? again : first; if (!plan.cells.some(c => c.room) || !plan.walls.length) return null;
  maps.forEach((m, i) => { m.sure = true; }); if (maps !== every) { const mid = [...scales].sort((a, b) => a - b)[scales.length >> 1]; for (const m of every) if (!m.sure) for (let i = 0; i < m.depth.length; i++) m.depth[i] *= mid; } const T = furniture(every, shape, plan, look, log), rooms = plan.cells.filter(c => c.room) /* which a slot no longer is */, [x, up, z] = shape.ax, cs = Math.cos(plan.yaw), sn = Math.sin(plan.yaw), ax = [x.map((v, i) => v * cs + z[i] * sn), up, x.map((v, i) => -v * sn + z[i] * cs)], m = plan.mid, P = rooms.flatMap(c => c.p), span = a => [Math.min(...P.map(p => p[a])), Math.max(...P.map(p => p[a]))], X = span(0), Z = span(1), pt = p => p.map(round);
  const house = { u: round(plan.u), cells: rooms.map(c => c.p.map(pt)), edges: plan.near.filter(e => plan.cells[e.i].room !== plan.cells[e.j].room).map(e => [e.A[0] + m[0], e.A[1] + m[1], e.B[0] + m[0], e.B[1] + m[1]].map(round)), inner: plan.inner.map(e => [...e.A, ...e.B].map(round)), things: T.map(t => ({ ...t, x: round(t.x), z: round(t.z), w: round(t.w), d: round(t.d), area: round(t.area), turn: round(t.turn), blocks: t.blocks.map(b => (b.p ? { h: b.h, p: b.p.map(pt) } : { ...b, x: round(b.x), z: round(b.z), w: round(b.w), d: round(b.d), turn: round(b.turn), r: round(b.r) })) })), ...(plan.spots?.length ? { spots: plan.spots.map(s => ({ name: s.name, x: round(s.x), z: round(s.z) })) } : {}) };
  const mid = [...scales].sort((a, b) => a - b)[scales.length >> 1]; tell(plan, maps === every ? scales : every.map(m => (maps.includes(m) ? scales[maps.indexOf(m)] : mid))); return stairwell(every, { ...shape, ax: ax.map(a => a.map(v => Math.round(v * 1e7) / 1e7)), planes: [{ axis: 0, side: -1, at: X[0], n: 0 }, { axis: 0, side: 1, at: X[1], n: 0 }, pl(1, -1), pl(1, 1), { axis: 2, side: -1, at: Z[0], n: 0 }, { axis: 2, side: 1, at: Z[1], n: 0 }], house }, { log });
}

// The floor and the ceiling from the frames' depth where the solve's points couldn't tell (js/room.js guesses then: n is 0): the heights most of what faces up, and down, is at. House 2's floor had
// been put 40 cm too low and its ceiling a metre. Also where they were sure of a height far from it: 703 points held house 1's floor a metre under the real one, and its furniture was drawn from the wrong heights. The next scan of house 2 had 33 cm between the two, a hair under the limit then (a quarter of the eye's height, now an eighth): its floor was 21 cm low, and the model's came out without its planks.
function levels(maps, shape, log) {
  const up = shape.ax[1], c = 0.05, UP = new Map(), DOWN = new Map(), was = s => shape.planes.find(p => p.axis === 1 && p.side === s);
  for (const m of maps) { const M = [m.R.slice(0, 3), m.R.slice(3, 6), m.R.slice(6, 9)].map(r => dot(r, up)), cy = -dot(M, m.t), r = 4, at = (x, y) => { const z = m.depth[y * m.w + x]; return [z * (x + 0.5 - m.cx) / m.fx, z * (y + 0.5 - m.cy) / m.fy, z]; }; for (let y = r; y < m.h - r; y += 6) for (let x = r; x < m.w - r; x += 6) { const l = at(x - r, y), q = at(x + r, y), t = at(x, y - r), b = at(x, y + r), p = at(x, y), A = q.map((v, i) => v - l[i]), B = b.map((v, i) => v - t[i]), n = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]], L = Math.hypot(...n); if (!L || !(p[2] > 0)) continue; let e = dot(n, M) / L; if (dot(n, p) > 0) e = -e; if (Math.abs(e) < 0.95) continue; const H = e > 0 ? UP : DOWN, k = Math.round((cy + dot(p, M)) / c); H.set(k, (H.get(k) || 0) + 1 / (1 + dot(p, p) / 9)); } }
  // the ceiling is the highest of the well-seen heights, as cupboards hang under it
  const mode = (H, lo, hi, highest) => { const V = [...H.keys()].filter(i => i * c >= lo && i * c <= hi).map(i => { let v = 0; for (let j = -3; j <= 3; j++) v += (4 - Math.abs(j)) * (H.get(i + j) || 0); return [i, v]; }).sort((a, b) => b[1] - a[1]); if (!V.length) return null; const k = highest ? V.filter(([i, v]) => v > 0.5 * V[0][1] && !V.some(([j, w]) => Math.abs(i - j) < 5 && w > v)).sort((a, b) => b[0] - a[0])[0] : V[0]; return k[0] * c; };
  const eye = maps.map(m => -dot([m.R.slice(0, 3), m.R.slice(3, 6), m.R.slice(6, 9)].map(r => dot(r, up)), m.t)).sort((a, b) => a - b)[maps.length >> 1], pick = (p, v, far) => (v != null && (!(p.n >= 15) || Math.abs(v - p.at) > far) ? v : p.at), low = mode(UP, -Infinity, eye), floor = pick(was(-1), low, 0.12 * (eye - (low ?? eye))), high = mode(DOWN, floor + 1.4 * (eye - floor), Infinity, true), over = pick(was(1), high, 0.25 * (eye - floor));
  log(`levels: floor ${floor.toFixed(2)} (points ${was(-1).at.toFixed(2)}, depth ${low?.toFixed(2)}), ceiling ${over.toFixed(2)} (points ${was(1).at.toFixed(2)}, depth ${high?.toFixed(2)})`);
  return { ...shape, planes: shape.planes.map(p => (p.axis !== 1 ? p : { ...p, at: p.side < 0 ? floor : over })) };
}

// What stands in it: by what the frames show where they were looked at (m.see, js/seen.js), or else by its height alone.
function furniture(maps, shape, plan, look, log) {
  const some = maps.filter(m => m.see), number = L => L.map((t, i) => ({ ...t, id: i + 1 })), u = plan.u, E = [...plan.near.filter(e => plan.cells[e.i].room !== plan.cells[e.j].room).map(e => [e.A, e.B].map(p => [p[0] + plan.mid[0], p[1] + plan.mid[1]])), ...plan.inner.map(e => [e.A, e.B])], rooms = plan.cells.filter(c => c.room);
  const free = (L, t) => (x, z) => rooms.some(c => poly(c.p, x, z) >= 0) && !E.some(([A, B]) => { const dx = B[0] - A[0], dz = B[1] - A[1], k = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - A[0] - k * dx, z - A[1] - k * dz) < 0.12 * u; }) && !L.some(o => o !== t && !/hair|able/.test(o.name || '') && !(t.name === 'Fridge' && /^Tall|ounter|ideboard/.test(o.name || '')) && o.blocks.some(b => block(b, x, z) > -0.08 * u)), trim = L => reseat(look, L, L.map(t => trimmed(look, t, u, log, free(L, t))), u).filter(Boolean).filter((t, _, M) => !/^Tall/.test(t.name || '') || !M.some(f => f.name === 'Fridge' && Math.abs(f.x - t.x) < 0.45 * (f.blocks[0].w + Math.max(t.blocks[0].w, t.blocks[0].d)) && Math.abs(f.z - t.z) < 0.45 * (f.blocks[0].d + Math.max(t.blocks[0].w, t.blocks[0].d))));
  // whole inside the house: a fridge had its back through the wall it stands against. Moved in by as much as it sticks out, up to half a metre
  const housed = L => L.map(t => { if (t.blocks.some(b => b.p) || t.name === 'Tree' /* its branches reach into the corner it stands in */) return t; const R = t.blocks.map(b => { const c = Math.abs(Math.cos(b.turn)), s = Math.abs(Math.sin(b.turn)), w = (b.w * c + b.d * s) / 2, d = (b.w * s + b.d * c) / 2; return [b.x - w, b.z - d, b.x + w, b.z + d]; }), B = [0, 1, 2, 3].map(k => (k < 2 ? Math.min : Math.max)(...R.map(r => r[k]))), out = (x, z) => !rooms.some(c => poly(c.p, x, z) >= -0.01 * u), side = (k, o) => { let n = 0; for (let i = 0; i < 7; i++) { const a = 0.1 + 0.8 * i / 6; if (k % 2 ? out(B[0] + a * (B[2] - B[0]), B[k] + o) : out(B[k] + o, B[1] + a * (B[3] - B[1]))) n++; } return n > 3; };
    const to = [0, 0]; for (const k of [0, 1, 2, 3]) { const in1 = k < 2 ? 1 : -1; for (let o = 0; o <= 0.6 * u; o += 0.04 * u) if (!side(k, in1 * o)) { to[k % 2] += in1 * o; break; } } if (!to[0] && !to[1]) return t; return { ...t, x: t.x + to[0], z: t.z + to[1], blocks: t.blocks.map(b => ({ ...b, x: b.x + to[0], z: b.z + to[1] })) }; });
  // and a table with a corner still through a wall is pulled back to it, on the side that loses less: house 2's dining table is longer than the corner it was drawn in is wide
  const within = L => L.map(t => ((t.kind === 'table' || t.kind === 'box') && t.blocks.length === 1 ? { ...t, blocks: [pulled(t.blocks[0], (x, z) => rooms.some(c => poly(c.p, x, z) >= -0.02 * u), u)] } : t));
  if (some.length >= 12) try {
    const L = some.map(m => label(m, m.see)); anchor(L, { log }); const tops = heights(L.map(whole), shape, plan), S = solids((x, y, z) => look(x, y, z), tops), F = overlooked(look, furnish(L, shape, plan, tops, { solid: S, log }), u, log); plan.join(); slots(plan, (x, z) => F.some(t => t.blocks.some(b => !b.p && inBlock({ ...b, r: 0 }, x, z))), log); rooms.splice(0, rooms.length, ...plan.cells.filter(c => c.room)); const all = unseen(look, shape, plan.floor, plan.yaw, trim([...phantoms(look, F, u, log), ...bare(tidy(things(tops, plan, { log, seen: true }), F, plan), L, shape, plan, log)]), u, log);
    const inside = (x, z) => rooms.some(c => poly(c.p, x, z) >= 0) && !E.some(([A, B]) => { const dx = B[0] - A[0], dz = B[1] - A[1], k = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - A[0] - k * dx, z - A[1] - k * dz) < 0.03 * u; }), rest = all.filter(t => t.name !== 'Counter'), part = new Set(rest.filter(t => t.name === 'Sideboard' || filled(look, t, u))), on = (x, z) => [...part].some(t => t.kind === 'table' && inBlock(t.blocks[0], x, z)); // these go with the counter they turn out to be part of: house 1's island was half a table
    const W = F.counter ? worktops(look, tops, rest.filter(t => !part.has(t)), (x, z) => F.counter(x, z) || on(x, z), plan, log) : [];
    named(F, all, u, log); plan.spots = spotted(L, shape, plan).filter(s => rooms.some(c => poly(c.p, s.x, s.z) > (s.name === 'Lamp' ? 0.1 : -0.4) * u)).filter((s, i, A) => s.name !== 'Stove' || A.findIndex(o => o.name === 'Stove') === i); /* one stove: the best seen comes first */
    // a worktop with floor all round it is an island
    for (const w of W) if (!w.blocks.some(b => { const g = 0.45 * u /* a wall just behind it is outside its own outline */, [x0, z0, x1, z1] = reach(b).map((v, i) => v + (i < 2 ? -g : g)); return E.some(([A, B]) => { for (let i = 0; i <= 20; i++) { const x = A[0] + i / 20 * (B[0] - A[0]), z = A[1] + i / 20 * (B[1] - A[1]); if (x > x0 && x < x1 && z > z0 && z < z1 && Math.max(block(b, x, z)) > -0.45 * u) return true; } return false; }); })) w.name = 'Kitchen island';
    const built = clear(joined(S, tops, withKitchen(within(housed(W.length ? [...rest.filter(t => !part.has(t) || !W.some(w => w.blocks.some(b => inBlock(b, t.x, t.z)))), ...W] : all)), levelled(look, F.kitchen || [], u, log), u), u, log), u, log);
    seated(built, u, log); backed(built, S, inside, u, log); let more = extras(S, tops, built, plan, log);
    // a "chair" in line with what leans on a wall is a part of that, and what's left is drawn again without it: house 2's folded futon (2026-12-28)
    const leant = built.filter(t => t.kind === 'chair' && !t.seat && more.some(o => o.leans && o.blocks.some(b => inBlock({ ...b, w: b.w + 1.2 * u, d: b.d + 1.2 * u, r: 0 }, t.x, t.z)))); if (leant.length) { for (const t of leant) built.splice(built.indexOf(t), 1); log(`${leant.length} chair is part of what leans on the wall beside it`); more = extras(S, tops, built, plan, log); }
    return number(snug([...built, ...bare(within(more), L, shape, plan, log)], inside, u));
  } catch (e) { log(`furniture found by its height alone: ${e.message}`); }
  return number(within(housed(trim(things(heights(maps, shape, plan), plan, { log })))));
}

// What stands within a hand of a wall stands against it, and a fridge or a cupboard within a hand of the counter beside it touches that: measured apart by a few cm, they'd print apart (the owner, 2026-12-27).
// inside(x, z): in a room and clear of its walls
export function snug(L, inside, u) {
  const free = (o, x, z) => inside(x, z) && !L.some(t => t !== o && t.blocks.some(b => (b.from ?? 0) < 1 && inBlock({ ...b, r: 0 }, x, z)));
  // how far out from one side of a block the first thing is, up to `far` m: at each of five places along it
  const gaps = (t, b, i, j, far, hit) => [-0.8, -0.4, 0, 0.4, 0.8].map(e => { const cs = Math.cos(b.turn), sn = Math.sin(b.turn); for (let g = 0.01; g <= far; g += 0.02) { const X = i ? i * (b.w / 2 + g * u) : e * b.w / 2, Z = j ? j * (b.d / 2 + g * u) : e * b.d / 2; if (hit(b.x + X * cs - Z * sn, b.z + X * sn + Z * cs)) return g; } return far + 1; }).sort((p, q) => p - q);
  for (const t of L) { const b = t.blocks[0]; if (b.p || b.r > 0.2 * u || t.seat || ['chair', 'tree', 'stairs', 'case', 'beanbag'].includes(t.kind) || /offee/.test(t.name || '')) continue; const kitchen = t.kind === 'lower' || t.kind === 'hung';
    // the whole of it, for a couch of several pieces: its first block is all of its floor
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (kitchen) { if (!i) continue; const g = gaps(t, b, i, 0, 0.25, (x, z) => (t.kind === 'hung' ? !inside(x, z) || L.some(o => o !== t && o.kind !== 'lower' && o.blocks.some(q => q.h > 1.5 && inBlock({ ...q, r: 0 }, x, z))) : !free(t, x, z)))[2]; if (g > 0.03 && g < 0.25) { b.w += g * u; b.x += i * g / 2 * u * Math.cos(b.turn); b.z += i * g / 2 * u * Math.sin(b.turn); t.x = b.x; t.z = b.z; t.w = b.w / u; } continue; }
      const g = gaps(t, b, i, j, t.name === 'Fridge' ? 0.3 : 0.22, (x, z) => !inside(x, z) || (t.name === 'Fridge' && L.some(o => (o.kind === 'lower' || (o.kind !== 'hung' /* over it, not beside it */ && /ounter|cupboard/.test(o.name || ''))) && o.blocks.some(q => inBlock({ ...q, r: 0 }, x, z)))))[1]; if (!(g > 0.03 && g < 0.31)) continue;
      // not off what it already touches on the other side
      if (gaps(t, b, -i, -j, 0.06, (x, z) => !inside(x, z))[2] < 0.06) continue; const cs = Math.cos(b.turn), sn = Math.sin(b.turn), X = i * g * u, Z = j * g * u, dx = X * cs - Z * sn, dz = X * sn + Z * cs; t.x += dx; t.z += dz; for (const q of t.blocks) { if (q.p) q.p = q.p.map(p => [p[0] + dx, p[1] + dz]); else { q.x += dx; q.z += dz; } } } }
  return L;
}

// A table with chairs set at it is as high as one sits at. House 1's came out 1.06 m high, where the scan's floor and its passes lie apart, with chairs of 45 cm under it (2026-12-28).
export function seated(L, u, log = () => {}) {
  for (const t of L) { const b = t.blocks[0]; if (t.kind !== 'table' || t.name !== 'Table' || b.p || t.tall < 0.85) continue; const n = L.filter(c => c.kind === 'chair' && c.name === 'Chair' && inBlock({ ...b, w: b.w + 0.7 * u, d: b.d + 0.7 * u, r: 0 }, c.x, c.z)).length; if (n < 2) continue;
    log(`a table ${t.tall.toFixed(2)} high with ${n} chairs at it: 0.76`); for (const q of t.blocks) q.h = Math.round(100 * q.h * 0.76 / t.tall) / 100; t.tall = 0.76; }
  return L;
}

// The kitchen's wall (js/housekitchen.js) put to the rest: a counter only where none was found already, cut off where a fridge or a cupboard from the floor up stands
// No seat stands in a solid thing: one with its middle inside an island was a piece of the island (house 1, a grey stool in its end). Pushed under a worktop, a real one's middle is still before it.
// Nor can anyone sit with the seat's middle under a hand from a worktop: a false stool at the end of house 1's island stood 6 to 15 cm off it, the real ones 24 cm or more (2026-12-27).
export const clear = (L, u = 1, log = () => {}) => L.filter(t => { const on = t.kind === 'chair' && L.find(o => /island|^Counter/.test(o.name || '') && o.blocks.some(b => Math.max(block(b, t.x, t.z)) > -0.18 * u)); if (on) log(`a ${t.name} in the ${on.name} left out`); return !on; });

// How high the worktops are: where the looks begin to go over their front half. At a fixed 92 cm house 3's counter hid the wrong strip of every picture, as its metre is a guess (2026-12-27).
export function levelled(look, kit, u, log = () => {}) {
  const low = kit.filter(t => t.kind === 'lower'), by = [], sum = (b, Z, ys) => { let T = 0, A = 0; for (let i = -b.w / 2 + 0.05 * u; i < b.w / 2; i += 0.1 * u) for (const y of ys) { const [t, a] = look(b.x + i * Math.cos(b.turn) - Z * Math.sin(b.turn), y, b.z + i * Math.sin(b.turn) + Z * Math.cos(b.turn)); T += t; A += a; } return [T, A]; };
  // and how deep: a row's front is where they stop. Its back stays at the wall
  for (const g of new Set(low.map(t => t.blocks[0].turn))) { const row = low.filter(t => t.blocks[0].turn === g).map(t => t.blocks[0]), D = row[0].d; for (let z = 0.4 * u; z < D; z += 0.03 * u) { let T = 0, A = 0; for (const b of row) { const [t, a] = sum(b, z + 0.12 * u /* where looks begin to stop at it */ - D / 2, [0.3, 0.45, 0.6]); T += t; A += a; } if (T + A < 30 || A > 0.5 * (T + A)) continue; log(`the row under them is ${(z / u).toFixed(2)} m deep`); for (const b of row) { b.x += (z - D) / 2 * -Math.sin(b.turn); b.z += (z - D) / 2 * Math.cos(b.turn); b.d = z; } break; } }
  for (let y = 0.74; y < 1.03; y += 0.02) { let T = 0, A = 0; for (const { blocks: [b] } of low) for (let i = -b.w / 2 + 0.05 * u; i < b.w / 2; i += 0.1 * u) for (const j of [0, 0.15, 0.3]) { const X = i, Z = j * b.d, [t, a] = look(b.x + X * Math.cos(b.turn) - Z * Math.sin(b.turn), y, b.z + X * Math.sin(b.turn) + Z * Math.cos(b.turn)); T += t; A += a; } by.push([y, T + A > 3 ? A / (T + A) : NaN]); }
  const k = by.findIndex(([, v]) => v < 0.5); if (k < 1 || !(by[0][1] > 0.5)) return kit; const h = Math.round(100 * (by[k][0] - 0.01)) / 100; log(`worktops ${h.toFixed(2)} high`); for (const t of low) t.tall = t.blocks[0].h = h; return kit;
}
export function withKitchen(L, kit, u) {
  const own = kit.filter(t => t.kind === 'lower').map(t => t.blocks[0]), size = t => t.blocks.reduce((v, b) => v + (b.p ? 1 : b.w * b.d), 0) / (u * u), share = (t, B) => { let n = 0, k = 0; const b = t.blocks[0]; if (b.p) return 0; for (let i = -0.4; i < 0.5; i += 0.2) for (let j = -0.4; j < 0.5; j += 0.2) { const X = i * b.w, Z = j * b.d, x = b.x + X * Math.cos(b.turn) - Z * Math.sin(b.turn), z = b.z + X * Math.sin(b.turn) + Z * Math.cos(b.turn); n++; if (B.some(o => inBlock(o, x, z))) k++; } return k / n; };
  // what was made of a stretch of it by its height alone goes
  // a gap in a counter's outline where a stretch of it was found from its fronts (a sink under a window): one counter, not two of two depths
  const size2 = P => P.reduce((v, p, i) => v + p[0] * P[(i + 1) % P.length][1] - p[1] * P[(i + 1) % P.length][0], 0) / 2;
  for (const t of L) if (t.name === 'Counter' && t.blocks[0].p) for (const o of own) { const b = t.blocks[0], g = { ...o, r: 0, w: o.w + 0.12 * u, d: o.d + 0.12 * u }; let best = null; for (let i = 0; i < b.p.length; i++) for (let n = 2; n < 5 && n < b.p.length - 3; n++) { const run = Array.from({ length: n }, (_, k) => b.p[(i + k) % b.p.length]); if (!run.every(p => inBlock(g, ...p))) break; const left = b.p.filter(p => !run.includes(p)), gain = Math.abs(size2(left)) - Math.abs(size2(b.p)); if (gain > (best?.gain || 0.05 * u * u)) best = { gain, left }; } if (best) { b.p = best.left; b.h = t.tall = Math.max(t.tall, o.h); } }
  const rest = L.filter(t => !(['Counter', 'Sideboard', 'Cabinet', 'Tall cupboard', 'Table'].includes(t.name) && size(t) < 2.2 && share(t, own) > 0.45)), out = [];
  for (const t of kit) { const b = t.blocks[0], cs = Math.cos(b.turn), sn = Math.sin(b.turn), n = Math.max(1, Math.round(b.w / (0.1 * u))), on = []; for (let i = 0; i < n; i++) { const X = ((i + 0.5) / n - 0.5) * b.w, at = [b.x + X * cs, b.z + X * sn]; on.push(!rest.some(o => (t.hung ? o.tall > 1.45 : true) && o.blocks.some(q => inBlock({ ...q, r: 0 }, ...at)))); }
    for (let i = 0; i < n; i++) { if (!on[i]) continue; let j = i; while (j < n && on[j]) j++; const w = (j - i) / n * b.w, X = ((i + j) / 2 / n - 0.5) * b.w; if (w > 0.3 * u) { const q = { ...b, w, x: b.x + X * cs, z: b.z + X * sn }; out.push({ ...t, x: q.x, z: q.z, w: w / u, d: b.d / u, area: w * b.d / (u * u), blocks: [q] }); } i = j; } }
  return [...rest, ...out];
}

// A table that most of the frames call a worktop is a kitchen island (77 and 66% of the two filmed so far, 36% at most of ten tables): solid, and the chairs at it are stools. Its height is left as measured, so the pictures still fit it.
export function named(F, L, u, log = () => {}) {
  if (F.counter) for (const t of L) { if (t.kind !== 'table' || t.tall < 0.62) continue; const B = t.blocks[0], cs = Math.cos(B.turn), sn = Math.sin(B.turn); let n = 0, k = 0; for (let a = -0.45; a < 0.5; a += 0.1) for (let b = -0.45; b < 0.5; b += 0.1) { n++; if (F.counter(B.x + a * B.w * cs - b * B.d * sn, B.z + a * B.w * sn + b * B.d * cs)) k++; } t.worktop = k / n; if (k < 0.55 * n) continue;
    t.name = 'Kitchen island'; 
    // stools stand where the frames' own outlines of them gather: passes a little apart had made three of two
    for (const s of [0, 1, 2, 3]) { const X = s < 2, g = s % 2 ? -1 : 1, side = (x, z, far) => { const dx = x - B.x, dz = z - B.z, p = dx * cs + dz * sn, q = -dx * sn + dz * cs, [o, e, O, E] = X ? [g * p, q, B.w, B.d] : [g * q, p, B.d, B.w]; return o > O / 2 - 0.25 * u && o < O / 2 + far * u && Math.abs(e) < E / 2 + 0.2 * u ? e : null; }; const mine = L.filter(c => c.seat && side(c.x, c.z, 0.35) !== null); if (!mine.length) continue; for (const c of mine) c.name = 'Bar stool';
      const E = (F.abreast || []).map(p => side(...p, 0.9)).filter(e => e !== null).map(e => e / u), V = []; for (let v = -2; v <= 2; v += 0.05) V.push([v, E.reduce((n, e) => n + Math.max(0, 1 - Math.abs(e - v) / 0.3), 0)]); V.sort((a, b) => b[1] - a[1]);
      const at = []; for (const [v, n] of V) if (n > 0.25 * V[0][1] && n > 1.5 && at.every(o => Math.abs(o - v) > 0.55)) at.push(v); if (!at.length || at.length >= mine.length) continue; at.sort((a, b) => a - b); mine.sort((a, b) => side(a.x, a.z, 0.35) - side(b.x, b.z, 0.35));
      mine.forEach((c, i) => { if (i >= at.length) { L.splice(L.indexOf(c), 1); return; } const e = at[i] * u - side(c.x, c.z, 0.35), v = X ? [-sn * e, cs * e] : [cs * e, sn * e]; c.x += v[0]; c.z += v[1]; for (const b of c.blocks) { b.x += v[0]; b.z += v[1]; } }); log(`stools at the island: ${mine.length} -> ${at.length}, from ${E.length} outlines`); } }
}

// A block with each corner that is outside brought in, by a third of its length at most, along whichever of its two sides that takes less from. in_(x, z): inside the house.
export function pulled(B, in_, u) {
  const cs = Math.cos(B.turn), sn = Math.sin(B.turn); let b = { ...B };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const ok = q => in_(q.x + sx * q.w / 2 * cs - sz * q.d / 2 * sn, q.z + sx * q.w / 2 * sn + sz * q.d / 2 * cs); if (ok(b)) continue; let best = null;
    for (const way of ['w', 'd']) for (let o = 0.02 * u; o < b[way] / 3; o += 0.02 * u) { const s = (way === 'w' ? sx : sz) * o / 2, q = { ...b, [way]: b[way] - o, x: b.x - (way === 'w' ? s * cs : -s * sn), z: b.z - (way === 'w' ? s * sn : s * cs) }; if (!ok(q)) continue; if (!best || q.w * q.d > best.w * best.d) best = q; break; }
    if (best) b = best; }
  return b;
}

// How far (x, z) is inside a shape, under 0 outside: exact near its edges, which is where it matters.
const poly = (P, x, z) => { let d = Infinity, c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const A = P[j], B = P[i], dx = B[0] - A[0], dz = B[1] - A[1], t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - A[0] - t * dx, z - A[1] - t * dz)); if ((B[1] > z) !== (A[1] > z) && x < (A[0] - B[0]) * (z - B[1]) / (A[1] - B[1]) + B[0]) c = !c; } return c ? d : -d; };
const block = (B, x, z) => { if (B.p) return poly(B.p, x, z); const cs = Math.cos(B.turn), sn = Math.sin(B.turn), X = Math.abs((x - B.x) * cs + (z - B.z) * sn) - B.w / 2 + B.r, Z = Math.abs(-(x - B.x) * sn + (z - B.z) * cs) - B.d / 2 + B.r; return B.r - Math.hypot(Math.max(X, 0), Math.max(Z, 0)) - Math.min(0, Math.max(X, Z)); };
const reach = B => { if (!B.p) { const r = Math.hypot(B.w, B.d) / 2; return [B.x - r, B.z - r, B.x + r, B.z + r]; } const X = B.p.map(p => p[0]), Z = B.p.map(p => p[1]); return [Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z)]; };

// Inside two faces at once, the edge between them rounded by e.
const eased = (a, b, e) => (e && a < e && b < e ? e - Math.hypot(e - a, e - b) : Math.min(a, b));
// Things as they're made: cushions and arms are round, a table's or a chair's corners eased, worktops and cupboards square. u: about a metre.
const SOFT = [[/^(Sofa|Corner sofa|Armchair|Bed)/, 0.1, 0.08], [/^Beanbag/, 1, 0.3], [/^Suitcase/, 0.08, 0.05], [/^Toilet/, 0.16, 0.05], [/^Chair/, 0.07, 0.03], [/able$/, 0.05, 0], [/^Fridge/, 0.03, 0.02]];
export const softened = (t, u) => { const s = SOFT.find(([k]) => k.test(t.name || '')); return s ? t.blocks.map(b => (b.p || b.cone ? b : { ...b, r: Math.max(b.r, Math.min(s[1] * u, 0.49 * Math.min(b.w, b.d))), e: Math.min(s[2] * u, 0.49 * Math.min(b.w, b.d)) })) : t.blocks; };

// A table, and a chair at one, on four legs: as solid blocks they hid the floor and whatever stood behind them. Only where it's looked at: a print needs them solid.
export const legged = (t, u) => { if (!(t.seat || (/able$/.test(t.name || '') && t.blocks.length === 1 && !t.blocks[0].p && !t.blocks[0].cone && !t.round && !t.solid && t.kind !== 'box' /* the frames couldn't see through it: house 2's TV cabinet, called a low table by its size */))) return t.blocks; const [top, back] = t.blocks, L = 0.05, cs = Math.cos(top.turn), sn = Math.sin(top.turn), at = (i, j) => { const c = L * u + 0.3 * (top.r || 0) /* under a round top too, or it floats */, x = i * (top.w / 2 - c), z = j * (top.d / 2 - c); return { h: top.h - 0.01, x: top.x + x * cs - z * sn, z: top.z + x * sn + z * cs, w: L * u, d: L * u, turn: top.turn, r: 0, e: 0 }; };
  return [...(t.slab ? [] /* js/housetops.js has it */ : [{ ...top, inset: 0, slab: 0, from: top.h - (t.seat ? 0.09 : 0.06) }]), ...(back ? [{ ...back, from: top.h - 0.09 }] : []), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => at(i, j))]; };
// A stair with a railing on its open side (t.rail: which, -1 or 1 across it): posts and a rail to look at, a thin wall as high for a print, which posts would break off
export const railed = (t, u, look) => { if (!t.rail || t.blocks.length < 2) return t.blocks; const S = t.blocks, k = Math.abs(S.at(-1).w - S[0].w) > Math.abs(S.at(-1).d - S[0].d) ? 'w' : 'd', o = k === 'w' ? 'd' : 'w', cs = Math.cos(S[0].turn), sn = Math.sin(S[0].turn), along = b => (k === 'w' ? b.x * cs + b.z * sn : -b.x * sn + b.z * cs), mid = k === 'w' ? -S[0].x * sn + S[0].z * cs : S[0].x * cs + S[0].z * sn, up = Math.sign(along(S.at(-1)) - along(S[0])) || 1, side = mid + t.rail * (S[0][o] / 2 - 0.05 * u);
  const put = (a, long, wide, from, h) => ({ h, from, x: k === 'w' ? a * cs - side * sn : side * cs - a * sn, z: k === 'w' ? a * sn + side * cs : side * sn + a * cs, w: k === 'w' ? long : wide, d: k === 'w' ? wide : long, turn: S[0].turn, r: 0 }), out = [...S];
  S.forEach((b, i) => { const a = along(b) - up * b[k] / 2, run = i + 1 < S.length ? up * (along(S[i + 1]) - up * S[i + 1][k] / 2 - a) : b[k], rise = 0.18; if (!look) { out.push(put(a + up * run / 2, run + 0.03 * u, 0.12 * u, 0, b.h + 0.85)); return; }
    out.push(put(a + up * run / 2, 0.04 * u, 0.04 * u, b.h - 0.02, b.h + 0.84)); for (let j = 0; j < 4; j++) { const y = b.h + (j / 4 - 0.4) * rise + 0.82; out.push(put(a + up * run * (j + 0.5) / 4, run / 4 + 0.01 * u, 0.06 * u, y, y + 0.09)); } }); return out; };
// How much lower a chair's round back is at (x, z) than in its middle, in metres
const arched = (b, x, z, u) => { const X = Math.abs((x - b.x) * Math.cos(b.turn) + (z - b.z) * Math.sin(b.turn)), Z = Math.abs((z - b.z) * Math.cos(b.turn) - (x - b.x) * Math.sin(b.turn)), [e, L] = b.w > b.d ? [X, b.w] : [Z, b.d], r = Math.min(b.arch, 0.49 * L / u), o = Math.min(r, Math.max(0, e / u - (L / 2 / u - r))); return r - Math.sqrt(r * r - o * o); };
// The solid as a function: at(x, y, z) > 0 inside, in the house's own directions. T: the walls' and floor's thickness. blocks: what stands in it.
export function houseSolid(house, { floor, top, T, blocks, h }) {
  const wall = [], tile = 24 * h, tiles = new Map(), all = [];
  // each stretch goes on past its ends as far as the outsides of the two walls that meet there do: T at a square corner, less at a slanted one
  const past = (x, z, dx, dz) => { let e = 0; for (const [ax, az, bx, bz] of house.edges) { const a = Math.hypot(ax - x, az - z) < 0.02 * T, b = Math.hypot(bx - x, bz - z) < 0.02 * T; if (a === b) continue; const L = Math.hypot(bx - ax, bz - az), c = (a ? 1 : -1) * ((bx - ax) * dx + (bz - az) * dz) / L; /* 1: straight on */ if (c < 0.999 && c > -0.999 /* itself */) e = Math.max(e, Math.min(T, T * Math.sqrt((1 - c) / Math.max(1e-6, 1 + c)))); } return e; };
  for (const [ax, az, bx, bz] of house.edges) { const L = Math.hypot(bx - ax, bz - az); if (!L) continue; const dx = (bx - ax) / L, dz = (bz - az) / L, p = past(ax, az, -dx, -dz), q = past(bx, bz, dx, dz); wall.push({ x: (ax + bx + (q - p) * dx) / 2, z: (az + bz + (q - p) * dz) / 2, w: L + p + q, d: 2 * T, turn: Math.atan2(dz, dx), r: 0 }); }
  const inner = house.inner.map(([ax, az, bx, bz, ha, hb]) => { const L = Math.hypot(bx - ax, bz - az); return { x: (ax + bx) / 2, z: (az + bz) / 2, w: L + (ha ? 0 : T), d: T, turn: Math.atan2(bz - az, bx - ax), r: 0, ...(ha && { up: (x, z) => Math.min(top, floor + (ha + (hb - ha) * ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L * L)) * house.u) }) /* a top on a slant, beside stairs (houseknee.js): its height in metres at both ends */ }; });
  const put = (kind, s, box) => all.push({ kind, s, box: box || reach(s) }); for (const s of wall) put(0, s); for (const s of house.cells) put(1, { p: s }); for (const s of inner) put(2, s); for (const s of blocks) put(3, s); if (house.holes) for (const s of house.holes) put(4, s);
  const near = (x, z) => { const i = Math.floor(x / tile), j = Math.floor(z / tile), k = i * 65536 + j; let v = tiles.get(k); if (!v) tiles.set(k, v = all.filter(({ box: b }) => b[0] < (i + 1) * tile + 4 * h && b[2] > i * tile - 4 * h && b[1] < (j + 1) * tile + 4 * h && b[3] > j * tile - 4 * h)); return v; }, far = -4 * h;
  const offWall = (x, z) => Math.sqrt(Math.min(...[...house.edges, ...house.inner].map(([ax, az, bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2; })));
  // everything but the height, for one spot of the floor: { foot, w (how far in the outer wall), stand: [how far in, up to, ...] }
  const spot = (x, z) => {
    let band = far, room = false, foot = far; const stand = []; for (const { kind, s } of near(x, z)) { const v = block(s, x, z); if (kind === 0) band = Math.max(band, v); else if (kind === 1) room = room || v > 0; else if (kind === 4) foot = Math.max(foot, v); else if (v > far) { const up = kind === 2 ? (s.up ? s.up(x, z) : top) : floor + (s.h - (s.arch ? arched(s, x, z, house.u) : 0)) * house.u; /* a tree comes to a point; a table's top stands out over its foot, on a slant that prints */ if (s.cone) stand.push(v, up - (s.h * house.u) * (1 - Math.max(0, v) / s.r), 0, 0, 0, -Infinity); else stand.push(v, up, kind === 3 && s.inset ? s.inset * house.u : 0, kind === 3 && s.inset ? up - s.slab * house.u : 0, s.e || 0, s.from ? floor + (s.from - (s.hang ? Math.max(0, 1.15 * (s.hang - offWall(x, z) / house.u)) : 0)) * house.u : -Infinity); } }
    // the rooms' cells meet along lines inside a room: how far in is measured to the walls, not to those
    let d = 4 * h; for (const [ax, az, bx, bz] of house.edges) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), q = (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2; if (q < d * d) d = Math.sqrt(q); }
    if (!room && d > 1e-3 * h) room = house.cells.some(P => poly(P, x, z) > -1e-3 * h); const r = room ? d : -d; foot = Math.max(foot, r, band); return { foot, w: Math.min(band, -r), stand };
  };
  const up = (s, y) => { let a = Math.min(s.w, top - y), t = far; for (let k = 0; k < s.stand.length; k += 6) t = Math.max(t, Math.min(y - s.stand[k + 5], eased(s.stand[k] - Math.max(0, Math.min(s.stand[k + 2], s.stand[k + 3] - y)), s.stand[k + 1] - y, s.stand[k + 4]))); return Math.min(Math.max(a, Math.min(t, s.foot), Math.min(s.foot, floor - y)), y - (floor - T)); };
  let lx, lz, last; const at = (x, y, z) => { if (x !== lx || z !== lz) { last = spot(x, z); lx = x; lz = z; } return up(last, y); };
  at.foot = (x, z) => spot(x, z).foot; at.fill = (f, N, lo) => { for (let z = 0; z < N[2]; z++) for (let x = 0; x < N[0]; x++) { const s = spot(lo[0] + x * h, lo[2] + z * h); for (let y = 0; y < N[1]; y++) f[x + N[0] * (y + N[1] * z)] = up(s, lo[1] + y * h); } };
  return at;
}

// For mesh.js surfaceNets: a cell's vertex where the solid's own faces meet, so edges come out as edges. Where the grid no longer holds the solid's
// surface (hollowed, or a joint cut in it) the usual middle.
export function crisp(solid, lo, h) {
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], e = 0.02 * h;
  return ([x, y, z], vals, mean) => {
    let flat = true; for (let k = 0; k < 3 && flat; k++) { const b = 1 << k; let lo = Infinity, hi = -Infinity; for (let i = 0; i < 8; i++) if (!(i & b)) { const g = vals[i | b] - vals[i]; if (g < lo) lo = g; if (g > hi) hi = g; } flat = hi - lo < 1e-3 * h; } if (flat) return null; // one plane: the middle is on it
    let a = 1e-3, b = 0, c = 0, d = 1e-3, f = 0, g = 1e-3, r0 = 0, r1 = 0, r2 = 0;
    for (const [i, j] of E) {
      if ((vals[i] > 0) === (vals[j] > 0)) continue; const place = t => [0, 1, 2].map(k => { const u = (i >> k) & 1, v = (j >> k) & 1; return u + t * (v - u); }), there = p => [lo[0] + (x + p[0]) * h, lo[1] + (y + p[1]) * h, lo[2] + (z + p[2]) * h], in_ = t => solid(...there(place(t)));
      let t = vals[i] / (vals[i] - vals[j]); if (Math.abs(in_(t)) > 0.02 * h) { if ((in_(0) > 0) !== (vals[i] > 0) || (in_(1) > 0) !== (vals[j] > 0)) return null; let q = 0, r = 1; for (let k = 0; k < 9; k++) { t = (q + r) / 2; if ((in_(t) > 0) === (vals[i] > 0)) q = t; else r = t; } } // where a slanted side meets the floor the crossing isn't where a straight line puts it: the edge came out as teeth
      const p = place(t), [X, Y, Z] = there(p);
      const n = [solid(X + e, Y, Z) - solid(X - e, Y, Z), solid(X, Y + e, Z) - solid(X, Y - e, Z), solid(X, Y, Z + e) - solid(X, Y, Z - e)], L = Math.hypot(...n); if (!(L > e)) continue; for (let k = 0; k < 3; k++) n[k] /= L;
      const q = n[0] * (p[0] - mean[0]) + n[1] * (p[1] - mean[1]) + n[2] * (p[2] - mean[2]); a += n[0] * n[0]; b += n[0] * n[1]; c += n[0] * n[2]; d += n[1] * n[1]; f += n[1] * n[2]; g += n[2] * n[2]; r0 += n[0] * q; r1 += n[1] * q; r2 += n[2] * q;
    }
    const D = a * (d * g - f * f) - b * (b * g - c * f) + c * (b * f - c * d); if (Math.abs(D) < 1e-12) return null;
    const v = [(r0 * (d * g - f * f) - b * (r1 * g - f * r2) + c * (r1 * f - d * r2)) / D, (a * (r1 * g - f * r2) - r0 * (b * g - c * f) + c * (b * r2 - r1 * c)) / D, (a * (d * r2 - r1 * f) - b * (b * r2 - r1 * c) + r0 * (b * f - c * d)) / D];
    return v.map((q, k) => Math.max(-0.05, Math.min(1.05, mean[k] + q)));
  };
}

// ---- the model ----
// What a thing most likely is, from its size alone (metres); the page shows it with a picture, so a wrong guess can be seen.
// A swell in a long walk's floor stands 30 cm high to the depth, and house 1's hall got a bed 3 m long. Low things found by their height alone are left out where the frames say floor or rug.
const GROUND = [118, 190, 200], WALLS = [112, 171, 172, 173, 174, 175, 176, 177, 180, 181, 199];
export function bare(T, maps, shape, plan, log) {
  const votes = new Map(), low = T.filter(t => t.kind === 'box' || (!t.name && t.tall < 0.5)), n = low.map(() => [0, 0]); if (!low.length) return T;
  places(maps, shape, plan, (x, z, y, g, f, w, k) => { if (y < 0.7) low.forEach((t, i) => { if (t.blocks.some(b => inBlock(b, x, z))) { if (t.kind === 'box') { const v = votes.get(t) || {}, q = maps[f].segs[w].k; v[q] = (v[q] || 0) + k; votes.set(t, v); } n[i][GROUND.includes(maps[f].segs[w].k) || (t.kind === 'box' && WALLS.includes(maps[f].segs[w].k)) ? 0 : 1] += k; } }); }, 3);
  // what the frames call a table is one, whatever stands on it: a lamp and a picture over it had made a pillar of it
  for (const t of low) if (t.kind === 'box') { const v = votes.get(t) || {}, sum = Object.values(v).reduce((s, x) => s + x, 0); if (sum > 8 && (v[189] || 0) + (v[67] || 0) > 0.45 * sum && Math.max(t.w, t.d) > 0.4) { t.name = 'Table'; if (t.tall > 0.85) t.tall = t.blocks[0].h = 0.78; } }
  return T.filter(t => { const v = n[low.indexOf(t)]; if (!v || v[0] <= (t.kind === 'box' && t.tall >= 0.5 ? 2.5 : 1) * v[1]) return true; log(`nothing at ${t.w.toFixed(1)}x${t.d.toFixed(1)}x${t.tall.toFixed(2)}: the frames see floor or wall there (${Math.round(v[0])} to ${Math.round(v[1])})`); return false; });
}
export function nameOf({ name, blocks, tall, area, w, d }) {
  if (name) return name; // made out in the frames (js/houseseen.js)
  const long = Math.max(w, d), wide = area / Math.max(0.1, long), low = Math.min(...blocks.map(b => b.h));
  if (tall > 1.5) return long > 1.4 ? 'Tall cupboards' : 'Tall unit'; if (tall > 1.12) return area < 0.35 ? 'Lamp or stand' : 'Shelf or cabinet';
  if (blocks.length > 1 && tall > 0.55 && low < 0.62 && area > 0.5) return long > 1.4 ? 'Sofa' : 'Chair'; if (tall < 0.28) return 'Low thing';
  if (tall < 0.62) return area > 1.6 ? 'Sofa or bed' : area > 0.35 ? 'Low table' : 'Stool'; if (tall < 0.8) return area > 0.7 ? 'Table' : 'Chair'; return long > 1.3 && wide < 1.3 ? 'Counter' : area > 0.6 ? 'Table or island' : 'Chair or stand';
}
// js/room-mesh.js roomMesh for a house whose shape is known (shape.house, made with the scan): the same options and the same answer, from the shape alone.
export function houseMesh(shape, { surfaceNets, windsOutward }, { res = 300, wall = 0.03, floorPlan = false, massing = false, post = null, keep = false, onProgress = () => {} } = {}) {
  const { ax, planes } = shape, house = stripClosed(shape.house), P = (a, s) => planes.find(p => p.axis === a && p.side === s).at, ends = [0, 1, 2].map(a => [P(a, -1), P(a, 1)]), high = ends[1][1] - ends[1][0], floor = ends[1][0], top = ends[1][1] - 0.028 * shape.size;
  const T0 = wall * high, E0 = 1.42 * T0, h0 = Math.max(ends[0][1] - ends[0][0] + 2 * E0, top - floor + T0, ends[2][1] - ends[2][0] + 2 * E0) / res, T = Math.max(T0, 1.65 * h0); // keep walls >= 1.65 voxels thick so low-res previews never pinch shut
  const E = 1.42 * T /* how far a sharp corner's walls stick out, or the grid cut its tip open */, lo0 = [ends[0][0] - E, floor - T, ends[2][0] - E], hi0 = [ends[0][1] + E, top, ends[2][1] + E], h = Math.max(...hi0.map((v, a) => v - lo0[a])) / res, lo = lo0.map(v => v - 2.5 * h), N = hi0.map((v, a) => Math.ceil((v - lo[a]) / h) + 3), [NX, NY, NZ] = N;
  let things = null; if (!floorPlan) { const choice = massing?.things || {}; things = house.things.map(t => { const name = nameOf(t); return { ...t, name, blocks: massing && !massing.look ? railed({ ...t, blocks: softened({ ...t, name }, house.u) }, house.u, false) : railed({ ...t, blocks: legged({ ...t, name, blocks: softened({ ...t, name }, house.u) }, house.u) }, house.u, true), how: choice.all ?? 'in' }; }); for (const c of choice.at || []) { const [d, t] = things.map(t => [Math.hypot(c.x - t.x, c.z - t.z), t]).sort((a, b) => a[0] - b[0])[0] || []; if (d < 0.12 * high) t.how = c.how; } }
  let slabs = []; if (things && massing?.look) { const n = things.filter(t => t.how === 'in'), r = tops(n.map(t => ({ ...house.things.find(q => q.id === t.id), name: t.name })), house), of = new Map(r.things.map(t => [t.id, t])); slabs = r.slabs; for (const t of n) { const q = of.get(t.id), was = house.things.find(w => w.id === t.id); if (q.slab) t.blocks = legged({ ...q, blocks: softened(q, house.u) }, house.u); else if (q.blocks !== was.blocks) t.blocks = q.blocks; } }
  const solid = houseSolid(house, { floor, top, T, h, blocks: (things || []).filter(t => t.how === 'in').flatMap(t => (massing?.look ? t.blocks : t.blocks.map(b => (b.from > 0.3 && !b.p ? { ...b, hang: Math.min(b.w, b.d) / house.u } : b)))) /* what hangs on a wall slopes into it underneath, or a printer would need supports there */ }), field = new Float32Array(NX * NY * NZ); solid.fill(field, N, lo); onProgress(0.4);
  const cut = things && massing?.look?.length ? carve({ field, NX, NY, NZ, lo, h }, shape, floor, things.filter(t => t.how === 'in'), massing.look) : null, exact = crisp(solid, lo, h); if (cut) dropLoose({ field, NX, NY, NZ, h });
  const place = cut ? (c, ...r) => { const i = c[0] + c[1] * NX + c[2] * NX * NY; for (let k = 0; k < 8; k++) if (cut[i + (k & 1) + ((k >> 1) & 1) * NX + (k >> 2) * NX * NY]) return null; return exact(c, ...r); } : exact;
  const report = post?.({ field, NX, NY, NZ, lo, h }), net = (f, n, at, s, to = crisp(s, at, h), cell = h) => { const h = cell; const { P, T } = surfaceNets(f, ...n, at, h, 0, () => [0, 0, 0], to), m = { positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(T), cell: h }; m.outward = windsOutward(m, f, ...n, at, h); Object.assign(m, flatten(m, { near: 0.004 * h })); m.colors = new Float32Array(m.positions.length); return m; };
  const piece = withSlabs(net(field, N, lo, solid, place), slabs, floor, house.u); onProgress(0.8); if (report) piece.print = report; if (keep) piece.grid = { field, NX, NY, NZ, lo, h };
  piece.room = { ax, ends, wall: T, top, house, rgb: house.rgb || [0.86, 0.85, 0.83] };
  const back = p => { for (let i = 0; i < p.length; i += 3) { const a = p[i], b = p[i + 1], c = p[i + 2]; for (let k = 0; k < 3; k++) p[i + k] = a * ax[0][k] + b * ax[1][k] + c * ax[2][k]; } }, flip = dot(ax[0], [ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1], ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2], ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]]) < 0;
  if (things) {
    const of = new Int32Array(NX * NZ), up = new Float32Array(NX * NZ); // the room from above, for the page's picture
    for (const t of things) {
      const R = t.blocks.map(reach), a = [Math.min(...R.map(r => r[0])), Math.min(...R.map(r => r[1]))], b = [Math.max(...R.map(r => r[2])), Math.max(...R.map(r => r[3]))];
      for (let z = Math.max(0, Math.floor((a[1] - lo[2]) / h)); z < Math.min(NZ, (b[1] - lo[2]) / h + 1); z++) for (let x = Math.max(0, Math.floor((a[0] - lo[0]) / h)); x < Math.min(NX, (b[0] - lo[0]) / h + 1); x++) for (const B of t.blocks) if (block(B, lo[0] + x * h, lo[2] + z * h) > 0 && B.h * house.u > up[x + z * NX]) { up[x + z * NX] = B.h * house.u; of[x + z * NX] = t.id; }
      if (t.how !== 'apart') continue; // pieces of their own, ready for the printer (js/house-furniture.js)
      t.parts = furnitureParts(t, { u: house.u, floor, mm: massing.mm || 1000 / 48 / house.u, bed: massing.bed, tools: { block, eased, legged, net: (f, n, at, s, h) => net(f, n, at, s, crisp(s, at, h), h) } });
      for (const q of t.parts) { q.mesh.room = piece.room; back(q.mesh.positions); if (flip) q.mesh.outward = !q.mesh.outward; q.along = [0, 1, 2].map(k => q.dir[0] * ax[0][k] + q.dir[1] * ax[2][k]); } t.mesh = t.parts[0]?.mesh;
    }
    piece.things = Object.assign(things, { of, top: up, NX, NZ, lo, h, floorY: floor });
  }
  back(piece.positions); if (flip) piece.outward = !piece.outward; onProgress(1); return piece;
}
// The ceiling as a flat lid the shape of the house, in n[0] x n[1] tiles, each a mesh in the splat's own directions. room: houseMesh's.
export function houseLid({ ax, ends, wall: T, house }, { surfaceNets, windsOutward }, n) {
  const a = [ends[0][0] - T, ends[2][0] - T], L = [ends[0][1] + T - a[0], ends[2][1] + T - a[1]], h = Math.min(T / 2.5, Math.max(...L) / 200), s = houseSolid(house, { floor: 0, top: 1, T, h, blocks: [] }), y0 = ends[1][1], out = [];
  for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    const x = [i, i + 1].map(v => a[0] + L[0] * v / n[0]), z = [j, j + 1].map(v => a[1] + L[1] * v / n[1]), one = (X, Y, Z) => Math.min(s.foot(X, Z), X - x[0], x[1] - X, Z - z[0], z[1] - Z, Y - y0, y0 + T - Y), lo = [x[0] - 2.5 * h, y0 - 2.5 * h, z[0] - 2.5 * h], N = [x[1] - x[0], T, z[1] - z[0]].map(v => Math.ceil(v / h) + 6), f = new Float32Array(N[0] * N[1] * N[2]);
    for (let c = 0; c < N[2]; c++) for (let q = 0; q < N[0]; q++) { const X = lo[0] + q * h, Z = lo[2] + c * h, foot = Math.min(s.foot(X, Z), X - x[0], x[1] - X, Z - z[0], z[1] - Z); for (let b = 0; b < N[1]; b++) { const Y = lo[1] + b * h; f[q + N[0] * (b + N[1] * c)] = Math.min(foot, Y - y0, y0 + T - Y); } }
    const { P, T: F } = surfaceNets(f, ...N, lo, h, 0, () => [0, 0, 0], crisp(one, lo, h)); if (!F.length) continue; const m = { positions: Float32Array.from(P), colors: new Float32Array(P.length).fill(0.92), indices: Uint32Array.from(F) }; m.outward = windsOutward(m, f, ...N, lo, h);
    if (dot(ax[0], [ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1], ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2], ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]]) < 0) m.outward = !m.outward; for (let k = 0; k < m.positions.length; k += 3) { const q = m.positions.slice(k, k + 3); for (let c = 0; c < 3; c++) m.positions[k + c] = q[0] * ax[0][c] + q[1] * ax[1][c] + q[2] * ax[2][c]; } out.push(m);
  }
  return out;
}
// Whether a place in the room's own directions is on the outside or the rim of the walls (for room-mesh.js roomOutside).
export const outsideHouse = ({ house, wall, top, ends }, [x, y, z]) => y > top - 0.1 * wall || y < ends[1][0] - 0.35 * wall || !house.cells.some(P => poly(P, x, z) > -0.35 * wall);

// ax: the house's own directions (houseShape's). Depth put on the house's own planes: where a frame's depth is within 9% of a wall, the floor or the ceiling and faces its way, it's that plane's exactly.
// Depth measured from a picture wavers by some cm, and a plain wall trained on it stayed a cloud one could see through. Returns the share of the frame put right.
export function ontoPlanes(m, { ax }, plan, over = () => 0, above = () => 0) { // over(x, z), above(x, z): how far over the plan's floor and ceiling the scan's own lie there (houseair.js floorAt)
  const { R, t, w, h, depth } = m, C = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])), c = ax.map(a => dot(a, C)), M = ax.map(a => [dot(R.slice(0, 3), a), dot(R.slice(3, 6), a), dot(R.slice(6, 9), a)]), floor = plan.floor, u = plan.u, S = [];
  S.push({ n: [0, 1, 0], at: floor, low: true }, { n: [0, -1, 0], at: -(floor + plan.H), high: true }); for (const q of plan.walls) { const g = q.d * Math.PI / 4, n = [Math.cos(g), 0, Math.sin(g)]; S.push({ n: n.map(v => v * q.front), at: q.front * (q.at + n[0] * plan.mid[0] + n[2] * plan.mid[1]), g, a: q.a, b: q.b, wall: true }); }
  const e = Math.max(2, Math.round(w / 90)), out = depth.slice(), flat = m.flat = new Uint8Array(w * h), X = new Float32Array(3 * w * h); let put = 0; // X: from the camera to each place seen, along the house's directions
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const a = (x + 0.5 - m.cx) / m.fx, b = (y + 0.5 - m.cy) / m.fy, z = depth[i]; for (let k = 0; k < 3; k++) X[3 * i + k] = z * (M[k][0] * a + M[k][1] * b + M[k][2]); }
  m.flats = S.map(f => ({ n: f.n, at: f.at, over: f.low ? over : f.high ? (x, z) => -above(x, z) : null })); // flat: which plane a place was put on, if it lay near it: 12 cm, a ceiling 35 (houseair.js)
  const s = S.map((f, i) => ({ ...f, i, n0: f.n[0], n1: f.n[1], n2: f.n[2], gap: f.at - dot(f.n, c), sn: f.wall ? Math.sin(f.g) : 0, cs: f.wall ? Math.cos(f.g) : 0 })).filter(f => f.gap < 0); // the camera is in front of it
  for (let y = e; y < h - e; y++) for (let x = e; x < w - e; x++) {
    const i = y * w + x; if (!(depth[i] > 0)) continue; const l = 3 * (i - e), r = 3 * (i + e), a = 3 * (i - e * w), b = 3 * (i + e * w), o = 3 * i, px = X[r] - X[l], py = X[r + 1] - X[l + 1], pz = X[r + 2] - X[l + 2], qx = X[b] - X[a], qy = X[b + 1] - X[a + 1], qz = X[b + 2] - X[a + 2]; let nx = py * qz - pz * qy, ny = pz * qx - px * qz, nz = px * qy - py * qx; const dx = X[o], dy = X[o + 1], dz = X[o + 2]; let L = Math.sqrt(nx * nx + ny * ny + nz * nz); if (!L) continue; if (nx * dx + ny * dy + nz * dz > 0) L = -L; nx /= L; ny /= L; nz /= L;
    let best = 0.09, to = 0, by = 0; for (const f of s) { if (f.n0 * nx + f.n1 * ny + f.n2 * nz < 0.82) continue; const along = f.n0 * dx + f.n1 * dy + f.n2 * dz; if (along >= 0) continue; let k = f.gap / along; if (f.low) k = (f.gap + over(c[0] + k * dx, c[2] + k * dz)) / along; else if (f.high) k = (f.gap - above(c[0] + k * dx, c[2] + k * dz)) / along; let off = k > 1 ? k - 1 : 1 - k; if (f.high && off * -along < 0.22 * u) off *= 0.3; /* a ceiling by its height: 9% of the way up to it is only 10 cm, and the worst ones stayed */ if (off >= best) continue; if (f.wall) { const v = -(c[0] + k * dx - plan.mid[0]) * f.sn + (c[2] + k * dz - plan.mid[1]) * f.cs; if (v < f.a - 0.1 * u || v > f.b + 0.1 * u) continue; } best = off; to = k * depth[i]; by = Math.abs((k - 1) * along) < (f.high ? 0.35 : 0.12) * u ? f.i + 1 : 0; }
    if (to) { out[i] = to; put++; flat[i] = by; }
  }
  depth.set(out); return put / (w * h);
}
