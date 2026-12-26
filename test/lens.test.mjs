// the browser's COLMAP is told a lens that is known (vendor/colmap-wasm dist/lens.js), on the module itself: fails if a new build keeps its camera differently
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { giveLens } from '../public/vendor/colmap-wasm-0.1.0-p2/dist/lens.js';
test("the camera's row takes the lens, once", async () => {
  const at = new URL('../public/vendor/colmap-wasm-0.1.0-p2/wasm/', import.meta.url), real = globalThis.fetch;
  globalThis.fetch = async () => new Response(readFileSync(new URL('colmap.wasm', at)), { headers: { 'content-type': 'application/wasm' } });
  try {
    const m = await (await import(new URL('colmap.mjs', at))).default({ print() {}, printErr() {} });
    for (const [w, h] of [[1080, 1920], [1920, 1080], [720, 1280]]) {
      assert.ok(m._cw_map_begin(w, h) >= 0); assert.ok(giveLens(m.HEAPU8, w, h, 1632) >= 1, `${w} x ${h}: row found`); assert.equal(giveLens(m.HEAPU8, w, h, 1632), 0, 'nothing left to change'); m._cw_map_end();
    }
  } finally { globalThis.fetch = real; }
});
