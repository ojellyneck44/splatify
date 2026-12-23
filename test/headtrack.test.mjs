// A made-up head that turns while it's filmed: following it must find the turns the frames' cameras know nothing of (js/headtrack.js)
import assert from 'node:assert/strict';
import { trackHead, headPairs } from '../public/js/headtrack.js';
let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), noise = () => rnd() + rnd() + rnd() - 1.5;
const ap = (R, p) => [0, 1, 2].map(i => R[3 * i] * p[0] + R[3 * i + 1] * p[1] + R[3 * i + 2] * p[2]), mul = (A, B) => Array.from({ length: 9 }, (_, i) => A[3 * (i / 3 | 0)] * B[i % 3] + A[3 * (i / 3 | 0) + 1] * B[3 + i % 3] + A[3 * (i / 3 | 0) + 2] * B[6 + i % 3]);
const yaw = d => { const a = d * Math.PI / 180; return [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)]; };
const head = { C: [0.3, -0.8, 1.1], r: 0.3 }, N = 48, f = 1600;
const spotsOn = Array.from({ length: 900 }, () => { const v = [noise(), noise(), noise()], l = Math.hypot(...v); return v.map(x => x / l * 0.24); });
const turns = Array.from({ length: N }, (_, i) => 5 * Math.sin(i / 7) + (i < 16 ? -3 : 0));
const cams = turns.map((_, i) => { const R = yaw(i * 22.5); const q = ap(R, head.C); return { R, t: [-q[0], -q[1], 2.6 - q[2]], fx: f, fy: f, cx: 200, cy: 200, w: 400, h: 400 }; });
const spots = [], ids = [];
for (let i = 0; i < N; i++) { const R = mul(cams[i].R, yaw(turns[i])), s = [], id = []; spotsOn.forEach((P, n) => { const p = ap(R, P); if (p[2] > -0.05) return; const z = p[2] + 2.6; s.push(f * p[0] / z + 200 + 0.5 * noise(), f * p[1] / z + 200 + 0.5 * noise()); id.push(n); }); spots.push(Float32Array.from(s)); ids.push(id); }
const matches = headPairs(cams, head.C).map(([a, b]) => { const at = new Map(ids[b].map((n, j) => [n, j])), ia = [], ib = []; ids[a].forEach((n, i) => { if (!at.has(n) || rnd() < 0.7) return; ia.push(i); ib.push(rnd() < 0.05 ? Math.floor(rnd() * ids[b].length) : at.get(n)); }); return { a, b, ia, ib }; });
assert.ok(matches.length > N && matches.length < N * (N - 1) / 2, 'only close-ups from nearby are paired');
const r = trackHead({ cams, spots, matches, head });
assert.equal(r.used, N); assert.ok(r.error < 1, `${r.error} px`);
// what was found against what was made up, but for one turn of the whole head
const found = r.poses.map((p, i) => { const c = cams[i].R, D = mul([c[0], c[3], c[6], c[1], c[4], c[7], c[2], c[5], c[8]], p.R); return Math.atan2(D[2], D[0]) * 180 / Math.PI; }), d = found.map((x, i) => x - turns[i]), m = [...d].sort((a, b) => a - b)[N >> 1], worst = Math.max(...d.map(x => Math.abs(x - m)));
assert.ok(worst < 0.7, `off by ${worst.toFixed(2)} degrees`);
// a close-up whose camera was 25 degrees wrong to begin with is either put right or left out, never believed
const wrong = cams.map((c, i) => { if (i !== 20) return c; const R = mul(c.R, yaw(25)), q = ap(R, head.C); return { ...c, R, t: [-q[0], -q[1], 2.6 - q[2]] }; }), r2 = trackHead({ cams: wrong, spots, matches, head });
{ const at = r2.poses[20], a = r2.poses[19], want = turns[20] - turns[19]; if (at) { const y = i => { const c = cams[i].R, D = mul([c[0], c[3], c[6], c[1], c[4], c[7], c[2], c[5], c[8]], r2.poses[i].R); return Math.atan2(D[2], D[0]) * 180 / Math.PI; }; assert.ok(a && Math.abs(y(20) - y(19) - want) < 1.5); } }
assert.equal(trackHead({ cams, spots, matches: matches.slice(0, 1).map(x => ({ ...x, ia: x.ia.slice(0, 20), ib: x.ib.slice(0, 20) })), head }), null, 'too little to go on');
console.log(`headtrack: ok, turns of up to 8 degrees found to ${worst.toFixed(2)}`);
