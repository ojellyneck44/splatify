# python3 sheet.py DIR [cols] [maxframes] [scale]: frames of one animation, each labelled with its time, as one sheet; drops repeats
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont, ImageChops
d = sys.argv[1]; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 8; mx = int(sys.argv[3]) if len(sys.argv) > 3 else 32; sc = float(sys.argv[4]) if len(sys.argv) > 4 else 0.45
fs = sorted(glob.glob(os.path.join(d, '*.jpg'))); keep = []; prev = None
for f in fs:
    im = Image.open(f).convert('RGB')
    if prev is not None and ImageChops.difference(im, prev).getbbox() is None: continue
    keep.append((f, im)); prev = im
keep = keep[:mx]
if not keep: sys.exit()
w, h = keep[0][1].size; tw, th = int(w * sc), int(h * sc); rows = (len(keep) + cols - 1) // cols
out = Image.new('RGB', (cols * tw, rows * (th + 18)), (40, 40, 40)); font = ImageFont.truetype('/System/Library/Fonts/SFNSMono.ttf', 13); dr = ImageDraw.Draw(out)
for i, (f, im) in enumerate(keep):
    x, y = (i % cols) * tw, (i // cols) * (th + 18); out.paste(im.resize((tw, th)), (x, y + 18)); dr.text((x + 4, y + 2), os.path.basename(f).split('_')[1].replace('.jpg', ''), fill=(198, 242, 78), font=font)
out.save(os.path.join(d, 'sheet.png')); print(d, len(fs), 'frames,', len(keep), 'different')
