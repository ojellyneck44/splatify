// Sharper faces on people's 3D models. The solid made from a splat (js/mesh.js) is about a centimetre coarse, which
// melts a face's nose, lips and eye sockets. A face model (FLAME 2023 Open, CC-BY-4.0, public/models/face) is fitted to
// the scan's head: its pose, size, 50 shape and 10 expression components, by the scan's surface alone. Where it fits
// closely the scan's face is made finer and drawn onto the fitted face, fading out toward the hair, ears and neck, so
// the model stays one closed piece and the splat still colours it (js/texture.js runs after). Anything that isn't a
// standing person (js/rig.js says so), or a head the face model can't follow closely, comes back unchanged.

import { placeMesh } from './mesh.js?v=23';
import { rig } from './rig.js?v=3';

export function makeFace(json, buf) {
  const { N, K, E, offsets: o, scale, T, nose } = json, M = K + E;
  const tmpl = new Float32Array(buf, o.template, 3 * N), mask = new Float32Array(buf, o.mask, N), q = new Int16Array(buf, o.comps, 3 * N * M);
  const B = new Float32Array(3 * N * M); for (let m = 0; m < M; m++) for (let i = 0; i < 3 * N; i++) B[m * 3 * N + i] = q[m * 3 * N + i] * scale[m];
  return { N, K, E, M, tmpl, mask, B, tri: new Uint16Array(buf, o.tri, 3 * T), nose, skin: json.skin };
}

// mesh: { positions, colors, indices } in the splat's units; up: the splat's up; face: the face model (makeFace), or a
// function giving it (called only once the scan is found to be a person, so objects never fetch it). Returns { mesh, report }.
// photo: (face) -> { cam, img: { w, h, rgba } } or null, the photo the face's colour will come from: its eyes, nostrils and lips say
// where the face model's go.
export async function refineFace(mesh, up, face, { iters = 12, snap = SNAP, detail = DETAIL, photo = null } = {}) {
  const report = [];
  // the person stood up 1.75 m tall facing +z, as js/rig.js turns them (its person check throws for anything else)
  const H = 1.75, placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: H });
  let R; try { R = rig(placed.positions, mesh.colors); } catch (e) { return { mesh, report: [`no face: ${e.message}`] }; }
  const P = R.positions, n = P.length / 3, jt = Object.fromEntries(R.joints.map(j => [j.name, j.pos]));
  // the head: everything above the neck joint
  const headY = jt.neck[1], hidx = []; for (let i = 0; i < n; i++) if (P[3 * i + 1] > headY) hidx.push(i);
  if (hidx.length < 200) return { mesh, report: ['no face: too little head'] };
  const F = typeof face === 'function' ? await face() : face;
  const Nv = vertexNormals(P, mesh.indices), grid = hashPoints(P, hidx, 0.02);
  // starts: the face model's nose at the front of the head, at five heights around a little under the middle of the
  // head (hair and the neck joint make that guess rough: Nick's and Thomas's faces first fitted a few cm low), the best kept
  let top = -Infinity; for (const i of hidx) top = Math.max(top, P[3 * i + 1]);
  // Find the scan's own nose peak in the front-center of the head (most forward +z, avoiding dark hair/cap) so the
  // fitted face can't slide up onto the brow/forehead on a smooth TSDF head and cause a double-nose with the texture.
  const bands = [];
  for (let y = headY + 0.05; y < top - 0.05; y += 0.01) {
    let maxZ = -Infinity, lum = 0, cnt = 0;
    for (const i of hidx) if (Math.abs(P[3 * i + 1] - y) < 0.008 && Math.abs(P[3 * i]) < 0.035 && P[3 * i + 2] > 0) {
      if (P[3 * i + 2] > maxZ) maxZ = P[3 * i + 2];
      lum += 0.3 * mesh.colors[3 * i] + 0.6 * mesh.colors[3 * i + 1] + 0.1 * mesh.colors[3 * i + 2]; cnt++;
    }
    if (cnt >= 3) bands.push({ y, maxZ, lum: lum / cnt });
  }
  let scanNoseY = null;
  if (bands.length >= 3) {
    const lums = bands.map(b => b.lum), lumSpan = Math.max(...lums) - Math.min(...lums);
    const midLum = lumSpan > 0.08 ? Math.min(...lums) + 0.4 * lumSpan : -1;
    let bestB = null;
    for (const b of bands) if (b.lum >= midLum && (!bestB || b.maxZ > bestB.maxZ)) bestB = b;
    if (bestB) scanNoseY = bestB.y;
  }
  const use = []; for (let v = 0; v < F.skin; v++) if (F.mask[v] > 0.3) use.push(v); // the skin, not the eyeballs
  let best = null;
  const baseY = scanNoseY ?? (top - 0.62 * (top - headY));
  const offsets = scanNoseY != null ? [-0.015, 0, 0.015] : [-0.04, -0.02, 0, 0.02, 0.04];
  for (const dy of offsets) {
    const noseY = baseY + dy, band = hidx.filter(i => Math.abs(P[3 * i + 1] - noseY) < 0.03);
    if (band.length < 20) continue;
    let fx = 0, fz = -Infinity; for (const i of band) { fx += P[3 * i]; fz = Math.max(fz, P[3 * i + 2]); } fx /= band.length;
    const f = fitFace(F, P, Nv, grid, use, [fx, noseY - F.tmpl[3 * F.nose + 1], fz - F.tmpl[3 * F.nose + 2]], iters, baseY);
    if (f && (!best || f.score < best.score)) best = f;
  }
  if (!best) return { mesh, report: ['no face: the face model found too little of a face on the head'] };
  let { rms, s, pose, shaped, beta } = best;
  report.push(`face fitted: ${(rms * 1000).toFixed(1)} mm from the scan (person 1.75 m), size ${s.toFixed(2)}, ${Math.round(100 * best.found)}% of it near the scan`);
  if (rms > 0.006 || best.found < 0.6) return { mesh, report: [...report, 'too far from the scan to trust: the face is left as scanned'] };
  // the fitted face, back in the splat's own units and place
  const back = unplace(mesh.positions, up, H, R.turn), unit = back.scale; // splat units per metre of the 1.75 m person
  const toSplat = X => { for (let v = 0; v < F.N; v++) { const q = back(X[3 * v], X[3 * v + 1], X[3 * v + 2]); X[3 * v] = q[0]; X[3 * v + 1] = q[1]; X[3 * v + 2] = q[2]; } return X; };
  let X = toSplat(pose(shaped()));
  // A soft scan holds a face's outline but hardly its eyes, nose and mouth, so the fit could sit a centimetre off with nothing to say so:
  // the owner's Splat 28 had its nose above its painted nostrils and its eyes on its brows (9 mm high, 8 to the side), and looked like
  // someone else from the side (2026-12-22). The photo shows them: found there, and the fit done again held to them, twice
  const pic = photo && await photo(whereFace(X, F, unit)).catch(() => null);
  if (pic) for (let k = 0; k < 2; k++) {
    const found = findFeatures(F, X, unit, pic); if (!found) { report.push('no features found in the photo'); break; }
    report.push(`features in the photo: ${Object.entries(found.off).map(([g, o]) => `${g} ${o.join(',')}`).join(' ')} mm off`);
    const o = back(0, 0, 0), ax = [back(1, 0, 0), back(0, 1, 0), back(0, 0, 1)].map(p => p.map((v, a) => (v - o[a]) / unit ** 2)), into = q => ax.map(c => dot(c, q.map((v, a) => v - o[a])));
    const eye = into([0, 1, 2].map(a => -dot([pic.cam.R[a], pic.cam.R[3 + a], pic.cam.R[6 + a]], pic.cam.t)));
    const f = fitFace(F, P, Nv, grid, use, best.t, iters, null, { from: best, marks: found.marks.map(({ v, to }) => ({ v, to: into(to) })), eye });
    if (!f || f.rms > 0.008) { report.push('held to the photo it left the scan: kept as fitted'); break; }
    best = f; ({ rms, s, pose, shaped, beta } = f); X = toSplat(pose(shaped()));
  }
  const out = drawOnto(mesh, X, F, unit, snap, detail);
  // where the face is and which way it looks (the splat's units): for picking the photo the face is textured from
  out.face = whereFace(X, F, unit);
  report.push(`face drawn on: ${out.moved} points moved, ${out.indices.length / 3 - mesh.indices.length / 3} triangles added`);
  return { mesh: out, report, X, fit: { rms, s, beta: Array.from(beta) } };
}
function whereFace(X, F, unit) {
  const centre = [0, 0, 0]; let cn = 0; for (let v = 0; v < F.skin; v++) if (F.mask[v] > 0.5) { for (let a = 0; a < 3; a++) centre[a] += X[3 * v + a]; cn++; }
  for (let a = 0; a < 3; a++) centre[a] /= cn || 1;
  return { centre, forward: norm([0, 1, 2].map(a => X[3 * F.nose + a] - centre[a])), size: 0.2 * unit };
}

// Where the eyes, nostrils and lips are in a face photo: the face model's own places for them (dark: pupils and lashes, nostrils, the line
// between the lips, brows; light: the skin beside each) slid over the photo until the dark ones land on dark and the light ones on light,
// first all together, then each on its own a little further. X: the fitted face in the splat's units, unit: those per metre.
// Returns { marks: [{ v, to }], off } or null when the photo shows no such pattern. Exported for test/face.test.mjs.
export function findFeatures(F, X, unit, { cam: c, img }) {
  const T = F.tmpl, n = F.nose, mm = unit / 1000, at3 = v => [X[3 * v], X[3 * v + 1], X[3 * v + 2]];
  // the front-most skin point x, y mm from the nose's tip; the eyeballs' front
  const at = (x, y) => { let b = -1, bs = Infinity; for (let v = 0; v < F.skin; v++) { const z = 1000 * (T[3 * v + 2] - T[3 * n + 2]); if (F.mask[v] < 0.05 || z < -60) continue; const d = Math.hypot(1000 * (T[3 * v] - T[3 * n]) - x, 1000 * (T[3 * v + 1] - T[3 * n + 1]) - y) - 0.15 * z; if (d < bs) { bs = d; b = v; } } return b; };
  const both = (xs, y) => xs.flatMap(x => [at(-x, y), at(x, y)]), eye = [-1, 1].map(g => { let b = -1; for (let v = F.skin; v < F.N; v++) if (Math.sign(T[3 * v]) === g && (b < 0 || T[3 * v + 2] > T[3 * b + 2])) b = v; return b; });
  const lids = both([32, 26, 38], 17), G = {
    eyes: { dark: [...eye, ...eye, ...both([24, 38], 33)], light: lids, w: 1 }, nose: { dark: both([6, 8], -11), light: [n, at(0, -20), at(0, -24), ...both([20], -14)], w: 1 },
    mouth: { dark: [at(0, -36), ...both([7, 14, 20], -36)], light: [at(0, -22), ...both([10], -22), at(0, -53), ...both([10], -53)], w: 1.2 }, brows: { dark: both([20, 30, 40], 50), light: lids, w: 0.4 } };
  const side = norm(sub3(at3(eye[1]), at3(eye[0]))), mid = at3(eye[0]).map((v, a) => (v + at3(eye[1])[a]) / 2); let up = sub3(mid, at3(G.mouth.dark[0])); up = norm(up.map((v, a) => v - dot(up, side) * side[a]));
  const move = (v, x, y, k) => { const p = at3(v), h = dot(sub3(p, at3(n)), up); return p.map((q, a) => q + mm * (x * side[a] + y * up[a]) + (k - 1) * h * up[a]); };
  const { w, h, rgba } = img, zc = dot(c.R.slice(6, 9), at3(n)) + c.t[2], L = new Float32Array(w * h); for (let i = 0; i < w * h; i++) L[i] = Math.log(8 + 0.3 * rgba[4 * i] + 0.6 * rgba[4 * i + 1] + 0.1 * rgba[4 * i + 2]);
  const B = boxBlur(L, w, h, Math.max(1, Math.round(1.2 * c.f * mm / zc))); // about 2.5 mm across
  const mean = (vs, x, y, k) => { let s = 0; for (const v of vs) { const p = move(v, x, y, k), z = dot(c.R.slice(6, 9), p) + c.t[2], a = Math.round(c.f * (dot(c.R.slice(0, 3), p) + c.t[0]) / z + c.cx), b = Math.round((c.fy ?? c.f) * (dot(c.R.slice(3, 6), p) + c.t[1]) / z + c.cy); if (!(z > 0 && a >= 0 && b >= 0 && a < w && b < h)) return NaN; s += B[b * w + a]; } return s / vs.length; };
  const score = (g, x, y, k) => { const s = Math.min(1.2, mean(G[g].light, x, y, k) - mean(G[g].dark, x, y, k)); return Number.isNaN(s) ? -9 : s; };
  let best = { s: -Infinity }; for (const k of [0.9, 0.95, 1, 1.05, 1.1]) for (let y = -26; y <= 26; y += 1.5) for (let x = -12; x <= 12; x += 2) { let s = -0.0002 * (x * x + y * y) - 2 * (k - 1) ** 2; for (const g in G) s += G[g].w * score(g, x, y, k); if (s > best.s) best = { s, x, y, k }; }
  if (best.s < 1.5) return null; // the owner, Gabe: 2.1 to 3.1 over 12 photos
  const marks = [], off = {};
  for (const g of ['eyes', 'nose', 'mouth']) {
    let b = { s: -Infinity }; for (let y = -7; y <= 7; y += 0.5) for (let x = -5; x <= 5; x++) { const s = score(g, best.x + x, best.y + y, best.k) - 0.004 * (x * x + y * y); if (s > b.s) b = { s, x: best.x + x, y: best.y + y }; }
    const vs = [...new Set(G[g].dark)]; for (const v of vs) marks.push({ v, to: move(v, b.x, b.y, best.k) }); off[g] = [b.x, b.y];
  }
  return { marks, off, score: best.s };
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function boxBlur(A, w, h, r) { // twice, across and down
  for (let it = 0; it < 2; it++) for (const [d, n, st, m] of [[1, w, w, h], [w, h, 1, w]]) {
    const B = new Float32Array(w * h); for (let j = 0; j < m; j++) { const o = j * st; let s = 0; for (let i = -r; i <= r; i++) s += A[o + d * Math.min(n - 1, Math.max(0, i))]; for (let i = 0; i < n; i++) { B[o + d * i] = s / (2 * r + 1); s += A[o + d * Math.min(n - 1, i + r + 1)] - A[o + d * Math.max(0, i - r)]; } }
    A = B;
  }
  return A;
}

// the face model fitted from one start: pose and size, then shape and expression, alternately (point-to-plane, each
// face point against the scan point nearest it). Returns null when too little of the face finds the scan.
// held: { from: an earlier fit to go on from, marks: [{ v, to }] the photo's places for these points, eye: the photo's camera }: across the
// camera's line of sight only (one photo can't tell depth: that stays the scan's)
function fitFace(F, P, Nv, grid, use, t0, iters, noseAnchorY, held = null) {
  let s = held?.from.s ?? 1, rot = held?.from.rot.slice() ?? [0, 0, 0], t = t0.slice(), beta = held ? held.from.beta.slice() : new Float32Array(F.M), rms = Infinity, cut = 0.03, found = 0;
  const lines = held?.marks.flatMap(({ v, to }) => { const d = norm(sub3(to, held.eye)), a = norm(cross(Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d)); return [a, cross(d, a)].map(n => ({ v, n, to })); }) ?? [];
  const offLine = (X, l) => dot(l.n, [X[3 * l.v] - l.to[0], X[3 * l.v + 1] - l.to[1], X[3 * l.v + 2] - l.to[2]]);
  const shaped = () => { const V = F.tmpl.slice(); for (let m = 0; m < F.M; m++) { const b = beta[m]; if (!b) continue; const o = m * 3 * F.N; for (let i = 0; i < 3 * F.N; i++) V[i] += b * F.B[o + i]; } return V; };
  const pose = V => { const Rm = rotm(rot), out = new Float32Array(V.length); for (let v = 0; v < V.length / 3; v++) for (let a = 0; a < 3; a++) out[3 * v + a] = s * (Rm[3 * a] * V[3 * v] + Rm[3 * a + 1] * V[3 * v + 1] + Rm[3 * a + 2] * V[3 * v + 2]) + t[a]; return out; };
  for (let it = 0; it < iters; it++) {
    const X = pose(shaped()), pairs = [];
    for (const v of use) {
      const [j, d] = grid(X[3 * v], X[3 * v + 1], X[3 * v + 2]); if (j < 0 || d > cut) continue;
      const nn = [Nv[3 * j], Nv[3 * j + 1], Nv[3 * j + 2]], r = nn[0] * (X[3 * v] - P[3 * j]) + nn[1] * (X[3 * v + 1] - P[3 * j + 1]) + nn[2] * (X[3 * v + 2] - P[3 * j + 2]);
      pairs.push({ v, n: nn, r, w: F.mask[v] });
    }
    found = pairs.length / use.length; if (found < 0.3) return null;
    rms = Math.sqrt(pairs.reduce((a, p) => a + p.w * p.r * p.r, 0) / pairs.reduce((a, p) => a + p.w, 0));
    cut = Math.max(0.012, Math.min(cut, 4 * rms));
    // pose and size: point-to-plane, linearised (small rotations): r + n·(ω × (X - t)) + n·δt + (δs/s) n·(X - t) = 0.
    // Heads vary little in size next to the body, so the size is held near the average head's (the face alone shrank
    // into the scan's soft blob of a face, down to 0.72)
    { const A = zeros(7), b = new Float64Array(7), k = pairs.length;
      for (const p of pairs) { const x = [X[3 * p.v] - t[0], X[3 * p.v + 1] - t[1], X[3 * p.v + 2] - t[2]], c = cross(x, p.n), row = [c[0], c[1], c[2], p.n[0], p.n[1], p.n[2], dot(p.n, x)]; addRow(A, b, row, -p.r, p.w); }
      for (const l of lines) { const x = [X[3 * l.v] - t[0], X[3 * l.v + 1] - t[1], X[3 * l.v + 2] - t[2]], c = cross(x, l.n); addRow(A, b, [c[0], c[1], c[2], l.n[0], l.n[1], l.n[2], dot(l.n, x)], -offLine(X, l), HOLD * k / lines.length); }
      for (let q = 0; q < 3; q++) A[q][q] += 1e-3 * k;
      if (noseAnchorY != null) { A[4][4] += 5e-3 * k; b[4] += 5e-3 * k * (noseAnchorY - X[3 * F.nose + 1]); }
      A[6][6] += 2e-3 * k; b[6] += 2e-3 * k * (1 - s);
      const d = solve(A, b); rot = compose(d.slice(0, 3), rot); t = t.map((v, a) => v + d[3 + a]); s = Math.max(0.85, Math.min(1.15, s * (1 + Math.max(-0.1, Math.min(0.1, d[6]))))); }
    // shape and expression: linear in beta, pulled toward the average face (each component has unit spread)
    if (it >= 2) { const X2 = pose(shaped()), Rm2 = rotm(rot), A = zeros(F.M), b = new Float64Array(F.M), row = new Float64Array(F.M);
      for (const p of pairs) {
        const v = p.v, [j] = grid(X2[3 * v], X2[3 * v + 1], X2[3 * v + 2]); if (j < 0) continue;
        const nn = [Nv[3 * j], Nv[3 * j + 1], Nv[3 * j + 2]], rr = nn[0] * (X2[3 * v] - P[3 * j]) + nn[1] * (X2[3 * v + 1] - P[3 * j + 1]) + nn[2] * (X2[3 * v + 2] - P[3 * j + 2]);
        if (Math.abs(rr) > cut) continue;
        const Rn = [0, 1, 2].map(a => s * (Rm2[a] * nn[0] + Rm2[3 + a] * nn[1] + Rm2[6 + a] * nn[2])); // s Rᵀ n
        for (let m = 0; m < F.M; m++) { const o = m * 3 * F.N + 3 * v; row[m] = Rn[0] * F.B[o] + Rn[1] * F.B[o + 1] + Rn[2] * F.B[o + 2]; }
        addRow(A, b, row, -rr, p.w);
      }
      for (const l of lines) { const Rn = [0, 1, 2].map(a => s * (Rm2[a] * l.n[0] + Rm2[3 + a] * l.n[1] + Rm2[6 + a] * l.n[2])); for (let m = 0; m < F.M; m++) { const o = m * 3 * F.N + 3 * l.v; row[m] = Rn[0] * F.B[o] + Rn[1] * F.B[o + 1] + Rn[2] * F.B[o + 2]; } addRow(A, b, row, -offLine(X2, l), HOLD * pairs.length / lines.length); }
      const lam = (it < 6 ? 4 : 1) * 2e-5 * pairs.length; // shortcut: one fixed prior weight, tuned on Gabe, Thomas and Nick
      for (let m = 0; m < F.M; m++) { A[m][m] += lam * (m < F.K ? 1 : 10); b[m] -= lam * (m < F.K ? 1 : 10) * beta[m]; }
      const d = solve(A, b); for (let m = 0; m < F.M; m++) beta[m] = Math.max(-3, Math.min(3, beta[m] + d[m])); }
  }
  const Xf = pose(shaped()), noseErr = noseAnchorY != null ? Math.abs(Xf[3 * F.nose + 1] - noseAnchorY) : 0;
  return { rms, s, found, score: (rms + 0.15 * noseErr) / found, pose, shaped, beta, rot, t };
}

// the scan's face made finer (edges split twice where the fitted face is near) and pulled onto the fitted face
const DETAIL = 0.6, SNAP = 0.6, HOLD = 1; // HOLD: the photo's features together count as much as the whole scanned face
function drawOnto(mesh, X, F, unit, snap = SNAP, detail = DETAIL) {
  const fv = []; for (let v = 0; v < F.N; v++) if (F.mask[v] > 0.02) fv.push(v);
  const near = hashPoints(X, fv, 0.02 * unit), reach = 0.02 * unit;
  let P = Array.from(mesh.positions), C = Array.from(mesh.colors), T = Array.from(mesh.indices);
  const inFace = i => { const [v, d] = near(P[3 * i], P[3 * i + 1], P[3 * i + 2]); return v >= 0 && d < reach; };
  for (let pass = 0; pass < 2; pass++) {
    const n = P.length / 3, inside = new Uint8Array(n); for (let i = 0; i < n; i++) inside[i] = inFace(i);
    const mid = new Map(), split = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; let m = mid.get(k); if (m == null) { m = P.length / 3; for (let c = 0; c < 3; c++) { P.push((P[3 * a + c] + P[3 * b + c]) / 2); C.push((C[3 * a + c] + C[3 * b + c]) / 2); } mid.set(k, m); } return m; };
    const NT = [];
    for (let f = 0; f < T.length; f += 3) {
      const v = [T[f], T[f + 1], T[f + 2]], e = [0, 1, 2].map(k => !!(inside[v[k]] && inside[v[(k + 1) % 3]])), k = e.filter(Boolean).length;
      if (!k) { NT.push(...v); continue; }
      if (k === 3) { const [m0, m1, m2] = [0, 1, 2].map(j => split(v[j], v[(j + 1) % 3])); NT.push(v[0], m0, m2, m0, v[1], m1, m2, m1, v[2], m0, m1, m2); continue; }
      // one or two edges split: the triangle rotated so edge 0 (a→b) is split, then fanned
      const r = e.indexOf(true), [a, b, c] = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]], mab = split(a, b);
      if (k === 1) { NT.push(a, mab, c, mab, b, c); continue; }
      if (e[(r + 1) % 3]) { const mbc = split(b, c); NT.push(a, mab, c, mab, b, mbc, mab, mbc, c); }
      else { const mca = split(c, a); NT.push(a, mab, mca, mab, b, c, mab, c, mca); }
    }
    T = NT;
  }
  // the finer area smoothed first (Taubin, so it doesn't shrink): split flat facets kept the coarse scan's facets as
  // scales on the cheeks
  { const n = P.length / 3, wt = new Float32Array(n); for (let i = 0; i < n; i++) { const [v, d] = near(P[3 * i], P[3 * i + 1], P[3 * i + 2]); wt[i] = v < 0 ? 0 : smooth(1.5 * (1 - d / reach)); }
    const nb = Array.from({ length: n }, () => []); for (let f = 0; f < T.length; f += 3) for (let k = 0; k < 3; k++) { const a = T[f + k], b = T[f + (k + 1) % 3]; if (wt[a] || wt[b]) { nb[a].push(b); nb[b].push(a); } }
    const step = lam => { const Q = P.slice(); for (let i = 0; i < n; i++) { if (!wt[i] || !nb[i].length) continue; for (let a = 0; a < 3; a++) { let m = 0; for (const j of nb[i]) m += P[3 * j + a]; Q[3 * i + a] = P[3 * i + a] + wt[i] * lam * (m / nb[i].length - P[3 * i + a]); } } P = Q; };
    for (let it = 0; it < 10; it++) { step(0.5); step(-0.53); } }
  // each point given the fitted face's fine detail: the face minus a smoothed copy of itself, read at the point's closest
  // place on the smoothed copy. The scan keeps its own face shape (the person's likeness at the scale it was seen) and
  // gains the nose, lips and eyelids it was too coarse to hold. Snapping straight onto the face crumpled points into the
  // eye sockets and nostrils (2026-12-04).
  const ST = []; for (let f = 0; f < F.tri.length; f += 3) if (F.tri[f] < F.skin && F.tri[f + 1] < F.skin && F.tri[f + 2] < F.skin) ST.push(F.tri[f], F.tri[f + 1], F.tri[f + 2]);
  // only the detail's in-and-out part, added along the scan's own surface direction: smoothing also slides points sideways,
  // and copying those slides drew scales over the cheeks
  const Xs = laplace(X, ST, F.skin, 30), Ns = vertexNormals(Xs, ST), D = new Float32Array(F.skin);
  for (let v = 0; v < F.skin; v++) D[v] = (X[3 * v] - Xs[3 * v]) * Ns[3 * v] + (X[3 * v + 1] - Xs[3 * v + 1]) * Ns[3 * v + 1] + (X[3 * v + 2] - Xs[3 * v + 2]) * Ns[3 * v + 2];
  const PN = vertexNormals(P, T);
  const sv = []; for (let v = 0; v < F.skin; v++) if (F.mask[v] > 0.02) sv.push(v);
  const nearS = hashPoints(Xs, sv, 0.02 * unit), ring = Array.from({ length: F.skin }, () => []); for (let f = 0; f < ST.length; f += 3) for (let k = 0; k < 3; k++) ring[ST[f + k]].push(f);
  // the triangles near a corner: those touching it or its neighbours (one ring missed the closest one, and the detail
  // jumped from triangle to triangle in scales over the cheeks)
  const around = ring.map((fs, v) => { const s = new Set(fs); for (const f of fs) for (let k = 0; k < 3; k++) for (const g of ring[ST[f + k]]) s.add(g); return [...s]; });
  // the face's mask softened across the model's surface (25 rounds of each corner taking its neighbours' mean): as built it
  // goes from 0 to 1 within a ring or two (about 1 cm), and the detail ended in a ridge from the eye's corner down the
  // cheek (the user, 2026-12-05)
  let M = Float32Array.from(F.mask.subarray(0, F.skin));
  { const nbr = Array.from({ length: F.skin }, () => new Set()); for (let f = 0; f < ST.length; f += 3) for (let k = 0; k < 3; k++) for (let j = 1; j < 3; j++) nbr[ST[f + k]].add(ST[f + (k + j) % 3]);
    for (let it = 0; it < 25; it++) { const Q = new Float32Array(F.skin); for (let v = 0; v < F.skin; v++) { let m = M[v], c = 1; for (const u of nbr[v]) { m += M[u]; c++; } Q[v] = m / c; } M = Q; } }
  let moved = 0; const faceW = new Float32Array(P.length / 3); // how much each point is the face (js/texture.js)
  for (let i = 0; i < P.length / 3; i++) {
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], [v, d] = nearS(p[0], p[1], p[2]); if (v < 0 || d > reach) continue;
    let best = null, bd = Infinity;
    for (const f of around[v]) { const q = closestOnTriangle(p, Xs, ST[f], ST[f + 1], ST[f + 2]), dd = (q.p[0] - p[0]) ** 2 + (q.p[1] - p[1]) ** 2 + (q.p[2] - p[2]) ** 2; if (dd < bd) { bd = dd; best = [ST[f], ST[f + 1], ST[f + 2], q.w]; } }
    if (!best) continue; const [i0, i1, i2, bw] = best;
    // the fade read off the surface, not the nearest corner (whose distance rises and falls across each triangle)
    const w = (bw[0] * M[i0] + bw[1] * M[i1] + bw[2] * M[i2]) * smooth(1 - Math.sqrt(bd) / reach); if (w < 0.01) continue;
    const h = bw[0] * D[i0] + bw[1] * D[i1] + bw[2] * D[i2], ns = [0, 1, 2].map(a => bw[0] * Ns[3 * i0 + a] + bw[1] * Ns[3 * i1 + a] + bw[2] * Ns[3 * i2 + a]);
    // and pulled part way onto the face model's smooth shape (its closest point there), which irons out folds the scan
    // made where the head moved between frames (a crease down the user's cheek, 2026-12-05); only the smoothed shape, so
    // eyes and nostrils aren't crumpled as when points were snapped onto the detailed face (2026-12-04)
    const q = [0, 1, 2].map(a => bw[0] * Xs[3 * i0 + a] + bw[1] * Xs[3 * i1 + a] + bw[2] * Xs[3 * i2 + a]);
    for (let a = 0; a < 3; a++) P[3 * i + a] += snap * w * (q[a] - P[3 * i + a]);
    const sg = Math.sign(ns[0] * PN[3 * i] + ns[1] * PN[3 * i + 1] + ns[2] * PN[3 * i + 2]) || 1; // the scan's normal, turned to the face model's side
    // at 60%: the detail is the face model's, not the person's, and at full strength its creases (by the nose and mouth,
    // under the eyes) aged the user's face (2026-12-05); a print shows them as real shadows
    for (let a = 0; a < 3; a++) P[3 * i + a] += detail * w * h * sg * PN[3 * i + a]; moved++; faceW[i] = w;
  }
  return { ...mesh, positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(T), moved, faceW };
}

// from the turned 1.75 m frame (js/rig.js after js/mesh.js placeMesh) back to the splat's own coordinates
function unplace(p, up, H, turn) {
  const u = norm(up), a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = norm(cross(a, u)), y = cross(u, x), n = p.length / 3;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) { const v = [p[3 * i], p[3 * i + 1], p[3 * i + 2]], q = [dot(v, x), dot(v, y), dot(v, u)]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
  const s = H / ((hi[2] - lo[2]) || 1), mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], c = Math.cos(turn), sn = Math.sin(turn);
  const f = (X, Y, Z) => {
    const px = c * X + sn * Z, pz = -sn * X + c * Z; // undo rig's turn (it turned by -turn)
    const q0 = px / s + mid[0], q1 = -pz / s + mid[1], q2 = Y / s + lo[2];
    return [0, 1, 2].map(k => q0 * x[k] + q1 * y[k] + q2 * u[k]);
  };
  f.scale = 1 / s; return f;
}

function closestOnTriangle(p, X, i, j, k) { // the closest point to p on triangle (i, j, k) of X, and its weights on the three
  // corners (Ericson, Real-Time Collision Detection 5.1.5)
  const a = [X[3 * i], X[3 * i + 1], X[3 * i + 2]], b = [X[3 * j], X[3 * j + 1], X[3 * j + 2]], c = [X[3 * k], X[3 * k + 1], X[3 * k + 2]];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], at = w => ({ p: [0, 1, 2].map(q => w[0] * a[q] + w[1] * b[q] + w[2] * c[q]), w });
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return at([1, 0, 0]);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return at([0, 1, 0]);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); return at([1 - t, t, 0]); }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return at([0, 0, 1]);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); return at([1 - t, 0, t]); }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const t = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return at([0, 1 - t, t]); }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; return at([1 - v - w, v, w]);
}
function laplace(X, T, n, iters) { // the first n points of X smoothed over triangles T (each moved halfway to its neighbours' middle, iters times)
  const nb = Array.from({ length: n }, () => new Set()); for (let f = 0; f < T.length; f += 3) for (let k = 0; k < 3; k++) { nb[T[f + k]].add(T[f + (k + 1) % 3]); nb[T[f + k]].add(T[f + (k + 2) % 3]); }
  let A = Float32Array.from(X.subarray(0, 3 * n)), B = new Float32Array(3 * n);
  for (let it = 0; it < iters; it++) { for (let v = 0; v < n; v++) { const s = nb[v]; if (!s.size) { for (let a = 0; a < 3; a++) B[3 * v + a] = A[3 * v + a]; continue; } let x = 0, y = 0, z = 0; for (const u of s) { x += A[3 * u]; y += A[3 * u + 1]; z += A[3 * u + 2]; } B[3 * v] = 0.5 * A[3 * v] + 0.5 * x / s.size; B[3 * v + 1] = 0.5 * A[3 * v + 1] + 0.5 * y / s.size; B[3 * v + 2] = 0.5 * A[3 * v + 2] + 0.5 * z / s.size; } [A, B] = [B, A]; }
  return A;
}
function hashPoints(P, idx, cell) { // nearest of the points `idx`: (x, y, z) -> [index, distance], within one cell around
  const m = new Map(), key = (a, b, c) => `${a},${b},${c}`;
  for (const i of idx) { const k = key(Math.floor(P[3 * i] / cell), Math.floor(P[3 * i + 1] / cell), Math.floor(P[3 * i + 2] / cell)); let l = m.get(k); if (!l) m.set(k, l = []); l.push(i); }
  return (x, y, z) => { let b = -1, bd = Infinity; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const l = m.get(key(cx + dx, cy + dy, cz + dz)); if (l) for (const i of l) { const d = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (d < bd) { bd = d; b = i; } } }
    return [b, Math.sqrt(bd)]; };
}
function vertexNormals(P, I) {
  const N = new Float32Array(P.length);
  for (let f = 0; f < I.length; f += 3) { const [a, b, c] = [I[f], I[f + 1], I[f + 2]], u = [0, 1, 2].map(k => P[3 * b + k] - P[3 * a + k]), v = [0, 1, 2].map(k => P[3 * c + k] - P[3 * a + k]), n = cross(u, v); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * i + k] += n[k]; }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}
function rotm([x, y, z]) { const th = Math.hypot(x, y, z); if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1]; const [a, b, c] = [x / th, y / th, z / th], C = Math.cos(th), S = Math.sin(th), V = 1 - C;
  return [C + a * a * V, a * b * V - c * S, a * c * V + b * S, b * a * V + c * S, C + b * b * V, b * c * V - a * S, c * a * V - b * S, c * b * V + a * S, C + c * c * V]; }
function compose(w, r) { // rotation vector of rotm(w)·rotm(r)
  const A = rotm(w), B = rotm(r), M = [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]));
  const c = Math.max(-1, Math.min(1, (M[0] + M[4] + M[8] - 1) / 2)), th = Math.acos(c); if (th < 1e-9) return [0, 0, 0];
  const k = th / (2 * Math.sin(th)); return [(M[7] - M[5]) * k, (M[2] - M[6]) * k, (M[3] - M[1]) * k];
}
const zeros = n => Array.from({ length: n }, () => new Float64Array(n));
function addRow(A, b, row, r, w) { const n = row.length; for (let i = 0; i < n; i++) { if (!row[i]) continue; const wi = w * row[i]; b[i] += wi * r; const Ai = A[i]; for (let j = 0; j < n; j++) Ai[j] += wi * row[j]; } }
function solve(A, b) { // Gaussian elimination with partial pivoting (A small and symmetric positive)
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / d; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  const x = new Float64Array(n); for (let r = n - 1; r >= 0; r--) { let v = M[r][n]; for (let k = r + 1; k < n; k++) v -= M[r][k] * x[k]; x[r] = v / (M[r][r] || 1e-12); } return x;
}
const smooth = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
