// Which frame paints which cell of a sheet (js/housepaint.js). Frames lie a few cm, some 20, apart on a wall; with the best frame taken cell by cell the joints ran straight through pictures and
// switches and left them torn. Here a joint costs what the two frames differ by there, so it goes over bare wall and a thing comes whole from one frame: solved by graph cuts (alpha expansion).
const INF = 1e6;

// The smallest cut of a small graph (Dinic): add(node, to source, to sink), edge(a, b, cap, back); run() -> Uint8Array, 1: on the source's side
export function cutter(n) {
  const S = n, T = n + 1, head = new Int32Array(n + 2).fill(-1), to = [], next = [], cap = [], arc = (a, b, c, r) => { to.push(b); cap.push(c); next.push(head[a]); head[a] = to.length - 1; to.push(a); cap.push(r); next.push(head[b]); head[b] = to.length - 1; };
  return { add(i, s, t) { const m = Math.min(s, t); if (s > m) arc(S, i, s - m, 0); else if (t > m) arc(i, T, t - m, 0); }, edge: arc, run() {
    const at = new Int32Array(n + 2), far = new Int32Array(n + 2), Q = new Int32Array(n + 2), path = [];
    for (;;) {
      far.fill(-1); far[S] = 0; Q[0] = S; let q = 1; for (let i = 0; i < q; i++) for (let e = head[Q[i]]; e >= 0; e = next[e]) if (cap[e] > 1e-6 && far[to[e]] < 0) { far[to[e]] = far[Q[i]] + 1; Q[q++] = to[e]; } if (far[T] < 0) break; at.set(head);
      let v = S; path.length = 0; for (;;) { if (v === T) { let f = Infinity; for (const e of path) f = Math.min(f, cap[e]); let back = 0; for (let i = path.length - 1; i >= 0; i--) { const e = path[i]; cap[e] -= f; cap[e ^ 1] += f; if (cap[e] <= 1e-6) back = i; } v = to[path[back] ^ 1]; path.length = back; continue; }
        let e = at[v]; while (e >= 0 && !(cap[e] > 1e-6 && far[to[e]] === far[v] + 1)) e = next[e]; at[v] = e; if (e >= 0) { path.push(e); v = to[e]; } else { if (v === S) break; far[v] = -1; const p = path.pop(); v = to[p ^ 1]; } }
    }
    const side = new Uint8Array(n); for (let i = 0; i < n; i++) side[i] = far[i] >= 0 ? 1 : 0; return side; } };
}

// S: { cw, ch, at }; who, how, col, G: the frames kept for each cell, how good each is there, its colour there, each frame's gain; K a cell. how comes out 1 for the frame chosen, 0 for the others.
export function choose(S, { used, who, how, col, look, G, mid, K }, { joint = 0.2, differ = 1 / 45, most = 4, poor = 0.6, missing = 1.5, fine = 1 / 12, odd = 0.1, tint = 8 } = {}) {
  const { cw, ch, at } = S, n = cw * ch, now = new Int32Array(n).fill(-1), top = new Float32Array(n), labels = new Map(), J = (c, v) => { for (let j = K * (at + c); j < K * (at + c) + K; j++) if (who[j] === v && how[j] > 1e-4) return j; return -1; };
  for (let c = 0; c < n; c++) { if (!used[at + c]) continue; for (let j = K * (at + c); j < K * (at + c) + K; j++) if (who[j] >= 0 && how[j] > 1e-4) { labels.set(who[j], (labels.get(who[j]) || 0) + how[j]); if (how[j] > top[c]) { top[c] = how[j]; now[c] = who[j]; } } }
  const tinted = v => tint * (Math.max(...[0, 1, 2].map(m => Math.log(G[3 * v + m]))) - Math.min(...[0, 1, 2].map(m => Math.log(G[3 * v + m])))), off = new Map([...labels.keys()].map(v => [v, tinted(v)])); // a frame in another light is the last choice, however well its colours were brought round
  const own = (c, j) => { let d = 0; if (mid) for (let m = 0; m < 3; m++) d += Math.abs(col[3 * j + m] * G[3 * who[j] + m] - mid[3 * (at + c) + m]) / 3; return Math.min(8, -poor * Math.log(how[j] / top[c]) + Math.max(0, d - 8) * odd + off.get(who[j])); } /* odd: what the other frames don't show there */, apart = (c, a, b) => { const i = J(c, a), j = J(c, b); if (i < 0 || j < 0) return missing; let d = 0; for (let m = 0; m < 3; m++) d += Math.abs(col[3 * i + m] * G[3 * a + m] - col[3 * j + m] * G[3 * b + m]); let f = 0; if (look) { const ga = G[3 * a + 1], gb = G[3 * b + 1]; for (let q = 0; q < 16; q++) f += Math.abs(look[16 * i + q] * ga - look[16 * j + q] * gb); } return Math.min(most, d / 3 * differ + f / 16 * fine); }, V = (p, q, a, b) => (a === b ? 0 : joint + apart(p, a, b) + apart(q, a, b));
  const order = [...labels].sort((x, y) => y[1] - x[1]).map(x => x[0]), idx = new Int32Array(n);
  for (let round = 0; round < 2; round++) { let moved = 0; for (const a of order) {
    idx.fill(-1); const C = []; for (let c = 0; c < n; c++) if (now[c] >= 0 && now[c] !== a && J(c, a) >= 0) { idx[c] = C.length; C.push(c); } if (!C.length) continue; const g = cutter(C.length), s = new Float64Array(C.length), t = new Float64Array(C.length); // source's side: keeps its frame, pays s... the sink's: takes a
    C.forEach((c, i) => { t[i] += own(c, J(c, now[c])); s[i] += own(c, J(c, a)); });
    const pair = (p, q) => { if (now[p] < 0 || now[q] < 0) return; const i = idx[p], j = idx[q]; if (i < 0 && j < 0) return; if (i < 0) { t[j] += V(p, q, now[p], now[q]); s[j] += V(p, q, now[p], a); return; } if (j < 0) { t[i] += V(p, q, now[p], now[q]); s[i] += V(p, q, a, now[q]); return; }
      const A = V(p, q, now[p], now[q]), B = V(p, q, now[p], a), D = V(p, q, a, now[q]); /* both keep, q takes, p takes; both take: 0 */ t[i] += A; s[i] += D; s[i] -= 0; t[j] += 0; /* E = A keep-keep, B keep-take, D take-keep */ s[j] -= D; g.edge(i, j, Math.max(0, B + D - A), 0); };
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const c = y * cw + x; if (x + 1 < cw) pair(c, c + 1); if (y + 1 < ch) pair(c, c + cw); }
    for (let i = 0; i < C.length; i++) { const m = Math.min(s[i], t[i]); g.add(i, s[i] - m, t[i] - m); } const keep = g.run(); C.forEach((c, i) => { if (!keep[i]) { now[c] = a; moved++; } });
  } if (!moved) break; }
  // a cell left out as a scrap, beside one that's painted: its frame goes on there if it saw the place at all
  for (let r = 0; r < 4; r++) { const was = now.slice(); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const c = y * cw + x; if (was[c] >= 0 || !used[at + c]) continue; for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const v = a >= 0 && b >= 0 && a < cw && b < ch ? was[b * cw + a] : -1; if (v < 0) continue; let has = false; for (let j = K * (at + c); j < K * (at + c) + K; j++) if (who[j] === v) has = true; if (has) { now[c] = v; break; } } } }
  for (let c = 0; c < n; c++) for (let j = K * (at + c); j < K * (at + c) + K; j++) how[j] = now[c] >= 0 && who[j] === now[c] ? 1 : 0;
  return now;
}
