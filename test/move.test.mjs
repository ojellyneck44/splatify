// The move from splattle.com to splatify.net: the old domain's saved data goes over in the fragment and comes back out
// on the new one, keys already there win, and the original address (hash) is restored.
import assert from 'node:assert/strict';
import { movedUrl, takeIn } from '../public/js/move.js';
const mem = init => { const m = new Map(Object.entries(init)); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const old = mem({ 'splatlet.v1': JSON.stringify([{ id: 'abc', token: 't0k' }]), 'splatlet.clear': '0.2', 'note': 'émoji ✓' });
const url = movedUrl(old, { search: '?x=1', hash: '#/s/abc' });
assert.ok(url.startsWith('https://splatify.net/?x=1#moved='), url);
const hash = url.slice(url.indexOf('#'));
const fresh = mem({ 'splatlet.clear': '0.5' }); let replaced = null;
assert.equal(takeIn(fresh, { hash, pathname: '/', search: '?x=1' }, { replaceState: (a, b, u) => { replaced = u; } }), true);
assert.equal(fresh.getItem('splatlet.v1'), old.getItem('splatlet.v1'));
assert.equal(fresh.getItem('note'), 'émoji ✓');
assert.equal(fresh.getItem('splatlet.clear'), '0.5', 'a key already on the new domain wins');
assert.equal(replaced, '/?x=1#/s/abc');
assert.equal(takeIn(fresh, { hash: '#/s/abc', pathname: '/', search: '' }, { replaceState() { throw new Error('no'); } }), false);
console.log('move ok');
