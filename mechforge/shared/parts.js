// Hardware: every part is an API — it adds or enables blocks. Ranked uses these
// exact numbers for everyone (no upgrades).

export const PARTS = {
  chassis: {
    light:  { name: '경량 프레임', hp: 80,  cap: 44, desc: '가볍고 약하다. 무게 한도 44' },
    std:    { name: '표준 프레임', hp: 110, cap: 54, desc: '균형형. 무게 한도 54' },
    heavy:  { name: '중장갑 프레임', hp: 150, cap: 64, desc: '튼튼하지만 느려진다. 무게 한도 64', slow: 0.88 },
  },
  mobility: {
    wheels: { name: '바퀴', w: 10, speed: 4.0, turn: 7, desc: '빠르고 무난하다' },
    treads: { name: '무한궤도', w: 18, speed: 2.8, turn: 5, hp: 20, desc: 'HP +20, 느리다' },
    legs:   { name: '다리', w: 14, speed: 3.1, turn: 9, strafe: true, desc: '옆으로 이동 가능, 회전이 빠르다' },
    hover:  { name: '호버', w: 12, speed: 3.6, turn: 5, strafe: true, desc: '옆으로 이동 가능' },
  },
  cpu: {
    basic: { name: '기본 칩', w: 4,  cycles: 24, desc: '한 번 생각할 때 계산량 24' },
    fast:  { name: '고속 칩', w: 10, cycles: 48, desc: '한 번 생각할 때 계산량 48' },
    quad:  { name: '쿼드코어', w: 16, cycles: 80, desc: '한 번 생각할 때 계산량 80' },
  },
  sensor: {
    camera: { name: '카메라', w: 4, fov: 110, range: 760, desc: '시야 110°, 거리 760' },
    wide:   { name: '광각 카메라', w: 5, fov: 200, range: 520, desc: '시야 200°, 거리 520' },
    scope:  { name: '망원 카메라', w: 6, fov: 50, range: 1100, desc: '시야 50°, 거리 1100' },
  },
  weapon: {
    gun:   { name: '기관포', w: 12, cd: 4,  heat: 8,  dmg: 4,  speed: 17, life: 60, pellets: 1, spread: 1.5, desc: '빠른 연사, 과열 주의' },
    rail:  { name: '레일건', w: 20, cd: 34, heat: 38, dmg: 24, speed: 38, life: 40, pellets: 1, spread: 0.3, desc: '한 방이 크다, 느린 재장전' },
    shot:  { name: '산탄포', w: 16, cd: 20, heat: 20, dmg: 4,  speed: 14, life: 22, pellets: 5, spread: 13, desc: '근거리에서 강하다' },
  },
  module: {
    none:   { name: '없음', w: 0, desc: '모듈 없음' },
    shield: { name: '방어막', w: 8, energy: 55, cd: 160, dur: 40, desc: '2초 동안 받는 피해 70% 감소' },
    boost:  { name: '부스터', w: 6, energy: 40, cd: 100, dur: 20, desc: '1초 동안 이동 속도 2배' },
  },
};

export const SLOT_NAMES = { chassis: '섀시', mobility: '이동부', cpu: '프로세서', sensor: '센서', weapon: '무기', module: '모듈' };

export function weightOf(parts) {
  let w = 0;
  for (const slot of ['mobility', 'cpu', 'sensor', 'weapon', 'module']) w += PARTS[slot][parts[slot]]?.w || 0;
  return w;
}

export function validParts(parts) {
  for (const slot of Object.keys(PARTS)) if (!PARTS[slot][parts[slot]]) return false;
  return weightOf(parts) <= PARTS.chassis[parts.chassis].cap;
}

export const DEFAULT_PARTS = { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' };

// Arena: 960 x 540 world units (rendered at half size). Obstacles are rects.
export const MAPS = {
  plain: {
    name: '평원', rects: [
      [440, 120, 80, 60], [440, 360, 80, 60],
    ], spawns: [[140, 270, 0], [820, 270, 180]],
  },
  pillars: {
    name: '기둥 숲', rects: [
      [300, 110, 50, 50], [610, 110, 50, 50], [455, 245, 50, 50], [300, 380, 50, 50], [610, 380, 50, 50],
    ], spawns: [[120, 120, 0], [840, 420, 180]],
  },
  corridor: {
    name: '좁은 통로', rects: [
      [240, 0, 60, 200], [240, 340, 60, 200], [660, 0, 60, 200], [660, 340, 60, 200], [450, 230, 60, 80],
    ], spawns: [[100, 270, 0], [860, 270, 180]],
  },
};

export const ARENA_W = 960, ARENA_H = 540, ROBOT_R = 16, TICKS_PER_SEC = 20, MAX_TICKS = 90 * 20;
