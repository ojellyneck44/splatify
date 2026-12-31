// Camera controls for a splat viewer (PlayCanvas). Shared by the app (viewer.js) and the scans page.
//   Desktop: drag to orbit · right-drag or Shift-drag to pan · scroll to zoom · W A S D / arrows to move · Q E down and
//            up.
//   Touch:   one finger orbits · two fingers pinch to zoom and drag to pan.
//   Bar:     auto-orbit on/off and its speed, "Clear view" (hides splats close to the camera, so floaters in front of
//            the subject stop covering it), and reset.
// The camera orbits a target point; panning and moving shift the target, so you can go anywhere in the scene and
// still turn around whatever is in front of you. Up comes from the capture (view.up), so it starts the right way up.
const STYLE = `
.sv-bar { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); display: flex; align-items: center; gap: 10px;
  padding: 6px 10px; border-radius: 999px; background: rgba(11, 10, 9, .72); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(243, 236, 226, .12); color: #f3ece2; font: 500 12px/1 "Geist", system-ui, sans-serif; touch-action: none; max-width: calc(100% - 20px); }
.sv-bar button { all: unset; box-sizing: border-box; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; cursor: pointer; color: inherit; flex: none; }
.sv-bar button { position: relative; } .sv-bar button::before { content: ""; position: absolute; inset: -6px; } /* a finger gets 44 px */
.sv-bar button:hover { background: rgba(243, 236, 226, .1); }
.sv-bar button:focus-visible { outline: 2px solid #c6f24e; outline-offset: 1px; }
.sv-bar button[aria-pressed="true"] { background: #c6f24e; color: #1e2a00; }
.sv-bar svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.sv-bar label { display: flex; align-items: center; gap: 5px; white-space: nowrap; color: rgba(243, 236, 226, .75); }
/* drawn here in full: left to the browser, some (Opera GX) draw their own slider over or instead of it (the user, 2026-12-12) */
.sv-bar input[type=range] { -webkit-appearance: none; appearance: none; width: 76px; margin: 0; height: 28px; background: none; border: 0; padding: 0; cursor: pointer; --track: linear-gradient(90deg, #c6f24e var(--at, 50%), rgba(243, 236, 226, .28) var(--at, 50%)); }
.sv-bar input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: var(--track); }
.sv-bar input[type=range]::-moz-range-track { height: 4px; border-radius: 2px; background: var(--track); }
.sv-bar input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 16px; height: 16px; margin-top: -6px; border: 0; border-radius: 50%; background: #c6f24e; }
.sv-bar input[type=range]::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 50%; background: #c6f24e; }
.sv-bar input[type=range]:focus-visible { outline: 2px solid #c6f24e; outline-offset: 2px; border-radius: 6px; }
.sv-bar button.sv-video { display: flex; align-items: center; justify-content: center; gap: 5px; width: auto; min-width: 32px; padding: 0 8px; border-radius: 999px; white-space: nowrap; font: inherit; color: rgba(243, 236, 226, .75); }
.sv-bar button.sv-move { display: flex; align-items: center; justify-content: center; gap: 5px; width: auto; min-width: 32px; padding: 0 8px; border-radius: 999px; white-space: nowrap; font: inherit; }
[data-viewer] canvas { cursor: grab; } [data-viewer]:active canvas { cursor: grabbing; } [data-viewer].sv-moving canvas { cursor: move; }
.sv-bar.busy .sv-move, .sv-bar.busy label, .sv-bar.busy .sv-play, .sv-bar.busy .sv-reset { opacity: .35; }
.sv-panel { position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); display: grid; gap: 12px; width: min(280px, calc(100% - 20px)); box-sizing: border-box; padding: 14px; border-radius: 18px; background: rgba(11, 10, 9, .88); border: 1px solid rgba(243, 236, 226, .16); color: #f3ece2; font: 500 13px/1.3 "Geist", system-ui, sans-serif; z-index: 3; }
.sv-panel[hidden] { display: none; }
.sv-panel .sv-orbit, .sv-panel .sv-fly { display: grid; gap: 12px; }
.sv-panel .sv-stops { display: flex; gap: 6px; }
.sv-panel .sv-stops button { all: unset; box-sizing: border-box; flex: 1; text-align: center; padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(243, 236, 226, .2); cursor: pointer; }
.sv-panel .sv-stops .sv-clear-stops { flex: 0 0 auto; }
.sv-panel .sv-stops button:focus-visible { outline: 2px solid #c6f24e; outline-offset: 2px; }
.sv-panel .sv-go:disabled { opacity: .45; cursor: default; }
.sv-panel .sv-orbit[hidden], .sv-panel .sv-fly[hidden] { display: none; }
.sv-panel fieldset { border: 0; margin: 0; padding: 0; display: flex; align-items: center; gap: 6px; }
.sv-panel legend { float: left; margin-right: auto; padding: 0; }
.sv-panel fieldset label { position: relative; min-width: 40px; height: 36px; display: grid; place-items: center; border-radius: 10px; border: 1px solid rgba(243, 236, 226, .2); cursor: pointer; }
.sv-panel fieldset input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.sv-panel fieldset label:has(input:checked) { background: #c6f24e; color: #1e2a00; border-color: #c6f24e; }
.sv-panel fieldset label:has(input:focus-visible) { outline: 2px solid #c6f24e; outline-offset: 2px; }
.sv-panel small { color: rgba(243, 236, 226, .7); font: inherit; font-size: 12px; }
.sv-panel .sv-go { all: unset; box-sizing: border-box; text-align: center; padding: 11px; border-radius: 999px; background: #c6f24e; color: #1e2a00; font-weight: 650; cursor: pointer; }
.sv-panel .sv-go:focus-visible { outline: 2px solid #f3ece2; outline-offset: 2px; }
.sv-unfilmed { position: absolute; left: 50%; bottom: 58px; transform: translateX(-50%); padding: 6px 12px; border-radius: 999px; background: rgba(11, 10, 9, .72); color: rgba(243, 236, 226, .9); font: 500 12px/1.3 "Geist", system-ui, sans-serif; pointer-events: none; white-space: nowrap; opacity: 0; transition: opacity .3s ease-out; }
.sv-unfilmed.is-visible { opacity: 1; }
.sv-help { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); padding: 8px 14px; border-radius: 14px; /* it wraps to 2-3 lines: a full pill's round ends ran into them */ background: rgba(11, 10, 9, .6);
  color: rgba(243, 236, 226, .8); font: 400 12px/1.35 "Geist", system-ui, sans-serif; pointer-events: none; transition: opacity .6s; text-align: center; max-width: calc(100% - 128px); }
@media (max-width: 420px) { .sv-bar input[type=range] { width: 44px; } .sv-bar .sv-word { display: none; } .sv-bar { gap: 8px; } }
/* fingers: 44 px to hit, the same 32 px to see (they were the only controls under 44) */
@media (pointer: coarse) { .sv-bar button { position: relative; } .sv-bar button::after { content: ""; position: absolute; inset: -6px; } .sv-bar input[type=range] { height: 44px; margin: -8px 0; } }
`; // ds-allow-hardcode: this module also runs on the scans page, which doesn't share the app's design tokens
const ICONS = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
  move: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>',
  speed: '<svg viewBox="0 0 24 24"><path d="M4 15a8 8 0 1 1 16 0"/><path d="M12 15l4-5"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};
// PlayCanvas draws a splat whose centre is nearer than the camera's near plane anyway (its shader clamps the depth
// instead of dropping it), so a larger nearClip alone hides nothing. One added line in its splat-centre shader piece,
// in both its WebGL (GLSL) and WebGPU (WGSL) versions, drops those splats; that is what "Clear view" moves.
// camera_params is [1/far, far, near, ortho]. Patched before any splat shader is built.
// The same patch adds the sky cut: sv_sky is (up, height). A splat higher than that (above every filming camera and
// the subject's top: sky, ceiling, treetops) was only ever filmed from below, and training leaves its unseen top as
// big flat blobs; when the eye is above such a splat it is hidden, so a view from above sees the subject, not the sky.
// And the wall cut, the same sideways: sv_ring is the walk's middle and radius. A splat beyond the walk (a room's wall, a
// fence) was only filmed from inside it; when the eye is further out than it, on its side, it's hidden, so from outside a
// room you see in, not the walls' unfilmed backs as white spikes (Gabe inside, 2026-12-05). The ground is never cut
// (sv_floor: the subject's floor plus a tenth of its height): it hid the grass outside the walk as a black crescent seen
// from above (you, outside, 2026-12-06). Rooms have no floor saved, so their cut is as before.
// sv_wall0/1/2: a room's own, from outside or above it (roomWalls below); sv_plan: the same by the house's real outline (houseMask).
// sv_dome, sv_show: the backdrop hung far behind a person or thing (domeOf below) is only drawn while the eye is about where the filming was.
function patchNearCut(pc, device) {
  for (const [lang, decl, declAdd, anchor, line] of [
    [pc.SHADERLANGUAGE_GLSL, 'uniform mat4 matrix_view;', 'uniform vec4 sv_sky;\nuniform float sv_eyeh;\nuniform vec4 sv_ring;\nuniform vec3 sv_eye;\nuniform float sv_floor;\nuniform vec4 sv_wall0;\nuniform vec4 sv_wall1;\nuniform vec4 sv_wall2;\nuniform highp sampler2D sv_plan;\nuniform vec4 sv_planx;\nuniform vec4 sv_planz;', 'vec4 centerView = modelView * vec4(modelCenter, 1.0);',
      'if (max(max(abs(dot(modelCenter, sv_wall0.xyz) - sv_wall0.w), abs(dot(modelCenter, sv_wall1.xyz) - sv_wall1.w)), abs(dot(modelCenter, sv_wall2.xyz) - sv_wall2.w)) > 1.0) { return false; }\n\tif (camera_params.w != 1.0 && -centerView.z < camera_params.z) { return false; }\n\tfloat svH = dot(modelCenter, sv_sky.xyz); if (svH > sv_sky.w && svH < sv_eyeh) { return false; }\n\tvec3 svQ = modelCenter - sv_ring.xyz; vec3 svP = svQ - dot(svQ, sv_sky.xyz) * sv_sky.xyz; vec3 svE = sv_eye - sv_ring.xyz; svE -= dot(svE, sv_sky.xyz) * sv_sky.xyz; float svR = length(svP); if (svR > sv_ring.w && svH > sv_floor && dot(svP, svE) > svR * svR) { return false; }\n\tif (dot(sv_planx.xyz, sv_planx.xyz) > 0.0) { vec2 svG = vec2(dot(modelCenter, sv_planx.xyz) + sv_planx.w, dot(modelCenter, sv_planz.xyz) + sv_planz.w); vec4 svM = texture(sv_plan, clamp(svG, 0.0, 256.0) / 256.0); vec2 svO = vec2(dot(sv_eye, sv_planx.xyz) + sv_planx.w, dot(sv_eye, sv_planz.xyz) + sv_planz.w); if (svM.r > 0.5 || (svM.a > 0.5 && svH > sv_floor && dot(svM.gb - 0.5, svO - svG) > 0.0)) { return false; } }'],
    [pc.SHADERLANGUAGE_WGSL, 'uniform matrix_view: mat4x4f;', 'uniform sv_sky: vec4f;\nuniform sv_eyeh: f32;\nuniform sv_ring: vec4f;\nuniform sv_eye: vec3f;\nuniform sv_floor: f32;\nuniform sv_wall0: vec4f;\nuniform sv_wall1: vec4f;\nuniform sv_wall2: vec4f;\nvar sv_plan: texture_2d<f32>;\nuniform sv_planx: vec4f;\nuniform sv_planz: vec4f;', 'let centerView: vec4f = modelView * vec4f(modelCenter, 1.0);',
      'if (max(max(abs(dot(modelCenter, uniform.sv_wall0.xyz) - uniform.sv_wall0.w), abs(dot(modelCenter, uniform.sv_wall1.xyz) - uniform.sv_wall1.w)), abs(dot(modelCenter, uniform.sv_wall2.xyz) - uniform.sv_wall2.w)) > 1.0) { return false; }\n\tif (uniform.camera_params.w != 1.0 && -centerView.z < uniform.camera_params.z) { return false; }\n\tlet svH: f32 = dot(modelCenter, uniform.sv_sky.xyz); if (svH > uniform.sv_sky.w && svH < uniform.sv_eyeh) { return false; }\n\tlet svQ: vec3f = modelCenter - uniform.sv_ring.xyz; let svP: vec3f = svQ - dot(svQ, uniform.sv_sky.xyz) * uniform.sv_sky.xyz; var svE: vec3f = uniform.sv_eye - uniform.sv_ring.xyz; svE = svE - dot(svE, uniform.sv_sky.xyz) * uniform.sv_sky.xyz; let svR: f32 = length(svP); if (svR > uniform.sv_ring.w && svH > uniform.sv_floor && dot(svP, svE) > svR * svR) { return false; }\n\tif (dot(uniform.sv_planx.xyz, uniform.sv_planx.xyz) > 0.0) { let svG: vec2f = vec2f(dot(modelCenter, uniform.sv_planx.xyz) + uniform.sv_planx.w, dot(modelCenter, uniform.sv_planz.xyz) + uniform.sv_planz.w); let svU: vec2f = clamp(svG - 0.5, vec2f(0.0), vec2f(255.0)); let svI: vec2i = vec2i(floor(svU)); let svF: vec2f = fract(svU); let svI1: vec2i = min(svI + vec2i(1, 1), vec2i(255, 255)); let svM: vec4f = mix(mix(textureLoad(sv_plan, svI, 0), textureLoad(sv_plan, vec2i(svI1.x, svI.y), 0), svF.x), mix(textureLoad(sv_plan, vec2i(svI.x, svI1.y), 0), textureLoad(sv_plan, svI1, 0), svF.x), svF.y); let svO: vec2f = vec2f(dot(uniform.sv_eye, uniform.sv_planx.xyz) + uniform.sv_planx.w, dot(uniform.sv_eye, uniform.sv_planz.xyz) + uniform.sv_planz.w); if (svM.r > 0.5 || (svM.a > 0.5 && svH > uniform.sv_floor && dot(svM.gb - 0.5, svO - svG) > 0.0)) { return false; } }'],
  ]) {
    const chunks = pc.ShaderChunks?.get(device, lang), src = chunks?.get('gsplatCenterVS');
    if (!src || src.includes('svNearCut') || !src.includes(anchor) || !src.includes(decl)) continue; // another PlayCanvas version: Clear view and the sky cut just do nothing
    const mod = chunks.get('gsplatModifyVS'), glsl = lang === pc.SHADERLANGUAGE_GLSL, head = glsl ? 'void modifySplatColor(vec3 center, inout vec4 color) {' : 'fn modifySplatColor(center: vec3f, color: ptr<function, vec4f>) {';
    if (mod?.includes(head)) chunks.set('gsplatModifyVS', mod.replace(head, glsl ? `uniform vec4 sv_dome;\nuniform float sv_show;\nuniform vec4 sv_near;\n${head}\n\tif (distance(center, sv_dome.xyz) > sv_dome.w) { color.a *= sv_show; }\n\tif (sv_near.w > 0.0) { color.a *= smoothstep(sv_near.w * 0.35, sv_near.w, distance(center, sv_near.xyz)); }`
      : `uniform sv_dome: vec4f;\nuniform sv_show: f32;\nuniform sv_near: vec4f;\n${head}\n\tif (distance(center, uniform.sv_dome.xyz) > uniform.sv_dome.w) { (*color).a = (*color).a * uniform.sv_show; }\n\tif (uniform.sv_near.w > 0.0) { (*color).a = (*color).a * smoothstep(uniform.sv_near.w * 0.35, uniform.sv_near.w, distance(center, uniform.sv_near.xyz)); }`));
    chunks.set('gsplatCenterVS', src.replace(decl, `${decl}\n${declAdd}`).replace(anchor, `${anchor}\n#ifndef GSPLAT_CENTER_NOPROJ\n\t${line} // svNearCut\n#endif`));
  }
}

// A room opens where it was filmed from, not from outside it, looking the way that camera looked. With a floor plan
// (view.shape.plan, js/roomsolve.js), the camera that looks level and furthest across open floor: the one that stood furthest
// back facing the walk's middle opened room_living.mov in its blurriest corner, at the dining table's edge (2026-12-19).
// It turns round a point just in front, so dragging is looking round from where the filming stood: orbiting a point
// across the room swung the eye through places nobody filmed (a room is only sharp from near its cameras). null without cameras.
// A room's metre in its own units: floor to ceiling is taken as 2.5 m (COLMAP's units are arbitrary); else the filming walk's
// radius, about a metre round a room's middle. null for anything that isn't a room.
export function roomMetre(view) {
  if (!view.room) return null;
  const pl = view.shape?.planes || [], lo = pl.find(p => p.axis === 1 && p.side < 0), hi = pl.find(p => p.axis === 1 && p.side > 0);
  if (lo && hi && hi.at - lo.at > 0) return (hi.at - lo.at) / 2.5;
  const ring = walkRing(view); return ring ? ring.r : 1;
}

// Where a room's ceiling is, along up: from above it the ceiling is hidden, so you look down into the rooms; from below it shows.
// { eye: over this height it's hidden, cut: what is hidden starts here }. null for anything else, and for a room whose ceiling wasn't found.
export function roomCeiling(view) {
  const metre = roomMetre(view), hi = metre && (view.shape?.planes || []).find(p => p.axis === 1 && p.side > 0); if (!hi) return null;
  const up = view.shape.ax?.[1] || view.up, l = Math.hypot(...up) || 1;
  return { up: up.map(v => v / l), eye: hi.at / l, cut: hi.at / l - 0.35 * metre }; // the ceiling's splats are thick and hang a little under it
}

// The dome of sky and far background put behind a person or thing for training (js/backdrop.js, since 2026-12-24) is a painted shell ten walks off: from outside the filming it
// showed as a ring round the scene. It fades as the eye leaves the walk; everything really filmed stays where it is, solid. Tried and thrown out at the owner's word
// (2026-12-26): moving the shell along with the eye, and melting it and the far scenery into a blurred surround: nothing to hold on to, you lose your place.
// { c: the walk's middle, from: how far off the shell starts, show(eye): 1 in the walk, 0 well outside }
export function domeOf(view) {
  if (view.room || !(view.cams?.length >= 8)) return null;
  const C = view.cams.map(k => [0, 1, 2].map(j => -(k.R[j] * k.t[0] + k.R[3 + j] * k.t[1] + k.R[6 + j] * k.t[2]))), c = [0, 1, 2].map(a => C.reduce((s, p) => s + p[a], 0) / C.length), walk = Math.max(...C.map(p => Math.hypot(...p.map((v, a) => v - c[a]))));
  return { c, from: 8.5 * walk, show: eye => { const t = Math.max(0, Math.min(1, (Math.hypot(...c.map((v, a) => eye[a] - v)) / walk - 1.1) / 0.9)); return 1 - t * t * (3 - 2 * t); } };
}

// Looked at from outside or above, a room shows no further than its walls and floor: what's half a metre behind them is streaks and stray blobs, drawn
// for what the filming saw through a window or past a wall's edge. And the walls the eye is behind are hidden, so you look in. From
// inside, nothing is hidden. eye => three [x, y, z, w], along, up and across: a splat at p is hidden where |p.xyz - w| > 1 (all 0: none).
// A scan that knows its house (view.shape.house, js/house.js) is cut at its real outline, not a box round it: from outside or above, what's beyond the outer
// walls is hidden, and those walls themselves where the eye is behind them. { rgba (256 x 256: beyond, the way out of the nearest wall, by a wall), x, z (plan to pixels) } or null.
export function houseMask(shape) {
  const H = shape?.house, n = 256; if (!H?.cells?.length || !H.edges?.length) return null;
  const F = shape.planes.find(p => p.axis === 1 && p.side < 0)?.at, T = shape.planes.find(p => p.axis === 1 && p.side > 0)?.at, m = (T - F) / 2.5, E = H.edges; if (!(m > 0)) return null;
  const lo = [0, 1].map(k => Math.min(...E.flatMap(e => [e[k], e[k + 2]])) - m), hi = [0, 1].map(k => Math.max(...E.flatMap(e => [e[k], e[k + 2]])) + m), c = Math.max(hi[0] - lo[0], hi[1] - lo[1]) / n, rgba = new Uint8Array(4 * n * n);
  const inside = (x, z) => H.cells.some(P => { let q = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) q = !q; return q; });
  const out = E.map(e => { const dx = e[2] - e[0], dz = e[3] - e[1], l = Math.hypot(dx, dz) || 1, N = [dz / l, -dx / l], a = [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2]; return inside(a[0] + 0.05 * m * N[0], a[1] + 0.05 * m * N[1]) ? N.map(v => -v) : N; });
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = lo[0] + (i + 0.5) * c, z = lo[1] + (j + 0.5) * c, on = inside(x, z); let d = Infinity, w = 0; E.forEach((e, k) => { const dx = e[2] - e[0], dz = e[3] - e[1], t = Math.max(0, Math.min(1, ((x - e[0]) * dx + (z - e[1]) * dz) / (dx * dx + dz * dz || 1))), q = Math.hypot(x - e[0] - t * dx, z - e[1] - t * dz); if (q < d) { d = q; w = k; } });
    rgba.set([!on && d > 0.15 * m ? 255 : 0, Math.round(127.5 + 127 * out[w][0]), Math.round(127.5 + 127 * out[w][1]), !on || d < 0.2 * m ? 255 : 0], 4 * (j * n + i));
  }
  return { rgba, n, x: [...shape.ax[0].map(v => v / c), -lo[0] / c], z: [...shape.ax[2].map(v => v / c), -lo[1] / c], floor: F + 0.15 * m };
}
export function roomWalls(view) {
  const none = [0, 1, 2].map(() => [0, 0, 0, 0]), metre = roomMetre(view), ceil = roomCeiling(view), ax = view.shape?.ax, at = (a, s) => view.shape?.planes?.find(p => p.axis === a && p.side === s)?.at;
  if (!ceil || !ax || [0, 1, 2].some(a => at(a, -1) == null || at(a, 1) == null)) return () => none;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], W = [0, 1, 2].map(a => ({ u: ax[a], lo: at(a, -1), hi: at(a, 1) + (a === 1 ? 9 * metre : 0) })); // the ceiling has its own rule
  return eye => {
    const past = W.map(({ u, lo, hi }) => { const q = dot(eye, u); return q < lo ? -1 : q > hi ? 1 : 0; }); if (dot(eye, ceil.up) < ceil.eye && !past.some(Boolean)) return none;
    return W.map(({ u, lo, hi }, i) => { const a = lo + (past[i] < 0 ? (i === 1 ? -0.15 : 0.15) : -0.5) * metre, b = hi + (past[i] > 0 ? -0.15 : 0.5) * metre, h = (b - a) / 2; return [...u.map(v => v / h), (a + b) / 2 / h]; });
  };
}

export function roomStart(view) {
  const good = (view.cams || []).filter(k => !k.off), cams = good.length < 8 ? view.cams || [] : good; if (cams.length < 8) return null; // off: a frame in the wrong place, which taught the splat nothing: house 1 opened on one, inside a smear (2026-12-28)
  const C = cams.map(k => [0, 1, 2].map(j => -(k.R[j] * k.t[0] + k.R[3 + j] * k.t[1] + k.R[6 + j] * k.t[2]))), M = [0, 1, 2].map(j => C.reduce((s, c) => s + c[j], 0) / C.length);
  const F = i => [cams[i].R[6], cams[i].R[7], cams[i].R[8]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let best = -Infinity, k = 0;
  const p = view.shape?.plan;
  const metre = roomMetre(view) || 1; let shut = false; // shut: a wall right behind
  if (p?.open) {
    const v = new Uint8Array(p.nx * p.nz); let o = 0, cur = 0; for (const r of p.open) { v.fill(cur, o, o + r); o += r; cur = 1 - cur; }
    const at = (x, z) => { const X = Math.floor((x - p.x0) / p.cell), Z = Math.floor((z - p.z0) / p.cell); return X >= 0 && Z >= 0 && X < p.nx && Z < p.nz && v[X + Z * p.nx]; };
    const way = C.map((_, i) => { const f = F(i); return Math.floor(((Math.atan2(dot(f, p.b), dot(f, p.a)) / Math.PI + 1) * 6) % 12); }), near = (i, j) => Math.hypot(C[i][0] - C[j][0], C[i][1] - C[j][1], C[i][2] - C[j][2]) < 1.5 * metre;
    for (let i = 0; i < C.length; i++) {
      const f = F(i), lv = dot(f, p.up); if (Math.abs(lv) > 0.35) continue; // looking at the floor or the ceiling
      const h = [0, 1, 2].map(j => f[j] - lv * p.up[j]), l = Math.hypot(...h), da = dot(h, p.a) / l, db = dot(h, p.b) / l;
      let x = dot(C[i], p.a), z = dot(C[i], p.b), L = 0; while (L < 15 && at(x, z)) { x += da * p.cell; z += db * p.cell; L += p.cell; }
      // the longest line ahead alone opened house 2 at the dead end of its hallway, black all round (2026-12-25): somewhere to turn in counts as much, by how many of 12 ways were filmed from within 1.5 m
      let ways = 0; for (let j = 0; j < C.length; j++) if (near(i, j)) ways |= 1 << way[j]; let n = 0; for (; ways; ways &= ways - 1) n++;
      const s = n * Math.min(L, 5 * metre); if (s > best) { best = s; k = i; }
    }
    { const f = F(k), x = c => dot(C[k], p[c]) - 0.4 * metre * dot(f, p[c]); shut = !at(x('a'), x('b')); }
  }
  // no plan (a room COLMAP placed): the camera with the most others within a metre, looking level: where a loop was walked, the best
  // filmed place. 'Furthest back, facing the middle' opened the owner's first floor sideways on the stairs, between rooms (2026-12-20)
  if (best <= 0) { const m = roomMetre(view) || 1, up = view.up; for (let i = 0; i < C.length; i++) { const f = F(i), lv = Math.abs(dot(f, up)) / (Math.hypot(...up) || 1); if (lv > 0.35) continue; let c = 0; for (let j = 0; j < C.length; j++) if (Math.hypot(C[i][0] - C[j][0], C[i][1] - C[j][1], C[i][2] - C[j][2]) < m) c++; if (c > best) { best = c; k = i; } } }
  if (best <= 0) for (let i = Math.floor(0.1 * C.length); i < Math.ceil(0.9 * C.length); i++) { const d = M.map((m, j) => m - C[i][j]), s = dot(F(i), d); if (s > best) { best = s; k = i; } }
  const dist = C.map(c => Math.hypot(c[0] - M[0], c[1] - M[1], c[2] - M[2])).sort((a, b) => a - b), r = Math.max(0.15, 0.1 * dist[dist.length >> 1]), f = F(k);
  const back = shut ? 0 : 0.4 * (roomMetre(view) || 0); // a step back from where it was filmed: more of the room in view at the start
  return { eye: C[k].map((c, j) => c - back * f[j]), target: C[k].map((c, j) => c + r * f[j]) };
}

// The walk's middle and radius (round the up axis) from the filming cameras, for the wall cut; null without cameras.
export function walkRing(view, up = view.up) {
  const C = (view.cams || []).map(({ R, t }) => [0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2])));
  if (C.length < 4) return null;
  const c = [0, 1, 2].map(a => C.reduce((x, p) => x + p[a], 0) / C.length), u = up, r = Math.max(...C.map(p => { const d = p.map((v, a) => v - c[a]), h = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]; return Math.hypot(d[0] - h * u[0], d[1] - h * u[1], d[2] - h * u[2]); }));
  return { c, r };
}

// Height (along up) above which splats count as sky: view.sky if saved; else, with the subject's box, its top or the
// filming cameras' upper quartile, whichever is higher (one shot held overhead indoors left the ceiling's blocky blobs
// below the highest camera; you, inside, 2026-12-05); with cameras alone the highest one. null when there's neither.
export function skyHeight(view, up = view.up) {
  if (typeof view.sky === 'number') return view.sky;
  const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const hs = (view.cams || []).map(({ R, t }) => d([0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2])), up)).sort((a, b) => a - b);
  if (view.box?.top != null) return Math.max(d(view.box.c, up) + view.box.top, hs.length ? hs[Math.round(0.75 * (hs.length - 1))] : -Infinity);
  return hs.length ? hs[hs.length - 1] : null;
}
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, String(v)); } catch { return null; } };

const wearStyle = () => { if (!document.getElementById('sv-style')) document.head.append(Object.assign(document.createElement('style'), { id: 'sv-style', textContent: STYLE })); };
// Move: a plain drag slides the view instead of turning it. Right-drag always did, but nobody finds that on a trackpad (the owner, 2026-12-29)
function moveButton(stage) {
  const el = Object.assign(document.createElement('button'), { type: 'button', className: 'sv-move', title: 'Drag to move instead of turn', innerHTML: `${ICONS.move}<span class="sv-word">Move</span>` });
  const set = on => { el.setAttribute('aria-pressed', String(on)); stage.classList.toggle('sv-moving', on); };
  el.setAttribute('aria-label', 'Drag to move'); el.addEventListener('click', () => set(el.getAttribute('aria-pressed') !== 'true')); el.addEventListener('pointerdown', e => e.stopPropagation()); set(false);
  return { el, set, slides: e => el.getAttribute('aria-pressed') === 'true' || e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey };
}
function helpTip(stage) {
  const tip = Object.assign(document.createElement('div'), { className: 'sv-help', textContent: matchMedia('(pointer: coarse)').matches ? 'Drag to turn · two fingers to zoom and move' : 'Drag to turn · right-drag to move · scroll to zoom · W A S D to fly · Q E down/up' });
  stage.append(tip); setTimeout(() => { tip.style.opacity = '0'; }, 6000); return tip;
}
const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
// The splat viewer's hold, for the 3D models (js/model-view.js, js/pose-page.js), so every view is held the same way. do: { turn(dx, dy), pan(dx, dy) in
// pixels, zoom(k), fly(dt, x, y, z), reset(), tap(e), held() }. tick(dt): call it every frame, for the keys.
export function holdView(stage, canvas, { turn, pan, zoom, fly, reset, tap, held }) {
  wearStyle(); const bar = Object.assign(document.createElement('div'), { className: 'sv-bar' }), hand = moveButton(stage), back = Object.assign(document.createElement('button'), { type: 'button', className: 'sv-reset', innerHTML: ICONS.reset });
  back.setAttribute('aria-label', 'Back to the start'); back.addEventListener('click', () => { held?.(); reset(); }); bar.append(hand.el, back); stage.append(bar); const tip = helpTip(stage);
  const pts = new Map(), keys = new Set(); let pinch = 0, mid = null, slide = false, moved = 0, over = false;
  const two = () => { const [a, b] = [...pts.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]; };
  const L = [[canvas, 'pointerdown', e => { held?.(); canvas.setPointerCapture(e.pointerId); if (!pts.size) moved = 0; pts.set(e.pointerId, [e.clientX, e.clientY]); slide = hand.slides(e); if (pts.size === 2) { [pinch, mid] = two(); moved = Infinity; } }],
    [canvas, 'pointermove', e => { const l = pts.get(e.pointerId); if (!l) return; const dx = e.clientX - l[0], dy = e.clientY - l[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { const [g, m] = two(); if (pinch) zoom(pinch / g); if (mid) pan(m[0] - mid[0], m[1] - mid[1]); pinch = g; mid = m; } else if (pts.size === 1) (slide ? pan : turn)(dx, dy); }],
    [canvas, 'pointerup', e => { const was = pts.delete(e.pointerId); pinch = 0; mid = null; if (was && !pts.size && moved <= 6 && !e.button) tap?.(e); }],
    [canvas, 'pointercancel', e => { pts.delete(e.pointerId); pinch = 0; mid = null; }], [canvas, 'contextmenu', e => e.preventDefault()],
    [canvas, 'wheel', e => { e.preventDefault(); held?.(); zoom(Math.exp(e.deltaY * 0.0012)); }],
    [stage, 'pointerenter', () => { over = true; }], [stage, 'pointerleave', () => { over = false; keys.clear(); }], [window, 'blur', () => keys.clear()], [window, 'keyup', e => keys.delete(e.code)],
    // only while the pointer is over the view or it has the focus, never while typing, and not the browser's own shortcuts
    [window, 'keydown', e => { if (e.metaKey || e.ctrlKey || e.altKey || !(over || stage.contains(document.activeElement)) || e.target.matches?.('input, textarea, select') || !MOVE.includes(e.code)) return; keys.add(e.code); if (!e.code.startsWith('Shift')) { held?.(); e.preventDefault(); } }]];
  for (const [el, n, f] of L) el.addEventListener(n, f, { passive: false }); canvas.style.touchAction = 'none'; if (!stage.hasAttribute('tabindex')) stage.tabIndex = 0; stage.dataset.viewer = '';
  return {
    tick(dt) { if (!keys.size) return; const k = (...n) => +n.some(v => keys.has(v)), x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), y = k('KeyE') - k('KeyQ'), z = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'); if (x || y || z) fly(Math.min(dt, 0.1) * (k('ShiftLeft', 'ShiftRight') ? 2.5 : 1), x, y, z); },
    destroy() { for (const [el, n, f] of L) el.removeEventListener(n, f); hand.set(false); bar.remove(); tip.remove(); },
  };
}

// pc: the PlayCanvas module. app, cam: its Application and camera entity. stage: the element holding the canvas.
// view: { target, eye, up, and sky or cams/box for the sky cut } (view.json). Returns { reset, destroy, state }.
// start: { az, el, zoom } to open at the same angle as another scan (zoom = distance / its start distance).
export function mountControls(pc, app, cam, stage, view, { bar = true, help = true, start = null } = {}) {
  patchNearCut(pc, app.graphicsDevice);
  if (view.room) Object.assign(view, roomStart(view) || {});
  if (bar) wearStyle();
  const hand = moveButton(stage);
  const V = a => new pc.Vec3(a[0], a[1], a[2]);
  const U = V(view.up).normalize(), T0 = V(view.target), toEye = V(view.eye).sub(T0), dist0 = Math.max(0.3, toEye.length());
  // Orbit basis: a and b span the ground plane under "up".
  const a = toEye.clone().sub(U.clone().mulScalar(toEye.dot(U))).normalize(), b = new pc.Vec3().cross(U, a).normalize();
  const el0 = Math.asin(Math.max(-1, Math.min(1, toEye.dot(U) / dist0)));
  const metre = roomMetre(view);
  const st = { T: T0.clone(), az: 0, el: el0, dist: dist0, vaz: 0, vel: 0, auto: (store('splatlet.orbit') ?? (matchMedia('(prefers-reduced-motion: reduce)').matches ? '0' : '1')) !== '0', speed: +(store('splatlet.orbitSpeed') || 0.25), clear: +(store('splatlet.clear') ?? (view.room ? 0.05 : 0.35)) };
  const home = () => Object.assign(st, { T: T0.clone(), az: 0, el: el0, dist: dist0, vaz: 0, vel: 0 });
  if (start) Object.assign(st, { az: start.az, el: start.el, dist: dist0 * start.zoom });
  // The camera may orbit almost straight over and under the subject (89°: at 90° "up" is undefined). It was held to
  // the filming cameras' angles (unfilmed views smear: under the chin, the top of the head); the user wants the full range.
  const minEl = -1.55, maxEl = 1.55;
  // Past the filming: the highest and lowest the cameras went, as seen from the target. Looked at from well above them
  // (more than 15°) nothing filmed the top of the head, which comes out thin and the face doubled (the user's Splat 4,
  // highest camera 8° over the head, 2026-12-08); the view says so instead of leaving it a mystery.
  const camEl = (view.cams || []).map(k => { const C = V([0, 1, 2].map(j => -(k.R[j] * k.t[0] + k.R[3 + j] * k.t[1] + k.R[6 + j] * k.t[2]))).sub(T0), l = C.length(); return l > 0 ? Math.asin(Math.max(-1, Math.min(1, C.dot(U) / l))) : 0; });
  const elTop = camEl.length >= 8 ? Math.max(...camEl) + 0.26 : Infinity, elLow = camEl.length >= 8 ? Math.min(...camEl) - 0.26 : -Infinity;
  const unfilmed = bar && !view.room && camEl.length >= 8 ? Object.assign(document.createElement('div'), { className: 'sv-unfilmed' }) : null;
  if (unfilmed) { unfilmed.setAttribute('role', 'status'); stage.append(unfilmed); }
  // Sky cut (patchNearCut). No margin above the line: the blobs lie flat just above the cameras, seen edge-on.
  // rooms: no sky or wall cut. Both were made for looking at a person from outside (the sky over a head, a wall between you and
  // them); in a room the 'sky' is the ceiling and upper walls, which went black as soon as the eye rose above the filming (2026-12-20)
  // What is hidden is the ceiling alone, and only from above it (2026-12-24)
  const ceil = roomCeiling(view), sky = view.room ? ceil?.cut ?? null : skyHeight(view), skyUp = ceil ? V(ceil.up) : U;
  const skyV = new Float32Array([skyUp.x, skyUp.y, skyUp.z, sky ?? 1e30]), skyU = app.graphicsDevice.scope.resolve('sv_sky'), eyeU = app.graphicsDevice.scope.resolve('sv_eyeh');
  // Wall cut (patchNearCut): 10% outside the walk, so the walk's own edge and what's on it stay
  const ring = view.room ? null : walkRing(view), ringV = new Float32Array(ring ? [...ring.c, 1.1 * ring.r] : [0, 0, 0, 1e30]), ringU = app.graphicsDevice.scope.resolve('sv_ring'), eyePosU = app.graphicsDevice.scope.resolve('sv_eye'), eyeP = new Float32Array(3);
  const bx = view.box, floorH = bx?.floor != null && bx.top != null ? bx.c[0] * U.x + bx.c[1] * U.y + bx.c[2] * U.z + bx.floor + 0.1 * (bx.top - bx.floor) : -1e30, floorU = app.graphicsDevice.scope.resolve('sv_floor');

  const dome = domeOf(view), domeU = app.graphicsDevice.scope.resolve('sv_dome'), showU = app.graphicsDevice.scope.resolve('sv_show'), domeV = new Float32Array(dome ? [...dome.c, dome.from] : [0, 0, 0, 1e30]);
  const nearU = app.graphicsDevice.scope.resolve('sv_near'), nearV = new Float32Array(4);
  const walls = roomWalls(view), wallU = [0, 1, 2].map(i => app.graphicsDevice.scope.resolve(`sv_wall${i}`));

  const mask = houseMask(view.shape), planN = mask?.n || 256, planT = new pc.Texture(app.graphicsDevice, { width: planN, height: planN, format: pc.PIXELFORMAT_RGBA8, mipmaps: false, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE, levels: [mask?.rgba || new Uint8Array(4 * planN * planN)] }), planU = ['sv_plan', 'sv_planx', 'sv_planz'].map(n => app.graphicsDevice.scope.resolve(n));
  const place = () => {
    const ce = Math.cos(st.el), p = st.T.clone()
      .add(a.clone().mulScalar(Math.cos(st.az) * ce * st.dist))
      .add(b.clone().mulScalar(Math.sin(st.az) * ce * st.dist))
      .add(U.clone().mulScalar(Math.sin(st.el) * st.dist));
    cam.setPosition(p); cam.lookAt(st.T, U);
    // Clear view at 0 hides nothing on people/objects (sky and wall cuts turn off with it). On rooms, ceiling/wall hiding
    // stays active regardless of Clear view so bird's-eye views stay clean; Clear view itself softly fades nearby floaters
    // in a sphere around the eye instead of slicing a hard nearClip scan line across walls and furniture.
    const all = st.clear === 0, roomHide = !!view.room || !all;
    skyV[3] = !roomHide || sky == null ? 1e30 : sky; ringV[3] = !roomHide || !ring ? 1e30 : 1.1 * ring.r;
    cam.camera.nearClip = view.room ? dist0 / 300 : Math.max(dist0 / 300, Math.min(st.dist, dist0) * st.clear);
    cam.camera.farClip = (metre ? 100 * metre : dist0 * 80) + 2 * p.distance(T0); // a room's opening distance is a step: 80 of them cut off a big room's far end
    const eyeH = p.dot(skyUp);
    const overCeil = ceil && eyeH >= ceil.eye - 0.12 * metre;
    if (overCeil && roomHide && sky != null) {
      // Zoomed-out bird's-eye "blueprint" view: smoothly lower the horizontal cut from ceil.cut down to ~1.5 m above the floor
      // as the camera rises above the room, cleanly peeling away ceiling blobs and fuzzy upper wall tops while keeping all furniture & floor.
      const above = Math.max(0, eyeH - ceil.eye);
      const t = Math.min(1, above / (2.0 * metre));
      const blueprintCut = ceil.eye - 1.0 * metre; // ~1.5 m above floor on a 2.5 m ceiling
      skyV[3] = ceil.cut + (blueprintCut - ceil.cut) * (t * t * (3 - 2 * t));
    }
    skyU.setValue(skyV); eyeU.setValue(sky == null || eyeH < (ceil ? ceil.eye - 0.12 * metre : sky) ? -1e30 : ceil ? 1e30 : eyeH); // eye below the sky line: nothing hidden; over a room (bird's-eye), ceiling & upper wall haze are cleanly hidden
    eyeP[0] = p.x; eyeP[1] = p.y; eyeP[2] = p.z; ringU.setValue(ringV); eyePosU.setValue(eyeP); floorU.setValue(mask ? mask.floor : floorH);
    nearV[0] = p.x; nearV[1] = p.y; nearV[2] = p.z; nearV[3] = view.room && st.clear > 0 ? Math.min(st.dist, dist0) * Math.min(st.clear, 0.25) : 0; nearU.setValue(nearV);
    domeU.setValue(domeV); showU.setValue(dome ? dome.show(eyeP) : 1);
    const W = walls(eyeP), cut = mask && roomHide && W.some(w => w.some(Boolean)); W.forEach((w, i) => wallU[i].setValue(new Float32Array(roomHide ? w : 4)));
    planU[0].setValue(planT); planU[1].setValue(new Float32Array(cut ? mask.x : 4)); planU[2].setValue(new Float32Array(cut ? mask.z : 4));
    if (unfilmed) { const up = st.el > elTop, down = st.el < elLow; unfilmed.classList.toggle('is-visible', up || down); if (up || down) unfilmed.textContent = up ? 'Not filmed from this high: the top may look thin' : 'Not filmed from this low'; }
  };
  // Shift the target in the camera's own right / up / forward directions (in units of the current distance).
  const shift = (dx, dy, dz) => {
    const right = cam.right.clone(), upv = cam.up.clone(), fwd = cam.forward.clone();
    st.T.add(right.mulScalar(dx * st.dist)).add(upv.mulScalar(dy * st.dist)).add(fwd.mulScalar(dz * st.dist));
  };
  // In stops close up; out has no stop (the ceiling here is only where numbers would run out)
  const zoom = by => { st.dist = Math.max(dist0 * 0.04, Math.min(dist0 * 1e4, st.dist * by)); };
  const keys = new Set();
  let drive = null; // a function that sets the view itself each frame (the 360° video)
  const onUpdate = dt => {
    if (drive) { drive(); place(); return; }
    if (st.auto && view.room) st.az += dt * st.speed * 0.6; // a room turns round in place (round a point a step ahead), from wherever the view is: the sway snapped back to straight ahead
    else if (st.auto) st.az += dt * st.speed;
    else { st.az += st.vaz; st.el += st.vel; st.vaz *= 0.9; st.vel *= 0.9; }
    if (keys.size) {
      // a room: about a metre a second (2.5 with shift), as walking; anything else: a share of the distance to what it turns round.
      // In a room that distance is a step in front, so the keys crept a few centimetres a second (2026-12-20)
      const k = c => keys.has(c), s = dt * (metre ? Math.max(0.6, metre / Math.max(1e-6, st.dist)) : 0.6) * (k('ShiftLeft') || k('ShiftRight') ? 2.5 : 1);
      shift(((k('KeyD') || k('ArrowRight')) - (k('KeyA') || k('ArrowLeft'))) * s, ((k('KeyE')) - (k('KeyQ'))) * s, ((k('KeyW') || k('ArrowUp')) - (k('KeyS') || k('ArrowDown'))) * s);
    }
    st.el = Math.max(minEl, Math.min(maxEl, st.el));
    place();
  };
  app.on('update', onUpdate); place();

  // ── Pointer: orbit, pan, pinch ──
  const pts = new Map(); let pinch = 0, mid = null, panning = false;
  const stopAuto = () => { if (st.auto) setAuto(false); st.vaz = st.vel = 0; };
  const onDown = e => {
    if (drive || e.target.closest('button, input, .sv-bar, .sv-panel')) return; // the 360° video has the view: nothing moves it till it's done
    stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); stopAuto();
    panning = hand.slides(e);
    if (pts.size === 2) { const [p, q] = [...pts.values()]; pinch = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY); mid = [(p.clientX + q.clientX) / 2, (p.clientY + q.clientY) / 2]; }
  };
  const onMove = e => {
    const prev = pts.get(e.pointerId); if (!prev) return;
    pts.set(e.pointerId, e);
    const h = stage.clientHeight || 1;
    if (pts.size === 1 && !panning) {
      st.vaz = -(e.clientX - prev.clientX) * 0.006; st.vel = (e.clientY - prev.clientY) * 0.006;
      st.az += st.vaz; st.el += st.vel; st.vaz *= 0.5; st.vel *= 0.5;
    } else if (pts.size === 1) {
      shift(-(e.clientX - prev.clientX) / h * 1.1, (e.clientY - prev.clientY) / h * 1.1, 0);
    } else if (pts.size === 2) {
      const [p, q] = [...pts.values()], d = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY), m = [(p.clientX + q.clientX) / 2, (p.clientY + q.clientY) / 2];
      if (pinch) zoom(pinch / d);
      if (mid) shift(-(m[0] - mid[0]) / h * 1.1, (m[1] - mid[1]) / h * 1.1, 0);
      pinch = d; mid = m;
    }
  };
  const onEnd = e => { pts.delete(e.pointerId); pinch = 0; mid = null; if (!pts.size) panning = false; };
  const onWheel = e => { e.preventDefault(); e.stopPropagation(); if (drive) return; stopAuto(); zoom(Math.exp(e.deltaY * 0.0012)); };
  const noMenu = e => e.preventDefault();
  stage.addEventListener('pointerdown', onDown); stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onEnd); stage.addEventListener('pointercancel', onEnd);
  stage.addEventListener('wheel', onWheel, { passive: false });
  // A host page that sizes this page to its content (an artifact frame) scrolls itself on the wheel: claim the wheel
  // over the viewer before anything else sees it, and keep scroll from chaining out of the viewer.
  const guard = e => { if (stage.contains(e.target)) e.preventDefault(); };
  addEventListener('wheel', guard, { capture: true, passive: false }); stage.style.overscrollBehavior = 'contain'; stage.addEventListener('contextmenu', noMenu);
  // Keys only while the pointer is over the viewer or it has focus, so typing elsewhere on the page is left alone.
  if (!stage.hasAttribute('tabindex')) stage.tabIndex = 0;
  stage.dataset.viewer = ''; // no focus ring on it (app.css): the arrow keys turn it, and the green outline drew round the 3D view
  let over = false;
  const enter = () => { over = true; }, leave = () => { over = false; keys.clear(); };
  const onKey = e => {
    if (e.type === 'keyup') return keys.delete(e.code);
    if (e.metaKey || e.ctrlKey || e.altKey) return; // the browser's own shortcuts: a Mac never says the S of Cmd+S was let go, and the view flew on
    if (!(over || stage.contains(document.activeElement)) || e.target.matches?.('input[type=text], textarea')) return;
    if (!MOVE.includes(e.code) || drive || e.target.matches?.('input')) return;
    keys.add(e.code); if (!e.code.startsWith('Shift')) { stopAuto(); e.preventDefault(); }
  };
  stage.addEventListener('pointerenter', enter); stage.addEventListener('pointerleave', leave);
  addEventListener('keydown', onKey); addEventListener('keyup', onKey); addEventListener('blur', leave);

  // ── The bar ──
  let ui = null, setAuto = on => { st.auto = on; store('splatlet.orbit', on ? 1 : 0); };
  if (bar) {
    ui = document.createElement('div'); ui.className = 'sv-bar';
    ui.innerHTML = `<button type="button" class="sv-play" aria-label="Auto-orbit" aria-pressed="false"></button>
      <label title="Auto-orbit speed">${ICONS.speed}<span class="sv-word">Speed</span><input type="range" class="sv-speed" min="0.05" max="1" step="0.05" aria-label="Auto-orbit speed"></label>
      <label title="Clear view: hide splats close to the camera">${ICONS.eye}<span class="sv-word">Clear view</span><input type="range" class="sv-clear" min="0" max="0.85" step="0.05" aria-label="Clear view: hide splats close to the camera"></label>
      <button type="button" class="sv-reset" aria-label="Back to the start">${ICONS.reset}</button>`;
    ui.querySelector('.sv-reset').before(hand.el); stage.append(ui);
    const play = ui.querySelector('.sv-play'), speed = ui.querySelector('.sv-speed'), clear = ui.querySelector('.sv-clear');
    const paint = () => { play.setAttribute('aria-pressed', String(st.auto)); play.innerHTML = st.auto ? ICONS.pause : ICONS.play; play.setAttribute('aria-label', st.auto ? 'Stop auto-orbit' : 'Start auto-orbit'); };
    setAuto = on => { st.auto = on; store('splatlet.orbit', on ? 1 : 0); paint(); };
    play.addEventListener('click', () => setAuto(!st.auto));
    const fill = i => i.style.setProperty('--at', `${100 * (i.value - i.min) / (i.max - i.min)}%`);
    speed.value = st.speed; speed.addEventListener('input', () => { fill(speed); st.speed = +speed.value; store('splatlet.orbitSpeed', st.speed); if (!st.auto) setAuto(true); });
    clear.value = st.clear; clear.addEventListener('input', () => { fill(clear); st.clear = +clear.value; store('splatlet.clear', st.clear); });
    fill(speed); fill(clear);
    ui.querySelector('.sv-reset').addEventListener('click', () => home());
    for (const el of ui.querySelectorAll('button, input')) el.addEventListener('pointerdown', e => e.stopPropagation());
    paint();
  }
  const tip = help ? helpTip(stage) : null;

  return {
    state: st,
    bar: ui,
    drive: fn => { drive = fn; pts.clear(); keys.clear(); ui?.querySelectorAll('input, .sv-play, .sv-move, .sv-reset').forEach(el => { el.disabled = !!fn; }); ui?.classList.toggle('busy', !!fn); },
    angle: () => ({ az: st.az, el: st.el, zoom: st.dist / dist0 }),
    reset: home,
    turnAgain: () => hand.set(false), // a drag turns: before the Touch up tools, which hide the button
    setAuto: on => setAuto(on),
    destroy: () => {
      app.off('update', onUpdate);
      for (const [t, f] of [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onEnd], ['pointercancel', onEnd], ['wheel', onWheel], ['contextmenu', noMenu], ['pointerenter', enter], ['pointerleave', leave]]) stage.removeEventListener(t, f);
      removeEventListener('wheel', guard, { capture: true });
      removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('blur', leave);
      hand.set(false); ui?.remove(); tip?.remove(); unfilmed?.remove();
    },
  };
}
