// Live checks for the in-app camera, as pure functions so they can be tested without a camera (test/capture.test.mjs).
// Each tenth of a second the camera page shrinks the preview to a small grey image and reads the gyroscope, and
// Judge turns that into one piece of advice at a time.
//
// What a phone browser can and can't tell:
//   turning too fast       gyroscope rotation speed, and how fast the picture slides
//   how far around it      rotation about the vertical, added up (walking round something while pointing at it turns
//                          the phone once round), so a camera that stays put shows as a ring that never fills
//   motion blur, darkness  sharpness and brightness of the picture
//   too close              only indirectly: the phone can't focus that near, so the centre goes soft while the edges
//                          stay sharp (Safari has no access to the depth sensor)
//   a subject that moves   not at all: that stays in the filming tips

// RGBA → grey (0–255).
export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return g;
}

export function mean(g) { let s = 0; for (let i = 0; i < g.length; i++) s += g[i]; return s / g.length; }

// Variance of the Laplacian over a box (x0..x1, y0..y1 exclusive): high when there are crisp edges.
export function sharpness(g, w, h, x0 = 1, y0 = 1, x1 = w - 1, y1 = h - 1) {
  // whole pixels: a fractional box edge would index between pixels (NaN)
  x0 = Math.max(1, Math.floor(x0)); y0 = Math.max(1, Math.floor(y0)); x1 = Math.min(w - 1, Math.ceil(x1)); y1 = Math.min(h - 1, Math.ceil(y1));
  let s = 0, s2 = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += l; s2 += l * l; n++;
  }
  if (!n) return 0;
  const m = s / n;
  return s2 / n - m * m;
}

// Column and row sums: how a picture slides sideways or up and down shows as a shift of these.
export function projections(g, w, h) {
  const cols = new Float32Array(w), rows = new Float32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = g[y * w + x]; cols[x] += v; rows[y] += v; }
  for (let x = 0; x < w; x++) cols[x] /= h;
  for (let y = 0; y < h; y++) rows[y] /= w;
  return { cols, rows };
}

// The shift s (in samples, within ±max) for which b[i] ≈ a[i - s], by least mean squared difference over the overlap
// (means removed, so a change in exposure doesn't read as motion).
export function shift1d(a, b, max) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length;
  let best = 0, bestErr = Infinity;
  for (let s = -max; s <= max; s++) {
    let e = 0, n = 0;
    for (let i = Math.max(0, s); i < Math.min(a.length, b.length + s); i++) { const d = (b[i] - mb) - (a[i - s] - ma); e += d * d; n++; }
    if (n > a.length / 2 && e / n < bestErr) { bestErr = e / n; best = s; }
  }
  return best;
}

// Rotation speed about the vertical (degrees a second): the gyroscope's rotation vector projected on gravity.
// rotationRate: alpha about the device z axis, beta about x, gamma about y. gravity: accelerationIncludingGravity.
export function yawRate(rot, grav) {
  const gl = Math.hypot(grav.x, grav.y, grav.z);
  if (!gl) return 0;
  return ((rot.beta || 0) * grav.x + (rot.gamma || 0) * grav.y + (rot.alpha || 0) * grav.z) / gl;
}
export const turnRate = rot => Math.hypot(rot.alpha || 0, rot.beta || 0, rot.gamma || 0);

// Thresholds. Picture ones measured on the benchmark videos (test/BENCHMARK.md), sampled live at 10 a second:
//   slide (frame widths a second)  normal 0.26 typical / 0.73 high; motion 0.62 / 1.10      -> slow down above 0.5
//   brightness (0-255)             normal 116, motion 109; dark 35 (41 at its brightest)    -> too dark below 55
//   sharpness / best lately        normal 0.39 typical, 0.16 at its softest; motion 0.28     -> blurry below 0.2
//   centre / edge sharpness        normal 16 typical, 6 at its lowest (subject sharp, floor soft) -> too close below 0.35
// The gyroscope limit is a guess until measured on a phone: a slow orbit turns it 10-20°/s.
// Coverage: the walk is split into 15° stretches; one counts as filmed when it held good, steady footage for 0.3 s.
export const SECTORS = 24, SECTOR_GOOD = 3;
const POOR = new Set(['dark', 'fast', 'close', 'blurry']); // footage problems; 'still' or 'go back' advice isn't one
const sectorOf = yaw => ((Math.floor(yaw / (360 / SECTORS)) % SECTORS) + SECTORS) % SECTORS; // yaw 0-15 -> 0, -15-0 -> 23
// Sectors as a clock face seen from above, 12 where recording started: '4 o'clock' or '4 to 6 o'clock'.
export function clockAt(from, to) {
  const h = k => ((Math.round((k + 0.5) * 12 / SECTORS) + 11) % 12) + 1, a = h(from), b = h(to);
  return a === b ? `${a} o'clock` : `${a} to ${b} o'clock`;
}

export const LIMITS = { turnFast: 45, slideFast: 0.5, dark: 55, blurry: 0.2, closeRatio: 0.35, still: 25, stillAfter: 10, fullCircle: 330, lap2: 690, lap3: 1050 };
// The lap the walk is on (1 to 3): a lap counts as done just short of a full turn (fullCircle), as the first did.
export const lapOf = around => (around < LIMITS.fullCircle ? 1 : around < LIMITS.lap2 ? 2 : 3);

// Turns a stream of samples into advice. Each sample: { t (s), lum, sharp, sharpCenter, sharpEdge, slide (picture
// widths a second), turn (°/s, or null without a gyroscope), yaw (°/s about the vertical, or null) }.
export class Judge {
  // room: filming a room from its edge, facing in (the laps then go eye level, tilted up, tilted down)
  constructor({ room = false } = {}) { this.room = room; this.samples = []; this.yaw = 0; this.peakSharp = 0; this.tally = { fast: 0, dark: 0, close: 0, blurry: 0, good: 0 }; this.start = null; this.sectors = Array.from({ length: SECTORS }, () => ({ good: 0, bad: 0 })); }

  push(s) {
    const prev = this.samples[this.samples.length - 1];
    this.samples.push(s);
    if (this.samples.length > 15) this.samples.shift();
    if (this.start == null) this.start = s.t;
    if (prev && s.yaw != null) this.yaw += s.yaw * Math.min(0.5, s.t - prev.t);
    this.peakSharp = Math.max(this.peakSharp * 0.995, s.sharp); // the best this scene has looked lately
    const a = this.advice(s.t);
    if (s.yaw != null) this.sectors[sectorOf(this.yaw)][POOR.has(a.key) ? 'bad' : 'good']++; // what this stretch of the walk got
    return a;
  }

  // Each 15° of the way round: 'none' (not filmed), 'good' (enough steady, sharp moments) or 'weak' (filmed, but mostly
  // too fast, blurry, too close or dark). Index 0 is where recording started; the index grows in the direction walked.
  get coverage() {
    const dir = this.yaw < 0 ? -1 : 1;
    return Array.from({ length: SECTORS }, (_, k) => {
      const c = this.sectors[dir > 0 ? k : SECTORS - 1 - k];
      return c.good >= SECTOR_GOOD ? 'good' : c.good + c.bad ? 'weak' : 'none';
    });
  }

  // Stretches to film again, as clock positions seen from above with 12 where recording started. Unfilmed stretches
  // only count once the walk has gone most of the way round (before that they're just the part still to come).
  get gaps() {
    const cov = this.coverage, holes = this.around >= 270, bad = k => cov[k] === 'weak' || (holes && cov[k] === 'none');
    if (cov.every((c, k) => !bad(k))) return [];
    const start = cov.findIndex((c, k) => !bad(k)), out = []; // walk the circle from a good sector, so a gap across 12 o'clock stays one gap
    let run = null;
    for (let i = 1; i <= SECTORS; i++) {
      const k = (start + i) % SECTORS;
      if (bad(k)) { run ??= { from: k, to: k, none: 0, weak: 0 }; run.to = k; run[cov[k]]++; }
      else if (run) { out.push(run); run = null; }
    }
    return out.map(r => ({ ...r, kind: r.weak >= r.none ? 'weak' : 'none', clock: clockAt(r.from, r.to) }));
  }

  // Averages over the last second or so, so one jolt doesn't flash a warning.
  get recent() {
    const n = this.samples.length, avg = k => this.samples.reduce((a, s) => a + (s[k] ?? 0), 0) / n;
    const hasGyro = this.samples.some(s => s.turn != null);
    return { lum: avg('lum'), sharp: avg('sharp'), center: avg('sharpCenter'), edge: avg('sharpEdge'), slide: avg('slide'), turn: hasGyro ? avg('turn') : null };
  }

  get around() { return Math.abs(this.yaw); }

  advice(t) {
    const r = this.recent, L = LIMITS, secs = t - (this.start ?? t);
    let a;
    if (r.lum < L.dark) a = { level: 'bad', key: 'dark', text: 'Too dark. Turn on a light.' };
    else if ((r.turn ?? 0) > L.turnFast || r.slide > L.slideFast) a = { level: 'bad', key: 'fast', text: 'Slow down.' };
    else if (r.edge > 20 && r.center < L.closeRatio * r.edge) a = { level: 'warn', key: 'close', text: 'Too close to focus. Step back a little.' };
    else if (this.peakSharp > 20 && r.sharp < L.blurry * this.peakSharp) a = { level: 'warn', key: 'blurry', text: 'Blurry. Slow down and hold steady.' };
    else if (r.turn != null && secs > L.stillAfter && this.around < L.still) a = { level: 'warn', key: 'still', text: this.room ? 'Walk round the edge of the room, facing across it.' : 'Walk around it. The phone has barely turned.' };
    else if (r.turn != null && this.around >= L.fullCircle && this.gaps.length) a = { level: 'warn', key: 'gaps', text: 'Full circle. Walk back over the amber part of the ring.' };
    // three laps: eye level, high tilted down, low tilted up. A walk round at head height leaves the top of a head and
    // under a chin unfilmed, and they came out a mess seen from above or below (the user, 2026-12-05)
    else if (r.turn != null && this.around >= L.lap3) a = { level: 'good', key: 'done', text: 'All three laps. Stop whenever you like.' };
    else if (r.turn != null && this.around >= L.lap2) a = { level: 'good', key: 'lap3', text: this.room ? 'Lap 2 done. Last, tilt slowly up along the ceiling, then down over the floor.' : 'Lap 2 done. Last lap: hold the phone low, near your waist, tilted up at it.' };
    else if (r.turn != null && this.around >= L.fullCircle) a = { level: 'good', key: 'lap2', text: this.room ? 'Lap 1 done. Now go round again at knee height, the phone level.' : 'Lap 1 done. Now go round again holding the phone up high, tilted down at it.' };
    else a = { level: 'good', key: 'good', text: this.room ? 'Good. Keep walking slowly, your back to the wall.' : 'Good. Keep walking slowly, all of it in the frame.' };
    this.tally[a.key in this.tally ? a.key : 'good']++;
    return a;
  }

  // After recording: what went wrong, if anything, as short sentences.
  summary(seconds) {
    const total = Object.values(this.tally).reduce((a, b) => a + b, 0) || 1, part = k => this.tally[k] / total;
    const notes = [];
    if (seconds < 15) notes.push(`It's only ${Math.round(seconds)} seconds. 20 to 60 works best.`);
    if (this.samples.some(s => s.turn != null) && this.around < 270) notes.push(`You went ${Math.round(this.around)}° of the way round. A full circle (360°) works best.`);
    else if (this.samples.some(s => s.turn != null) && this.around < LIMITS.lap2) notes.push(this.room ? 'One lap. Add one at knee height, then tilt over the ceiling and the floor, or they come out blurry.' : 'One lap. Add one with the phone held high and one held low, or the top of the head and under the chin come out blurry.');
    if (part('fast') > 0.2) notes.push(`Too fast for ${Math.round(part('fast') * 100)}% of it.`);
    if (part('dark') > 0.2) notes.push(`Too dark for ${Math.round(part('dark') * 100)}% of it.`);
    if (part('close') > 0.2) notes.push(`Too close to focus for ${Math.round(part('close') * 100)}% of it.`);
    if (part('blurry') > 0.2) notes.push(`Blurry for ${Math.round(part('blurry') * 100)}% of it.`);
    for (const g of this.gaps) notes.push(g.kind === 'weak' ? `Shaky or blurry around ${g.clock}. Film again and slow down there.` : `Not filmed around ${g.clock}.`);
    return notes;
  }
}
