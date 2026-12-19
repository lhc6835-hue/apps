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
  m8: program(({ ev, iff, and, b, s, math, predict, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [predict(math('/', s('enemy_dist'), 760)), iff(and(b('can_fire'), b('aimed')), fire())], tturn('right', 6)))]),
  m9: null,
  m10: program(({ ev, iff, b, s, cmp, aim, fire, face, fwd, turn }) => [
    ev('hit', turn('right', s('hit_dir'))),
    ev('tick', iff(b('enemy_visible'), [face(), aim(), fire(), fwd(100)], [fwd(100), iff(cmp('<', s('wall_dist'), 70), turn('right', 60))]))]),
  m11: program(({ ev, iff, b, s, cmp, aim, fire, face, fwd, turn, set, get }) => [
    ev('tick', iff(b('enemy_visible'), [set('마지막 방향', s('enemy_dir')), face(), aim(), fire(), fwd(80)],
      [turn('right', get('마지막 방향')), set('마지막 방향', 0), fwd(100), iff(cmp('<', s('wall_dist'), 70), turn('right', 60))]))]),
  m12: program(({ ev, iff, guard, b, s, cmp, aim, fire, face, strafe, tturn, def, call, fwd }) => [
    def('피하며 쏘기', aim(), fire(), iff(cmp('>', s('bullet_dir'), 0), strafe('left'), strafe('right'))),
    ev('tick', guard(b('bullet_coming'), call('피하며 쏘기')), iff(b('enemy_visible'), [face(), call('피하며 쏘기')], [fwd(60), tturn('right', 10)]))]),
  m13: program(({ ev, iff, guard, and, b, s, cmp, aim, fire, face, tele, tturn }) => [
    ev('tick', guard(and(cmp('<', s('enemy_dist'), 130), b('module_ready')), tele('r', 200)), iff(b('enemy_visible'), [face(), aim(), fire()], tturn('right', 10)))]),
  m14: program(({ ev, iff, b, s, cmp, aim, fire, mrange, fwd, turn, stop, tturn }) => [
    ev('tick', iff(b('enemy_visible'), [aim(), mrange(s('enemy_dist')), fire(), stop()], [fwd(80), tturn('right', 10), iff(cmp('<', s('wall_dist'), 70), turn('right', 60))]))]),
  m15: program(({ ev, iff, b, s, cmp, aim, fire, face, charge, tturn }) => [
    ev('tick', iff(b('enemy_visible'), [face(), aim(), iff(cmp('<', s('laser_charge'), 100), charge(), fire())], tturn('right', 10)))]),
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
  if (sol && m.allow) {
    // every block the solution needs must be in the mission's toolbox
    const used = new Set();
    const walk = (x) => { if (!x) return; used.add(x.type); for (const k in x.inputs || {}) walk(x.inputs[k].block); if (x.next) walk(x.next.block); };
    for (const t of sol.blocks.blocks) walk(t);
    const ok = (t) => t === 'math_number' ? true
      : t.startsWith('variables') || t === 'math_change' ? m.allow.includes('variables_set')
      : t.startsWith('procedures') ? m.allow.includes('procedures_defnoreturn')
      : t.startsWith('mf_mod_') ? m.allow.includes('mf_module') || m.allow.includes(t)
      : m.allow.includes(t);
    const missing = [...used].filter((t) => !ok(t));
    if (missing.length) { line += ` | MISSING IN TOOLBOX: ${missing.join(', ')}`; bad++; }
  }
  console.log(line);
}
// m9 is judged against the hunter with any hardware: try the official dodger as a reference
{
  const m = MISSIONS.find((x) => x.id === 'm9');
  const { OFFICIAL_ROBOTS } = await import('../shared/bots.js');
  const d = OFFICIAL_ROBOTS.find((r) => r.id === 'off-dodger');
  const res = missionRuns(m).map(({ map, seed }) => simulate({ robots: [d, m.target], map, seed, trace: [false, false] }));
  console.log('m9 with 미라지 wins', res.filter((r) => r.winner === 0).length, '/', res.length);
}
if (bad) { console.log('PROBLEMS', bad); process.exitCode = 1; }
