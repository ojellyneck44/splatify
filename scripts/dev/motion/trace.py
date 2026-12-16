import json, glob, os, sys
for d in sorted(glob.glob(sys.argv[1] + '/*/')):
    try: T = json.load(open(d + 'trace.json'))
    except Exception: continue
    tr = T.get('tr') or []; print('==', os.path.basename(d[:-1]), len(tr), 'frames; shifts', [(round(s['t']), s['v'], s['who']) for s in (T.get('shifts') or [])][:4])
    if not tr: continue
    t0 = tr[0]['t']; keys = set(k for r in tr for k in r['els'])
    for k in sorted(keys):
        seq = [(r['t'] - t0, r['els'].get(k)) for r in tr]
        ch = []
        for i in range(1, len(seq)):
            a, b = seq[i - 1][1], seq[i][1]
            if a != b: ch.append((round(seq[i][0]), a, b))
        if not ch: continue
        mv = lambda a, b: max(abs((a or [0]*5)[j] - (b or [0]*5)[j]) for j in range(4)) if a and b else 999
        big = max(ch, key=lambda c: mv(c[1], c[2]))
        first, last = ch[0], ch[-1]
        dt = [round(ch[i][0] - ch[i-1][0]) for i in range(1, len(ch))]
        print(f'  {k[:38]:38} changes {len(ch):3}  from {first[0]}ms to {last[0]}ms  biggest one-frame move {mv(big[1], big[2]):.0f}px at {big[0]}ms  gaps>40ms {[g for g in dt if g > 40][:6]}')
        s0, s1 = seq[0][1], seq[-1][1]
        print(f'     start {s0[:5] if s0 else None}  end {s1[:5] if s1 else None}  opacity path {sorted(set(round(x[1][4],2) for x in seq if x[1]))[:8]}')
