// node roomsolvetest.mjs DIR OUT.json [focal share]: js/roomsolve.js on data exported from the Python prototype (DIR: kp.bin, m.bin,
// d.bin, meta.json; scratch export_js.py), without a browser: the same features, matches and depth, so a difference from the
// prototype is the code's. Writes the cameras (R, t) and prints the solve's log.
import { readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
const [DIR, OUT, FS = '0.845'] = process.argv.slice(2), meta = JSON.parse(readFileSync(join(DIR, 'meta.json')));
const geom = await import(new URL('../../public/vendor/splatjs-a84620c/sfm/geometry.js', import.meta.url)), { roomSolve } = await import(new URL('../../public/js/roomsolve.js', import.meta.url));
const kb = readFileSync(join(DIR, 'kp.bin')), features = []; for (let o = 0; o < kb.length;) { const m = kb.readInt32LE(o); o += 4; features.push({ keypoints: new Float32Array(kb.buffer.slice(kb.byteOffset + o, kb.byteOffset + o + 24 * m)) }); o += 24 * m; }
const mb = readFileSync(join(DIR, 'm.bin')), matches = []; for (let o = 0; o < mb.length;) { const a = mb.readInt32LE(o), b = mb.readInt32LE(o + 4), c = mb.readInt32LE(o + 8); o += 12; const ia = new Uint32Array(mb.buffer.slice(mb.byteOffset + o, mb.byteOffset + o + 4 * c)); o += 4 * c; const ib = new Uint32Array(mb.buffer.slice(mb.byteOffset + o, mb.byteOffset + o + 4 * c)); o += 4 * c; matches.push({ a, b, ia, ib }); }
const db = readFileSync(join(DIR, 'd.bin')), per = meta.dw * meta.dh, rgb = new Uint8Array(4 * per).fill(128);
const depthOf = async i => ({ d: new Float32Array(db.buffer.slice(db.byteOffset + 4 * per * i, db.byteOffset + 4 * per * (i + 1))), w: meta.dw, h: meta.dh, rgb });
const files = Array.from({ length: meta.n }, (_, i) => ({ name: `${String(i + 1).padStart(4, '0')}.jpg` })), f = +FS * Math.max(meta.w, meta.h);
const r = await roomSolve(files, features, matches, { f, width: meta.w, height: meta.h, depthOf, geom, log: m => console.log(m) });
writeFileSync(OUT, JSON.stringify({ f, w: meta.w, h: meta.h, cams: r.images.map(im => ({ name: im.name, R: Array.from(im.R), t: Array.from(im.t) })), weak: r.weak, plan: r.plan }));
console.log('wrote', OUT);
