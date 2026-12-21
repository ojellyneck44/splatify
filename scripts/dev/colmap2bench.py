# python3 scripts/dev/colmap2bench.py MODEL_TXT_DIR IMAGES_DIR OUT_DIR [N]: a COLMAP text model (cameras.txt, images.txt,
# points3D.txt, e.g. from desktop COLMAP's model_converter) as a bench set (cameras.json + frames) for lab/bench.html
# ?images=...&known=1. N: at most that many frames, evenly through the filming order (the app trains rooms on ~330).
# For comparing desktop COLMAP's cameras with the browser's on the same trainer. SIMPLE_RADIAL/PINHOLE/SIMPLE_PINHOLE only;
# the radial term is dropped (phone video is close to pinhole).
import sys, os, json, shutil
src, imgs, out = sys.argv[1:4]; N = int(sys.argv[4]) if len(sys.argv) > 4 else 0
lines = lambda f: [l for l in open(os.path.join(src, f)).read().splitlines() if l and not l.startswith('#')]
cams = {}
for l in lines('cameras.txt'):
  p = l.split(); cid, model, w, h = p[0], p[1], int(p[2]), int(p[3]); v = list(map(float, p[4:]))
  if model in ('SIMPLE_RADIAL', 'SIMPLE_PINHOLE'): fx = fy = v[0]; cx, cy = v[1], v[2]
  elif model == 'PINHOLE': fx, fy, cx, cy = v[:4]
  else: sys.exit(f'camera model {model} not handled')
  cams[cid] = (fx, fy, cx, cy, w, h)
def R(qw, qx, qy, qz):
  return [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw),
          2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw),
          2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)]
L = lines('images.txt'); ims = []
for i in range(0, len(L), 2):  # each image: its pose line, then its 2D points line (never empty in a model_converter export)
  p = L[i].split(); q = list(map(float, p[1:5])); t = list(map(float, p[5:8])); fx, fy, cx, cy, w, h = cams[p[8]]
  ims.append({'image': p[9], 'R_w2c_rowmajor': R(*q), 't_w2c': t, 'fx': fx, 'fy': fy, 'cx': cx, 'cy': cy, 'width': w, 'height': h})
ims.sort(key=lambda c: c['image'])
if N and len(ims) > N: ims = [ims[round(k * (len(ims) - 1) / (N - 1))] for k in range(N)]
pts = []
for l in lines('points3D.txt'):
  p = l.split(); pts.append({'X': list(map(float, p[1:4])), 'rgb': [int(p[4]) / 255, int(p[5]) / 255, int(p[6]) / 255]})
os.makedirs(out, exist_ok=True)
for c in ims: shutil.copy(os.path.join(imgs, c['image']), os.path.join(out, c['image']))
json.dump({'cameras': ims, 'points': pts}, open(os.path.join(out, 'cameras.json'), 'w'))
open(os.path.join(out, 'list.txt'), 'w').write('\n'.join(c['image'] for c in ims) + '\n')  # the bench reads its frames from list.txt
print(f'{len(ims)} cameras, {len(pts)} points -> {out}')
