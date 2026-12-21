// A room's model cut into pieces that fit a printer (js/room-pieces.js), each with its colours, and the plan to put them together by.
// For the mesh worker (js/mesh-worker.js). Sizes in millimetres of the print; mmPer: millimetres for one of the splat's units.
import { roomMesh, roomOutside, roomColour } from './room-mesh.js?v=17';
import { dropLoose, engrave, cutCosts, planCuts, roomPieces, piecesMap } from './room-pieces.js?v=6';
import { roomSpans } from './room.js?v=15';
import { FITS } from './room-joints.js?v=1';
import { placeMesh, toStl, to3mfTextured, zipSmall } from './mesh.js?v=17';
import { prepareForPrint, printCheck } from './print.js?v=6';
import { textureMesh } from './texture.js?v=32';

// looser or tighter than usual: what the fit test piece is for (clearance on each face of a joint, mm)
export const jointOf = ({ material = 'filament', fit = 0 }) => { const J = FITS[material] || FITS.filament; return { ...J, gap: Math.max(0.02, J.gap + fit * (material === 'resin' ? 0.03 : 0.05)) }; };

// { pieces: [{ name, mesh (in the splat's own directions), cut, size, check }], map (a png blob), count }
export async function cutRoomUp(maps, shape, { mmPer, bed, thicken = false, lines = true, material, fit }, onProgress = () => {}) {
  const J = jointOf({ material, fit }), { ax } = shape, spans = roomSpans(shape), high = spans[1], long = Math.max(...spans);
  // fine enough for the size, as far as a browser's memory goes: 0.9 mm a cell up to 380 cells
  const whole = roomMesh(maps, shape, { res: Math.round(Math.max(240, Math.min(380, long * mmPer / 0.9))), wall: J.T / (high * mmPer), keep: true, post: g => prepareForPrint(g, [0, 1, 0], { sizeMm: high * mmPer, thicken, hollow: false, stand: false }), onProgress: p => onProgress(0.6 * p) });
  dropLoose(whole.grid); const grid = whole.grid, b = bed.map(v => v / mmPer), costs = cutCosts(grid, whole.room.ends, roomColour(maps, shape, grid.h)); onProgress(0.65);
  if (lines) engrave(grid, costs, whole.room.ends[1][0], 0.6 / mmPer);
  const tree = planCuts(grid, costs, b, (J.reach + 1) / mmPer); onProgress(0.75);
  const cut = roomPieces(grid, tree, { ends: Object.assign([...whole.room.ends], { top: whole.room.top }), mm: mmPer, J, least: 9000, onProgress: p => onProgress(0.75 + 0.2 * p) });
  const flip = ax[0][0] * (ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1]) + ax[0][1] * (ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2]) + ax[0][2] * (ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]) < 0;
  const pieces = cut.map(({ name, mesh, mask, cut }) => {
    const p = mesh.positions, world = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) world[i + k] = p[i] * ax[0][k] + p[i + 1] * ax[1][k] + p[i + 2] * ax[2][k];
    const m = { ...mesh, positions: world, outward: flip ? !mesh.outward : mesh.outward, room: whole.room }, check = printCheck(placeMesh(m, { up: ax[1], along: ax[0], zUp: true, mmPer }));
    return { name, mask, mesh: m, cut, check };
  });
  const M = piecesMap(grid, costs.rgb, pieces), c = new OffscreenCanvas(M.w, M.h), g = c.getContext('2d'); g.putImageData(new ImageData(M.rgba, M.w, M.h), 0, 0);
  g.textAlign = 'center'; g.textBaseline = 'middle'; for (const { x, y, text } of M.marks) { const px = Math.max(18, Math.min(44, M.w / 22)); g.font = `700 ${px}px system-ui, sans-serif`; g.lineWidth = px / 4; g.strokeStyle = 'rgba(10,10,9,.85)'; g.fillStyle = '#fff'; g.strokeText(text, x, y); g.fillText(text, x, y); }
  onProgress(1); delete whole.grid;
  return { pieces, whole, map: await c.convertToBlob({ type: 'image/png' }), spans };
}

// The pieces as one zip: a 3MF each in colour, or an STL each, with the plan. made: cutRoomUp's. cache: { pics }, kept between files.
export async function piecesZip(made, { s, cams, up, ax, mmPer, format, name, cache = {} }, onProgress = () => {}) {
  const files = [], { pieces, whole, map } = made, safe = name.replace(/[^\w .-]/g, '').trim() || 'room', put = async (n, blob) => files.push([n, new Uint8Array(await blob.arrayBuffer())]);
  if (format === '3mf') cache.pics ??= textureMesh(s, whole, cams, { up, size: 1024, picsOnly: true, onProgress: p => onProgress(0.4 * p / 0.75) });
  for (const [i, { name: no, mesh, cut }] of pieces.entries()) {
    const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up: ax[1], along: ax[0], zUp: true, mmPer }), file = `${safe} piece ${no.padStart(2, '0')}`;
    if (format === 'stl') await put(`${file}.stl`, toStl(placed, file));
    else {
      const out = roomOutside(mesh), tex = textureMesh(s, mesh, cams, { up, pics: cache.pics, atlasSize: 4096, plain: { of: f => !cut[f] && out.of(f), hide: f => cut[f] === 1, rgb: out.rgb } }), c = new OffscreenCanvas(tex.atlas.w, tex.atlas.h); c.getContext('2d').putImageData(new ImageData(tex.atlas.rgba, tex.atlas.w, tex.atlas.h), 0, 0);
      await put(`${file}.3mf`, await to3mfTextured(placed, tex.uv, new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()), file, zipSmall));
    }
    onProgress((format === 'stl' ? 0 : 0.4) + (format === 'stl' ? 1 : 0.6) * (i + 1) / pieces.length);
  }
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
