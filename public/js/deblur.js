// Second-pass motion-blur filter on Splat.js's frame picks (its `review` hook hands over every scored frame).
// Splat.js drops a frame only when it is under 70% as sharp as its neighbours, so mildly smeared frames pass, and
// during a sustained fast move every frame is blurry, none stands out, and the sharpest of a window is still blurry.
// Here a pick must also be at least `strict` (85%) as sharp as the frames within `localSec` of it, and at least
// `floor` (40%) as sharp as the take's typical sharp frame (its 75th percentile). A pick that fails is swapped for the
// sharpest passing frame within `radiusSec`, so the count holds; with none nearby it's dropped (never below minFrames).
// Sharpness is Splat.js's focus score (Laplacian variance and Sobel energy), which falls as motion smears edges.
// On the sneaker video 22% of Splat.js's picks failed this. Dropping every failing frame without a sharp neighbour
// (floor 55%, radius 0.25 s) left coverage gaps, so the shipped setting swaps within 0.4 s and drops only bad smears.
export function deblurPicks(frames, picks, { strict = 0.85, floor = 0.4, localSec = 0.5, radiusSec = 0.4, minFrames = 20 } = {}) { // a room: floor 0, for its plain ceiling and walls have little detail with no blur at all
  const focus = frames.map(f => f.focus);
  const sorted = focus.slice().sort((a, b) => a - b), p75 = sorted[Math.floor(sorted.length * 0.75)];
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
  const local = frames.map((f, i) => {
    const near = [];
    for (let j = i - 1; j >= 0 && f.t - frames[j].t <= localSec; j--) near.push(focus[j]);
    for (let j = i + 1; j < frames.length && frames[j].t - f.t <= localSec; j++) near.push(focus[j]);
    return near.length ? median(near) : focus[i];
  });
  const sharp = i => focus[i] >= strict * local[i] && focus[i] >= floor * p75;
  const taken = new Set(picks), out = [];
  let swapped = 0, dropped = 0;
  for (const p of picks) {
    if (sharp(p)) { out.push(p); continue; }
    let best = -1;
    for (let j = p - 1; j >= 0 && frames[p].t - frames[j].t <= radiusSec; j--) if (!taken.has(j) && sharp(j) && (best < 0 || focus[j] > focus[best])) best = j;
    for (let j = p + 1; j < frames.length && frames[j].t - frames[p].t <= radiusSec; j++) if (!taken.has(j) && sharp(j) && (best < 0 || focus[j] > focus[best])) best = j;
    if (best >= 0) { taken.delete(p); taken.add(best); out.push(best); swapped++; }
    else { out.push(-1 - p); dropped++; } // marked for dropping; restored below if too few remain
  }
  let kept = out.filter(i => i >= 0);
  if (kept.length < minFrames) { // restore the least-blurry drops
    const back = out.filter(i => i < 0).map(i => -1 - i).sort((a, b) => focus[b] - focus[a]).slice(0, minFrames - kept.length);
    kept = kept.concat(back); dropped -= back.length;
  }
  kept.sort((a, b) => a - b);
  const blurryShare = ps => ps.filter(i => !sharp(i)).length / Math.max(1, ps.length);
  return { picks: kept, swapped, dropped, before: blurryShare(picks), after: blurryShare(kept) };
}
