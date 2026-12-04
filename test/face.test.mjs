// People's faces (js/face.js): anything that isn't a standing person comes back exactly as it was, and never fetches
// the face model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refineFace } from '../public/js/face.js';

test('a ball is not a person: unchanged, and the face model is never fetched', async () => {
  const P = [], I = [], C = [], R = 24; // a UV sphere of radius 1
  for (let i = 0; i <= R; i++) for (let j = 0; j < R; j++) { const th = Math.PI * i / R, ph = 2 * Math.PI * j / R; P.push(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)); C.push(0.5, 0.5, 0.5); }
  for (let i = 0; i < R; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = a + R, d = b + R; I.push(a, c, b, b, c, d); }
  const mesh = { positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(I) };
  let fetched = false;
  const out = await refineFace(mesh, [0, 1, 0], () => { fetched = true; });
  assert.equal(out.mesh, mesh);
  assert.equal(fetched, false);
  assert.match(out.report[0], /^no face/);
});
