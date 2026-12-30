// Questions that stop something from being lost, as one of the site's own sheets. Resolves with the pressed button's key; null when it was only closed.
import { openSheet, closeSheet } from './motion.js?v=9';
export function ask({ title, text, buttons }) { // buttons: [key, words, kind ('primary', 'danger' or 'ghost')], the safe one first: it has the focus
  return new Promise(res => {
    const d = document.createElement('dialog'), h = document.createElement('h2'), p = Object.assign(document.createElement('p'), { className: 'muted', textContent: text }), row = Object.assign(document.createElement('div'), { className: 'actions' });
    d.className = 'sheet small'; h.id = 'ask-title'; p.id = 'ask-text'; h.textContent = title; d.setAttribute('aria-labelledby', h.id); d.setAttribute('aria-describedby', p.id);
    let said = null; const shut = k => { said = k; closeSheet(d); };
    for (const [k, words, kind] of buttons) { const b = Object.assign(document.createElement('button'), { type: 'button', className: `btn big ${kind || ''}`, textContent: words }); b.addEventListener('click', () => shut(k)); row.append(b); }
    d.append(h, p, row); d.addEventListener('cancel', e => { e.preventDefault(); shut(null); }); d.addEventListener('click', e => { if (e.target === d) shut(null); });
    d.addEventListener('close', () => { d.remove(); res(said); }); document.body.append(d); openSheet(d); row.firstChild.focus();
  });
}
// Work on the page that isn't kept yet: leave() asks about it and says whether the page may go. js/app.js asks it before every other page
export const unsaved = { leave: null, any: null }; // any(): is there something to lose right now
