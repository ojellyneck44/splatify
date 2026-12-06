// Hands with fingers on a person's 3D model (2026-12-05). The splat holds no fingers: hands move while filming and come out
// as a soft blob of splats, so the mesh's hands were mittens (fingers fused into a slab, the user, Gabe; a lump, Nick),
// and meshing just the hand on a grid ten times finer gave shattered noise, not fingers. So a free hand (an arm held
// away from the body, js/rig.js) is replaced by the body model's own hand (MakeHuman's base mesh, CC0, in
// public/models/body): open, fingers straight, set where the scan's hand is, pointing where it points, its palm facing
// where the scan's flat hand faces (forward when it's unclear: arms out, palms forward, the way people stand for a scan),
// at the size a hand is for the person's height. The hand photos can't texture it (the real fingers were bent differently, and the background
// between them would be painted on), so it takes the person's skin colour from the scan, with soft light baked in
// (the textures are unlit). Arms fixed to the body (folded, hanging against the side) keep their hands as scanned.
import { placeMesh } from './mesh.js?v=8';
import { rig } from './rig.js?v=3';
import { unplace } from './face.js?v=2';

const H = 1.75; // the frame js/face.js uses: the person 1.75 m tall, y up, facing +z, their left at +x (the body model's too)
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const pctl = (a, q) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// The thinnest direction of points (the palm's normal for a flat hand), at right angles to axis a: power iteration on
// the inverse is overkill here; the smallest of the 2 x 2 spread across a.
function thinAcross(pts, a) {
  const b1 = norm(cross(a, Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b2 = cross(a, b1), m = [0, 0];
  const uv = pts.map(p => [dot(p, b1), dot(p, b2)]); for (const q of uv) { m[0] += q[0]; m[1] += q[1]; } m[0] /= uv.length; m[1] /= uv.length;
  let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of uv) { sxx += (x - m[0]) ** 2; syy += (y - m[1]) ** 2; sxy += (x - m[0]) * (y - m[1]); }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy) + Math.PI / 2; // the minor axis
  return norm(b1.map((v, k) => Math.cos(th) * v + Math.sin(th) * b2[k]));
}

// A hand: its points beyond the wrist w along the forearm direction d (within the arm's reach), its own axis a (wrist
// to the middle of the hand), length (to the fingertips) and palm normal n.
function handOf(P, ids, w, d, R) {
  const pts = [];
  for (const i of ids) { const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], v = sub(p, w), t = dot(v, d); if (t > 0.01 && t < 0.26 && Math.hypot(...sub(v, d.map(x => x * t))) < R) pts.push(v); }
  if (pts.length < 30) return null;
  const c = [0, 1, 2].map(k => pts.reduce((s, p) => s + p[k], 0) / pts.length), a = norm(c.map((v, k) => v + 0.05 * d[k]));
  return { pts, a, len: pctl(pts.map(p => dot(p, a)), 0.98), n: thinAcross(pts, a) };
}

// The body model's left (bone 7) or right (bone 10) hand: { V (rest positions, from the wrist), T, a, n, len }
function templateHand(body, L) {
  const j = body.json, N = j.vertices, rest = body.bin.subarray(0, 3 * (N + j.joints)), jp = k => [rest[3 * (N + k)], rest[3 * (N + k) + 1], rest[3 * (N + k) + 2]];
  const bw = L ? 7 : 10, w = jp(bw), d = norm(sub(w, jp(bw - 1))), keep = new Int32Array(N).fill(-1), V = [];
  for (let v = 0; v < N; v++) {
    let wt = 0; for (let k = 0; k < 4; k++) if (j.J[4 * v + k] === bw) wt += j.W[4 * v + k];
    const p = sub([rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]], w); if (wt > 0.5 && dot(p, d) > -0.012) { keep[v] = V.length / 3; V.push(...p); }
  }
  const T = []; for (let i = 0; i < j.triangles.length; i += 3) { const a = keep[j.triangles[i]], b = keep[j.triangles[i + 1]], c = keep[j.triangles[i + 2]]; if (a >= 0 && b >= 0 && c >= 0) T.push(a, b, c); }
  const all = []; for (let i = 0; i < V.length; i += 3) all.push([V[i], V[i + 1], V[i + 2]]);
  const beyond = all.filter(p => dot(p, d) > 0.01), cm = [0, 1, 2].map(k => beyond.reduce((s, p) => s + p[k], 0) / beyond.length), a = norm(cm.map((v, k) => v + 0.05 * d[k]));
  let n = thinAcross(beyond, a); if (n[0] * (L ? -1 : 1) < 0) n = n.map(x => -x); // in the model's pose the palms face the thighs
  return { V, T, a, n, d, len: pctl(beyond.map(p => dot(p, a)), 0.98) };
}

// mesh: { positions, indices, colors, faceW? } in the splat's units; up: the splat's up; body: { json, bin } (the body
// model). Returns { mesh (hands replaced), flat: { tri: Uint8Array, rgb: Float32Array } (colours for the new hands' triangles,
// js/texture.js), report }. Unchanged, with a reason, when it isn't a person or no hand is free.
export function fitHands(mesh, up, body) {
  const report = [], placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: H });
  let R; try { R = rig(placed.positions, mesh.colors); } catch (e) { return { mesh, report: [`hands: ${e.message}`] }; }
  const P = R.positions, nv = P.length / 3, jt = Object.fromEntries(R.joints.map(j => [j.name, j.pos])), back = unplace(mesh.positions, up, H, R.turn);
  const T0 = mesh.indices, nt0 = T0.length / 3, drop = new Uint8Array(nt0), newV = [], newT = [], newRGB = [];
  const all = [...Array(nv).keys()];
  // which way the scan's triangles wind: outward (+1) or in, judged on the whole body round its middle
  let wind = 0; { const c = [0, 1, 2].map(k => { let s = 0; for (let i = 0; i < nv; i++) s += P[3 * i + k]; return s / nv; });
    for (let f = 0; f < nt0; f += 7) { const a = 3 * T0[3 * f], b = 3 * T0[3 * f + 1], cc = 3 * T0[3 * f + 2], pa = [P[a], P[a + 1], P[a + 2]], nrm = cross(sub([P[b], P[b + 1], P[b + 2]], pa), sub([P[cc], P[cc + 1], P[cc + 2]], pa)); wind += Math.sign(dot(nrm, sub(pa, c))); } }
  wind = wind >= 0 ? 1 : -1;
  // the body's middle line (x, z) at the chest, for hands held out where the rig couldn't follow the arm
  let cx = 0, cz = 0, cn = 0; for (let i = 0; i < nv; i++) if (P[3 * i + 1] > 0.68 * H && P[3 * i + 1] < 0.76 * H) { cx += P[3 * i]; cz += P[3 * i + 2]; cn++; } cx /= cn || 1; cz /= cn || 1;
  for (const L of ['L', 'R']) {
    let w, d;
    if (!R.fixed.includes(`wrist_${L}`)) { w = jt[`wrist_${L}`]; d = norm(sub(w, jt[`elbow_${L}`])); }
    else {
      // the rig couldn't follow this arm (thick sleeves: Gabe's hoodie, 2026-12-05), but a hand held well out from the
      // body is still plain to see: the farthest point that side, between the knees and the shoulders, is the fingertips
      // if it's over 38 cm from the body's middle; the hand's direction is the long axis of the points round it, and the
      // wrist a hand's length back from the tips
      const sd = L === 'L' ? 1 : -1, side = []; for (let i = 0; i < nv; i++) { const y = P[3 * i + 1]; if (y > 0.3 * H && y < 0.8 * H && sd * (P[3 * i] - cx) > 0) side.push(i); }
      if (side.length < 100) { report.push(`${L} hand kept: the arm isn't free of the body`); continue; }
      const xs = side.map(i => sd * (P[3 * i] - cx)), x99 = pctl(xs, 0.997);
      if (x99 < 0.38) { report.push(`${L} hand kept: held close to the body (${(x99 * 100).toFixed(0)} cm out)`); continue; }
      const tipIds = side.filter((_, k) => xs[k] >= x99), tip = [0, 1, 2].map(q => tipIds.reduce((a, i) => a + P[3 * i + q], 0) / tipIds.length);
      const near = side.filter(i => Math.hypot(P[3 * i] - tip[0], P[3 * i + 1] - tip[1], P[3 * i + 2] - tip[2]) < 0.24).map(i => sub([P[3 * i], P[3 * i + 1], P[3 * i + 2]], tip));
      const c = [0, 1, 2].map(q => near.reduce((a, p) => a + p[q], 0) / near.length); let ax = norm(c.map(v => -v)); // from the body's side of the cloud out to the tips
      for (let it = 0; it < 20; it++) { const nx = [0, 0, 0]; for (const p of near) { const q = sub(p, c), t = dot(q, ax); for (let k = 0; k < 3; k++) nx[k] += t * q[k]; } ax = norm(dot(nx, ax) < 0 ? nx.map(v => -v) : nx); } // the long axis
      if (dot(ax, sub(tip, [cx, tip[1], cz])) < 0) ax = ax.map(v => -v);
      d = ax; w = tip.map((v, q) => v - 0.17 * d[q]);
    }
    const h = handOf(P, all, w, d, 0.11);
    if (!h || h.len < 0.05 || h.len > 0.26) { report.push(`${L} hand kept: no clear hand beyond the wrist (${h ? `${(h.len * 100).toFixed(0)} cm` : 'nothing there'})`); continue; }
    // the palm faces forward where the scan can't say (arms out, palms forward), else inward to the body
    let n = h.n; const fw = [0, 0, 1], inward = [L === 'L' ? -1 : 1, 0, 0];
    if (Math.abs(dot(n, fw)) > 0.35 ? dot(n, fw) < 0 : dot(n, inward) < 0) n = n.map(x => -x);
    const tp = templateHand(body, L === 'L'), k = 1;
    // the model's wrist as thick as the scan's arm there, fading to its own shape by the middle of the palm: a thinner
    // wrist left the scan's cut sleeve standing out as a ring (the user's model, 2026-12-05)
    { const rs = []; for (let i = 0; i < nv; i++) { const v = sub([P[3 * i], P[3 * i + 1], P[3 * i + 2]], w), t = dot(v, d); if (t > -0.03 && t < 0) { const r = Math.hypot(...sub(v, d.map(x => x * t))); if (r < 0.08) rs.push(r); } }
      const rt = []; for (let i = 0; i < tp.V.length; i += 3) { const v = [tp.V[i], tp.V[i + 1], tp.V[i + 2]], t = dot(v, tp.d); if (t > -0.012 && t < 0.005) rt.push(Math.hypot(...sub(v, tp.d.map(x => x * t)))); }
      const f = rs.length > 20 && rt.length > 10 ? Math.min(1.6, Math.max(0.85, pctl(rs, 0.6) / pctl(rt, 0.6))) : 1;
      for (let i = 0; i < tp.V.length; i += 3) { const v = [tp.V[i], tp.V[i + 1], tp.V[i + 2]], t = dot(v, tp.d), g = 1 + (f - 1) * Math.min(1, Math.max(0, 1 - t / 0.06)), r = sub(v, tp.d.map(x => x * t)); for (let q = 0; q < 3; q++) tp.V[i + q] = tp.d[q] * t + r[q] * g; } } // the frame makes everyone 1.75 m, the model's height: its hand is the right size (the scan's ends short, the fingertips lost in the blur: 10-11 cm against 19)
    // the rotation taking the template's (axis, palm, side) onto the scan's
    const ta = tp.a, tn = norm(sub(tp.n, ta.map(x => x * dot(tp.n, ta)))), tc = cross(ta, tn);
    const sa = h.a, sn = norm(sub(n, sa.map(x => x * dot(n, sa)))), sc = cross(sa, sn);
    const map = v => { const l = [dot(v, ta), dot(v, tn), dot(v, tc)]; return [0, 1, 2].map(q => w[q] + k * (l[0] * sa[q] + l[1] * sn[q] + l[2] * sc[q])); };
    // skin: the middle colour of the scan's hand well past the wrist (a sleeve's end is nearer: Nick's hand came out grey)
    const tOf = i => { const v = sub([P[3 * i], P[3 * i + 1], P[3 * i + 2]], w), t = dot(v, d); return [t, Math.hypot(...sub(v, d.map(x => x * t)))]; };
    const skinV = []; for (let i = 0; i < nv; i++) { const [t, r] = tOf(i); if (t > 0.06 && t < 0.25 && r < 0.11) skinV.push(i); }
    const skin = [0, 1, 2].map(ch => (skinV.length > 10 ? pctl(skinV.map(i => mesh.colors[3 * i + ch]), 0.5) : 0.7));
    // the scan's hand goes: triangles beyond the wrist near the arm's line (the model's wrist overlaps the cut by a
    // centimetre), but nothing that isn't the hand's colour short of the palm: a sleeve over the wrist stays and covers the
    // join (Gabe's hoodie cuffs were cut away and left a gap, 2026-12-05)
    let gone = 0;
    for (let f = 0; f < nt0; f++) {
      let out = 0;
      for (let j = 0; j < 3; j++) {
        const i = T0[3 * f + j], [t, r] = tOf(i); if (!(t > 0.003 && t < 0.3 && r < 0.13)) continue;
        const cd = Math.hypot(mesh.colors[3 * i] - skin[0], mesh.colors[3 * i + 1] - skin[1], mesh.colors[3 * i + 2] - skin[2]);
        if (t > 0.07 || cd < 0.16) out++;
      }
      if (out === 3) { drop[f] = 1; gone++; }
    }
    // the template's triangles, wound as the scan's are, each with the skin colour under a soft light from above and in front
    const base = nv + newV.length / 3, Vh = []; for (let i = 0; i < tp.V.length; i += 3) Vh.push(map([tp.V[i], tp.V[i + 1], tp.V[i + 2]]));
    const hc = [0, 1, 2].map(q => Vh.reduce((s, p) => s + p[q], 0) / Vh.length), light = norm([0.25, 0.8, 0.55]);
    let tw = 0; for (let f = 0; f < tp.T.length; f += 3) { const [a, b, c] = [Vh[tp.T[f]], Vh[tp.T[f + 1]], Vh[tp.T[f + 2]]]; tw += Math.sign(dot(cross(sub(b, a), sub(c, a)), sub(a, hc))); }
    const flip = Math.sign(tw || 1) !== wind;
    for (const p of Vh) newV.push(...p);
    for (let f = 0; f < tp.T.length; f += 3) {
      const ia = tp.T[f], ib = flip ? tp.T[f + 2] : tp.T[f + 1], ic = flip ? tp.T[f + 1] : tp.T[f + 2];
      newT.push(base + ia, base + ib, base + ic);
      const [a, b, c] = [Vh[ia], Vh[ib], Vh[ic]], nr = norm(cross(sub(b, a), sub(c, a))).map(x => x * wind), sh = 0.68 + 0.32 * Math.max(0, dot(nr, light));
      newRGB.push(...skin.map(x => Math.min(1, x * sh)));
    }
    report.push(`${L} hand replaced: the scan's ${(h.len * 100).toFixed(0)} cm by the model's ${(tp.len * 100).toFixed(0)}, ${gone} scan triangles out`);
  }
  if (!newT.length) return { mesh, report };
  // back to the splat's own coordinates; the new vertices after the old ones, the scan's hand triangles out
  const nNew = newV.length / 3, pos = new Float32Array(3 * (nv + nNew)), col = new Float32Array(3 * (nv + nNew));
  pos.set(mesh.positions); col.set(mesh.colors);
  for (let i = 0; i < nNew; i++) { pos.set(back(newV[3 * i], newV[3 * i + 1], newV[3 * i + 2]), 3 * (nv + i)); }
  const keptT = []; for (let f = 0; f < nt0; f++) if (!drop[f]) keptT.push(T0[3 * f], T0[3 * f + 1], T0[3 * f + 2]);
  const indices = Uint32Array.from([...keptT, ...newT]), nt = indices.length / 3, tri = new Uint8Array(nt), rgb = new Float32Array(3 * nt), first = keptT.length / 3;
  for (let f = first; f < nt; f++) { tri[f] = 1; rgb.set(newRGB.slice(3 * (f - first), 3 * (f - first) + 3), 3 * f); for (let j = 0; j < 3; j++) col.set(newRGB.slice(3 * (f - first), 3 * (f - first) + 3), 3 * indices[3 * f + j]); }
  const out = { ...mesh, positions: pos, colors: col, indices };
  if (mesh.faceW) { const fw = new Float32Array(nv + nNew); fw.set(mesh.faceW); out.faceW = fw; }
  return { mesh: out, flat: { tri, rgb }, report };
}
