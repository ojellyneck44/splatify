// An automatic skeleton for a scanned standing person, from the shape alone: the body sliced by height, each slice's
// separate pieces found (two legs below the crotch, arms that hang free of the torso), joints placed on those pieces at
// a person's usual proportions, and every vertex bound to one or two bones. Positions: placed (y up, feet at y 0).
// Returns { positions (turned to face +z), joints: [{ name, parent, pos }], J (4 joint indices per vertex), W (4 weights),
// region (per vertex: the bone it mostly follows), report }.

const BONES = [
  ['hips', -1], ['spine', 0], ['chest', 1], ['neck', 2], ['head', 3],
  ['shoulder_L', 2], ['elbow_L', 5], ['wrist_L', 6], ['shoulder_R', 2], ['elbow_R', 8], ['wrist_R', 9],
  ['hip_L', 0], ['knee_L', 11], ['ankle_L', 12], ['hip_R', 0], ['knee_R', 14], ['ankle_R', 15],
];
const ID = Object.fromEntries(BONES.map(([n], i) => [n, i]));

function slices(P, H, { band, cell }) {
  // per slice: blobs of occupied (x, z) cells, connected 8-ways; each vertex learns its slice and blob
  const n = P.length / 3, NS = Math.ceil(H / band) + 1, bySlice = Array.from({ length: NS }, () => []);
  for (let i = 0; i < n; i++) bySlice[Math.min(NS - 1, Math.max(0, Math.floor(P[3 * i + 1] / band)))].push(i);
  const blobOf = new Int32Array(n).fill(-1), out = [];
  for (let s = 0; s < NS; s++) {
    const cells = new Map(), vs = bySlice[s];
    for (const i of vs) { const k = `${Math.floor(P[3 * i] / cell)},${Math.floor(P[3 * i + 2] / cell)}`; let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(i); }
    const seen = new Set(), blobs = [];
    for (const k of cells.keys()) {
      if (seen.has(k)) continue;
      const stack = [k], b = { verts: [], x: 0, z: 0, x0: Infinity, x1: -Infinity }; seen.add(k);
      while (stack.length) {
        const c = stack.pop(), [cx, cz] = c.split(',').map(Number);
        for (const i of cells.get(c)) { b.verts.push(i); b.x += P[3 * i]; b.z += P[3 * i + 2]; b.x0 = Math.min(b.x0, P[3 * i]); b.x1 = Math.max(b.x1, P[3 * i]); }
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const q = `${cx + dx},${cz + dz}`; if (cells.has(q) && !seen.has(q)) { seen.add(q); stack.push(q); } }
      }
      b.x /= b.verts.length; b.z /= b.verts.length; blobs.push(b);
    }
    blobs.sort((a, b) => b.verts.length - a.verts.length);
    blobs.forEach((b, bi) => { for (const i of b.verts) blobOf[i] = s * 1000 + bi; });
    out.push({ y: (s + 0.5) * band, blobs, total: vs.length });
  }
  return { out, blobOf };
}

export function rig(positions, colors = null) {
  let P = Float32Array.from(positions);
  const n = P.length / 3; let H = 0; for (let i = 0; i < n; i++) H = Math.max(H, P[3 * i + 1]);
  const band = 0.01 * H, cell = 0.006 * H, report = [];
  const ctr = ys => { let x = 0, z = 0, c = 0; for (let i = 0; i < n; i++) if (P[3 * i + 1] >= ys[0] && P[3 * i + 1] < ys[1]) { x += P[3 * i]; z += P[3 * i + 2]; c++; } return c ? [x / c, z / c] : [0, 0]; };
  // facing: the chest is wider than it is deep, so its thin axis (the smaller spread of its points) is front to back; the
  // toes, which stick out ahead of the ankles, say which end is the front
  const toe = ctr([0, 0.025 * H]), ank = ctr([0.06 * H, 0.09 * H]);
  let sxx = 0, szz = 0, sxz = 0, mx = 0, mz = 0, c0 = 0;
  for (let i = 0; i < n; i++) if (P[3 * i + 1] > 0.68 * H && P[3 * i + 1] < 0.76 * H) { mx += P[3 * i]; mz += P[3 * i + 2]; c0++; }
  mx /= c0 || 1; mz /= c0 || 1;
  for (let i = 0; i < n; i++) if (P[3 * i + 1] > 0.68 * H && P[3 * i + 1] < 0.76 * H) { const dx = P[3 * i] - mx, dz = P[3 * i + 2] - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz); let fx = -Math.sin(th), fz = Math.cos(th); // the thin axis, at right angles to the wide one
  // which end is the front: the face (skin, lighter than the hair at the back of the head) when the colours say so
  // clearly, else the toes. Thomas's feet pointed the wrong way in the mesh (2026-12-04).
  let faceVote = 0;
  if (colors) {
    let hx = 0, hz = 0, hc = 0; for (let i = 0; i < n; i++) if (P[3 * i + 1] > 0.88 * H && P[3 * i + 1] < 0.95 * H) { hx += P[3 * i]; hz += P[3 * i + 2]; hc++; }
    hx /= hc || 1; hz /= hc || 1; let lf = 0, nf = 0, lb = 0, nb = 0;
    for (let i = 0; i < n; i++) { if (P[3 * i + 1] <= 0.86 * H || P[3 * i + 1] >= 0.93 * H) continue; const d = (P[3 * i] - hx) * fx + (P[3 * i + 2] - hz) * fz, l = colors[3 * i] + colors[3 * i + 1] + colors[3 * i + 2]; if (d > 0) { lf += l; nf++; } else { lb += l; nb++; } }
    const diff = lf / (nf || 1) - lb / (nb || 1); if (Math.abs(diff) > 0.15) faceVote = Math.sign(diff); report.push(`face side ${diff > 0 ? 'ahead' : 'behind'} (brightness gap ${diff.toFixed(2)})`);
  }
  const toeVote = Math.sign(fx * (toe[0] - ank[0]) + fz * (toe[1] - ank[1]));
  if ((faceVote || toeVote) < 0) { fx = -fx; fz = -fz; }
  const turn = Math.atan2(fx, fz);
  { const ang = turn, c = Math.cos(-ang), s = Math.sin(-ang); for (let i = 0; i < n; i++) { const x = P[3 * i], z = P[3 * i + 2]; P[3 * i] = c * x + s * z; P[3 * i + 2] = -s * x + c * z; } report.push(`turned ${(ang * 180 / Math.PI).toFixed(0)}° to face +z (chest, toes)`); }
  let cx = 0, cz = 0; { const m = ctr([0.3 * H, 0.7 * H]); cx = m[0]; cz = m[1]; } // the body's middle
  const { out: S, blobOf } = slices(P, H, { band, cell });
  const sliceAt = y => S[Math.min(S.length - 1, Math.max(0, Math.floor(y / band)))];
  // legs: two big pieces side by side; the crotch is the first height (going up) where they have joined
  // the highest height (below 0.6 of it) where two big pieces stand side by side: legs can touch lower down (baggy jeans
  // met at Gabe's knees and the crotch came out at 0.29)
  let crotch = 0.47 * H, found = false;
  const twoLegs = y => { const sl = sliceAt(y), [a, b] = sl.blobs; return b && b.verts.length > 0.2 * sl.total && a.verts.length > 0.2 * sl.total && Math.sign(a.x - cx) !== Math.sign(b.x - cx); };
  for (let y = 0.6 * H; y > 0.2 * H; y -= band) if (twoLegs(y) && twoLegs(y - band) && twoLegs(y - 2 * band)) { crotch = y + band; found = true; break; }
  if (!found) report.push('legs never stand apart: crotch placed by proportion');
  // A standing person, or nothing: splatify scans objects too, and a skeleton forced onto a shoe or a chair is nonsense.
  // A person stands at least about twice as tall as wide, has legs that stand apart somewhere below the middle, and a
  // head whose front (the face) differs from its back.
  { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < n; i++) { x0 = Math.min(x0, P[3 * i]); x1 = Math.max(x1, P[3 * i]); z0 = Math.min(z0, P[3 * i + 2]); z1 = Math.max(z1, P[3 * i + 2]); }
    const tall = H / Math.max(x1 - x0, z1 - z0), why = [];
    if (tall < 1.8) why.push(`only ${tall.toFixed(1)} times as tall as it is wide`);
    if (!found) why.push('no legs standing apart');
    if (colors && !faceVote) why.push('no face found');
    if (why.length >= 2 || tall < 1.3) { const e = new Error("This doesn't look like a person standing up, and posable figures are made of people. The other 3D model formats work for anything."); e.notPerson = why; throw e; } }
  if (crotch < 0.42 * H) { report.push(`legs touch from ${(crotch / H).toFixed(2)} up: crotch taken as 0.42 of the height`); crotch = 0.42 * H; }
  report.push(`crotch at ${(crotch / H).toFixed(2)} of the height`);
  const legAt = (y, side) => { const sl = sliceAt(Math.min(y, crotch - band)), bs = sl.blobs.slice(0, 2).filter(b => Math.sign(b.x - cx) === side); return bs[0] ? [bs[0].x, y, bs[0].z] : [cx + side * 0.05 * H, y, cz]; };
  // arms: pieces beside the torso between the crotch and the shoulders, tracked down from the armpit
  const arm = { 1: [], [-1]: [] };
  for (let y = crotch - 0.12 * H; y < 0.8 * H; y += band) {
    const sl = sliceAt(y), torso = sl.blobs[0]; if (!torso) continue;
    const skip = y < crotch ? 2 : 1, mid = y < crotch ? { x: cx } : torso; // below the crotch the two biggest pieces are legs
    for (const b of sl.blobs.slice(skip)) {
      if (b.verts.length < 0.02 * sl.total) continue;
      const side = Math.sign(b.x - mid.x); if (Math.abs(b.x - mid.x) < 0.06 * H) continue;
      arm[side].push({ y, x: b.x, z: b.z, id: blobOf[b.verts[0]] });
    }
  }
  const joints = [];
  const tor = y => { const sl = sliceAt(y); const t = sl.blobs[0]; return t ? [t.x, y, t.z] : [cx, y, cz]; };
  const set = (name, pos) => { joints[ID[name]] = { name, parent: BONES[ID[name]][1], pos }; };
  set('hips', tor(crotch + 0.04 * H)); set('spine', tor(0.62 * H)); set('chest', tor(0.72 * H)); set('neck', tor(0.84 * H)); set('head', tor(0.875 * H));
  for (const [side, L] of [[1, 'L'], [-1, 'R']]) {
    // the figure faces +z, so its left is +x
    { const lg = legAt(crotch - 0.03 * H, side); set(`hip_${L}`, [cx + side * Math.max(0.05 * H, Math.abs(lg[0] - cx)) * 0.8, crotch + 0.05 * H, lg[2]]); }
    // (the hip joint sits in the pelvis, a little above the crotch)
    set(`knee_${L}`, legAt(0.285 * H, side)); set(`ankle_${L}`, legAt(0.05 * H, side));
    // the shoulder sits in from the widest point of the shoulders; the elbow and wrist follow the forearm where it
    // hangs free of the body, otherwise they hang straight down
    const tr = arm[side].sort((p, q) => q.y - p.y), sh = 0.815 * H, sl = sliceAt(0.79 * H), t0 = sl.blobs[0];
    const outer = t0 ? (side > 0 ? t0.x1 : t0.x0) : cx + side * 0.13 * H, shX = outer - side * 0.035 * H, shZ = t0 ? t0.z : cz;
    const near = y => { let best = null; for (const p of tr) if (!best || Math.abs(p.y - y) < Math.abs(best.y - y)) best = p; return best && Math.abs(best.y - y) < 0.05 * H ? best : null; };
    const e = near(sh - 0.19 * H), w = near(sh - 0.34 * H);
    set(`shoulder_${L}`, [shX, sh, shZ]);
    set(`elbow_${L}`, e ? [e.x, sh - 0.19 * H, e.z] : [shX + side * 0.01 * H, sh - 0.19 * H, shZ]);
    set(`wrist_${L}`, w ? [w.x, sh - 0.34 * H, w.z] : [joints[ID[`elbow_${L}`]].pos[0], sh - 0.34 * H, joints[ID[`elbow_${L}`]].pos[2]]);
    report.push(`${L} arm: ${tr.length ? `hangs free from ${(tr[tr.length - 1].y / H).toFixed(2)} to ${(tr[0].y / H).toFixed(2)} of the height` : 'never free of the body'}${e && w ? '' : ', elbow or wrist placed by proportion'}`);
  }
  // binding: each vertex to its body part, then to the bone at its height within that part, blended near joints
  const J = new Uint16Array(4 * n), W = new Float32Array(4 * n), region = new Uint8Array(n);
  const armBlob = new Map(); for (const side of [1, -1]) for (const p of arm[side]) armBlob.set(p.id, side);
  const blend = 0.03 * H, ss = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  const chainAt = (y, chain) => { // chain: [[bone, yTop of its span]...] from top down; returns [b0, b1, w1]
    for (let k = 0; k < chain.length - 1; k++) {
      const [bA] = chain[k], [bB, yB] = chain[k + 1];
      if (y > yB + blend) return [bA, bA, 0];
      if (y > yB - blend) return [bB, bA, ss((y - (yB - blend)) / (2 * blend))];
    }
    const last = chain[chain.length - 1][0]; return [last, last, 0];
  };
  const upChain = (y, chain) => { // chain top-down, each bone covering from its own joint up to the one above
    for (let k = 0; k < chain.length; k++) {
      const [b, yj] = chain[k], below = chain[k + 1]?.[0];
      if (y > yj + blend || !below) return y > yj - blend || !below ? [b, b, 0] : [below, below, 0];
      if (y > yj - blend) return [below, b, ss((y - (yj - blend)) / (2 * blend))];
    }
  };
  const jy = name => joints[ID[name]].pos[1];
  // an arm that never hangs free of the body (folded, or pressed to the side) stays part of the torso: cut out by its
  // line alone, posing it peeled a thin shell of sleeve off the chest (Thomas, 2026-12-04)
  // Free only when clear of the body for at least 0.15 of the height (about a forearm): Gabe's arm was clear for 0.12
  // and Nick's for 0.04, cut along a seam welded to the side, and posed as a stretched slab with its elbow left on
  // the torso (the user, 2026-12-05)
  const span = sd => (arm[sd].length >= 4 ? arm[sd][0].y - arm[sd][arm[sd].length - 1].y : 0);
  const free = { 1: span(1) >= 0.15 * H, [-1]: span(-1) >= 0.15 * H }, fixed = [];
  for (const [sd, L] of [[1, 'L'], [-1, 'R']]) if (!free[sd]) { fixed.push(`shoulder_${L}`, `elbow_${L}`, `wrist_${L}`); report.push(`${L} arm stays fixed to the body`); }
  const armLine = {}; for (const [sd, L] of [[1, 'L'], [-1, 'R']]) { const sh = joints[ID[`shoulder_${L}`]].pos, el = joints[ID[`elbow_${L}`]].pos, wr = joints[ID[`wrist_${L}`]].pos; armLine[sd] = [sh, el, wr, wr.map((v, q) => v + 0.55 * (v - el[q]))]; }
  for (let i = 0; i < n; i++) {
    const x = P[3 * i], y = P[3 * i + 1]; let r;
    let side = armBlob.get(blobOf[i]); if (side != null && !free[side]) side = null;
    if (side == null) for (const sd of [1, -1].filter(q => free[q])) { // near its arm's line, and on the outside of it rather than inside the body
      const L = sd > 0 ? 'L' : 'R', line = armLine[sd]; if (y > line[0][1] + 0.03 * H || y < line[3][1] - 0.02 * H) continue;
      let d = Infinity, lx = line[0][0];
      for (let k = 0; k < 3; k++) { const A = line[k], B = line[k + 1], ab = [0, 1, 2].map(q => B[q] - A[q]), ap = [0, 1, 2].map(q => P[3 * i + q] - A[q]), l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2, tt = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2)), dd = Math.hypot(ap[0] - tt * ab[0], ap[1] - tt * ab[1], ap[2] - tt * ab[2]); if (dd < d) { d = dd; lx = A[0] + tt * ab[0]; } }
      const r = y > line[1][1] ? 0.05 * H : 0.04 * H;
      if (d < r && sd * (x - cx) >= sd * (lx - cx) - 0.6 * r) { side = sd; break; }
    }
    if (side != null) { const L = side > 0 ? 'L' : 'R'; r = chainAt(y, [[`shoulder_${L}`, jy(`shoulder_${L}`)], [`elbow_${L}`, jy(`elbow_${L}`)], [`wrist_${L}`, jy(`wrist_${L}`)]]); }
    else if (y < crotch - band) { const L = x - cx > 0 ? 'L' : 'R'; r = chainAt(y, [[`hip_${L}`, jy(`hip_${L}`)], [`knee_${L}`, jy(`knee_${L}`)], [`ankle_${L}`, jy(`ankle_${L}`)]]); }
    else {
      // the shoulder cap: beside the chest above the armpit follows the upper arm
      const L = x - cx > 0 ? 'L' : 'R', sh = joints[ID[`shoulder_${L}`]].pos;
      if (free[x - cx > 0 ? 1 : -1] && y > 0.7 * H && y < sh[1] + 0.04 * H && Math.abs(x - cx) > Math.abs(sh[0] - cx) - 0.03 * H) { const t = ss((Math.abs(x - cx) - (Math.abs(sh[0] - cx) - 0.03 * H)) / (0.05 * H)); r = ['chest', `shoulder_${L}`, t]; }
      else r = upChain(y, [['head', jy('head')], ['neck', jy('neck')], ['chest', jy('chest')], ['spine', jy('spine')], ['hips', jy('hips')]]);
    }
    const [a, b, wb] = r, ia = typeof a === 'string' ? ID[a] : a, ib = typeof b === 'string' ? ID[b] : b;
    J[4 * i] = ia; J[4 * i + 1] = ib; W[4 * i] = 1 - wb; W[4 * i + 1] = wb; if (ia === ib) { W[4 * i] = 1; W[4 * i + 1] = 0; }
    region[i] = wb > 0.5 ? ib : ia;
  }
  // how many people: big pieces standing side by side at shin and knee height (one person: two legs, or one where they
  // touch); three or more there is a group, which one skeleton can't pose
  const legPieces = Math.max(...[0.12, 0.2, 0.28].map(f => sliceAt(f * H).blobs.filter(b => b.verts.length > 0.12 * sliceAt(f * H).total).length));
  return { legs: found, legPieces, positions: P, turn, armSpan: { L: span(1) / H, R: span(-1) / H }, joints, J, W, region, report, H, fixed, bones: BONES.map(b => b[0]) };
}
