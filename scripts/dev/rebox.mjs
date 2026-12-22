// node scripts/dev/rebox.mjs SPLAT VIEW OUT (2026-12-22): a subject box from the splat's points above the ground (planted ground outnumbered the subject)
import { readFileSync, writeFileSync } from 'node:fs';
const R = new URL('../../public', import.meta.url).pathname;
const { readSplats } = await import(R + '/js/mesh.js'); const { isolationBox } = await import(R + '/js/isolate.js');
const [SP, VW, OUT] = process.argv.slice(2), b = readFileSync(SP), s = readSplats(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), v = JSON.parse(readFileSync(VW, 'utf8'));
const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2], old = v.box, ground = dot(old.c, old.up) + old.floor; // the old box's floor was right; its middle wasn't
const pts = []; for (let i = 0; i < s.n; i++) { if (s.alpha[i] < 0.3) continue; const P = [s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]]; if (dot(P, old.up) > ground + 0.03) pts.push(P); }
const box = isolationBox(v.cams, pts); if (!box) throw new Error('no box');
const floor = ground - dot(box.c, box.up);
v.box = { c: box.c, up: box.up, floor, r: box.r, top: box.top };
const d = Math.hypot(...box.c.map((x, k) => x - v.target[k]));
console.log('old c', old.c.map(x => +x.toFixed(2)), 'r', +old.r.toFixed(2), '-> new c', box.c.map(x => +x.toFixed(2)), 'r', +box.r.toFixed(2), 'top', +box.top.toFixed(2), 'floor', +floor.toFixed(2), '| from target', +d.toFixed(2));
writeFileSync(OUT, JSON.stringify(v));
