// The colour of a house's 3D model (js/house.js), from the video's own frames. Each spot of a wall, the floor or a piece of furniture is looked up in the frames that see it;
// the model is simpler than the real thing (a couch is a few blocks), so a frame is asked where the real surface in front of or behind that spot is, by its depth, and
// a frame that sees something else there is left out. The best few frames are blended, each evened to the others' light. js/texture.js paints everything else.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
import { soft } from './housecarve.js?v=2';
import { detailOf, slides, SAMPLE } from './housealign.js?v=2';
import { choose } from './housecut.js?v=2';
import { filterSafeHoles, inpaintRgba, releaseMigan, shouldUseMigan } from './migan.js?v=1';
const C = 8, KEEP = 12, LOOK = 16, FLAT = 0.06, SHARE = 0.7; // a cell: 8 x 8 texels, about 4 cm; the frames kept for each

const lit = (r, g, b) => { const t = Math.max(0, Math.min(1, (Math.min(r, g, b) - 190) / 45)); return t * t * (3 - 2 * t); };
// The mesh laid flat: triangles that share an edge and face nearly the same way are one sheet. Each: { N, U, V, tris, u0, v0, u1, v1 } in the model's own units.
export function sheets({ positions: p, indices: t, outward }, up, along, skip = () => false) {
  const nt = t.length / 3, nv = p.length / 3, n = new Float32Array(3 * nt), P = i => [p[3 * i], p[3 * i + 1], p[3 * i + 2]], s = outward === false ? -1 : 1;
  for (let f = 0; f < nt; f++) { const a = P(t[3 * f]), b = P(t[3 * f + 1]), c = P(t[3 * f + 2]); n.set(unit(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])).map(v => v * s), 3 * f); }
  const edge = new Map(), nb = new Int32Array(3 * nt).fill(-1); for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) { const a = t[3 * f + j], b = t[3 * f + (j + 1) % 3], k = a < b ? a * nv + b : b * nv + a, g = edge.get(k); if (g == null) edge.set(k, 3 * f + j); else { nb[3 * f + j] = (g / 3) | 0; nb[g] = f; edge.delete(k); } }
  const of = new Int32Array(nt).fill(-1), out = [], side = unit(cross(up, along)); for (let f = 0; f < nt; f++) if (skip(f)) of[f] = -2;
  for (let f = 0; f < nt; f++) {
    if (of[f] !== -1) continue; let N = [n[3 * f], n[3 * f + 1], n[3 * f + 2]]; if (!(Math.hypot(...N) > 0.5)) N = [...up]; // a triangle of no width
    for (const a of [up, along, side]) for (const q of [1, -1]) if (q * dot(N, a) > 0.995) N = a.map(v => v * q); // the house's own directions exactly
    const S = { N, tris: [f] }; of[f] = out.length; for (let k = 0; k < S.tris.length; k++) for (let j = 0; j < 3; j++) { const g = nb[3 * S.tris[k] + j]; if (g < 0 || of[g] !== -1) continue; const m = [n[3 * g], n[3 * g + 1], n[3 * g + 2]]; if (dot(m, N) < 0.85 && Math.hypot(...m) > 0.5) continue; of[g] = out.length; S.tris.push(g); }
    S.V = Math.abs(dot(N, up)) > 0.9 ? along : unit(up.map((v, k) => v - dot(N, up) * N[k])); S.V = unit(S.V.map((v, k) => v - dot(N, S.V) * N[k])); S.U = cross(S.V, N); S.u0 = S.v0 = Infinity; S.u1 = S.v1 = -Infinity;
    for (const g of S.tris) for (let j = 0; j < 3; j++) { const q = P(t[3 * g + j]), a = dot(q, S.U), b = dot(q, S.V); S.u0 = Math.min(S.u0, a); S.u1 = Math.max(S.u1, a); S.v0 = Math.min(S.v0, b); S.v1 = Math.max(S.v1, b); } out.push(S);
  }
  return out;
}

// Every sheet's place in the picture, as large as fits: sets x, y (texels), cw, ch (cells); returns texels a unit.
export function packed(list, A, most = Infinity) {
  const fit = k => { let x = 0, y = 0, row = 0; const s = list.map(S => ({ S, cw: Math.ceil((S.u1 - S.u0) * k / C) + 2, ch: Math.ceil((S.v1 - S.v0) * k / C) + 2 })).sort((a, b) => b.ch - a.ch); for (const q of s) { const w = q.cw * C, h = q.ch * C; if (w > A) return null; if (x + w > A) { x = 0; y += row; row = 0; } q.x = x; q.y = y; x += w; row = Math.max(row, h); if (y + row > A - C) return null; } return s; };
  let lo = 0, hi = most === Infinity ? A / Math.max(...list.map(S => Math.max(S.u1 - S.u0, S.v1 - S.v0)), 1e-9) : most, best = fit(hi); if (best) lo = hi; else { best = fit(0); for (let i = 0; i < 18; i++) { const k = (lo + hi) / 2, s = fit(k); if (s) { best = s; lo = k; } else hi = k; } }
  if (!best) throw new Error('too many sheets for one picture'); for (const { S, ...q } of best) Object.assign(S, q); return lo;
}

// views: [{ R, t, fx, fy, cx, cy (for a picture 1 wide and 1 high), depth, dw, dh, load: async () => ({ rgb or rgba, w, h }) }]. plain: js/room-mesh.js roomOutside (hide: left out). The same answer as js/texture.js textureMesh.
export async function paintHouse(mesh, views, { atlasSize: A = 4096, plain = null, onProgress = () => {} } = {}) {
  const { ax, house, ends } = mesh.room, u = house.u, p = mesh.positions, t = mesh.indices, nt = t.length / 3, up = ax[1], long = house.edges.reduce((m, e) => { const l = Math.hypot(e[2] - e[0], e[3] - e[1]); return l > m[0] ? [l, (e[2] - e[0]) / l, (e[3] - e[1]) / l] : m; }, [0, 1, 0]), along = unit(ax[0].map((v, k) => v * long[1] + ax[2][k] * long[2]));
  const list = sheets(mesh, up, along, f => plain?.of(f) || plain?.hide?.(f)), rgba = new Uint8ClampedArray(4 * A * A), uv = new Float32Array(6 * nt), k = list.length ? packed(list, A, 400 / u) : 1, base = (plain?.rgb || house.rgb || [0.86, 0.85, 0.83]).map(v => 255 * v); // at most 2.5 mm a texel
  // ---- cells ----
  let nc = 0; for (const S of list) { S.at = nc; nc += S.cw * S.ch; } const used = new Uint8Array(nc), rise = new Float32Array(nc), num = new Float32Array(nc), floor = ends[1][0];
  for (const S of list) { S.o = dot(S.N, [p[3 * t[3 * S.tris[0]]], p[3 * t[3 * S.tris[0]] + 1], p[3 * t[3 * S.tris[0]] + 2]]); for (const f of S.tris) {
    const q = [0, 1, 2].map(j => { const i = 3 * t[3 * f + j], P = [p[i], p[i + 1], p[i + 2]]; return [(dot(P, S.U) - S.u0) * k + C, (dot(P, S.V) - S.v0) * k + C, dot(P, S.N) - S.o]; }), lo = Math.min(q[0][2], q[1][2], q[2][2]), hi = Math.max(q[0][2], q[1][2], q[2][2]), D = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]), high = (a, b) => { if (!(Math.abs(D) > 1e-6)) return (lo + hi) / 2; const s = ((a - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (b - q[0][1])) / D, w = ((q[1][0] - q[0][0]) * (b - q[0][1]) - (a - q[0][0]) * (q[1][1] - q[0][1])) / D; return Math.max(lo, Math.min(hi, q[0][2] + s * (q[1][2] - q[0][2]) + w * (q[2][2] - q[0][2]))); }; // its height over the sheet at a place
    for (let j = 0; j < 3; j++) { uv[6 * f + 2 * j] = (S.x + q[j][0]) / A; uv[6 * f + 2 * j + 1] = (S.y + q[j][1]) / A; }
    const [a, b] = [0, 1].map(d => [Math.floor(Math.min(q[0][d], q[1][d], q[2][d]) / C), Math.floor(Math.max(q[0][d], q[1][d], q[2][d]) / C)]); for (let y = Math.max(0, b[0]); y <= Math.min(S.ch - 1, b[1]); y++) for (let x = Math.max(0, a[0]); x <= Math.min(S.cw - 1, a[1]); x++) {
      if (q.some((A, i) => { const B = q[(i + 1) % 3], O = q[(i + 2) % 3], nx = B[1] - A[1], ny = A[0] - B[0], s = Math.sign(nx * (O[0] - A[0]) + ny * (O[1] - A[1])) || 1, far = Math.max(...[[0, 0], [C, 0], [0, C], [C, C]].map(([i, j]) => s * (nx * (x * C + i - A[0]) + ny * (y * C + j - A[1])))); return far < 0; })) continue; // beside the triangle, not under it
      const c = S.at + y * S.cw + x; used[c] = 1; rise[c] += high((x + 0.5) * C, (y + 0.5) * C); num[c]++; }
  } for (let c = S.at; c < S.at + S.cw * S.ch; c++) if (num[c]) rise[c] /= num[c]; }
  // ---- how far off the model the real thing is, at each cell: the frames' depths vote, and neighbours agree (each on its own, a picture's edge came out wavy) ----
  const eye = views.map(v => [0, 1, 2].map(a => -(v.R[a] * v.t[0] + v.R[3 + a] * v.t[1] + v.R[6 + a] * v.t[2]))), ready = async v => { const i = await v.load(); return { d: i.rgba || i.rgb, n: i.rgba ? 4 : 3, w: i.w, h: i.h }; };
  const T = []; for (let d = -5; d <= 11; d++) T.push(0.04 * d); const nT = T.length, cell = C / k, vote = new Float32Array(nT * nc), away = new Float32Array(nc);
  for (const S of list) { const y = dot(S.N, up); S.flat = y > 0.9 && Math.abs(S.o * y - floor) < 0.1 * u; } // the floor is where it is
  const centre = S => { const a = (S.u0 + S.u1) / 2, b = (S.v0 + S.v1) / 2; return [0, 1, 2].map(j => a * S.U[j] + b * S.V[j] + S.o * S.N[j]); }, whose = m => { const x = dot(m, ax[0]), z = dot(m, ax[2]), y = (dot(m, ax[1]) - floor) / u; let at = -1, d = 0.12 * u; (house.things || []).forEach((t, i) => { if (y < 0.03 || y > t.tall + 0.1) return; const X = x - t.x, Z = z - t.z, cs = Math.cos(t.turn || 0), sn = Math.sin(t.turn || 0), e = Math.max(Math.abs(X * cs + Z * sn) - t.w / 2 * u, Math.abs(-X * sn + Z * cs) - t.d / 2 * u); if (e < d) { d = e; at = i; } }); return at; },
    upright = S => Math.abs(dot(S.N, ax[1])) < 0.5;
  // how far off its sheet the real surface is looked for: 20 cm, but a sofa's cushions and pillows stand up to 40 in front of the plain back they are painted on (2026-12-29)
  for (const S of list) S.reach = upright(S) && soft(house.things?.[whose(centre(S))] || {}) ? nT : 11;
  const each = (S, v, E, fn, go = null) => { // every cell of a sheet that faces the frame and lies in it: fn(cell, its place, cos)
    const { R, t: s, fx, fy, cx, cy } = v; if (dot(S.N, E) - S.o < -0.3 * u) return; const X = [0, 0, 0];
    for (let y = 0; y < S.ch; y++) for (let x = 0; x < S.cw; x++) {
      const c = S.at + y * S.cw + x; if (!used[c]) continue; const a = S.u0 + (x - 0.5) * cell, b = S.v0 + (y - 0.5) * cell, h = S.o + rise[c] + away[c]; for (let j = 0; j < 3; j++) X[j] = (a + (go ? go[0] : 0)) * S.U[j] + (b + (go ? go[1] : 0)) * S.V[j] + h * S.N[j];
      const z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + s[2]; if (z < 0.15 * u || z > 6 * u) continue; const px = fx * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + s[0]) / z + cx, py = fy * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + s[1]) / z + cy; if (px < -0.2 || py < -0.2 || px > 1.2 || py > 1.2) continue;
      const D = [E[0] - X[0], E[1] - X[1], E[2] - X[2]], cos = dot(D, S.N) / Math.hypot(...D); if (cos > 0.12) fn(c, X, cos, z, px, py);
    }
  };
  // which way the real surface faces, from the depth round it: a table's leg by the floor, or the floor along a couch's side, is near enough but faces another way
  const faces = views.map(v => v.faces ??= (() => { const { depth: d, dw: w, dh: h, R } = v, r = Math.max(2, Math.round(h / 60)), n = new Int8Array(3 * w * h), at = (x, y) => { const z = d[y * w + x]; return [((x + 0.5) / w - v.cx) / v.fx * z, ((y + 0.5) / h - v.cy) / v.fy * z, z]; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r), y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r), z = d[y * w + x], q = [d[y * w + x0], d[y * w + x1], d[y0 * w + x], d[y1 * w + x]]; if (!(z > 0) || q.some(a => !(a > 0) || Math.abs(a - z) > 0.25 * z)) continue; const a = at(x0, y), b = at(x1, y), c = at(x, y0), e = at(x, y1), m = unit(cross([e[0] - c[0], e[1] - c[1], e[2] - c[2]], [b[0] - a[0], b[1] - a[1], b[2] - a[2]])); for (let j = 0; j < 3; j++) n[3 * (y * w + x) + j] = Math.round(127 * (R[j] * m[0] + R[3 + j] * m[1] + R[6 + j] * m[2])); }
    return n; })()); // kept with the frame: furniture as pieces of its own is painted one by one
  const same = (vi, qx, qy, N) => { const v = views[vi], i = 3 * (Math.floor(qy * v.dh) * v.dw + Math.floor(qx * v.dw)), n = faces[vi]; if (!n[i] && !n[i + 1] && !n[i + 2]) return 0.4; const c = (n[i] * N[0] + n[i + 1] * N[1] + n[i + 2] * N[2]) / 127; return Math.max(0, Math.min(1, (c - 0.35) / 0.4)); }; // full within 41 degrees, none past 70
  const fits = (v, qx, qy, z) => { if (qx < 0.01 || qy < 0.01 || qx > 0.99 || qy > 0.99) return 0; const d = v.depth[Math.floor(qy * v.dh) * v.dw + Math.floor(qx * v.dw)]; if (!(d > 0)) return 0; const m = (d - z) / (0.025 * u + 0.025 * z); return Math.exp(-m * m); };
  // the flat floor is painted from each frame standing on its own floor: frames by house 1's front entrance stand 10 to 40 cm too low for it, and it stayed blank (2026-12-28). Nothing level lies under a floor, so only frames that see theirs lower are moved
  const stood = views.map((v, vi) => { const { R, t: s, depth: d, dw: w, dh: h } = v, n = faces[vi], H = []; for (let y = 2; y < h; y += 3) for (let x = 2; x < w; x += 3) { const i = y * w + x, z = d[i]; if (!(z > 0) || z > 5 * u || n[3 * i] * up[0] + n[3 * i + 1] * up[1] + n[3 * i + 2] * up[2] < 119) continue; const q = [((x + 0.5) / w - v.cx) / v.fx * z - s[0], ((y + 0.5) / h - v.cy) / v.fy * z - s[1], z - s[2]]; H.push([0, 1, 2].reduce((o, k) => o + up[k] * (R[k] * q[0] + R[3 + k] * q[1] + R[6 + k] * q[2]), 0) - floor); }
    if (H.length < 40) return v; H.sort((a, b) => a - b); const low = H[H.length >> 2]; if (low > -0.1 * u || low < -0.6 * u) return v; const D = up.map(a => a * low); return { ...v, t: [0, 1, 2].map(k => s[k] + R[3 * k] * D[0] + R[3 * k + 1] * D[1] + R[3 * k + 2] * D[2]) }; });
  const sees = new Uint8Array(views.length).fill(list.some(S => S.flat) ? 1 : 0);
  views.forEach((v, vi) => { const { R, t: s, fx, fy, cx, cy } = v; for (const S of list) if (!S.flat) each(S, v, eye[vi], (c, X, cos, z0) => { sees[vi] = 1; for (let i = 0; i < S.reach; i++) { const e = T[i] * u, a = X[0] + e * S.N[0], b = X[1] + e * S.N[1], g = X[2] + e * S.N[2], z = R[6] * a + R[7] * b + R[8] * g + s[2]; if (z > 0.1 * u) vote[nT * c + i] += cos * fits(v, fx * (R[0] * a + R[1] * b + R[2] * g + s[0]) / z + cx, fy * (R[3] * a + R[4] * b + R[5] * g + s[1]) / z + cy, z); } }); });
  const blur = (a, S, n, r) => { const { cw, ch } = S, at = n * S.at, B = new Float32Array(n * cw * ch); for (let y = 0; y < ch; y++) for (let i = 0; i < n; i++) { let q = 0; for (let x = -r; x < cw; x++) { if (x + r < cw) q += a[at + n * (y * cw + x + r) + i]; if (x - r - 1 >= 0) q -= a[at + n * (y * cw + x - r - 1) + i]; if (x >= 0) B[n * (y * cw + x) + i] = q; } } for (let x = 0; x < cw; x++) for (let i = 0; i < n; i++) { let q = 0; for (let y = -r; y < ch; y++) { if (y + r < ch) q += B[n * ((y + r) * cw + x) + i]; if (y - r - 1 >= 0) q -= B[n * ((y - r - 1) * cw + x) + i]; if (y >= 0) a[at + n * (y * cw + x) + i] = q; } } };
  const sure = new Float32Array(nc); for (const S of list) { if (S.flat) continue; blur(vote, S, nT, 2); for (let c = S.at; c < S.at + S.cw * S.ch; c++) { let m = 0, at = 0; for (let i = 0; i < nT; i++) { const w = vote[nT * c + i] * Math.exp(-Math.abs(T[i]) / (S.reach > 11 ? 0.3 : 0.12)); if (w > m) { m = w; at = i; } } if (!(m > 1e-4)) continue; let q = 0, n = 0; for (let i = Math.max(0, at - 1); i <= Math.min(nT - 1, at + 1); i++) { q += vote[nT * c + i] * T[i]; n += vote[nT * c + i]; } sure[c] = Math.min(n, 20); away[c] = sure[c] * u * q / n; } for (let i = 0; i < 2; i++) { blur(away, S, 1, 2); blur(sure, S, 1, 2); } for (let c = S.at; c < S.at + S.cw * S.ch; c++) away[c] = sure[c] > 1e-6 ? away[c] / sure[c] : 0; }
  // walls, doors and table tops are flat: following the depth cell by cell bent a picture's frame and a table's edge. Where most of a sheet measures as one plane, how far off it lies is one number; cushions on a couch keep their own
  const HARD = /cupboard|cabinet|^Counter|sland|^Fridge|^Stove|^Microwave|^TV|able$|^Sideboard|^Shel/;
  for (const S of list) { if (S.flat || (S.u1 - S.u0) * (S.v1 - S.v0) < 0.2 * u * u) continue; const a = []; for (let c = S.at; c < S.at + S.cw * S.ch; c++) if (used[c] && sure[c] > 0.05) a.push(away[c]); if (!a.length) continue; a.sort((x, y) => x - y); const of = whose(centre(S)), T = house.things?.[of], hard = !!T && HARD.test(T.name || '') && Math.max(S.u1 - S.u0, S.v1 - S.v0) < (Math.max(T.w, T.d, T.tall) + 0.25) * u; /* not the wall behind it: that took the doors' colours */ let m = a[a.length >> 1];
    if (hard) { let top = 0; const f = FLAT * u; for (let i = 0, j = 0, q = 0; i < a.length; i++) { while (j < a.length && a[j] <= a[i] + f) j++; const n = (j - i) * (1 - 0.3 * Math.abs(a[i] + f / 2) / (0.2 * u)); if (n > top) { top = n; m = a[(i + j - 1) >> 1]; } } if (T?.kind === 'fridge') m = Math.max(-0.04 * u, Math.min(0.06 * u, m)); } // reflective fridge fronts fool depth: stay flush to its box
    if (hard || a.filter(v => Math.abs(v - m) < FLAT * u).length >= SHARE * a.length) { for (let c = S.at; c < S.at + S.cw * S.ch; c++) away[c] = m; } }
  onProgress(0.15);
  // ---- the frames lined up with each other on each sheet (js/housealign.js): slide[sheet].get(frame), in the model's units ----
  const q = SAMPLE * u, pics = list.map(() => new Map());
  for (let vi = 0; vi < views.length; vi++) { if (!sees[vi]) continue; const v = views[vi], E = eye[vi], im = await ready(v), gw = im.w >> 1, gh = im.h >> 1, g = new Uint8Array(gw * gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let m = 0; for (const o of [0, im.n, im.n * im.w, im.n * im.w + im.n]) { const k = im.n * (2 * y * im.w + 2 * x) + o; m += 77 * im.d[k] + 151 * im.d[k + 1] + 28 * im.d[k + 2]; } g[y * gw + x] = m >> 10; }
    for (const [si, S] of list.entries()) { if ((S.u1 - S.u0) * (S.v1 - S.v0) < 0.08 * u * u) continue; const vv = S.flat ? stood[vi] : v; let a0 = 1e9, a1 = -1, b0 = 1e9, b1 = -1; const on = []; each(S, vv, E, (c, X, cos, z, bx, by) => { if (cos < 0.2 || z > 4.5 * u || fits(v, bx, by, z) * same(vi, bx, by, S.N) < 0.2) return; const o = c - S.at, x = o % S.cw, y = (o / S.cw) | 0; on.push(o); a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y); }); if (on.length < 40) continue;
      const has = new Uint8Array(S.cw * S.ch); for (const o of on) has[o] = 1; const x0 = Math.floor((a0 - 1) * cell / q), y0 = Math.floor((b0 - 1) * cell / q), w = Math.ceil(a1 * cell / q) - x0, h = Math.ceil(b1 * cell / q) - y0, G = new Float32Array(w * h).fill(NaN), { R, fx, fy, cx, cy } = vv, t = vv.t;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const du = (x0 + x + 0.5) * q, dv = (y0 + y + 0.5) * q, i = Math.floor(du / cell) + 1, j = Math.floor(dv / cell) + 1, o = j * S.cw + i; if (i < 0 || j < 0 || i >= S.cw || j >= S.ch || !has[o]) continue; const a = S.u0 + du, b = S.v0 + dv, e = S.o + rise[S.at + o] + away[S.at + o], X0 = a * S.U[0] + b * S.V[0] + e * S.N[0], X1 = a * S.U[1] + b * S.V[1] + e * S.N[1], X2 = a * S.U[2] + b * S.V[2] + e * S.N[2], z = R[6] * X0 + R[7] * X1 + R[8] * X2 + t[2], px = ((fx * (R[0] * X0 + R[1] * X1 + R[2] * X2 + t[0])) / z + cx) * gw - 0.5, py = ((fy * (R[3] * X0 + R[4] * X1 + R[5] * X2 + t[1])) / z + cy) * gh - 0.5; if (!(px >= 0 && py >= 0 && px < gw - 1 && py < gh - 1)) continue; const ix = px | 0, iy = py | 0, A1 = px - ix, B1 = py - iy, k = iy * gw + ix; G[y * w + x] = (g[k] * (1 - A1) + g[k + 1] * A1) * (1 - B1) + (g[k + gw] * (1 - A1) + g[k + gw + 1] * A1) * B1; }
      pics[si].set(vi, { x0, y0, w, h, ...detailOf(G, w, h) }); } }
  const slide = slides(pics).map(M => new Map([...M].map(([v, s]) => [v, [s[0] * q, s[1] * q]])));
  // ---- which frames see each cell ----
  const detail = ({ d, n, w, h }) => { let s = 0, m = 0; for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) { const o = n * (y * w + x) + 1; s += Math.abs(4 * d[o] - d[o - 2 * n] - d[o + 2 * n] - d[o - 2 * n * w] - d[o + 2 * n * w]); m++; } return s / m; }; // how much fine detail a frame has: one blurred by the hand has less than the frames beside it
  // a place right beside something nearer or further: its outline is a few pixels off, and brought a fleck of that thing along
  const rim = (v, x, y, z, r) => { let m = 1; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a * r * v.fx, Y = y + b * r * v.fy; if (X > 0.01 && Y > 0.01 && X < 0.99 && Y < 0.99) m = Math.min(m, fits(v, X, Y, z)); } return 0.05 + 0.95 * m; };
  // what each frame has furniture before, 10 cm wider than it's built: frames lie a few cm off, and a chair's outline came out on the wall behind it, a TV's beside the TV (2026-12-29). Walls and floor there are painted by other frames if any see them
  const WIDE = 0.1 * u, solids = (house.things || []).filter(t => t.kind !== 'stairs').flatMap(t => (t.blocks || []).map((b, i) => ({ ...b, seat: t.seat || (i > 0 && /^TV/.test(t.name || '')) /* a screen too */ }))).map(b => { const P = b.p || [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const X = i * (b.w / 2 + WIDE), Z = j * (b.d / 2 + WIDE), cs = Math.cos(b.turn || 0), sn = Math.sin(b.turn || 0); return [b.x + X * cs - Z * sn, b.z + X * sn + Z * cs]; }), y = [floor + (b.from || 0) * u - (b.from ? WIDE : 0), floor + b.h * u + WIDE]; return Object.assign(y.flatMap(h => P.map(([x, z]) => [0, 1, 2].map(k => x * ax[0][k] + h * ax[1][k] + z * ax[2][k]))), { seat: b.seat }); });
  const before = views.map(v => { const { R, t: s, dw: w, dh: h } = v, D = new Float32Array(2 * w * h).fill(Infinity); /* past anything; past a chair */ for (const C of solids) { let mid = 0, ok = true; const P = C.map(X => { const z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + s[2]; mid += z / C.length; if (z < 0.1 * u) ok = false; return [(v.fx * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + s[0]) / z + v.cx) * w, (v.fy * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + s[1]) / z + v.cy) * h]; }); if (!ok) continue;
      P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = L => { const H = []; for (const q of L) { while (H.length > 1 && (H.at(-1)[0] - H.at(-2)[0]) * (q[1] - H.at(-2)[1]) - (H.at(-1)[1] - H.at(-2)[1]) * (q[0] - H.at(-2)[0]) <= 0) H.pop(); H.push(q); } H.pop(); return H; }, H = [...half(P), ...half(P.slice().reverse())]; // its outline there
      for (let y = Math.max(0, Math.floor(Math.min(...H.map(q => q[1])))); y < Math.min(h, Math.max(...H.map(q => q[1]))); y++) { let a = Infinity, b = -Infinity; H.forEach((q, i) => { const r = H[(i + 1) % H.length]; if ((q[1] > y + 0.5) === (r[1] > y + 0.5)) return; const x = q[0] + (y + 0.5 - q[1]) / (r[1] - q[1]) * (r[0] - q[0]); a = Math.min(a, x); b = Math.max(b, x); }); for (let x = Math.max(0, Math.ceil(a - 0.5)); x < Math.min(w, b - 0.5); x++) for (const o of C.seat ? [y * w + x, (h + y) * w + x] : [y * w + x]) D[o] = Math.min(D[o], mid); } } return D; });
  const bare = list.map(S => { const T = house.things?.[whose(centre(S))]; return !T || Math.max(S.u1 - S.u0, S.v1 - S.v0) > (Math.max(T.w, T.d, T.tall) + 0.25) * u; }) /* the wall behind a TV isn't the TV's */, past = (vi, x, y, z, up) => { const v = views[vi], D = before[vi], o = Math.floor(y * v.dh) * v.dw + Math.floor(x * v.dw); return !(z > D[o]) ? 1 : up && z > D[v.dw * v.dh + o] ? 0 : 0.05; }; // nothing at all past a chair: the wall's own colour is better there. Past the rest too, house 3 lost the tiles behind its counters
  const who = new Int16Array(KEEP * nc).fill(-1), how = new Float32Array(KEEP * nc), col = new Float32Array(3 * KEEP * nc), look = new Uint8Array(LOOK * KEEP * nc);
  // glass: each frame sees something else through it, or in it, and stitched together that was mush (house 3's coffee table). A top the frames disagree on is painted by as few as will do: the one that sees most of it best, then the next
  const lead = new Map(); for (const [si, S] of list.entries()) { const T = house.things?.[whose(centre(S))]; if (!T || !/able$/.test(T.name || '') || Math.abs(dot(S.N, ax[1])) < 0.9 || (S.u1 - S.u0) * (S.v1 - S.v0) < 0.2 * u * u) continue;
    const L = []; for (let vi = 0; vi < views.length; vi++) { if (!sees[vi]) continue; const v = views[vi], P = []; let sum = 0; each(S, v, eye[vi], (c, X, cos, z, bx, by) => { const w = fits(v, bx, by, z) * cos; if (w < 0.1) return; sum += w * Math.min(1, u / z); P.push(c, bx, by); }, slide[si].get(vi)); if (P.length > 60) L.push({ vi, sum, P }); }
    L.sort((a, b) => b.sum - a.sum); const some = []; for (const l of L) if (some.length < 8 && some.every(o => Math.hypot(...[0, 1, 2].map(k => eye[o.vi][k] - eye[l.vi][k])) > 0.25 * u)) some.push(l); const at = new Map(); for (const { vi, P } of some) { const im = await ready(views[vi]), g = []; for (let i = 0; i < P.length; i += 3) { const o = im.n * (Math.min(im.h - 1, (P[i + 2] * im.h) | 0) * im.w + Math.min(im.w - 1, (P[i + 1] * im.w) | 0)); g.push((im.d[o] + im.d[o + 1] + im.d[o + 2]) / 3); } const m = g.reduce((a, b) => a + b, 0) / g.length; g.forEach((v, i) => { const c = P[3 * i]; if (!at.has(c)) at.set(c, []); at.get(c).push(v / m); }); }
    const off = [...at.values()].filter(a => a.length > 2).map(a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); }).sort((a, b) => a - b); if (off[off.length >> 1] > 0.13) { const got = new Set(), order = new Map(); let f = 1000; for (let n = 0; n < 4; n++) { let best = null, top = 0.05 * L[0].P.length / 3; for (const l of L) { if (order.has(l.vi)) continue; let add = 0; for (let i = 0; i < l.P.length; i += 3) if (!got.has(l.P[i])) add++; const v = add * l.sum / (l.P.length / 3); if (add > top && v > (best?.v || 0)) best = { l, v }; } if (!best) break; order.set(best.l.vi, f); f /= 5; for (let i = 0; i < best.l.P.length; i += 3) got.add(best.l.P[i]); } lead.set(si, order); S.few = true; } }
  for (let vi = 0; vi < views.length; vi++) {
    if (!sees[vi]) continue; const v = views[vi], im = await ready(v); v.fine ??= detail(im);
    for (const [si, S] of list.entries()) each(S, S.flat ? stood[vi] : v, eye[vi], (c, X, cos, z, bx, by) => {
      const best = fits(v, bx, by, z) * same(vi, bx, by, S.N); if (best < 0.05) return; const near = Math.min(1, v.fy * im.h * cos / (z * k)), edge = Math.min(1, 12 * Math.min(bx, by, 1 - bx, 1 - by)), w = best * near * near * cos * (0.3 + 0.7 * edge) * (S.flat || (S.u1 - S.u0) * (S.v1 - S.v0) > 3 * u * u ? rim(v, bx, by, z, 0.9 * cell / z) : 1) * (bare[si] ? past(vi, bx, by, z, upright(S)) : 1) * (lead.get(si)?.get(vi) || 1); // walls and floors: a couch has no crisp outline to keep away from
      let j = KEEP * c, e = j + KEEP, m = j; for (; j < e; j++) if (how[j] < how[m]) m = j; if (w <= how[m]) return;
      const rx = Math.max(1, (0.35 * cell * v.fx * im.w / z) | 0); let r = 0, g = 0, l = 0; for (const [ix, iy] of [[0, 0], [rx, 0], [-rx, 0], [0, rx], [0, -rx]]) { const o = im.n * (Math.min(im.h - 1, Math.max(0, ((by * im.h) | 0) + iy)) * im.w + Math.min(im.w - 1, Math.max(0, ((bx * im.w) | 0) + ix))); r += im.d[o]; g += im.d[o + 1]; l += im.d[o + 2]; }
      { // the cell as a small picture (4 x 4), so that a joint knows a tile's line or a frame's edge from bare floor
        const { R, fx, fy } = v, at = (N, d) => { const a = R[6] * N[0] + R[7] * N[1] + R[8] * N[2]; return [d * (fx * (R[0] * N[0] + R[1] * N[1] + R[2] * N[2]) - (bx - v.cx) * a) / z * im.w, d * (fy * (R[3] * N[0] + R[4] * N[1] + R[5] * N[2]) - (by - v.cy) * a) / z * im.h]; }, A = at(S.U, cell / 4), B = at(S.V, cell / 4); let o = LOOK * m;
        for (let q = -1.5; q < 2; q++) for (let p = -1.5; p < 2; p++) { const x = Math.min(im.w - 1, Math.max(0, (bx * im.w + p * A[0] + q * B[0]) | 0)), y = Math.min(im.h - 1, Math.max(0, (by * im.h + p * A[1] + q * B[1]) | 0)), i = im.n * (y * im.w + x); look[o++] = (77 * im.d[i] + 151 * im.d[i + 1] + 28 * im.d[i + 2]) >> 8; } }
      who[m] = vi; how[m] = w; col[3 * m] = r / 5; col[3 * m + 1] = g / 5; col[3 * m + 2] = l / 5;
    }, slide[si].get(vi));
    onProgress(0.15 + 0.35 * (vi + 1) / views.length);
  }
  // ---- the frames' light evened: each one's gain, from the places it shares with others ----
  const level = new Uint8Array(nc); for (const S of list) if (S.flat) level.fill(1, S.at, S.at + S.cw * S.ch); // a frame moved onto the floor doesn't set the light by it: its planks may lie a little off
  const G = new Float32Array(3 * views.length).fill(1), mid = new Float32Array(3 * nc).fill(-1);
  for (let it = 0; it < 6; it++) {
    for (let c = 0; c < nc; c++) for (let b = 0; b < 3; b++) { const V = []; for (let j = KEEP * c; j < KEEP * c + KEEP; j++) if (who[j] >= 0) V.push(col[3 * j + b] * G[3 * who[j] + b]); if (V.length) { V.sort((x, y) => x - y); mid[3 * c + b] = V.length & 1 ? V[V.length >> 1] : (V[V.length / 2] + V[V.length / 2 - 1]) / 2; } }
    if (it === 5) break; const R = Array.from({ length: 3 * views.length }, () => []); for (let j = 0; j < KEEP * nc; j++) { if (who[j] < 0) continue; const c = (j / KEEP) | 0; if (who[KEEP * c + 1] < 0 || (level[c] && stood[who[j]] !== views[who[j]])) continue; for (let b = 0; b < 3; b++) if (col[3 * j + b] > 12 && col[3 * j + b] < 245 && mid[3 * c + b] > 8) R[3 * who[j] + b].push(Math.log(mid[3 * c + b] / col[3 * j + b])); }
    R.forEach((r, i) => { if (r.length < 30) return; r.sort((a, b) => a - b); G[i] = Math.min(1.8, Math.max(0.55, Math.exp(0.97 * r[r.length >> 1]))); });
  }
  // a white sink or fridge as good as blown out in a frame is white whatever the light: the frame's tint taken off it turned it green. It gets the lightness alone (lit: how far that goes, 0..1)
  { for (let j = 0; j < KEEP * nc; j++) { if (who[j] < 0) continue; const l = lit(col[3 * j], col[3 * j + 1], col[3 * j + 2]), o = 3 * who[j]; if (l) for (let b = 0; b < 3; b++) col[3 * j + b] *= 1 - l + l * G[o + 1] / G[o + b]; }
    for (let c = 0; c < nc; c++) for (let b = 0; b < 3; b++) { const V = []; for (let j = KEEP * c; j < KEEP * c + KEEP; j++) if (who[j] >= 0) V.push(col[3 * j + b] * G[3 * who[j] + b]); if (V.length) { V.sort((x, y) => x - y); mid[3 * c + b] = (V[V.length >> 1] + V[(V.length - 1) >> 1]) / 2; } } }
  const few = new Uint8Array(nc); for (const S of list) if (S.few) few.fill(1, S.at, S.at + S.cw * S.ch);
  // ---- the best that agree with the rest; a cell keeps to the frames its neighbours use, so a picture on the wall comes from one or two frames ----
  for (let j = 0; j < KEEP * nc; j++) { if (who[j] < 0) continue; const c = (j / KEEP) | 0; if (few[c]) continue; let d = 0; for (let b = 0; b < 3; b++) d += Math.abs(col[3 * j + b] * G[3 * who[j] + b] - mid[3 * c + b]); how[j] *= Math.exp(-((d / 110) ** 2)); }
  const crisp = views.map((v, i) => { let m = 0; for (let j = Math.max(0, i - 5); j <= Math.min(views.length - 1, i + 5); j++) m = Math.max(m, views[j].fine || 0); return m > 0 && v.fine ? Math.min(1, v.fine / m) ** 2 : 1; }); for (let j = 0; j < KEEP * nc; j++) if (who[j] >= 0) how[j] *= crisp[who[j]];
  // seen in scraps (stairs behind their railing, a sofa's far end): each brought a blotch of its own. A cell with under half of what's round it seen, by two frames each, goes with the unseen; S.own: the scraps' middle colour, for a sheet with nothing else
  for (const S of list) {
    const { cw, ch } = S, ok = new Float32Array(cw * ch), bits = []; for (let c = 0; c < cw * ch; c++) for (let j = 0; j < 2; j++) if (who[KEEP * (S.at + c) + j] >= 0) ok[c] += 0.5;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let n = 0, m = 0; for (let b = Math.max(0, y - 4); b <= Math.min(ch - 1, y + 4); b++) for (let a = Math.max(0, x - 4); a <= Math.min(cw - 1, x + 4); a++) if (used[S.at + b * cw + a]) { n++; m += ok[b * cw + a]; } if (m >= 0.45 * n) continue; const c = S.at + y * cw + x; if (mid[3 * c] >= 0) bits.push(c); how.fill(0, KEEP * c, KEEP * c + KEEP); }
    if (bits.length > 12) S.own = [0, 1, 2].map(b => { const a = bits.map(c => mid[3 * c + b]).sort((x, y) => x - y); return a[a.length >> 1]; });
  }
  const slot = (c, v) => { for (let j = KEEP * c; j < KEEP * c + KEEP; j++) if (who[j] === v) return j; return -1; };
  // the floor's last 15 cm before a wall take nothing plainly lighter than the floor beside them: the skirting's white lay on it wherever a frame stood a few cm off (2026-12-29)
  for (const S of list) { if (!S.flat) continue; const { cw, ch } = S, lum = c => mid[3 * c] + mid[3 * c + 1] + mid[3 * c + 2], r = Math.ceil(0.6 * u / cell), E = [...house.edges, ...(house.inner || [])], by = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { if (!used[S.at + y * cw + x]) continue; const a = S.u0 + (x - 0.5) * cell, b = S.v0 + (y - 0.5) * cell, X = [0, 1, 2].map(j => a * S.U[j] + b * S.V[j]), px = dot(X, ax[0]), pz = dot(X, ax[2]); if (E.some(([p, q, P, Q]) => { const dx = P - p, dz = Q - q, t = Math.max(0, Math.min(1, ((px - p) * dx + (pz - q) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - p - t * dx, pz - q - t * dz) < 0.15 * u; })) by[y * cw + x] = 1; }
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { if (!by[y * cw + x]) continue; const L = []; for (let j = Math.max(0, y - r); j <= Math.min(ch - 1, y + r); j += 2) for (let i = Math.max(0, x - r); i <= Math.min(cw - 1, x + r); i += 2) { const c = S.at + j * cw + i; if (used[c] && !by[j * cw + i] && mid[3 * c] >= 0) L.push(lum(c)); } if (L.length < 12) continue; L.sort((p, q) => p - q); const top = 1.1 * L[Math.floor(0.9 * L.length)] + 15, c = S.at + y * cw + x;
      for (let j = KEEP * c; j < KEEP * c + KEEP; j++) if (who[j] >= 0 && [0, 1, 2].reduce((v, b) => v + col[3 * j + b] * G[3 * who[j] + b], 0) > top) how[j] = 0; }
    // and nowhere what fewer than four frames saw far darker or lighter than the floor around: the black gap under a front door lay half a metre into the room (2026-12-29). A mat or a rug is seen by more
    const lit3 = j => col[3 * j] * G[3 * who[j]] + col[3 * j + 1] * G[3 * who[j] + 1] + col[3 * j + 2] * G[3 * who[j] + 2];
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const c = S.at + y * cw + x; if (!used[c] || mid[3 * c] < 0) continue; const L = []; for (let q = Math.max(0, y - r); q <= Math.min(ch - 1, y + r); q += 2) for (let i = Math.max(0, x - r); i <= Math.min(cw - 1, x + r); i += 2) { const e = S.at + q * cw + i; if (used[e] && mid[3 * e] >= 0) L.push(lum(e)); } if (L.length < 12) continue; L.sort((p, q) => p - q);
      const low = 0.55 * L[L.length >> 1], top = 1.25 * L[Math.floor(0.9 * L.length)] + 15, odd = []; for (let j = KEEP * c; j < KEEP * c + KEEP; j++) if (who[j] >= 0 && how[j] > 0) { const l = lit3(j); if (l < low || l > top) odd.push(j); } if (odd.length < 4) for (const j of odd) how[j] = 0; } }
  const good = how.slice(); for (const S of list) choose(S, { used, who, how, col, look, G, mid, K: KEEP }); // which frame paints what (js/housecut.js)
  const none = []; let seen = 0, all = 0; for (let c = 0; c < nc; c++) { if (!used[c]) continue; all++; let m = 0; for (let j = KEEP * c; j < KEEP * c + KEEP; j++) m = Math.max(m, how[j]); if (m < 1e-3) { none.push(c); mid[3 * c] = -1; for (let j = KEEP * c; j < KEEP * c + KEEP; j++) how[j] = 0; continue; } seen++; let s = 0; for (let j = KEEP * c; j < KEEP * c + KEEP; j++) { how[j] = (how[j] / m) ** 6; s += how[j]; } for (let j = KEEP * c; j < KEEP * c + KEEP; j++) how[j] /= s; }
  // ---- no step where one frame takes over from the next: how much lighter each cell is than its neighbour is asked of the frames that see both, and the whole sheet solved from that ----
  const evens = seamless(list, { used, who, how, good, col, G, mid, nc, KEEP });
  // ---- the picture ----
  const sum = new Float32Array(4 * A * A), by = Array.from({ length: views.length }, () => []); for (const [si, S] of list.entries()) { const on = new Set(); for (let j = KEEP * S.at; j < KEEP * (S.at + S.cw * S.ch); j++) if (how[j] > 0.004) on.add(who[j]); for (const v of on) by[v].push(si); }
  for (let vi = 0; vi < views.length; vi++) {
    if (!by[vi].length) continue; const v = views[vi], { R, fx, fy, cx, cy } = v, im = await ready(v), g = [G[3 * vi], G[3 * vi + 1], G[3 * vi + 2]];
    for (const si of by[vi]) { const S = list[si], s = (S.flat ? stood[vi] : v).t, W = new Float32Array(S.cw * S.ch), go = slide[si].get(vi) || [0, 0];
      for (let c = 0; c < W.length; c++) { const j = used[S.at + c] ? slot(S.at + c, vi) : -1; if (j >= 0) W[c] = how[j]; }
      // between four cells' middles, everything runs evenly
      for (let y = 0; y < S.ch - 1; y++) for (let x = 0; x < S.cw - 1; x++) {
        const c = y * S.cw + x, q = [c, c + 1, c + S.cw, c + S.cw + 1], w = q.map(i => W[i]); if (!(w[0] + w[1] + w[2] + w[3] > 0)) continue; const h = q.map(i => away[S.at + i] + (used[S.at + i] ? rise[S.at + i] : rise[S.at + c]));
        for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
          const a = (i + 0.5) / C, b = (j + 0.5) / C, ww = (w[0] * (1 - a) + w[1] * a) * (1 - b) + (w[2] * (1 - a) + w[3] * a) * b; if (!(ww > 0.002)) continue; const tx = x * C + C / 2 + i, ty = y * C + C / 2 + j, e = S.o + (h[0] * (1 - a) + h[1] * a) * (1 - b) + (h[2] * (1 - a) + h[3] * a) * b, uu = S.u0 + (tx + 0.5 - C) / k + go[0], vv = S.v0 + (ty + 0.5 - C) / k + go[1];
          const X0 = uu * S.U[0] + vv * S.V[0] + e * S.N[0], X1 = uu * S.U[1] + vv * S.V[1] + e * S.N[1], X2 = uu * S.U[2] + vv * S.V[2] + e * S.N[2], z = R[6] * X0 + R[7] * X1 + R[8] * X2 + s[2]; if (!(z > 0)) continue; const px = (fx * (R[0] * X0 + R[1] * X1 + R[2] * X2 + s[0]) / z + cx) * im.w - 0.5, py = (fy * (R[3] * X0 + R[4] * X1 + R[5] * X2 + s[1]) / z + cy) * im.h - 0.5; if (px < 0 || py < 0 || px >= im.w - 1 || py >= im.h - 1) continue;
          const ix = px | 0, iy = py | 0, A1 = px - ix, B1 = py - iy, o = im.n * (iy * im.w + ix), r = o + im.n * im.w, n = im.n, T = 4 * ((S.y + ty) * A + S.x + tx); const c0 = (im.d[o] * (1 - A1) + im.d[o + n] * A1) * (1 - B1) + (im.d[r] * (1 - A1) + im.d[r + n] * A1) * B1, c1 = (im.d[o + 1] * (1 - A1) + im.d[o + n + 1] * A1) * (1 - B1) + (im.d[r + 1] * (1 - A1) + im.d[r + n + 1] * A1) * B1, c2 = (im.d[o + 2] * (1 - A1) + im.d[o + n + 2] * A1) * (1 - B1) + (im.d[r + 2] * (1 - A1) + im.d[r + n + 2] * A1) * B1, l = lit(c0, c1, c2); sum[T] += ww * c0 * (g[0] + l * (g[1] - g[0])); sum[T + 1] += ww * c1 * g[1]; sum[T + 2] += ww * c2 * (g[2] + l * (g[1] - g[2])); sum[T + 3] += ww;
        }
      }
    }
    onProgress(0.5 + 0.45 * (vi + 1) / views.length);
  }
  // ---- what no frame saw takes the colour round it: from its own sheet, or else from the nearest sheet seen of the same thing (a tree's far side had the floor's), or of any ----
  for (const S of list) {
    const lv = [{ w: S.cw, h: S.ch, a: new Float32Array(4 * S.cw * S.ch) }]; let any = false; for (let c = 0; c < S.cw * S.ch; c++) if (used[S.at + c] && mid[3 * (S.at + c)] >= 0) { any = true; for (let b = 0; b < 3; b++) lv[0].a[4 * c + b] = mid[3 * (S.at + c) + b]; lv[0].a[4 * c + 3] = 1; } if (!any) { S.blank = true; continue; }
    while (lv.at(-1).w > 1 || lv.at(-1).h > 1) { const p = lv.at(-1), w = (p.w + 1) >> 1, h = (p.h + 1) >> 1, a = new Float32Array(4 * w * h); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = 4 * (y * p.w + x), o = 4 * ((y >> 1) * w + (x >> 1)); for (let b = 0; b < 4; b++) a[o + b] += p.a[i + b]; } for (let i = 0; i < a.length; i += 4) { const n = a[i + 3], q = Math.min(1, n) / (n || 1); for (let b = 0; b < 4; b++) a[i + b] *= q; } lv.push({ w, h, a }); }
    for (let l = lv.length - 2; l >= 0; l--) { const p = lv[l], q = lv[l + 1]; for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = 4 * (y * p.w + x), miss = 1 - p.a[i + 3]; if (miss <= 0) continue; const gx = Math.max(0, Math.min(q.w - 1, x / 2 - 0.25)), gy = Math.max(0, Math.min(q.h - 1, y / 2 - 0.25)), x0 = gx | 0, y0 = gy | 0, x1 = Math.min(q.w - 1, x0 + 1), y1 = Math.min(q.h - 1, y0 + 1), a = gx - x0, b = gy - y0; for (let m = 0; m < 4; m++) p.a[i + m] += miss * ((q.a[4 * (y0 * q.w + x0) + m] * (1 - a) + q.a[4 * (y0 * q.w + x1) + m] * a) * (1 - b) + (q.a[4 * (y1 * q.w + x0) + m] * (1 - a) + q.a[4 * (y1 * q.w + x1) + m] * a) * b); } }
    let on = 0, n = 0; for (let c = S.at; c < S.at + S.cw * S.ch; c++) if (used[c]) { n++; if (mid[3 * c] >= 0) on++; } if (on < 0.33 * n) S.thin = Uint8Array.from({ length: S.cw * S.ch }, (_, c) => (used[S.at + c] && mid[3 * (S.at + c)] >= 0 ? 0 : 1));
    for (let c = 0; c < S.cw * S.ch; c++) if (!used[S.at + c] || mid[3 * (S.at + c)] < 0) for (let b = 0; b < 3; b++) mid[3 * (S.at + c) + b] = lv[0].a[4 * c + b] / (lv[0].a[4 * c + 3] || 1);
  }
  const wide = S => S.thin && upright(S) && whose(centre(S)) < 0, have = list.filter(S => !S.blank && !wide(S)).map(S => ({ m: centre(S), of: whose(centre(S)), c: (() => { const a = [0, 0, 0]; let n = 0; for (let c = S.at; c < S.at + S.cw * S.ch; c++) if (used[c]) { n++; for (let b = 0; b < 3; b++) a[b] += mid[3 * c + b]; } S.n = n; return a.map(v => v / n); })(), n: S.n, wall: upright(S) && whose(centre(S)) < 0 }));
  const walls = m => { const a = [0, 0, 0]; let W = 0; for (const q of have) if (q.wall) { const w = q.n * Math.exp(-Math.hypot(q.m[0] - m[0], q.m[1] - m[1], q.m[2] - m[2]) / (1.5 * u)); W += w; for (let b = 0; b < 3; b++) a[b] += w * q.c[b]; } return W > 0 ? a.map(v => v / W) : null; }; // an unseen wall is the colour of the walls about it: from its own scraps one came out orange, or as whatever hung nearest
  // one flight of stairs is one carpet, and its treads, the best seen, tell which: house 1's lowest risers were white, painted from a door by a frame that lies wrong
  { const steps = list.filter(S => { const m = centre(S), t = house.things[whose(m)]; return t?.kind === 'stairs' && (dot(m, ax[1]) - floor) / u < t.tall + 0.03 && Math.min(S.u1 - S.u0, S.v1 - S.v0) < 0.4 * u && (!upright(S) || Math.abs(dot(S.U, ax[1])) * (S.u1 - S.u0) + Math.abs(dot(S.V, ax[1])) * (S.v1 - S.v0) < 0.3 * u); /* not the walls beside them, nor a corner of one */ }), shown = S => { const L = []; for (let c = S.at; c < S.at + S.cw * S.ch; c++) if (used[c] && mid[3 * c] >= 0 && !(S.thin && S.thin[c - S.at])) L.push([mid[3 * c], mid[3 * c + 1], mid[3 * c + 2]]); return L; }, mean = L => [0, 1, 2].map(a => L.map(q => q[a]).sort((x, y) => x - y)[L.length >> 1]), light = q => Math.log(q[0] + q[1] + q[2] + 1), carpet = steps.filter(S => !upright(S)).flatMap(shown);
    if (carpet.length > 100) { const tread = mean(carpet), clean = S => c => { const q = [0, 0, 0], X = S.x + (c % S.cw) * C, Y = S.y + ((c / S.cw) | 0) * C, e = 3 * (S.at + c); for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) { const o = 4 * ((Y + y) * A + X + x); if (!(sum[o + 3] > 0.05)) return false; for (let b = 0; b < 3; b++) q[b] += sum[o + b] / sum[o + 3] * evens[e + b] / (C * C); } return Math.abs(light(q) - light(tread)) < 0.3; };
      // the largest clean piece of any tread is laid over all of them in pieces taken from all over it (laid back and forth, any dark spot in it came back every 15 cm): frames of steps, a step's height off, came out as patches with white skirting between
      let best = null; for (const S of steps) if (!upright(S)) { const g = clean(S), H = new Int32Array(S.cw); for (let y = 0; y < S.ch; y++) for (let x = 0; x < S.cw; x++) { H[x] = g(y * S.cw + x) ? H[x] + 1 : 0; for (let w = 1, h = H[x]; h > 0; w++) { const v = w * h * Math.min(1, h * cell / (0.15 * u)) * Math.min(1, w * cell / (0.15 * u)); if (!best || v > best.v) best = { S, v, x: x - w + 1, y: y - h + 1, w, h }; if (x - w < 0) break; h = Math.min(h, H[x - w]); } } }
      if (best && Math.min(best.w, best.h) > 7) { best.x++; best.y++; best.w -= 2; best.h -= 2; } // its rim borders on what isn't carpet: a dark line there came back as ticks all over
      const lay = best && Math.min(best.w, best.h) * cell > 0.06 * u, W = lay ? best.w * C : 0, HH = lay ? best.h * C : 0, cut = new Float32Array(3 * W * HH); for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) { const o = 4 * ((best.S.y + best.y * C + y) * A + best.S.x + best.x * C + x), e = 3 * (best.S.at + (best.y + ((y / C) | 0)) * best.S.cw + best.x + ((x / C) | 0)); for (let b = 0; b < 3; b++) cut[3 * (y * W + x) + b] = sum[o + b] / sum[o + 3] * evens[e + b]; }
      if (lay) { const r = C, blur = new Float32Array(3 * W * HH); for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) { const q = [0, 0, 0]; let n = 0; for (let j = Math.max(0, y - r); j <= Math.min(HH - 1, y + r); j += 2) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i += 2) { n++; for (let b = 0; b < 3; b++) q[b] += cut[3 * (j * W + i) + b]; } for (let b = 0; b < 3; b++) blur[3 * (y * W + x) + b] = q[b] / n; } for (let i = 0; i < cut.length; i++) cut[i] = tread[i % 3] * Math.min(1.5, Math.max(0.65, cut[i] / Math.max(8, blur[i]))); } // the light on that one tread isn't the carpet's
      const B = Math.max(4, Math.min(W, HH) >> 1), pick = (a, b, n) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return Math.floor((h - Math.floor(h)) * n); };
      for (const S of steps) { const dim = upright(S) ? 0.6 : 1, like = tread.map(v => dim * v); S.blank = false; S.thin = null; for (let i = S.at; i < S.at + S.cw * S.ch; i++) { mid.set(like, 3 * i); evens.fill(1, 3 * i, 3 * i + 3); }
        // carpet is wrapped over a step's edge: the top 3 cm of a riser are as light as the tread. Without that a flight seen from its foot was one dark board
        const nose = (x, y) => { if (dim === 1) return 1; const v = Math.abs(dot(S.V, ax[1])) > 0.7, top = dot(v ? S.V : S.U, ax[1]) > 0, at = ((v ? y : x) + 0.5 - C) / k, from = (top ? (v ? S.v1 - S.v0 : S.u1 - S.u0) - at : at) / u; return from < 0.03 ? 0.97 : Math.max(0.5, Math.min(0.6, 0.5 + 2 * (from - 0.03))) + 0.4 * Math.max(0, 1 - (from - 0.03) / 0.012); };
        for (let y = 0; y < S.ch * C; y++) for (let x = 0; x < S.cw * C; x++) { const o = 4 * ((S.y + y) * A + S.x + x); if (!lay) { sum.fill(0, o, o + 4); continue; } const gx = Math.floor(x / B), gy = Math.floor(y / B), fx = x / B - gx, fy = y / B - gy, q = [0, 0, 0]; let n = 0;
          for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const w = ((i ? fx : 1 - fx) * (j ? fy : 1 - fy)) ** 4; if (w < 1e-5) continue; const c = gx + i + S.at, d = gy + j, X = pick(c, d, W - B + 1) + ((x + B * c) % B), Y = pick(d, c + 7, HH - B + 1) + ((y + B * d) % B), k = 3 * (Y * W + X); n += w; for (let b = 0; b < 3; b++) q[b] += w * cut[k + b]; }
          const shade = nose(x, y); for (let b = 0; b < 3; b++) sum[o + b] = shade * q[b] / n; sum[o + 3] = 1; } } } }
  // ---- floor completion: unseen floor behind chairs/tables is seamlessly patched from the largest clean filmed floor patch ----
  // Track truly unfilmed floor texels first so MI-GAN (strictly safe narrow/spiderweb holes via filterSafeHoles) can refine them without touching huge blank areas.
  const floorHoles = new Map();
  for (const S of list) {
    if (!S.flat || S.blank) continue;
    const { cw, ch } = S, sw = cw * C, sh = ch * C, hm = new Uint8Array(sw * sh);
    let any = 0;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      if (!used[S.at + ((y / C) | 0) * cw + ((x / C) | 0)]) continue;
      if (sum[4 * ((S.y + y) * A + S.x + x) + 3] <= 0.15) { hm[y * sw + x] = 1; any++; }
    }
    if (any) floorHoles.set(S, hm);
  }
  for (const S of list) {
    if (!S.flat || S.blank) continue;
    const { cw, ch } = S, has = new Uint8Array(cw * ch), H = new Int32Array(cw);
    let best = null;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const c = y * cw + x, o = 4 * ((S.y + y * C) * A + S.x + x * C);
      let ok = sum[o + 3] > 0.25;
      if (ok && mid[3 * (S.at + c)] < 0) ok = false;
      has[c] = ok ? 1 : 0;
      H[x] = ok ? H[x] + 1 : 0;
      for (let w = 1, h = H[x]; h > 0 && w <= 24; w++) {
        const v = w * h;
        if (!best || v > best.v) best = { v, x: x - w + 1, y: y - h + 1, w, h };
        if (x - w < 0) break;
        h = Math.min(h, H[x - w]);
      }
    }
    if (!best || Math.min(best.w, best.h) < 4) continue;
    const W = best.w * C, HH = best.h * C, B = Math.max(8, Math.min(W, HH) >> 1);
    const pick = (a, b, n) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return Math.floor((h - Math.floor(h)) * n); };
    for (let y = 0; y < ch * C; y++) for (let x = 0; x < cw * C; x++) {
      const o = 4 * ((S.y + y) * A + S.x + x);
      if (sum[o + 3] > 0.15) continue; // keep every real filmed floor pixel untouched
      const gx = Math.floor(x / B), gy = Math.floor(y / B), c0 = gx + gy + S.at;
      const X = best.x * C + pick(c0, gy, Math.max(1, W - B)) + ((x + B * gx) % B);
      const Y = best.y * C + pick(gy, c0 + 7, Math.max(1, HH - B)) + ((y + B * gy) % B);
      const src = 4 * ((S.y + Y) * A + S.x + X);
      if (!(sum[src + 3] > 0.1)) continue;
      for (let b = 0; b < 3; b++) sum[o + b] = sum[src + b] / sum[src + 3];
      sum[o + 3] = 1;
    }
  }
  for (const S of list) if (!S.blank && wide(S)) { const w = walls(centre(S)); if (!w) continue; const { cw, ch } = S, been = S.thin.slice(); // loose blots under 0.3 m2 go too
    for (let c = 0; c < cw * ch; c++) { if (been[c]) continue; been[c] = 1; const Q = [c]; for (let i = 0; i < Q.length; i++) { const x = Q[i] % cw; for (const e of [x ? Q[i] - 1 : -1, x < cw - 1 ? Q[i] + 1 : -1, Q[i] - cw, Q[i] + cw]) if (e >= 0 && e < cw * ch && !been[e]) { been[e] = 1; Q.push(e); } } if (Q.length * cell * cell > 0.3 * u * u) continue;
      for (const e of Q) { S.thin[e] = 1; const X = S.x + (e % cw) * C, Y = S.y + ((e / cw) | 0) * C; for (let j = -C / 2; j < 1.5 * C; j++) for (let i = -C / 2; i < 1.5 * C; i++) if (X + i >= S.x && Y + j >= S.y && X + i < S.x + cw * C && Y + j < S.y + ch * C) sum.fill(0, 4 * ((Y + j) * A + X + i), 4 * ((Y + j) * A + X + i) + 4); } }
    S.thin.forEach((t, c) => { if (t) mid.set(w, 3 * (S.at + c)); }); } // a wall hardly filmed: its few scraps, spread over all of it, were one big smear
  // chairs of one name are alike: a back nobody filmed takes what is seen at that place on the others, not the grey of a leg (2026-12-29)
  const place = (m, T) => { const X = dot(m, ax[0]) - T.x, Z = dot(m, ax[2]) - T.z, cs = Math.cos(T.turn || T.blocks[0].turn || 0), sn = Math.sin(T.turn || T.blocks[0].turn || 0); return [Math.abs(X * cs + Z * sn), dot(m, ax[1]) - floor, -X * sn + Z * cs]; }, alike = (m, T) => { if (!T?.seat) return null; const P = place(m, T), L = []; for (const q of have) { const Q = house.things[q.of]; if (Q?.seat && Q.name === T.name) { const R = place(q.m, Q); L.push([Math.hypot(P[0] - R[0], P[1] - R[1], P[2] - R[2]), q]); } } L.sort((a, b) => a[0] - b[0]); const near = L.filter(e => e[0] < 0.2 * u).slice(0, 5), n = near.reduce((v, e) => v + e[1].n, 0); return n ? [0, 1, 2].map(b => near.reduce((v, e) => v + e[1].n * e[1].c[b], 0) / n) : null; };
  for (const S of list) if (S.blank) { const m = centre(S), of = whose(m); let b = (of < 0 && upright(S) && walls(m)) || alike(m, house.things?.[of]) || S.own || null, d = Infinity; if (!b) for (const q of have) { const e = Math.hypot(q.m[0] - m[0], q.m[1] - m[1], q.m[2] - m[2]) + (of >= 0 && q.of !== of ? 100 * u : 0); if (e < d) { d = e; b = q.c; } } for (let c = S.at; c < S.at + S.cw * S.ch; c++) mid.set(b || base, 3 * c); }
  for (let i = 0; i < A * A; i++) { for (let b = 0; b < 3; b++) rgba[4 * i + b] = base[b]; rgba[4 * i + 3] = 255; }
  for (const S of list) for (let ty = 0; ty < S.ch * C; ty++) for (let tx = 0; tx < S.cw * C; tx++) {
    const gx = Math.min(S.cw - 1.001, Math.max(0, (tx + 0.5) / C - 0.5)), gy = Math.min(S.ch - 1.001, Math.max(0, (ty + 0.5) / C - 0.5)), x = gx | 0, y = gy | 0, a = gx - x, b = gy - y, c = 3 * (S.at + y * S.cw + x), d = c + 3 * S.cw, o = 4 * ((S.y + ty) * A + S.x + tx), w = Math.min(1, 2.5 * sum[o + 3]), n = sum[o + 3] || 1;
    for (let m = 0; m < 3; m++) rgba[o + m] = w * sum[o + m] / n * ((evens[c + m] * (1 - a) + evens[c + 3 + m] * a) * (1 - b) + (evens[d + m] * (1 - a) + evens[d + 3 + m] * a) * b) + (1 - w) * ((mid[c + m] * (1 - a) + mid[c + 3 + m] * a) * (1 - b) + (mid[d + m] * (1 - a) + mid[d + 3 + m] * a) * b);
  }
  // ---- MI-GAN refinement strictly on small/narrow missing floor patches (S.flat) ----
  // filterSafeHoles() keeps only gaps within 20 texels of real filmed floor so large unfilmed areas never hallucinate fake objects.
  if (floorHoles.size && shouldUseMigan()) {
    try {
      for (const [S, hm] of floorHoles) {
        const sw = S.cw * C, sh = S.ch * C;
        const safe = filterSafeHoles(hm, sw, sh, { maxRadius: 20 });
        let nSafe = 0; for (let i = 0; i < safe.length; i++) nSafe += safe[i];
        if (nSafe < 16) continue;
        const buf = new Uint8Array(4 * sw * sh);
        for (let y = 0; y < sh; y++) {
          const src = 4 * ((S.y + y) * A + S.x);
          buf.set(rgba.subarray(src, src + 4 * sw), 4 * y * sw);
        }
        const info = await inpaintRgba(buf, safe, sw, sh, { maxTiles: 4, autoRelease: false });
        if (!info?.ok || !info.filled) continue;
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
          const i = y * sw + x;
          if (!safe[i]) continue;
          const dst = 4 * ((S.y + y) * A + S.x + x), src = 4 * i;
          rgba[dst] = buf[src]; rgba[dst + 1] = buf[src + 1]; rgba[dst + 2] = buf[src + 2]; rgba[dst + 3] = 255;
        }
      }
    } catch { /* fall back cleanly to the tiled floor completion already in rgba */ }
    finally { await releaseMigan(); }
  }
  // a worktop's edge is 2 to 4 cm high and the frames lie as far off, so it came out as a stripe of whatever is above or below it: it takes what its top has just inside the edge, a little darker, as the same slab
  for (const S of mesh.rims ? list : []) { const f = mesh.rims.get(S.tris[0]), Q = f === undefined ? null : list.find(q => q.tris.includes(f)); if (!Q) continue; for (let ty = 0; ty < S.ch * C; ty++) for (let tx = 0; tx < S.cw * C; tx++) {
    const a = S.u0 + (tx + 0.5 - C) / k, b = S.v0 + (ty + 0.5 - C) / k, X = [0, 1, 2].map(j => a * S.U[j] + b * S.V[j] + S.o * S.N[j]), d = Math.max(0, Q.o - dot(X, Q.N)) + 0.006 * u, Y = X.map((v, j) => v - d * S.N[j]), x = Math.max(C, Math.min(Q.cw * C - C - 1, Math.round((dot(Y, Q.U) - Q.u0) * k + C - 0.5))), y = Math.max(C, Math.min(Q.ch * C - C - 1, Math.round((dot(Y, Q.V) - Q.v0) * k + C - 0.5))), i = 4 * ((Q.y + y) * A + Q.x + x), o = 4 * ((S.y + ty) * A + S.x + tx); for (let m = 0; m < 3; m++) rgba[o + m] = 0.85 * rgba[i + m]; } }
  for (let f = 0; f < nt; f++) if (plain?.of(f) || plain?.hide?.(f)) for (let j = 0; j < 3; j++) { uv[6 * f + 2 * j] = (A - 2) / A; uv[6 * f + 2 * j + 1] = (A - 2) / A; } // the last corner is never packed: plain
  const colors = new Float32Array(p.length); for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) { const o = 4 * (Math.min(A - 1, (uv[6 * f + 2 * j + 1] * A) | 0) * A + Math.min(A - 1, (uv[6 * f + 2 * j] * A) | 0)); for (let b = 0; b < 3; b++) colors[3 * t[3 * f + j] + b] = rgba[o + b] / 255; }
  onProgress(1); return { uv, atlas: { w: A, h: A, rgba }, colors, outward: mesh.outward, views: [], stats: { views: views.length, patches: list.length, seen: +(seen / Math.max(1, all)).toFixed(3), texelMm: +(1000 / (k * u)).toFixed(1) } };
}

// What to multiply each cell's blended colour by (3 a cell) so that no step is left where the frames change; mid, the cells' colours, is put right too. House 1's hallway wall had a white patch with a ragged edge, one frame beside a darker one (2026-12-28).
// hold: how much a cell keeps to its own colour; 0.001 lets a difference in light fade over about a metre
export function seamless(list, { used, who, how, good = how, col, G, mid, nc, KEEP: K }, hold = 0.001) {
  const out = new Float32Array(3 * nc).fill(1), lg = (j, b) => Math.log(Math.max(6, col[3 * j + b] * G[3 * who[j] + b]));
  for (const S of list) {
    const { cw, ch, at } = S, n = cw * ch, on = new Uint8Array(n), own = new Float32Array(3 * n), E = [];
    for (let c = 0; c < n; c++) { if (!used[at + c]) continue; let s = 0; for (let j = K * (at + c); j < K * (at + c) + K; j++) if (who[j] >= 0 && how[j] > 0) { s += how[j]; for (let b = 0; b < 3; b++) own[3 * c + b] += how[j] * lg(j, b); } if (s > 0) { on[c] = 1; for (let b = 0; b < 3; b++) own[3 * c + b] /= s; } }
    for (const [d, w] of [[1, cw - 1], [cw, cw]]) for (let c = 0; c + d < n; c++) { if (d === 1 && c % cw >= w) continue; const e = c + d; if (!on[c] || !on[e]) continue; let s = 0; const g = [0, 0, 0]; for (let i = K * (at + c); i < K * (at + c) + K; i++) if (who[i] >= 0) for (let j = K * (at + e); j < K * (at + e) + K; j++) if (who[j] === who[i]) { const q = Math.min(good[i], good[j]); s += q; for (let b = 0; b < 3; b++) g[b] += q * (lg(j, b) - lg(i, b)); } const w1 = s > 1e-5, edge = w1 ? Math.max(...g.map(Math.abs)) / s / 0.12 : 0; /* a step across something real is a few cm off from one frame to the next */ E.push([c, e, w1 ? 1 / (1 + edge * edge) : 0.2, ...g.map((v, b) => (w1 ? v / s : 0) - own[3 * e + b] + own[3 * c + b])]); } // the step it should have, less the one it has
    if (!E.length) continue; const m = E.length, I = Int32Array.from(E, e => e[0]), J = Int32Array.from(E, e => e[1]), Wt = Float32Array.from(E, e => e[2]);
    for (let b = 0; b < 3; b++) { // conjugate gradients: hold * x + sum of w * (x differences - step) = 0
      const x = new Float64Array(n), r = new Float64Array(n), q = new Float64Array(n); for (let k = 0; k < m; k++) { const v = Wt[k] * E[k][3 + b]; r[J[k]] += v; r[I[k]] -= v; } const p = r.slice(); let rr = r.reduce((s, v) => s + v * v, 0); const end = 1e-6 * rr;
      for (let it = 0; it < 300 && rr > end; it++) { for (let c = 0; c < n; c++) q[c] = hold * p[c]; for (let k = 0; k < m; k++) { const v = Wt[k] * (p[J[k]] - p[I[k]]); q[J[k]] += v; q[I[k]] -= v; } let pq = 0; for (let c = 0; c < n; c++) pq += p[c] * q[c]; const a = rr / pq; let s = 0; for (let c = 0; c < n; c++) { x[c] += a * p[c]; r[c] -= a * q[c]; s += r[c] * r[c]; } const f = s / rr; rr = s; for (let c = 0; c < n; c++) p[c] = r[c] + f * p[c]; }
      for (let c = 0; c < n; c++) out[3 * (at + c) + b] = x[c];
    }
    // its light may change by a quarter, its colour hardly: where frames lie a few cm apart on a chair it came out yellow
    for (let c = 3 * at; c < 3 * (at + n); c += 3) { const l = (out[c] + out[c + 1] + out[c + 2]) / 3; for (let b = 0; b < 3; b++) { const v = on[c / 3 - at] ? Math.exp(Math.max(-0.25, Math.min(0.25, l)) + Math.max(-0.06, Math.min(0.06, out[c + b] - l))) : 1; out[c + b] = v; if (mid[c + b] >= 0) mid[c + b] = Math.min(255, mid[c + b] * v); } }
    // an empty cell beside a full one carries its neighbours' on, as the picture runs evenly between cells
    for (let c = 0; c < n; c++) if (!on[c]) { let k = 0; const a = [0, 0, 0]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const X = c % cw + dx, Y = ((c / cw) | 0) + dy, e = Y * cw + X; if (X >= 0 && Y >= 0 && X < cw && Y < ch && on[e]) { k++; for (let b = 0; b < 3; b++) a[b] += out[3 * (at + e) + b]; } } if (k) for (let b = 0; b < 3; b++) out[3 * (at + c) + b] = a[b] / k; }
  }
  return out;
}

// ---- the frames, kept beside the splat as one file (view.photos): a header, each frame as a small JPEG, its depth at half size in 255 steps of 1.6% ----
export const PHOTOS = 240, DEEP = [0.1, 60]; // metres, times the scene's units a metre
export function packPhotos(list, u) { // [{ R, t, fx, fy, cx, cy, depth, dw, dh, jpeg: Uint8Array }]
  const lo = Math.log(DEEP[0] * u), step = 254 / (Math.log(DEEP[1] * u) - lo), r = v => Math.round(v * 1e6) / 1e6, parts = [], head = { u, views: [] }; let at = 0;
  for (const v of list) { const w = v.dw >> 1, h = v.dh >> 1, d = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = v.depth[2 * y * v.dw + 2 * x]; d[y * w + x] = z > 0 ? Math.max(1, Math.min(255, 1 + Math.round((Math.log(z) - lo) * step))) : 0; } head.views.push({ R: [...v.R].map(r), t: [...v.t].map(r), fx: r(v.fx), fy: r(v.fy), cx: r(v.cx), cy: r(v.cy), dw: w, dh: h, at, n: v.jpeg.length }); parts.push(v.jpeg, d); at += v.jpeg.length + d.length; }
  const h = new TextEncoder().encode(JSON.stringify(head)), out = new Uint8Array(4 + h.length + at); new DataView(out.buffer).setUint32(0, h.length, true); out.set(h, 4); let o = 4 + h.length; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
export function readPhotos(buf, decode) { // decode: (JPEG bytes) => { rgba or rgb, w, h }
  const n = new DataView(buf).getUint32(0, true), { u, views } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), lo = Math.log(DEEP[0] * u), step = (Math.log(DEEP[1] * u) - lo) / 254, far = Float32Array.from({ length: 256 }, (_, i) => (i ? Math.exp(lo + (i - 1) * step) : 0)), o = 4 + n;
  return views.map(v => ({ ...v, depth: Float32Array.from(new Uint8Array(buf, o + v.at + v.n, v.dw * v.dh), i => far[i]), load: async () => decode(new Uint8Array(buf, o + v.at, v.n)) }));
}
