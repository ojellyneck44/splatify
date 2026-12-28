// Lengths as people type them, and printing someone in proportion to someone else (the owner, 2026-12-28: 6′ 1″ printed at 100 mm, so 5′ 4″ is 88).
export const UNITS = { m: ['metres', 1], cm: ['centimetres', 0.01], ft: ['feet', 0.3048], in: ['inches', 0.0254] };

// "2.45", "2,45", 8'2", 8 ft 2 1/2 in -> metres, or null. unit: what a bare number is in.
export function readLength(text, unit = 'm') {
  const t = String(text).trim().toLowerCase().replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/,/g, '.'), num = s => { const f = s.trim().match(/^(\d*\.?\d+)?(?:\s*(\d+)\/(\d+))?$/); return f && (f[1] || f[2]) ? +(f[1] || 0) + (f[2] ? f[2] / f[3] : 0) : NaN; };
  let m = t.match(/^([\d.]+)\s*(?:'|ft|feet|foot)\s*(?:([\d./ ]+?)\s*(?:"|''|in|inch|inches)?)?$/), v;
  if (m) v = +m[1] * 0.3048 + (m[2] ? num(m[2]) * 0.0254 : 0); else if ((m = t.match(/^([\d./ ]+?)\s*(m|cm|mm|in|"|inches)?$/))) v = num(m[1]) * ({ m: 1, cm: 0.01, mm: 0.001, in: 0.0254, '"': 0.0254, inches: 0.0254 }[m[2]] ?? UNITS[unit][1]);
  return Number.isFinite(v) && v > 0.2 && v < 100 ? v : null;
}

// A person's height as typed, in metres, or null. A bare number is read as what it can only be: 6 feet, 64 inches, 163 cm, 1.63 m. "5.4" isn't one: 5 ft 4 to most, 5.4 ft to some.
export function readTall(text) {
  const t = String(text ?? '').trim().replace(',', '.'), two = t.match(/^([3-8])\s+(\d{1,2})$/); if (two) return +two[2] < 12 ? readLength(`${two[1]}' ${two[2]}`) : null;
  if (!/^\d*\.?\d+$/.test(t)) return readLength(t);
  const v = +t; return v >= 100 && v <= 250 ? v / 100 : v >= 20 && v < 100 && Number.isInteger(v) ? v * 0.0254 : v >= 3 && v <= 8 && Number.isInteger(v) ? v * 0.3048 : v >= 0.3 && v < 3 ? v : null;
}
// real: this one's height; as, mm: another's, and what they were printed at; standMm: a stand goes under the feet, so it isn't taken from the height.
// { mm: what to print, stand and all, why: what's wrong ('real', 'as', 'mm', 'small', 'large') }
export function toScale({ real, as, mm, standMm = 0 }) {
  const a = readTall(real), b = readTall(as); if (!a) return { why: 'real' }; if (!b) return { why: 'as' }; if (!(mm >= 10 && mm <= 1000)) return { why: 'mm' };
  const v = Math.round(a / b * mm + standMm); return { mm: v, why: v < 30 ? 'small' : v > 200 ? 'large' : null };
}
export const LOCAL = /-(US|LR|MM)$/i.test(globalThis.navigator?.language || '') ? { as: '6′ 0″', eg: '5′ 4″' } : { as: '183 cm', eg: '163 cm' };
// What to tell them about s = toScale(q)
export const scaleNote = (q, s) => (!String(q.real ?? '').trim() ? 'Type their real height, and the print is made to match.'
  : s.why === 'real' || s.why === 'as' ? `That doesn’t read as a height. Try ${LOCAL.eg}.` : s.why === 'mm' ? 'How tall is the other print, in millimetres?'
  : s.why ? `That would be ${s.mm} mm, and prints go from 30 to 200 mm. Pick a ${s.why === 'small' ? 'larger' : 'smaller'} scale.`
  : `Prints at ${s.mm} mm${q.standMm ? `, ${q.standMm} mm of it the stand` : ''}: the same scale as ${q.as.trim()} at ${q.mm} mm.`);
