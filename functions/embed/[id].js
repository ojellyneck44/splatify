// /embed/<id>: one finished splat in a frame, for anyone's website (the code to paste is copied from the splat's own page,
// js/app.js). It opens as a picture with a play button: the 3D engine and the splat only load once someone asks.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export async function onRequestGet({ request, params, env }) {
  const id = String(params.id || ''), ok = /^[A-Za-z0-9_-]{22}$/.test(id);
  const job = ok ? await env.BUCKET.get(`jobs/${id}/job.json`).then(o => (o ? o.json() : null)).catch(() => null) : null, there = job?.status === 'ready';
  const page = await env.ASSETS.fetch(new URL('/embed', request.url)), name = there ? job.name || 'A 3D scan' : '';
  const res = new HTMLRewriter()
    .on('title', { element: e => { e.setInnerContent(there ? `${name} in 3D` : 'splatify'); } })
    .on('#em', { element: e => { if (there) { e.setAttribute('data-id', id); e.setAttribute('data-ext', job.format === 'ply' ? 'ply' : 'sog'); e.setAttribute('aria-label', `3D scan: ${name}`); } else e.setInnerContent('<p class="em-gone">This 3D scan isn’t here any more.</p>', { html: true }); } })
    .on('#em-name', { element: e => { e.setInnerContent(name); } })
    .on('#em-thumb', { element: e => { e.setAttribute('src', esc(`/api/jobs/${id}/thumb.jpg`)); } })
    .transform(page);
  const h = new Headers(res.headers); h.set('cache-control', 'no-cache');
  return new Response(res.body, { status: there ? 200 : 404, headers: h });
}
