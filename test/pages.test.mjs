// The pages search engines read (scripts/pages.mjs): written out as they are in the script, each whole, linked and in the site map,
// and none of them saying what isn't so.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { files, homeLd, foot, SITE, SHOP_OPEN, DRAFT } from '../scripts/pages.mjs';
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), out = files(), pages = Object.keys(out).filter(f => f.endsWith('.html') && f !== '404.html'), home = read('public/index.html');
test('public/ has them as written here (npm run pages)', () => { for (const f in out) assert.equal(read(`public/${f}`), out[f], f); assert.ok(home.includes(homeLd) && home.includes(foot)); });
test('each has its own title, description and address, one h1, readable data, and is in the site map', () => {
  const seen = new Set(); for (const f of [...pages, 'index.html']) { const h = f === 'index.html' ? home : out[f], at = f === 'index.html' ? `${SITE}/` : `${SITE}/${f.slice(0, -5)}`, title = h.match(/<title>(.*?)<\/title>/)[1], desc = h.match(/name="description" content="(.*?)"/)[1];
    assert.ok(title.length <= 70, `${f}: title ${title.length}`); assert.ok(desc.length >= 100 && desc.length <= 170, `${f}: description ${desc.length}`); assert.ok(!seen.has(title)); seen.add(title);
    assert.equal(h.match(/rel="canonical" href="(.*?)"/)[1], at); assert.equal(h.match(/<h1/g).length, 1); JSON.parse(h.match(/ld\+json">(.*?)<\/script>/)[1]); const draft = DRAFT && /privacy|terms|contact/.test(f); assert.equal(out['sitemap.xml'].includes(`<loc>${at}</loc>`), !draft); assert.equal(h.includes('content="noindex"'), draft); }
});
test('every link inside leads to a page there is', () => { for (const f in out) for (const [, l] of out[f].matchAll(/href="(\/[^"#?]*)["#?]/g)) assert.ok(l === '/' || out[`${l.slice(1)}.html`] || read(`public${l}`), `${f} -> ${l}`); });
test('on the device is said where it matters, and no figurine is offered before it can be ordered', () => { for (const t of [home, out['on-device.html'], out['llms.txt']]) assert.match(t, /not in the cloud|no cloud|not a cloud|not use a cloud/i); if (!SHOP_OPEN) assert.match(out['figurines.html'], /Ordering isn’t open yet/); });
test('a shared scan stays out of search results, and the API out of crawlers', () => { assert.match(read('functions/s/[id].js'), /name="robots" content="noindex"/); assert.match(read('public/robots.txt'), /Disallow: \/api\//); });
test('the shop never opens on draft terms, and a filled-in page has no gap left', () => { assert.ok(!(SHOP_OPEN && DRAFT)); if (!DRAFT) for (const f of ['privacy.html', 'terms.html']) assert.ok(!out[f].includes('<mark>')); });
