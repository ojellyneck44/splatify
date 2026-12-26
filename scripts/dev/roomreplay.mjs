// node roomreplay.mjs DIR: js/roomsolve.js replayed in Node on a room's saved inputs (apptest.mjs DUMP=DIR: kp.bin, m.bin, d.bin,
// meta.json and the frames), in a minute or two instead of an hour's app run. Prints the solve's log and how good its cameras are
// without training anything:
//   depth agreement  each frame's depth carried by the cameras into frames 3 and 10 later, against theirs (median error, share
//                    within 5%): cameras placed wrong, or depth that disagrees, make the off-camera smear
//   reprojection     how far the triangulated points land from the keypoints they came from (px)
// Then writes DIR/cameras.json (cameras, points and depth seeds) and DIR/list.txt, so DIR (put it under public/lab/_bench/) trains
// on the bench (the frames come out of frames.bin the first time): benchrun.mjs 'engine=computer&version=stamp&images=NAME&known=1&frames=2000'.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { join } from 'node:path';
const [DIR] = process.argv.slice(2), meta = JSON.parse(readFileSync(join(DIR, 'meta.json')));
const geom = await import(new URL('../../public/vendor/splatjs-a84620c/sfm/geometry.js', import.meta.url)), { roomSolve } = await import(process.env.SOLVER || new URL('../../public/js/roomsolve.js', import.meta.url)); // SOLVER=path: a copy being changed
const kb = readFileSync(join(DIR, 'kp.bin')), features = []; for (let o = 0; o < kb.length;) { const m = kb.readInt32LE(o); o += 4; features.push({ keypoints: new Float32Array(kb.buffer.slice(kb.byteOffset + o, kb.byteOffset + o + 24 * m)) }); o += 24 * m; }
const mb = readFileSync(join(DIR, 'm.bin')), matches = []; for (let o = 0; o < mb.length;) { const a = mb.readInt32LE(o), b = mb.readInt32LE(o + 4), c = mb.readInt32LE(o + 8); o += 12; const ia = new Uint32Array(mb.buffer.slice(mb.byteOffset + o, mb.byteOffset + o + 4 * c)); o += 4 * c; const ib = new Uint32Array(mb.buffer.slice(mb.byteOffset + o, mb.byteOffset + o + 4 * c)); o += 4 * c; matches.push({ a, b, ia, ib }); }
if (existsSync(join(DIR, 'frames.bin')) && !existsSync(join(DIR, meta.names?.[0] ?? '0000.jpg'))) { const fb = readFileSync(join(DIR, 'frames.bin')); for (let o = 0, i = 0; o < fb.length; i++) { const n = fb.readInt32LE(o); writeFileSync(join(DIR, meta.names[i]), fb.subarray(o + 4, o + 4 + n)); o += 4 + n; } }
const db = readFileSync(join(DIR, 'd.bin')), per = meta.dw * meta.dh, rgb = new Uint8Array(4 * per).fill(128);
const depth = i => new Float32Array(db.buffer, db.byteOffset + 4 * per * i, per);
const depthOf = async i => ({ d: depth(i).slice(), w: meta.dw, h: meta.dh, rgb });
const names = meta.names || Array.from({ length: meta.n }, (_, i) => `${String(i + 1).padStart(4, '0')}.jpg`), f = process.env.F ? +process.env.F * Math.max(meta.w, meta.h) : meta.f ?? 0.845 * Math.max(meta.w, meta.h); // F=0.9: the focal length as a share of the long side, to test the lens
const t0 = Date.now(), r = await roomSolve(names.map(name => ({ name })), features, matches, { f, width: meta.w, height: meta.h, depthOf, geom, layout: existsSync(join(DIR, 'layout.json')) && process.env.LAYOUT !== '0' ? JSON.parse(readFileSync(join(DIR, 'layout.json'))) : null, log: m => console.log(m) });  // LAYOUT=0: without the cameras COLMAP placed (layout.json)
console.log(`solved in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

// depth agreement (half-size maps, as the solve uses them)
const dw = meta.dw >> 1, dh = meta.dh >> 1, fd = f * dw / meta.w, half = i => { const d = depth(i), o = new Float32Array(dw * dh); for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) o[y * dw + x] = d[2 * y * meta.dw + 2 * x]; return o; };
const H = names.map((_, i) => half(i)), P = r.images;
// and again with each frame's depth scaled as training scales it (against the points triangulated in it): what's left is the cameras
const K = P.map(im => im.depth?.k ?? 1);
for (const scaled of [false, true]) {
for (const g of [3, 10]) {
  const e = [];
  for (let i = 0; i + g < P.length; i += 2) {
    const A = P[i], B = P[i + g], da = H[i], dbb = H[i + g], ka = scaled ? K[i] : 1, kb = scaled ? K[i + g] : 1;
    for (let y = 2; y < dh; y += 5) for (let x = 2; x < dw; x += 5) {
      const z = ka * da[y * dw + x]; if (!(z > 0.2 && z < 8)) continue;
      const q = [(x + 0.5 - dw / 2) / fd * z - A.t[0], (y + 0.5 - dh / 2) / fd * z - A.t[1], z - A.t[2]], W = [0, 1, 2].map(k => A.R[k] * q[0] + A.R[3 + k] * q[1] + A.R[6 + k] * q[2]);
      const Q = [0, 1, 2].map(k => B.R[3 * k] * W[0] + B.R[3 * k + 1] * W[1] + B.R[3 * k + 2] * W[2] + B.t[k]); if (Q[2] < 0.2) continue;
      const u = fd * Q[0] / Q[2] + dw / 2, v = fd * Q[1] / Q[2] + dh / 2; if (u < 0 || v < 0 || u >= dw || v >= dh) continue;
      const zb = kb * dbb[(v | 0) * dw + (u | 0)]; if (zb > 0) e.push(Math.abs(Q[2] - zb) / zb);
    }
  }
  e.sort((a, b) => a - b); console.log(`depth agreement${scaled ? ' (depth scaled per frame)' : ''}, ${g} frames apart: median ${(100 * e[e.length >> 1]).toFixed(1)}%, within 5%: ${(100 * e.filter(x => x < 0.05).length / e.length).toFixed(0)}%`);
}
}
const err = []; for (const p of r.points) for (const [i, k] of p.track) { const { R, t } = P[i], X = p.xyz, z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2], K = features[i].keypoints; err.push(Math.hypot(f * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0]) / z + meta.w / 2 - K[6 * k], f * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1]) / z + meta.h / 2 - K[6 * k + 1])); }
err.sort((a, b) => a - b); console.log(`reprojection: ${r.points.length} points, median ${err[err.length >> 1].toFixed(2)} px, 90% ${err[Math.floor(0.9 * err.length)].toFixed(2)} px; turned alone: ${r.weak.filter(Boolean).length} of ${P.length}`);

// SUBSET=n: only the first n frames (and the points within 5 m of them) go to the bench, for a training check in a few minutes
const NS = +process.env.SUBSET || P.length, keep = P.slice(0, NS), Cs = keep.map(im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2])));
const near = X => Cs.some(c => (X[0] - c[0]) ** 2 + (X[1] - c[1]) ** 2 + (X[2] - c[2]) ** 2 < 25);
writeFileSync(join(DIR, 'cameras.json'), JSON.stringify({ cameras: keep.map(im => ({ image: im.name, R_w2c_rowmajor: Array.from(im.R), t_w2c: Array.from(im.t), fx: f, fy: f, cx: meta.w / 2, cy: meta.h / 2, width: meta.w, height: meta.h })),
  points: r.points.filter(p => NS === P.length || near(p.xyz)).map(p => ({ X: p.xyz, rgb: p.color.map(c => c / 255), v: p.track.map(([i]) => names[i]) })).concat(r.seeds.filter(s => NS === P.length || near(s.X)).map(s => ({ X: s.X, rgb: s.rgb }))) }));
writeFileSync(join(DIR, 'list.txt'), names.slice(0, NS).join('\n') + '\n'); console.log('wrote', join(DIR, 'cameras.json'));
