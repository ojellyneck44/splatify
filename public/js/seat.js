// What someone sits on, taken off their model (2026-12-29, the owner on an upended hoverboard: "like I was never sitting on anything"). Told by
// shape, as black on black can't be told by colour: below the lap a seated person is two legs out in front, and what stands under the body is the
// seat. The body's underside over it is carried on from the underside round it.
// shortcut: stools, boxes and posts under the body only; a chair's back or arms stay.
const BACK = 0.055, HOLLOW = 0.045, RUN = 0.13; // how far the back and the middle are taken up, and over how far the back is, as shares of the height
const NONE = 0, LEG = 1, SEAT = 2, BODY = 3;

// near and round, apart from the rest: the painter keeps them to the end, and with them would stay the whole grid (100 MB)
const placesOf = ({ e, w, u, from, g, A, B, AB, C, over, flat, close, about, base, upTo }) => {
  const put = (X, Y, Z) => [X * e[0] + Y * e[1] + Z * e[2], X * w[0] + Y * w[1] + Z * w[2], X * u[0] + Y * u[1] + Z * u[2]];
  const look = (M, high) => (X, Y, Z) => { const p = put(X, Y, Z), a = Math.round((p[0] - from[0]) / g), b = Math.round((p[1] - from[1]) / g), c = Math.round((p[2] - from[2]) / g); return a >= 0 && b >= 0 && c >= 0 && a < A && b < B && c < high && !!M[a + b * A + c * AB]; };
  return { near: (n => (X, Y, Z) => { if (n(X, Y, Z)) return true; if (flat < 0) return false; const p = put(X, Y, Z), a = Math.round((p[0] - from[0]) / g), b = Math.round((p[1] - from[1]) / g); return Math.abs((p[2] - from[2]) / g - flat) < 3 && a >= 0 && b >= 0 && a < A && b < B && !!over[a + b * A]; })(look(close, C)), round: (r => (X, Y, Z) => r(X, Y, Z) && put(X, Y, Z)[2] > base)(look(about, upTo)) };
};
// grid: { field (> 0 is solid), NX, NY, NZ, lo, h }, changed in place. Returns null when nobody sits on anything here, else { near(X, Y, Z), round(X, Y, Z) }: whether
// a place touched the seat, or was so close that the pictures show the seat there; and whether the seat hid it from many of them (js/texture.js).
// filled: the shoes were filled down through the grass (mesh.js), so no blade hangs under them
export function takeSeat(grid, up, filled = false) {
  const { field, NX, NY, NZ, lo, h } = grid, NXY = NX * NY, a0 = Math.abs(up[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u = unit(up), e = unit(cross(u, a0)), w = cross(u, e), put = (X, Y, Z) => [X * e[0] + Y * e[1] + Z * e[2], X * w[0] + Y * w[1] + Z * w[2], X * u[0] + Y * u[1] + Z * u[2]];
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) if (field[i] > 0) { const q = put(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h); for (let k = 0; k < 3; k++) { if (q[k] < mn[k]) mn[k] = q[k]; if (q[k] > mx[k]) mx[k] = q[k]; } }
  if (!(mx[2] > mn[2])) return null;
  // the solid stood upright: slices of A x B cells, C of them
  const H = mx[2] - mn[2], g = Math.max(1.2 * h, H / 260), from = mn.map((v, k) => v - (k < 2 ? 4 * g : 0)), [A, B, C] = mx.map((v, k) => Math.ceil((v - from[k]) / g) + (k < 2 ? 5 : 1)), AB = A * B, S = new Uint8Array(AB * C);
  for (let c = 0, i = 0; c < C; c++) for (let b = 0; b < B; b++) for (let a = 0; a < A; a++, i++) {
    const p = from[0] + a * g, q = from[1] + b * g, r = from[2] + c * g, x = Math.round((p * e[0] + q * w[0] + r * u[0] - lo[0]) / h), y = Math.round((p * e[1] + q * w[1] + r * u[1] - lo[1]) / h), z = Math.round((p * e[2] + q * w[2] + r * u[2] - lo[2]) / h);
    if (x >= 0 && y >= 0 && z >= 0 && x < NX && y < NY && z < NZ && field[x + y * NX + z * NXY] > 0) S[i] = 1;
  }
  const at = f => Math.min(C - 1, Math.round(f * C)), middle = (c0, c1) => { let n = 0, x = 0, y = 0; for (let c = c0; c < c1; c++) for (let i = 0; i < AB; i++) if (S[c * AB + i]) { n++; x += i % A; y += (i / A) | 0; } return n ? [x / n, y / n] : null; };
  const body = middle(at(0.55), at(0.8)), lap = middle(at(0.25), at(0.45)); if (!body || !lap) return null;
  const d = [lap[0] - body[0], lap[1] - body[1]], l = Math.hypot(...d); if (l < 0.05 * C) return null; // standing: nothing sticks out in front
  const ahead = i => ((i % A - body[0]) * d[0] + (((i / A) | 0) - body[1]) * d[1]) / l, pct = (L, q) => { L.sort((a, b) => a - b); return L[Math.min(L.length - 1, Math.floor(q * L.length))]; };
  const out = []; for (let c = at(0.25); c < at(0.45); c++) for (let i = 0; i < AB; i++) if (S[c * AB + i]) out.push(ahead(i));
  const knees = pct(out, 0.95), low = new Int32Array(AB).fill(-1); // low: where each column's solid starts
  for (let i = 0; i < AB; i++) for (let c = 0; c < C; c++) if (S[c * AB + i]) { low[i] = c; break; }
  const thighs = []; for (let i = 0; i < AB; i++) if (low[i] > 0.12 * C && low[i] < 0.6 * C && ahead(i) > 0.3 * knees && ahead(i) < 0.7 * knees) thighs.push(low[i]);
  if (thighs.length < 30) return null;
  const under = pct(thighs, 0.5); // how high the underside of the lap is
  // from the ground up, slice by slice: a piece keeps the name of what it stands on; one that starts here is named by whether it is out in front
  const L = new Uint8Array(AB * C), q = new Int32Array(AB), foot = new Uint8Array(AB), wide = (M, n) => { let F = M; for (; n--;) { const G = F.slice(); for (let i = A + 1; i < AB - A - 1; i++) if (!F[i] && (F[i - 1] || F[i + 1] || F[i - A] || F[i + A])) G[i] = 1; F = G; } return F; };
  let reach = null; const settled = Math.round(0.75 * under);
  for (let c = 0; c <= under + 0.03 * C && c < C; c++) {
    const o = c * AB; let n = 0; if (c === settled) reach = wide(foot, 2); // above here the seat grows no wider: what does is the body, sagging over it
    if (c) for (let i = 0; i < AB; i++) if (S[o + i]) { const p = L[o - AB + i]; if (p) { L[o + i] = p === SEAT && reach && !reach[i] ? BODY : p; q[n++] = i; } }
    const grow = k0 => { for (let k = k0; k < n; k++) { const i = q[k], v = L[o + i]; for (const j of [i - 1, i + 1, i - A, i + A]) if (j >= 0 && j < AB && S[o + j] && !L[o + j]) { L[o + j] = v === SEAT && reach && !reach[j] ? BODY : v; q[n++] = j; } } };
    grow(0);
    for (let s = 0; s < AB; s++) if (S[o + s] && !L[o + s]) { const k0 = n; L[o + s] = LEG; q[n++] = s; grow(k0); let f = 0; for (let k = k0; k < n; k++) f += ahead(q[k]); f /= n - k0; const v = c > settled ? BODY : f < 0.3 * knees ? SEAT : LEG; for (let k = k0; k < n; k++) L[o + q[k]] = v; }
    if (c < settled) for (let i = 0; i < AB; i++) if (L[o + i] === SEAT) foot[i] = 1;
  }
  let n = 0; for (let i = 0; i < AB; i++) n += foot[i]; if (n < 12) return null; // on their feet, or on the ground
  // the underside over the seat, from the columns round it; a column with next to no body over it is the seat sticking out
  const F = wide(foot, 2), under0 = new Float32Array(AB).fill(-1), near0 = under - 0.08 * C, start = i => { for (let c = Math.max(0, Math.round(near0)); c < under + 0.1 * C && c < C; c++) if (S[c * AB + i] && L[c * AB + i] !== LEG) return c; return -1; };
  const ring = wide(F, Math.max(4, Math.round(0.05 * C))); let rim = 0; for (let i = 0; i < AB; i++) if (ring[i] && !F[i]) { const c = start(i); if (c > near0) { under0[i] = c; rim++; } }
  let M = new Float32Array(AB); for (let i = 0; i < AB; i++) M[i] = under0[i] >= 0 ? under0[i] : F[i] ? under : -1;
  for (let it = 0; it < 300 && rim; it++) { const N = M.slice(); for (let i = A + 1; i < AB - A - 1; i++) if (F[i]) { let m = 0, k = 0; for (const j of [i - 1, i + 1, i - A, i + A]) if (M[j] >= 0) { m += M[j]; k++; } if (k) N[i] = m / k; } M = N; }
  const gone = new Uint8Array(AB * C), thick = Math.round(0.05 * C);
  for (let i = 0; i < AB; i++) if (F[i]) { const to = Math.ceil(M[i]); let k = to; while (k < C && S[k * AB + i]) k++; if (k - to < thick) M[i] = k + 1; for (let c = 0; c < M[i] && c < C; c++) if (S[c * AB + i] && L[c * AB + i] !== LEG) gone[c * AB + i] = 1; }
  // spikes hanging from the soles (blades of grass) and from the cut: whatever is too thin across to hold a disc of about a centimetre
  const drop = new Uint8Array(AB * C), rad = Math.max(1.5, 0.007 * C), disc = []; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= rad * rad) disc.push(x + y * A);
  for (let c = 0; c < Math.min(C, under + 0.05 * C); c++) { const o = c * AB, soles = !filled && c < 0.06 * C; if (!soles && c < near0) continue; const has = new Uint8Array(AB), held = new Uint8Array(AB); for (let i = 0; i < AB; i++) has[i] = S[o + i] && !gone[o + i] ? 1 : 0;
    for (let i = 3 * A + 3; i < AB - 3 * A - 3; i++) if (has[i] && disc.every(d => has[i + d])) for (const d of disc) held[i + d] = 1;
    for (let i = 0; i < AB; i++) if (has[i] && !held[i] && (soles || ring[i])) drop[o + i] = 1; }
  // off the grid itself; its edge smooth, as each place's height over the underside stays in the field
  const tau = 3 * h;
  for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) {
    if (field[i] <= -tau) continue; const p = put(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h), a = Math.round((p[0] - from[0]) / g), b = Math.round((p[1] - from[1]) / g), r = (p[2] - from[2]) / g, c = Math.round(r); if (a < 1 || b < 1 || a >= A - 1 || b >= B - 1) continue;
    const j = a + b * A; if (c >= 0 && c < C && drop[c * AB + j]) { field[i] = Math.max(-tau, Math.min(field[i], -0.5 * h)); continue; } if (!F[j] || r > M[j] + 4 || (c >= 0 && c < C && L[c * AB + j] === LEG)) continue; field[i] = Math.max(-tau, Math.min(field[i], (r - M[j]) * g));
  }
  // The cut was a flat slab with an edge where the seat had pressed, like a nappy (the owner, 2026-12-29): evened over some 4 cm where it
  // was cut, fading out into the cloth round it
  { const k = Math.max(2, Math.round(0.011 * H / h)), fade = wide(F, Math.round(0.035 * C)), soft = new Float32Array(AB), bx = [NX, NY, NZ, -1, -1, -1], w = new Float32Array(field.length); for (let i = 0; i < AB; i++) soft[i] = F[i] ? 1 : 0;
    for (let t = 0; t < 60; t++) { const Q = soft.slice(); for (let i = A + 1; i < AB - A - 1; i++) if (fade[i]) Q[i] = Math.max(F[i], (soft[i - 1] + soft[i + 1] + soft[i - A] + soft[i + A]) / 4); soft.set(Q); }
    for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) { const p = put(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h), a = Math.round((p[0] - from[0]) / g), b = Math.round((p[1] - from[1]) / g), r = (p[2] - from[2]) / g; if (a < 1 || b < 1 || a >= A - 1 || b >= B - 1) continue; const j = a + b * A; if (!(soft[j] > 0.01)) continue;
      const v = Math.min(1, Math.max(0, 2 - Math.abs(r - (M[j] >= 0 ? M[j] : under)) / (0.05 * C))) * soft[j]; if (v <= 0) continue; w[i] = v; [x, y, z].forEach((q, d) => { bx[d] = Math.min(bx[d], q); bx[d + 3] = Math.max(bx[d + 3], q); }); }
    if (bx[3] >= 0) { const m = 3 * k + 1, lo3 = [0, 1, 2].map(d => Math.max(0, bx[d] - m)), n3 = [0, 1, 2].map(d => Math.min([NX, NY, NZ][d] - 1, bx[d + 3] + m) - lo3[d] + 1), [n0, n1, n2] = n3; let B3 = new Float32Array(n0 * n1 * n2); const at3 = (x, y, z) => x + lo3[0] + (y + lo3[1]) * NX + (z + lo3[2]) * NXY;
      for (let z = 0, i = 0; z < n2; z++) for (let y = 0; y < n1; y++) for (let x = 0; x < n0; x++, i++) B3[i] = field[at3(x, y, z)];
      for (let pass = 0; pass < 3; pass++) for (const [st, len] of [[1, n0], [n0, n1], [n0 * n1, n2]]) { const O = new Float32Array(B3.length); for (let i = 0; i < B3.length; i++) { const q = Math.floor(i / st) % len; if (q) continue; let sum = 0; for (let e = -k; e <= k; e++) sum += B3[i + Math.min(len - 1, Math.max(0, e)) * st]; for (let e = 0; e < len; e++) { O[i + e * st] = sum / (2 * k + 1); sum += B3[i + Math.min(len - 1, e + k + 1) * st] - B3[i + Math.max(0, e - k) * st]; } } B3 = O; }
      for (let z = 0, i = 0; z < n2; z++) for (let y = 0; y < n1; y++) for (let x = 0; x < n0; x++, i++) { const q = at3(x, y, z); if (w[q]) field[q] += w[q] * (B3[i] - field[q]); } } }
  // Pressed flat, as cloth is on a bench: the figure is to sit on a table's edge with its legs hanging (the owner). Left as it was it touched only behind the
  // knees, and the round behind that rocked. The level half of the underside lies under, and what hangs less than about 2 cm over it comes down to it; not the legs' own columns, and its edge a little rounded
  const over = new Uint8Array(AB), from0 = new Float32Array(AB), tall = [], solidIn = (i, c) => { const p = from[0] + (i % A) * g, q = from[1] + ((i / A) | 0) * g, r = from[2] + c * g, [x, y, z] = [0, 1, 2].map(k => Math.round((p * e[k] + q * w[k] + r * u[k] - lo[k]) / h)); return x >= 0 && y >= 0 && z >= 0 && x < NX && y < NY && z < NZ && field[x + y * NX + z * NXY] > 0; };
  for (let i = 0; i < AB; i++) { let c = 0; while (c < under + 0.06 * C && !solidIn(i, c)) c++; if (c > 0.85 * under && c < under + 0.06 * C) { over[i] = 1; from0[i] = c - 0.5; tall.push(c); } }
  const flat = tall.length > 30 ? Math.min(pct(tall, 0.5), tall[0] + 0.035 * C) : -1; // pct has sorted them
  for (let t = 0; t < 4; t++) { const Q = from0.slice(); for (let i = A + 1; i < AB - A - 1; i++) if (over[i]) { let m = 2 * Q[i], n = 2; for (const j of [i - 1, i + 1, i - A, i + A]) if (over[j]) { m += Q[j]; n++; } from0[i] = m / n; } }
  if (flat > 0) { const s = 1.5 * h, G = 0.02 * C; for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) { const p = put(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h), a = Math.round((p[0] - from[0]) / g), b = Math.round((p[1] - from[1]) / g), r = (p[2] - from[2]) / g; if (a < 0 || b < 0 || a >= A || b >= B || !over[a + b * A]) continue;
    const pa = (p[0] - from[0]) / g, pb = (p[1] - from[1]) / g, a1 = Math.min(A - 2, Math.floor(pa)), b1 = Math.min(B - 2, Math.floor(pb)); let f0 = 0, k = 0; for (const [q, t, v] of [[a1, b1, (a1 + 1 - pa) * (b1 + 1 - pb)], [a1 + 1, b1, (pa - a1) * (b1 + 1 - pb)], [a1, b1 + 1, (a1 + 1 - pa) * (pb - b1)], [a1 + 1, b1 + 1, (pa - a1) * (pb - b1)]]) if (over[q + t * A]) { f0 += v * from0[q + t * A]; k += v; } f0 /= k || 1;
    const d = (r - flat) * g, gap = f0 - flat, close = k > 0.5 && gap > 0 && gap < G && r < f0 + 1.5; if (d > 2 * s && !close) continue; const v = close ? Math.min(tau, Math.max(field[i], (r - flat - gap * gap / G) * g)) : field[i], t = Math.max(0, Math.min(1, 0.5 + (d - v) / (2 * s))); field[i] = Math.max(-tau, d + t * (v - d) - s * t * (1 - t)); } }
  // Closed like that it was one smooth bowl from hip to hip, as low between the legs as under them: still a nappy (the owner, twice). A person sitting is
  // hollow between the two sides and the back turns up sooner. Only ever takes away; the level part under each side stays
  if (flat > 0) {
    const side = i => Math.abs((i % A - body[0]) * d[1] - (((i / A) | 0) - body[1]) * d[0]) / l, ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }, seen = []; for (let i = 0; i < AB; i++) for (let c = Math.round(flat + 0.05 * C); c < flat + 0.12 * C; c++) if (S[c * AB + i] && L[c * AB + i] !== LEG && side(i) < 0.12 * C) { seen.push(ahead(i)); break; }
    if (seen.length > 30) { const back = pct(seen, 0.02), rise = i => { const t = ahead(i) - back, m = side(i) / (0.075 * C); return Math.max(BACK * C * ease(1 - t / (RUN * C)), HOLLOW * C * (m < 1 ? (1 - m * m) ** 2 : 0) * ease((0.6 * knees - ahead(i)) / (0.2 * knees))); };
      const up1 = new Float32Array(AB); for (let i = 0; i < AB; i++) if (ahead(i) < 0.6 * knees) up1[i] = rise(i);
      for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) { if (field[i] <= -tau) continue; const p = put(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h), a = Math.round((p[0] - from[0]) / g), b = Math.round((p[1] - from[1]) / g), r = (p[2] - from[2]) / g; if (a < 0 || b < 0 || a >= A || b >= B) continue; const j = a + b * A, c = Math.round(r), pa = (p[0] - from[0]) / g, pb = (p[1] - from[1]) / g, a1 = Math.max(0, Math.min(A - 2, Math.floor(pa))), b1 = Math.max(0, Math.min(B - 2, Math.floor(pb))), j1 = a1 + b1 * A, ta = pa - a1, tb = pb - b1; /* between the columns, or it came out in steps */ const k = (up1[j1] * (1 - ta) + up1[j1 + 1] * ta) * (1 - tb) + (up1[j1 + A] * (1 - ta) + up1[j1 + A + 1] * ta) * tb; if (!(k > 0.2) || r > flat + k + 4 || (c >= 0 && c < 0.8 * flat && L[c * AB + j] === LEG)) continue;
        const cut = (r - flat - k) * g, s = 2 * h, t = Math.max(0, Math.min(1, 0.5 + (cut - field[i]) / (2 * s))); field[i] = Math.max(-tau, cut + t * (field[i] - cut) - s * t * (1 - t)); } } }
  // within so many cells of what was taken, by its distance along each axis in turn
  const within = n => { let M = Uint8Array.from(gone); for (const [step, size] of [[1, A], [A, B], [AB, C]]) { const N = M.slice(); for (let i = 0; i < M.length; i++) if (M[i]) { const at = Math.floor(i / step) % size; for (let k = Math.max(-n, -at); k <= n && at + k < size; k++) N[i + k * step] = 1; } M = N; } return M; };
  const close = within(Math.max(2, Math.round(0.015 * C))), about = within(Math.round(0.09 * C)); // some 2 cm on a person, as a photo's edges bleed that far; and 12 cm
  let took = 0; for (let i = 0; i < gone.length; i++) took += gone[i];
  // round: where the seat stood between the legs and the cameras (not the feet: their soles and laces may be pale)
  return { high: H, took: took * (g / H) ** 3, under: under / C, ...placesOf({ e, w, u, from, g, A, B, AB, C, over, flat, close, about, base: mn[2] + 0.1 * H, upTo: Math.min(C, Math.round(under + 0.06 * C)) }) };
}
