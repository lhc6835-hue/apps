import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION,
  type BossAction,
  CORE,
  CORE_TOTAL,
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
  assert.equal(MINION.killBonus > 0, true);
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
