// Every mission must be clearable, and its starting program must not already clear it.
import { MISSIONS, missionRuns, judge } from '../shared/missions.js';
import { simulate } from '../shared/sim.js';
import { program } from '../shared/build.js';
import { countBlocks } from '../shared/compile.js';

const SOL = {
  m1: program(({ ev, fire }) => [ev('tick', fire())]),
  m2: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
  m3: program(({ ev, iff, b, s, cmp, aim, fire, face, fwd, turn }) => [ev('tick', iff(b('enemy_visible'), [face(), aim(), fire()], [fwd(80), iff(cmp('<', s('wall_dist'), 80), turn('right', 60))]))]),
  m4: program(({ ev, iff, b, s, cmp, aim, fire, face, back, tturn }) => [ev('tick', iff(b('enemy_visible'), [face(), aim(), fire(), iff(cmp('<', s('enemy_dist'), 160), back(100))], tturn('right', 10)))]),
  m5: program(({ ev, iff, guard, b, s, cmp, aim, fire, strafe, tturn }) => [ev('tick', guard(b('bullet_coming'), iff(cmp('>', s('bullet_dir'), 0), strafe('left'), strafe('right')), aim(), fire()), iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
  m6: program(({ ev, iff, and, b, s, cmp, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), iff(cmp('<', s('heat'), 70), fire())], tturn('right', 10)))]),
  m7: program(({ ev, state, go, iff, b, aim, fire, tturn, not }) => [ev('tick', state('탐색', tturn('right', 10), iff(b('enemy_visible'), go('공격'))), state('공격', iff(not(b('enemy_visible')), go('탐색')), aim(), fire()))]),
  m8: program(({ ev, iff, b, s, math, predict, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [predict(math('/', s('enemy_dist'), 760)), fire()], tturn('right', 6)))]),
  m9: null,
};

let bad = 0;
for (const m of MISSIONS) {
  const runAll = (prog, parts = m.parts) => missionRuns(m).map(({ map, seed }) => simulate({ robots: [{ name: 'me', parts, program: prog }, m.target], map, seed, trace: [false, false] }));
  const st = judge(m, m.start, runAll(m.start), countBlocks(m.start));
  const sol = SOL[m.id];
  let line = `${m.id} ${m.title.padEnd(8)} start:${st.clear ? 'CLEAR(!)' : 'fail'} wins ${st.wins}`;
  if (st.clear) bad++;
  if (sol) {
    const res = runAll(sol);
    const j = judge(m, sol, res, countBlocks(sol));
    line += ` | sol: ${j.clear ? 'clear' : 'FAIL'} ★${j.stars} blocks ${j.blocks}/${m.par.blocks} sec ${j.sec.toFixed(1)}/${m.par.sec} ${j.checks.filter((c) => !c.ok).map((c) => c.label).join(', ')}`;
    if (!j.clear) bad++;
  }
  console.log(line);
}
// m9 is judged against the hunter with any hardware: try the official dodger as a reference
{
  const m = MISSIONS.find((x) => x.id === 'm9');
  const { OFFICIAL_ROBOTS } = await import('../shared/bots.js');
  const d = OFFICIAL_ROBOTS.find((r) => r.id === 'off-dodger');
  const res = missionRuns(m).map(({ map, seed }) => simulate({ robots: [d, m.target], map, seed, trace: [false, false] }));
  console.log('m9 with 회피왕 wins', res.filter((r) => r.winner === 0).length, '/', res.length);
}
if (bad) { console.log('PROBLEMS', bad); process.exitCode = 1; }
