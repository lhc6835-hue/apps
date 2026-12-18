import { simulate } from '../shared/sim.js';
import { OFFICIAL_ROBOTS, TEMPLATES } from '../shared/bots.js';
import { compileProgram } from '../shared/compile.js';
import { validParts } from '../shared/parts.js';
import assert from 'node:assert';

for (const r of [...OFFICIAL_ROBOTS, ...TEMPLATES]) {
  assert(validParts(r.parts), 'parts over weight: ' + r.name);
  const c = compileProgram(r.program);
  if (c.warnings.length) console.log('warn', r.name, c.warnings);
}
const bots = OFFICIAL_ROBOTS;
const table = [];
for (const a of bots) {
  const row = [a.name.padEnd(8)];
  for (const b of bots) {
    if (a === b) { row.push('  -  '); continue; }
    let w = 0;
    for (const map of ['plain', 'pillars', 'corridor']) for (let seed = 1; seed <= 4; seed++) {
      const res = simulate({ robots: [a, b], map, seed, trace: [false, false] });
      if (res.winner === 0) w++;
    }
    row.push(String(w).padStart(3) + '/12');
  }
  table.push(row.join(' '));
}
console.log(table.join('\n'));
// determinism
const s1 = simulate({ robots: [bots[5], bots[3]], map: 'pillars', seed: 7 });
const s2 = simulate({ robots: [bots[5], bots[3]], map: 'pillars', seed: 7 });
assert.strictEqual(JSON.stringify(s1.frames), JSON.stringify(s2.frames));
console.log('deterministic ok; ticks', s1.ticks, 'winner', s1.winner, s1.reason, 'stats', JSON.stringify(s1.robots.map(r=>[r.hp, r.stats.shots, r.stats.hits, r.stats.cpuOver])));
let t = Date.now(); for (let i = 0; i < 50; i++) simulate({ robots: [bots[4], bots[5]], map: 'plain', seed: i, trace:[false,false] });
console.log('ms per battle', (Date.now() - t) / 50);
