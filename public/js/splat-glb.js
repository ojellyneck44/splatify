// The splat itself as glTF (KHR_gaussian_splatting, ratified by Khronos in 2026): one POINTS primitive whose vertices
// are the splats, so it opens in any viewer that knows the extension (three.js, Cesium, Babylon) and falls back to a
// coloured point cloud elsewhere. s: readSplats (mesh.js): linear scales, linear opacity, rotations as (w, x, y, z),
// diffuse colour 0..1. The node turns the scene so `up` is glTF's +Y and moves `centre` to the origin.
const C0 = 0.28209479177387814; // SH degree 0: colour = coef * C0 + 0.5

export function toSplatGlb(s, { up = [0, -1, 0], centre = [0, 0, 0], name = 'splat' } = {}) {
  const n = s.n, pos = s.pos, rot = new Int16Array(4 * n), sh0 = new Float32Array(3 * n), op = new Float32Array(n), col = new Uint8Array(4 * n); // rotations snorm16, fallback colour unorm8 (opacity stays float: glTF wants each vertex value 4-byte aligned): 31 MB for 590k splats, not 43
  const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  for (let i = 0; i < n; i++) {
    const sn = v => Math.round(Math.max(-1, Math.min(1, v)) * 32767), a = Math.min(1, Math.max(0, s.alpha[i]));
    rot[4 * i] = sn(s.rot[4 * i + 1]); rot[4 * i + 1] = sn(s.rot[4 * i + 2]); rot[4 * i + 2] = sn(s.rot[4 * i + 3]); rot[4 * i + 3] = sn(s.rot[4 * i]); // glTF order: x, y, z, w
    op[i] = a;
    for (let c = 0; c < 3; c++) { const v = s.rgb[3 * i + c]; sh0[3 * i + c] = (v - 0.5) / C0; col[4 * i + c] = Math.round(255 * lin(Math.min(1, Math.max(0, v)))); } // COLOR_0 is linear
    col[4 * i + 3] = Math.round(255 * a);
  }
  const scale = Float32Array.from(s.scale, v => Math.max(0, v));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const v = pos[3 * i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  // the rotation taking `up` to +Y (shortest arc), and the translation that puts the turned centre at the origin
  const u = (l => up.map(v => v / l))(Math.hypot(...up)), d = u[1], ax = [u[2], 0, -u[0]];
  const q = d < -0.999999 ? [1, 0, 0, 0] : (() => { const w = 1 + d, m = Math.hypot(ax[0], ax[1], ax[2], w); return [ax[0] / m, ax[1] / m, ax[2] / m, w / m]; })();
  const turn = v => { const [x, y, z, w] = q, t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]; return [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])]; };
  const tc = turn(centre);

  const parts = [pos, rot, scale, op, sh0, col], views = [], accessors = [], chunks = [];
  let off = 0;
  const kinds = [['VEC3', 5126], ['VEC4', 5122, true], ['VEC3', 5126], ['SCALAR', 5126], ['VEC3', 5126], ['VEC4', 5121, true]]; // type, componentType, normalized
  parts.forEach((p, k) => {
    const bytes = new Uint8Array(p.buffer, p.byteOffset, p.byteLength), pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length, target: 34962 }); chunks.push(bytes); if (pad) chunks.push(new Uint8Array(pad)); off += bytes.length + pad;
    accessors.push({ bufferView: k, componentType: kinds[k][1], ...(kinds[k][2] ? { normalized: true } : {}), count: n, type: kinds[k][0], ...(k === 0 ? { min: lo, max: hi } : {}) });
  });
  const json = {
    asset: { version: '2.0', generator: 'splatify' },
    extensionsUsed: ['KHR_gaussian_splatting'],
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0, rotation: q, translation: tc.map(v => -v) }],
    meshes: [{ name, primitives: [{
      mode: 0,
      attributes: { POSITION: 0, 'KHR_gaussian_splatting:ROTATION': 1, 'KHR_gaussian_splatting:SCALE': 2, 'KHR_gaussian_splatting:OPACITY': 3, 'KHR_gaussian_splatting:SH_DEGREE_0_COEF_0': 4, COLOR_0: 5 },
      extensions: { KHR_gaussian_splatting: { kernel: 'ellipse', colorSpace: 'srgb_rec709_display', projection: 'perspective', sortingMethod: 'cameraDistance' } },
    }] }],
    buffers: [{ byteLength: off }], bufferViews: views, accessors,
  };
  let js = new TextEncoder().encode(JSON.stringify(json));
  if (js.length % 4) js = Uint8Array.from([...js, ...new Array(4 - (js.length % 4)).fill(0x20)]);
  const total = 12 + 8 + js.length + 8 + off, out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20);
  let p = 20 + js.length; dv.setUint32(p, off, true); dv.setUint32(p + 4, 0x004e4942, true); p += 8;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
