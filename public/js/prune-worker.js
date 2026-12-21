import { pruneMatches } from './prune.js?v=2';
let K, size, salt, tol, minKeep;
const from = s => () => (s = (s * 16807) % 2147483647) / 2147483647; // the same guesses every time, so a video's cameras come out the same twice
onmessage = ({ data: d }) => {
  if (d.keypoints) { K = d.keypoints; size = { width: d.width, height: d.height }; salt = d.salt; tol = d.tol ?? 0.006; minKeep = d.minKeep ?? 0; postMessage(1); return; }
  postMessage(d.pairs.map(p => { const k = pruneMatches(K[p.a], K[p.b], p.ia, p.ib, { ...size, tol, minKeep, rand: from(1 + (p.a * 7919 + p.b * 104729 + salt * 15485863) % 2147483645) }); return { ia: Uint32Array.from(k, i => p.ia[i]), ib: Uint32Array.from(k, i => p.ib[i]) }; }));
};
