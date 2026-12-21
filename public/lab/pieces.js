// lab/pieces.html?dump=NAME: js/colmap.js roomPieces on a room dump (apptest DUMP=), for scripts/dev/roomreplay.mjs PIECES=.
import { roomPieces } from '/js/colmap.js';
import { reconstruct } from '/vendor/colmap-wasm-0.1.0-p1/dist/index.js';
const q = new URLSearchParams(location.search), D = `_bench/${q.get('dump')}`, out = document.getElementById('log'), say = m => { out.textContent += m + '\n'; };
const meta = await fetch(`${D}/meta.json`).then(r => r.json());
const kb = new DataView(await fetch(`${D}/kp.bin`).then(r => r.arrayBuffer())), features = [];
for (let o = 0; o < kb.byteLength;) { const m = kb.getInt32(o, true); o += 4; features.push({ width: meta.w, height: meta.h, keypoints: new Float32Array(kb.buffer.slice(o, o + 24 * m)), colors: new Uint8Array(3 * m).fill(128) /* the dump keeps no colours */ }); o += 24 * m; }
const mb = await fetch(`${D}/m.bin`).then(r => r.arrayBuffer()), dv = new DataView(mb), matches = [];
for (let o = 0; o < mb.byteLength;) { const a = dv.getInt32(o, true), b = dv.getInt32(o + 4, true), c = dv.getInt32(o + 8, true); o += 12; const ia = new Uint32Array(mb.slice(o, o + 4 * c)); o += 4 * c; const ib = new Uint32Array(mb.slice(o, o + 4 * c)); o += 4 * c; matches.push({ a, b, ia, ib }); }
say(`${features.length} frames, ${matches.length} pairs`);
const t0 = performance.now(), pieces = await roomPieces(features.length, features, matches, reconstruct, { names: meta.names, f: meta.f, chunk: +q.get('chunk') || 240, stride: +q.get('stride') || 200, log: say });
say(`${pieces.length} pieces, ${pieces.reduce((s, p) => s + p.frames.length, 0)} placings, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
window.piecesResult = pieces;
