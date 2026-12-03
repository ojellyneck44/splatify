// A standard 3DGS .ply (Brush, Splat.js, INRIA) -> Splat.js's raw Gaussian layout, for Session.seedFrom: the inverse
// of splatjs io/ply.js gaussiansToPly. Properties are read by name, in any order (Brush writes them alphabetically).
// Raw layout, 16 floats per Gaussian: x y z, log scale ×3, quaternion w x y z, colour DC ×3 (as SH, dc 'sh'),
// opacity logit, 2 unused. SH rest: per Gaussian, channel-major (all red coefficients, then green, then blue).
export function plyToGaussians(buf) {
  const bytes = new Uint8Array(buf), end = findHeaderEnd(bytes);
  const header = new TextDecoder().decode(bytes.subarray(0, end)).split('\n');
  if (!header.some(l => l.startsWith('format binary_little_endian'))) throw new Error('only binary little-endian .ply');
  let n = 0; const props = [];
  for (const l of header) {
    const w = l.trim().split(/\s+/);
    if (w[0] === 'element' && w[1] === 'vertex') n = +w[2];
    else if (w[0] === 'property') {
      if (w[1] !== 'float') throw new Error(`property ${w[2]}: only float is supported`);
      props.push(w[2]);
    }
  }
  const at = Object.fromEntries(props.map((p, i) => [p, i]));
  for (const p of ['x', 'y', 'z', 'f_dc_0', 'opacity', 'scale_0', 'rot_0']) if (!(p in at)) throw new Error(`.ply has no ${p}`);
  const restN = props.filter(p => p.startsWith('f_rest_')).length, shK = restN / 3;
  const stride = props.length, f = new Float32Array(buf.slice(end, end + n * stride * 4));
  const data = new Float32Array(n * 16), sh = shK ? new Float32Array(n * restN) : null;
  const col = name => at[name];
  const X = col('x'), Y = col('y'), Z = col('z'), S0 = col('scale_0'), S1 = col('scale_1'), S2 = col('scale_2');
  const Q0 = col('rot_0'), Q1 = col('rot_1'), Q2 = col('rot_2'), Q3 = col('rot_3'), D0 = col('f_dc_0'), D1 = col('f_dc_1'), D2 = col('f_dc_2'), O = col('opacity');
  const rest = Array.from({ length: restN }, (_, k) => col(`f_rest_${k}`));
  for (let i = 0; i < n; i++) {
    const r = i * stride, b = i * 16;
    data[b] = f[r + X]; data[b + 1] = f[r + Y]; data[b + 2] = f[r + Z];
    data[b + 3] = f[r + S0]; data[b + 4] = f[r + S1]; data[b + 5] = f[r + S2];
    data[b + 6] = f[r + Q0]; data[b + 7] = f[r + Q1]; data[b + 8] = f[r + Q2]; data[b + 9] = f[r + Q3];
    data[b + 10] = f[r + D0]; data[b + 11] = f[r + D1]; data[b + 12] = f[r + D2];
    data[b + 13] = f[r + O];
    if (sh) for (let k = 0; k < restN; k++) sh[i * restN + k] = f[r + rest[k]];
  }
  return { data, n, sh, shK, dc: 'sh' };
}

function findHeaderEnd(bytes) {
  const tag = new TextEncoder().encode('end_header\n');
  outer: for (let i = 0; i < Math.min(bytes.length, 1 << 16); i++) {
    for (let k = 0; k < tag.length; k++) if (bytes[i + k] !== tag[k]) continue outer;
    return i + tag.length;
  }
  throw new Error('no end_header in the first 64 KB');
}
