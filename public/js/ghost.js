// What you watch while a model is made: the scan itself as grey points, turning slowly, filling with green from the ground up as the work
// gets done. The points come from the worker (mesh-worker.js ghost): the splat's own first, then the solid's once it has a shape.
const GREY = [168, 160, 148], LIME = [198, 242, 78], EDGE = [244, 255, 214];

// A wait drawn over `el`: the filling figure with its words and percentage under it. note: a line of small print
export function mountWait(el, label, note = '') {
  el.innerHTML = `<div class="ghost-wait"><div class="ghost-box"></div><p class="ghost-words"><span></span> <b>0%</b></p>${note ? '<p class="fine"></p>' : ''}</div>`;
  const box = el.querySelector('.ghost-box'), words = el.querySelector('.ghost-words'), pc = words.querySelector('b'), g = mountGhost(box);
  words.querySelector('span').textContent = label; if (note) el.querySelector('.fine').textContent = note;
  for (const [k, v] of Object.entries({ role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 })) box.setAttribute(k, v);
  return { update(p, points) { if (points) g.points(points); g.progress(p); const n = Math.round(100 * p); if (box.getAttribute('aria-valuenow') !== String(n)) { box.setAttribute('aria-valuenow', n); pc.textContent = `${n}%`; } }, end() { g.end(); } };
}

export function mountGhost(el) {
  const c = document.createElement('canvas'); c.className = 'ghost'; c.setAttribute('aria-hidden', 'true'); el.append(c);
  const g = c.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let from = null, to = null, met = 0, want = 0, fill = 0, raf = 0, img = null, last = 0, turn = 0, span = 1, seen = false;
  const draw = now => {
    raf = requestAnimationFrame(draw); if (!to || now - last < 30) return; // 30 a second: the model maker needs the phone more
    const dt = Math.min(0.1, (now - last) / 1000); last = now; fill += (want - fill) * Math.min(1, 3 * dt); if (!still) turn += 0.55 * dt; met = Math.min(1, met + dt / 0.9);
    const k = Math.min(devicePixelRatio || 1, 2), W = Math.round(c.clientWidth * k), H = Math.round(c.clientHeight * k); if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; img = null; } img ??= g.createImageData(W, H);
    const px = new Uint32Array(img.data.buffer), S = Math.min(0.86 * H, 0.86 * W / span), ox = W / 2, oy = (H + S) / 2, cs = Math.cos(turn), sn = Math.sin(turn), m = 1 - (1 - met) ** 3, r = Math.max(1, Math.round(S / 210)), n = to.length; px.fill(0);
    const P = from && m < 1 ? from : null;
    for (let i = 0; i < n; i += 4) {
      let x = to[i], y = to[i + 1], z = to[i + 2]; if (P) { const j = i % P.length; x = P[j] + m * (x - P[j]); y = P[j + 1] + m * (y - P[j + 1]); z = P[j + 2] + m * (z - P[j + 2]); }
      const X = cs * x + sn * z, Z = cs * z - sn * x, near = Math.max(0, Math.min(1, 0.5 + Z)), d = fill * 1.04 - y, C = d > 0.02 ? LIME : d > 0 ? EDGE : GREY, l = to[i + 3] * (0.45 + 0.75 * near), a = Math.min(255, 255 * (0.35 + 0.65 * near) * (d > 0 ? 1 : 0.8)) | 0;
      const v = (a << 24) | (Math.min(255, C[2] * l * 1.25) << 16) | (Math.min(255, C[1] * l * 1.25) << 8) | Math.min(255, C[0] * l * 1.25), sx = Math.round(ox + X * S), sy = Math.round(oy - y * S);
      if (sx < 0 || sy < 0 || sx + r > W || sy + r > H) continue;
      for (let q = 0; q < r; q++) for (let p = 0; p < r; p++) { const o = (sy + q) * W + sx + p; if ((px[o] >>> 24) <= a) px[o] = v; }
    }
    g.putImageData(img, 0, 0); if (!seen) { seen = true; c.classList.add('in'); }
  };
  raf = requestAnimationFrame(draw);
  return {
    points(P) { let w = 0; const R = []; for (let i = 0; i < P.length; i += 4) R.push(Math.hypot(P[i], P[i + 2])); R.sort((a, b) => a - b); w = 2 * R[Math.floor(0.98 * R.length)]; from = to; met = from ? 0 : 1; span = Math.max(from ? Math.min(span, w) : w, 0.3); to = P; },
    progress(p) { want = Math.max(want, p); },
    end() { cancelAnimationFrame(raf); c.remove(); },
  };
}
