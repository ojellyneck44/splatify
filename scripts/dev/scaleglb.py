# python3 scripts/dev/scaleglb.py IN.glb OUT.glb [HEIGHT_M=0.15]: a model export as the figurine page's hero figures are: its
# height HEIGHT metres, feet at y = 0, centred on x and z (public/models/hero/*.glb, js/hero-trio.js places them by that).
import sys, json, struct
src, dst = sys.argv[1], sys.argv[2]; H = float(sys.argv[3]) if len(sys.argv) > 3 else 0.15
b = bytearray(open(src, 'rb').read()); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); bin0 = 20 + n + 8
pos = sorted({p['attributes']['POSITION'] for m in j['meshes'] for p in m['primitives']})
mn = [min(j['accessors'][a]['min'][i] for a in pos) for i in range(3)]; mx = [max(j['accessors'][a]['max'][i] for a in pos) for i in range(3)]
k = H / (mx[1] - mn[1]); off = [-(mn[0] + mx[0]) / 2, -mn[1], -(mn[2] + mx[2]) / 2]
for a in pos:
  acc = j['accessors'][a]; bv = j['bufferViews'][acc['bufferView']]; o = bin0 + bv.get('byteOffset', 0) + acc.get('byteOffset', 0); st = bv.get('byteStride', 12)
  for v in range(acc['count']):
    p = struct.unpack_from('<3f', b, o + v * st); struct.pack_into('<3f', b, o + v * st, *[(p[i] + off[i]) * k for i in range(3)])
  acc['min'] = [(acc['min'][i] + off[i]) * k for i in range(3)]; acc['max'] = [(acc['max'][i] + off[i]) * k for i in range(3)]
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
out = b[:12] + struct.pack('<I', len(js)) + b'JSON' + js + b[20 + n:]; struct.pack_into('<I', out, 8, len(out))
open(dst, 'wb').write(out); print(dst, f'x{k:.4f}', len(out) // 1024, 'KB')
