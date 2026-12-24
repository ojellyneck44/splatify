# python3 acct_add.py JOBID: one finished local run onto the live site and into the user's splatify account (2026-12-06:
# runs go to the account now, not the scans artifact). Copies the job's files from the local dev bucket to the live R2
# (not its frames or log; job.json last, so the splat only appears once whole), then adds it to the account's list in
# one SQL statement (no read-modify-write race with a device syncing). Prints a JSON line; exits 1 on any failure.
import sqlite3, json, sys, os, subprocess, glob, urllib.request
from concurrent.futures import ThreadPoolExecutor
jid = sys.argv[1]
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
R2 = f'{ROOT}/.wrangler/state/v3/r2'
PUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'put.sh')
# your account's email: ACCT_EMAIL, or the first line of ~/.splatlet-acct (outside the repo; never committed)
EMAIL = os.environ.get('ACCT_EMAIL') or open(os.path.expanduser('~/.splatlet-acct')).read().strip()
db = sqlite3.connect(glob.glob(f'{R2}/miniflare-R2BucketObject/c538*.sqlite')[0])
rows = db.execute("select key, blob_id from _mf_objects where key like ?", (f'jobs/{jid}/%',)).fetchall()
files = {k: f'{R2}/splatlet/blobs/{b}' for k, b in rows if '/frames/' not in k and not k.endswith('log.txt')}
job = json.load(open(files[f'jobs/{jid}/job.json']))
# SCORE=db:frames (benchrun.mjs): the run's held-out score, shown beside it in the account (app.js scoreTag)
if os.environ.get('SCORE'):
  db_, fr_ = (os.environ['SCORE'].split(':') + ['0'])[:2]; job['score'] = {'db': round(float(db_), 2), 'frames': int(fr_)}
  tmp = f'/tmp/acct-{jid}-job.json'; json.dump(job, open(tmp, 'w')); files[f'jobs/{jid}/job.json'] = tmp
# NAME=...: shown under this name instead (bench runs are called things like floor1-realign)
if os.environ.get('NAME'):
  job['name'] = os.environ['NAME']; tmp = f'/tmp/acct-{jid}-job.json'; json.dump(job, open(tmp, 'w')); files[f'jobs/{jid}/job.json'] = tmp
if job.get('status') != 'ready': print(json.dumps({'id': jid, 'error': f"status {job.get('status')}"})); sys.exit(1)
put = lambda k: subprocess.run([PUT, k, files[k]], cwd=ROOT, capture_output=True, text=True).stdout.strip()
with ThreadPoolExecutor(8) as ex: res = list(ex.map(put, [k for k in files if not k.endswith('/job.json')]))
res.append(put(f'jobs/{jid}/job.json'))
bad = [r for r in res if not r.startswith('ok')]
if bad: print(json.dumps({'id': jid, 'error': 'upload', 'failed': bad})); sys.exit(1)
entry = json.dumps({'id': jid, 'name': job.get('name') or 'Untitled', 'createdAt': job.get('createdAt'), 'status': 'ready', **({'score': job['score']} if job.get('score') else {})}).replace("'", "''")
sql = (f"UPDATE user_data SET data = json_insert(data, '$.splats[#]', json('{entry}')), updated_at = strftime('%s','now') * 1000 "
       f"WHERE user_id = (SELECT id FROM users WHERE email = '{EMAIL}') "
       f"AND NOT EXISTS (SELECT 1 FROM json_each(user_data.data, '$.splats') WHERE json_extract(value, '$.id') = '{jid}'); "
       f"INSERT OR IGNORE INTO keepers (job, user_id) SELECT '{jid}', id FROM users WHERE email = '{EMAIL}';")  # so the account can delete it
out = subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'splatify', '--remote', '--json', '--command', sql], cwd=ROOT, capture_output=True, text=True)
if out.returncode: print(json.dumps({'id': jid, 'error': 'account', 'detail': out.stderr[-300:]})); sys.exit(1)
changes = json.loads(out.stdout)[0]['meta']['changes']
print(json.dumps({'id': jid, 'name': job.get('name'), 'files': len(files), 'account': 'added' if changes else 'already there'}))
