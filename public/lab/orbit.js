// Free orbit camera for a Splat.js session view. Splat.js poses are OpenCV world-to-camera: x_cam = R·X + t, R row-major,
// rows are the camera's right / down / forward axes. The orbit circles the point the filmed cameras all looked at,
// with "up" averaged from the cameras, and starts at the first camera so the first view matches the video.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => mul(a, 1 / (Math.hypot(...a) || 1));
const row = (R, i) => [R[3 * i], R[3 * i + 1], R[3 * i + 2]];
const center = ({ R, t }) => mul([R[0] * t[0] + R[3] * t[1] + R[6] * t[2], R[1] * t[0] + R[4] * t[1] + R[7] * t[2], R[2] * t[0] + R[5] * t[1] + R[8] * t[2]], -1);

// The point nearest to every camera's line of sight (least squares), i.e. what was being filmed.
function lookTarget(cams) {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
  for (const c of cams) {
    const d = row(c.R, 2), C = center(c);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const m = (i === j ? 1 : 0) - d[i] * d[j];
      A[3 * i + j] += m; b[i] += m * C[j];
    }
  }
  const det = A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
  if (Math.abs(det) < 1e-9) { // all cameras looked the same way: fall back to a point in front of them
    const C = cams.map(center).reduce(add).map(v => v / cams.length);
    return add(C, mul(norm(cams.map(c => row(c.R, 2)).reduce(add)), 1));
  }
  const inv = [
    A[4] * A[8] - A[5] * A[7], A[2] * A[7] - A[1] * A[8], A[1] * A[5] - A[2] * A[4],
    A[5] * A[6] - A[3] * A[8], A[0] * A[8] - A[2] * A[6], A[2] * A[3] - A[0] * A[5],
    A[3] * A[7] - A[4] * A[6], A[1] * A[6] - A[0] * A[7], A[0] * A[4] - A[1] * A[3],
  ].map(v => v / det);
  return [dot(row(inv, 0), b), dot(row(inv, 1), b), dot(row(inv, 2), b)];
}

// The starting view the splat page's viewer reads (view.json): same rules as the Mac's mac/view.mjs, from Splat.js
// cameras. Orbit around what was filmed, up from the cameras, starting where the first frame was taken at the typical
// camera distance.
export function cameraView(cams) {
  const target = lookTarget(cams), up = norm(cams.map(c => mul(row(c.R, 1), -1)).reduce(add));
  const dists = cams.map(c => Math.hypot(...sub(center(c), target))).sort((a, b) => a - b);
  const dir = sub(center(cams[0]), target);
  const eye = add(target, mul(norm(Math.hypot(...dir) > 1e-6 ? dir : mul(row(cams[0].R, 2), -1)), dists[dists.length >> 1]));
  const r5 = v => v.map(x => +x.toFixed(5));
  return { registered: cams.length, target: r5(target), eye: r5(eye), up: r5(up) };
}

export function mountOrbit(stage, view, cams, { w, h }) {
  const T = lookTarget(cams);
  const U = norm(cams.map(c => mul(row(c.R, 1), -1)).reduce(add)); // camera "down" is +y, so up is -y
  const toEye = sub(center(cams[0]), T), dist0 = Math.max(1e-3, Math.hypot(...toEye));
  const A = norm(sub(toEye, mul(U, dot(toEye, U)))), B = cross(U, A); // ground-plane basis under "up"
  const f = cams[0].f * (w / cams[0].w);
  const home = { az: 0, el: Math.asin(Math.max(-1, Math.min(1, dot(toEye, U) / dist0))), dist: dist0 };
  // Tilt stays near the height it was filmed from: below it, or far above it, nothing was seen and splats fall apart.
  const st = { ...home }, minEl = Math.min(0, home.el - 0.3), maxEl = Math.min(1.35, home.el + 0.7);

  function place() {
    st.el = Math.max(minEl, Math.min(maxEl, st.el));
    const ce = Math.cos(st.el);
    const eye = add(T, add(add(mul(A, Math.cos(st.az) * ce * st.dist), mul(B, Math.sin(st.az) * ce * st.dist)), mul(U, Math.sin(st.el) * st.dist)));
    const z = norm(sub(T, eye)), x = norm(cross(z, U)), y = cross(z, x);
    const R = [...x, ...y, ...z];
    view.setCamera({ R, t: [-dot(x, eye), -dot(y, eye), -dot(z, eye)], f, cx: w / 2, cy: h / 2, w, h });
  }

  // One finger or mouse drag turns, two fingers pinch to zoom, the wheel zooms, a double tap goes back to the start.
  const pts = new Map(); let pinch = 0, lastTap = 0;
  stage.style.touchAction = 'none';
  stage.addEventListener('pointerdown', e => {
    stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, e);
    if (pts.size === 2) { const [p, q] = [...pts.values()]; pinch = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY); }
    const now = performance.now();
    if (pts.size === 1 && now - lastTap < 300) { Object.assign(st, home); place(); }
    lastTap = now;
  });
  stage.addEventListener('pointermove', e => {
    const prev = pts.get(e.pointerId); if (!prev) return;
    pts.set(e.pointerId, e);
    if (pts.size === 1) { st.az -= (e.clientX - prev.clientX) * 0.008; st.el += (e.clientY - prev.clientY) * 0.008; }
    else if (pts.size === 2) {
      const [p, q] = [...pts.values()], d = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY);
      if (pinch) st.dist = Math.max(dist0 * 0.1, Math.min(dist0 * 5, st.dist * pinch / d));
      pinch = d;
    }
    place();
  });
  const end = e => { pts.delete(e.pointerId); pinch = 0; };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', e => { e.preventDefault(); st.dist = Math.max(dist0 * 0.1, Math.min(dist0 * 5, st.dist * Math.exp(e.deltaY * 0.001))); place(); }, { passive: false });

  place();
  return { reset: () => { Object.assign(st, home); place(); }, target: T, up: U, home, state: st, place };
}
