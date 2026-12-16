// 성장: 공격 / 기동 / 코어, 갈래마다 5단계
export const BRANCHES = [
  {
    id: 'attack', name: '공격', en: 'EDGE', color: '#ff9b7a',
    levels: [
      '공격력이 20% 오른다',
      '공격 범위가 넓어지고 궤도 파편이 하나 늘어난다',
      '3타가 앞으로 날아가는 파동을 남긴다',
      '공격력과 범위가 한 번 더 오른다',
      '무너뜨린 적의 파편이 주변 적에게 균열을 옮긴다',
    ],
  },
  {
    id: 'mobility', name: '기동', en: 'DRIFT', color: '#7fe9dc',
    levels: [
      '움직임이 빨라지고 빛 꼬리가 생긴다',
      '대시가 더 멀리, 더 자주 나간다',
      '대시로 적을 꿰뚫어 균열을 낸다',
      '공중 대시를 두 번 쓸 수 있다',
      '점프가 높아지고 대시 재사용이 거의 없어진다',
    ],
  },
  {
    id: 'core', name: '코어', en: 'CORE', color: '#ffd98a',
    levels: [
      '최대 에너지 +1',
      '파편을 더 멀리서 끌어오고 형태가 육각 쌍뿔로 바뀐다',
      '파편 흡수 때 에너지를 되찾을 때가 있고, 몸에 고리가 생긴다',
      '최대 에너지 +1, 형태가 이십면체로 완성된다',
      '공명석마다 한 번, 무너져도 다시 형태를 잇는다',
    ],
  },
];

export function computeStats(lv) {
  const a = lv.attack, m = lv.mobility, c = lv.core;
  return {
    dmgMul: 1 + (a >= 1 ? 0.2 : 0) + (a >= 4 ? 0.2 : 0),
    rangeMul: 1 + (a >= 2 ? 0.14 : 0) + (a >= 4 ? 0.1 : 0),
    shards: 3 + (a >= 2 ? 1 : 0) + (a >= 4 ? 1 : 0),
    shardSize: 1 + a * 0.06,
    finisherWave: a >= 3,
    chain: a >= 5,
    runSpeed: 128 * (m >= 1 ? 1.1 : 1),
    dashSpeed: 410 * (m >= 2 ? 1.12 : 1),
    dashTime: 0.165 * (m >= 2 ? 1.1 : 1),
    dashCooldown: m >= 5 ? 0.12 : m >= 2 ? 0.26 : 0.34,
    dashDamage: m >= 3,
    airDashes: m >= 4 ? 2 : 1,
    jumpV: m >= 5 ? 350 : 330,
    gravity: 900,
    fallMax: 330,
    trail: m >= 1,
    maxEnergy: 5 + (c >= 1 ? 1 : 0) + (c >= 4 ? 1 : 0),
    magnet: c >= 2 ? 120 : 70,
    healChance: c >= 3 ? 0.08 : 0,
    revive: c >= 5,
    form: c >= 4 ? 'icosa' : c >= 2 ? 'hex' : 'octa',
    halo: c >= 3,
    coreLevel: c,
    total: a + m + c,
  };
}

// 다음 성장까지 필요한 파편 수
export function needFor(total) { return 14 + total * 7; }
