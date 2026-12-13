// A room's model cut into pieces that fit a printer (js/room-pieces.js), each with its colours, and the plan to put them together by.
// For the mesh worker (js/mesh-worker.js). Sizes in millimetres of the print; mmPer: millimetres for one of the splat's units.
import { roomMesh, roomOutside, roomColour } from './room-mesh.js?v=3';
import { dropLoose, cutCosts, planCuts, roomPieces, piecesMap } from './room-pieces.js?v=3';
import { roomSpans } from './room.js?v=2';
import { placeMesh, toStl, to3mfTextured, zip, zipSmall } from './mesh.js?v=15';
import { prepareForPrint, printCheck } from './print.js?v=5';
import { textureMesh } from './texture.js?v=30';

const WALL = 3, GAP = 0.08; // floor and walls; clearance on each face of a joint

// { pieces: [{ name, mesh (in the splat's own directions), cut, size, check }], map (a png blob), count }
export async function cutRoomUp(maps, shape, { mmPer, bed, thicken = false }, onProgress = () => {}) {
  const { ax } = shape, spans = roomSpans(shape), high = spans[1], long = Math.max(...spans);
  // fine enough for the size, as far as a browser's memory goes: 0.9 mm a cell up to 380 cells
  const whole = roomMesh(maps, shape, { res: Math.round(Math.max(240, Math.min(380, long * mmPer / 0.9))), wall: Math.min(0.12, WALL / (high * mmPer)), keep: true, post: g => prepareForPrint(g, [0, 1, 0], { sizeMm: high * mmPer, thicken, hollow: false, stand: false }), onProgress: p => onProgress(0.6 * p) });
  dropLoose(whole.grid); const grid = whole.grid, b = bed.map(v => v / mmPer), costs = cutCosts(grid, whole.room.ends, roomColour(maps, shape, grid.h)); onProgress(0.65);
  const tree = planCuts(grid, costs, b, WALL / mmPer); onProgress(0.85);
  const cut = roomPieces(grid, tree, { ends: whole.room.ends, wall: whole.room.wall, gap: GAP / mmPer, least: (22 / mmPer) ** 3, bed: b });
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
  return zip(files);
}
