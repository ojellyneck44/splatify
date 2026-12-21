# python3 scripts/dev/setscore.py JOBID DB [FRAMES]: a test run's held-out score onto the live job and its entry in the
# account's list, for runs scored before benchrun.mjs recorded it (2026-12-21). Shown beside it in the account (app.js scoreTag).
import json, sys, os, subprocess, tempfile
jid, db = sys.argv[1], round(float(sys.argv[2]), 2); frames = int(sys.argv[3]) if len(sys.argv) > 3 else 0
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
EMAIL = os.environ.get('ACCT_EMAIL') or open(os.path.expanduser('~/.splatlet-acct')).read().strip()
tmp = tempfile.mktemp(suffix='.json')
r = subprocess.run(['npx', 'wrangler', 'r2', 'object', 'get', f'splatlet/jobs/{jid}/job.json', '--remote', '--file', tmp], cwd=ROOT, capture_output=True, text=True)
if r.returncode: print(json.dumps({'id': jid, 'error': 'no job.json'})); sys.exit(1)
job = json.load(open(tmp)); job['score'] = {'db': db, 'frames': frames}; json.dump(job, open(tmp, 'w'))
r = subprocess.run([os.path.join(ROOT, 'scripts/dev/put.sh'), f'jobs/{jid}/job.json', tmp], cwd=ROOT, capture_output=True, text=True)
if not r.stdout.startswith('ok'): print(json.dumps({'id': jid, 'error': 'upload'})); sys.exit(1)
sc = json.dumps({'db': db, 'frames': frames})
sql = (f"UPDATE user_data SET data = (SELECT json_set(user_data.data, '$.splats[' || key || '].score', json('{sc}')) FROM json_each(user_data.data, '$.splats') WHERE json_extract(value, '$.id') = '{jid}'), "
       f"updated_at = strftime('%s','now') * 1000 WHERE user_id = (SELECT id FROM users WHERE email = '{EMAIL}') "
       f"AND EXISTS (SELECT 1 FROM json_each(user_data.data, '$.splats') WHERE json_extract(value, '$.id') = '{jid}');")
r = subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'splatify', '--remote', '--json', '--command', sql], cwd=ROOT, capture_output=True, text=True)
print(json.dumps({'id': jid, 'score': db, 'account': 'updated' if not r.returncode and json.loads(r.stdout)[0]['meta']['changes'] else f'not changed {r.stderr[-200:]}'}))
