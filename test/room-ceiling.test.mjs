import assert from 'node:assert/strict';
import { roomCeiling } from '../public/js/viewer-controls.js';
const planes = [{ axis: 1, side: -1, at: 0 }, { axis: 1, side: 1, at: 5 }], ax = [[1, 0, 0], [0, -1, 0], [0, 0, 1]];
const c = roomCeiling({ room: true, up: [0, -1, 0], shape: { planes, ax } }); // 5 units floor to ceiling: 2 a metre
assert.equal(c.eye, 5); assert.ok(Math.abs(c.cut - 4.3) < 1e-9);
assert.equal(roomCeiling({ up: [0, -1, 0], shape: { planes, ax } }), null, 'a person scan has no ceiling to hide');
assert.equal(roomCeiling({ room: true, up: [0, -1, 0], cams: [] }), null, 'nor a room whose ceiling was not found');
console.log('room-ceiling: ok');
