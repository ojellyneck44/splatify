// Arms the scan only half saw, completed: an arm that hangs at the side but touches the body (its inner side never
// filmed, merged with the torso) is rebuilt as a whole rounded arm from what was seen of it: its path and thickness from
// its outer side, its colours from the nearest seen surface. The merged shell is taken off the torso (the cut is capped
// with the part writer's caps), and the new arm comes in three pieces (upper arm, forearm, hand) that pose cleanly.
// P: rigged positions (y up, facing +z), colors: rgb per vertex (0..1), R: rig.js result. Returns { pieces: [{ bone,
// positions, colors, indices }], removed (Uint8Array per vertex), report }.

export function completeArms(P, colors, R) {
  const n = P.length / 3, H = R.H, J = Object.fromEntries(R.joints.map(j => [j.name, j.pos])), report = [], pieces = [], removed = new Uint8Array(n), joints = {}, done = [];
  const cx = J.hips[0];
  // skin: the face's colour (front of the head)
  const face = []; for (let i = 0; i < n; i++) { const y = P[3 * i + 1]; if (y > 0.86 * H && y < 0.92 * H && P[3 * i + 2] > J.head[2]) face.push(i); }
  const skin = [0, 1, 2].map(k => { const a = face.map(i => colors[3 * i + k]).sort((p, q) => p - q); return a[a.length >> 1] ?? 0.6; });
  for (const [side, L] of [[1, 'L'], [-1, 'R']]) {
    // a hanging arm shows its hand (skin) beside the hips
    let hand = 0; for (let i = 0; i < n; i++) { const y = P[3 * i + 1]; if (y < 0.38 * H || y > 0.52 * H || side * (P[3 * i] - J[`hip_${L}`][0]) < 0.06 * H) continue; if (Math.hypot(colors[3 * i] - skin[0], colors[3 * i + 1] - skin[1], colors[3 * i + 2] - skin[2]) < 0.15) hand++; }
    if (hand < 95) { report.push(`${L} arm: no hand beside the hips (${hand}), left as it is`); continue; }
    // the arm's path and thickness, every 2 cm, from its outer side: the outermost points near the arm's line, and how
    // deep (front to back) they reach
    const sh = J[`shoulder_${L}`], step = 0.012 * H, path = [];
    for (let y = sh[1]; y > 0.36 * H; y -= step) {
      let ox = -Infinity, z0 = Infinity, z1 = -Infinity, cnt = 0;
      for (let i = 0; i < n; i++) {
        const py = P[3 * i + 1]; if (Math.abs(py - y) > step) continue;
        const sx = side * (P[3 * i] - cx); if (sx < side * (sh[0] - cx) - 0.07 * H) continue;
        // below the waist only the hand (skin) counts: baggy jeans reach out past Gabe's hands, and the arm followed them
        if (y < J.hips[1] + 0.02 * H && Math.hypot(colors[3 * i] - skin[0], colors[3 * i + 1] - skin[1], colors[3 * i + 2] - skin[2]) > 0.18) continue;
        cnt++; if (sx > ox) ox = sx; z0 = Math.min(z0, P[3 * i + 2]); z1 = Math.max(z1, P[3 * i + 2]);
      }
      if (cnt < 8) break; // the hand's end
      const r = Math.min(0.034 * H, Math.max(0.016 * H, (z1 - z0) / 2));
      path.push({ y, x: cx + side * (ox - r), z: (z0 + z1) / 2, r });
    }
    if (path.length < 12) { report.push(`${L} arm: too little of it seen (${path.length} slices)`); continue; }
    // smoothed, so the tube runs straight between joints rather than following every bump
    const sm = path.map((p, k) => { const nb = path.slice(Math.max(0, k - 3), k + 4); return { y: p.y, x: nb.reduce((s, q) => s + q.x, 0) / nb.length, z: nb.reduce((s, q) => s + q.z, 0) / nb.length, r: nb.reduce((s, q) => s + q.r, 0) / nb.length }; });
    // take the old shell off: everything inside the new arm (a little larger), on the outer side of its middle
    for (let i = 0; i < n; i++) {
      const y = P[3 * i + 1]; if (y > sh[1] + 0.01 * H || y < sm.at(-1).y - step) continue;
      let best = null; for (const p of sm) if (!best || Math.abs(p.y - y) < Math.abs(best.y - y)) best = p;
      const d = Math.hypot(P[3 * i] - best.x, P[3 * i + 2] - best.z); if (d < best.r * 1.25 && side * (P[3 * i] - best.x) > -best.r * 0.6) removed[i] = 1;
    }
    // the colour of each ring point: the nearest seen vertex that was removed (the arm's own surface)
    // (only its outer half: the inner half, where it met the body, is the shirt's side; Gabe's forearm came out white and
    // his hand the colour of his jeans)
    const pathAt = y => sm.reduce((b, p) => (Math.abs(p.y - y) < Math.abs(b.y - y) ? p : b));
    const own = []; for (let i = 0; i < n; i++) if (removed[i] && side * (P[3 * i] - pathAt(P[3 * i + 1]).x) > 0) own.push(i);
    const colourAt = (x, y, z) => { let b = -1, bd = Infinity; for (const i of own) { const d = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (d < bd) { bd = d; b = i; } } return b < 0 ? skin : [colors[3 * b], colors[3 * b + 1], colors[3 * b + 2]]; };
    // three closed tubes, split at the elbow and the wrist, each with rounded ends
    const el = J[`elbow_${L}`][1], wr = J[`wrist_${L}`][1], SEG = 16;
    const segs = [[`shoulder_${L}`, sm.filter(p => p.y >= el - step)], [`elbow_${L}`, sm.filter(p => p.y <= el + step && p.y >= wr - step)], [`wrist_${L}`, sm.filter(p => p.y <= wr + step)]];
    for (const [bone, ring] of segs) {
      if (ring.length < 2) continue;
      const pos = [], col = [], idx = [];
      const addRing = (c, r, y) => { const base = pos.length / 3; for (let k = 0; k < SEG; k++) { const a = 2 * Math.PI * k / SEG, x = c.x + r * Math.cos(a), z = c.z + r * Math.sin(a); pos.push(x, y, z); col.push(...colourAt(x + side * 0.002, y, z)); } return base; };
      const rings = [], first = ring[0], last = ring.at(-1);
      // domes: three shrinking rings above the first and below the last
      for (const t of [0.4, 0.75, 0.93]) rings.push(addRing(first, first.r * Math.sqrt(1 - t * t), first.y + first.r * t * 0.9));
      rings.reverse();
      for (const p of ring) rings.push(addRing(p, p.r, p.y));
      for (const t of [0.4, 0.75, 0.93]) rings.push(addRing(last, last.r * Math.sqrt(1 - t * t), last.y - last.r * t * 0.9));
      for (let k = 0; k + 1 < rings.length; k++) for (let s = 0; s < SEG; s++) { const a = rings[k] + s, b = rings[k] + (s + 1) % SEG, c = rings[k + 1] + s, d = rings[k + 1] + (s + 1) % SEG; idx.push(a, b, c, b, d, c); }
      const top = pos.length / 3; pos.push(first.x, first.y + first.r * 0.95, first.z); col.push(...colourAt(first.x, first.y + first.r, first.z));
      const bot = pos.length / 3; pos.push(last.x, last.y - last.r * 0.95, last.z); col.push(...colourAt(last.x, last.y - last.r, last.z));
      for (let s = 0; s < SEG; s++) { idx.push(rings[0] + (s + 1) % SEG, rings[0] + s, top); idx.push(rings.at(-1) + s, rings.at(-1) + (s + 1) % SEG, bot); }
      pieces.push({ bone, positions: Float32Array.from(pos), colors: Float32Array.from(col), indices: Uint32Array.from(idx) });
    }
    const at = y => sm.reduce((b, p) => (Math.abs(p.y - y) < Math.abs(b.y - y) ? p : b));
    for (const j of ['shoulder', 'elbow', 'wrist']) { const y = J[`${j}_${L}`][1], p = at(y); joints[`${j}_${L}`] = [p.x, y, p.z]; }
    done.push(L);
    report.push(`${L} arm rebuilt whole from its outer side (hand ${hand}, ${sm.length} slices, ${pieces.length} pieces so far)`);
  }
  return { pieces, removed, report, skin, joints, done };
}
