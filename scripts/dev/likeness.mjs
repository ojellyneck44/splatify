// node likeness.mjs MODEL.glb JOB [HOST] [OUT.jpg]: how close an exported model is to the video, out of 100. The GLB is drawn from the cameras of
// the photos kept with the scan (body-*.jpg whole, face-*.jpg close up) and compared with them inside its own outline: SSIM on 8 px squares, and dB.
// The GLB must be a model export that carries its placement (asset.extras.from). OUT: photo, model, photo, model ... side by side
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const [GLB, JOB, HOST = 'https://splatify.net', OUT] = process.argv.slice(2), dir = mkdtempSync(join(tmpdir(), 'like-')), sh = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
const raw = (file, w, h) => { const vf = w ? ['-vf', `scale=${w}:${h}:flags=area`] : []; return sh('-i', file, ...vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'); };
const b = readFileSync(GLB), jl = b.readUInt32LE(12), J = JSON.parse(b.subarray(20, 20 + jl)), bin = b.subarray(28 + jl), F = J.asset.extras?.from; if (!F) throw new Error('this GLB does not say how it was placed: export it again');
const V = J.bufferViews, A = J.accessors, get = (k, T) => { const v = V[A[k].bufferView], o = v.byteOffset || 0; return new T(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + v.byteLength)); };
const at = J.meshes[0].primitives[0], pos = get(at.attributes.POSITION, Float32Array), st = get(at.attributes.TEXCOORD_0, Float32Array), idx = get(at.indices, Uint32Array), iv = V[J.images[0].bufferView];
writeFileSync(join(dir, 't.jpg'), bin.subarray(iv.byteOffset, iv.byteOffset + iv.byteLength)); const [TW, TH] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', join(dir, 't.jpg')]).toString().trim().split(',').map(Number), tex = raw(join(dir, 't.jpg'));
const W = new Float32Array(pos.length); for (let i = 0; i < pos.length; i += 3) { const a = pos[i] / F.s + F.mid[0], c = -pos[i + 2] / F.s + F.mid[1], h = pos[i + 1] / F.s + F.lo; for (let k = 0; k < 3; k++) W[i + k] = a * F.x[k] + c * F.y[k] + h * F.u[k]; }
function draw(c, w, h) { // the model from camera c, w x h: RGB, and its depth (0: nothing)
  const sx = w / c.w, sy = h / c.h, P = new Float32Array(pos.length), z = new Float32Array(w * h), rgb = new Float32Array(3 * w * h), R = c.R, t = c.t;
  for (let i = 0; i < W.length; i += 3) { const X = W[i], Y = W[i + 1], Z = W[i + 2]; for (let k = 0; k < 3; k++) P[i + k] = R[3 * k] * X + R[3 * k + 1] * Y + R[3 * k + 2] * Z + t[k]; }
  const near = 0.02, at = i => [P[3 * i], P[3 * i + 1], P[3 * i + 2], st[2 * i], st[2 * i + 1]], px = v => [(c.f * v[0] / v[2] + c.cx) * sx, (c.fy * v[1] / v[2] + c.cy) * sy, 1 / v[2], v[3] / v[2], v[4] / v[2]];
  for (let k = 0; k < idx.length; k += 3) {
    let V = [at(idx[k]), at(idx[k + 1]), at(idx[k + 2])]; const front = V.filter(v => v[2] > near).length; if (!front) continue;
    if (front < 3) V = V.flatMap((v, i) => { const n = V[(i + 1) % 3], o = v[2] > near ? [v] : []; if ((v[2] > near) !== (n[2] > near)) { const s = (near - v[2]) / (n[2] - v[2]); o.push(v.map((x, m) => x + s * (n[m] - x))); } return o; }); // a wall the camera stands beside: cut where it passes the camera
    const Q = V.map(px); for (let m = 2; m < Q.length; m++) fill(Q[0], Q[m - 1], Q[m]);
  }
  function fill(a, b, d) {
    const D = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]); if (!D) return;
    const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], d[0]) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(a[0], b[0], d[0]) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], d[1]) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(a[1], b[1], d[1]) - 0.5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5 - a[0], Y = y + 0.5 - a[1], v = (X * (d[1] - a[1]) - (d[0] - a[0]) * Y) / D, u = ((b[0] - a[0]) * Y - X * (b[1] - a[1])) / D, s = 1 - u - v; if (u < 0 || v < 0 || s < 0) continue;
      const iz = s * a[2] + v * b[2] + u * d[2], q = y * w + x; if (iz <= z[q]) continue; z[q] = iz;
      const o = 3 * (Math.min(TH - 1, Math.max(0, (s * a[4] + v * b[4] + u * d[4]) / iz * TH | 0)) * TW + Math.min(TW - 1, Math.max(0, (s * a[3] + v * b[3] + u * d[3]) / iz * TW | 0)));
      rgb[3 * q] = tex[o]; rgb[3 * q + 1] = tex[o + 1]; rgb[3 * q + 2] = tex[o + 2];
    }
  }
  return { rgb, z };
}
const view = await fetch(`${HOST}/api/jobs/${JOB}/view.json`).then(r => r.json()), SS = 3, room = !!view.room;
async function score(list, long) {
  const C = [], S = [], E = [], Q = [], sheet = [];
  for (const p of list) {
    const r = await fetch(`${HOST}/api/jobs/${JOB}/${p.file}`); if (!r.ok) continue; const file = join(dir, p.file); writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    const k = long / Math.max(p.w, p.h), w = Math.round(p.w * k), h = Math.round(p.h * k), ph = raw(file, w, h), big = draw(p, w * SS, h * SS), m = new Float32Array(3 * w * h), on = new Uint8Array(w * h), L = new Float32Array(w * h), M = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let n = 0; const q = y * w + x; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const o = (y * SS + j) * w * SS + x * SS + i; if (big.z[o]) { n++; for (let c = 0; c < 3; c++) m[3 * q + c] += big.rgb[3 * o + c]; } } if (n === SS * SS) on[q] = 1; for (let c = 0; c < 3; c++) m[3 * q + c] = n ? m[3 * q + c] / n : 0; L[q] = (0.299 * ph[3 * q] + 0.587 * ph[3 * q + 1] + 0.114 * ph[3 * q + 2]) / 255; M[q] = (0.299 * m[3 * q] + 0.587 * m[3 * q + 1] + 0.114 * m[3 * q + 2]) / 255; }
    let ss = 0, n = 0, er = 0, en = 0, st0 = 0, sh = 0, dx = 0;
    for (let y = 0; y + 8 <= h; y += 4) for (let x = 0; x + 8 <= w; x += 4) { let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, ok = true; for (let j = 0; j < 8 && ok; j++) for (let i = 0; i < 8; i++) { const q = (y + j) * w + x + i; if (!on[q]) { ok = false; break; } sa += L[q]; sb += M[q]; aa += L[q] ** 2; bb += M[q] ** 2; ab += L[q] * M[q]; } if (!ok) continue; const ma = sa / 64, mb = sb / 64, va = aa / 64 - ma * ma, vb = bb / 64 - mb * mb, co = ab / 64 - ma * mb; ss += (2 * ma * mb + 1e-4) * (2 * co + 9e-4) / ((ma * ma + mb * mb + 1e-4) * (va + vb + 9e-4)); n++;
      // what the gap is made of: detail alone, whatever the light (one gain and offset taken off the block), then detail with the block slid up to 5 px to where it fits best
      const fit = (co, va, vb) => { const g = Math.min(2, Math.max(0.5, Math.sqrt((va + 1e-5) / (vb + 1e-5)))); return (2 * g * co + 9e-4) / (va + g * g * vb + 9e-4); }, own = fit(co, va, vb); st0 += own; let best = own, bd = 0;
      for (let v = -5; v <= 5; v++) for (let u = -5; u <= 5; u++) { if (y + v < 0 || x + u < 0 || y + v + 8 > h || x + u + 8 > w || !(u || v)) continue; let tb = 0, tbb = 0, tab = 0, good = true; for (let j = 0; j < 8 && good; j++) for (let i = 0; i < 8; i++) { const o = (y + v + j) * w + x + u + i; if (!on[o]) { good = false; break; } tb += M[o]; tbb += M[o] ** 2; tab += L[(y + j) * w + x + i] * M[o]; } if (!good) continue; const f = fit(tab / 64 - ma * tb / 64, va, tbb / 64 - (tb / 64) ** 2); if (f > best) { best = f; bd = Math.hypot(u, v); } }
      sh += best; dx += bd; }
    for (let q = 0; q < w * h; q++) if (on[q]) { en++; for (let c = 0; c < 3; c++) er += ((ph[3 * q + c] - m[3 * q + c]) / 255) ** 2; }
    if (n < 20) continue; S.push(100 * ss / n); Q.push([100 * st0 / n, 100 * sh / n, dx / n]); E.push(-10 * Math.log10(er / en / 3)); C.push(100 * en / (w * h)); sheet.push({ w, h, ph, m });
  }
  const avg = a => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-'); return { full: avg(C), light: avg(Q.map(q => q[0])), slid: avg(Q.map(q => q[1])), px: avg(Q.map(q => q[2])), like: avg(S), dB: avg(E), n: S.length, low: S.length ? Math.min(...S).toFixed(1) : '-', sheet };
}
if (room) console.log('a room: what the model covers of each picture is scored');
const body = await score(view.bodies || [], 640), face = await score((view.faces || []).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 12)) === 0), 224);
console.log(`likeness, out of 100: body ${body.like} (${body.dB} dB, lowest ${body.low}, ${body.n} photos), head ${face.like} (${face.dB} dB, lowest ${face.low}, ${face.n} photos)`);
for (const [n, r] of [['body', body], ['head', face]]) if (r.n) console.log(`  ${n}: ${r.full}% of the picture covered`) || console.log(`  ${n}: ${r.like} as it is, ${r.light} with the light set aside, ${r.slid} with each spot also slid to where it fits (${r.px} px on average); the rest is detail that isn't there`);
if (OUT) { const pick = body.sheet.filter((_, i) => i % 4 === 0).slice(0, 4).concat(face.sheet.filter((_, i) => i % 5 === 0).slice(0, 2)), f = []; pick.forEach((s, i) => [s.ph, Buffer.from(Uint8ClampedArray.from(s.m))].forEach((d, j) => { const n = join(dir, `${i}-${j}.ppm`); writeFileSync(n, Buffer.concat([Buffer.from(`P6 ${s.w} ${s.h} 255\n`), d])); f.push(n); })); sh(...f.flatMap(n => ['-i', n]), '-filter_complex', `${f.map((_, i) => `[${i}]scale=-2:640[a${i}]`).join(';')};${f.map((_, i) => `[a${i}]`).join('')}hstack=inputs=${f.length}`, OUT); }
rmSync(dir, { recursive: true, force: true });
