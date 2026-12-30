// headSphere finds a standing person's head from the scan's points; headWindows frames it in each camera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headSphere, headWindows, windowCamera, bodyWindows, fitSize, faceIn } from '../public/js/head.js';

// World up is -y (COLMAP). A floor at y = 0, a body (a column, r 0.2, 0 to 1.5 m up), a head (ball r 0.11 at 1.64 m),
// a wall ring far away. Cameras walk a full circle of radius 2.4 at 1.5 m, looking at the chest, tilted down.
function scene() {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pts = [];
  for (let i = 0; i < 3000; i++) { const a = rnd() * 6.283, d = 0.3 + rnd() * 1.6; pts.push([d * Math.cos(a), 0, d * Math.sin(a)]); }
  for (let i = 0; i < 2500; i++) { const a = rnd() * 6.283, h = rnd() * 1.5; pts.push([0.2 * Math.cos(a), -h, 0.2 * Math.sin(a)]); }
  for (let i = 0; i < 400; i++) { const a = rnd() * 6.283, b = Math.acos(2 * rnd() - 1); pts.push([0.11 * Math.sin(b) * Math.cos(a), -1.64 + 0.11 * Math.cos(b), 0.11 * Math.sin(b) * Math.sin(a)]); }
  for (let i = 0; i < 800; i++) { const a = rnd() * 6.283; pts.push([4 * Math.cos(a), -rnd() * 2.4, 4 * Math.sin(a)]); }
  const cams = [], W = 1080, H = 1920, fx = 1680;
  for (let i = 0; i < 40; i++) {
    const a = i / 40 * 6.283, C = [2.4 * Math.cos(a), -1.5, 2.4 * Math.sin(a)], T = [0, -1.0, 0];
    const fw = (v => v.map(x => x / Math.hypot(...v)))([T[0] - C[0], T[1] - C[1], T[2] - C[2]]);
    const upW = [0, -1, 0], rt0 = [fw[1] * upW[2] - fw[2] * upW[1], fw[2] * upW[0] - fw[0] * upW[2], fw[0] * upW[1] - fw[1] * upW[0]];
    const rt = rt0.map(x => x / Math.hypot(...rt0)), dn = [fw[1] * rt[2] - fw[2] * rt[1], fw[2] * rt[0] - fw[0] * rt[2], fw[0] * rt[1] - fw[1] * rt[0]];
    const R = [...rt, ...dn, ...fw], t = [0, 1, 2].map(k => -(R[3 * k] * C[0] + R[3 * k + 1] * C[1] + R[3 * k + 2] * C[2]));
    cams.push({ R, t, fx, fy: fx, cx: W / 2, cy: H / 2, w: W, h: H });
  }
  return { cams, pts };
}

test('no head on something wider than tall (a shoe, a chair, a room): the plain training', () => {
  const { cams, pts } = scene();
  // the same scene with the person squashed into a box 0.4 m tall and 0.8 m wide, like a footstool
  const flat = pts.map(([x, y, z]) => (Math.hypot(x, z) < 0.25 && y < 0 && y > -1.8 ? [2 * x, y * 0.25, 2 * z] : [x, y, z]));
  assert.equal(headSphere(cams, flat), null);
});

test('finds the head and frames it in every view', () => {
  const { cams, pts } = scene(), head = headSphere(cams, pts);
  assert.ok(head, 'no head');
  const off = Math.hypot(head.C[0], head.C[1] + 1.64, head.C[2]);
  assert.ok(off < 0.08, `head centre ${head.C.map(x => x.toFixed(3))} is ${off.toFixed(3)} from the true one`);
  assert.ok(head.r > 0.11 && head.r < 0.25, `radius ${head.r}`);
  const wins = headWindows(cams, head);
  assert.equal(wins.length, cams.length);
  for (const w of wins) { // the true head centre projects inside its window, and the window holds the whole head
    const k = cams[w.i], X = [0, 1, 2].map(j => k.R[3 * j] * 0 + k.R[3 * j + 1] * -1.64 + k.R[3 * j + 2] * 0 + k.t[j]);
    const u = k.fx * X[0] / X[2] + k.cx, v = k.fy * X[1] / X[2] + k.cy, rpx = k.fx * 0.11 / X[2];
    assert.ok(u - rpx >= w.x0 && u + rpx <= w.x0 + w.w && v - rpx >= w.y0 && v + rpx <= w.y0 + w.h, `head outside window ${JSON.stringify(w)}`);
    const c = windowCamera(k, w, 'x'); assert.equal(c.cx, k.cx - w.x0); assert.equal(c.w, w.w);
  }
});

test('skips a view where the head runs off the frame', () => {
  const { cams, pts } = scene(), head = headSphere(cams, pts);
  const c0 = cams[0], X = [0, 1, 2].map(j => c0.R[3 * j] * head.C[0] + c0.R[3 * j + 1] * head.C[1] + c0.R[3 * j + 2] * head.C[2] + c0.t[j]);
  const k = { ...c0, cy: c0.cy - (c0.fy * X[1] / X[2] + c0.cy) + 5 }; // shift the image so the head's middle sits 5 px below its top edge
  assert.equal(headWindows([k], head).length, 0);
});

test('frames the whole body, arms out, in every view, with its angle round it', () => {
  const { cams } = scene(), box = { c: [0, 0, 0], up: [0, -1, 0], r: 0.2, floor: 0, plane: 0, top: 1.75 };
  const wins = bodyWindows(cams, box);
  assert.equal(wins.length, cams.length);
  for (const w of wins) {
    const k = cams[w.i], at = P => { const X = [0, 1, 2].map(j => k.R[3 * j] * P[0] + k.R[3 * j + 1] * P[1] + k.R[3 * j + 2] * P[2] + k.t[j]); return [k.fx * X[0] / X[2] + k.cx, k.fy * X[1] / X[2] + k.cy]; };
    for (const P of [[0, 0, 0], [0, -1.75, 0], [0.6, -1.4, 0], [-0.6, -1.4, 0], [0, -1.4, 0.6], [0, -1.4, -0.6]]) { // feet, top, hands held out (as wide as the frame allows)
      const [u, v] = at(P); assert.ok(u >= w.x0 && u <= w.x0 + w.w && v >= w.y0 && v <= w.y0 + w.h, `point ${P} outside ${JSON.stringify(w)}`);
    }
  }
  const az = wins.map(w => w.az).sort((a, b) => a - b); // the walk's 40 cameras spread all round
  assert.ok(az[az.length - 1] - az[0] > 5.5, 'angles all round');
});

test('fitSize: frames and every close-up stay inside the pixels a phone can hold', () => {
  const frames = Array.from({ length: 70 }, (_, i) => ({ name: `f${i}.jpg`, w: 1080, h: 1920 })), crops = (n, s) => Array.from({ length: n }, (_, i) => ({ name: `f${i}-head.jpg`, w: s, h: s }));
  const total = (cams, d) => cams.reduce((t, c) => t + (/-head/.test(c.name) ? c.w * c.h : d * d * 1080 / 1920), 0);
  assert.equal(fitSize(frames, 800, 37.5e6), 800); // room to spare: the size asked for
  for (const cams of [frames.concat(crops(50, 407)), frames.concat(crops(70, 577))]) { const d = fitSize(cams, 960, 37.5e6); assert.ok(d < 960 && d >= 640); if (d > 640) assert.ok(total(cams, d) <= 37.5e6 && total(cams, d + 2) > 37.5e6); }
  assert.equal(fitSize([], 960, 37.5e6), 960);
});

test('someone sitting: their head is found when asked for, and a face there tells them from a thing', () => {
  const { cams, pts } = scene(), sat = pts.filter(([x, y, z]) => !(Math.hypot(x, z) < 0.25 && y < 0 && y > -0.45)).map(([x, y, z]) => (Math.hypot(x, z) < 0.25 && y < -0.4 ? [x, y + 0.45, z] : [x, y, z])); // 1.3 m tall
  let k = 0; for (let i = 0; i < 700; i++) { k = (k * 16807 + 11) % 2147483647; const q = k / 2147483647; sat.push([0.55 * q, i % 2 ? -0.45 : -0.45 * ((i * 0.618) % 1), (i % 3 - 1) * 0.12 + 0.02 * q]); } // knees out in front
  assert.equal(headSphere(cams, sat), null);
  const head = headSphere(cams, sat, true); assert.ok(Math.hypot(head.C[0], head.C[1] + 1.19, head.C[2]) < 0.1, `${head.C}`); assert.ok(head.r > 0.12 && head.r < 0.22, `${head.r}`);
  const face = (x, y, h, sure = 1) => ({ sure, points: [[x - h / 3, y - h / 2], [x + h / 3, y + h / 2]] });
  assert.ok(faceIn(face(160, 170, 130), 320, 320)); assert.ok(!faceIn(face(160, 170, 40), 320, 320)); assert.ok(!faceIn(face(20, 170, 130), 320, 320)); assert.ok(!faceIn(face(160, 170, 130, 0.6), 320, 320)); assert.ok(!faceIn(null, 320, 320));
});
