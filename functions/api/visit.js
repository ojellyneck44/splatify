// Visit counts (npm run visits reads them): how many, on which page, sent by which site, each day. Only totals are kept: no
// cookie, address, browser or scan is written down. The lists are fixed, so nobody can fill the table with made-up names.
import PAGES from '../_lib/pages.js';
const WHAT = new Set(['view', 'new', 'back', 'start', 'made']), PAGE = new Set(['home', 'scan', 'embed', ...PAGES]);
export const REFS = ['direct', 'other', 'google', 'bing', 'duckduckgo', 'chatgpt', 'claude', 'perplexity', 'gemini', 'reddit', 'tiktok', 'instagram', 'youtube', 'pinterest', 'facebook', 'x', 'linkedin', 'github', 'hn', 'producthunt', 'embed', 'email'];
const REF = new Set(REFS); let ready = false;
export async function onRequestPost({ request, env }) {
  const b = await request.json().catch(() => null), done = new Response(null, { status: 204 });
  if (!b || !WHAT.has(b.what) || !PAGE.has(b.page)) return new Response(null, { status: 400 });
  if (!env.DB || /headless|bot|crawl|spider/i.test(request.headers.get('user-agent') || 'bot')) return done;
  if (!ready) { await env.DB.prepare('CREATE TABLE IF NOT EXISTS visits (day TEXT, what TEXT, page TEXT, ref TEXT, n INTEGER NOT NULL, PRIMARY KEY (day, what, page, ref))').run(); ready = true; }
  await env.DB.prepare('INSERT INTO visits (day, what, page, ref, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT (day, what, page, ref) DO UPDATE SET n = n + 1').bind(new Date().toISOString().slice(0, 10), b.what, b.page, REF.has(b.ref) ? b.ref : 'other').run();
  return done;
}
