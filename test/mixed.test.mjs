// A page that got old and new files together loads itself again, once, and never over a splat being made
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import vm from 'node:vm';
const src = readFileSync(new URL('../public/js/mixed.js', import.meta.url), 'utf8');
const page = (busy = false) => { const on = {}, kept = {}, p = { n: 0, on }; vm.runInNewContext(src, { Date, navigator: { onLine: true }, document: { body: { dataset: { mac: busy ? 'busy' : 'on' } } }, location: { reload: () => p.n++ }, setTimeout: f => f(), sessionStorage: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }, addEventListener: (k, f) => { on[k] = f; } }); return p; };
for (const m of ["The requested module './a.js' does not provide an export named 'slots'", "Importing binding name 'slots' is not found.", 'Failed to fetch dynamically imported module: x', "The requested module './a.js' doesn't provide an export named: 'slots'", 'Importing a module script failed.']) { const p = page(); p.on.unhandledrejection({ reason: { message: m } }); assert.equal(p.n, 1, m); p.on.unhandledrejection({ reason: { message: m } }); assert.equal(p.n, 1, 'only once'); }
{ const p = page(); p.on.error({ target: { src: 'https://splatify.net/js/app.js?v=1' } }); assert.equal(p.n, 1); }
{ const p = page(); p.on.unhandledrejection({ reason: { message: 'out of memory' } }); p.on.error({ message: 'x is not a function', target: {} }); p.on.unhandledrejection({}); assert.equal(p.n, 0, 'other faults are left alone'); }
{ const p = page(); p.on.error({ message: 'Cannot set properties of null', filename: 'https://splatify.net/js/app.js?v=1', target: {} }); assert.equal(p.n, 1, 'app.js of another release than the page'); }
{ const p = page(true); p.on.error({ message: "does not provide an export named 'x'" }); assert.equal(p.n, 0, 'not over a splat being made'); }
console.log('mixed ok');
