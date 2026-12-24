// A shared splat's link, /s/<id>: the app's page with that splat's name and thumbnail as link-preview tags (Open Graph,
// read by messaging apps; the #/s/<id> link the app uses never reaches the server). The page then moves itself to
// #/s/<id>, where the app shows the splat.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function onRequestGet({ request, params, env }) {
  const id = String(params.id || '');
  const url = new URL(request.url);
  const page = await env.ASSETS.fetch(new URL('/', url));
  if (!/^[A-Za-z0-9_-]{22}$/.test(id)) return Response.redirect(new URL('/', url), 302);
  const job = await env.BUCKET.get(`jobs/${id}/job.json`).then(o => (o ? o.json() : null)).catch(() => null);
  const title = job ? `${job.name || 'A splat'} · splatify` : 'splatify';
  const text = job ? `${job.name || 'A splat'}: a 3D scene to spin round, made with splatify.` : 'Turn a short video into a 3D scene you can spin.';
  const tags = [
    '<meta name="robots" content="noindex">', // a scan shared by link is for whoever has the link, not for search results
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="splatify">`,
    `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(text)}">`,
    `<meta property="og:url" content="${esc(`${url.origin}/s/${id}`)}">`,
    ...(job ? [`<meta property="og:image" content="${esc(`${url.origin}/api/jobs/${id}/thumb.jpg`)}">`] : []),
    `<meta name="twitter:card" content="${job ? 'summary_large_image' : 'summary'}">`,
    `<script>history.replaceState(null, '', '/#/s/' + location.pathname.split('/')[2]); document.title = 'splatify'</script>`, // the same words for every splat: public/_headers allows it by its hash; the title's for previews only: the app keeps one title
  ].join('');
  const res = new HTMLRewriter()
    .on('meta[name="twitter:card"], meta[name="description"], link[rel="canonical"], script[type="application/ld+json"]', { element: e => { e.remove(); } }) // the home page's too
    .on('meta[property^="og:"]', { element: e => { e.remove(); } }) // the home page's own, replaced by this splat's
    .on('title', { element: e => { e.setInnerContent(title); } })
    .on('head', { element: e => { e.append(tags, { html: true }); } })
    .transform(page);
  const h = new Headers(res.headers); h.set('cache-control', 'no-cache');
  return new Response(res.body, { status: 200, headers: h });
}
