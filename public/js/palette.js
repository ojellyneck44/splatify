// Only colours that were filmed (2026-12-25). Where a scan has several layers of splats, training paints one purple and the next green: from the filmer's place they
// add up to a beige wall, a step aside they come apart as coloured flecks. In house 1 that was 27 to 37% of all the splats' area. At the end each splat whose colour
// (red and blue against green, at its brightness) hardly occurs in the frames gets the nearest one that does. Its brightness stays.
const C0 = 0.28209479177387814, STEP = 12 / 255, bin = (r, g, b) => [Math.max(0, Math.min(4, Math.floor((r + g + b) / 3 * 5))), Math.round((r - g) / STEP), Math.round((b - g) / STEP)];

// Only the plain parts of the frames, for the larger splats (2026-12-29): one over 2 cm (one sigma, so some 8 cm across) stands for a stretch of wall, floor or ceiling, never for the small pink thing that let pink walls through.
// A spot is plain if the picture is the same colour a 24th of its width away on all four sides. frames: with their width, w
export const plain = frames => frames.map(({ rgb, w }) => { if (!rgb?.length || !w) return { rgb: [] }; const h = rgb.length / 3 / w, k = Math.max(2, Math.round(w / 24)), out = [], far = (o, q) => rgb[q] < 0 || Math.max(Math.abs(rgb[q] - rgb[o]), Math.abs(rgb[q + 1] - rgb[o + 1]), Math.abs(rgb[q + 2] - rgb[o + 2])) > 0.05;
  for (let y = k; y < h - k; y += 4) for (let x = k; x < w - k; x += 4) { const o = 3 * (y * w + x); if (rgb[o] < 0 || far(o, o - 3 * k) || far(o, o + 3 * k) || far(o, o - 3 * k * w) || far(o, o + 3 * k * w)) continue; out.push(rgb[o], rgb[o + 1], rgb[o + 2]); } return { rgb: out }; });

// frames: [{ rgb: 0 to 1, under 0 where nothing is learnt }]. spread: how many steps beside a filmed hue still count. Returns five lists, dark to bright, of the [red - green, blue - green] steps filmed, or null.
export function palette(frames, { least = 1e-4, most = 2e6, spread = 1 } = {}) {
  const has = new Map(); let all = 0, px = 0; for (const f of frames) px += (f.rgb?.length || 0) / 3; if (!px) return null; const step = 3 * Math.max(1, Math.round(px / most));
  for (const { rgb } of frames) for (let o = 0; rgb && o + 2 < rgb.length; o += step) { if (rgb[o] < 0) continue; const k = bin(rgb[o], rgb[o + 1], rgb[o + 2]).join(); has.set(k, (has.get(k) || 0) + 1); all++; }
  if (all < 1000) return null;
  const near = new Map(); for (const [k, n] of has) { const [l, u, v] = k.split(',').map(Number); for (let a = -spread; a <= spread; a++) for (let b = -spread; b <= spread; b++) { const q = `${l},${u + a},${v + b}`; near.set(q, (near.get(q) || 0) + n); } }
  const P = [[], [], [], [], []]; for (const [k, n] of near) if (n >= least * all) { const [l, u, v] = k.split(',').map(Number); P[l].push([u, v]); }
  const full = [0, 1, 2, 3, 4].filter(l => P[l].length); return full.length ? P.map((p, l) => (p.length ? p : P[full.reduce((m, k) => (Math.abs(k - l) < Math.abs(m - l) ? k : m))])) : null; // brighter than anything filmed: as the brightest
}
// The palette for the larger splats: only hues filmed on plain surfaces themselves, not the ones a step beside them, as mauve lies right beside grey. A strong one (over 3 steps) needs a seventh as much of it, or a red stop sign turned brown
export function plainPalette(frames) {
  const F = plain(frames), P = palette(F, { least: 2e-3, spread: 0 }), some = palette(F, { least: 3e-4, spread: 0 }); if (!P || !some) return P;
  return P.map((p, l) => { const has = new Set(p.map(String)); return p.concat(some[l].filter(q => !has.has(String(q)) && Math.max(Math.abs(q[0]), Math.abs(q[1]), Math.abs(q[0] - q[1])) > 3)); });
}
// The raw splats' numbers (filterPly), changed in place. Returns how many were. big: { P, over }: the palette for splats over that size both ways
export function onlyFilmed(d, n, st, names, all, big = null) {
  const at = names.indexOf('f_dc_0'), sc = names.indexOf('scale_0'), least = big?.P && sc >= 0 ? Math.log(big.over) : Infinity, memos = [new Map(), new Map()]; let changed = 0; if (at < 0) return 0;
  for (let i = 0, o = at; i < n; i++, o += st) {
    const r = 0.5 + C0 * d[o], g = 0.5 + C0 * d[o + 1], b = 0.5 + C0 * d[o + 2]; if (!Number.isFinite(r + g + b)) continue;
    const S = o - at + sc, wide = least < Infinity && (d[S] > least) + (d[S + 1] > least) + (d[S + 2] > least) > 1, P = wide ? big.P : all, memo = memos[+wide];
    const [l, u, v] = bin(r, g, b), k = `${l},${u},${v}`; let to = memo.get(k);
    if (to === undefined) { let m = Infinity; for (const q of P[l]) { const a = q[0] - u, c = q[1] - v, e = a * a + c * c - a * c; if (e < m) { m = e; to = q; } } if (!m) to = null; memo.set(k, to); }
    if (!to) continue;
    const y = (r + g + b) / 3 - (to[0] + to[1]) * STEP / 3; d[o] = (y + to[0] * STEP - 0.5) / C0; d[o + 1] = (y - 0.5) / C0; d[o + 2] = (y + to[1] * STEP - 0.5) / C0; changed++;
  }
  return changed;
}
