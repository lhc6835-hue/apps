import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VCOUNT, VN, VSTATE, moveValues, settleIslands, vIdx, vShift } from '../shared/body';

const count = (st: Uint8Array) => st.reduce((a, x) => a + (x === VSTATE.SOLID ? 1 : 0), 0);
function components(st: Uint8Array): number {
  const seen = new Uint8Array(VCOUNT);
  let n = 0;
  for (let s = 0; s < VCOUNT; s++) {
    if (st[s] !== VSTATE.SOLID || seen[s]) continue;
    n++;
    const q = [s];
    seen[s] = 1;
    while (q.length) {
      const c = q.pop()!;
      const i = c % VN, j = Math.floor(c / VN) % VN, k = Math.floor(c / (VN * VN));
      for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const x = i + a, y = j + b, z = k + d;
        if (x < 0 || y < 0 || z < 0 || x >= VN || y >= VN || z >= VN) continue;
        const m = vIdx(x, y, z);
        if (st[m] === VSTATE.SOLID && !seen[m]) {
          seen[m] = 1;
          q.push(m);
        }
      }
    }
  }
  return n;
}

test('떨어진 덩어리들이 가운데 큰 덩어리에 붙어요', () => {
  const st = new Uint8Array(VCOUNT).fill(VSTATE.DEAD);
  // 가운데 큰 덩어리 6×6×6
  for (let k = 9; k < 15; k++) for (let j = 9; j < 15; j++) for (let i = 9; i < 15; i++) st[vIdx(i, j, k)] = VSTATE.SOLID;
  // 섬 1: 한 칸, x 쪽으로 멀리
  st[vIdx(22, 11, 11)] = VSTATE.SOLID;
  // 섬 2: ㄱ자 세 칸, 아래 구석
  st[vIdx(2, 1, 3)] = st[vIdx(3, 1, 3)] = st[vIdx(3, 2, 3)] = VSTATE.SOLID;
  // 섬 3: 위쪽 판 2×2
  for (const [i, k] of [[11, 11], [12, 11], [11, 12], [12, 12]]) st[vIdx(i, 23, k)] = VSTATE.SOLID;
  const before = count(st);
  assert.equal(components(st), 4);
  const moves = settleIslands(st);
  assert.equal(moves.length, 3);
  assert.equal(count(st), before, '칸 수는 그대로');
  assert.equal(components(st), 1, '모두 한 덩어리로');
  // 한 칸짜리는 x 방향으로만 와서 큰 덩어리 옆(15)에 붙어요
  const one = moves.find((m) => m.cells.length === 1)!;
  assert.deepEqual(one.off, [15 - 22, 0, 0]);
  // 위쪽 판은 아래로 내려와서 윗면(14) 바로 위(15)에
  const top = moves.find((m) => m.cells.length === 4)!;
  assert.deepEqual(top.off, [0, 15 - 23, 0]);
});

test('붙어 있는 몸은 그대로, 체력 값도 같이 옮겨요', () => {
  const st = new Uint8Array(VCOUNT).fill(VSTATE.SOLID);
  assert.equal(settleIslands(st).length, 0);
  // 한 줄을 파서 모서리 한 칸을 떼어내요
  st.fill(VSTATE.DEAD);
  for (let i = 0; i < 10; i++) st[vIdx(i, 5, 5)] = VSTATE.SOLID;
  st[vIdx(20, 5, 5)] = VSTATE.SOLID;
  const hp = new Float32Array(VCOUNT);
  hp[vIdx(20, 5, 5)] = 123;
  const moves = settleIslands(st);
  assert.equal(moves.length, 1);
  for (const m of moves) moveValues(hp, m);
  const to = vShift(vIdx(20, 5, 5), moves[0].off);
  assert.equal(to, vIdx(10, 5, 5));
  assert.equal(hp[to], 123);
  assert.equal(hp[vIdx(20, 5, 5)], 0);
});
