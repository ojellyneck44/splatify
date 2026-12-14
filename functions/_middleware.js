// One address for search engines: the guides and share links on the app's other hosts go to splatify.net. Not the API (the Mac
// worker and phones mid-run still call it there), and not the app's own page "/": public/js/move.js sends that one on,
// because it has to bring the browser's saved splats with it. Runs only for the paths in public/_routes.json.
const OTHER = new Set(['www.splatify.net', 'splatlet.pages.dev', 'splattle.com', 'www.splattle.com']);
export function onRequest({ request, next }) {
  const u = new URL(request.url);
  if (!OTHER.has(u.hostname) || u.pathname === '/' || u.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method)) return next();
  return Response.redirect(`https://splatify.net${u.pathname}${u.search}`, 301);
}
