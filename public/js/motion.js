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

// Phones: the sheet slides up from the bottom edge it sits on. Wider screens: it grows out of the control that opened it.
// Either way its contents are there from the first frame (they faded in 0.2 s late, so an empty slab flew in), and the dimmed
// page behind it fades with it (app.css: dialog.sheet::backdrop) instead of snapping (audit, 2026-12-15).
const phone = () => matchMedia('(max-width: 767px)').matches;
export function openSheet(dlg) {
  dlg._closing?.progress(1); // still folding away: finish that first
  const origin = tapRect(), opener = lastTap?.el;
  dlg._opener = opener;
  dlg.classList.remove('closing');
  dlg.showModal();
  const g = G();
  if (!g) return;
  const r = dlg.getBoundingClientRect(), kids = [...dlg.children];
  if (origin && !phone()) g.timeline({ onComplete: () => g.set([dlg, ...kids], { clearProps: 'transform,opacity' }) })
    .fromTo(dlg, { ...over(origin, r), opacity: 0.6 }, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1, duration: 0.34, ease: 'expo.out' }, 0)
    .fromTo(kids, { opacity: 0 }, { opacity: 1, duration: 0.18, ease: 'power1.out' }, 0);
  else g.fromTo(dlg, { y: Math.min(r.height, innerHeight * 0.6) }, { y: 0, duration: 0.32, ease: 'expo.out', clearProps: 'transform' });
}

export function closeSheet(dlg) {
  const g = G(), opener = dlg._opener, r = dlg.getBoundingClientRect();
  const origin = opener?.isConnected && opener.offsetParent ? opener.getBoundingClientRect() : null;
  if (dlg._closing) return; // a second tap on Close started the fold over
  if (!g || !dlg.open) return dlg.close();
  dlg.classList.add('closing'); // the backdrop fades out alongside
  const done = () => { dlg._closing = null; dlg.close(); dlg.classList.remove('closing'); g.set([dlg, ...dlg.children], { clearProps: 'all' }); };
  if (origin && origin.width && !phone()) {
    dlg._closing = g.timeline({ onComplete: done })
      .to([...dlg.children], { opacity: 0, duration: 0.1 }, 0)
      .to(dlg, { ...over(origin, r), opacity: 0, duration: 0.24, ease: 'power2.in' }, 0);
  } else dlg._closing = g.to(dlg, { y: r.height, duration: 0.22, ease: 'power2.in', onComplete: done });
}

// A row or control gives a little under the finger and comes back: evenly (a squash flattened its text) and without a spring (a tap was a second of wobble).
addEventListener('pointerdown', e => {
  const t = e.target.closest?.('.row-link, .btn, .method-opt, .nav-row, .mp-opt, .account-btn, .mac-pill, .rq-list label'), g = G();
  if (!t || !g || e.button) return;
  g.to(t, { scale: 0.97, duration: 0.1, ease: 'power2.out', overwrite: 'auto' });
  const up = () => { g.to(t, { scale: 1, duration: 0.15, ease: 'power2.out', overwrite: 'auto', clearProps: 'transform' }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => t.removeEventListener(n, up)); };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => t.addEventListener(n, up));
}, { passive: true });

// Page change: the tapped row's shape opens into the page (its edges on separate curves), and Back folds it home.
export function openFrom(page, rect) {
  const g = G();
  if (!g) return;
  // a quick fade (in from the side going back): revealing it from the tapped row's shape left the screen dark around it while the
  // home page had already gone, and its parts came in one by one over a second (audit, 2026-12-15)
  if (!rect) return g.fromTo(page, { x: 24, opacity: 0 }, { x: 0, opacity: 1, duration: 0.25, ease: 'power2.out', clearProps: 'all' });
  g.fromTo(page, { opacity: 0.25, y: 8 }, { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'opacity,transform' });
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
  g.to(c, { ...to, duration: into ? 0.4 : 0.3, ease: 'expo.out', /* moving from the first frame: a slow start looked like nothing happening */ onUpdate: set, onComplete: () => {
    if (into) { el.style.clipPath = ''; return done(); }
    // back in the card the picture is framed anew: it jumped in one frame, so it comes up from dim instead (the clip stays on meanwhile, which keeps the viewer drawing)
    change(); const cv = el.querySelector('canvas'); el.style.clipPath = `inset(0px round ${c.rad}px)`;
    if (!cv) { el.style.clipPath = ''; return done(); }
    g.fromTo(cv, { opacity: 0.35 }, { opacity: 1, duration: 0.2, ease: 'power1.out', onComplete: () => { g.set(cv, { clearProps: 'opacity' }); el.style.clipPath = ''; done(); } });
  } });
}

// A <details> that opens and closes by growing and shrinking: it appeared or vanished in one frame and everything under it jumped
// (audit, 2026-12-15). Its arrow turns at the start (.closing), not after. Call from the summary's click.
export function fold(details, e) {
  const g = G(); if (!g || details._folding) return;
  e.preventDefault();
  const sum = details.querySelector(':scope > summary'), shut = () => sum.offsetHeight + parseFloat(getComputedStyle(sum).marginTop) + parseFloat(getComputedStyle(sum).marginBottom);
  const from = details.offsetHeight, opening = !details.open;
  if (opening) details.open = true; else details.classList.add('closing');
  const to = opening ? details.offsetHeight : shut();
  const rows = opening ? [...details.querySelectorAll(':scope > .day-rows > li, :scope > .mp-opts > *')].filter(r => r.getBoundingClientRect().top < innerHeight + 80).slice(0, 14) : [];
  if (rows.length) g.fromTo(rows, { y: i => -Math.min(90, 36 + 14 * i), opacity: 0 }, { y: 0, opacity: 1, duration: 0.42, ease: 'expo.out', stagger: 0.028, clearProps: 'transform,opacity' });
  details._folding = g.fromTo(details, { height: from, overflow: 'hidden' }, { height: to, duration: opening ? 0.28 : 0.22, ease: opening ? 'power2.out' : 'power2.in', onComplete: () => {
    if (!opening) details.open = false; details.classList.remove('closing'); g.set(details, { clearProps: 'height,overflow' }); details._folding = null; } });
}

addEventListener('click', e => { const s = e.target.closest?.('details.drop > summary'); if (s) fold(s.parentElement, e); });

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
