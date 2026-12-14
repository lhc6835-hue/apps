import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, type BossAction, bossPose, slamImpactAt, toLocal, toWorld } from '../shared/boss';
import { BTN, CUBE_HALF, DT, FACE_TOP, FACE_N } from '../shared/constants';
import { rayCube } from '../shared/combat';
import { Body, VCOUNT, VN, VS, VSTATE, layerMaxHp, rayVox, vIdx, voxelMaxHp } from '../shared/body';
import { MODE, type InputCmd, type Phys, type StepEvents, clonePhys, newPhys, step, eyeWorld } from '../shared/physics';
import {
  PF,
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
/** 멀쩡한 보스 몸 (테스트마다 새로 만들 땐 new Body()) */
const B = new Body();
const mk = (seq: number, wish: V3, look: V3 = [0, 0, -1], btn = 0): InputCmd =>
  quantizeInput({ seq, t: T0 + seq * DT, wish, look, btn });

test('평지에서 걷고 점프하면 다시 착지한다', () => {
  const s = newPhys([80, 0, 0]);
  let seq = 0;
  for (let i = 0; i < 30; i++) step(s, mk(++seq, [0, 0, -1]), null, B);
  assert.ok(s.p[2] < -2, '앞으로 이동');
  step(s, mk(++seq, [0, 0, 0], [0, 0, -1], BTN.JUMP), null, B);
  assert.ok(s.v[1] > 0 && !s.ground);
  for (let i = 0; i < 120; i++) step(s, mk(++seq, [0, 0, 0]), null, B);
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
    for (const c of inputs) step(s, c, null, B);
    return s;
  };
  assert.deepEqual(run(), run());
});

test('갈고리로 큐브 옆면에 붙으면 그 면이 바닥이 된다', () => {
  const s = newPhys([60, 0, 0]);
  const pose = bossPose(T0, null);
  const eye = eyeWorld(s, pose);
  const look = norm3(sub3(pose.pos, eye));
  assert.ok(rayCube(pose, B, eye, look, 100), '시선이 큐브에 닿아야 함');
  let seq = 0;
  step(s, mk(++seq, [0, 0, 0], look, BTN.GRAPPLE), null, B);
  assert.equal(s.gs, 1, '갈고리가 먼저 날아감');
  assert.equal(s.mode, MODE.WORLD, '몸은 아직 제자리');
  let latchedAt = -1;
  let maxV = 0;
  let landV = -1;
  for (let i = 0; i < 400 && (s.mode as number) !== MODE.CUBE; i++) {
    const ev: StepEvents = {};
    step(s, mk(++seq, [0, 0, 0], look), null, B, ev);
    if (ev.latched) latchedAt = i;
    if (ev.attached) landV = ev.landed ?? -1;
    maxV = Math.max(maxV, Math.hypot(...s.v));
  }
  assert.ok(latchedAt > 0, '조금 뒤에 꽂힘');
  assert.equal(s.mode, MODE.CUBE, '큐브에 붙음');
  assert.ok(maxV > 40, '중간에는 빠르게 끌려감');
  assert.ok(landV > 5 && landV < 25, `닿기 직전엔 감속 (${landV})`);
  const n = FACE_N[s.face];
  assert.ok(Math.abs(dot3(s.p, n) - CUBE_HALF) < 0.05, '면 위에 서 있음');
});

test('갈고리가 날아가는 사이 꽂힐 큐브가 부서지면 빗나간다', () => {
  const body = new Body();
  const s = newPhys([200, 0, 0]);
  const pose = bossPose(T0, null);
  const eye = eyeWorld(s, pose);
  const look = norm3(sub3(pose.pos, eye));
  const hit = rayCube(pose, body, eye, look, 300)!;
  let seq = 0;
  step(s, mk(++seq, [0, 0, 0], look, BTN.GRAPPLE), null, body);
  body.set(hit.idx, VSTATE.DEAD);
  let lost = false;
  for (let i = 0; i < 120 && !lost; i++) {
    const ev: StepEvents = {};
    step(s, mk(++seq, [0, 0, 0], look), null, body, ev);
    lost = !!ev.hookLost;
  }
  assert.ok(lost, '빗나감');
  assert.equal(s.gs, 0);
  assert.notEqual(s.mode, MODE.GRAPPLE);
});

test('끌려가다 점프하면 기세를 살려 날아간다', () => {
  const s = newPhys([200, 0, 0]);
  const pose = bossPose(T0, null);
  const look = norm3(sub3(pose.pos, eyeWorld(s, pose)));
  let seq = 0;
  step(s, mk(++seq, [0, 0, 0], look, BTN.GRAPPLE), null, B);
  for (let i = 0; i < 70; i++) step(s, mk(++seq, [0, 0, 0], look), null, B);
  assert.equal(s.mode, MODE.GRAPPLE);
  const before = Math.hypot(...s.v);
  const ev: StepEvents = {};
  step(s, mk(++seq, [0, 0, 0], look, BTN.JUMP), null, B, ev);
  assert.ok(ev.released);
  assert.equal(s.mode, MODE.WORLD);
  assert.ok(Math.hypot(...s.v) > before * 0.7, '속도가 대부분 남음');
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
    step(s, mk(++seq, wish), null, B);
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
    step(s, mk(++seq, wish), null, B);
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
    step(s, mk(i, norm3(wish)), null, B);
    const w = toWorld(bossPose(T0 + i * DT, null), s.p);
    // 모서리를 돌 때 발이 모서리 너머로 반지름만큼 나갔다가 옆면에 붙어서 0.6m 안팎 움직여요
    assert.ok(dist3(w, prev) < 0.8, `틱 ${i}: ${dist3(w, prev)}`);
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
    step(s, { seq: i + 1, t, wish: [0, 0, 0], look: [0, 0, -1], btn: 0 }, t < tImpact + 3 ? a : null, B, ev);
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

  const self = { ...clonePhys(newPhys([10, 2, -3])), gs: 2, gd: 87.5, gf: 5, gk: 0, gp: [3, -4, -72] as V3 };
  const shared = encodeSnapshotShared(
    { hp: 987_654_321, maxHp: 1_000_000_000, dps: 1234.5, online: 42, season: 1, state: 0 },
    [
      { id: 3, mode: 1, face: 2, pos: [1.25, 12, -3.5], look: [0, 0, -1], hp: 77, flags: 1 },
      { id: 4, mode: 2, face: 2, pos: [100, 20, 50], look: [0, 0, -1], hp: 50, flags: PF.ALIVE | PF.HOOK, hook: { gk: 1, gs: 1, gp: [120.5, 30, -40], prog: 0.5 } },
    ],
    [{ by: 3, local: [1, 12, 2], dmg: 36, crit: true, melee: false }],
  );
  const snap = encodeSnapshot(123.5, 99, self, 64, true, shared);
  const d = readMessage(snap);
  const s = decodeSnapshot(d.r);
  assert.equal(s.ack, 99);
  assert.equal(s.global.hp, 987_654_321);
  assert.equal(s.players[0].hp, 77);
  assert.equal(s.players[0].hook, undefined);
  assert.equal(s.players[1].hook?.gs, 1);
  assert.ok(Math.abs(s.players[1].hook!.gp[0] - 120.5) < 0.01);
  assert.ok(Math.abs(s.players[1].hook!.prog - 0.5) < 0.01);
  assert.equal(s.self.gs, 2);
  assert.equal(s.self.gf, 5);
  assert.equal(s.self.gd, 87.5);
  assert.ok(Math.abs(s.players[0].pos[0] - 1.25) < 0.001);
  assert.equal(s.hits[0].crit, true);
  assert.ok(snap.byteLength < 180, `스냅샷 크기 ${snap.byteLength}B`);
});

// ─────────────────────────────────────────── 작은 큐브 몸
test('체력 나누기: 전부 더하면 보스 체력, 겉보다 속이 단단하다', () => {
  let sum = 0;
  for (let n = 0; n < VCOUNT; n++) sum += voxelMaxHp(n, 100_000_000);
  assert.ok(Math.abs(sum - 100_000_000) < 1, `합계 ${sum}`);
  assert.ok(layerMaxHp(0, 1e8) < layerMaxHp(11, 1e8));
});

test('광선은 맞은 큐브를 찾고, 그 큐브가 부서지면 뒤의 큐브에 맞는다', () => {
  const b = new Body();
  const o: [number, number, number] = [0.5, 200, 0.5];
  const d: [number, number, number] = [0, -1, 0];
  const h1 = rayVox(b, o, d, 500)!;
  assert.equal(h1.idx, vIdx(12, VN - 1, 12));
  assert.equal(h1.face, FACE_TOP);
  assert.ok(Math.abs(h1.local[1] - CUBE_HALF) < 1e-6);
  b.set(h1.idx, VSTATE.DEAD);
  const h2 = rayVox(b, o, d, 500)!;
  assert.equal(h2.idx, vIdx(12, VN - 2, 12));
  assert.ok(Math.abs(h2.local[1] - (CUBE_HALF - VS)) < 1e-6);
  // 비스듬히 쏴도 같은 결과 (DDA 검산: 0.1m 간격으로 직접 걸어가며 확인)
  for (let k = 0; k < 40; k++) {
    const oo: [number, number, number] = [-150 + k * 3.7, 40 + k, 160 - k * 2];
    const dd = norm3([0.8 - k * 0.03, -0.2 + k * 0.01, -0.6]);
    const h = rayVox(b, oo, dd, 600);
    let want = -1;
    for (let t = 0; t < 600; t += 0.05) {
      const q = [oo[0] + dd[0] * t, oo[1] + dd[1] * t, oo[2] + dd[2] * t].map((x) => Math.floor((x + CUBE_HALF) / VS));
      if (q.every((c) => c >= 0 && c < VN) && b.solid(q[0], q[1], q[2])) {
        want = vIdx(q[0], q[1], q[2]);
        break;
      }
    }
    assert.equal(h ? h.idx : -1, want, `광선 ${k}`);
  }
});

const onTop = (x: number, z: number): Phys => ({ ...newPhys([0, 0, 0]), mode: MODE.CUBE, face: FACE_TOP, p: [x, CUBE_HALF, z] });

test('발밑 큐브가 부서지면 구멍으로 떨어지고, 벽으로 걸어가면 타고 올라온다', () => {
  const b = new Body();
  const s = onTop(3, 3);
  let seq = 0;
  for (let i = 0; i < 10; i++) step(s, mk(++seq, [0, 0, 0]), null, b);
  assert.ok(s.ground);
  b.set(vIdx(12, VN - 1, 12), VSTATE.DEAD);
  for (let i = 0; i < 90; i++) step(s, mk(++seq, [0, 0, 0]), null, b);
  assert.equal(s.mode, MODE.CUBE, '구멍 바닥(한 칸 아래)에 서 있어야 함');
  assert.ok(s.ground && Math.abs(s.p[1] - (CUBE_HALF - VS)) < 0.01, `높이 ${s.p[1]}`);
  // +X 벽으로 걸어가면 벽이 바닥이 되고, 계속 가면 윗면으로 다시 나와요
  let climbed = false;
  for (let i = 0; i < 600 && !(climbed && s.face === FACE_TOP); i++) {
    const n = FACE_N[s.face];
    const wish: V3 = s.face === FACE_TOP ? [1, 0, 0] : [-n[0], 1, 0];
    step(s, mk(++seq, norm3(wish)), null, b);
    if (s.face !== FACE_TOP) climbed = true;
    assert.equal(s.mode, MODE.CUBE, `틱 ${i}`);
  }
  assert.ok(climbed, '벽을 탐');
  assert.equal(s.face, FACE_TOP);
  assert.ok(Math.abs(s.p[1] - CUBE_HALF) < 0.01 && s.p[0] > 6, `윗면으로 나옴 ${s.p}`);
});

test('발밑 줄이 통째로 뚫리면 큐브에서 떨어져 나간다', () => {
  const b = new Body();
  const s = onTop(3, 3);
  for (let j = 0; j < VN; j++) b.set(vIdx(12, j, 12), VSTATE.DEAD);
  let seq = 0;
  for (let i = 0; i < 5; i++) step(s, mk(++seq, [0, 0, 0]), null, b);
  assert.equal(s.mode, MODE.WORLD);
});

test('돌아온 큐브가 몸을 덮으면 그 위로 밀려 올라간다', () => {
  const b = new Body();
  b.set(vIdx(12, VN - 1, 12), VSTATE.DEAD);
  const s = onTop(3, 3);
  s.p[1] = CUBE_HALF - VS;
  let seq = 0;
  for (let i = 0; i < 5; i++) step(s, mk(++seq, [0, 0, 0]), null, b);
  b.set(vIdx(12, VN - 1, 12), VSTATE.SOLID);
  step(s, mk(++seq, [0, 0, 0]), null, b);
  assert.equal(s.mode, MODE.CUBE);
  assert.ok(Math.abs(s.p[1] - CUBE_HALF) < 0.01, `${s.p[1]}`);
});

test('바깥 큐브 한 줄이 빠진 모서리도 넘어갈 수 있다', () => {
  const b = new Body();
  // +X 면 맨 위 모서리 줄을 전부 부숨 → 계단 모양
  for (let k = 0; k < VN; k++) b.set(vIdx(VN - 1, VN - 1, k), VSTATE.DEAD);
  const s = onTop(50, 0);
  let seq = 0;
  const faces = new Set<number>();
  for (let i = 0; i < 2400; i++) {
    const n = FACE_N[s.face];
    let wish: V3 = [1, -1, 0];
    wish = norm3(sub3(wish, [n[0] * dot3(wish, n), n[1] * dot3(wish, n), n[2] * dot3(wish, n)]));
    step(s, mk(++seq, wish), null, b);
    faces.add(s.face);
    assert.equal(s.mode, MODE.CUBE, `틱 ${i}`);
  }
  assert.ok(faces.has(0), '+X 옆면까지 내려감');
});

test('큐브가 내려찍는 중에 갈고리를 타도 큐브 속으로 파고들지 않는다', () => {
  for (const [x, z, dy] of [[0, 120, -30], [110, 40, 20], [-60, -150, 0]] as const) {
    const s = newPhys([x, 0, z]);
    const a: BossAction = { id: 1, kind: ACTION.SLAM, start: T0 + 0.4, target: 0, dir: null };
    const pose0 = bossPose(T0, a);
    const eye = eyeWorld(s, pose0);
    const look = norm3(sub3([pose0.pos[0], pose0.pos[1] + dy, pose0.pos[2]], eye));
    let seq = 0;
    let t = T0;
    step(s, { ...mk(++seq, [0, 0, 0], look, BTN.GRAPPLE), t }, a, B);
    let worst = Infinity;
    for (let i = 0; i < 500 && (s.mode as number) !== MODE.CUBE; i++) {
      t += DT;
      step(s, { ...mk(++seq, [0, 0, 0], look), t }, a, B);
      if (s.mode === MODE.GRAPPLE) {
        const lc = toLocal(bossPose(t, a), [s.p[0], s.p[1] + 0.9, s.p[2]]);
        const inside = Math.min(CUBE_HALF - Math.abs(lc[0]), CUBE_HALF - Math.abs(lc[1]), CUBE_HALF - Math.abs(lc[2]));
        worst = Math.min(worst, -inside);
      }
    }
    assert.equal(s.mode, MODE.CUBE, `(${x},${z}) 큐브에 붙음`);
    assert.ok(worst > -0.5, `(${x},${z}) 큐브 속으로 ${(-worst).toFixed(2)}m 들어감`);
  }
});

test('코어 노출: 열린 면 구멍 안을 맞히면 구멍 벽이어도 열린 면 피해로 친다', () => {
  const body = new Body();
  const pose = bossPose(T0, null);
  const F = 0; // +x 면이 열림
  // +x 면 가운데를 세 칸 깊이, 3x3 넓이로 파낸 구멍
  const m = VN >> 1;
  for (let i = VN - 3; i < VN; i++) for (let j = m - 1; j <= m + 1; j++) for (let k = m - 1; k <= m + 1; k++) body.set(vIdx(i, j, k), VSTATE.DEAD);
  // 구멍 안쪽 옆벽을 비스듬히 노리는 광선 (큐브 로컬에서 만들어 월드로)
  const oL: V3 = [CUBE_HALF + 30, 0, 0];
  const target: V3 = [CUBE_HALF - VS * 1.2, (m + 2) * VS - CUBE_HALF - 0.1, 0]; // 구멍 윗벽 바로 아래
  const eye = toWorld(pose, oL);
  const dir = norm3(sub3(toWorld(pose, target), eye));
  const plain = rayCube(pose, body, eye, dir, 300)!;
  assert.ok(plain, '맞기는 맞음');
  assert.notEqual(plain.face, F, '그냥 판정이면 구멍 벽(다른 면)에 맞음');
  const core = rayCube(pose, body, eye, dir, 300, F)!;
  assert.equal(core.face, F, '코어 노출 중이면 열린 면으로 침');
  assert.ok(body.isSolid(core.idx), '실제로 붙어 있는 큐브를 깎음');
  // 다른 면을 맞히는 광선은 그대로
  const eye2 = toWorld(pose, [0, 0, CUBE_HALF + 30]);
  const dir2 = norm3(sub3(toWorld(pose, [0, 0, 0]), eye2));
  assert.equal(rayCube(pose, body, eye2, dir2, 300, F)!.face, 4, '+z 면은 그대로 +z');
  // 열린 면 바깥(옆으로 빗나간 광선)은 맞지 않음
  const eye3 = toWorld(pose, [CUBE_HALF + 30, CUBE_HALF + 20, 0]);
  const dir3 = norm3(sub3(toWorld(pose, [CUBE_HALF - 1, CUBE_HALF + 20, 0]), eye3));
  assert.equal(rayCube(pose, body, eye3, dir3, 300, F), null);
});

test('큐블릿에 갈고리: 서로 끌려가 가운데쯤에서 만나는 순간 일격', () => {
  // 큐브와 반대쪽(바깥)을 보고 쏘니까 큐브·기둥에 막히지 않아요
  const s = newPhys([230, 0, 20]);
  const pose = bossPose(T0, null);
  const eye = eyeWorld(s, pose);
  const mobP: V3 = [eye[0] + 40, eye[1] + 6, eye[2]];
  const look = norm3(sub3(mobP, eye));
  let seq = 0;
  const fire = quantizeInput({ seq: ++seq, t: T0 + seq * DT, wish: [0, 0, 0], look, btn: BTN.GRAPPLE, mob: { id: 7, p: mobP } });
  const ev0: StepEvents = {};
  step(s, fire, null, B, ev0);
  assert.ok(ev0.grappleFired && s.gk === 2 && s.gs === 1, '큐블릿에 걸 갈고리가 날아감');
  let meet: V3 | null = null;
  let struck = -1;
  let maxV = 0;
  for (let i = 0; i < 300 && struck < 0; i++) {
    const ev: StepEvents = {};
    step(s, mk(++seq, [0, 0, 0], look), null, B, ev);
    if (ev.latched) meet = [...s.gp] as V3;
    maxV = Math.max(maxV, Math.hypot(...s.v));
    if (ev.struck) struck = i;
  }
  assert.ok(meet, '꽂힘');
  const startC: V3 = [230, 0.9, 20];
  const share = dist3(meet!, startC) / dist3(mobP, startC);
  assert.ok(share > 0.5 && share < 0.7, `큐블릿 쪽으로 조금 더 간 자리에서 만남 (${share.toFixed(2)})`);
  assert.ok(struck > 0, '만나는 순간 일격');
  assert.ok(maxV > 30, '빠르게 날아가서 벰');
  assert.equal(s.mode, MODE.WORLD);
  assert.equal(s.gs, 0);
  assert.ok(s.v[1] > 0, '벤 뒤 살짝 떠오름');

  // 같은 입력을 인코딩/디코딩해도 큐블릿 정보가 그대로
  const back = decodeInputs(readMessage(encodeInputs([fire]).buffer).r)[0];
  assert.deepEqual(back.mob, fire.mob);
  assert.equal(back.btn, BTN.GRAPPLE);
});

test('큐블릿 앞을 큐브가 가리고 있으면 큐블릿 대신 큐브에 건다', () => {
  const s = newPhys([200, 0, 0]);
  const pose = bossPose(T0, null);
  const eye = eyeWorld(s, pose);
  const look = norm3(sub3(pose.pos, eye));
  // 큐브 너머 반대편에 있는 큐블릿
  const behind: V3 = [-120, eye[1] + (pose.pos[1] - eye[1]) * 1.6, 0];
  step(s, quantizeInput({ seq: 1, t: T0 + DT, wish: [0, 0, 0], look, btn: BTN.GRAPPLE, mob: { id: 3, p: behind } }), null, B);
  assert.equal(s.gk, 0, '큐브에 걸림');
});

test('스냅샷에 실린 내 상태가 큐블릿 갈고리(gk=2)를 그대로 지킨다', () => {
  const s = newPhys([10, 0, 10]);
  s.gk = 2;
  s.gs = 2;
  s.gf = 5;
  s.gp = [1, 2, 3];
  const buf = encodeSnapshot(T0, 9, s, 100, true, encodeSnapshotShared({ hp: 1, maxHp: 1, dps: 0, online: 1, season: 1, state: 0 }, [], []));
  const back = decodeSnapshot(readMessage(buf.buffer).r).self;
  assert.equal(back.gk, 2);
  assert.equal(back.gs, 2);
  assert.equal(back.gf, 5);
});
