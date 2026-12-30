import test from 'node:test';
import assert from 'node:assert/strict';
import { plainHlg, sdrFromHlg, undoPixels } from '../public/js/hdr.js';

test('the table matches the curve within a level', () => {
  const d = new Uint8ClampedArray(4 * 500); for (let i = 0; i < d.length; i++) d[i] = (i * 7919) % 256;
  const want = []; for (let p = 0; p < d.length; p += 4) want.push(sdrFromHlg(...plainHlg(d[p] / 255, d[p + 1] / 255, d[p + 2] / 255)));
  undoPixels(d);
  want.forEach((o, k) => o.forEach((v, c) => assert.ok(Math.abs(255 * v - d[4 * k + c]) <= 4, `${k} ${c}: ${255 * v} vs ${d[4 * k + c]}`)));
});

test("Chrome's dark warm grey comes back to the iPhone's", () => {
  const o = plainHlg(117 / 255, 102 / 255, 85 / 255).map(v => Math.round(255 * v)); // means of the same frame, Chrome vs iPhone 125/121/105
  assert.ok(o[1] > 110 && o[2] > 95 && o[0] > o[2], o.join('/'));
});

test('the SDR picture has more contrast and colour than the flat HLG signal it comes from', () => {
  const skin = [0.56, 0.52, 0.44], o = sdrFromHlg(...skin); // a face in the plain signal (what was trained on before)
  assert.ok(o[0] - o[2] > skin[0] - skin[2], `warmer: ${o}`);
  const lo = sdrFromHlg(0.2, 0.2, 0.2)[0], hi = sdrFromHlg(0.75, 0.75, 0.75)[0];
  assert.ok(lo < 0.2 && hi > 0.75 && hi < 1, `darks deeper, highlights brighter but not blown: ${lo} ${hi}`);
});

// Metering (2026-12-05): a bright, cool scene is darkened and warmed toward the indoor videos; a dim warm one is left alone.
{
  const { lookFrom, NONE } = await import('../public/js/hdr.js');
  const grey = (v, n = 50) => Array.from({ length: n }, () => [v, v, v]);
  const bright = lookFrom(grey(0.75)), dim = lookFrom(grey(0.35).map(([r, g, b]) => [r * 1.1, g, b * 0.85]));
  assert.ok(bright.exp < 0.8, `bright scene darkened: ${bright.exp}`);
  assert.ok(bright.wb[0] > 1 && bright.wb[2] < 1, `neutral scene warmed: ${bright.wb}`);
  assert.equal(dim.exp, 1, 'a dim room is never brightened or darkened');
  assert.deepEqual(lookFrom([]), NONE);
  console.log('ok metering');
}

// iOS-made SDR (hdr.js sdrPixel): near-black loses its colour, a dark navy keeps most of it, brighter colours only get the white balance
{
  const { sdrPixel, sdrLookFrom } = await import('../public/js/hdr.js');
  const flat = { exp: 1, wb: [1, 1, 1] }, sat = c => Math.max(...c) - Math.min(...c);
  const shirt = sdrPixel(0, 12 / 255, 37 / 255, flat), jeans = sdrPixel(22 / 255, 28 / 255, 59 / 255, flat), grey = sdrPixel(0.6, 0.6, 0.6, flat);
  assert.ok(sat(shirt) * 255 < 18, `black shirt still blue: ${shirt.map(v => Math.round(255 * v))}`);
  assert.ok(sat(jeans) * 255 > 25, `navy jeans lost their colour: ${jeans.map(v => Math.round(255 * v))}`);
  assert.ok(grey.every(v => Math.abs(v - 0.6) < 0.003), 'a grey changed');
  const cool = sdrLookFrom([[0.5, 0.5, 0.56]]); assert.ok(cool.wb[0] > 1 && cool.wb[2] < 1, 'a cool picture is not warmed');
  console.log('hdr: iOS SDR ok', shirt.map(v => Math.round(255 * v)), jeans.map(v => Math.round(255 * v)));
}

test('a video iOS wrote is told from one the browser recorded', async () => {
  const { madeByIos } = await import('../public/js/hdr.js'), f = (brand, name, pad = 0) => new Blob(['\0\0\0\x18ftyp' + brand, new Uint8Array(pad), name]);
  assert.equal(await madeByIos(f('mp42', 'Core Media Video')), true); assert.equal(await madeByIos(f('qt  ', 'Core Media Video', 9e6)), true); // its index at the end
  assert.equal(await madeByIos(f('iso5', 'Core Media Video')), false); assert.equal(await madeByIos(f('mp42', 'VideoHandler')), false);
});
