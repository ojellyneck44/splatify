// A room's model cut into pieces that fit a printer (js/room-pieces.js), each with its colours, and the plan to put them together by.
// For the mesh worker (js/mesh-worker.js). Sizes in millimetres of the print; mmPer: millimetres for one of the splat's units.
import { roomMesh, roomOutside, roomColour } from './room-mesh.js?v=102';
import { dropLoose, engrave, cutCosts, planCuts, roomPieces, piecesMap } from './room-pieces.js?v=29';
import { roomSpans } from './room.js?v=15';
import { FITS } from './room-joints.js?v=2';
import { plates } from './house-furniture.js?v=3';
import { houseLid } from './house.js?v=62';
import { surfaceNets, windsOutward, placeMesh, toStl, to3mfTextured, zipSmall, squeezed } from './mesh.js?v=46';
import { toGlb, toUsdz } from './model-files.js?v=23';
import { prepareForPrint, printCheck } from './print.js?v=10';
import { textureMesh } from './texture.js?v=73';

// looser or tighter than usual: what the fit test piece is for (clearance on each face of a joint, mm)
export const jointOf = ({ material = 'filament', fit = 0 }) => { const J = FITS[material] || FITS.filament; return { ...J, gap: Math.max(0.02, J.gap + fit * (material === 'resin' ? 0.03 : 0.05)) }; };

// { pieces: [{ name, mesh (in the splat's own directions), cut, size, check }], map (a png blob), count }
export async function cutRoomUp(maps, shape, { mmPer, bed, thicken = false, lines = true, material, fit, things }, onProgress = () => {}) {
  const J = jointOf({ material, fit }), { ax } = shape, spans = roomSpans(shape), high = spans[1], long = Math.max(...spans);
  // fine enough for the size, as far as a browser's memory goes: 0.9 mm a cell up to 380 cells
  const whole = roomMesh(maps, shape, { massing: { passes: 3, things, mm: mmPer, bed }, res: Math.round(Math.max(240, Math.min(380, long * mmPer / 0.9))), wall: J.T / (high * mmPer), keep: true, post: g => prepareForPrint(g, [0, 1, 0], { sizeMm: high * mmPer, thicken, hollow: false, stand: false }), onProgress: p => onProgress(0.6 * p) });
  dropLoose(whole.grid); const grid = whole.grid, b = bed.map(v => v / mmPer), ends = Object.assign([...whole.room.ends], { top: whole.room.top, house: whole.room.house, wall: whole.room.wall }), costs = cutCosts(grid, ends, roomColour(maps, shape, grid.h)); onProgress(0.65);
  if (lines) engrave(grid, costs, whole.room.ends[1][0], 0.6 / mmPer);
  const tree = planCuts(grid, costs, b, (J.reach + 1) / mmPer); onProgress(0.75);
  const cut = roomPieces(grid, tree, { ends, mm: mmPer, J, least: 9000, ...(whole.room.house ? { flat: true, smooth: 0 } : {}), onProgress: p => onProgress(0.75 + 0.2 * p) });
  const flip = ax[0][0] * (ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1]) + ax[0][1] * (ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2]) + ax[0][2] * (ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]) < 0;
  const pieces = cut.map(({ name, mesh, mask, cut }) => {
    const p = mesh.positions; for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1], z = p[i + 2]; for (let k = 0; k < 3; k++) p[i + k] = x * ax[0][k] + y * ax[1][k] + z * ax[2][k]; }
    const m = { ...mesh, outward: flip ? !mesh.outward : mesh.outward, room: whole.room }, check = printCheck(placeMesh(m, { up: ax[1], along: ax[0], zUp: true, mmPer }));
    return { name, mask, mesh: m, cut, check };
  });
  const map = await drawn(piecesMap(grid, whole.room.house ? fromAbove(grid) : costs.rgb, pieces));
  onProgress(1); delete whole.grid;
  return { pieces, whole, map, spans };
}
// A house's plan from its own solid: walls light, furniture between, the floor dark, and nothing outside it
const fromAbove = ({ field, NX, NY, NZ }) => {
  const top = new Int16Array(NX * NZ).fill(-1); for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) for (let y = NY - 1; y >= 0; y--) if (field[x + y * NX + z * NX * NY] > 0) { top[x + z * NX] = y; break; }
  const on = [...top].filter(v => v >= 0).sort((a, b) => a - b), lo = on[Math.floor(on.length * 0.1)], hi = on.at(-1) || 1; return Array.from(top, v => (v < 0 ? [-0.34, -0.345, -0.35] : [1, 0.98, 0.92].map(c => c * (v <= lo + 1 ? 0.12 : v > 0.93 * hi ? 1.1 : 0.4 + 0.3 * (v - lo) / (hi - lo)))));
};
const drawn = M => {
  const c = new OffscreenCanvas(M.w, M.h), g = c.getContext('2d'); g.putImageData(new ImageData(M.rgba, M.w, M.h), 0, 0);
  g.textAlign = 'center'; g.textBaseline = 'middle'; for (const { x, y, text } of M.marks) { const px = Math.max(18, Math.min(44, M.w / 22)); g.font = `700 ${px}px Geist, system-ui, sans-serif`; g.lineWidth = px / 4; g.strokeStyle = 'rgba(10,10,9,.85)'; g.fillStyle = '#fff'; g.strokeText(text, x, y); g.fillText(text, x, y); }
  return c.convertToBlob({ type: 'image/png' });
};

// What stands in the room, for the page: [{ id, wall, x, z, how, w, d, tall (metres when the room is 2.5 m high), check (its own piece's) }],
// and the room from above with their numbers. mesh: roomMesh's, with its things.
export const thingsOf = (mesh, shape, mmPer) => (mesh.things?.length ? { list: listed(mesh.things, shape, mmPer) } : null);

const listed = (T, shape, mmPer) => T.map(({ mesh: m, ...t }) => ({ ...t, ...(m ? { check: printCheck(placeMesh({ ...m, positions: m.positions.slice() }, { up: shape.ax[1], along: shape.ax[0], zUp: true, mmPer })) } : {}) }));

// The ceiling as a flat lid, in as many tiles as the printer needs: { name, mesh }, in the splat's own directions.
const BOX = Uint32Array.from([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]); // corners counted x, then y, then z
export function lidOf(room, mmPer, bed) {
  const { ax, ends, wall } = room;
  const T = wall, x = [ends[0][0] - T, ends[0][1] + T], z = [ends[2][0] - T, ends[2][1] + T], many = k => (bed ? Math.ceil(((k ? z[1] - z[0] : x[1] - x[0]) * mmPer) / (Math.min(bed[0], bed[1]) - 6)) : 1), n = [many(0), many(1)], out = [];
  if (room.house) return houseLid(room, { surfaceNets, windsOutward }, n).map((mesh, i, all) => ({ name: `ceiling${all.length > 1 ? ` ${i + 1}` : ''}`, mesh }));
  for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    const X = [i, i + 1].map(v => x[0] + (x[1] - x[0]) * v / n[0]), Z = [j, j + 1].map(v => z[0] + (z[1] - z[0]) * v / n[1]), Y = [ends[1][1], ends[1][1] + T], p = []; for (let k = 0; k < 8; k++) { const q = [X[k & 1], Y[(k >> 1) & 1], Z[k >> 2]]; for (let a = 0; a < 3; a++) p.push(q[0] * ax[0][a] + q[1] * ax[1][a] + q[2] * ax[2][a]); }
    const flip = dot3(ax[0], [ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1], ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2], ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]]) < 0;
    out.push({ name: `ceiling${n[0] * n[1] > 1 ? ` ${out.length + 1}` : ''}`, mesh: { positions: Float32Array.from(p), colors: new Float32Array(24).fill(0.92), indices: flip ? Uint32Array.from(BOX).reverse() : BOX, outward: true } });
  }
  return out;
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The furniture chosen as pieces of its own, and the ceiling, as files to go with the room's: [[name, bytes]]. In one colour it's laid out on as few print plates as the
// printer has room for; in full colour each thing is a file, as a 3MF carries one picture.
const titled = things => { const n = new Map(), all = new Map(); for (const t of things) all.set(t.name, (all.get(t.name) || 0) + 1); return things.flatMap(t => { const i = (n.get(t.name) || 0) + 1, title = `${t.name || 'Furniture'}${all.get(t.name) > 1 ? ` ${i}` : ''}`, parts = t.parts || [{ mesh: t.mesh }]; n.set(t.name, i); return parts.map((p, k) => ({ name: `${title}${parts.length > 1 ? ` part ${k + 1}` : ''}`, ...p })); }); };
export async function extraFiles(mesh, { s, cams, up, ax, mmPer, format, safe, ceiling, bed, cache = {} }, onProgress = () => {}) {
  const parts = [...titled((mesh.things || []).filter(t => t.mesh)), ...(ceiling ? lidOf(mesh.room, mmPer, bed) : [])], files = [], plain = format === 'stl' || format === 'obj', loose = [];
  if (!plain && !cache.paint && parts.some(p => p.mesh.room)) cache.pics ??= textureMesh(s, mesh, cams, { up, size: 1024, picsOnly: true });
  for (const [i, { name, mesh: m, over, along = ax[0] }] of parts.entries()) {
    const file = `${safe} ${name}`, at = z => placeMesh({ ...m, positions: m.positions.slice() }, { up: z && over ? ax[1].map(v => -v) : ax[1], along: z ? along : ax[0], zUp: z, mmPer: z ? mmPer : mmPer / 1000 }), ext = plain ? 'stl' : format; let blob; if (plain && m.room && bed) { loose.push({ name, mesh: at(true) }); continue; }
    if (plain || !m.room) blob = toStl(at(true), file); // a lid is one colour
    else { const tex = cache.paint ? await cache.paint(m, { atlasSize: 2048 }) : textureMesh(s, m, cams, { up, pics: cache.pics, atlasSize: 2048 }), c = new OffscreenCanvas(tex.atlas.w, tex.atlas.h); c.getContext('2d').putImageData(new ImageData(tex.atlas.rgba, tex.atlas.w, tex.atlas.h), 0, 0); const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()); blob = format === 'glb' || format === 'usdz' ? await (format === 'glb' ? toGlb : toUsdz)(at(false), tex.uv, jpeg, file, true) : await to3mfTextured(at(true), tex.uv, jpeg, file, zipSmall); }
    files.push([`${file}.${m.room ? ext : 'stl'}`, new Uint8Array(await blob.arrayBuffer())]); onProgress((i + 1) / parts.length);
  }
  const P = plates(loose, bed || []); for (const [i, p] of P.entries()) { const file = `${safe} furniture plate${P.length > 1 ? ` ${i + 1}` : ''}`; files.push([`${file}.stl`, new Uint8Array(await toStl(p.mesh, file).arrayBuffer())]); }
  return files;
}

// The pieces as one zip: a 3MF each in colour, or an STL each, with the plan. made: cutRoomUp's. cache: { pics }, kept between files.
export async function piecesZip(made, { s, cams, up, ax, mmPer, format, name, ceiling, bed, cache = {} }, onProgress = () => {}) {
  const files = [], { pieces, whole, map } = made, safe = name.replace(/[^\w .-]/g, '').trim() || 'room', put = async (n, blob) => files.push(await squeezed(n, new Uint8Array(await blob.arrayBuffer()))); // each packed as it's made: 37 pieces of STL are 750 MB
  if (format === '3mf' && !cache.paint) cache.pics ??= textureMesh(s, whole, cams, { up, size: 1024, picsOnly: true, onProgress: p => onProgress(0.4 * p / 0.75) });
  for (const [i, { name: no, mesh, cut }] of pieces.entries()) {
    const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up: ax[1], along: ax[0], zUp: true, mmPer }), file = `${safe} piece ${no.padStart(2, '0')}`;
    if (format === 'stl') await put(`${file}.stl`, toStl(placed, file));
    else {
      const out = roomOutside(mesh), plainly = { of: f => !cut[f] && out.of(f), hide: f => cut[f] === 1, rgb: out.rgb }, tex = cache.paint ? await cache.paint(mesh, { atlasSize: 4096, plain: plainly }) : textureMesh(s, mesh, cams, { up, pics: cache.pics, atlasSize: 4096, plain: plainly }), c = new OffscreenCanvas(tex.atlas.w, tex.atlas.h); c.getContext('2d').putImageData(new ImageData(tex.atlas.rgba, tex.atlas.w, tex.atlas.h), 0, 0);
      await put(`${file}.3mf`, await to3mfTextured(placed, tex.uv, new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()), file, zipSmall));
    }
    onProgress((format === 'stl' ? 0 : 0.4) + (format === 'stl' ? 1 : 0.6) * (i + 1) / pieces.length);
  }
  files.push(...await extraFiles(whole, { s, cams, up, ax, mmPer, format, safe, ceiling, bed, cache }));
  files.push(['plan.png', new Uint8Array(await map.arrayBuffer())]);
  return zipSmall(files);
}

// Two small parts with the same joints, about 70 x 45 x 25 mm together, to print first: do they click together, and stay?
export async function fitTest({ material, fit }, name = 'fit test') {
  const J = jointOf({ material, fit }), T = J.T, h = 1, W = 64, D = 46, top = 26, ends = Object.assign([[0, W], [0, top + 8], [0, D + 40]], { top }), lo = [-T - 4, -T - 4, -T - 4], [NX, NY, NZ] = [W + 2 * T + 9, top + T + 9, D + T + 9], field = new Float32Array(NX * NY * NZ);
  for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = lo[0] + i, y = lo[1] + j, z = lo[2] + k; field[i + j * NX + k * NX * NY] = Math.min(Math.min(x, W - x, y + T, top - y, z + T, D - z), Math.max(-y, -z)); } // a floor and one wall
  const way = new Float64Array(NZ); for (let k = 0; k < NZ; k++) way[k] = -lo[0] + W / 2 - 4 + 3 * Math.sin((lo[2] + k) / 7); const mask = new Uint8Array(NX * NZ).fill(1), ma = mask.map((_, i) => (i % NX <= way[(i / NX) | 0] ? 1 : 0)), mb = ma.map(v => 1 - v), y = [0, NY - 1];
  const tree = { axis: 0, way, mask, a: { box: [0, 0, Math.ceil(Math.max(...way)), NZ - 1], mask: ma, y }, b: { box: [Math.floor(Math.min(...way)), 0, NX - 1, NZ - 1], mask: mb, y } };
  const files = []; for (const { name: n, mesh } of roomPieces({ field, NX, NY, NZ, lo, h }, tree, { ends, mm: 1, J, least: 500 })) files.push([`${name} ${n}.stl`, new Uint8Array(await toStl(placeMesh(mesh, { up: [0, 1, 0], along: [1, 0, 0], zUp: true, mmPer: 1 }), `${name} ${n}`).arrayBuffer())]);
  return zipSmall(files);
}
