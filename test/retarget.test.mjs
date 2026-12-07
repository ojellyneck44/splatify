// Retargeting (js/retarget.js): on a skeleton built from the Mixamo figure's own rest pose, hands and feet follow the
// clip's own hands and feet, frame by frame (relative to the hips, as the drift is taken out of the move).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { retarget, chain, localTurns } from '../public/js/retarget.js';
import { quat3 } from '../public/js/figure.js';

const OURS = [['hips', -1, 'Hips'], ['spine', 0, 'Spine1'], ['chest', 1, 'Spine2'], ['neck', 2, 'Neck'], ['head', 3, 'Head'],
  ['shoulder_L', 2, 'LeftArm'], ['elbow_L', 5, 'LeftForeArm'], ['wrist_L', 6, 'LeftHand'], ['shoulder_R', 2, 'RightArm'], ['elbow_R', 8, 'RightForeArm'], ['wrist_R', 9, 'RightHand'],
  ['hip_L', 0, 'LeftUpLeg'], ['knee_L', 11, 'LeftLeg'], ['ankle_L', 12, 'LeftFoot'], ['hip_R', 0, 'RightUpLeg'], ['knee_R', 14, 'RightLeg'], ['ankle_R', 15, 'RightFoot']];

for (const file of readdirSync(new URL('../public/anims/', import.meta.url)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))) test(`${file}: hands and feet land where the clip's do`, () => {
  const clip = JSON.parse(readFileSync(new URL(`../public/anims/${file}.json`, import.meta.url)));
  const at = (f, n) => { const i = clip.joints.indexOf(n), o = 3 * (f * clip.joints.length + i); return clip.data.slice(o, o + 3); };
  const rest = n => { const o = 3 * clip.joints.indexOf(n); return clip.rest.slice(o, o + 3); };
  const joints = OURS.map(([name, parent, m]) => ({ name, parent, pos: rest(m) })); // a skeleton standing in the clip's own rest pose
  const R = retarget(joints, clip);
  let worst = 0;
  for (let f = 0; f < clip.frames; f += Math.max(1, Math.floor(clip.frames / 40))) {
    const G = chain(joints, R.W.subarray(9 * f * joints.length, 9 * (f + 1) * joints.length), [0, 0, 0]), hips = at(f, 'Hips');
    for (const [k, m] of [[7, 'LeftHand'], [10, 'RightHand'], [13, 'LeftFoot'], [16, 'RightFoot'], [4, 'Head']]) {
      const want = at(f, m).map((v, a) => v - hips[a]), got = G[k].map((v, a) => v - G[0][a]);
      worst = Math.max(worst, Math.hypot(...want.map((v, a) => v - got[a])));
    }
  }
  assert.ok(worst < 10, `worst ${worst.toFixed(1)} cm off`); // Mixamo shrugs its collarbones (arms overhead in jumping jacks: 8 cm); ours have none
});

// No twist where a limb bends: the forearm turns from where the upper arm carried it the shortest way, so its turn has no
// part round its own length (that wrung the skin at elbows and knees, and turned hands backwards: the user, 2026-12-07)
test('elbows, knees and wrists bend without twisting', () => {
  for (const file of ['locking', 'samba', 'jumping-jacks']) {
    const clip = JSON.parse(readFileSync(new URL(`../public/anims/${file}.json`, import.meta.url)));
    const rest = n => { const o = 3 * clip.joints.indexOf(n); return clip.rest.slice(o, o + 3); };
    const joints = OURS.map(([name, parent, m]) => ({ name, parent, pos: rest(m) })), R = retarget(joints, clip), nj = joints.length;
    const child = { elbow_L: 7, elbow_R: 10, knee_L: 13, knee_R: 16, shoulder_L: 6, hip_L: 12 };
    for (let f = 0; f < R.frames; f += 7) {
      const L = localTurns(joints, R.W.subarray(9 * nj * f, 9 * nj * (f + 1)));
      for (const [b, c] of Object.entries(child)) {
        const i = joints.findIndex(j => j.name === b), d = joints[c].pos.map((v, a) => v - joints[i].pos[a]), l = Math.hypot(...d);
        const q = quat3(Array.from(L.slice(9 * i, 9 * i + 9))), tw = Math.abs((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / l);
        assert.ok(tw < 1e-4, `${file} frame ${f}: ${b} twists (${tw.toFixed(4)})`);
      }
    }
  }
});
