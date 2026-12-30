// A thick lugged sole, built where grass hid the real one (the owner's sitting scan, 2026-12-29: filled straight down, the shoes looked
// like platforms). Only for a scan whose view.json says where its shoes stand: shoes: [{ heel, toe, side }], the two ends on the ground,
// side 1 or -1 for which way the foot curves. The outline was drawn from pictures of that kind of trainer; all lengths are shares of its length.
// a smooth curve through points that never overshoots them
const line = pts => { const d = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0])), m = pts.map((_, i) => (i && i < d.length ? (d[i - 1] * d[i] > 0 ? 2 / (1 / d[i - 1] + 1 / d[i]) : 0) : d[i ? i - 1 : 0]));
  return x => { if (x <= pts[0][0]) return pts[0][1]; if (x >= pts.at(-1)[0]) return pts.at(-1)[1]; let i = 0; while (pts[i + 1][0] < x) i++; const w = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / w; return pts[i][1] * (1 + 2 * t) * (1 - t) ** 2 + pts[i + 1][1] * t * t * (3 - 2 * t) + w * t * (1 - t) * (m[i] * (1 - t) - m[i + 1] * t); }; };
const under = line([[0, 0.2], [0.03, 0.13], [0.08, 0.065], [0.15, 0.018], [0.22, 0], [0.36, 0], [0.45, 0.035], [0.53, 0.006], [0.6, 0], [0.72, 0], [0.8, 0.02], [0.88, 0.06], [0.95, 0.12], [1, 0.19]]); // up at the heel and the toe, a little at the arch
const over = line([[0, 0.25], [0.08, 0.255], [0.25, 0.235], [0.45, 0.21], [0.62, 0.205], [0.8, 0.225], [0.95, 0.255], [1, 0.25]]); // where the sole meets the upper; it climbs higher at a bare heel, but there the trousers' hem hangs over it, and a sole up to 0.36 dug into them (the owner)
const top = line([[0.4, 0.5], [0.52, 0.43], [0.65, 0.375], [0.78, 0.345], [0.9, 0.325], [0.97, 0.295], [1, 0.255]]); // the upper, in front of the trousers
const half = l => { const r = l < 0.2 ? Math.sqrt(Math.max(0, 1 - ((0.2 - l) / 0.2) ** 2)) : l > 0.74 ? Math.sqrt(Math.max(0, 1 - ((l - 0.74) / 0.26) ** 2)) : 1; return r * line([[0.1, 0.195], [0.3, 0.192], [0.45, 0.182], [0.68, 0.222], [1, 0.215]])(l); };
const bend = line([[0, 0], [0.4, -0.012], [0.7, 0.006], [1, 0.03]]); // the middle line leans to the big toe
const DEEP = 0.036, soft = (a, b, k = 0.035) => { const q = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - q * q * k / 4; }, lug = (x, pitch, gap) => (pitch - gap) / 2 - Math.abs(x - Math.floor(x / pitch) * pitch - pitch / 2);
const side = v => (v < 0.13 ? 0.7 + 0.3 * Math.sqrt(1 - ((0.13 - v) / 0.13) ** 2) : 1 - 0.55 * Math.max(0, v - 0.16)); // narrower where it stands, and leaning in at the top
// the outline as points with the way round to each, so the blocks are as wide at the toe as along the side
const RIM = (() => { const P = []; for (let i = 0; i <= 60; i++) { const l = (1 - Math.cos(Math.PI * i / 60)) / 2; P.push([l, half(l)]); } let s = 0; return P.map((p, i) => { if (i) s += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); return [...p, s]; }); })();
const round = (l, w) => { let b = 1e9, s = 0; for (const p of RIM) { const d = (p[0] - l) ** 2 + (p[1] - w) ** 2; if (d < b) { b = d; s = p[2]; } } return s; };

const wall = (l, w, v) => half(l) * side(Math.max(0, v - 0.5 * under(l))) - Math.abs(w - bend(l));
// how far inside a shape a place is, near enough: its value over how fast it changes there
const far = (f, l, w, v) => { const e = 0.004, d = f(l, w, v), g = Math.hypot(f(l + e, w, v) - f(l - e, w, v), f(l, w + e, v) - f(l, w - e, v), f(l, w, v + e) - f(l, w, v - e)) / (2 * e); return d / Math.max(0.6, g); };
const hull = (l, w, v) => { const L = Math.min(1, Math.max(0, l)), out = Math.max(L - l, l - L); return Math.min(soft(wall(L, w, v), v - under(L)), over(L) - v) - out; };
const upper = (l, w, v) => { if (l < 0.42) return l - 0.42; const L = Math.min(1, l), lo = over(L) - 0.03, hi = top(L), t = Math.max(0, (v - lo) / Math.max(0.02, hi - lo)); return Math.min(0.9 * half(L) * Math.sqrt(Math.max(0, 1 - Math.min(1, t) ** 2.6)) - Math.abs(w - bend(L)), hi - v, v - lo) - (l - L); };
// the blocks: two rows round the side and columns underneath, none under the arch
function blocks(l, w, v) {
  const L = Math.min(1, Math.max(0, l)), x = w - bend(L), t = (v - under(L)) / Math.max(0.05, over(L) - under(L));
  const beneath = v - under(L) < wall(L, w, v) - 0.01;
  if (beneath) return L > 0.4 && L < 0.52 ? 1 : Math.min(lug(l, 0.098, 0.034), lug(x + 0.2375, 0.095, 0.034));
  if (t > 0.7) return 1; const s = round(L, Math.abs(x)), row = t < 0.34 ? 0 : 1; // over them a smooth band
  return Math.min(lug(s + (row ? 0.049 : 0), 0.098, 0.034), (row ? Math.min(t - 0.4, 0.69 - t) : 0.32 - t) * (over(L) - under(L)));
}
const sole = (l, w, v) => { const d = far(hull, l, w, v); return d < 0 || d > DEEP ? d : Math.max(d - DEEP, Math.min(d, blocks(l, w, v))); };

function frames(shoes, up) {
  return shoes.map(({ heel, toe, side: s }) => {
    const L = Math.hypot(...toe.map((q, a) => q - heel[a])), f = toe.map((q, a) => (q - heel[a]) / L), r = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]];
    return { L, heel, at: (X, Y, Z) => { const d = [X - heel[0], Y - heel[1], Z - heel[2]], on = a => (d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) / L; return [on(f), s * on(r), on(up)]; } };
  });
}

// Puts the soles in the solid (field: above 0 inside, how far in the scan's own units) and clears what else was there up to their rim, and a
// slope over it, as wide trousers would end in a shelf. whole: without its grooves, which
// print.js would take for thin parts and thicken; they are cut (again) after it.
export function addSoles({ field, NX, NY, NZ, lo, h }, shoes, up, whole = false, again = false) {
  const F = frames(shoes, up), tau = 3 * h;
  for (let z = 0, k = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, k++) for (const { L, at } of F) {
    const [l, w, v] = at(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h); if (l < -0.2 || l > 1.2 || Math.abs(w) > 0.42 || v > 0.55 || v < -0.4) continue;
    const q = Math.min(1, Math.max(0, l)), out = Math.max(0, -wall(q, w, over(q)), l - q, q - l), rim = over(q) + 0.8 * Math.min(0.15, out);
    if (again) { if (v < over(q)) field[k] = Math.min(field[k], Math.max(-tau, L * sole(l, w, v))); continue; }
    const d = Math.max(-tau, Math.min(tau, L * Math.max((whole ? far(hull, l, w, v) : sole(l, w, v)), far(upper, l, w, v))));
    field[k] = Math.max(d, Math.min(field[k], L * (v - rim)));
  }
}
// whether a place is on the shoe over the sole, or the trousers' hem on it
export function onUpper(shoes, up) { const F = frames(shoes, up); return (X, Y, Z) => F.some(({ at }) => { const [l, w, v] = at(X, Y, Z); return l > -0.1 && l < 1.1 && Math.abs(w) < 0.42 && v > 0.15 && v < 0.5; }); }
// whether a place is on the front of the upper, clear of the hem: the shoe's own colour
export function onFront(shoes, up) { const F = frames(shoes, up); return (X, Y, Z) => F.some(({ at }) => { const [l, w, v] = at(X, Y, Z); return l > 0.72 && l < 1.03 && Math.abs(w) < 0.3 && v > over(Math.min(1, l)) + 0.01 && v < 0.42; }); }
// Worn rubber (the owner: "weathered, distressed"): mottled in patches and in specks, and scuffed paler along the blocks' edges
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y, z) => { const i = [x, y, z].map(Math.floor), f = [x, y, z].map((q, a) => { const t = q - i[a]; return t * t * (3 - 2 * t); }); let o = 0; for (let k = 0; k < 8; k++) { const b = [k & 1, (k >> 1) & 1, k >> 2]; o += hash(i[0] + b[0], i[1] + b[1], i[2] + b[2]) * b.reduce((p, q, a) => p * (q ? f[a] : 1 - f[a]), 1); } return o; };
const worn = (l, w, v, d) => { const edge = d < 0.012 ? Math.max(0, 1 - Math.max(0, blocks(l, w, v)) / 0.014) : 0; return (0.78 + 0.44 * noise(l * 11, w * 11, v * 11)) * (0.86 + 0.28 * noise(l * 45, w * 45, v * 45)) * (1 + 0.45 * edge * noise(l * 20 + 9, w * 20, v * 20)); };
// What the texture needs to know: null off the soles, otherwise how light the rubber is there (dark between the blocks)
export function soleShade(shoes, up) {
  const F = frames(shoes, up);
  return (X, Y, Z) => { for (const { at } of F) { const [l, w, v] = at(X, Y, Z); if (l < -0.06 || l > 1.06 || Math.abs(w) > 0.3 || v < -0.06 || v > over(Math.min(1, Math.max(0, l))) + 0.004) continue; const d = far(hull, l, w, v); if (d > 0.06) continue; return (1 - 0.7 * Math.min(1, Math.max(0, d) / DEEP)) * worn(l, w, v, d); } return null; };
}
export const inSole = (l, w, v) => Math.max(sole(l, w, v), far(upper, l, w, v)), solid = hull;
