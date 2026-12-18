// Every shop part must run in a battle and do what it says.
import { simulate } from '../shared/sim.js';
import { program } from '../shared/build.js';
import { PARTS, features, validParts } from '../shared/parts.js';
import { compileProgram, BLOCK_NEEDS } from '../shared/compile.js';
import assert from 'node:assert';

const base = { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' };
const dummy = { name: '과녁', parts: { ...base }, program: program(() => []) };
const brain = (extra = [], close = 220) => program((p) => [
  p.ev('tick', p.face(), p.aim(), p.iff(p.cmp('>', p.s('enemy_dist'), close), p.fwd(80), p.stop()), p.fire(), ...extra),
]);
function run(parts, prog, opp = dummy, map = 'plain') {
  const me = { name: 'T', parts: { ...base, ...parts }, program: prog };
  const res = simulate({ robots: [me, opp], map, seed: 3, trace: [false, false] });
  const ev = {};
  for (const e of res.events) ev[e.k] = (ev[e.k] || 0) + 1;
  return { res, ev };
}

// 1. every part loads and fights
let n = 0;
for (const slot of Object.keys(PARTS)) for (const id of Object.keys(PARTS[slot])) {
  const parts = { ...base, [slot]: id };
  if (slot === 'chassis' && !validParts(parts)) continue;
  const { res } = run(parts, brain());
  assert(res.ticks > 0, slot + ':' + id);
  n++;
}
console.log('parts ran', n);

// 2. specific mechanics
const check = (label, parts, extra, keys, close) => {
  const { res, ev } = run(parts, brain(extra, close));
  for (const k of keys) assert(ev[k] > 0, `${label}: no ${k} event (${JSON.stringify(ev)})`);
  console.log(label.padEnd(10), 'winner', res.winner, 'ticks', res.ticks, keys.map((k) => k + ':' + ev[k]).join(' '));
};
const P = (fn) => fn;
check('flame', { weapon: 'flame' }, [], ['fire', 'hit'], 80);
check('laser', { weapon: 'laser' }, [], ['fire', 'hit']);
check('mortar', { weapon: 'mortar' }, [], ['fire', 'blast']);
check('missile', { weapon: 'missile' }, [], ['fire', 'hit']);
{ // charged laser hits harder than uncharged
  const prog = program((p) => [p.ev('tick', p.face(), p.aim(), p.iff(p.cmp('>=', p.s('laser_charge'), 100), p.fire(), p.charge()))]);
  const { res } = run({ weapon: 'laser', cpu: 'quad' }, prog);
  const powers = res.events.filter((e) => e.k === 'fire').map((e) => e.power);
  assert(powers.length && Math.max(...powers) > 0.9, 'laser charge power ' + powers.slice(0, 5));
  console.log('laser charge power', powers.slice(0, 3).join(','));
}
{ // mortar range block sets landing distance; arc shells fly over walls
  const prog = program((p) => [p.ev('tick', p.face(), p.aim(), p.mrange(p.s('enemy_dist')), p.fire())]);
  const { ev } = run({ weapon: 'mortar' }, prog, dummy, 'pillars');
  assert(ev.blast > 0, 'mortar on pillars');
}
const withMod = (kind, keys, parts) => {
  const prog = program((p) => [p.ev('tick', p.face(), p.aim(), p.fwd(60), p.fire(), kind === 'teleport' ? p.tele('l', 150) : p.mod(kind))]);
  const { res, ev } = run(parts, prog);
  for (const k of keys) assert(ev[k] > 0, `${kind}: no ${k} (${JSON.stringify(ev)})`);
  console.log(kind.padEnd(10), keys.map((k) => k + ':' + ev[k]).join(' '), 'hp', res.robots[0].hp);
};
withMod('teleport', ['tele'], { module: 'teleport' });
withMod('mine', ['module:mine'], { module: 'mines' });
withMod('emp', ['emp'], { module: 'emp' });
withMod('cloak', ['module:cloak'], { module: 'cloak' });
withMod('repair', ['module:repair'], { module: 'repair' });
withMod('overclock', ['module:overclock'], { module: 'overclock' });
withMod('shield', ['module:shield'], { module: 'shield_plus' });
{ // thruster dash
  const prog = program((p) => [p.ev('tick', p.face(), p.fwd(50), p.dash('l'))]);
  const { ev } = run({ mobility: 'thruster' }, prog);
  assert(ev.dash > 0, 'dash'); console.log('dash      ', ev.dash);
}
{ // blocks without the part do nothing and warn
  const prog = program((p) => [p.ev('tick', p.tele('f', 100), p.dash('f'), p.charge())]);
  const c = compileProgram(prog, base);
  assert(c.warnings.length >= 3, 'missing-part warnings ' + c.warnings);
  const { ev } = run({}, prog);
  assert(!ev.tele && !ev.dash, 'no part, no effect');
  console.log('gating ok:', c.warnings[0]);
}
{ // radar sees through walls, camera does not; cloak hides
  const seen = (sensor, opp) => {
    const prog = program((p) => [p.ev('tick', p.tturn('left', 8), p.iff(p.cmp('<', p.s('wall_dist'), 40), p.turn('right', 60), p.fwd(60)))]);
    const { res } = run({ sensor }, prog, opp, 'pillars');
    return res.frames.filter((f) => f.r[0][11]).length;
  };
  const cloaker = { name: 'C', parts: { ...base, module: 'cloak' }, program: program((p) => [p.ev('tick', p.mod('cloak'))]) };
  const v = { camera: seen('camera', dummy), radar: seen('radar', dummy), cloakCam: seen('camera', cloaker), cloakThermal: seen('thermal', cloaker) };
  assert(v.radar > v.camera, 'radar sees through pillars'); assert(v.cloakThermal > v.cloakCam, 'thermal sees cloak');
  console.log('visible frames camera', seen('camera', dummy), 'radar', seen('radar', dummy), 'camera vs cloak', seen('camera', cloaker), 'thermal vs cloak', seen('thermal', cloaker));
}
// a needed feature exists for every gated block
const all = new Set(); for (const slot of Object.keys(PARTS)) for (const id of Object.keys(PARTS[slot])) for (const f of features({ ...base, [slot]: id })) all.add(f);
for (const [t, need] of Object.entries(BLOCK_NEEDS)) assert(all.has(need), t + ' needs ' + need + ' but no part gives it');
console.log('all gated blocks reachable');
{ // mortar with the range block actually lands on target
  const prog = program((p) => [p.ev('tick', p.face(), p.aim(), p.mrange(p.s('enemy_dist')), p.fire())]);
  const { res, ev } = run({ weapon: 'mortar' }, prog);
  const hits = res.events.filter((e) => e.k === 'blast' && e.hit).length;
  assert(hits > 3, 'mortar hits ' + hits);
  console.log('mortar aimed: blasts', ev.blast, 'hits', hits, 'winner', res.winner, 'ticks', res.ticks);
}
