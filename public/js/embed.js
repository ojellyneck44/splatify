// A splat inside someone else's page (functions/embed/[id].js): a picture until it's asked for, then the app's own viewer.
import { visit } from './visit.js?v=1';
const el = document.getElementById('em'), say = document.getElementById('em-say'), { id, ext } = el.dataset;
if (id) {
  visit('embed');
  document.getElementById('em-play').addEventListener('click', async e => {
    e.currentTarget.remove(); say.hidden = false; say.textContent = 'Loading the 3D scan…';
    const failed = () => { say.hidden = false; say.innerHTML = `<span>This browser can’t show it here. <a href="/s/${id}" target="_blank" rel="noopener">Open it on splatify</a></span>`; };
    try {
      const { mountViewer } = await import('./viewer.js?v=19');
      await mountViewer(el, { sogUrl: `/api/jobs/${id}/splat.${ext}`, filename: `splat.${ext}`, viewUrl: `/api/jobs/${id}/view.json`, video: false, onReady: () => { say.hidden = true; document.getElementById('em-thumb').remove(); }, onError: failed });
    } catch { failed(); }
  });
}
