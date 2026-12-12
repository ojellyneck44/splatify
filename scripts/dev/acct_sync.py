# python3 acct_sync.py: every finished local run that isn't in the account yet, added to it (acct_add.py), oldest first.
# Ones the owner removed from their dashboard stay removed. The account's email comes from ACCT_EMAIL, as for acct_add.py.
import json, sqlite3, glob, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..')); R2 = f'{ROOT}/.wrangler/state/v3/r2'
sql = f"SELECT data FROM user_data WHERE user_id = (SELECT id FROM users WHERE email = '{os.environ['ACCT_EMAIL']}')"
out = subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'splatify', '--remote', '--json', '--command', sql], cwd=ROOT, capture_output=True, text=True)
if out.returncode: sys.exit(out.stderr[-300:])
data = json.loads(json.loads(out.stdout)[0]['results'][0]['data']); have = {s['id'] for s in data['splats']} | set(data.get('gone') or {})
db = sqlite3.connect(glob.glob(f'{R2}/miniflare-R2BucketObject/c538*.sqlite')[0]); miss = []
for _, blob in db.execute("select key, blob_id from _mf_objects where key like 'jobs/%/job.json'").fetchall():
    try: j = json.load(open(f'{R2}/splatlet/blobs/{blob}'))
    except OSError: continue
    if j.get('status') == 'ready' and j['id'] not in have: miss.append((j.get('createdAt') or 0, j['id']))
print(len(miss), 'to add')
for _, i in sorted(miss): print(subprocess.run([sys.executable, f'{HERE}/acct_add.py', i], capture_output=True, text=True).stdout.strip(), flush=True)
