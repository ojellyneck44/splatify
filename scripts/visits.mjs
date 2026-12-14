// npm run visits [days]: how many people came, from where, and what they did (functions/api/visit.js counts them).
import { execFileSync } from 'node:child_process';
const days = Math.max(1, Math.min(365, parseInt(process.argv[2], 10) || 7)), from = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'splatify', process.argv.includes('--local') ? '--local' : '--remote', '--json', '--command', `SELECT day, what, page, ref, n FROM visits WHERE day >= '${from}'`], { encoding: 'utf8' });
const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results, sum = (by, keep = () => true) => { const m = {}; for (const r of rows.filter(keep)) m[r[by]] = (m[r[by]] || 0) + r.n; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
const show = (title, list) => { console.log(`\n${title}`); for (const [k, n] of list) console.log(`  ${String(n).padStart(6)}  ${k}`); if (!list.length) console.log('       0'); }, NAME = { view: 'pages looked at', new: 'first-time visitors', back: 'came back on another day', start: 'scans sent', made: 'scans finished' };
console.log(`splatify, last ${days} day${days > 1 ? 's' : ''}`);
show('What happened', sum('what').map(([k, n]) => [NAME[k], n])); show('Visitors a day', sum('day', r => r.what === 'new' || r.what === 'back').sort((a, b) => (a[0] < b[0] ? -1 : 1)));
show('Visitors came from', sum('ref', r => r.what === 'new' || r.what === 'back')); show('Scans sent, by where they came from', sum('ref', r => r.what === 'start')); show('Pages', sum('page', r => r.what === 'view'));
