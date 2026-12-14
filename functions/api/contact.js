// The contact page's form (scripts/pages.mjs /contact): emails the owner, with the sender's address to reply to. splatify.net takes no
// email of its own, and the owner's address stays private. POST { email, about, message, link, website } ; website: left empty by people.
import { authDb, rateOk, sameOrigin } from '../_lib/auth.js';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
export const ABOUT = ['An order', 'A scan of me I want removed', 'My data', 'Something broken', 'Something else'];

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  if (!env.DB || !env.RESEND_API_KEY || !env.OWNER_EMAIL) return json({ error: 'Messages can’t be sent just now. Please try again later.' }, 503);
  const b = await request.json().catch(() => ({})), line = (v, n) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);
  if (b.website) return json({ ok: true }); // a bot filled in the hidden field
  const email = line(b.email, 200), about = ABOUT.includes(b.about) ? b.about : 'Something else', message = String(b.message ?? '').trim().slice(0, 5000), link = line(b.link, 300);
  if (!/^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/.test(email)) return json({ error: 'That email address doesn’t look right.' }, 400);
  if (message.length < 5) return json({ error: 'Write a few words about what you need.' }, 400);
  const db = await authDb(env), ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!(await rateOk(db, `contact-ip:${ip}`, 5, 3600000)) || !(await rateOk(db, 'contact-all', 100, 86400000))) return json({ error: 'That’s a lot of messages. Please try again in an hour.' }, 429);
  const r = await fetch(env.RESEND_API || 'https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM || 'splatify <hello@splatify.net>', to: [env.OWNER_EMAIL], reply_to: email, subject: `splatify: ${about}`, text: `${message}\n\n${link ? `Link: ${link}\n` : ''}From: ${email}\n\nReply to this email to answer them.` }) }).catch(() => null);
  return r?.ok ? json({ ok: true }) : json({ error: 'That didn’t send. Please try again in a minute.' }, 502);
}
