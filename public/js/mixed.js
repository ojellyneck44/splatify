// For some seconds after a release the site can hand out old and new files side by side; a page that got such a mix stopped for good on "Making the model…"
// (2026-12-28). It loads itself again after 4 seconds, once a minute at most, and never while this tab makes a splat. A plain script, so it runs whatever is wrong with the rest.
(() => {
  const MIX = /(does not|doesn.t) provide an export|binding name .* (is )?not found|dynamically imported module|importing a module script failed/i;
  const again = () => { try { const t = +sessionStorage.getItem('splatlet.again') || 0; if (Date.now() - t < 60e3 || !navigator.onLine) return; sessionStorage.setItem('splatlet.again', Date.now()); } catch { return; } setTimeout(() => { if (document.body.dataset.mac !== 'busy') location.reload(); }, 4000); };
  addEventListener('unhandledrejection', e => { if (MIX.test(e.reason?.message || '')) again(); });
  addEventListener('error', e => { if (MIX.test(e.message || '') || /\/js\/app\.js/.test(e.filename || '') && document.readyState !== 'complete' /* app.js of one release on the page of another */ || /\/js\/app\.js/.test(e.target?.src || '')) again(); }, true);
})();
