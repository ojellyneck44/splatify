// node scripts/dev/walkmap.mjs JOB OUT.svg [HOST]: the filming walk seen from above, each camera coloured by its height
// (blue low, red high), joined in filming order, with jumps (a step over 6x the median) marked; under it, height over the walk.
// Shows a room video's passes (chest, knee, high) and stray pieces. Cameras in view.json are in filming order.
import { writeFileSync } from 'node:fs';
const [JOB, OUT, HOST = 'http://localhost:8797'] = process.argv.slice(2);
// JOB may instead be a cameras.json (roomreplay.mjs, a bench folder): up is then against the cameras' average down
const view = JOB.endsWith('.json') ? (j => { const cams = j.cameras.map(c => ({ R: c.R_w2c_rowmajor, t: c.t_w2c })), d = [3, 4, 5].map(k => cams.reduce((s, c) => s + c.R[k], 0)); return { cams, up: d.map(x => -x) }; })(JSON.parse((await import('node:fs')).readFileSync(JOB))) : await fetch(`${HOST}/api/jobs/${JOB}/view.json`).then(r => r.json());
const up = view.up.map(v => v / Math.hypot(...view.up)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const C = view.cams.map(k => [0, 1, 2].map(j => -(k.R[j] * k.t[0] + k.R[3 + j] * k.t[1] + k.R[6 + j] * k.t[2])));
const a = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = (v => v.map(x => x / Math.hypot(...v)))([a[1] * up[2] - a[2] * up[1], a[2] * up[0] - a[0] * up[2], a[0] * up[1] - a[1] * up[0]]);
const e2 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]];
// view.up points down in COLMAP rooms (y down): height is along -up when most cameras look level; take the sign that puts the walk's median above its 10th percentile by the most
const h0 = C.map(c => dot(c, up)), sorted = [...h0].sort((p, q) => p - q), sgn = (sorted[Math.floor(0.5 * h0.length)] - sorted[Math.floor(0.05 * h0.length)]) >= (sorted[Math.floor(0.95 * h0.length)] - sorted[Math.floor(0.5 * h0.length)]) ? 1 : -1;
const H = h0.map(h => sgn * h), P = C.map(c => [dot(c, e1), dot(c, e2)]);
const step = P.slice(1).map((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1], H[i + 1] - H[i])), med = [...step].sort((p, q) => p - q)[Math.floor(step.length / 2)] || 1;
const jumps = step.map((s, i) => (s > 6 * med ? i : -1)).filter(i => i >= 0);
const lo = [Math.min(...P.map(p => p[0])), Math.min(...P.map(p => p[1]))], hi = [Math.max(...P.map(p => p[0])), Math.max(...P.map(p => p[1]))];
const hl = Math.min(...H), hh = Math.max(...H), W = 900, s = (W - 40) / Math.max(hi[0] - lo[0], hi[1] - lo[1]), MH = Math.round((hi[1] - lo[1]) * s) + 40;
const col = h => { const t = (h - hl) / (hh - hl || 1); return `hsl(${Math.round(230 - 230 * t)},80%,50%)`; };
const X = p => (20 + (p[0] - lo[0]) * s).toFixed(1), Y = p => (20 + (hi[1] - p[1]) * s).toFixed(1);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${MH + 220}" font-family="system-ui" font-size="13"><rect width="100%" height="100%" fill="#fff"/>`;
for (let i = 1; i < P.length; i++) svg += `<line x1="${X(P[i - 1])}" y1="${Y(P[i - 1])}" x2="${X(P[i])}" y2="${Y(P[i])}" stroke="${jumps.includes(i - 1) ? '#e00' : '#bbb'}" stroke-width="${jumps.includes(i - 1) ? 2 : 1}" ${jumps.includes(i - 1) ? 'stroke-dasharray="4 3"' : ''}/>`;
P.forEach((p, i) => { svg += `<circle cx="${X(p)}" cy="${Y(p)}" r="3.2" fill="${col(H[i])}"/>`; });
svg += `<text x="20" y="${MH + 4}">${C.length} cameras from above, coloured by height (blue low, red high); red dashes: ${jumps.length} jumps over 6x the median step</text>`;
// height over the walk
const gy = MH + 30, gh = 160, gx = x => 20 + (x / (C.length - 1)) * (W - 40), gyv = h => gy + gh - ((h - hl) / (hh - hl || 1)) * gh;
svg += `<rect x="20" y="${gy}" width="${W - 40}" height="${gh}" fill="none" stroke="#ddd"/>`;
H.forEach((h, i) => { svg += `<circle cx="${gx(i).toFixed(1)}" cy="${gyv(h).toFixed(1)}" r="2" fill="${col(h)}"/>`; });
jumps.forEach(i => { svg += `<line x1="${gx(i + 0.5).toFixed(1)}" x2="${gx(i + 0.5).toFixed(1)}" y1="${gy}" y2="${gy + gh}" stroke="#e00" stroke-dasharray="3 3"/>`; });
svg += `<text x="20" y="${gy + gh + 18}">camera height over the walk, start to end (the filming order)</text></svg>`;
writeFileSync(OUT, svg);
console.log(`${C.length} cameras, height span ${(hh - hl).toFixed(3)} (units), jumps at`, jumps.map(i => `${i}->${i + 1} (${(step[i] / med).toFixed(0)}x)`).join(', ') || 'none');
