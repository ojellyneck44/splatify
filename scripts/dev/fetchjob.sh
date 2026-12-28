#!/bin/zsh
# scripts/dev/fetchjob.sh JOBID: a finished job's files from the live site into the local dev bucket (splat, view, thumbnail, its
# face and body photos, job.json), to export or test it with local code. The reverse of acct_add.py.
J=$1; D=$(mktemp -d); cd ${0:A:h}/../..
curl -s -f -o $D/view.json https://splatify.net/api/jobs/$J/view.json || { echo "no view.json"; exit 1; }
X=$(python3 -c "import json;d=json.load(open('$D/view.json'));print(' '.join([f['file'] for f in d.get('faces',[])]+[b['file'] for b in d.get('bodies',[])]+[d[k] for k in ['photos'] if isinstance(d.get(k),str)]))")
for f in splat.ply thumb.jpg ${=X}; do curl -s -f -o $D/$f https://splatify.net/api/jobs/$J/$f || echo "missing $f"; done
npx wrangler r2 object get splatlet/jobs/$J/job.json --remote --file $D/job.json >/dev/null 2>&1 || { echo "no job.json"; exit 1; }
for f in splat.ply thumb.jpg view.json ${=X} job.json; do [ -f $D/$f ] && npx wrangler r2 object put splatlet/jobs/$J/$f --local --file $D/$f >/dev/null 2>&1; done
echo "$J local: $(curl -s localhost:8797/api/jobs/$J | head -c 80)"
