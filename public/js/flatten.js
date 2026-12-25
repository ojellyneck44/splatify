// Fewer triangles where a surface is flat, and exactly the same shape: a house's walls and floor (js/house.js) come off their grid as a million small ones.
// A point whose neighbour lies in all of its own planes is slid onto it, so a flat wall loses its middle and a straight edge its points; corners and curves stay.
export function flatten({ positions: p, indices: t0 }, { near = 0, rounds = 24, fixed = () => false } = {}) { // near: how far off a plane counts as in it; fixed(point): stays
  const nv = p.length / 3, t = Uint32Array.from(t0), nt = t.length / 3, of = Array.from({ length: nv }, () => []), gone = new Uint8Array(nt), N = new Float64Array(3 * nt), done = Uint8Array.from({ length: nv }, (_, v) => (fixed(v) ? 1 : 0));
  const set = (f, a, b, c, o) => { const ux = p[3 * b] - p[3 * a], uy = p[3 * b + 1] - p[3 * a + 1], uz = p[3 * b + 2] - p[3 * a + 2], vx = p[3 * c] - p[3 * a], vy = p[3 * c + 1] - p[3 * a + 1], vz = p[3 * c + 2] - p[3 * a + 2]; o[0] = uy * vz - uz * vy; o[1] = uz * vx - ux * vz; o[2] = ux * vy - uy * vx; const l = Math.hypot(o[0], o[1], o[2]); if (l) { o[0] /= l; o[1] /= l; o[2] /= l; } return l / Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, 1e-30)); }, o = [0, 0, 0]; // returns its narrowest height, about
  for (let f = 0; f < nt; f++) { set(f, t[3 * f], t[3 * f + 1], t[3 * f + 2], o); N[3 * f] = o[0]; N[3 * f + 1] = o[1]; N[3 * f + 2] = o[2]; for (let j = 0; j < 3; j++) of[t[3 * f + j]].push(f); }
  const mark = new Int32Array(nv).fill(-1), try1 = v => {
    const F = of[v]; if (F.length < 3 || F.length > 40) return false; const ring = new Set(); for (const f of F) for (let j = 0; j < 3; j++) if (t[3 * f + j] !== v) ring.add(t[3 * f + j]); if (ring.size !== F.length) return false; // an open or pinched place is left alone
    const planes = []; for (const f of F) { const a = N[3 * f], b = N[3 * f + 1], c = N[3 * f + 2]; if (!a && !b && !c) continue; if (!planes.some(q => q[0] * a + q[1] * b + q[2] * c > 0.99999)) planes.push([a, b, c]); if (planes.length > 4) return false; }
    for (const w of ring) mark[w] = v; let best = -1, wide = 0;
    for (const w of ring) {
      const dx = p[3 * w] - p[3 * v], dy = p[3 * w + 1] - p[3 * v + 1], dz = p[3 * w + 2] - p[3 * v + 2]; if (planes.some(q => Math.abs(q[0] * dx + q[1] * dy + q[2] * dz) > near)) continue;
      const both = new Set(); for (const f of of[w]) for (let j = 0; j < 3; j++) { const x = t[3 * f + j]; if (x !== w && x !== v && mark[x] === v) both.add(x); } if (both.size !== 2) continue; // or the surface would close on itself
      if (F.length + of[w].length - 4 > 40) continue; let low = Infinity; for (const f of F) { const a = t[3 * f], b = t[3 * f + 1], c = t[3 * f + 2]; if (a === w || b === w || c === w) continue; const h = set(f, a === v ? w : a, b === v ? w : b, c === v ? w : c, o); if (o[0] * N[3 * f] + o[1] * N[3 * f + 1] + o[2] * N[3 * f + 2] < 0.9999) { low = -1; break; } low = Math.min(low, h); } if (low > wide) { wide = low; best = w; }
    }
    if (best < 0 || !(wide > 4 * near)) return false; const w = best;
    for (const f of F) { let dead = false; for (let j = 0; j < 3; j++) if (t[3 * f + j] === w) dead = true; if (dead) { gone[f] = 1; for (let j = 0; j < 3; j++) { const x = t[3 * f + j]; if (x !== v) { const L = of[x]; L.splice(L.indexOf(f), 1); } } } else { for (let j = 0; j < 3; j++) if (t[3 * f + j] === v) t[3 * f + j] = w; of[w].push(f); } } of[v] = []; done[v] = 1; return true;
  };
  for (let r = 0; r < rounds; r++) { let n = 0; for (let v = 0; v < nv; v++) if (!done[v] && try1(v)) n++; if (n < nv / 2000) break; }
  const to = new Int32Array(nv).fill(-1), P = [], T = []; for (let f = 0; f < nt; f++) if (!gone[f]) for (let j = 0; j < 3; j++) { const v = t[3 * f + j]; if (to[v] < 0) { to[v] = P.length / 3; P.push(p[3 * v], p[3 * v + 1], p[3 * v + 2]); } T.push(to[v]); }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(T) };
}
