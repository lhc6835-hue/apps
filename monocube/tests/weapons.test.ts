import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_WEAPONS, DUP_REFUND, GACHA, type GachaState, MELEE, RANGED, RARITY, RARITY_RATE, meleeDamage, rangedDamage, rollGacha, shotsPerSec } from '../shared/weapons';

// 재현 가능한 난수
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const fresh = (): GachaState => ({ pity: 0, owned: new Map() });

test('무기 표: 이름이 겹치지 않고, 등급마다 원거리·근접이 최소 하나씩 있다', () => {
  assert.equal(new Set(ALL_WEAPONS.map((w) => w.id)).size, ALL_WEAPONS.length);
  for (const pool of [RANGED, MELEE]) for (let r = 0; r < 4; r++) assert.ok(pool.some((w) => w.rarity === r), `등급 ${r}`);
  assert.ok(Math.abs(RARITY_RATE.reduce((a, b) => a + b, 0) - 1) < 1e-9);
});

test('높은 등급일수록 보스 상대 초당 피해가 높다', () => {
  const rdps = (r: number) => Math.max(...RANGED.filter((w) => w.rarity === r).map((w) => rangedDamage(w, 0, false) * w.pellets * shotsPerSec(w)));
  const mdps = (r: number) => Math.max(...MELEE.filter((w) => w.rarity === r).map((w) => (meleeDamage(w, 0, 0, false) * 2 + meleeDamage(w, 0, 2, false)) / (3 * w.interval)));
  for (let r = 1; r < 4; r++) {
    assert.ok(rdps(r) > rdps(r - 1), `원거리 ${r}: ${rdps(r).toFixed(0)} > ${rdps(r - 1).toFixed(0)}`);
    assert.ok(mdps(r) > mdps(r - 1), `근접 ${r}: ${mdps(r).toFixed(0)} > ${mdps(r - 1).toFixed(0)}`);
  }
});

test('뽑기 확률이 공개한 표와 맞다 (20만 번)', () => {
  const rng = seeded(7);
  const st = fresh();
  const cnt = [0, 0, 0, 0];
  const N = 200_000;
  for (let i = 0; i < N; i++) {
    st.pity = 0; // 천장 영향 빼고 순수 확률만
    cnt[rollGacha('ranged', 1, 1, st, rng)[0].rarity]++;
  }
  for (let r = 0; r < 4; r++) assert.ok(Math.abs(cnt[r] / N - RARITY_RATE[r]) < 0.004, `등급 ${r}: ${(cnt[r] / N).toFixed(4)}`);
});

test('천장: 80번 안에 전설이 반드시 나온다', () => {
  const st = fresh();
  const never = () => 0.999; // 항상 일반
  let res = [];
  for (let i = 0; i < GACHA.pity; i++) res.push(...rollGacha('melee', 1, 1, st, never));
  assert.equal(res[GACHA.pity - 1].rarity, RARITY.LEGEND);
  assert.equal(res[GACHA.pity - 1].byPity, true);
  assert.equal(st.pity, 0, '전설이 나오면 천장 카운트 초기화');
  assert.ok(res.slice(0, -1).every((r) => r.rarity === RARITY.COMMON));
});

test('10회 뽑기는 희귀 이상 1개가 보장된다', () => {
  const st = fresh();
  const res = rollGacha('ranged', 10, 1, st, () => 0.999);
  assert.equal(res.length, 10);
  assert.equal(res[9].rarity, RARITY.RARE);
});

test('중복은 강화되고, 최대 강화를 넘기면 파편으로 돌려받는다', () => {
  const st = fresh();
  const never = () => 0.999;
  const levels = [];
  for (let i = 0; i < 8; i++) {
    st.pity = 0;
    const r = rollGacha('melee', 1, 1, st, never)[0]; // 일반 근접은 하나뿐 → 같은 무기
    levels.push([r.isNew, r.level, r.refund]);
  }
  assert.deepEqual(levels[0], [true, 0, 0]);
  assert.deepEqual(levels[1], [false, 1, 0]);
  assert.deepEqual(levels[5], [false, 5, 0]);
  assert.deepEqual(levels[6], [false, 5, DUP_REFUND[0]]);
});
