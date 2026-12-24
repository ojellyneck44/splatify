// Both pages' line to Swift: say(), errors passed on, and one fix. WebKit hands an app's scheme handler an empty body when a page sends a
// Blob, so its bytes are sent instead; it also never reports upload progress there, and send.js takes 60 quiet seconds for a dead
// connection: the app's own timeout decides that, so a pulse stands in.
window.say = (type, data = {}) => window.webkit.messageHandlers.engine.postMessage({ type, ...data });
for (const k of ['log', 'warn', 'error']) { const old = console[k]; console[k] = (...a) => { old(...a); say('log', { level: k, text: a.map(x => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ').slice(0, 2000) }); }; }
addEventListener('error', e => say('log', { level: 'error', text: `${e.message} ${e.filename}:${e.lineno}` }));
addEventListener('unhandledrejection', e => say('log', { level: 'error', text: `unhandled: ${e.reason?.message || e.reason}` }));
const send0 = XMLHttpRequest.prototype.send, fetch0 = window.fetch;
window.fetch = async (u, o) => (o?.body instanceof Blob ? fetch0(u, { ...o, body: await o.body.arrayBuffer() }) : fetch0(u, o));
XMLHttpRequest.prototype.send = function (body) {
  if (!(body instanceof Blob)) return send0.call(this, body);
  const t = setInterval(() => this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 0, total: body.size })), 10000);
  this.addEventListener('loadend', () => clearInterval(t)); body.arrayBuffer().then(b => { if (this.readyState === 1) send0.call(this, b); });
};
