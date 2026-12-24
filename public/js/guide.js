// The short tour for someone new (2026-12-14): five cards before their first scan, opened again any time from "How it works".
// The long list of tips stays in the New splat sheet; this is the order things happen in, one thing at a time.
import { openSheet, closeSheet, anim } from './motion.js?v=9';
const KEY = 'splatlet.guide';
export const guideSeen = () => !!localStorage.getItem(KEY);

const CARDS = [
  ['Film it, and it turns 3D', `<p>You film someone or something for about a minute. splatify turns the video into a splat: a 3D picture you can spin, share and make a model from.</p>
    <p class="muted">It’s made on your own phone or computer, so there’s nothing to install. The first one takes some patience; this tour takes a minute.</p>`],
  ['Get ready to film', `<ul class="guide-list">
    <li><b>They stand still, you walk.</b> Feet planted, looking straight ahead the whole time. If they turn to follow you, their face comes out blurred.</li>
    <li><b>Arms a little away from the body.</b> A hand’s width is enough.</li>
    <li><b>Room to walk all the way round,</b> about two big steps from them.</li>
    <li><b>Even light, and a busy background.</b> Outdoors in shade, or a room with furniture. Not a blank wall.</li></ul>`],
  ['Walk three slow laps', `<div class="guide-laps"></div>
    <p>Keep all of them in the picture, head to toe, and walk about half as fast as feels natural.</p>
    <p class="muted">The high lap matters most for people: it’s the only one that sees the top of the head.</p>`],
  ['Choose where it’s made', `<ul class="guide-list">
    <li><b>On a computer: best for people.</b> Faces come out sharper. Film on your phone, choose <b>Another device</b>, and open the link on a computer with Chrome or Edge.</li>
    <li><b>On this phone: easiest.</b> Good for things. Keep splatify open with the screen on until it’s done.</li></ul>
    <p class="muted">Not sure? Leave the choices as they are.</p>`],
  ['Then let it work', `<ol class="guide-next"><li>It sends pictures from your video: a minute or two.</li><li>It makes the splat: usually 10 to 30 minutes, depending on the device. You can watch.</li><li>Spin it round and check the face, the back and the top.</li><li data-fig hidden>If you love it, order it as a figurine.</li></ol>
    <p class="muted">Came out rough? Film again, slower: walking too fast is what blurs it.</p>`],
];

// done(start): start is true when they chose to go on to a scan.
export function openGuide({ figurines = false, autoStart = true, done = () => {} } = {}) {
  document.getElementById('guide')?.remove();
  const d = document.createElement('dialog'); d.id = 'guide'; d.className = 'sheet small guide'; d.setAttribute('aria-labelledby', 'guide-title');
  d.innerHTML = `<div class="sheet-head"><p class="guide-n" id="guide-n"></p><button class="icon-btn" type="button" data-skip aria-label="Close the tour"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="guide-card" id="guide-card" aria-live="polite"></div>
    <div class="actions row"><button class="btn big" type="button" data-back>Back</button><button class="btn big primary" type="button" data-next>Next</button></div>`;
  document.body.append(d); let i = 0; const q = s => d.querySelector(s), card = q('#guide-card');
  const end = start => { localStorage.setItem(KEY, String(Date.now())); closeSheet(d); d.addEventListener('close', () => { d.remove(); done(start); }, { once: true }); };
  const paint = by => {
    const [title, html] = CARDS[i]; q('#guide-n').textContent = `${i + 1} of ${CARDS.length}`; card.innerHTML = `<h2 id="guide-title" tabindex="-1">${title}</h2>${html}`;
    const at = card.querySelector('.guide-laps'); if (at) for (const x of document.querySelectorAll('#tips-fold .laps, #tips-fold .laps-tip .laps-key')) at.append(x.cloneNode(true)); // the same drawing as the New splat sheet's
    const fig = card.querySelector('[data-fig]'); if (fig) fig.hidden = !figurines;
    q('[data-back]').textContent = i ? 'Back' : 'Skip the tour'; q('[data-next]').textContent = i === CARDS.length - 1 ? (autoStart ? 'Start a scan' : 'Done') : 'Next';
    if (by) { anim(card, { opacity: 0, x: 24 * by }, { opacity: 1, x: 0, duration: 0.25 }); card.querySelector('h2').focus(); }
  };
  q('[data-next]').addEventListener('click', () => { if (i === CARDS.length - 1) end(autoStart); else { i++; paint(1); } });
  q('[data-back]').addEventListener('click', () => { if (i) { i--; paint(-1); } else end(autoStart); });
  q('[data-skip]').addEventListener('click', () => end(false)); d.addEventListener('cancel', e => { e.preventDefault(); end(false); });
  paint(0); openSheet(d);
}

// Focused filming guide without forcing the 5-card tour or auto-starting a scan.
export function openFilmingGuide() {
  document.getElementById('guide')?.remove();
  const d = document.createElement('dialog'); d.id = 'guide'; d.className = 'sheet small guide'; d.setAttribute('aria-labelledby', 'guide-title');
  d.innerHTML = `<div class="sheet-head"><p class="guide-n">Filming guide</p><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="guide-card"><h2 id="guide-title">How to film someone well</h2>
      <div class="guide-laps"></div>
      <ul class="guide-list">
        <li><b>They stand still, you walk.</b> Feet planted, looking straight ahead the whole time.</li>
        <li><b>Arms a little away from the body</b> so hands don’t blend into the jacket or waist.</li>
        <li><b>Walk three slow laps:</b> eye level, high above their head tilted down, and low tilted up.</li>
        <li><b>Even light and a busy background.</b> Shade outdoors or a furnished room, not a blank wall.</li>
      </ul>
    </div>
    <div class="actions"><button class="btn big primary" type="button" data-close>Got it</button></div>`;
  document.body.append(d);
  const at = d.querySelector('.guide-laps');
  if (at) for (const x of document.querySelectorAll('#tips-fold .laps, #tips-fold .laps-tip .laps-key')) at.append(x.cloneNode(true));
  const finish = () => { closeSheet(d); d.addEventListener('close', () => d.remove(), { once: true }); };
  d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', finish));
  d.addEventListener('cancel', e => { e.preventDefault(); finish(); });
  openSheet(d);
}
