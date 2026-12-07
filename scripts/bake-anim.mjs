// node scripts/bake-anim.mjs IN.fbx public/anims/NAME.json "Title": a Mixamo animation (FBX) baked to its joints' world
// positions per frame (30 fps) for the Pose page (js/retarget.js). Needs three.js once: npm i --no-save three@0.170.0
import { readFileSync, writeFileSync } from 'node:fs';
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ style: {}, getContext: () => null, addEventListener() {} }), createElement: () => ({ style: {} }) };
const THREE = await import('three'); const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const [IN, OUT, TITLE] = process.argv.slice(2), buf = readFileSync(IN);
const group = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const clip = group.animations.reduce((a, b) => (b.duration > a.duration ? b : a)), mixer = new THREE.AnimationMixer(group); mixer.clipAction(clip).play();
const N = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'HeadTop_End', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftHandMiddle1', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'RightHandMiddle1', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];
const bones = {}; group.traverse(o => { const m = /mixamorig:?(\w+)$/.exec(o.name); if (m && N.includes(m[1]) && !bones[m[1]]) bones[m[1]] = o; });
const miss = N.filter(n => !bones[n]); if (miss.length) throw new Error('missing ' + miss);
// the rest pose (the FBX's own, before the clip moves it: Mixamo's T-pose), for the bones that copy how far they move
group.updateMatrixWorld(true); const rest = []; for (const n of N) { bones[n].getWorldPosition(new THREE.Vector3()); const w = bones[n].getWorldPosition(new THREE.Vector3()); rest.push(+w.x.toFixed(2), +w.y.toFixed(2), +w.z.toFixed(2)); }
const fps = 30, frames = Math.max(2, Math.round(clip.duration * fps)), data = [];
const v = new THREE.Vector3();
for (let f = 0; f < frames; f++) { mixer.setTime(f / fps); group.updateMatrixWorld(true); for (const n of N) { bones[n].getWorldPosition(v); data.push(+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)); } }
writeFileSync(OUT, JSON.stringify({ title: TITLE, fps, frames, joints: N, rest, data }));
console.log(TITLE, frames, 'frames', (clip.duration).toFixed(2), 's', 'hips y0', data[1], 'head y0', data[3 * 5 + 1]);
