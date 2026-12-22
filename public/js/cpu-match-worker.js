// SIFT matching on the CPU, for iPhones: the same rule as colmap-wasm's GPU matcher (sift-matcher.js, COLMAP's brute force):
// integer dot products, strictly larger wins in index order, angle and ratio tests in float32, cross-check. One pass over each
// pair gives both directions (rows for A->B, columns for B->A).
const f = Math.fround, NONE = -1, INV = f(1 / (512 * 512));
const angle = d => f(Math.acos(Math.min(f(INV * d), 1)));
let D = null; // descriptors per image, Uint8Array
export function matchPair(A, B, { maxRatio = 0.8, maxDistance = 0.7, crossCheck = true } = {}) {
  const nA = A.length >> 7, nB = B.length >> 7, ratio = f(maxRatio), maxDist = f(maxDistance);
  const rb = new Int32Array(nA).fill(NONE), r1 = new Uint32Array(nA), r2 = new Uint32Array(nA);
  const cb = new Int32Array(nB).fill(NONE), c1 = new Uint32Array(nB), c2 = new Uint32Array(nB);
  for (let i = 0; i < nA; i++) {
    const o = i << 7; let best = 0, second = 0, bi = NONE;
    for (let j = 0; j < nB; j++) {
      const p = j << 7; let d = 0;
      for (let k = 0; k < 128; k += 8) d += A[o + k] * B[p + k] + A[o + k + 1] * B[p + k + 1] + A[o + k + 2] * B[p + k + 2] + A[o + k + 3] * B[p + k + 3] + A[o + k + 4] * B[p + k + 4] + A[o + k + 5] * B[p + k + 5] + A[o + k + 6] * B[p + k + 6] + A[o + k + 7] * B[p + k + 7];
      if (d > best) { second = best; best = d; bi = j; } else if (d > second) second = d;
      if (d > c1[j]) { c2[j] = c1[j]; c1[j] = d; cb[j] = i; } else if (d > c2[j]) c2[j] = d;
    }
    rb[i] = bi; r1[i] = best; r2[i] = second;
  }
  const oneWay = (bj, b1, b2) => { if (bj === NONE) return -1; const best = angle(b1); if (best > maxDist) return -1; if (best >= f(ratio * angle(b2))) return -1; return bj; };
  const ia = [], ib = [];
  for (let i = 0; i < nA; i++) {
    const j = oneWay(rb[i], r1[i], r2[i]);
    if (j < 0 || (crossCheck && oneWay(cb[j], c1[j], c2[j]) !== i)) continue;
    ia.push(i); ib.push(j);
  }
  return { ia: Uint32Array.from(ia), ib: Uint32Array.from(ib) };
}
if (typeof self !== 'undefined' && typeof window === 'undefined' && self.postMessage) self.onmessage = ({ data: m }) => {
  if (m.descriptors) { D = m.descriptors; return; }
  const { a, b, opts } = m, r = matchPair(D[a], D[b], opts);
  self.postMessage({ a, b, ia: r.ia, ib: r.ib }, [r.ia.buffer, r.ib.buffer]);
};
