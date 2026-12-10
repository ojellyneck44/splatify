const id = process.argv[2], v = await fetch(`https://splatify.net/api/jobs/${id}/view.json`).then(r => r.json());
const T = v.target, up = v.up, n = Math.hypot(...up), u = up.map(x => x / n);
const ref = [1, 0, 0].map((x, i) => x - u[0] * u[i]), rn = Math.hypot(...ref), e1 = ref.map(x => x / rn), e2 = [u[1]*e1[2]-u[2]*e1[1], u[2]*e1[0]-u[0]*e1[2], u[0]*e1[1]-u[1]*e1[0]];
const az = [], hs = [];
for (const c of v.cams) { const R = c.R, t = c.t, C = [0,1,2].map(i => -(R[i]*t[0] + R[3+i]*t[1] + R[6+i]*t[2])), d = C.map((x, i) => x - T[i]); const h = d[0]*u[0]+d[1]*u[1]+d[2]*u[2]; hs.push(h); az.push(Math.round(Math.atan2(d[0]*e2[0]+d[1]*e2[1]+d[2]*e2[2], d[0]*e1[0]+d[1]*e1[1]+d[2]*e1[2]) * 180 / Math.PI)); }
const bins = new Set(az.map(a => Math.floor((a + 180) / 30)));
console.log(id, 'registered', v.registered, 'trained', v.cams.length, 'azimuth 30° bins covered', bins.size, 'of 12', 'height', Math.min(...hs).toFixed(2), Math.max(...hs).toFixed(2));
