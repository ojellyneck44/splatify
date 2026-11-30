// The lab's orbit camera: built from cameras on a ring above a subject (the layout test/make-scene.mjs renders),
// it must aim at the subject, keep "up" up, start at the first camera, and look down at the subject from above.
import assert from 'node:assert/strict';
import { mountOrbit, cameraView } from '../public/lab/orbit.js';

const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subject = [0, 0.7, 0];

// OpenCV world-to-camera poses (rows: right, down, forward), world y up, like make-scene.mjs.
const cams = Array.from({ length: 48 }, (_, f) => {
  const a = f / 48 * Math.PI * 2, eye = [Math.cos(a) * 5.5, 2.2, Math.sin(a) * 5.5];
  const z = norm(subject.map((v, i) => v - eye[i])), x = norm(cross(z, [0, 1, 0])), y = cross(z, x);
  const R = [...x, ...y, ...z];
  return { R, t: [-dot(x, eye), -dot(y, eye), -dot(z, eye)], f: 700, w: 960, h: 720, eye };
});

const stage = { style: {}, addEventListener() {}, setPointerCapture() {} };
let last = null;
const view = { setCamera(c) { last = c; } };
const o = mountOrbit(stage, view, cams, { w: 960, h: 720 });

const close = (a, b, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const eyeOf = ({ R, t }) => [0, 1, 2].map(j => -(R[j] * t[0] + R[3 + j] * t[1] + R[6 + j] * t[2]));

assert.ok(close(o.target, subject, 1e-6), `target ${o.target}`);
assert.ok(close(o.up, [0, 1, 0]), `up ${o.up}`);
assert.ok(o.home.el > 0, 'the cameras are above the subject');
assert.ok(close(eyeOf(last), cams[0].eye, 1e-6), 'starts at the first camera');
assert.ok(close(last.R, cams[0].R, 1e-6), 'and looks the same way');

// Turned halfway round and tilted to the top: camera is above, still looking at the subject, image "down" is world down-ish.
Object.assign(o.state, { az: Math.PI, el: 2 }); o.place();
const eye = eyeOf(last), fwd = last.R.slice(6, 9);
assert.ok(eye[1] > subject[1] + 3, `top view is well above the subject (eye y ${eye[1].toFixed(2)})`);
assert.ok(fwd[1] < -0.7, 'and looks down');
assert.ok(o.state.el <= o.home.el + 0.7 + 1e-9, 'but not far past the filmed angles');
assert.ok(close(norm(subject.map((v, i) => v - eye[i])), fwd, 1e-9), 'at the subject');
assert.ok(eye[0] < 0, 'from the far side'); // camera 0 is at +x

// Low limit: never far below the filming height.
Object.assign(o.state, { el: -3 }); o.place();
assert.ok(eyeOf(last)[1] > 0, 'never goes under the floor');
console.log('orbit ok');

// view.json for the splat page, from the same cameras.
const cv = cameraView(cams);
assert.ok(close(cv.target, subject, 1e-4) && close(cv.up, [0, 1, 0], 1e-4) && close(cv.eye, cams[0].eye, 1e-3), `view ${JSON.stringify(cv)}`);
console.log('camera view ok');
