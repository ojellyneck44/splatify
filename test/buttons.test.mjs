// A button's modifier (.btn.ghost) must not also be a class of its own: one named .ghost for a canvas made every quiet button
// unseen and full-size, and Select covered the whole dashboard on phones (2026-12-24).
import { test } from 'node:test'; import assert from 'node:assert'; import { readFileSync } from 'node:fs';
test('no bare rule places what is also a button modifier', () => {
  const css = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const mods = new Set([...css.matchAll(/\.btn\.([a-z-]+)/g)].map(m => m[1])); assert.ok(mods.has('ghost'));
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const s of sel.split(','))
    if (mods.has(s.trim().replace(/^\./, '')) && s.trim()[0] === '.') assert.ok(!/position|opacity|inset/.test(body), `${s.trim()} {${body}}`);
});
