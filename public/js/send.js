// One file to the server, saying how far it's got (fetch can't). It gives up after `quiet` ms with nothing moving, so a
// dead connection is tried again instead of waited on. Resolves with the answer, or rejects when there was none.
export function sendFile(url, body, { type, headers = {}, onProgress = () => {}, quiet = 60e3 } = {}) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); let t;
    const gone = () => { clearTimeout(t); rej(new Error('The connection dropped.')); }, alive = () => { clearTimeout(t); t = setTimeout(() => { x.abort(); gone(); }, quiet); };
    x.open('PUT', url); x.setRequestHeader('content-type', type); for (const k in headers) x.setRequestHeader(k, headers[k]);
    x.upload.onprogress = e => { alive(); onProgress(e.loaded, e.total || body.size || 0); };
    x.onload = () => { clearTimeout(t); let b = {}; try { b = JSON.parse(x.responseText); } catch {} res({ ok: x.status >= 200 && x.status < 300, status: x.status, error: b.error }); };
    x.onerror = gone; x.onabort = gone; alive(); x.send(body);
  });
}

// The same, tried up to four times. A refusal (4xx) isn't tried again, unless `done` finds the file did arrive and only the answer was lost.
export async function sendSure(url, body, opts = {}, { tries = 4, wait = 1500, done = async () => false, send = sendFile } = {}) {
  for (let a = 1; ; a++) {
    const r = await send(url, body, opts).catch(() => null);
    if (r?.ok) return;
    if (r && r.status < 500 && r.status !== 429) { if (a > 1 && await done().catch(() => false)) return; throw new Error(r.error || 'The splat was refused.'); }
    if (a >= tries) throw new Error('The connection dropped while uploading the splat.'); // not Friendly: the run is kept, and the next visit carries on from its last checkpoint
    await new Promise(k => setTimeout(k, wait * a));
  }
}
