// A room seen from above as shapes to draw and tap: js/room-page.js and the app's RoomCard.swift. A house's come with its scan (shape.house, js/house.js),
// before any model is made; an older scan's are what its model found (list: js/room-print.js thingsOf) as plain rectangles.
import { nameOf } from './house.js?v=57';
const HIGH = 2.5; // the room's height taken as this many metres till it's measured: the page puts sizes right

// { w, h, cells: [[[x, y]]], walls: [[x, y, x, y]], things: [{ id, name, x, z (its place in the scan, for a choice), w, d, tall, area, small, shapes: [{ p: [[x, y]], h }] }] }: x to the right, y down, in metres
export function planOf(shape, list = null) {
  const at = (a, s) => shape.planes.find(p => p.axis === a && p.side === s)?.at, H = shape.house; if (at(0, -1) == null || at(0, 1) == null || at(2, -1) == null || at(2, 1) == null || (!H && !list?.length)) return null;
  const [X, U, Z] = shape.ax, u = H ? H.u * 2.6 / HIGH : (at(1, 1) - at(1, -1)) / HIGH, flip = X[0] * (U[1] * Z[2] - U[2] * Z[1]) + X[1] * (U[2] * Z[0] - U[0] * Z[2]) + X[2] * (U[0] * Z[1] - U[1] * Z[0]) < 0, M = 0.2;
  const lo = [at(0, -1), at(2, -1)], hi = [at(0, 1), at(2, 1)], r = v => Math.round(v * 1000) / 1000, pt = ([x, z]) => [r((x - lo[0]) / u + M), r((flip ? hi[1] - z : z - lo[1]) / u + M)], box = [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]].map(pt);
  const ring = B => { if (B.p) return B.p; const c = Math.cos(B.turn), s = Math.sin(B.turn), q = []; for (const [sx, sz, a] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let k = 0; k <= (B.r ? 6 : 0); k++) { const g = (a + k / 6) * Math.PI / 2, x = sx * (B.w / 2 - B.r) + B.r * Math.cos(g), z = sz * (B.d / 2 - B.r) + B.r * Math.sin(g); q.push([B.x + x * c - z * s, B.z + x * s + z * c]); } return q; };
  const things = (H ? H.things.map(t => ({ ...t, name: nameOf(t), w: t.w * HIGH / 2.6, d: t.d * HIGH / 2.6, tall: t.tall * HIGH / 2.6, blocks: [...t.blocks].sort((a, b) => a.h - b.h) })) : list.map(t => ({ ...t, name: t.name || (t.wall ? 'Wall or tall unit' : 'Furniture'), blocks: [{ x: t.x, z: t.z, w: t.w * u, d: t.d * u, turn: 0, r: 0, h: t.tall }] })))
    .map(({ id, name, x, z, w, d, tall, area, blocks }) => ({ id, name, x, z, w: r(w), d: r(d), tall: r(tall), area, small: !H && area < 0.25, // what the video named is no clutter: the chairs round a table show too
        shapes: blocks.map(b => ({ p: ring(b).map(pt), h: b.h })) })).sort((a, b) => b.area - a.area);
  // names on the picture, the biggest things first, none over another: { text, x, y }, each `label` high
  const wide = (hi[0] - lo[0]) / u + 2 * M, label = r(Math.min(0.03 * wide, 0.4)), labels = [], put = (text, [x, y]) => { const w = 0.56 * label * text.length; if (x < w / 2 || x > wide - w / 2 || labels.some(l => l.text === text && Math.hypot(l.x - x, l.y - y) < 1 || Math.abs(l.x - x) < (l.w + w) / 2 && Math.abs(l.y - y) < 1.15 * label)) return; labels.push({ text, x: r(x), y: r(y), w }); };
  for (const [a, b, c, d] of H?.closed || []) put('Not filmed', pt([(a + c) / 2, (b + d) / 2])); // a room the plan leaves space for (js/houseclosed.js)
  if (H) { const name = t => { const P = t.shapes.flatMap(s => s.p), mid = a => (Math.min(...P.map(p => p[a])) + Math.max(...P.map(p => p[a]))) / 2; put(t.name, [mid(0), mid(1)]); }, big = things.filter(t => t.area > 0.5), top = t => /ounter|cupboard/.test(t.name); big.filter(t => !top(t)).forEach(name); for (const s of H.spots || []) put(s.name, pt([s.x, s.z])); big.filter(top).forEach(name); }
  return { label, labels: labels.map(({ text, x, y }) => ({ text, x, y })), w: r((hi[0] - lo[0]) / u + 2 * M), h: r((hi[1] - lo[1]) / u + 2 * M), cells: H ? H.cells.map(c => c.map(pt)) : [box], walls: H ? [...H.edges, ...H.inner].map(e => [...pt([e[0], e[1]]), ...pt([e[2], e[3]])]) : box.map((p, i) => [...p, ...box[(i + 1) % 4]]), things };
}
