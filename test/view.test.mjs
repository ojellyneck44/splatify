import assert from 'node:assert/strict';
import { cameraView } from '../mac/view.mjs';

// Four identity-rotation cameras can't converge, so the target falls back to a point ahead of them.
// Then a ring of cameras at radius 4 all looking at the origin should give a target near (0,0,0).
const line = (i, q, t) => `${i} ${q.join(' ')} ${t.join(' ')} 1 ${String(i).padStart(4, '0')}.jpg\n\n`;
let txt = '';
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  // Camera at (4cos a, 0, 4sin a) looking at origin; rotation about world Y by angle θ.
  const C = [4 * Math.cos(a), 0, 4 * Math.sin(a)], th = -a - Math.PI / 2;
  const q = [Math.cos(th / 2), 0, Math.sin(th / 2), 0];
  const R = [[Math.cos(th), 0, Math.sin(th)], [0, 1, 0], [-Math.sin(th), 0, Math.cos(th)]];
  const t = R.map(r => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2]));
  txt += line(i + 1, q, t);
}
const v = cameraView(txt);
assert.equal(v.registered, 8);
assert.ok(Math.hypot(...v.target) < 1e-3, `target ${v.target}`);
assert.ok(Math.abs(Math.abs(v.up[1]) - 1) < 1e-3, `up ${v.up}`);
assert.equal(cameraView('').registered, 0);
console.log('view ok');
