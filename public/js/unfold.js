// Folded arms unfolded, with the fitted body model (bodyfit.js) fitted with its arms folded too: the scan's arms are
// the part of it nearest the model's folded arms (nearer them than its torso), and come off the scan; the model's arms
// go back on hanging at the sides, coloured from the sleeve each point sat against when folded, in three pieces (upper
// arm, forearm, hand) with their cut ends closed. P, colors: the scan (rig frame), M: the body model, fit: its fit.

import { posedModel } from './bodyfit.js?v=1';

function nearest(P, idx, cell) { // nearest of the points `idx` in P: (x, y, z) -> [index, distance]
  const m = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (const i of idx) { const k = key(P[3 * i], P[3 * i + 1], P[3 * i + 2]); let a = m.get(k); if (!a) m.set(k, a = []); a.push(i); }
  return (x, y, z) => { let b = -1, bd = Infinity; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const a = m.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!a) continue; for (const i of a) { const d = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (d < bd) { bd = d; b = i; } } } return [b, Math.sqrt(bd)]; };
}

// the open edges of a surface closed: each loop fanned to its middle (extra vertices appended)
function capped(pos, col, idx) {
  const half = new Map(); for (let f = 0; f < idx.length / 3; f++) for (let k = 0; k < 3; k++) { const a = idx[3 * f + k], b = idx[3 * f + (k + 1) % 3]; half.set(`${a},${b}`, [a, b]); }
  const next = new Map(); for (const [a, b] of half.values()) if (!half.has(`${b},${a}`)) next.set(a, b);
  const seen = new Set(), P = [...pos], C = [...col], I = [...idx];
  for (const s of next.keys()) {
    if (seen.has(s)) continue; const loop = []; let v = s; while (v != null && !seen.has(v)) { seen.add(v); loop.push(v); v = next.get(v); }
    if (loop.length < 3) continue; const mi = P.length / 3;
    for (let a = 0; a < 3; a++) { P.push(loop.reduce((t, q) => t + pos[3 * q + a], 0) / loop.length); C.push(loop.reduce((t, q) => t + col[3 * q + a], 0) / loop.length); }
    for (let k = 0; k < loop.length; k++) I.push(loop[(k + 1) % loop.length], loop[k], mi);
  }
  return { positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(I) };
}

// how far from the model's arm a scan point may be and still be the arm (it must also be nearer the arm than the torso):
// 0.04 of the height left the outside of Gabe's baggy sleeve stuck to his side (2026-12-05)
const REACH = 0.07;

export function unfoldArms(P, colors, M, fit, sides, H) {
  const n = P.length / 3, removed = new Uint8Array(n), pieces = [], joints = {}, report = [];
  const dom = v => { let b = M.J[4 * v], w = M.W[4 * v]; for (let k = 1; k < 4; k++) if (M.W[4 * v + k] > w) { w = M.W[4 * v + k]; b = M.J[4 * v + k]; } return M.bones[b]; };
  const boneOf = Array.from({ length: M.N }, (_, v) => dom(v)), F = fit.positions; // the fitted (folded) model
  const isArm = (v, L) => /^(shoulder|elbow|wrist)_/.test(boneOf[v]) && boneOf[v].endsWith(`_${L}`);
  // hanging: the same body, arms straight down at the sides
  const hang = { ...fit.pose, shoulder_L: [0, 0, -48], shoulder_R: [0, 0, 48], elbow_L: [0, 0, 0], elbow_R: [0, 0, 0] };
  const hung = posedModel(M, fit.rest, hang, fit.place);
  const torsoIdx = [...Array(M.N).keys()].filter(v => !/^(shoulder|elbow|wrist)_/.test(boneOf[v])), nearTorso = nearest(F, torsoIdx, REACH * H);
  for (const L of sides) {
    const armIdx = [...Array(M.N).keys()].filter(v => isArm(v, L)), nearArm = nearest(F, armIdx, REACH * H);
    let cut = 0;
    for (let i = 0; i < n; i++) {
      const [, da] = nearArm(P[3 * i], P[3 * i + 1], P[3 * i + 2]); if (da > REACH * H) continue;
      const [, dt] = nearTorso(P[3 * i], P[3 * i + 1], P[3 * i + 2]); if (da < dt) { removed[i] = 1; cut++; }
    }
    // each model arm point's colour: the scan point nearest it while folded (the sleeve, the hand)
    const scanNear = nearest(P, [...Array(n).keys()].filter(i => removed[i]), 0.04 * H);
    const colourOf = v => { const [i] = scanNear(F[3 * v], F[3 * v + 1], F[3 * v + 2]); return i < 0 ? [0.5, 0.5, 0.5] : [colors[3 * i], colors[3 * i + 1], colors[3 * i + 2]]; };
    for (const part of ['shoulder', 'elbow', 'wrist']) {
      const bone = `${part}_${L}`, tri = [];
      for (let f = 0; f < M.T.length / 3; f++) { const [a, b, c] = [M.T[3 * f], M.T[3 * f + 1], M.T[3 * f + 2]]; if (isArm(a, L) && isArm(b, L) && isArm(c, L) && boneOf[a] === bone) tri.push(a, b, c); }
      if (!tri.length) continue;
      const map = new Map(), pos = [], col = [], idx = [];
      for (const v of tri) { if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(hung.positions[3 * v], hung.positions[3 * v + 1], hung.positions[3 * v + 2]); col.push(...colourOf(v)); } idx.push(map.get(v)); }
      pieces.push({ bone, ...capped(pos, col, idx) });
    }
    for (const j of ['shoulder', 'elbow', 'wrist']) joints[`${j}_${L}`] = hung.joints[M.bones.indexOf(`${j}_${L}`)];
    report.push(`${L} arm unfolded: ${cut} scan points of the folded arm taken off, the body model's arm hung at the side`);
  }
  return { removed, pieces, joints, report };
}
