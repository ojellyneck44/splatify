# bump.py FILE...: ?v=N of every import of these files, and up the chain, once each
import re,sys,subprocess,os
root='public'; fs=[l for l in subprocess.check_output(['git','ls-files','public','scripts','ios/Sources','functions'],text=True).split('\n') if re.search(r'\.(js|mjs|html|swift)$',l) and 'vendor' not in l and '/lab/' not in l and os.path.exists(l)]
todo=set(sys.argv[1:]); done={}
txt={f:open(f).read() for f in fs}
while todo:
    n=todo.pop(); pat=re.compile(r"((?:^|[/'\"`])"+re.escape(n)+r"\?v=)(\d+)",re.M)
    vs=[int(m.group(2)) for f in fs for m in pat.finditer(txt[f])]
    if not vs: done[n]=None; continue
    v=max(vs)+1; done[n]=v
    for f in fs:
        if pat.search(txt[f]):
            txt[f]=pat.sub(lambda m:m.group(1)+str(v),txt[f]); b=os.path.basename(f)
            if f.startswith('public/js/') and b not in done: todo.add(b)
for f in fs:
    if txt[f]!=open(f).read(): open(f,'w').write(txt[f])
print(done)
