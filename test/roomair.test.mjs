// room.js roomFreeAir: air between cameras and what they saw is cleared; a wall stays, even with points behind it seen from the far side.
import test from 'node:test'; import assert from 'node:assert/strict';
import { roomFreeAir } from '../public/js/room.js';
const R = [0, 1, 0, 0, 0, 1, 1, 0, 0]; // looking along +x
const cam = (name, C) => ({ name, R, t: [-(C[1]), -(C[2]), -(C[0])], f: 500, cx: 320, cy: 240, width: 640, height: 480 });
test('clears the air in front of a wall, not the wall', () => {
  const cams = [], pts = [];
  for (let i = 0; i < 6; i++) cams.push(cam(`a${i}`, [0, -1 + 0.4 * i, 0]));
  for (let i = 0; i < 6; i++) cams.push(cam(`b${i}`, [6, -1 + 0.4 * i, 0])); // the next room, past the wall at x = 4
  for (let y = -2; y <= 2; y += 0.1) for (let z = -1.5; z <= 1.5; z += 0.1) {
    pts.push({ X: [4, y, z], v: cams.slice(0, 6).map(c => c.name) }); // the wall, seen from room a
    pts.push({ X: [9, y, z], v: cams.slice(6).map(c => c.name) }); // room b's far wall: in room a's pictures too, but hidden by the wall
  }
  const kill = roomFreeAir(cams, pts);
  assert.ok(kill(2, 0.05, 0.05), 'the air in room a is cleared');
  assert.ok(!kill(4, 0.05, 0.05), 'the wall stays');
  assert.ok(!kill(4.3, 0.05, 0.05), 'and just behind it');
});
