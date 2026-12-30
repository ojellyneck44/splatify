// Textured 3D model files from a mesh, its texture coordinates (js/texture.js) and its texture as a JPEG:
//   .glb  one file (glTF binary): Blender, web viewers, game engines, Windows 3D Viewer
//   .zip  .obj + .mtl + texture.jpg: almost every 3D app
//   .usdz Apple's: opens straight in Quick Look on an iPhone, iPad or Mac, and in AR on the phone
// mesh: { positions (already placed: y up, metres), indices, outward }, uv: 2 per triangle corner (0..1 from the top left).
import { zip } from './mesh.js?v=42';

// One vertex per distinct (vertex, texture point) pair, as glTF and USD need: { pos, nrm, st, idx }.
function split({ positions: p, indices: t, outward = true }, uv) {
  const nv = p.length / 3, vn = new Float32Array(3 * nv);
  for (let f = 0; f < t.length / 3; f++) { // area-weighted vertex normals, out of the mesh
    const [a, b, c] = [t[3 * f], t[3 * f + 1], t[3 * f + 2]], e1 = [0, 1, 2].map(i => p[3 * b + i] - p[3 * a + i]), e2 = [0, 1, 2].map(i => p[3 * c + i] - p[3 * a + i]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]].map(v => (outward ? v : -v));
    for (const v of [a, b, c]) for (let i = 0; i < 3; i++) vn[3 * v + i] += n[i];
  }
  const key = new Map(), pos = [], nrm = [], st = [], idx = new Uint32Array(t.length);
  for (let k = 0; k < t.length; k++) {
    const v = t[k], u = uv[2 * k], w = uv[2 * k + 1], id = `${v},${Math.round(u * 65536)},${Math.round(w * 65536)}`;
    let i = key.get(id);
    if (i == null) {
      key.set(id, i = pos.length / 3); pos.push(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
      const l = Math.hypot(vn[3 * v], vn[3 * v + 1], vn[3 * v + 2]) || 1; nrm.push(vn[3 * v] / l, vn[3 * v + 1] / l, vn[3 * v + 2] / l); st.push(u, w);
    }
    idx[k] = i;
  }
  if (!outward) for (let k = 0; k < idx.length; k += 3) { const x = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = x; } // counter-clockwise from outside
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), st: Float32Array.from(st), idx };
}

// .glb, unlit (the splat's colours already hold the scene's light; lit again they come out dark), with a plain material
// as the fallback for apps that don't know the unlit extension.
export function toGlb(mesh, uv, jpeg, name = 'splatify', smooth = false) {
  const { pos, nrm, st, idx } = split(mesh, uv), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pos[i + a]); hi[a] = Math.max(hi[a], pos[i + a]); }
  const parts = [pos, nrm, st, idx, jpeg].map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)), views = []; let off = 0;
  for (const b of parts) { views.push({ buffer: 0, byteOffset: off, byteLength: b.length }); off += (b.length + 3) & ~3; }
  const json = {
    asset: { version: '2.0', generator: 'splatify', ...(mesh.from && { extras: { from: mesh.from } }) }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name }],
    extensionsUsed: ['KHR_materials_unlit'],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'splat', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 }, extensions: { KHR_materials_unlit: {} } }],
    textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: smooth ? 9987 : 9729 /* not from smaller copies of the picture: its patches lie side by side, and grass beside a trouser leg's came through as pale specks (2026-12-29). A room's are large, and its floors would flicker */, wrapS: 33071, wrapT: 33071 }], images: [{ bufferView: 4, mimeType: 'image/jpeg' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: lo, max: hi },
      { bufferView: 1, componentType: 5126, count: nrm.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: st.length / 2, type: 'VEC2' },
      { bufferView: 3, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: views.map((v, i) => (i < 3 ? { ...v, target: 34962 } : i === 3 ? { ...v, target: 34963 } : v)), buffers: [{ byteLength: off }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json)); const jl = (js.length + 3) & ~3;
  const out = new Uint8Array(12 + 8 + jl + 8 + off), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.fill(0x20, 20, 20 + jl); out.set(js, 20);
  dv.setUint32(20 + jl, off, true); dv.setUint32(24 + jl, 0x004e4942, true);
  let o = 28 + jl; for (const b of parts) { out.set(b, o); o += (b.length + 3) & ~3; }
  return new Blob([out], { type: 'model/gltf-binary' });
}

const f5 = v => (Math.round(v * 1e5) / 1e5).toString();

// .obj + .mtl + texture.jpg in a zip.
export function toObjZip(mesh, uv, jpeg, name = 'splatify') {
  const { pos, nrm, st, idx } = split(mesh, uv), base = name.replace(/[^\w-]+/g, '_') || 'splatify', L = [`# ${name}, made by splatify from a Gaussian splat`, `mtllib ${base}.mtl`, `o ${base}`];
  for (let i = 0; i < pos.length; i += 3) L.push(`v ${f5(pos[i])} ${f5(pos[i + 1])} ${f5(pos[i + 2])}`);
  for (let i = 0; i < st.length; i += 2) L.push(`vt ${f5(st[i])} ${f5(1 - st[i + 1])}`);
  for (let i = 0; i < nrm.length; i += 3) L.push(`vn ${f5(nrm[i])} ${f5(nrm[i + 1])} ${f5(nrm[i + 2])}`);
  L.push('usemtl splat');
  for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [idx[k] + 1, idx[k + 1] + 1, idx[k + 2] + 1]; L.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`); }
  const mtl = `# splatify\nnewmtl splat\nKa 1 1 1\nKd 1 1 1\nKs 0 0 0\nillum 1\nmap_Ka ${base}.jpg\nmap_Kd ${base}.jpg\n`;
  return zip([[`${base}.obj`, L.join('\n') + '\n'], [`${base}.mtl`, mtl], [`${base}.jpg`, jpeg]]);
}

// .usdz: a USD text layer and the texture in an uncompressed zip with every file's data 64-byte aligned.
export function toUsdz(mesh, uv, jpeg, name = 'splatify') {
  const { pos, nrm, st, idx } = split(mesh, uv), list = (a, n, f = f5) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(n === 1 ? f(a[i]) : `(${Array.from(a.subarray(i, i + n), f).join(', ')})`); return o.join(', '); };
  const stUp = Float32Array.from(st, (v, i) => (i % 2 ? 1 - v : v));
  const usda = `#usda 1.0
(
    defaultPrim = "Model"
    metersPerUnit = 1
    upAxis = "Y"
    doc = "${name.replace(/"/g, "'")}, made by splatify"
)

def Xform "Model" (
    kind = "component"
)
{
    def Mesh "Surface" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        uniform bool doubleSided = 0
        int[] faceVertexCounts = [${Array(idx.length / 3).fill(3).join(', ')}]
        int[] faceVertexIndices = [${Array.from(idx).join(', ')}]
        point3f[] points = [${list(pos, 3)}]
        normal3f[] normals = [${list(nrm, 3)}] (
            interpolation = "vertex"
        )
        texCoord2f[] primvars:st = [${list(stUp, 2)}] (
            interpolation = "vertex"
        )
        uniform token subdivisionScheme = "none"
        rel material:binding = </Model/Splat>
    }

    def Material "Splat"
    {
        token outputs:surface.connect = </Model/Splat/Surface.outputs:surface>

        def Shader "Surface"
        {
            uniform token info:id = "UsdPreviewSurface"
            color3f inputs:diffuseColor.connect = </Model/Splat/Texture.outputs:rgb>
            color3f inputs:emissiveColor.connect = </Model/Splat/Texture.outputs:rgb>
            float inputs:metallic = 0
            float inputs:roughness = 1
            token outputs:surface
        }

        def Shader "Coords"
        {
            uniform token info:id = "UsdPrimvarReader_float2"
            string inputs:varname = "st"
            float2 outputs:result
        }

        def Shader "Texture"
        {
            uniform token info:id = "UsdUVTexture"
            asset inputs:file = @texture.jpg@
            float2 inputs:st.connect = </Model/Splat/Coords.outputs:result>
            token inputs:wrapS = "clamp"
            token inputs:wrapT = "clamp"
            token inputs:sourceColorSpace = "sRGB"
            float3 outputs:rgb
        }
    }
}
`;
  return zip([['model.usda', usda], ['texture.jpg', jpeg]], 'model/vnd.usdz+zip', 64);
}
