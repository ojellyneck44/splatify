// Getting a 3D model ready to print (2026-12-06), on the model's voxel grid just before its surface is made
// (js/mesh.js tsdfMesh `post`), so the result stays one closed piece:
// - thin parts thickened: anything a ball of half the minimum wall can't fit inside (fingers, glasses, a strand of hair:
//   about 0.9 mm at 100 mm tall) is grown until it can, so it prints and doesn't snap
// - hollowed: everything deeper than the shell is emptied where the hollow can be 8 mm across (limbs stay solid) (resin prints are priced and weighed by what's printed), with a
//   drain hole from the hollow's lowest point straight down to the outside (resin left inside a closed hollow spoils the
//   print). The hole also makes the inside and outside one surface, so the model builder keeps it (it keeps one piece).
// - a stand: a round base under the feet, as wide as the figure's footprint, so a figure with its arms out stays up.
// Sizes are in millimetres of the print; the grid is in the splat's units.

// Squared Euclidean distance to the nearest `true` cell, for every cell (Felzenszwalb and Huttenlocher's separable
// transform, three 1D passes). INF where the set is empty.
export function distance2(set, NX, NY, NZ) {
  const n = NX * NY * NZ, INF = 1e20, D = new Float32Array(n); // whole numbers, so nothing is lost; three of these are held at once
  for (let i = 0; i < n; i++) D[i] = set[i] ? 0 : INF;
  const M = Math.max(NX, NY, NZ), f = new Float64Array(M), d = new Float64Array(M), v = new Int32Array(M), z = new Float64Array(M + 1);
  const pass = (len, idx) => { // 1D lower envelope of parabolas along one line, over its finite cells only
    for (let q = 0; q < len; q++) f[q] = D[idx(q)];
    let first = -1; for (let q = 0; q < len; q++) if (f[q] < INF) { first = q; break; }
    if (first < 0) return; // nothing along this line yet: stays INF
    let k = 0; v[0] = first; z[0] = -Infinity; z[1] = Infinity;
    for (let q = first + 1; q < len; q++) {
      if (f[q] >= INF) continue;
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
    for (let q = 0; q < len; q++) D[idx(q)] = d[q];
  };
  const NXY = NX * NY;
  for (let z0 = 0; z0 < NZ; z0++) for (let y = 0; y < NY; y++) pass(NX, x => x + y * NX + z0 * NXY);
  for (let z0 = 0; z0 < NZ; z0++) for (let x = 0; x < NX; x++) pass(NY, y => x + y * NX + z0 * NXY);
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) pass(NZ, z0 => x + y * NX + z0 * NXY);
  return D;
}

// Only the part of the grid the solid fills, and a margin: most of it is empty, and every step below goes over every cell (2026-12-24: 6.3 s ->
// under 2 s of a figurine). A stand and thickened parts reach outside the solid: those get the whole grid.
export function prepareForPrint(grid, up, o = {}) {
  if (o.headOnly) o = { ...o, stand: false, keepTop: 1 };
  const { field, NX, NY, NZ, lo, h } = grid, NXY = NX * NY, a = [NX, NY, NZ], b = [-1, -1, -1]; if ((o.stand ?? true) || (o.thicken ?? true)) return prepare(grid, up, o);
  for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) if (field[i] > 0) { if (x < a[0]) a[0] = x; if (x > b[0]) b[0] = x; if (y < a[1]) a[1] = y; if (y > b[1]) b[1] = y; if (z < a[2]) a[2] = z; if (z > b[2]) b[2] = z; }
  if (b[0] < 0) return prepare(grid, up, o);
  const N = [NX, NY, NZ], from = a.map(v => Math.max(0, v - 6)), M = b.map((v, k) => Math.min(N[k] - 1, v + 6) - from[k] + 1), part = new Float32Array(M[0] * M[1] * M[2]);
  const rows = f => { for (let z = 0; z < M[2]; z++) for (let y = 0; y < M[1]; y++) f(from[0] + (from[1] + y) * NX + (from[2] + z) * NXY, (y + z * M[1]) * M[0]); };
  rows((g, q) => part.set(field.subarray(g, g + M[0]), q));
  const report = prepare({ field: part, NX: M[0], NY: M[1], NZ: M[2], lo: lo.map((v, k) => v + from[k] * h), h }, up, o);
  rows((g, q) => field.set(part.subarray(q, q + M[0]), g)); return report;
}

// grid: { field (inside positive), NX, NY, NZ, lo, h } (changed in place). up: the splat's up. sizeMm: the print's height.
// Returns a report.
function prepare(grid, up, { sizeMm = 100, minWallMm = 1.5, shellMm = 2, coreMm = 8, holeMm = 4, standMm = 3, thicken = true, keepTop = 0, hollow = true, stand = true, headOnly = false, headShare = 0.2 } = {}) { // keepTop: this share of the height, from the top, isn't thickened: a person's head is solid, and growing its nose and brow cracked the face (2026-12-14)
  const { field, NX, NY, NZ, lo, h } = grid, NXY = NX * NY, n = NX * NY * NZ, report = {};
  const ul = Math.hypot(...up), U = up.map(v => v / ul);
  const height = i => { const x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0; return (lo[0] + x * h) * U[0] + (lo[1] + y * h) * U[1] + (lo[2] + z * h) * U[2]; };
  let S = new Uint8Array(n); for (let i = 0; i < n; i++) S[i] = field[i] > 0 ? 1 : 0;
  let hMin = Infinity, hMax = -Infinity; for (let i = 0; i < n; i++) if (S[i]) { const t = height(i); if (t < hMin) hMin = t; if (t > hMax) hMax = t; }
  if (!(hMax > hMin)) return { error: 'nothing solid' };
  if (headOnly) {
    // Find the narrowest neck cross-section between 12% and 26% down from the crown,
    // keep the full chin + upper neck, and trim flaring shirt/shoulder tissue outside the neck radius.
    const H = hMax - hMin, BINS = 14, loF = 0.12, hiF = 0.26, stepF = (hiF - loF) / BINS;
    const cnt = new Int32Array(BINS), sx = new Float64Array(BINS), sy = new Float64Array(BINS), sz = new Float64Array(BINS);
    for (let i = 0; i < n; i++) {
      if (!S[i]) continue;
      const t = height(i), f = (hMax - t) / H;
      if (f < loF || f >= hiF) continue;
      const b = Math.min(BINS - 1, Math.floor((f - loF) / stepF));
      const x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0;
      cnt[b]++; sx[b] += lo[0] + x * h; sy[b] += lo[1] + y * h; sz[b] += lo[2] + z * h;
    }
    let bestB = -1, bestCnt = Infinity;
    for (let b = 0; b < BINS; b++) if (cnt[b] > 20 && cnt[b] < bestCnt) { bestCnt = cnt[b]; bestB = b; }
    const neckFrac = bestB >= 0 ? loF + (bestB + 0.5) * stepF : headShare;
    const cutFrac = Math.min(0.26, Math.max(headShare, neckFrac + 0.025));
    const neckCut = hMax - cutFrac * H;
    // Neck centroid & approximate horizontal radius to trim flaring shoulders/shirt behind the neck.
    let nCx = 0, nCy = 0, nCz = 0, nR = 0;
    if (bestB >= 0 && cnt[bestB] > 20) {
      nCx = sx[bestB] / cnt[bestB]; nCy = sy[bestB] / cnt[bestB]; nCz = sz[bestB] / cnt[bestB];
      const f0 = loF + bestB * stepF, f1 = f0 + stepF;
      let maxD2 = 0;
      const dists = [];
      for (let i = 0; i < n; i++) {
        if (!S[i]) continue;
        const f = (hMax - height(i)) / H;
        if (f < f0 || f >= f1) continue;
        const x = lo[0] + (i % NX) * h - nCx, y = lo[1] + (((i / NX) | 0) % NY) * h - nCy, z = lo[2] + ((i / NXY) | 0) * h - nCz;
        const p = x * U[0] + y * U[1] + z * U[2];
        const d2 = (x - p * U[0]) ** 2 + (y - p * U[1]) ** 2 + (z - p * U[2]) ** 2;
        dists.push(d2); if (d2 > maxD2) maxD2 = d2;
      }
      dists.sort((a, b) => a - b);
      nR = dists.length ? Math.sqrt(dists[Math.floor(dists.length * 0.9)]) : Math.sqrt(maxD2);
    }
    const trimTop = hMax - Math.max(loF, cutFrac - 0.08) * H;
    const maxR2 = nR > 0 ? (nR * 1.28) ** 2 : Infinity;
    let newMin = Infinity;
    for (let i = 0; i < n; i++) {
      if (!S[i]) continue;
      const t = height(i);
      let drop = t < neckCut;
      if (!drop && t < trimTop && nR > 0) {
        const x = lo[0] + (i % NX) * h - nCx, y = lo[1] + (((i / NX) | 0) % NY) * h - nCy, z = lo[2] + ((i / NXY) | 0) * h - nCz;
        const p = x * U[0] + y * U[1] + z * U[2];
        const d2 = (x - p * U[0]) ** 2 + (y - p * U[1]) ** 2 + (z - p * U[2]) ** 2;
        if (d2 > maxR2) drop = true;
      }
      if (drop) { field[i] = Math.min(field[i], -0.5 * h); S[i] = 0; }
      else if (t < newMin) newMin = t;
    }
    if (!(hMax > newMin)) return { error: 'nothing solid' };
    hMin = newMin; stand = false; keepTop = 1; report.headOnly = true;
  }
  // millimetres per cell: the figure plus the stand make the print's height
  const figMm = sizeMm - (stand ? standMm : 0), cellMm = h * figMm / (hMax - hMin), cells = mm => mm / cellMm;
  report.cellMm = +cellMm.toFixed(3);
  const set = (i, inside) => { field[i] = inside ? Math.max(field[i], 0.5 * h) : Math.min(field[i], -0.5 * h); S[i] = inside ? 1 : 0; };
  if (thicken) {
    // the opening (the solid shrunk by r and grown back) keeps what's at least 2r thick; the rest is thin, grown by r
    const r = cells(minWallMm / 2), r2 = r * r, out = new Uint8Array(n); for (let i = 0; i < n; i++) out[i] = S[i] ? 0 : 1;
    const dOut = distance2(out, NX, NY, NZ), core = new Uint8Array(n); for (let i = 0; i < n; i++) core[i] = dOut[i] > r2 ? 1 : 0;
    const dCore = distance2(core, NX, NY, NZ), thin = new Uint8Array(n); let nThin = 0; const under = hMax - keepTop * (hMax - hMin);
    for (let i = 0; i < n; i++) if (S[i] && dCore[i] > r2 * 1.0001 && (!keepTop || height(i) < under)) { thin[i] = 1; nThin++; }
    let grown = 0;
    // grown by pushing the smooth surface itself outward, by r where a part is thin and fading to nothing over a few cells
    // round it: whole cells (and then balls round each thin cell) made a lumpy crust over hair and the hood's edge
    // (Gabe, 2026-12-06). The push is a blurred thin-mask, so the surface keeps the scan's own smoothness.
    if (nThin) {
      // the full push within r + 1 cells of a thin part, fading smoothly to none 3 cells further out
      const dThin = distance2(thin, NX, NY, NZ), d0 = r + 1, d1 = r + 4;
      for (let i = 0; i < n; i++) if (dThin[i] < d1 * d1) {
        const d = Math.sqrt(dThin[i]), t = d <= d0 ? 1 : 1 - (d - d0) / (d1 - d0), w = t * t * (3 - 2 * t);
        const was = field[i] > 0; field[i] += w * r * h;
        if (field[i] > 0 && !was) { S[i] = 1; grown++; }
      }
    }
    report.thinCells = nThin; report.grownCells = grown;
  }
  const before = S.slice(); // what the hollow, the stand and the joins below change gets a rebuilt surface; nothing else
  if (stand) {
    // a disc under the feet: centred under the lower legs, as wide as most of their footprint
    // (the 90th percentile, not the farthest stray) plus 3 mm, and kept two cells inside the grid (a disc cut by the grid's
    // edge left the model open: 290 open edges on the user's, 2026-12-06)
    // measured on the ankles and shins (4-12% up), not the soles: scraps of floor round the feet made it 78 mm across
    const foot = []; for (let i = 0; i < n; i++) if (S[i]) { const t = height(i) - hMin; if (t > 0.04 * (hMax - hMin) && t < 0.12 * (hMax - hMin)) foot.push(i); }
    const pos = i => [lo[0] + (i % NX) * h, lo[1] + (((i / NX) | 0) % NY) * h, lo[2] + ((i / NXY) | 0) * h];
    const flat = p => { const t = p[0] * U[0] + p[1] * U[1] + p[2] * U[2]; return [p[0] - t * U[0], p[1] - t * U[1], p[2] - t * U[2]]; };
    const c = [0, 0, 0]; for (const i of foot) { const p = flat(pos(i)); c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } c.forEach((v, k) => c[k] = v / foot.length);
    const ds = foot.map(i => { const p = flat(pos(i)); return Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); }).sort((a, b) => a - b);
    let R = ds[Math.floor(0.9 * (ds.length - 1))] + cells(5) * h;
    const top = hMin + cells(0.6) * h, bottom = hMin - cells(standMm) * h; let added = 0;
    const inGrid = i => { const x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0; return x >= 2 && y >= 2 && z >= 2 && x < NX - 2 && y < NY - 2 && z < NZ - 2; };
    for (let i = 0; i < n; i++) { const t = height(i); if (t > top || t < bottom || S[i] || !inGrid(i)) continue; const p = flat(pos(i)); if (Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) <= R) { set(i, true); added++; } }
    report.standMm = { diameter: +(2 * R / h * cellMm).toFixed(1), thickness: standMm }; report.standCells = added;
  }
  if (hollow) {
    // the hollow: deeper than the shell from the outside. Only worth it (and only kept) if it's a real space
    const out = new Uint8Array(n); for (let i = 0; i < n; i++) out[i] = S[i] ? 0 : 1;
    const dOut = distance2(out, NX, NY, NZ), w2 = cells(shellMm) ** 2;
    // only where the hollow can be at least coreMm across: arms, legs and necks stay solid at every size (a 200 mm figure's
    // 9 mm arm hollowed was a 2 mm tube with its own drain hole, the user, 2026-12-06). The core: cells deep enough for a
    // ball of coreMm / 2 inside the hollow, grown back by that radius (an opening), so the torso's hollow keeps its shape.
    const rc = cells(coreMm / 2), deep = new Uint8Array(n); for (let i = 0; i < n; i++) if (S[i] && dOut[i] > (Math.sqrt(w2) + rc) ** 2) deep[i] = 1;
    const dDeep = distance2(deep, NX, NY, NZ), cav = []; for (let i = 0; i < n; i++) if (S[i] && dOut[i] > w2 && dDeep[i] <= rc * rc) cav.push(i);
    // the hollow comes in pockets where the body narrows (Nick's torso, legs and head, 2026-12-06): each gets its own
    // drain hole, or is filled back in if it's too small to matter or can't be drained
    const isCav = new Uint8Array(n); for (const i of cav) isCav[i] = 1;
    const pockets = []; for (const i0 of cav) { if (isCav[i0] !== 1) continue; const pk = [i0]; isCav[i0] = 2; for (let k = 0; k < pk.length; k++) { const i = pk[k], x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0; for (const [ok, j] of [[x > 0, i - 1], [x < NX - 1, i + 1], [y > 0, i - NX], [y < NY - 1, i + NX], [z > 0, i - NXY], [z < NZ - 1, i + NXY]]) if (ok && isCav[j] === 1) { isCav[j] = 2; pk.push(j); } } pockets.push(pk); }
    const holeR = cells(holeMm / 2), a0 = Math.abs(U[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = norm3([a0[1] * U[2] - a0[2] * U[1], a0[2] * U[0] - a0[0] * U[2], a0[0] * U[1] - a0[1] * U[0]]), e2 = [U[1] * e1[2] - U[2] * e1[1], U[2] * e1[0] - U[0] * e1[2], U[0] * e1[1] - U[1] * e1[0]];
    const done = [];
    for (const pk of pockets.sort((p, q) => q.length - p.length)) {
      if (pk.length < 8 * holeR ** 3) continue; // a pocket smaller than a few holes' worth: stays solid
      // its lowest floor, and the cell nearest that floor's middle (a corner leaves the rest of the floor undrained)
      let hl = Infinity; for (const i of pk) hl = Math.min(hl, height(i));
      const floorCells = pk.filter(i => height(i) < hl + 1.5 * h), mid = [0, 0, 0], xyz = i => [i % NX, ((i / NX) | 0) % NY, (i / NXY) | 0];
      for (const i of floorCells) xyz(i).forEach((v, k) => mid[k] += v / floorCells.length);
      const off = i => { const q = xyz(i); return (q[0] - mid[0]) ** 2 + (q[1] - mid[1]) ** 2 + (q[2] - mid[2]) ** 2; };
      for (const i of pk) { set(i, false); isCav[i] = 3; }
      // the drain hole: a cylinder from there out of the figure, straight down first; it must reach the outside (a sealed
      // pocket is a separate inner surface, and the model builder keeps one piece), so the empty space is flooded in from
      // the grid's edge to check, and the next way tried if it didn't. None drains: the pocket is filled back in.
      // The hole ends where it comes out or meets a hollow drained already, and mustn't break out of a side on the way: from the head
      // of someone sitting bent forward it went down through the front of the neck (the owner, 2026-12-30). A second pocket that can't stays solid
      const place = i => xyz(i).map((v, k) => lo[k] + v * h), cellOf = p => { const [x, y, z] = p.map((v, k) => Math.round((v - lo[k]) / h)); return x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ ? -1 : x + y * NX + z * NXY; };
      const ends = from => { const p = place(from), go = (t, a = 0, r = 0) => cellOf(p.map((v, k) => v - t * h * U[k] + r * h * (Math.cos(a) * e1[k] + Math.sin(a) * e2[k]))); let t = 0, i = go(0);
        while (i >= 0 && !S[i]) i = go(t += 0.5); while (i >= 0 && S[i]) i = go(t += 0.5);
        const wall = holeR + cells(1), inner = i >= 0 && isCav[i] === 4, stop = inner ? t : t - 2.5 * holeR; for (let u = 0; u < stop; u++) for (let a = 0; a < 16; a++) { const j = go(u, a * Math.PI / 8, wall); if (j < 0 || (!S[j] && isCav[j] < 3)) return { t, inner, ok: false }; }
        return { t, inner, ok: true }; };
      floorCells.sort((a, b) => off(a) - off(b)); let low = floorCells[0], end = ends(low);
      for (let k = 1; k < 24 && !(end.ok && (end.inner || !done.length)); k++) { const i = floorCells[Math.floor(k * floorCells.length / 24)], e = ends(i); if (e.ok && (!end.ok || e.inner)) { low = i; end = e; } } // into the body rather than out under a chin
      if (!end.ok && done.length) { for (const i of pk) { set(i, true); isCav[i] = 2; } continue; }
      const p0 = place(low);
      let way = null;
      for (const [name, dir] of [['down', U.map(v => -v)]]) {
        const undo = [];
        for (let i = 0; i < n; i++) {
          if (!S[i]) continue;
          const q = [lo[0] + (i % NX) * h - p0[0], lo[1] + (((i / NX) | 0) % NY) * h - p0[1], lo[2] + ((i / NXY) | 0) * h - p0[2]], t = q[0] * dir[0] + q[1] * dir[1] + q[2] * dir[2];
          if (t < -h || t > (end.t + 2 * holeR) * h) continue;
          if (Math.hypot(q[0] - t * dir[0], q[1] - t * dir[1], q[2] - t * dir[2]) <= holeR * h) { undo.push(i); set(i, false); }
        }
        if (drains(S, NX, NY, NZ, low)) { way = name; break; }
        for (const i of undo) set(i, true);
      }
      if (!way) { for (const i of pk) { set(i, true); isCav[i] = 2; } continue; }
      for (const i of pk) isCav[i] = 4;
      done.push({ cells: pk.length, hole: end.inner ? null : way });
    }
    report.hollow = done.length ? { cells: done.reduce((a, d) => a + d.cells, 0), pockets: done.length, holes: done.map(d => d.hole).filter(Boolean), shellMm, holeMm } : { skipped: 'too thin to hollow' };
  }
  // well-composed: wherever two solid cells meet only along an edge or at a corner (in a 2 x 2 face, or across a
  // 2 x 2 x 2 block, with the cells between them empty), a cell between them is filled, so the surface can't pinch there
  report.joined = wellComposed(S, NX, NY, NZ);
  // the solid as a smooth distance to its surface (in grid units of h): the edits above wrote blocky in/out values, and
  // the surface came out pinched where cells met only at an edge (858 edges shared by more than two triangles on the
  // user's model, 47 even without the edits; a print service charges to repair them)
  // Only near cells those steps changed, though: rebuilt everywhere, the whole figure came out in fine steps a cell high,
  // the "bumpy" look (2026-12-06). Elsewhere the smooth field stays.
  const inside = S, outside = new Uint8Array(n), changed = new Uint8Array(n); let nChanged = 0;
  for (let i = 0; i < n; i++) { outside[i] = inside[i] ? 0 : 1; if (inside[i] !== before[i]) { changed[i] = 1; nChanged++; } }
  const dIn = distance2(inside, NX, NY, NZ), dOut = distance2(outside, NX, NY, NZ), dCh = nChanged ? distance2(changed, NX, NY, NZ) : null;
  for (let i = 0; i < n; i++) {
    const edt = inside[i] ? (Math.sqrt(dOut[i]) - 0.5) * h : -(Math.sqrt(dIn[i]) - 0.5) * h;
    // near an edit, or a smooth value that disagrees with the cell's side: the rebuilt value
    if ((dCh && dCh[i] <= 9) || (field[i] > 0) !== !!inside[i]) field[i] = edt;
  }
  report.rebuiltCells = nChanged;
  return report;
}

export function wellComposed(S, NX, NY, NZ) {
  const NXY = NX * NY, at = (x, y, z) => x + y * NX + z * NXY; let filled = 0;
  for (let pass = 0; pass < 6; pass++) {
    let changed = 0;
    for (let z = 0; z < NZ - 1; z++) for (let y = 0; y < NY - 1; y++) for (let x = 0; x < NX - 1; x++) {
      const o = x + y * NX + z * NXY, all = S[o] + S[o + 1] + S[o + NX] + S[o + NX + 1] + S[o + NXY] + S[o + NXY + 1] + S[o + NXY + NX] + S[o + NXY + NX + 1]; if (all === 0 || all === 8) continue; // nearly every block
      const c = [at(x, y, z), at(x + 1, y, z), at(x, y + 1, z), at(x + 1, y + 1, z), at(x, y, z + 1), at(x + 1, y, z + 1), at(x, y + 1, z + 1), at(x + 1, y + 1, z + 1)];
      // the six faces of the block, each as its corners in order round the square
      for (const [a, b, d, e] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]) {
        const A = S[c[a]], B = S[c[b]], D = S[c[d]], E = S[c[e]];
        if (A && D && !B && !E) { S[c[b]] = 1; changed++; } else if (B && E && !A && !D) { S[c[a]] = 1; changed++; }
      }
      // opposite corners of the block with nothing else between them
      let k = 0; for (const i of c) k += S[i];
      if (k === 2) for (const [a, b] of [[0, 7], [1, 6], [2, 5], [3, 4]]) if (S[c[a]] && S[c[b]]) { S[c[a ^ 1]] = 1; changed++; }
    }
    filled += changed; if (!changed) break;
  }
  return filled;
}

const norm3 = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
// Whether the empty cell `from` joins the outside: empty cells flooded in from the grid's edge (face neighbours)
function drains(S, NX, NY, NZ, from) {
  const NXY = NX * NY, n = NX * NY * NZ, seen = new Uint8Array(n), stack = [];
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) if (x === 0 || y === 0 || z === 0 || x === NX - 1 || y === NY - 1 || z === NZ - 1) { const i = x + y * NX + z * NXY; if (!S[i]) { seen[i] = 1; stack.push(i); } }
  while (stack.length) {
    const i = stack.pop(); if (i === from) return true;
    const x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0;
    for (const [ok, j] of [[x > 0, i - 1], [x < NX - 1, i + 1], [y > 0, i - NX], [y < NY - 1, i + NX], [z > 0, i - NXY], [z < NZ - 1, i + NXY]]) if (ok && !seen[j] && !S[j]) { seen[j] = 1; stack.push(j); }
  }
  return seen[from] === 1;
}

// The printed model's checks: pieces (by shared vertices), edges used by one triangle (holes) or more than two (a
// pinched surface), volume (mm³ when the model is in mm) and size.
export function printCheck({ positions: p, indices: t }) {
  const nv = p.length / 3, nt = t.length / 3, edges = new Float64Array(3 * nt);
  for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) { const a = t[3 * f + j], b = t[3 * f + (j + 1) % 3]; edges[3 * f + j] = a < b ? a * nv + b : b * nv + a; } edges.sort();
  let open = 0, pinched = 0; for (let i = 0; i < edges.length;) { let k = i + 1; while (edges[k] === edges[i]) k++; if (k - i === 1) open++; else if (k - i > 2) pinched++; i = k; }
  const parent = Int32Array.from({ length: nv }, (_, i) => i), find = a => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (let f = 0; f < nt; f++) { const a = find(t[3 * f]); parent[find(t[3 * f + 1])] = a; parent[find(t[3 * f + 2])] = a; }
  const roots = new Set(); for (let f = 0; f < nt; f++) roots.add(find(t[3 * f]));
  let vol = 0; for (let f = 0; f < nt; f++) { const a = 3 * t[3 * f], b = 3 * t[3 * f + 1], c = 3 * t[3 * f + 2]; vol += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]); }
  return { triangles: nt, pieces: roots.size, openEdges: open, pinchedEdges: pinched, volume: Math.abs(vol), size: hi.map((v, k) => v - lo[k]) };
}

// An estimate of Otto's price in USD (its prints start at $15; the examples it publishes and the trio quote, 2026-12-05,
// sit at about $15 a print plus $0.97 a cm³). Otto's own price replaces it when splatify has an Otto key.
export const estimateUsd = volumeMm3 => 15 + 0.97 * volumeMm3 / 1000;
