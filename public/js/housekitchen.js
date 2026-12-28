// Cupboards hung on a wall over a worktop, with the open strip between the two, and what stands under them (2026-12-27). Until then a wall was drawn at the upper cupboards' fronts, so they
// came out as a picture on it, and where a stove stood under a microwave the two were one box as tall as a fridge.
// things: seenThings()' (pts: x, z, metres over the floor, weight); walls: { n, at, a, b, g }; along(w, x, z) and spot(w, along, out in metres) between the plan and a wall; open(w, along): a room is before it.
const pick = (a, q) => { const s = Float32Array.from(a).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; }, keep = (v, a, b) => Math.max(a, Math.min(b, v)), STEP = 0.2;
export function kitchen(things, walls, u, { along, spot, open }, log = () => {}) {
  const K = things.filter(t => ['cabinet', 'oven', 'counter', 'fridge'].includes(t.kind)), found = [];
  for (const w of walls) {
    const B = new Map(), s = STEP * u; for (const t of K) for (let i = 0; i < t.pts.length; i += 4) {
      const x = t.pts[i], z = t.pts[i + 1], y = t.pts[i + 2], out = (w.n[0] * x + w.n[1] * z - w.at) / u; if (out < -0.4 || out > 0.95) continue; const a = along(w, x, z); if (a < w.a || a > w.b) continue;
      const k = Math.floor(a / s); let b = B.get(k); if (!b) B.set(k, b = { low: [], gap: [], high: [], up: [], door: [], n: 0, fridge: 0, ovenLow: 0, ovenHigh: 0, mid: 0 }); b.n++; if (t.kind === 'fridge') { b.fridge++; continue; }
      if (t.kind === 'cabinet' && y > 0.95 && y < 1.75) b.door.push([out, y]);
      if (y > 0.15 && y < 0.85) { b.low.push(out); if (t.kind === 'oven') b.ovenLow++; } else if (y > 0.98 && y < 1.32) b.gap.push(out); else if (y > 1.42 && y < 2.45) { b.high.push(out); b.up.push(y); if (y < 1.75) { b.mid++; if (t.kind === 'oven') b.ovenHigh++; } } }
    const at = new Map(); for (const [k, b] of B) { if (b.fridge > 0.5 * b.n || !open(w, (k + 0.5) * s)) continue; const low = b.low.length >= 20 ? pick(b.low, 0.5) : null, gap = b.gap.length >= 8 ? pick(b.gap, 0.5) : null, high = b.high.length >= 30 ? pick(b.high, 0.5) : null, base = Math.min(0, gap ?? 0);
      // the upper fronts stand well behind the lower ones, or, where those weren't seen, well before the tiles under them
      const both = low != null && high != null, hung = both ? low - high > 0.18 && low - high < 0.6 : high != null && gap != null && high - gap > 0.08 && high - gap < 0.5, under = low != null && (hung || (low - base > 0.35 && low - base < 0.95 && gap != null && low - gap > 0.25));
      if (hung || under) at.set(k, { hung, under, low, high, b }); }
    // along from there, whatever is level with those fronts belongs to the row: a place that few frames saw whole isn't a hole in it
    for (const [f, list, least] of [['hung', 'high', 15], ['under', 'low', 10]]) { const sure = [...at.keys()].filter(k => at.get(k)[f] && at.get(k)[list] != null); if (sure.length < 3) continue; const front = pick(sure.map(k => at.get(k)[list]), 0.5); for (const way of [1, -1]) for (const k0 of sure) for (let k = k0 + way; ; k += way) { const b = B.get(k); if (at.get(k)?.[f] || !b || b[list].length < least || b.fridge > 0.5 * b.n || Math.abs(pick(b[list], 0.5) - front) > 0.12 || !open(w, (k + 0.5) * s)) break; at.set(k, { hung: false, under: false, low: null, high: null, b, ...at.get(k), [f]: true, [list]: pick(b[list], 0.5) }); } }
    // one place missing in a row is filled
    for (const f of ['hung', 'under']) { const on = [...at.keys()].filter(k => at.get(k)[f]); for (const k of on) if (!at.get(k + 1)?.[f] && at.get(k + 2)?.[f]) { const e = at.get(k + 1); if (e) e[f] = true; else if (open(w, (k + 1.5) * s) && !((B.get(k + 1)?.fridge || 0) > 0.5 * (B.get(k + 1)?.n || 1))) at.set(k + 1, { ...at.get(k), hung: false, under: false, [f]: true }); } }
    if ([...at.values()].filter(e => e.hung).length >= 3) found.push({ w, at, s, n: [...at.values()].reduce((v, e) => v + (e.hung ? e.b.high.length : 0), 0) });
  }
  found.sort((a, b) => b.n - a.n); const pieces = [], taken = [];
  for (const { w, at, s } of found) {
    const runs = f => { const o = []; for (const k of [...at.keys()].filter(k => f(at.get(k))).sort((a, b) => a - b)) if (o.at(-1)?.at(-1) === k - 1) o.at(-1).push(k); else o.push([k]); return o; }, turn = Math.atan2(w.n[1], w.n[0]) - Math.PI / 2;
    const put = (name, kind, r, deep, from, h) => { const a = Math.max(w.a, r[0] * s), b = Math.min(w.b, (r.at(-1) + 1) * s), [x, z] = spot(w, (a + b) / 2, deep / 2); if (b - a < 0.3 * u) return; pieces.push({ kind, name, frames: 9, x, z, w: b - a, d: deep * u, turn, tall: h, area: (b - a) / u * deep, fit: 1, wall: false, hung: from > 0, blocks: [{ h, ...(from ? { from } : {}), x, z, w: b - a, d: deep * u, turn, r: 0 }] }); };
    const clear = k => { const p = spot(w, (k + 0.5) * s, 0.2); return !taken.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3 * u); }, micro = e => e.hung && e.b.ovenHigh > 0.4 * e.b.mid && e.b.mid > 10, mine = [];
    for (const k of [...at.keys()]) if (!clear(k)) at.delete(k); else mine.push(spot(w, (k + 0.5) * s, 0.2)); taken.push(...mine);
    const up = runs(e => e.hung); for (const r of up) { if (r.length < 2) continue; const E = r.map(k => at.get(k)), deep = 0.33, Y = E.flatMap(e => e.b.up), top = Math.round(20 * keep(pick(Y, 0.97), 1.85, 2.35)) / 20;
      // their foot: down from 1.55 m while their fronts are seen at least half as often as over it. A scan's metre is a guess: house 3's hang from 1.2 m and were drawn from 1.45, so the picture on their doors was torn (2026-12-28)
      const H = new Float32Array(16), front = pick(E.filter(e => e.high != null).map(e => e.high), 0.5); for (const e of E) for (const [out, y] of e.b.door) if (Math.abs(out - front) < 0.15) H[Math.floor((y - 0.95) / 0.05)]++; const full = pick(H.subarray(12), 0.5); let f = 12; while (f > 0 && H[f - 1] > 0.5 * full) f--; const foot = full < 20 ? Math.round(20 * keep(pick(Y, 0.03), 1.35, 1.5)) / 20 : keep(0.95 + 0.05 * f, 1.15, 1.55);
      // over the stove hangs a microwave, or a hood, with a shorter cupboard on it
      let from = 0; while (from < r.length) { const m = micro(at.get(r[from])); let to = from; while (to < r.length && micro(at.get(r[to])) === m) to++; const q = r.slice(from, to); if (m && q.length >= 2 && q.length <= 6) { put('Microwave', 'hung', q, 0.4, 1.35, 1.78); put('Upper cupboards', 'hung', q, deep, 1.78, top); } else put('Upper cupboards', 'hung', q, deep, foot, top); from = to; } }
    for (const r of runs(e => e.under)) { if (r.length < 2) continue; const stove = k => at.get(k).b.ovenLow > 0.5 * at.get(k).b.low.length; let from = 0; while (from < r.length) { const m = stove(r[from]); let to = from; while (to < r.length && stove(r[to]) === m) to++; const q = r.slice(from, to); put(m && q.length >= 2 && q.length <= 6 ? 'Stove' : 'Counter', 'lower', q, 0.63, 0, 0.92); from = to; } }
    log(`cupboards hung ${(at.size * STEP).toFixed(1)} m along the wall at ${spot(w, (w.a + w.b) / 2, 0).map(v => (v / u).toFixed(1))}: ${up.map(r => `${(r[0] * STEP).toFixed(1)} to ${((r.at(-1) + 1) * STEP).toFixed(1)}`)}`);
  }
  return pieces;
}
