// THE REMNANTS — 잔해지대 (1지역)
// 방은 타일 좌표(gx, gy)로 전역 배치하고, 이웃 방과 열린 칸이 맞물리게 만든다.

function room(id, name, gx, gy, w, h) {
  const grid = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => (x < 2 || y < 2 || x >= w - 2 || y >= h - 2 ? '#' : '.')));
  const R = { id, name, gx, gy, w, h, grid, ents: [], secrets: [], prompts: [], meta: {} };
  R.fill = (x, y, ww, hh, c) => {
    for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) {
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) grid[yy][xx] = c;
    }
    return R;
  };
  R.solid = (x, y, ww, hh) => R.fill(x, y, ww, hh, '#');
  R.clear = (x, y, ww, hh) => R.fill(x, y, ww, hh, '.');
  R.plat = (x, y, l) => R.fill(x, y, l, 1, '-');
  R.spikes = (x, y, l) => R.fill(x, y, l, 1, '^');
  R.crack = (x, y, ww, hh) => R.fill(x, y, ww, hh, 'x');
  R.veil = (x, y, ww, hh) => R.fill(x, y, ww, hh, '~');
  R.gate = (x, y, ww, hh) => R.fill(x, y, ww, hh, 'G');
  R.ent = (type, x, y, opt = {}) => { R.ents.push({ type, x, y, ...opt }); return R; };
  R.secret = (x, y, ww, hh) => { R.secrets.push({ x: gx + x, y: gy + y, w: ww, h: hh, id: `${id}:s${R.secrets.length}` }); return R; };
  R.prompt = (key, x, y, ww, hh) => { R.prompts.push({ key, x: gx + x, y: gy + y, w: ww, h: hh }); return R; };
  return R;
}

export function buildRemnants() {
  const rooms = [];

  // 1. 깨어남
  rooms.push(room('awaken', '깨어난 자리', 0, 0, 48, 20)
    .solid(2, 16, 44, 2)
    .clear(46, 12, 2, 4)
    .solid(2, 14, 9, 2)
    .solid(17, 13, 5, 3).solid(22, 14, 3, 2)
    .plat(28, 11, 5)
    .solid(36, 14, 4, 2)
    .solid(14, 2, 8, 2).solid(30, 2, 6, 3)
    .ent('player', 5, 13)
    .ent('frags', 30, 9, { n: 6 })
    .prompt('move', 2, 8, 13, 8)
    .prompt('jump', 13, 6, 12, 10));

  // 2. 첫 균열
  rooms.push(room('first', '첫 균열', 48, 0, 46, 20)
    .solid(0, 16, 46, 2)
    .clear(0, 12, 2, 4).clear(44, 12, 2, 4)
    .clear(25, 16, 8, 2).spikes(25, 17, 8)
    .solid(36, 14, 3, 2)
    .solid(8, 2, 10, 3).solid(28, 2, 6, 2)
    .ent('shard', 15, 10)
    .prompt('attack', 2, 6, 14, 10)
    .prompt('dash', 18, 6, 8, 10));

  // 3. 부서진 계단 (위로 오르는 방)
  rooms.push(room('stairs', '부서진 계단', 94, -16, 40, 36)
    .solid(2, 32, 36, 2)
    .clear(0, 28, 2, 4)
    .clear(38, 2, 2, 4)
    .solid(30, 6, 8, 2)
    .plat(6, 29, 6).plat(14, 26, 6).solid(23, 23, 6, 2).plat(31, 20, 5)
    .plat(22, 17, 6).plat(12, 14, 6).plat(4, 11, 6).plat(12, 8, 5).plat(21, 9, 5)
    .solid(34, 24, 4, 8)
    .solid(8, 2, 6, 3)
    .ent('shard', 25, 13).ent('shard', 9, 5)
    .ent('frags', 32, 17, { n: 4 }));

  // 4. 방벽 (BULWARK) + 바닥 아래 비밀 방
  rooms.push(room('bulwark', '방벽', 134, -26, 50, 26)
    .solid(2, 16, 46, 8)
    .clear(0, 12, 2, 4).clear(48, 12, 2, 4)
    .clear(6, 17, 16, 5)
    .crack(19, 16, 3, 1)
    // 비밀 방에서 다시 올라가는 계단 발판
    .plat(13, 20, 4)
    .plat(17, 18, 5)
    .solid(10, 2, 6, 4).solid(34, 2, 10, 3)
    .secret(6, 17, 16, 6)
    .ent('cache', 8, 21, { n: 14 })
    .ent('memory', 12, 21, { idx: 0 })
    .ent('bulwark', 30, 15)
    .ent('shard', 41, 8)
    .prompt('crack', 14, 10, 10, 6));

  // 5. 공명석 1
  rooms.push(room('rest1', '공명석', 184, -26, 40, 20)
    .solid(2, 16, 36, 2)
    .clear(0, 12, 2, 4).clear(38, 12, 2, 4)
    .solid(6, 2, 4, 6).solid(30, 2, 4, 5)
    .solid(4, 14, 3, 2).solid(33, 14, 3, 2)
    .ent('checkpoint', 19, 15, { cid: 'rest1' }));

  // 6. 분열 (FRACTAL)
  rooms.push(room('fractal', '분열', 224, -26, 48, 24)
    .solid(2, 16, 12, 6)
    .clear(0, 12, 2, 4).clear(46, 12, 2, 4)
    .spikes(14, 21, 6)
    .solid(20, 15, 8, 7)
    .spikes(28, 21, 6)
    .solid(34, 16, 12, 6)
    .plat(15, 11, 4).plat(29, 11, 4)
    .solid(18, 2, 12, 3)
    .ent('fractal', 8, 15, { size: 2 })
    .ent('fractal', 39, 15, { size: 2 })
    .ent('fractal', 23, 14, { size: 1 }));

  // 7. 틈의 사당 (위상 능력)
  rooms.push(room('shrine', '틈의 사당', 272, -26, 40, 20)
    .solid(2, 16, 36, 2)
    .clear(0, 12, 2, 4).clear(38, 12, 2, 4)
    .veil(28, 2, 2, 14)
    .plat(5, 11, 5)
    .solid(12, 2, 8, 3)
    .ent('shrine', 16, 15, { ability: 'phase' })
    .ent('memory', 7, 10, { idx: 1 }));

  // 8. 궤도 (ORBIT, 높이 오르는 방) + 왼쪽 위 비밀 방
  rooms.push(room('orbit', '궤도', 312, -40, 52, 34)
    .solid(2, 30, 48, 2)
    .clear(0, 26, 2, 4)
    .clear(50, 4, 2, 4)
    .solid(40, 8, 10, 2)
    .plat(8, 27, 6).plat(16, 24, 6).plat(26, 21, 6).plat(36, 18, 6)
    .plat(28, 15, 6).plat(19, 12, 6).plat(30, 10, 6)
    .plat(12, 9, 4)
    .solid(2, 7, 10, 2)
    .veil(10, 3, 2, 4)
    .secret(2, 2, 8, 6)
    .solid(44, 20, 6, 10)
    .ent('cache', 5, 6, { n: 16 })
    .ent('orbit', 22, 18).ent('orbit', 41, 13)
    .ent('shard', 10, 20));

  // 9. 잔해 회랑 (잠기는 전투방)
  rooms.push(room('gauntlet', '잔해 회랑', 364, -48, 44, 20)
    .solid(2, 16, 40, 2)
    .clear(0, 12, 2, 4).clear(42, 12, 2, 4)
    .gate(0, 12, 2, 4).gate(42, 12, 2, 4)
    .plat(9, 12, 6).plat(29, 12, 6).plat(19, 8, 6)
    .solid(16, 2, 12, 2));
  rooms[rooms.length - 1].meta.arena = {
    waves: [
      [{ type: 'shard', x: 10, y: 6 }, { type: 'shard', x: 33, y: 6 }, { type: 'fractal', x: 21, y: 15, size: 2 }],
      [{ type: 'bulwark', x: 31, y: 15 }, { type: 'orbit', x: 12, y: 6 }, { type: 'shard', x: 36, y: 5 }],
    ],
  };

  // 10. 공명석 2 (보스 앞)
  rooms.push(room('rest2', '마지막 공명석', 408, -48, 40, 20)
    .solid(2, 16, 36, 2)
    .clear(0, 12, 2, 4).clear(38, 12, 2, 4)
    .solid(20, 2, 6, 5)
    .ent('checkpoint', 12, 15, { cid: 'rest2' })
    .ent('memory', 29, 15, { idx: 2 }));

  // 11. 보스: THE COLLAPSED
  rooms.push(room('boss', '붕괴한 것', 448, -52, 42, 24)
    .solid(2, 20, 38, 2)
    .clear(0, 16, 2, 4).clear(40, 16, 2, 4)
    .gate(0, 16, 2, 4).gate(40, 16, 2, 4)
    .plat(6, 14, 5).plat(31, 14, 5)
    .ent('boss', 21, 9));
  rooms[rooms.length - 1].meta.boss = 'collapsed';

  // 12. 균열 너머
  rooms.push(room('beyond', '균열 너머', 490, -52, 40, 24)
    .solid(2, 20, 36, 2)
    .clear(0, 16, 2, 4)
    .solid(12, 2, 16, 4)
    .ent('rift', 29, 19));

  return {
    id: 'remnants',
    name: 'THE REMNANTS',
    nameKo: '잔해지대',
    rooms,
    theme: {
      skyTop: '#07182c', skyMid: '#0f3c52', skyBottom: '#17616b', skyGlow: '#5fe6d6',
      far: '#4fb8bd', mid: '#1d6272', near: '#123d4d',
      rockTop: '#071521', rockBottom: '#02070d',
      lattice: 'rgba(111,227,214,0.045)',
      edge: '#74f4e2', edgeSide: '#3fa9a3', node: '#d6fff9',
      platFill: '#1a4255', platUnder: '#0e2a3a',
      spike: '#1d5763', spikeLight: '#9af7ec', spikeGlow: '#3fd6c6',
      veil: '#c3a4ff', gate: '#ff8a6b',
      crackFill: '#0a1b28', crackLine: '#8ff0e4',
      mote: '#8ff5ea',
    },
  };
}
