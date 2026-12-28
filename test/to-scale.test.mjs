// Printing someone in proportion to someone else (js/to-scale.js)
import assert from 'node:assert/strict'; import { readTall, toScale, scaleNote } from '../public/js/to-scale.js';
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} not ${b}`);
for (const t of ["5'4", '5′ 4″', "5' 4\"", '5 4', '5 ft 4 in', '5ft4', '64', '64 in']) near(readTall(t), 64 * 0.0254);
for (const t of ['163', '163 cm', '1.63', '1,63 m', '1.63m']) near(readTall(t), 1.63);
near(readTall('6'), 1.8288); for (const t of ['', undefined, '5.4', '5 14', 'tall', '0', '-5']) assert.equal(readTall(t), null, `"${t}" isn't a height`);
assert.deepEqual(toScale({ real: "5'4", as: "6'1", mm: 100 }), { mm: 88, why: null }); assert.equal(toScale({ real: "6'1", as: "6'1", mm: 100 }).mm, 100);
assert.equal(toScale({ real: "5'4", as: "6'1", mm: 100, standMm: 3 }).mm, 91); // the stand is under the feet
assert.equal(toScale({ real: "6'1", as: "3'", mm: 150 }).why, 'large'); assert.equal(toScale({ real: "3'", as: "6'", mm: 50 }).why, 'small');
assert.equal(toScale({ as: "6'", mm: 100 }).why, 'real'); assert.equal(toScale({ real: "6'", as: '', mm: 100 }).why, 'as'); assert.equal(toScale({ real: "6'", as: "6'", mm: 0 }).why, 'mm');
const q = { real: "5'4", as: "6'1", mm: 100 }; assert.equal(scaleNote(q, toScale(q)), "Prints at 88 mm: the same scale as 6'1 at 100 mm.");
