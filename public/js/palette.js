// Only colours that were filmed (2026-12-25). Where a scan has several layers of splats, training paints one purple and the next green: from the filmer's place they
// add up to a beige wall, a step aside they come apart as coloured flecks. In house 1 that was 27 to 37% of all the splats' area. At the end each splat whose colour
// (red and blue against green, at its brightness) hardly occurs in the frames gets the nearest one that does. Its brightness stays.
const C0 = 0.28209479177387814, STEP = 12 / 255, bin = (r, g, b) => [Math.max(0, Math.min(4, Math.floor((r + g + b) / 3 * 5))), Math.round((r - g) / STEP), Math.round((b - g) / STEP)];

// frames: [{ rgb: 0 to 1, under 0 where nothing is learnt }]. Returns five lists, dark to bright, of the [red - green, blue - green] steps filmed, or null.
export function palette(frames, { least = 1e-4, most = 2e6 } = {}) {
  const has = new Map(); let all = 0, px = 0; for (const f of frames) px += (f.rgb?.length || 0) / 3; if (!px) return null; const step = 3 * Math.max(1, Math.round(px / most));
  for (const { rgb } of frames) for (let o = 0; rgb && o + 2 < rgb.length; o += step) { if (rgb[o] < 0) continue; const k = bin(rgb[o], rgb[o + 1], rgb[o + 2]).join(); has.set(k, (has.get(k) || 0) + 1); all++; }
  if (all < 1000) return null;
  const near = new Map(); for (const [k, n] of has) { const [l, u, v] = k.split(',').map(Number); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const q = `${l},${u + a},${v + b}`; near.set(q, (near.get(q) || 0) + n); } }
  const P = [[], [], [], [], []]; for (const [k, n] of near) if (n >= least * all) { const [l, u, v] = k.split(',').map(Number); P[l].push([u, v]); }
  const full = [0, 1, 2, 3, 4].filter(l => P[l].length); return full.length ? P.map((p, l) => (p.length ? p : P[full.reduce((m, k) => (Math.abs(k - l) < Math.abs(m - l) ? k : m))])) : null; // brighter than anything filmed: as the brightest
}
// The raw splats' numbers (filterPly), changed in place. Returns how many were.
export function onlyFilmed(d, n, st, names, P) {
  const at = names.indexOf('f_dc_0'), memo = new Map(); let changed = 0; if (at < 0) return 0;
  for (let i = 0, o = at; i < n; i++, o += st) {
    const r = 0.5 + C0 * d[o], g = 0.5 + C0 * d[o + 1], b = 0.5 + C0 * d[o + 2]; if (!Number.isFinite(r + g + b)) continue;
    const [l, u, v] = bin(r, g, b), k = `${l},${u},${v}`; let to = memo.get(k);
    if (to === undefined) { let m = Infinity; for (const q of P[l]) { const a = q[0] - u, c = q[1] - v, e = a * a + c * c - a * c; if (e < m) { m = e; to = q; } } if (!m) to = null; memo.set(k, to); }
    if (!to) continue;
    const y = (r + g + b) / 3 - (to[0] + to[1]) * STEP / 3; d[o] = (y + to[0] * STEP - 0.5) / C0; d[o + 1] = (y - 0.5) / C0; d[o + 2] = (y + to[1] * STEP - 0.5) / C0; changed++;
  }
  return changed;
}
