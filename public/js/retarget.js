// Mixamo animations on a scanned person's skeleton (js/rig.js joints), for the Pose page (2026-12-07). An animation is
// baked offline from its FBX (public/anims/*.json: { title, fps, frames, joints: Mixamo bone names, data: their world
// positions per frame, cm }). Each of our bones is turned to point where its Mixamo bone points in that frame; the hips
// and the chest also follow which way the body faces (the line through the hips, the shoulders), so turns and twists
// come through. Arms and legs take Mixamo's directions, not its rotations: a scan stands in its own pose (arms down and
// out), not Mixamo's T-pose. The torso, neck, head and feet take how far Mixamo's bone has moved from Mixamo's own rest
// pose (clip.rest): its head bone leans 19° forward even standing straight, and aimed like an arm it tipped the scan's
// head back and stretched its neck (2026-12-07).
// Both face +z with their left at +x and y up.

// our bone -> [Mixamo from, Mixamo to] (where the bone points)
const AIM = {
  spine: ['Spine', 'Spine2'], neck: ['Neck', 'Head'], head: ['Head', 'HeadTop_End'],
  shoulder_L: ['LeftArm', 'LeftForeArm'], elbow_L: ['LeftForeArm', 'LeftHand'], wrist_L: ['LeftHand', 'LeftHandMiddle1'],
  shoulder_R: ['RightArm', 'RightForeArm'], elbow_R: ['RightForeArm', 'RightHand'], wrist_R: ['RightHand', 'RightHandMiddle1'],
  hip_L: ['LeftUpLeg', 'LeftLeg'], knee_L: ['LeftLeg', 'LeftFoot'], ankle_L: ['LeftFoot', 'LeftToeBase'],
  hip_R: ['RightUpLeg', 'RightLeg'], knee_R: ['RightLeg', 'RightFoot'], ankle_R: ['RightFoot', 'RightToeBase'],
};
// bones that follow a whole frame: up and the body's left-right line
const REL = new Set(['spine', 'neck', 'head', 'ankle_L', 'ankle_R']);
const FRAME = { hips: [['Hips', 'Neck'], ['RightUpLeg', 'LeftUpLeg']], chest: [['Spine2', 'Neck'], ['RightArm', 'LeftArm']] };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// the turn taking direction a to direction b, shortest way (3x3 row-major)
function swing(a, b) {
  const v = cross(a, b), c = dot(a, b);
  if (c < -0.9999) { const ax = unit(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [2 * ax[0] * ax[0] - 1, 2 * ax[0] * ax[1], 2 * ax[0] * ax[2], 2 * ax[1] * ax[0], 2 * ax[1] * ax[1] - 1, 2 * ax[1] * ax[2], 2 * ax[2] * ax[0], 2 * ax[2] * ax[1], 2 * ax[2] * ax[2] - 1]; }
  const k = 1 / (1 + c), [x, y, z] = v;
  return [1 - k * (y * y + z * z), k * x * y - z, k * x * z + y, k * x * y + z, 1 - k * (x * x + z * z), k * y * z - x, k * x * z - y, k * y * z + x, 1 - k * (x * x + y * y)];
}
// an orthonormal frame (columns: side, up, forward) from up and a left-right line
const basis = (up, side) => { const y = unit(up), x = unit(sub(side, y.map(v => v * dot(side, y)))), z = cross(x, y); return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; };
const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]));
const mulT = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[3 * i] * b[3 * j] + a[3 * i + 1] * b[3 * j + 1] + a[3 * i + 2] * b[3 * j + 2])); // a · bᵀ

// joints: [{ name, parent, pos }] (y up, facing +z). Returns { fps, frames, W (9 per joint per frame: each bone's turn in
// the world), T (3 per frame: the hips' move, in the scan's units) }.
export function retarget(joints, clip) {
  const nj = joints.length, J = Object.fromEntries(joints.map(j => [j.name, j.pos])), at = n => joints.findIndex(j => j.name === n);
  const mi = Object.fromEntries(clip.joints.map((n, i) => [n, i])), nm = clip.joints.length;
  const P = (f, n) => { const o = 3 * (f * nm + mi[n]); return [clip.data[o], clip.data[o + 1], clip.data[o + 2]]; };
  const Q = n => { const r = clip.rest || clip.data, o = 3 * mi[n]; return [r[o], r[o + 1], r[o + 2]]; }; // the rest pose (or the first frame)
  // where each of our bones points in the scan (an end bone: the hand on along the forearm, the foot forward and down,
  // the head straight up)
  const childOf = { spine: 'chest', neck: 'head', shoulder_L: 'elbow_L', elbow_L: 'wrist_L', shoulder_R: 'elbow_R', elbow_R: 'wrist_R', hip_L: 'knee_L', knee_L: 'ankle_L', hip_R: 'knee_R', knee_R: 'ankle_R' };
  const rest = {};
  for (const b of Object.keys(AIM)) if (J[b]) rest[b] = childOf[b] ? unit(sub(J[childOf[b]], J[b])) : b === 'head' ? [0, 1, 0] : b.startsWith('ankle') ? unit([0, -0.55, 0.85]) : unit(sub(J[b], J[b.replace('wrist', 'elbow')]));
  // the hips' move: scaled by hip height, and the clip's drift from start to end taken out so it loops in place (the
  // run moves 1.1 m forward over its loop)
  const s = J.hips[1] / P(0, 'Hips')[1], h0 = P(0, 'Hips'), hn = P(clip.frames - 1, 'Hips'), F = clip.frames;
  const W = new Float32Array(9 * nj * F), T = new Float32Array(3 * F);
  for (let f = 0; f < F; f++) {
    const hp = P(f, 'Hips'), k = F > 1 ? f / (F - 1) : 0;
    for (const a of [0, 2]) T[3 * f + a] = s * (hp[a] - h0[a] - k * (hn[a] - h0[a]));
    T[3 * f + 1] = s * (hp[1] - h0[1]);
    joints.forEach((j, i) => {
      let m;
      if (FRAME[j.name]) { const [[u0, u1], [s0, s1]] = FRAME[j.name]; m = mulT(basis(sub(P(f, u1), P(f, u0)), sub(P(f, s1), P(f, s0))), basis(sub(Q(u1), Q(u0)), sub(Q(s1), Q(s0)))); }
      else if (AIM[j.name] && rest[j.name]) {
        const [a, b] = AIM[j.name], to = unit(sub(P(f, b), P(f, a)));
        if (REL.has(j.name)) m = swing(unit(sub(Q(b), Q(a))), to);
        else {
          // turned from where its parent has carried it, the shortest way: a forearm only bends at the elbow, never
          // wrings round its own length. Aimed on its own, each bone took any twist, which wrung the skin at elbows
          // and knees and flipped hands to face backwards (the user, 2026-12-07)
          const pw = W.subarray(9 * (f * nj + j.parent), 9 * (f * nj + j.parent) + 9), r = rest[j.name], carried = [0, 1, 2].map(k => pw[3 * k] * r[0] + pw[3 * k + 1] * r[1] + pw[3 * k + 2] * r[2]);
          m = mul(swing(carried, to), pw);
        }
      }
      else m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      W.set(m, 9 * (f * nj + i));
    });
  }
  return { fps: clip.fps, frames: F, W, T, title: clip.title };
}

// One frame's places: each joint's world turn (Wf, 9 per joint) and place (G), chained from the hips (moved by t).
export function chain(joints, Wf, t = [0, 0, 0]) {
  const G = [];
  joints.forEach((j, i) => {
    if (j.parent < 0) { G[i] = [j.pos[0] + t[0], j.pos[1] + t[1], j.pos[2] + t[2]]; return; }
    const p = j.parent, r = Wf.subarray ? Wf.subarray(9 * p, 9 * p + 9) : Wf.slice(9 * p, 9 * p + 9), d = sub(j.pos, joints[p].pos);
    G[i] = [0, 1, 2].map(a => r[3 * a] * d[0] + r[3 * a + 1] * d[1] + r[3 * a + 2] * d[2] + G[p][a]);
  });
  return G;
}

// Each joint's turn relative to its parent (for a .glb's nodes): Lᵢ = Wₚᵀ · Wᵢ
export function localTurns(joints, Wf) {
  const out = new Float32Array(9 * joints.length);
  joints.forEach((j, i) => {
    const w = Array.from(Wf.slice(9 * i, 9 * i + 9));
    if (j.parent < 0) { out.set(w, 9 * i); return; }
    const p = Array.from(Wf.slice(9 * j.parent, 9 * j.parent + 9));
    out.set([0, 1, 2].flatMap(r => [0, 1, 2].map(c => p[r] * w[c] + p[3 + r] * w[3 + c] + p[6 + r] * w[6 + c])), 9 * i);
  });
  return out;
}
