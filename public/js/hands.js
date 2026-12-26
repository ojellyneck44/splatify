// More hands for making a model (js/mesh-worker.js): the parts that don't wait for each other go to a few workers at once, on a phone's other
// cores (the owner's iPhone took 3 to 4 minutes for a figurine on one, 2026-12-24). The results are the same to the last bit; if a worker
// can't start, dies or goes quiet, its work is done here instead, one part after another.
import { depthView, fuseSlab, inTurn } from './mesh.js?v=33';
import { paintView } from './texture.js?v=54';
import { locksIn } from './hair.js?v=12';
export const FNS = { depthView, fuseSlab, paintView, locksIn };
const QUIET = 60e3; // no answer for this long: they aren't coming

export function hands(count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))) {
  let dead = false, ids = 0, watch = 0; const queue = [], waiting = new Map(), W = [];
  const fail = why => { if (dead) return; dead = true; clearTimeout(watch); for (const w of W) w.worker.terminate(); const all = new Set([...waiting.values(), ...queue].map(j => j.group)); waiting.clear(); queue.length = 0; for (const g of all) g.no(new Error(why)); };
  const quiet = () => { clearTimeout(watch); if (waiting.size) watch = setTimeout(() => fail('the helpers went quiet'), QUIET); };
  const post = (w, j) => { // what a group shares goes to a worker once, with the first of its jobs there
    const first = !w.has.has(j.group.id); w.has.add(j.group.id); w.busy++; const id = ++ids; waiting.set(id, { ...j, w });
    w.worker.postMessage({ id, group: j.group.id, fn: j.group.fn, shared: first ? j.group.shared : undefined, job: j.job }); quiet();
  };
  const next = () => { for (const w of W) while (!w.busy) { const at = queue.findIndex(j => W.indexOf(w) < j.group.within); if (at < 0) break; post(w, queue.splice(at, 1)[0]); } };
  const start = () => { while (W.length < count) {
    const w = { worker: new Worker(new URL('./hands-worker.js?v=10', import.meta.url), { type: 'module' }), busy: 0, has: new Set() }; W.push(w);
    w.worker.onerror = e => { e.preventDefault?.(); fail(e.message || 'a helper stopped'); };
    w.worker.onmessage = ({ data }) => { const j = waiting.get(data.id); if (!j) return; waiting.delete(data.id); w.busy--; const g = j.group;
      if (data.error) { fail(data.error); return; }
      g.out[j.k] = data.out; g.done++; g.each?.(g.done); if (g.done === g.out.length) { for (const o of W) if (o.has.delete(g.id)) o.worker.postMessage({ drop: g.id }); g.ok(g.out); } quiet(); next(); };
  } };
  // jobs of one kind: { fn, shared, jobs, each }; first: before what is already waiting; within: only on the first so many workers
  const all = ({ fn, shared, jobs, each }, { first = false, within = count } = {}) => new Promise((ok, no) => {
    if (dead) return no(new Error('no helpers')); if (!jobs.length) return ok([]);
    try { start(); const group = { id: ++ids, fn, shared, each, out: new Array(jobs.length), done: 0, ok, no, within }, L = jobs.map((job, k) => ({ group, job, k })); if (first) queue.unshift(...L); else queue.push(...L); next(); } catch (e) { no(e); fail(e.message); }
  });
  return {
    all,
    // steps that ask for work (mesh.js tsdfSteps, texture.js drawSteps), shared out
    async run(steps, how) { let r = steps.next(); while (!r.done) { let out; try { out = await all(r.value, how); } catch { return inTurn((function* () { let q = r; while (!q.done) q = steps.next(yield q.value); return q.value; })(), FNS); } if (r.value.last) this.flood(); r = steps.next(out); } return r.value; }, // last: nothing more to ask for, and this thread is about to be busy
    // everything still waiting handed out now: this thread is about to be busy, and couldn't pass the next one on
    flood() { while (queue.length) { const j = queue.shift(); post(W.slice(0, j.group.within).reduce((a, b) => (b.busy < a.busy ? b : a)), j); } },
    end() { dead = true; clearTimeout(watch); for (const w of W) w.worker.terminate(); },
  };
}
