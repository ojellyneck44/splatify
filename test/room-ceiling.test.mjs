import assert from 'node:assert/strict';
import { roomCeiling, roomWalls } from '../public/js/viewer-controls.js';
const planes = [{ axis: 1, side: -1, at: 0 }, { axis: 1, side: 1, at: 5 }], ax = [[1, 0, 0], [0, -1, 0], [0, 0, 1]];
const c = roomCeiling({ room: true, up: [0, -1, 0], shape: { planes, ax } }); // 5 units floor to ceiling: 2 a metre
assert.equal(c.eye, 5); assert.ok(Math.abs(c.cut - 4.3) < 1e-9);
assert.equal(roomCeiling({ up: [0, -1, 0], shape: { planes, ax } }), null, 'a person scan has no ceiling to hide');
assert.equal(roomCeiling({ room: true, up: [0, -1, 0], cams: [] }), null, 'nor a room whose ceiling was not found');
// 10 x 8 units, 2 a metre: from inside everything shows; from above, 1 unit behind the walls goes; from outside, the wall you're behind too
const w = roomWalls({ room: true, up: [0, -1, 0], shape: { planes: [...planes, { axis: 0, side: -1, at: 0 }, { axis: 0, side: 1, at: 10 }, { axis: 2, side: -1, at: 0 }, { axis: 2, side: 1, at: 8 }], ax } });
const shown = (eye, p) => w(eye).every(([x, y, z, m]) => Math.abs(p[0] * x + p[1] * y + p[2] * z - m) <= 1), inside = [5, -2, 4], above = [5, -9, 4], out = [-6, -2, 4];
assert.ok(shown(inside, [30, -2, 4]), 'what is seen through a window'); assert.ok(!shown(above, [11.2, -2, 4])); assert.ok(shown(above, [10.8, -2, 4]), 'an alcove'); assert.ok(!shown(above, [5, 1.2, 4]), 'under the floor'); assert.ok(shown(above, [5, 0.5, 4]) && shown(above, [5, -4.9, 4])); assert.ok(shown(above, [0, -2, 4]));
assert.ok(!shown(out, [0.1, -2, 4]), 'the wall in the way'); assert.ok(shown(out, [0.5, -2, 4])); assert.ok(shown(out, [10, -2, 4]), 'the far wall');
assert.deepEqual(roomWalls({ up: [0, -1, 0] })(out), [0, 1, 2].map(() => [0, 0, 0, 0]), 'a person scan hides nothing');
console.log('room-ceiling: ok');
