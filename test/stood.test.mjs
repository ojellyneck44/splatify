// What a person stands on comes off their model; plain ground changes nothing.
import { test } from 'node:test'; import assert from 'node:assert'; import { standsOn, shoeColours, shoesOf } from '../public/js/mesh.js';
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const scene = mat => { // 10 tall, y up: two blue legs, white shoes, green ground, a square mat with a corner bent up behind
  const P = [], C = [], K = [], put = (k, x, y, z, c) => { P.push(x, y, z); C.push(...c.map(v => v * (0.8 + 0.4 * rnd()))); K.push(k); };
  for (let i = 0; i < 6000; i++) { const x = 16 * rnd() - 8, z = 16 * rnd() - 8, on = mat && Math.abs(x) < 2 && Math.abs(z) < 2; put(on ? 'mat' : 'ground', x, on && z < -1 ? 0.6 * rnd() : 0, z, on ? mat : [0.4, 0.5, 0.3]); }
  if (mat) for (let i = 0; i < 800; i++) { const z = -2 + 4 * rnd(); put('mat', 4 * rnd() - 2, z < -1 ? 0.6 * rnd() : 0.1, z, mat); }
  for (const s of [-0.5, 0.5]) { for (let i = 0; i < 500; i++) put('leg', s + 0.3 * rnd(), 0.6 + 3 * rnd(), 0.3 * rnd(), [0.2, 0.3, 0.6]); for (let i = 0; i < 150; i++) put('shoe', s + 0.3 * rnd(), 0.4 * rnd(), rnd(), [0.8, 0.8, 0.8]); }
  const n = K.length; return { K, s: { n, pos: Float32Array.from(P), rgb: Float32Array.from(C), alpha: new Float32Array(n).fill(0.9), scale: new Float32Array(3 * n).fill(0.05) } };
};
const box = { c: [0, 0, 0], up: [0, 1, 0], r: 2, plane: 0, floor: 0.1, top: 10 };
test('a red cushion is taken, shoes, legs and ground are not', () => {
  const { K, s } = scene([0.8, 0.2, 0.2]), m = standsOn(s, box)?.of, of = k => { const i = K.map((v, j) => (v === k ? j : -1)).filter(j => j >= 0); return i.filter(j => m[j]).length / i.length; };
  assert.ok(m); assert.ok(of('mat') > 0.95, `mat ${of('mat')}`); for (const k of ['ground', 'leg', 'shoe']) assert.ok(of(k) < 0.02, `${k} ${of(k)}`);
});
test('plain ground: nothing', () => assert.equal(standsOn(scene(null).s, box), null));
test('a mat the colour of the trousers comes off, the trousers and shoes stay', () => {
  const { K, s } = scene([0.2, 0.3, 0.6]), m = standsOn(s, box)?.of, of = k => { const i = K.map((v, j) => (v === k ? j : -1)).filter(j => j >= 0); return i.filter(j => m[j]).length / i.length; };
  assert.ok(m); assert.ok(of('mat') > 0.85, `mat ${of('mat')}`); for (const k of ['ground', 'leg', 'shoe']) assert.ok(of(k) < 0.02, `${k} ${of(k)}`);
});
test('grass a shade off where they stand: nothing', () => { const { s } = scene(null); for (let i = 0; i < 6000; i++) if (Math.hypot(s.pos[3 * i], s.pos[3 * i + 2]) < 2.5) s.rgb[3 * i + 2] *= 0.8; assert.equal(standsOn(s, box), null); });
test('no floor known: nothing', () => assert.equal(standsOn(scene([0.8, 0.2, 0.2]).s, { ...box, plane: null }), null));

test("a shoe's colours: found under the legs, without the cushion's", () => {
  const { K, s } = scene([0.7, 0.15, 0.1]), i = K.indexOf('shoe'), shoe = [0, 1, 2].map(a => s.rgb[3 * i + a]), near = (c, d) => Math.hypot(...c.map((v, a) => v - d[a])) < 0.1;
  const got = shoeColours(s, box, standsOn(s, box).all); assert.ok(got.some(c => near(c, shoe))); assert.ok(!got.some(c => near(c, [0.7, 0.15, 0.1])));
});

test('shoes that stick out past the trousers are found whole, the grass round them is not; a floor of several colours: nothing', () => {
  const lawn = shoe => { const P = [], C = [], K = [], put = (k, x, y, z, c) => { const l = 0.8 + 0.4 * rnd(); P.push(x, y, z); C.push(...c.map(v => v * l)); K.push(k); };
    for (let i = 0; i < 40000; i++) put('ground', 9 * rnd() - 4.5, 0.15 * rnd(), 9 * rnd() - 4.5, [0.4, 0.5, 0.3]);
    for (const x of [-0.6, 0.6]) { for (let i = 0; i < 4000; i++) put('leg', x + 0.5 * rnd() - 0.25, 0.3 + 2 * rnd(), 0.5 * rnd() - 0.25, [0.2, 0.3, 0.6]); for (let i = 0; i < 3000; i++) put('shoe', x + 0.4 * rnd() - 0.2, 0.05 + 0.3 * rnd(), 1.1 * rnd() - 0.2, shoe); }
    const n = K.length; return { K, P, s: { n, pos: Float32Array.from(P), rgb: Float32Array.from(C), alpha: new Float32Array(n).fill(0.9) } }; };
  const { K, P, s } = lawn([0.85, 0.85, 0.9]), w = shoesOf(s, box); assert.ok(w);
  const of = f => { const i = K.map((_, j) => j).filter(f); return i.filter(j => w.of[j]).length / i.length; };
  assert.ok(of(j => K[j] === 'shoe' && P[3 * j + 2] > 0.4) > 0.9, 'toes'); assert.ok(of(j => K[j] === 'ground') < 0.02, 'grass'); assert.ok(w.floor < 0.12, `sole ${w.floor}`);
  for (let i = 0; i < 40000; i++) if (Math.floor(P[3 * i]) % 2) s.rgb.set([0.6, 0.4, 0.2], 3 * i); assert.equal(shoesOf(s, box), null);
});
