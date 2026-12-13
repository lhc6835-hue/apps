import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, type BossAction, bossPose, slamImpactAt, toWorld } from '../shared/boss';
import { BTN, CUBE_HALF, DT, FACE_TOP, FACE_N } from '../shared/constants';
import { rayCube } from '../shared/combat';
import { MODE, type InputCmd, type Phys, clonePhys, newPhys, step, eyeWorld } from '../shared/physics';
import {
  decodeInputs,
  decodeSnapshot,
  encodeInputs,
  encodeSnapshot,
  encodeSnapshotShared,
  quantizeInput,
  readMessage,
} from '../shared/protocol';
import { type V3, dist3, dot3, norm3, sub3 } from '../shared/math';

const T0 = 1000;
const mk = (seq: number, wish: V3, look: V3 = [0, 0, -1], btn = 0): InputCmd =>
  quantizeInput({ seq, t: T0 + seq * DT, wish, look, btn });

test('평지에서 걷고 점프하면 다시 착지한다', () => {
  const s = newPhys([80, 0, 0]);
  let seq = 0;
  for (let i = 0; i < 30; i++) step(s, mk(++seq, [0, 0, -1]), null);
  assert.ok(s.p[2] < -2, '앞으로 이동');
  step(s, mk(++seq, [0, 0, 0], [0, 0, -1], BTN.JUMP), null);
  assert.ok(s.v[1] > 0 && !s.ground);
  for (let i = 0; i < 120; i++) step(s, mk(++seq, [0, 0, 0]), null);
  assert.ok(s.ground && Math.abs(s.p[1]) < 1e-6);
});

test('같은 입력을 다시 돌리면 결과가 완전히 같다 (예측 재현)', () => {
  const inputs: InputCmd[] = [];
  for (let i = 1; i <= 400; i++) {
    const a = i * 0.05;
    inputs.push(mk(i, [Math.cos(a), 0, Math.sin(a)], norm3([-1, 0.3, 0.1]), i % 37 === 0 ? BTN.JUMP : i % 91 === 0 ? BTN.DASH : i === 200 ? BTN.GRAPPLE : 0));
  }
  const run = () => {
    const s = newPhys([70, 0, 10]);
    for (const c of inputs) step(s, c, null);
    return s;
  };
  assert.deepEqual(run(), run());
});

test('갈고리로 큐브 옆면에 붙으면 그 면이 바닥이 된다', () => {
  const s = newPhys([60, 0, 0]);
  const pose = bossPose(T0, null);
  const eye = eyeWorld(s, pose);
  const look = norm3(sub3(pose.pos, eye));
  assert.ok(rayCube(pose, eye, look, 100), '시선이 큐브에 닿아야 함');
  let seq = 0;
  step(s, mk(++seq, [0, 0, 0], look, BTN.GRAPPLE), null);
  assert.equal(s.mode, MODE.GRAPPLE);
  for (let i = 0; i < 200 && s.mode === MODE.GRAPPLE; i++) step(s, mk(++seq, [0, 0, 0], look), null);
  assert.equal(s.mode, MODE.CUBE, '큐브에 붙음');
  const n = FACE_N[s.face];
  assert.ok(Math.abs(dot3(s.p, n) - CUBE_HALF) < 0.05, '면 위에 서 있음');
});

test('큐브 윗면을 계속 걸어가면 옆면으로 넘어가고, 다시 돌아올 수 있다', () => {
  const s: Phys = { ...newPhys([0, 0, 0]), mode: MODE.CUBE, face: FACE_TOP, p: [0, CUBE_HALF, 0] };
  let seq = 0;
  let wrapped = false;
  let after = 0;
  for (let i = 0; i < 3000 && after < 30; i++) {
    const n = FACE_N[s.face];
    // 항상 "현재 면에서 +X 쪽 또는 아래(-Y)로" 걷기
    let wish: V3 = s.face === FACE_TOP ? [1, 0, 0] : [0, -1, 0];
    wish = norm3(sub3(wish, [n[0] * dot3(wish, n), n[1] * dot3(wish, n), n[2] * dot3(wish, n)]));
    step(s, mk(++seq, wish), null);
    if (s.face !== FACE_TOP) wrapped = true;
    if (wrapped) after++;
    assert.equal(s.mode, MODE.CUBE, `떨어지면 안 됨 (틱 ${i})`);
  }
  assert.ok(wrapped, '+X 면으로 넘어감');
  assert.equal(s.face, 0);
  assert.ok(Math.abs(s.p[0] - CUBE_HALF) < 0.05, '+X 면 위');
  // 거꾸로 걸어서 윗면으로 복귀
  for (let i = 0; i < 3000 && (s.face as number) !== FACE_TOP; i++) {
    const wish: V3 = s.face === 0 ? [0, 1, 0] : [-1, 0, 0];
    step(s, mk(++seq, wish), null);
  }
  assert.equal(s.face, FACE_TOP);
});

test('면을 넘어가도 위치가 연속적이다 (월드 좌표로 순간이동 없음)', () => {
  const s: Phys = { ...newPhys([0, 0, 0]), mode: MODE.CUBE, face: FACE_TOP, p: [CUBE_HALF - 0.3, CUBE_HALF, 2] };
  const pose = bossPose(T0, null);
  let prev = toWorld(pose, s.p);
  for (let i = 1; i < 60; i++) {
    const n = FACE_N[s.face];
    const wish: V3 = s.face === FACE_TOP ? [1, 0, 0] : [-n[1], -1, 0];
    step(s, mk(i, norm3(wish)), null);
    const w = toWorld(bossPose(T0 + i * DT, null), s.p);
    assert.ok(dist3(w, prev) < 0.6, `틱 ${i}: ${dist3(w, prev)}`);
    prev = w;
  }
});

test('내려찍기: 큐브 밑에 있던 플레이어는 밀려나고 짓눌림 판정을 받는다', () => {
  const a: BossAction = { id: 1, kind: ACTION.SLAM, start: T0, target: 0, dir: null };
  const s = newPhys([3, 0, 2]);
  let crushed = false;
  const tImpact = slamImpactAt(a);
  for (let i = 0; i < 200; i++) {
    const t = T0 + i * DT;
    const ev = {};
    step(s, { seq: i + 1, t, wish: [0, 0, 0], look: [0, 0, -1], btn: 0 }, t < tImpact + 3 ? a : null, ev);
    if ((ev as { crushed?: boolean }).crushed) crushed = true;
  }
  assert.ok(crushed);
  assert.ok(Math.hypot(s.p[0], s.p[2]) > CUBE_HALF, '큐브 밖으로 밀려남');
});

test('바이너리 통신 형식: 인코딩/디코딩이 일치한다', () => {
  const inputs = [mk(7, [0.5, 0, -0.5], norm3([0.2, -0.1, -1]), BTN.JUMP | BTN.DASH)];
  const bin = encodeInputs(inputs);
  const m = readMessage(bin);
  const back = decodeInputs(m.r);
  assert.equal(back[0].seq, 7);
  assert.equal(back[0].btn, BTN.JUMP | BTN.DASH);
  assert.deepEqual(back[0].wish, inputs[0].wish, '양자화된 값이 서버와 같아야 예측이 맞음');
  assert.deepEqual(back[0].look, inputs[0].look);

  const self = clonePhys(newPhys([10, 2, -3]));
  const shared = encodeSnapshotShared(
    { hp: 987_654_321, maxHp: 1_000_000_000, dps: 1234.5, online: 42, season: 1, state: 0 },
    [{ id: 3, mode: 1, face: 2, pos: [1.25, 12, -3.5], look: [0, 0, -1], hp: 77, flags: 1 }],
    [{ by: 3, local: [1, 12, 2], dmg: 36, crit: true, melee: false }],
  );
  const snap = encodeSnapshot(123.5, 99, self, 64, true, shared);
  const d = readMessage(snap);
  const s = decodeSnapshot(d.r);
  assert.equal(s.ack, 99);
  assert.equal(s.global.hp, 987_654_321);
  assert.equal(s.players[0].hp, 77);
  assert.ok(Math.abs(s.players[0].pos[0] - 1.25) < 0.001);
  assert.equal(s.hits[0].crit, true);
  assert.ok(snap.byteLength < 140, `스냅샷 크기 ${snap.byteLength}B`);
});
