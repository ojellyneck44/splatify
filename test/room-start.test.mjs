// Where a scanned house opens: somewhere to turn round in, not the longest line of sight (js/viewer-controls.js roomStart).
import test from 'node:test';
import assert from 'node:assert/strict';
import { roomStart } from '../public/js/viewer-controls.js';

// a 4 x 4 m room with a hallway 1 m wide and 8 m long off it, cells of 0.5 m; the hallway filmed only looking along it, the room all round from its middle
const nx = 24, nz = 8, open = []; let run = 0, cur = 0;
for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const v = +(x < 8 || (z >= 3 && z < 5)); if (v !== cur) { open.push(run); run = 0; cur = v; } run++; } open.push(run);
const cam = (x, z, a) => { const f = [Math.cos(a), 0, Math.sin(a)], r = [-f[2], 0, f[0]], R = [...r, 0, 1, 0, ...f], c = [x, 0, z]; return { R, t: [0, 1, 2].map(i => -(R[3 * i] * c[0] + R[3 * i + 1] * c[1] + R[3 * i + 2] * c[2])) }; };
const cams = [...Array.from({ length: 12 }, (_, i) => cam(2, 2, i * Math.PI / 6 + 0.1)), ...Array.from({ length: 14 }, (_, i) => cam(5 + i / 2, 2, Math.PI))];
const view = { room: true, up: [0, 1, 0], cams, shape: { planes: [{ axis: 1, side: -1, at: -1.25 }, { axis: 1, side: 1, at: 1.25 }], plan: { nx, nz, x0: 0, z0: 0, cell: 0.5, up: [0, 1, 0], a: [1, 0, 0], b: [0, 0, 1], open } } };

test('it opens in the room, not at the far end of the hallway', () => { const { eye } = roomStart(view); assert.ok(eye[0] < 4, `opened at ${eye}`); });
test('the step back does not go through a wall', () => { const v = { ...view, cams: cams.slice(0, 12).map(c => ({ ...c, t: [...c.t] })) }, near = 0.2; v.cams = Array.from({ length: 12 }, (_, i) => cam(near, 2, 0.02 * i)); assert.ok(roomStart(v).eye[0] >= 0); });
test('it never opens at a frame in the wrong place, unless there is nothing else', () => {
  const first = roomStart(view).eye, on = cams.map(c => { const e = [0, 2].map(j => -(c.R[j] * c.t[0] + c.R[3 + j] * c.t[1] + c.R[6 + j] * c.t[2])); return Math.hypot(e[0] - 2, e[1] - 2) < 0.1 ? { ...c, off: 1 } : c; });
  assert.ok(roomStart({ ...view, cams: on }).eye[0] > first[0] + 1); assert.deepEqual(roomStart({ ...view, cams: cams.map(c => ({ ...c, off: 1 })) }).eye, first);
});
