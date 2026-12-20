# python3 unpackframes.py DIR: the frames in DIR/frames.bin as written by js/colmap.js dumpBench (name length, name, size, bytes each)
import sys, os, struct
d = sys.argv[1]; b = open(os.path.join(d, 'frames.bin'), 'rb').read(); o = n = 0
while o < len(b):
    k = struct.unpack('<i', b[o:o + 4])[0]; name = b[o + 4:o + 4 + k].decode(); o += 4 + k
    sz = struct.unpack('<i', b[o:o + 4])[0]; open(os.path.join(d, os.path.basename(name)), 'wb').write(b[o + 4:o + 4 + sz]); o += 4 + sz; n += 1
print(n, 'frames')
