// Plain, specific advice after a battle: what the numbers say about the program.
export function tipsFor(result, idx) {
  const R = result.robots[idx], s = R.stats, tips = [];
  const acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
  for (const w of R.warnings || []) tips.push({ kind: 'warn', text: w });
  if (!s.shots) tips.push({ kind: 'warn', text: '한 번도 쏘지 않았어요. 적이 보일 때 "발사" 블록이 실행되는지 확인해 보세요.' });
  else if (s.shots >= 10 && acc < 25) tips.push({ kind: 'tip', text: `명중률이 ${acc}%예요. 발사 전에 "포탑을 적에게 조준"이나 "예측 조준"을 넣어 보세요.` });
  if (s.overheats >= 2) tips.push({ kind: 'tip', text: `과열이 ${s.overheats}번 일어났어요. "내 열"이 70을 넘으면 잠깐 쏘지 않게 해 보세요.` });
  if (s.cpuOver >= 20) tips.push({ kind: 'tip', text: `계산량이 모자란 순간이 ${s.cpuOver}번 있었어요. 블록을 줄이거나 더 빠른 프로세서를 달아 보세요.` });
  if (s.wall >= 30) tips.push({ kind: 'tip', text: `벽에 ${(s.wall / 20).toFixed(1)}초 동안 막혀 있었어요. "앞쪽 벽까지 거리"로 미리 방향을 바꿔 보세요.` });
  if (result.events.some((e) => e.k === 'noStrafe' && e.r === idx)) tips.push({ kind: 'warn', text: '옆걸음은 다리나 호버 이동부에서만 동작해요.' });
  if (s.taken > Math.max(10, s.dmg * 1.6)) tips.push({ kind: 'tip', text: '받은 피해가 준 피해보다 훨씬 많아요. 거리를 조절하거나 "탄환이 다가오는가?"로 피해 보세요.' });
  const states = Object.entries(s.stateTicks || {});
  for (const name of R.states || []) if (!states.find(([n]) => n === name)) tips.push({ kind: 'note', text: `"${name}" 상태에는 한 번도 들어가지 않았어요.` });
  if (!tips.length) tips.push({ kind: 'good', text: '눈에 띄는 문제가 없어요. 상대를 바꿔 가며 더 시험해 보세요.' });
  return tips.slice(0, 5);
}

export function statRows(result) {
  const row = (label, f) => [label, ...result.robots.map((r) => f(r.stats, r))];
  return [
    row('명중률', (s) => (s.shots ? Math.round((s.hits / s.shots) * 100) + '%' : '-')),
    row('발사 / 명중', (s) => `${s.shots} / ${s.hits}`),
    row('준 피해', (s) => Math.round(s.dmg)),
    row('받은 피해', (s) => Math.round(s.taken)),
    row('과열', (s) => s.overheats + '회'),
    row('계산량 초과', (s) => s.cpuOver + '번'),
    row('남은 HP', (s, r) => `${Math.max(0, Math.round(r.hp))} / ${r.maxHp}`),
  ];
}
