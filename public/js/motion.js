// Motion, after Any Day Now's app (GSAP + Flip; Animate.css for one-word cues). Everything is optional:
// with reduced motion, or before GSAP loads, things simply appear.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const G = () => (reduced() ? null : globalThis.gsap);
const F = () => (reduced() ? null : globalThis.Flip);
addEventListener('DOMContentLoaded', () => {
  if (globalThis.gsap && globalThis.Flip) gsap.registerPlugin(Flip);
  globalThis.gsap?.ticker.lagSmoothing(0); // by the clock: GSAP counts a frame over 500 ms as 33 ms, so behind a slow splat closing a sheet took 8 s (2026-12-14)
});

// Where the last tap landed: sheets grow out of the control that opened them and fold back into it.
let lastTap = null;
addEventListener('click', e => { const el = e.target.closest?.('button, a, label'); if (el) lastTap = { el, t: performance.now() }; }, true);
const tapRect = () => (lastTap && performance.now() - lastTap.t < 900 && lastTap.el.isConnected ? lastTap.el.getBoundingClientRect() : null);
const over = (a, b) => ({ x: a.left - b.left, y: a.top - b.top, scaleX: a.width / b.width, scaleY: a.height / b.height, transformOrigin: '0 0' });

export function openSheet(dlg) {
  dlg._closing?.progress(1); // still folding away: finish that first
  const origin = tapRect(), opener = lastTap?.el;
  dlg._opener = opener;
  dlg.showModal();
  const g = G(), kids = [...dlg.children];
  if (!g) return;
  const r = dlg.getBoundingClientRect(), radius = getComputedStyle(dlg).borderTopLeftRadius;
  const reset = () => g.set([dlg, ...kids], { clearProps: 'transform,opacity,borderRadius' });
  if (origin) {
    const o = over(origin, r);
    g.timeline({ onComplete: reset })
      .fromTo(dlg, { ...o, borderRadius: origin.height / 2 / o.scaleY }, { x: 0, scaleX: 1, duration: 0.42, ease: 'expo.out' }, 0)
      .to(dlg, { y: 0, scaleY: 1, borderRadius: radius, duration: 0.56, ease: 'expo.out' }, 0.05)
      .fromTo(kids, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.34, stagger: 0.03, ease: 'power2.out' }, 0.2);
  } else g.fromTo(dlg, { y: r.height }, { y: 0, duration: 0.5, ease: 'expo.out', clearProps: 'transform' });
}

export function closeSheet(dlg) {
  const g = G(), opener = dlg._opener, r = dlg.getBoundingClientRect();
  const origin = opener?.isConnected && opener.offsetParent ? opener.getBoundingClientRect() : null;
  if (dlg._closing) return; // a second tap on Close started the fold over
  if (!g || !dlg.open) return dlg.close();
  const done = () => { dlg._closing = null; dlg.close(); g.set([dlg, ...dlg.children], { clearProps: 'all' }); };
  if (origin && origin.width) {
    dlg._closing = g.timeline({ onComplete: done })
      .to([...dlg.children], { opacity: 0, duration: 0.1 }, 0)
      .to(dlg, { ...over(origin, r), borderRadius: origin.height / 2, duration: 0.24, ease: 'power2.in' }, 0);
  } else dlg._closing = g.to(dlg, { y: r.height, duration: 0.22, ease: 'power2.in', onComplete: done });
}

// A row or control gives a little under the finger, wider than tall like something soft, and springs back.
addEventListener('pointerdown', e => {
  const t = e.target.closest?.('.row-link, .btn, .method-opt, .nav-row, .mp-opt, .day summary, .account-btn, .mac-pill, .rq-list label'), g = G();
  if (!t || !g || e.button) return;
  g.to(t, { scaleX: 0.975, scaleY: 0.955, duration: 0.18, ease: 'power2.out', overwrite: 'auto' });
  const up = () => { g.to(t, { scaleX: 1, scaleY: 1, duration: 0.6, ease: 'elastic.out(1, 0.45)', overwrite: 'auto', clearProps: 'transform' }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => t.removeEventListener(n, up)); };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => t.addEventListener(n, up));
}, { passive: true });

// Page change: the tapped row's shape opens into the page (its edges on separate curves), and Back folds it home.
export function openFrom(page, rect) {
  const g = G();
  if (!g) return;
  const r = page.getBoundingClientRect(), vh = innerHeight;
  if (!rect) return g.fromTo(page, { x: 40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.45, ease: 'expo.out', clearProps: 'all' });
  const c = { t: rect.top - r.top, r: r.right - rect.right, b: Math.max(0, r.bottom - rect.bottom), l: rect.left - r.left, rad: 10 };
  const set = () => { page.style.clipPath = `inset(${c.t}px ${c.r}px ${c.b}px ${c.l}px round ${c.rad}px)`; };
  set();
  g.timeline({ onComplete: () => { page.style.clipPath = ''; } })
    .to(c, { t: 0, duration: 0.52, ease: 'expo.out', onUpdate: set }, 0)
    .to(c, { l: 0, r: 0, duration: 0.6, ease: 'expo.out', onUpdate: set }, 0.03)
    .to(c, { b: -vh, duration: 0.66, ease: 'power4.inOut', onUpdate: set }, 0)
    .to(c, { keyframes: [{ rad: 38, ease: 'sine.out' }, { rad: 0, ease: 'sine.inOut' }], duration: 0.66, onUpdate: set }, 0)
    .fromTo(page.children, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.05, ease: 'power2.out', clearProps: 'all' }, 0.12);
}
export function settleIn(els) {
  const g = G();
  if (g && els.length) g.fromTo(els, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.45, stagger: 0.04, ease: 'expo.out', clearProps: 'all' });
}

// Smooth reveal for folding menus, checkboxes flying in, and action bars.
export function anim(els, from, to = {}) {
  const g = G(), list = [...(els?.length != null ? els : [els])].filter(Boolean);
  if (!g || !list.length) return;
  return g.fromTo(list, from, { duration: 0.32, ease: 'expo.out', clearProps: 'transform,opacity', ...to });
}

// The viewer into full screen and back: laid out at its new size at once (one new canvas, not one a frame), and its edges
// cut from where it was to where it goes. change(): the switch itself. Calls done() when it's over.
export function fullScreen(el, into, change, done = () => {}) {
  const g = G(), edges = r => ({ t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, l: r.left });
  if (!g) { change(); return done(); }
  // Where it goes back to: where it was when it went in (the page can't scroll meanwhile). Measured by undoing the switch for a moment
  // instead, the owner's iPhone got it wrong: nothing moved for 0.8 s, then it jumped back (screen recording, 2026-12-14).
  const small = el.getBoundingClientRect(); if (into) el._card = { r: small, w: innerWidth, h: innerHeight };
  let back = !into && el._card?.w === innerWidth && el._card?.h === innerHeight ? el._card.r : null;
  if (!into && !back) { change(); back = el.getBoundingClientRect(); change(); } // turned round meanwhile
  const c = into ? { ...edges(small), rad: 22 } : { t: 0, r: 0, b: 0, l: 0, rad: 0 }, to = into ? { t: 0, r: 0, b: 0, l: 0, rad: 0 } : { ...edges(back), rad: 22 };
  const set = () => { el.style.clipPath = `inset(${c.t}px ${c.r}px ${c.b}px ${c.l}px round ${c.rad}px)`; };
  if (into) change();
  set();
  g.to(c, { ...to, duration: into ? 0.4 : 0.3, ease: 'expo.out', /* moving from the first frame: a slow start looked like nothing happening */ onUpdate: set, onComplete: () => { if (!into) change(); el.style.clipPath = ''; done(); } });
}

// Lists reflow with Flip.
export function flip(targets, change, opts = {}) {
  const f = F();
  if (!f) return change();
  const state = f.getState(targets);
  change();
  return f.from(state, { duration: 0.5, ease: 'expo.out', absolute: true, ...opts });
}

// One-shot Animate.css cue, e.g. headShake for "no".
export function cue(el, name) {
  if (!el || reduced()) return;
  el.classList.remove('animate__animated', `animate__${name}`);
  void el.offsetWidth;
  el.classList.add('animate__animated', `animate__${name}`);
  el.addEventListener('animationend', () => el.classList.remove('animate__animated', `animate__${name}`), { once: true });
}

// Number rolls (ETA, counts) instead of jumping.
export function roll(el, to, fmt) {
  const g = G(), from = Number(el.dataset.v ?? to);
  el.dataset.v = to;
  if (!g || from === to) { el.textContent = fmt(to); return; }
  const o = { v: from };
  g.to(o, { v: to, duration: 0.8, ease: 'power2.out', onUpdate: () => { el.textContent = fmt(o.v); } });
}
