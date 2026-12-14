import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION,
  type BossAction,
  CORE,
  CORE_TOTAL,
  GRID,
  PHASE_FX,
  POSE_KINDS,
  gridLit,
  gridWave,
  MINION,
  RAGE,
  RAIN,
  SURGE,
  SWEEP,
  activeAction,
  actionDuration,
  bossPose,
  coreOpen,
  rageAmount,
  rainImpacts,
  runningActions,
  surgeBands,
  sweepAngle,
  sweepPhase,
} from '../shared/boss';
import { CUBE_HALF } from '../shared/constants';
import { patternUnlocked, phaseOf } from '../shared/phase';
import { clonePhys, newPhys } from '../shared/physics';
import { decodeSnapshot, encodeSnapshot, encodeSnapshotShared, readMessage } from '../shared/protocol';
import { Minions } from '../server/minions';

const act = (kind: number, start: number, data?: number[]): BossAction => ({ id: 1, kind, start, target: 0, dir: null, data });

test('타일 폭격: 경고가 뜨고 tele초 뒤에 떨어진다', () => {
  const a = act(ACTION.RAIN, 10, [5, -3, 0, 40, 20, 1.2]);
  const im = rainImpacts(a);
  assert.equal(im.length, 2);
  assert.equal(im[1].warnAt, 11.2);
  assert.ok(Math.abs(im[1].at - (11.2 + RAIN.tele)) < 1e-9);
  assert.ok(actionDuration(a) > 1.2 + RAIN.tele, '마지막 타일이 떨어질 때까지 패턴이 살아 있어야 함');
});

test('회전 레이저: 예고 중엔 각도가 고정이고, 발사 후 방향대로 돈다', () => {
  const a = act(ACTION.SWEEP, 0, [1, -1]);
  assert.equal(sweepPhase(a, 1), 0);
  assert.equal(sweepAngle(a, 1), 1);
  assert.equal(sweepPhase(a, SWEEP.tele + 1), 1);
  assert.ok(Math.abs(sweepAngle(a, SWEEP.tele + 2) - (1 - 2 * SWEEP.omega)) < 1e-9);
  assert.equal(sweepPhase(a, SWEEP.tele + SWEEP.active + 0.1), -1);
});

test('표면 전류: 띠가 큐브 한쪽 끝에서 반대쪽 끝까지 훑는다', () => {
  const a = act(ACTION.SURGE, 0, [0, 1, 2, -1]);
  assert.equal(surgeBands(a, 0.5).length, 0, '예고 중엔 띠 없음');
  const b0 = surgeBands(a, SURGE.tele + 0.001)[0];
  assert.equal(b0.axis, 0);
  assert.ok(b0.pos < -CUBE_HALF, '첫 띠는 음수 쪽 끝에서 시작');
  const end = surgeBands(a, SURGE.tele + SURGE.sweep - 0.001)[0];
  assert.ok(end.pos > CUBE_HALF);
  const b1 = surgeBands(a, SURGE.tele + SURGE.gap + 0.001).find((b) => b.idx === 1)!;
  assert.equal(b1.axis, 2);
  assert.ok(b1.pos > CUBE_HALF, '두 번째 띠는 반대 방향');
});

test('코어 노출: 열렸다가 닫히고, 그동안 큐브가 내려온다', () => {
  const a = act(ACTION.CORE, 100, [2]);
  assert.equal(coreOpen(a, 99), 0);
  assert.equal(coreOpen(a, 100 + CORE.open + 1), 1);
  assert.equal(coreOpen(a, 100 + CORE_TOTAL + 0.1), 0);
  assert.equal(activeAction([a], 105), a, '코어 노출은 자세를 바꾸는 패턴');
  const idle = bossPose(105, null).pos[1];
  const open = bossPose(105, a).pos[1];
  assert.ok(idle - open > CORE.drop * 0.9, `내려온 높이 ${idle - open}`);
});

test('폭주: 서서히 올라갔다가 끝에 서서히 내려온다, 다른 패턴과 겹쳐 진행된다', () => {
  const r = act(ACTION.RAGE, 0);
  assert.equal(rageAmount([r], RAGE.ramp / 2), 0.5);
  assert.equal(rageAmount([r], 10), 1);
  assert.equal(rageAmount([r], RAGE.total + 1), 0);
  const s = { ...act(ACTION.SWEEP, 5), id: 2 };
  assert.equal(runningActions([r, s], 6).length, 2);
  assert.equal(activeAction([r, s], 6), null, '폭주/레이저는 자세를 바꾸지 않음');
});

test('큐블릿: 가까운 사람을 쫓아가고, 총알 판정은 조금 전 위치도 봐준다', () => {
  const m = new Minions();
  const pose = bossPose(0, null);
  m.spawn([0, pose.pos[1] - CUBE_HALF - 6, 120], [0, 0, 0], 0);
  const target = { id: 7, c: [0, 1, 200] as [number, number, number] };
  let boom = 0;
  for (let t = 0; t < 12; t += 0.05) {
    const r = m.update(0.05, t, [target], bossPose(t, null));
    boom += r.boom.length;
  }
  assert.ok(boom >= 1, '대상에게 도달해서 자폭해야 함');
  assert.equal(m.count, 0);

  const m2 = new Minions();
  m2.spawn([0, 5, 150], [0, 0, 0], 0);
  const mm = [...m2.list.values()][0];
  m2.update(0.05, 0.05, [], pose);
  const old: [number, number, number] = [...mm.p];
  for (let t = 0.1; t < 0.3; t += 0.05) m2.update(0.05, t, [{ id: 1, c: [80, 1, 150] }], pose);
  // 현재 위치가 아니라 0.2초 전 위치를 쏴도 맞는다
  const hit = m2.rayHit([old[0], old[1], old[2] - 40], [0, 0, 1], 100, 0.3);
  assert.ok(hit, '지연 보정 판정');
  assert.ok(MINION.hp > 0);
});

test('스냅샷에 큐블릿이 실려 간다', () => {
  const shared = encodeSnapshotShared(
    { hp: 1, maxHp: 2, dps: 0, online: 1, season: 1, state: 0 },
    [],
    [],
    [{ id: 513, pos: [-120.5, 33.25, 80], hp: 42 }],
  );
  const s = decodeSnapshot(readMessage(encodeSnapshot(1, 1, clonePhys(newPhys([0, 0, 0])), 100, true, shared)).r);
  assert.equal(s.minions.length, 1);
  assert.equal(s.minions[0].id, 513);
  assert.equal(s.minions[0].hp, 42);
  assert.ok(Math.abs(s.minions[0].pos[0] + 120.5) < 0.01);
});

test('페이즈: 남은 체력 75/50/25%에서 바뀌어요', () => {
  assert.equal(phaseOf(100, 100), 1);
  assert.equal(phaseOf(75.1, 100), 1);
  assert.equal(phaseOf(75, 100), 2);
  assert.equal(phaseOf(50, 100), 3);
  assert.equal(phaseOf(10, 100), 4);
  assert.equal(phaseOf(0, 0), 1);
  assert.ok(!patternUnlocked(ACTION.GRID, 1) && patternUnlocked(ACTION.GRID, 2));
  assert.ok(!patternUnlocked(ACTION.PULSE, 2) && patternUnlocked(ACTION.PULSE, 3));
  assert.ok(patternUnlocked(ACTION.SLAM, 1));
});

test('격자 폭발: 두 번의 폭발이 서로 반대 칸을 터뜨려요', () => {
  const a = { id: 1, kind: ACTION.GRID, start: 10, target: 0, dir: null, data: [5, -3, 1] };
  let pts = 0;
  for (let x = -200; x < 200; x += 7) {
    for (let z = -200; z < 200; z += 11) {
      assert.notEqual(gridLit(a, 0, x, z), gridLit(a, 1, x, z));
      pts++;
    }
  }
  assert.ok(pts > 100);
  // 이웃한 칸은 반대
  assert.notEqual(gridLit(a, 0, 5 + 1, -3 + 1), gridLit(a, 0, 5 + 1 + GRID.cell, -3 + 1));
  assert.ok(gridWave(a, 1).at > gridWave(a, 0).at);
  assert.ok(actionDuration(a) >= gridWave(a, 1).at - a.start);
});

test('페이즈 전환은 자세 패턴이라 다른 자세 패턴과 겹치지 않아요', () => {
  assert.ok(POSE_KINDS.includes(ACTION.PHASE));
  const a = { id: 2, kind: ACTION.PHASE, start: 0, target: 0, dir: null, data: [2] };
  const top = bossPose(PHASE_FX.burst - 0.5, a).pos[1];
  const base = bossPose(PHASE_FX.burst - 0.5, null).pos[1];
  assert.ok(top > base + PHASE_FX.lift * 0.8);
  assert.ok(Math.abs(bossPose(PHASE_FX.total + 0.01, a).pos[1] - bossPose(PHASE_FX.total + 0.01, null).pos[1]) < 1e-6);
});

test('갈고리에 걸린 큐블릿은 자폭하지 않고, 건 사람과 같은 때에 만날 자리로 끌려온다', () => {
  const m = new Minions();
  const pose = bossPose(0, null);
  m.spawn([200, 10, 0], [0, 0, 0], 0);
  const mob = [...m.list.values()][0];
  const meet: [number, number, number] = [176, 6, 0];
  mob.reel = { by: 7, meet };
  // 사람은 초속 60m로 만날 자리로 다가와요
  const who = { id: 7, c: [140, 2, 0] as [number, number, number], speed: 60 };
  let t = 0;
  let arrivedMob = -1;
  let arrivedMe = -1;
  for (let i = 0; i < 60; i++) {
    t += 0.05;
    const toM = [meet[0] - who.c[0], meet[1] - who.c[1], meet[2] - who.c[2]];
    const l = Math.hypot(...toM);
    const stepL = Math.min(l, 60 * 0.05);
    for (let k = 0; k < 3; k++) who.c[k] += (toM[k] / Math.max(l, 1e-6)) * stepL;
    const { boom } = m.update(0.05, t, [who], pose);
    assert.equal(boom.length, 0, '끌려오는 동안 자폭 안 함');
    if (arrivedMob < 0 && Math.hypot(mob.p[0] - meet[0], mob.p[1] - meet[1], mob.p[2] - meet[2]) < 1.5) arrivedMob = t;
    if (arrivedMe < 0 && Math.hypot(who.c[0] - meet[0], who.c[1] - meet[1], who.c[2] - meet[2]) < 1.5) arrivedMe = t;
  }
  assert.ok(arrivedMob > 0 && arrivedMe > 0, '둘 다 만날 자리에 닿음');
  assert.ok(Math.abs(arrivedMob - arrivedMe) < 0.25, `거의 같은 때 도착 (${arrivedMob.toFixed(2)} / ${arrivedMe.toFixed(2)})`);
});
