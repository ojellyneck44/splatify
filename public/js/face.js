// Sharper faces on people's 3D models. The solid made from a splat (js/mesh.js) is about a centimetre coarse, which
// melts a face's nose, lips and eye sockets. A face model (FLAME 2023 Open, CC-BY-4.0, public/models/face) is fitted to
// the scan's head: its pose, size, 50 shape and 10 expression components, by the scan's surface alone. Where it fits
// closely the scan's face is made finer and drawn onto the fitted face, fading out toward the hair, ears and neck, so
// the model stays one closed piece and the splat still colours it (js/texture.js runs after). Anything that isn't a
// standing person (js/rig.js says so), or a head the face model can't follow closely, comes back unchanged.

import { placeMesh } from './mesh.js?v=45';
import { rig } from './rig.js?v=4';
import { MARKS } from './face-marks.js?v=1';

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
export async function refineFace(mesh, up, face, { iters = 12, snap = SNAP, photo = null, views = null, sat = false } = {}) {
  const report = [];
  // the person stood up 1.75 m tall facing +z, as js/rig.js turns them (its person check throws for anything else)
  const H = sat ? 1.3 : 1.75, placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: H });
  let R; try { R = sat ? facingOut(placed.positions, H) : rig(placed.positions, mesh.colors); } catch (e) { return { mesh, report: [`no face: ${e.message}`] }; }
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
  const far = () => ({ mesh, report: [...report, 'too far from the scan to trust: the face is left as scanned'] }), unsure = rms > 0.006; // up to 9 mm if several close-ups then agree where the features are: Nick, in glasses, was 6.1, and lost his hair with his face
  if (rms > (views ? 0.009 : 0.006) || best.found < 0.6) return far();
  // the fitted face, back in the splat's own units and place
  const back0 = unplace(mesh.positions, up, H, R.turn), back = R.side ? (x, y, z) => back0(x + R.side, y, z) : back0, unit = back0.scale; // splat units per metre of the 1.75 m person
  const toSplat = X => { for (let v = 0; v < F.N; v++) { const q = back(X[3 * v], X[3 * v + 1], X[3 * v + 2]); X[3 * v] = q[0]; X[3 * v + 1] = q[1]; X[3 * v + 2] = q[2]; } return X; };
  let X = toSplat(pose(shaped()));
  const o = back(0, 0, 0), axes = [back(1, 0, 0), back(0, 1, 0), back(0, 0, 1)].map(p => p.map((v, a) => (v - o[a]) / unit ** 2)), into = q => axes.map(c => dot(c, q.map((v, a) => v - o[a])));
  // One photo can't tell how far off a face is, so its tilt was a guess: Nick's first fit took his glasses for his nose, looked 38 degrees down,
  // and still matched the photo it was held to, 25 mm too low from everywhere else (2026-12-24). Where the eyes, mouth and nose are in several
  // close-ups gives their places outright, and the fit is begun again there, upright and with an average face
  let agreed = false, more = null; const seen = views && marksFrom(F, await views(whereFace(X, F, unit)).catch(() => []), 0.012 * unit);
  if (seen) {
    const marks = seen.marks.map(({ v, to }) => ({ v, to: into(to), known: true })), t = [0, 1, 2].map(a => marks.reduce((m, { v, to }) => m + (to[a] - F.tmpl[3 * v + a]) / marks.length, 0));
    const f = fitFace(F, P, Nv, grid, use, t, iters, null, { from: { s: 1, rot: [0, 0, 0], beta: new Float32Array(F.M) }, marks, hold: 10 });
    if (f && f.rms <= 0.015) { /* several photos agreeing outweigh a soft scan with glasses standing out of it */ agreed = true; best = f; ({ rms, s, pose, shaped, beta } = f); X = toSplat(pose(shaped())); more = () => manyMarks(F, X, seen.agree, 0.012 * unit).map(({ v, to }) => ({ v, to: into(to), known: true })); report.push(`features placed from ${seen.views} close-ups, ${(1000 * seen.off / unit).toFixed(1)} mm apart; ${(1000 * rms).toFixed(1)} mm from the scan`); } else report.push(`held to the close-ups it left the scan (${f ? (1000 * f.rms).toFixed(1) + ' mm' : 'lost'})`);
  }
  if (unsure && !agreed) return far();
  // A soft scan holds a face's outline but hardly its eyes, nose and mouth, so the fit could sit a centimetre off with nothing to say so:
  // the owner's Splat 28 had its nose above its painted nostrils and its eyes on its brows (9 mm high, 8 to the side), and looked like
  // someone else from the side (2026-12-22). The photo shows them: found there, and the fit done again held to them, twice
  const pic = photo && await photo(whereFace(X, F, unit)).catch(() => null);
  if (pic) for (let k = 0; k < (pic.points ? 4 : 2); k++) {
    const found = pic.points ? seenMarks(F, X, pic) : findFeatures(F, X, unit, pic); if (!found) { report.push('no features found in the photo'); break; }
    const marks = found.marks.map(({ v, to }) => ({ v, to: into(to) })), t = best.t.slice();
    if (pic.points) { // glasses stand out like a nose, and Nick's face was fitted 5 cm low, its nose on his chin (the owner, 2026-12-24): moved to where the photo has it first
      const Y = pose(shaped()), d = [0, 1, 2].map(a => marks.reduce((m, { v, to }) => m + (to[a] - Y[3 * v + a]) / marks.length, 0)); d.forEach((x, a) => { t[a] += x; }); report.push(`the photo's features ${(1000 * Math.hypot(...d)).toFixed(1)} mm away`);
    } else report.push(`features in the photo: ${Object.entries(found.off).map(([g, o]) => `${g} ${o.join(',')}`).join(' ')} mm off`);
    const eye = into([0, 1, 2].map(a => -dot([pic.cam.R[a], pic.cam.R[3 + a], pic.cam.R[6 + a]], pic.cam.t)));
    const f = fitFace(F, P, Nv, grid, use, t, iters, null, { from: best, marks, eye, hold: pic.points ? 10 : HOLD });
    if (!f || f.rms > (seen ? 0.015 : 0.008)) { report.push(`held to the photo it left the scan (${f ? (1000 * f.rms).toFixed(1) + ' mm' : 'lost'}): kept as fitted`); break; }
    best = f; ({ rms, s, pose, shaped, beta } = f); X = toSplat(pose(shaped()));
  }
  // Held to thirteen places and one photo, the rest of a face was the scan's soft blob: noses 2 to 9 mm too far out and brows 3 to 7 on all five people tried
  // ("why is my nose so big?", the owner, 2026-12-26). The finder's other points in the photos that agree place the rest
  if (more) for (let k = 0; k < 3; k++) {
    const marks = more(); if (marks.length < 60) break; const f = fitFace(F, P, Nv, grid, use, best.t.slice(), iters, null, { from: best, marks, hold: 25 }); if (!f || f.rms > 0.015) { report.push(`held to ${marks.length} places it left the scan`); break; }
    best = f; ({ rms, s, pose, shaped, beta } = f); X = toSplat(pose(shaped())); const Y = pose(shaped()), e = marks.map(({ v, to }) => Math.hypot(...to.map((x, a) => x - Y[3 * v + a]))).sort((a, b) => a - b); report.push(`held to ${marks.length} places in ${seen.agree.length} photos: ${(1000 * e[e.length >> 1]).toFixed(1)} mm from them, ${(1000 * rms).toFixed(1)} from the scan`);
  }
  const out = drawOnto(mesh, X, F, unit, snap);
  // where the face is and which way it looks (the splat's units): for picking the photo the face is textured from
  out.face = whereFace(X, F, unit);
  report.push(`face drawn on: ${out.moved} points moved, ${out.indices.length / 3 - mesh.indices.length / 3} triangles added`);
  return { mesh: out, report, X, fit: { rms, s, beta: Array.from(beta) } };
}
// Someone sitting (view.sat), about 1.3 m from the ground to the top of the head: turned so that the knees, and so the face, are toward +z.
export function facingOut(P, H) {
  const mid = (a, b) => { let n = 0, x = 0, z = 0; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > a * H && P[i + 1] < b * H) { n++; x += P[i]; z += P[i + 2]; } return [x / n, z / n]; };
  const body = mid(0.55, 0.8), lap = mid(0.25, 0.45), turn = Math.atan2(lap[0] - body[0], lap[1] - body[1]), c = Math.cos(turn), s = Math.sin(turn), Q = P.slice(); if (!Number.isFinite(turn)) throw new Error('no lap to tell the front by');
  for (let i = 0; i < P.length; i += 3) { Q[i] = c * P[i] - s * P[i + 2]; Q[i + 2] = s * P[i] + c * P[i + 2]; }
  let n = 0, side = 0; for (let i = 0; i < Q.length; i += 3) if (Q[i + 1] > H - 0.2) { n++; side += Q[i]; } side /= n; for (let i = 0; i < Q.length; i += 3) Q[i] -= side; // the head in the middle, as a standing one is
  return { positions: Q, turn, side, joints: [{ name: 'neck', pos: [0, H - 0.28, 0] }] };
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
// The same places from the landmark finder (js/landmarks.js; pic.points), which knows a face behind glasses: the corners and middles of the eyes'
// and mouth's openings, and the nose's tip. Each `to` is on the photo's line of sight at the fitted face's depth.
const SEEN = { mouth: [78, 13, 308, 14], eyes: [[33, 159, 133, 145], [362, 386, 263, 374]], nose: 1 }; // left, top, right, bottom as the photo shows them
const markPoints = F => { // which point of the face model is which landmark: [{ g, v, l }]
  const T = F.tmpl, ring = c => { const at = [0, 1].map(a => (Math.max(...c.L.map(v => T[3 * v + a])) + Math.min(...c.L.map(v => T[3 * v + a]))) / 2), end = (a, g) => c.L.reduce((p, v) => { const s = v => g * T[3 * v + a] - (a ? Math.abs(T[3 * v] - at[0]) : 0); return s(v) > s(p) ? v : p; }); return { x: at[0], y: at[1], v: [end(0, -1), end(1, 1), end(0, 1), end(1, -1)] }; };
  const caps = closedFace(F).caps, eyes = caps.filter(c => c.eye).map(ring).sort((p, q) => p.x - q.x), mouth = caps.filter(c => !c.eye).map(ring).sort((p, q) => p.y - q.y)[0]; // nostrils sit higher
  return [...eyes.flatMap((e, i) => e.v.map((v, k) => ({ g: 'eyes', v, l: SEEN.eyes[i][k] }))), ...mouth.v.map((v, k) => ({ g: 'mouth', v, l: SEEN.mouth[k] })), { g: 'nose', v: F.nose, l: SEEN.nose }];
};
export function seenMarks(F, X, { cam: c, points }) {
  const marks = [], off = {};
  for (const { g, v, l } of markPoints(F)) {
    const p = [X[3 * v], X[3 * v + 1], X[3 * v + 2]], z = dot(c.R.slice(6, 9), p) + c.t[2], q = [(points[l][0] - c.cx) / c.f * z, (points[l][1] - c.cy) / (c.fy ?? c.f) * z, z].map((w, a) => w - c.t[a]);
    const to = [0, 1, 2].map(a => c.R[a] * q[0] + c.R[3 + a] * q[1] + c.R[6 + a] * q[2]); marks.push({ v, to }); (off[g] ??= []).push(sub3(to, p));
  }
  return { marks, off };
}
// The same places in space, from the largest group of photos ([{ cam, points }]) that agree on them to within `far`: a finder of faces sees one
// on the back of a head now and then, and a close-up whose head had moved is centimetres off. null when no 3 agree.
export function marksFrom(F, pics, far) {
  const places = markPoints(F), views = pics.map(({ cam: c, points }) => { const turn = q => [0, 1, 2].map(a => c.R[a] * q[0] + c.R[3 + a] * q[1] + c.R[6 + a] * q[2]); return { pic: { cam: c, points }, e: turn(c.t).map(x => -x), d: places.map(({ l }) => norm(turn([(points[l][0] - c.cx) / c.f, (points[l][1] - c.cy) / (c.fy ?? c.f), 1]))) }; });
  const meet = some => places.map((_, k) => { const A = zeros(3), b = new Float64Array(3); for (const { e, d: { [k]: d } } of some) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const m = (i === j ? 1 : 0) - d[i] * d[j]; A[i][j] += m; b[i] += m * e[j]; } return Array.from(solve(A, b)); });
  const off = (at, { e, d }) => at.reduce((m, p, k) => { const x = sub3(p, e), z = dot(x, d[k]); return m + (z > 0 ? Math.sqrt(Math.max(0, dot(x, x) - z * z)) : 1e9) / at.length; }, 0);
  let best = null; const better = some => { const at = meet(some), agree = views.filter(v => off(at, v) < far), sum = agree.reduce((m, v) => m + off(at, v), 0) / agree.length; if (agree.length > 2 && (!best || agree.length > best.agree.length || (agree.length === best.agree.length && sum < best.sum))) best = { at, agree, sum }; };
  for (let i = 0; i < views.length; i++) for (let j = i + 1; j < views.length; j++) if (dot(views[i].d[0], views[j].d[0]) < 0.97) better([views[i], views[j]]); // seen from over 14 degrees apart, or their lines hardly cross
  if (!best) return null; better(best.agree);
  return { marks: places.map(({ v }, k) => ({ v, to: best.at[k] })), views: best.agree.length, off: best.sum, agree: best.agree.map(v => v.pic) };
}
// Every place the finder knows (face-marks.js), in space: where the lines of sight of the photos that see it squarely meet. X: the face as fitted so far
export function manyMarks(F, X, pics, far) {
  const N = vertexNormals(X, F.tri), out = [], g = Math.sign(dot([N[3 * F.nose], N[3 * F.nose + 1], N[3 * F.nose + 2]], sub3([X[3 * F.nose], X[3 * F.nose + 1], X[3 * F.nose + 2]], whereFace(X, F, 1).centre))) || 1;
  for (let m = 0; m < MARKS.length; m += 2) {
    const l = MARKS[m], v = MARKS[m + 1], p = [X[3 * v], X[3 * v + 1], X[3 * v + 2]], n = [N[3 * v], N[3 * v + 1], N[3 * v + 2]].map(x => g * x), L = [];
    for (const { cam: c, points } of pics) { const turn = q => [0, 1, 2].map(a => c.R[a] * q[0] + c.R[3 + a] * q[1] + c.R[6 + a] * q[2]), e = turn(c.t).map(x => -x), cs = dot(norm(sub3(e, p)), n); if (cs < 0.25) continue; L.push({ e, w: cs, d: norm(turn([(points[l][0] - c.cx) / c.f, (points[l][1] - c.cy) / (c.fy ?? c.f), 1])) }); }
    let at = null; for (let r = 0; r < 3 && L.length > 2; r++) { const A = zeros(3), b = new Float64Array(3); for (const { e, d, w } of L) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const k = w * ((i === j ? 1 : 0) - d[i] * d[j]); A[i][j] += k; b[i] += k * e[j]; } at = Array.from(solve(A, b)); for (const q of L) { const x = sub3(at, q.e); q.w /= 1 + (Math.hypot(...cross(x, q.d)) / (0.25 * far)) ** 2; } }
    const wide = L.some((p, i) => L.some((q, j) => j > i && dot(p.d, q.d) < 0.94)); // 20 degrees between two of them, or the depth is a guess
    if (at && wide && Math.hypot(...sub3(at, p)) < far) out.push({ v, to: at });
  }
  return out;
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
// held: { from: an earlier fit to go on from, marks: [{ v, to, known: true when `to` is its place in space }] the photo's places for these points, eye: the photo's camera, hold: how much they count next to the whole scanned face }: across the
// camera's line of sight only (one photo can't tell depth: that stays the scan's)
function fitFace(F, P, Nv, grid, use, t0, iters, noseAnchorY, held = null) {
  let s = held?.from.s ?? 1, rot = held?.from.rot.slice() ?? [0, 0, 0], t = t0.slice(), beta = held ? held.from.beta.slice() : new Float32Array(F.M), rms = Infinity, cut = 0.03, found = 0;
  const lines = held?.marks.flatMap(({ v, to, known }) => { if (known) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(n => ({ v, n, to })); const d = norm(sub3(to, held.eye)), a = norm(cross(Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d)); return [a, cross(d, a)].map(n => ({ v, n, to })); }) ?? [];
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
      for (const l of lines) { const x = [X[3 * l.v] - t[0], X[3 * l.v + 1] - t[1], X[3 * l.v + 2] - t[2]], c = cross(x, l.n); addRow(A, b, [c[0], c[1], c[2], l.n[0], l.n[1], l.n[2], dot(l.n, x)], -offLine(X, l), held.hold * k / lines.length); }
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
      for (const l of lines) { const Rn = [0, 1, 2].map(a => s * (Rm2[a] * l.n[0] + Rm2[3 + a] * l.n[1] + Rm2[6 + a] * l.n[2])); for (let m = 0; m < F.M; m++) { const o = m * 3 * F.N + 3 * l.v; row[m] = Rn[0] * F.B[o] + Rn[1] * F.B[o + 1] + Rn[2] * F.B[o + 2]; } addRow(A, b, row, -offLine(X2, l), held.hold * pairs.length / lines.length); }
      const lam = (it < 6 ? 4 : 1) * 2e-5 * pairs.length; // shortcut: one fixed prior weight, tuned on Gabe, Thomas and Nick
      for (let m = 0; m < F.M; m++) { A[m][m] += lam * (m < F.K ? 1 : 10); b[m] -= lam * (m < F.K ? 1 : 10) * beta[m]; }
      const d = solve(A, b); for (let m = 0; m < F.M; m++) beta[m] = Math.max(-3, Math.min(3, beta[m] + d[m])); }
  }
  const Xf = pose(shaped()), noseErr = noseAnchorY != null ? Math.abs(Xf[3 * F.nose + 1] - noseAnchorY) : 0;
  return { rms, s, found, score: (rms + 0.15 * noseErr) / found, pose, shaped, beta, rot, t };
}

// The face model's surface with its pockets closed: what neither a look from the front nor one from below sees (the eye sockets behind the
// eyeballs, the inside of the lips, the nostrils' insides) taken out and each opening capped, an eye's cap on the eyeball. A scan's points
// fell into those pockets and tore (the owner's Splat 28: smudged eyes, a second nose edge, 2026-12-22). Triangles index the
// skin's points, then the caps' own; at(X) gives all their places for a fitted face X.
export function closedFace(F) {
  const T0 = []; for (let f = 0; f < F.tri.length; f += 3) if (F.tri[f] < F.skin && F.tri[f + 1] < F.skin && F.tri[f + 2] < F.skin) T0.push(F.tri[f], F.tri[f + 1], F.tri[f + 2]);
  const V = F.tmpl, W = 400, cell = 0.0008, seen = new Uint8Array(F.skin), inFace = v => F.mask[v] > 0.02;
  for (const deg of [0, -30]) { // up or down
    const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), Q = new Float32Array(3 * F.N), Z = new Float32Array(W * W).fill(-Infinity);
    for (let v = 0; v < F.N; v++) { const y = V[3 * v + 1] - V[3 * F.nose + 1], z = V[3 * v + 2]; Q[3 * v] = V[3 * v] / cell + W / 2; Q[3 * v + 1] = (c * y - s * z) / cell + W / 2; Q[3 * v + 2] = s * y + c * z; }
    for (let f = 0; f < F.tri.length; f += 3) { const [a, b, d] = [F.tri[f], F.tri[f + 1], F.tri[f + 2]].map(v => [Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]]), D = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]); if (!D) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], d[1]))); y <= Math.min(W - 1, Math.max(a[1], b[1], d[1])); y++) for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], d[0]))); x <= Math.min(W - 1, Math.max(a[0], b[0], d[0])); x++) { const p = ((x - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (y - a[1])) / D, q = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / D; if (p < 0 || q < 0 || p + q > 1) continue; const z = a[2] + p * (b[2] - a[2]) + q * (d[2] - a[2]); if (z > Z[y * W + x]) Z[y * W + x] = z; } }
    for (let v = 0; v < F.skin; v++) { const x = Math.round(Q[3 * v]), y = Math.round(Q[3 * v + 1]); if (x < 1 || y < 1 || x > W - 2 || y > W - 2) continue; let near = Infinity; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) near = Math.min(near, Z[(y + j) * W + x + i]); if (Q[3 * v + 2] > near - 0.001) seen[v] = 1; }
  }
  let T = []; for (let f = 0; f < T0.length; f += 3) { const v = [T0[f], T0[f + 1], T0[f + 2]]; if (v.some(q => inFace(q) && !seen[q] && V[3 * q + 2] > 0.01)) continue; T.push(...v); }
  // the main piece only, and no point where two openings touch (its triangles go too)
  for (let again = true; again;) { again = false;
    const par = Int32Array.from({ length: F.skin }, (_, i) => i), root = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }; for (let f = 0; f < T.length; f += 3) { par[root(T[f])] = root(T[f + 1]); par[root(T[f + 1])] = root(T[f + 2]); }
    const size = new Map(); for (let f = 0; f < T.length; f += 3) size.set(root(T[f]), (size.get(root(T[f])) || 0) + 1); const main = [...size].sort((a, b) => b[1] - a[1])[0][0]; T = T.filter((_, k) => root(T[k - k % 3]) === main);
    const he = new Set(); for (let f = 0; f < T.length; f += 3) for (let k = 0; k < 3; k++) he.add(T[f + k] * 65536 + T[f + (k + 1) % 3]); const out = new Map(); for (const e of he) { const a = Math.floor(e / 65536), b = e % 65536; if (!he.has(b * 65536 + a)) out.set(a, (out.get(a) || 0) + 1); }
    const bad = new Set([...out].filter(([, n]) => n > 1).map(([a]) => a)); if (bad.size) { T = T.filter((_, k) => { const f = k - k % 3; return !bad.has(T[f]) && !bad.has(T[f + 1]) && !bad.has(T[f + 2]); }); again = true; } }
  const next = new Map(), he = new Set(); for (let f = 0; f < T.length; f += 3) for (let k = 0; k < 3; k++) he.add(T[f + k] * 65536 + T[f + (k + 1) % 3]); for (const e of he) { const a = Math.floor(e / 65536), b = e % 65536; if (!he.has(b * 65536 + a)) next.set(a, b); }
  const caps = []; let n = F.skin; const RINGS = 5;
  const eyes = [-1, 1].map(g => { const at = []; for (let v = F.skin; v < F.N; v++) if (Math.sign(V[3 * v]) === g) at.push(v); return at; });
  while (next.size) { let [a] = next.keys(); const L = []; while (next.has(a)) { L.push(a); const b = next.get(a); next.delete(a); a = b; }
    if (L.length < 3 || L.reduce((s, v) => s + F.mask[v], 0) / L.length < 0.3) continue; // the neck's own edge stays open
    const m = [0, 1, 2].map(k => L.reduce((s, v) => s + V[3 * v + k], 0) / L.length), eye = eyes.find(E => { const c = [0, 1, 2].map(k => E.reduce((s, v) => s + V[3 * v + k], 0) / E.length); return Math.hypot(m[0] - c[0], m[1] - c[1]) < 0.012; }) || null;
    caps.push({ L, eye, first: n }); let ring = L; for (let r = 1; r < RINGS; r++) { const nx = L.map((_, i) => n + i); n += L.length; for (let i = 0; i < L.length; i++) { const j = (i + 1) % L.length; T.push(ring[j], ring[i], nx[i], ring[j], nx[i], nx[j]); } ring = nx; } for (let i = 0; i < L.length; i++) T.push(ring[(i + 1) % L.length], ring[i], n); n++; }
  const at = X => { const A = new Float32Array(3 * n); A.set(X.subarray(0, 3 * F.skin));
    for (const { L, eye, first } of caps) { const p = v => [X[3 * v], X[3 * v + 1], X[3 * v + 2]], m = [0, 1, 2].map(k => L.reduce((s, v) => s + X[3 * v + k], 0) / L.length); let c = null, R = 0; if (eye) { c = [0, 1, 2].map(k => eye.reduce((s, v) => s + X[3 * v + k], 0) / eye.length); R = eye.reduce((s, v) => s + Math.hypot(...sub3(p(v), c)), 0) / eye.length; }
      for (let r = 1, o = first; r <= RINGS; r++) for (let i = 0; i < (r < RINGS ? L.length : 1); i++, o++) { const t = r / RINGS; let q = p(L[i]).map((v, k) => v + t * (m[k] - v)); if (eye) { const d = sub3(q, c), l = Math.hypot(...d) || 1, a = smooth(2 * t); q = q.map((v, k) => v + a * (c[k] + R * d[k] / l - v)); } A.set(q, 3 * o); } }
    return A; };
  return { T, n, at, caps };
}

// How near a place on the face is to an eye or brow, the nose or the mouth: 1 on them, 0 from a centimetre away. x, y: mm from the nose's tip, on the
// face model. Exported for test/face.test.mjs.
export function byFeature(x, y) {
  const off = ([x0, x1, y0, y1]) => Math.hypot(Math.max(0, x0 - Math.abs(x), Math.abs(x) - x1), Math.max(0, y0 - y, y - y1));
  return smooth(1 - Math.min(...[[8, 50, 8, 54], [0, 16, -16, 20], [0, 30, -50, -22]].map(off)) / 10);
}

// the scan's face made finer (edges split twice where the fitted face is near) and pulled onto the fitted face
const SNAP = 0.6, HOLD = 1; // HOLD: the photo's features together count as much as the whole scanned face (10 times that from the landmark finder: glasses leave the scan's own face shapeless)
function drawOnto(mesh, X, F, unit, snap = SNAP) {
  const fv = []; for (let v = 0; v < F.N; v++) if (F.mask[v] > 0.02) fv.push(v);
  const near = hashPoints(X, fv, 0.02 * unit), reach = 0.02 * unit;
  let P = Array.from(mesh.positions), C = Array.from(mesh.colors), T = Array.from(mesh.indices);
  const inFace = i => { const [v, d] = near(P[3 * i], P[3 * i + 1], P[3 * i + 2]); return v >= 0 && d < reach; };
  for (let pass = 0; pass < 2; pass++) {
    const n = P.length / 3, inside = new Uint8Array(n); for (let i = 0; i < n; i++) inside[i] = inFace(i);
    const mid = new Map(), split = (a, b) => { const k = a < b ? a * 67108864 + b : b * 67108864 + a; let m = mid.get(k); if (m == null) { m = P.length / 3; for (let c = 0; c < 3; c++) { P.push((P[3 * a + c] + P[3 * b + c]) / 2); C.push((C[3 * a + c] + C[3 * b + c]) / 2); } mid.set(k, m); } return m; };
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
  // each point slid onto the fitted face itself, along its line from a place inside the head, level with the eyes: from there all of a face
  // shows, the underside of the nose too, so points stay in order and nothing folds. Moving points along the scan's own direction by the
  // face's detail did fold, under noses and at eyes, and only where the scan came close: where the scan's soft nose stood somewhere
  // else it stayed under the new one, two noses (the owner's Splat 28, 2026-12-22)
  const K = closedFace(F), X1 = K.at(X), ST = K.T, nbr = Array.from({ length: K.n }, () => new Set()); for (let f = 0; f < ST.length; f += 3) for (let k = 0; k < 3; k++) for (let j = 1; j < 3; j++) nbr[ST[f + k]].add(ST[f + (k + j) % 3]);
  // the face's mask softened across the model's surface (25 rounds of each corner taking its neighbours' mean): as built it
  // goes from 0 to 1 within a ring or two (about 1 cm), and the detail ended in a ridge from the eye's corner down the
  // cheek (the user, 2026-12-05)
  let M = new Float32Array(K.n).fill(1); M.set(F.mask.subarray(0, F.skin));
  for (let it = 0; it < 25; it++) { const Q = new Float32Array(K.n); for (let v = 0; v < K.n; v++) { let m = M[v], c = 1; for (const u of nbr[v]) { m += M[u]; c++; } Q[v] = m / c; } M = Q; }
  const near1 = K.at(F.tmpl), feature = Float32Array.from({ length: K.n }, (_, v) => byFeature(...[0, 1].map(a => 1000 * (near1[3 * v + a] - F.tmpl[3 * F.nose + a]))));
  // the place: between the two sides of the head (the face model's points nearest 7 cm out, 9 cm behind the eyes)
  const side = [-0.07, 0.07].map(x => { let b = 0, bd = Infinity; for (let v = 0; v < F.skin; v++) { const d = Math.hypot(F.tmpl[3 * v] - x, F.tmpl[3 * v + 1] - 0.023, F.tmpl[3 * v + 2] + 0.065); if (d < bd) { bd = d; b = v; } } return b; }), O = [0, 1, 2].map(a => (X[3 * side[0] + a] + X[3 * side[1] + a]) / 2);
  const ax = norm(sub3([X[3 * F.nose], X[3 * F.nose + 1], X[3 * F.nose + 2]], O)), ay = norm(cross(Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], ax)), az = cross(ax, ay), G = 0.04, bins = new Map(); // lines by direction, in squares of a cube-like map in front of the face
  const uv = d => { const x = dot(d, ax), l = Math.hypot(...d) || 1, k = 1 / (1 + x / l) / l; return x < -0.5 * l ? null : [dot(d, ay) * k, dot(d, az) * k]; };
  for (let f = 0; f < ST.length; f += 3) { if (M[ST[f]] + M[ST[f + 1]] + M[ST[f + 2]] < 0.01) continue; const q = [0, 1, 2].map(k => uv(sub3([X1[3 * ST[f + k]], X1[3 * ST[f + k] + 1], X1[3 * ST[f + k] + 2]], O))); if (q.some(v => !v)) continue; const b = [0, 1].map(a => [Math.floor(Math.min(...q.map(v => v[a])) / G), Math.floor(Math.max(...q.map(v => v[a])) / G)]); for (let i = b[0][0]; i <= b[0][1]; i++) for (let j = b[1][0]; j <= b[1][1]; j++) { const k = i * 4096 + j, l = bins.get(k); if (l) l.push(f); else bins.set(k, [f]); } }
  const close = 0.02 * unit, place = p => { const d = sub3(p, O), q = uv(d); if (!q) return null; const L = Math.hypot(...d), l = bins.get(Math.floor(q[0] / G) * 4096 + Math.floor(q[1] / G)); if (!l) return null; const [dx, dy, dz] = d; let best = null, bg = 0, bt = 0, bf = 0, bu = 0, bv = 0; // written out: it runs millions of times
    for (const f of l) {
      const i0 = 3 * ST[f], i1 = 3 * ST[f + 1], i2 = 3 * ST[f + 2], ax0 = X1[i0] - O[0], ay0 = X1[i0 + 1] - O[1], az0 = X1[i0 + 2] - O[2], ex = X1[i1] - O[0] - ax0, ey = X1[i1 + 1] - O[1] - ay0, ez = X1[i1 + 2] - O[2] - az0, gx = X1[i2] - O[0] - ax0, gy = X1[i2 + 1] - O[1] - ay0, gz = X1[i2 + 2] - O[2] - az0;
      const hx = dy * gz - dz * gy, hy = dz * gx - dx * gz, hz = dx * gy - dy * gx, D = ex * hx + ey * hy + ez * hz; if (Math.abs(D) < 1e-20) continue;
      const u = (-ax0 * hx - ay0 * hy - az0 * hz) / D; if (u < -1e-4 || u > 1.0001) continue;
      const rx = -ay0 * ez + az0 * ey, ry = -az0 * ex + ax0 * ez, rz = -ax0 * ey + ay0 * ex, v = (dx * rx + dy * ry + dz * rz) / D; if (v < -1e-4 || u + v > 1.0001) continue;
      const t = (gx * rx + gy * ry + gz * rz) / D; if (!(t > 0)) continue; const gap = Math.abs(t - 1) * L; /* the outermost of those near: between the lips the nearest jumped from lip to cap */
      if (!best || (gap < close && bg < close ? t > bt : gap < bg)) { best = true; bg = gap; bt = t; bf = f; bu = u; bv = v; }
    }
    return best && { t: bt, d: bg, p: [0, 1, 2].map(k => O[k] + bt * d[k]), m: (1 - bu - bv) * M[ST[bf]] + bu * M[ST[bf + 1]] + bv * M[ST[bf + 2]], s: (1 - bu - bv) * feature[ST[bf]] + bu * feature[ST[bf + 1]] + bv * feature[ST[bf + 2]] }; };
  const n = P.length / 3, faceW = new Float32Array(n), pit = new Float32Array(n), feat = new Float32Array(n), on = new Map(); let moved = 0; // faceW: how much each point is the face (js/texture.js)
  for (let i = 0; i < n; i++) { const c = place([P[3 * i], P[3 * i + 1], P[3 * i + 2]]); if (!c) continue; const w = c.m * smooth(2 - c.d / (0.025 * unit)); if (w < 0.01) continue; faceW[i] = w; on.set(i, c); }
  const first = new Map(on);
  // spread evenly over the face: its steep parts (the sides and underside of the nose) had few
  const nb = new Map(); for (const i of on.keys()) nb.set(i, new Set()); for (let f = 0; f < T.length; f += 3) for (let k = 0; k < 3; k++) { const a = T[f + k], b = T[f + (k + 1) % 3]; if (on.has(a) && on.has(b)) { nb.get(a).add(b); nb.get(b).add(a); } }
  for (let it = 0; it < 20; it++) { const Q = new Map(); for (const [i, c] of on) { const s = nb.get(i); if (s.size < 3) continue; const m = [0, 0, 0]; for (const j of s) for (let a = 0; a < 3; a++) m[a] += on.get(j).p[a] / s.size; const g = 0.7 * smooth(1.5 * faceW[i] - 0.25); if (g < 0.01) continue; const r = place(c.p.map((v, a) => v + g * (m[a] - v))); if (r && r.d < 0.01 * unit) Q.set(i, r); } for (const [i, r] of Q) on.set(i, r); }
  for (const [i, c] of on) feat[i] = c.s;
  // a scan holding the person's own shape (a computer's) keeps some of it: how far it stood off the face along each line, smoothed over about 2 cm
  let off = new Map(); if (snap < 0.9) { for (const [i] of on) { const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], c = first.get(i); off.set(i, dot(sub3(p, c.p), norm(sub3(p, O)))); } for (let it = 0; it < 80; it++) { const Q = new Map(); for (const [i, v] of off) { let m = v, k = 1; for (const j of nb.get(i)) { m += off.get(j); k++; } Q.set(i, m / k); } off = Q; } }
  for (const [i, c] of on) { const w = faceW[i], d = norm(sub3(c.p, O)), h = (1 - snap) * (off.get(i) ?? 0); for (let a = 0; a < 3; a++) P[3 * i + a] += w * (c.p[a] + h * d[a] - P[3 * i + a]); moved++; }
  for (let it = 0; it < 4; it++) { const g = it % 2 ? -0.42 : 0.4, Q = new Map(); for (const [i] of on) { const s = nb.get(i); if (s.size < 3) continue; Q.set(i, [0, 1, 2].map(a => { let m = 0; for (const j of s) m += P[3 * j + a]; return P[3 * i + a] + faceW[i] * g * (m / s.size - P[3 * i + a]); })); } for (const [i, q] of Q) for (let a = 0; a < 3; a++) P[3 * i + a] = q[a]; } // the steps left at the lips and nostrils
  // the nostrils: whatever is at one of their openings (the caps not an eye's nor, lowest, the mouth's), dark in js/texture.js
  { const own = K.caps.filter(c => !c.eye), at = c => c.L.reduce((q, v) => q + F.tmpl[3 * v + 1], 0) / c.L.length, mouth = own.reduce((a, c) => (!a || at(c) < at(a) ? c : a), null), in_ = [], mm = unit / 1000; for (const c of own) if (c !== mouth) for (let i = 0; i < 4 * c.L.length + 1; i++) in_.push(c.first + i);
    if (in_.length) { const near = hashPoints(X1, in_, 4 * mm); for (const [i] of on) { const d = near(P[3 * i], P[3 * i + 1], P[3 * i + 2])[1]; pit[i] = d < 3.5 * mm ? Math.min(1, (3.5 * mm - d) / (2.5 * mm)) : 0; } } }
  return { ...mesh, positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(T), moved, faceW, pit, feat };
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
  const m = new Map(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const i of idx) for (let a = 0; a < 3; a++) { const v = Math.floor(P[3 * i + a] / cell); if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  const ny = hi[1] - lo[1] + 5, nz = hi[2] - lo[2] + 5, key = (a, b, c) => ((a - lo[0] + 2) * ny + b - lo[1] + 2) * nz + c - lo[2] + 2; // 2 cells of margin: a cell looked up never shares another's number
  for (const i of idx) { const k = key(Math.floor(P[3 * i] / cell), Math.floor(P[3 * i + 1] / cell), Math.floor(P[3 * i + 2] / cell)); let l = m.get(k); if (!l) m.set(k, l = []); l.push(i); }
  return (x, y, z) => { let b = -1, bd = Infinity; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell); if (!(cx >= lo[0] - 1 && cx <= hi[0] + 1 && cy >= lo[1] - 1 && cy <= hi[1] + 1 && cz >= lo[2] - 1 && cz <= hi[2] + 1)) return [-1, Infinity]; // most of a body is nowhere near its face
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
