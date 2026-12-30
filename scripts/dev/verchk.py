# files changed since main whose ?v= isn't higher than main's, or differs between importers
import re,subprocess,os
sh=lambda *a:subprocess.check_output(a,text=True)
ch=[os.path.basename(f) for f in sh('git','diff','--name-only','main','--','public').split() if re.search(r'\.(js|css)$',f)]
fs=[f for f in sh('git','ls-files','--cached','--others','--exclude-standard','public','ios/Sources','functions','scripts').split('\n') if re.search(r'\.(js|mjs|html|swift)$',f) and 'vendor' not in f and '/lab/' not in f and os.path.exists(f)]
for n in ch:
    pat=re.compile(r"(?:^|[/'\"`])"+re.escape(n)+r"(?:\?v=(\d+))?['\"`]",re.M); now=set(); was=set()
    for f in fs:
        now|={int(x or 0) for x in pat.findall(open(f).read())}
        try: was|={int(x or 0) for x in pat.findall(subprocess.check_output(['git','show','main:'+f],text=True,stderr=subprocess.DEVNULL))}
        except subprocess.CalledProcessError: pass
    if len(now)>1 or (was and now and max(now)<=max(was)): print(n,'now',now,'main',was)
