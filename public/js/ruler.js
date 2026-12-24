// Tests only (SESSION evalFrames, phone.js): a held-out picture and the splat's drawing of it, both brought to the same small size, so a phone's
// run and a computer's, trained at different sizes, are scored on the same terms. dB, and SSIM on 8 px squares of brightness.
// a: the drawing, RGBA floats; b: the photo, RGB floats, below 0 where it doesn't count (outside the picture, or not the person)
export function sameSize(a, b, w, h, long) {
  const k = Math.max(w, h) / long, W = Math.max(1, Math.round(w / k)), H = Math.max(1, Math.round(h / k)), A = new Float64Array(W * H * 3), B = new Float64Array(W * H * 3), n = new Uint32Array(W * H), all = new Uint32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, q = Math.min(H - 1, Math.floor(y * H / h)) * W + Math.min(W - 1, Math.floor(x * W / w)); all[q]++;
    if (b[p * 3] < 0) continue; n[q]++;
    for (let c = 0; c < 3; c++) { A[q * 3 + c] += Math.min(1, Math.max(0, a[p * 4 + c])); B[q * 3 + c] += b[p * 3 + c]; }
  }
  let err = 0, m = 0; const on = q => n[q] * 2 > all[q], la = new Float64Array(W * H), lb = new Float64Array(W * H);
  for (let q = 0; q < W * H; q++) if (on(q)) { m++; for (let c = 0; c < 3; c++) { const x = A[q * 3 + c] / n[q], y = B[q * 3 + c] / n[q], l = [0.299, 0.587, 0.114][c]; err += (x - y) ** 2; la[q] += l * x; lb[q] += l * y; } }
  let ssim = 0, s = 0;
  for (let y = 0; y + 8 <= H; y += 4) for (let x = 0; x + 8 <= W; x += 4) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, ok = true;
    for (let j = 0; j < 8 && ok; j++) for (let i = 0; i < 8; i++) { const q = (y + j) * W + x + i; if (!on(q)) { ok = false; break; } sa += la[q]; sb += lb[q]; aa += la[q] ** 2; bb += lb[q] ** 2; ab += la[q] * lb[q]; }
    if (!ok) continue;
    const ma = sa / 64, mb = sb / 64, va = aa / 64 - ma * ma, vb = bb / 64 - mb * mb, co = ab / 64 - ma * mb;
    ssim += (2 * ma * mb + 1e-4) * (2 * co + 9e-4) / ((ma * ma + mb * mb + 1e-4) * (va + vb + 9e-4)); s++;
  }
  return m && s ? { db: -10 * Math.log10(Math.max(1e-12, err / m / 3)), ssim: ssim / s } : null;
}
// Read back from the trainer (gs/trainer.js): its last drawing (bufOut), and a camera's photo (bufTarget, RGBA bytes, alpha 0 where it doesn't count;
// session.frames has none left on phones)
async function read(t, from, at, size) {
  const r = t.device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = t.device.createCommandEncoder();
  e.copyBufferToBuffer(from, at, r, 0, size); t.device.queue.submit([e.finish()]); await r.mapAsync(GPUMapMode.READ); const a = r.getMappedRange().slice(0); r.unmap(); r.destroy(); return a;
}
export const drawing = async (t, { w, h }) => new Float32Array(await read(t, t.bufOut, 0, w * h * 16));
export async function photo(t, { w, h, offset }) {
  const b = new Uint8Array(await read(t, t.bufTarget, offset * 4, w * h * 4)), o = new Float32Array(w * h * 3); for (let p = 0; p < w * h; p++) for (let c = 0; c < 3; c++) o[p * 3 + c] = b[p * 4 + 3] ? b[p * 4 + c] / 255 : -1; return o;
}
