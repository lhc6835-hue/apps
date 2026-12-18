// Hardware: every part is an API — it adds or enables blocks. Ranked uses these
// exact numbers for everyone (no upgrades).

// Grades: higher grades are stronger but carry a cost (weight, heat, energy,
// speed). Starter parts (grade 0, starter: true) belong to everyone; the rest
// are bought in the shop.
export const GRADES = [
  { name: '일반', color: '#aab4c3', price: 150 },
  { name: '고급', color: '#57d68d', price: 400 },
  { name: '희귀', color: '#4fa3ff', price: 1000 },
  { name: '영웅', color: '#b07cff', price: 2400 },
  { name: '전설', color: '#ffc04d', price: 5000 },
];

const S = { grade: 0, starter: true };
export const PARTS = {
  chassis: {
    light:  { ...S, kind: 'light', name: '경량 프레임', hp: 80,  cap: 44, desc: '가볍고 약하다. 무게 한도 44' },
    std:    { ...S, kind: 'std', name: '표준 프레임', hp: 110, cap: 54, desc: '균형형. 무게 한도 54' },
    heavy:  { ...S, kind: 'heavy', name: '중장갑 프레임', hp: 150, cap: 64, desc: '튼튼하지만 느려진다. 무게 한도 64', slow: 0.88 },
    frame_scout:    { kind: 'light', grade: 1, name: '정찰 프레임', hp: 88, cap: 46, fast: 1.08, desc: '이동 속도 +8%. 무게 한도 46' },
    frame_alloy:    { kind: 'std', grade: 1, name: '합금 프레임', hp: 122, cap: 56, desc: 'HP 122, 무게 한도 56' },
    frame_bastion:  { kind: 'heavy', grade: 2, name: '요새 프레임', hp: 178, cap: 66, slow: 0.82, desc: 'HP 178. 대가: 이동 속도 -18%' },
    frame_reactive: { kind: 'reactive', grade: 3, name: '반응 장갑 프레임', hp: 130, cap: 58, armor: 0.15, cool: 0.8, desc: '받는 피해 -15%. 대가: 열이 20% 느리게 식는다' },
    frame_nano:     { kind: 'nano', grade: 3, name: '나노 재생 프레임', hp: 116, cap: 56, regen: 0.06, enMul: 0.7, desc: '초당 HP 1.2 회복. 대가: 에너지 충전 -30%' },
    frame_phantom:  { kind: 'light', grade: 4, name: '팬텀 프레임', hp: 96, cap: 50, fast: 1.16, armor: 0.05, desc: '이동 속도 +16%, 피해 -5%. 대가: 낮은 HP' },
    frame_titan:    { kind: 'titan', grade: 4, name: '타이탄 프레임', hp: 215, cap: 74, armor: 0.1, slow: 0.76, desc: 'HP 215, 피해 -10%, 무게 한도 74. 대가: 이동 속도 -24%' },
  },
  mobility: {
    wheels: { ...S, kind: 'wheels', name: '바퀴', w: 10, speed: 4.0, turn: 7, desc: '빠르고 무난하다' },
    treads: { ...S, kind: 'treads', name: '무한궤도', w: 18, speed: 2.8, turn: 5, hp: 20, desc: 'HP +20, 느리다' },
    legs:   { ...S, kind: 'legs', name: '다리', w: 14, speed: 3.1, turn: 9, strafe: true, desc: '옆으로 이동 가능, 회전이 빠르다' },
    hover:  { ...S, kind: 'hover', name: '호버', w: 12, speed: 3.6, turn: 5, strafe: true, desc: '옆으로 이동 가능' },
    wheels_race:    { kind: 'wheels', grade: 1, name: '레이싱 바퀴', w: 11, speed: 4.6, turn: 6, desc: '속도 4.6. 대가: 회전이 조금 느리다' },
    treads_assault: { kind: 'treads', grade: 2, name: '강습 궤도', w: 21, speed: 3.1, turn: 5.5, hp: 35, desc: 'HP +35, 궤도치고 빠르다. 대가: 무겁다' },
    legs_spider:    { kind: 'legs', grade: 2, name: '거미 다리', w: 16, speed: 3.4, turn: 11, strafe: true, desc: '옆걸음, 회전 11. 대가: 조금 무겁다' },
    hover_mag:      { kind: 'hover', grade: 3, name: '자기부상 호버', w: 16, speed: 4.3, turn: 6, strafe: true, desc: '옆걸음, 속도 4.3. 대가: 무겁다' },
    thruster:       { kind: 'thruster', grade: 3, name: '제트 추진기', w: 17, speed: 3.8, turn: 6, dash: { cd: 70, dur: 9, mult: 3.4, energy: 18 }, desc: '대시 블록이 생긴다. 대가: 대시마다 에너지 18' },
    legs_strider:   { kind: 'legs', grade: 4, name: '강철 보행기', w: 21, speed: 3.6, turn: 12, strafe: true, hp: 25, desc: '옆걸음, 회전 12, HP +25. 대가: 무겁다' },
    thruster_x:     { kind: 'thruster', grade: 4, name: '플라즈마 추진기', w: 19, speed: 4.2, turn: 7, dash: { cd: 48, dur: 9, mult: 3.8, energy: 16 }, desc: '더 자주, 더 멀리 대시. 대가: 무겁다' },
  },
  cpu: {
    basic: { ...S, kind: 'basic', name: '기본 칩', w: 4,  cycles: 24, desc: '한 번 생각할 때 계산량 24' },
    fast:  { ...S, kind: 'fast', name: '고속 칩', w: 10, cycles: 48, desc: '한 번 생각할 때 계산량 48' },
    quad:  { ...S, kind: 'quad', name: '쿼드코어', w: 16, cycles: 80, desc: '한 번 생각할 때 계산량 80' },
    cpu_tuned:   { kind: 'fast', grade: 1, name: '튜닝 칩', w: 7, cycles: 40, desc: '계산량 40, 가볍다' },
    cpu_octa:    { kind: 'quad', grade: 2, name: '옥타코어', w: 21, cycles: 112, desc: '계산량 112. 대가: 무겁다' },
    cpu_neural:  { kind: 'neural', grade: 3, name: '신경망 칩', w: 12, cycles: 72, desc: '계산량 72, "남은 계산량"과 "적의 속도" 센서 블록이 생긴다' },
    cpu_quantum: { kind: 'neural', grade: 4, name: '양자 칩', w: 23, cycles: 150, desc: '계산량 150, 신경망 센서 블록. 대가: 매우 무겁다' },
  },
  sensor: {
    camera: { ...S, kind: 'camera', name: '카메라', w: 4, fov: 110, range: 760, desc: '시야 110°, 거리 760' },
    wide:   { ...S, kind: 'wide', name: '광각 카메라', w: 5, fov: 200, range: 520, desc: '시야 200°, 거리 520' },
    scope:  { ...S, kind: 'scope', name: '망원 카메라', w: 6, fov: 50, range: 1100, desc: '시야 50°, 거리 1100' },
    cam_hd:       { kind: 'camera', grade: 1, name: '고해상 카메라', w: 4, fov: 120, range: 830, desc: '시야 120°, 거리 830' },
    cam_panorama: { kind: 'wide', grade: 2, name: '파노라마 렌즈', w: 7, fov: 260, range: 600, desc: '시야 260°, 거리 600. 대가: 조금 무겁다' },
    scope_eagle:  { kind: 'scope', grade: 2, name: '이글아이 망원경', w: 8, fov: 62, range: 1250, desc: '시야 62°, 거리 1250. 대가: 무겁다' },
    thermal:      { kind: 'thermal', grade: 3, name: '열화상 센서', w: 8, fov: 140, range: 800, seesCloak: true, desc: '은신한 적도 보이고, "적의 열" 센서 블록이 생긴다' },
    radar:        { kind: 'radar', grade: 3, name: '레이더', w: 10, fov: 360, range: 520, throughWalls: true, desc: '벽 너머, 사방 520까지 감지. 좌표 센서 블록이 생긴다. 대가: 거리가 짧다' },
    radar_omni:   { kind: 'radar', grade: 4, name: '전방위 레이더', w: 13, fov: 360, range: 760, throughWalls: true, desc: '벽 너머, 사방 760까지 감지, 좌표 센서. 대가: 무겁다' },
  },
  weapon: {
    gun:   { ...S, kind: 'gun', name: '기관포', w: 12, cd: 4,  heat: 8,  dmg: 4,  speed: 17, life: 60, pellets: 1, spread: 1.5, desc: '빠른 연사, 과열 주의' },
    rail:  { ...S, kind: 'rail', name: '레일건', w: 20, cd: 34, heat: 38, dmg: 24, speed: 38, life: 40, pellets: 1, spread: 0.3, desc: '한 방이 크다, 느린 재장전' },
    shot:  { ...S, kind: 'shot', name: '산탄포', w: 16, cd: 20, heat: 20, dmg: 4,  speed: 14, life: 22, pellets: 5, spread: 13, desc: '근거리에서 강하다' },
    gun_twin:   { kind: 'gun', grade: 1, name: '쌍열 기관포', w: 14, cd: 3, heat: 8, dmg: 4, speed: 18, life: 60, pellets: 1, spread: 1.8, desc: '더 빠른 연사. 대가: 더 빨리 과열된다' },
    shot_heavy: { kind: 'shot', grade: 2, name: '중산탄포', w: 19, cd: 22, heat: 24, dmg: 5, speed: 14, life: 24, pellets: 7, spread: 15, desc: '탄 7발. 대가: 무겁고 열이 많다' },
    flame:      { kind: 'flame', grade: 2, name: '화염방사기', w: 15, cd: 1, heat: 3.2, dmg: 1.5, speed: 10, life: 15, pellets: 1, spread: 9, burn: { ticks: 40, dmg: 0.3 }, desc: '짧은 거리에 불을 뿜고, 맞은 적은 2초 동안 탄다. 대가: 금방 과열된다' },
    mortar:     { kind: 'mortar', grade: 2, name: '박격포', w: 18, cd: 36, heat: 22, dmg: 18, speed: 11, life: 0, pellets: 1, spread: 1, splash: 50, minR: 120, maxR: 700, desc: '장애물을 넘어 정한 거리에 떨어져 터진다. "포격 거리" 블록이 생긴다' },
    rail_mk2:   { kind: 'rail', grade: 3, name: '레일건 MK-II', w: 23, cd: 30, heat: 40, dmg: 30, speed: 44, life: 40, pellets: 1, spread: 0.25, desc: '피해 30. 대가: 무겁고 열이 많다' },
    laser:      { kind: 'laser', grade: 3, name: '레이저', w: 17, cd: 24, heat: 26, dmg: 8, speed: 60, life: 20, pellets: 1, spread: 0.2, charge: { max: 30, dmg: 0.75, heat: 0.4 }, desc: '충전할수록 강해진다(1.5초 충전 시 최대 30). 대가: 충전 중에는 이동 속도 절반' },
    missile:    { kind: 'missile', grade: 3, name: '유도 미사일', w: 18, cd: 40, heat: 26, dmg: 14, speed: 8, life: 90, pellets: 1, spread: 4, homing: 4, desc: '적을 따라간다. 대가: 느리다' },
    flame_dragon:   { kind: 'flame', grade: 4, name: '용의 숨결', w: 18, cd: 1, heat: 3.6, dmg: 1.8, speed: 11, life: 17, pellets: 1, spread: 10, burn: { ticks: 50, dmg: 0.4 }, desc: '더 멀리, 더 뜨겁게. 대가: 열이 더 많다' },
    laser_prism:    { kind: 'laser', grade: 4, name: '프리즘 레이저', w: 20, cd: 20, heat: 28, dmg: 10, speed: 64, life: 20, pellets: 1, spread: 0.15, charge: { max: 30, dmg: 0.95, heat: 0.45 }, desc: '1.5초 충전 시 최대 38. 대가: 무겁다' },
    missile_swarm:  { kind: 'missile', grade: 4, name: '군집 미사일', w: 22, cd: 48, heat: 30, dmg: 7, speed: 8, life: 95, pellets: 3, spread: 22, homing: 5, desc: '미사일 3발. 대가: 무겁고 재장전이 느리다' },
    mortar_cluster: { kind: 'mortar', grade: 4, name: '집속 박격포', w: 22, cd: 34, heat: 26, dmg: 22, speed: 12, life: 0, pellets: 1, spread: 1, splash: 72, minR: 120, maxR: 760, desc: '폭발 반경 72. 대가: 무겁다' },
  },
  module: {
    none:   { ...S, kind: 'none', name: '없음', w: 0, desc: '모듈 없음' },
    shield: { ...S, kind: 'shield', name: '방어막', w: 8, energy: 55, cd: 160, dur: 40, reduce: 0.7, desc: '2초 동안 받는 피해 70% 감소' },
    boost:  { ...S, kind: 'boost', name: '부스터', w: 6, energy: 40, cd: 100, dur: 20, mult: 2, desc: '1초 동안 이동 속도 2배' },
    boost_nitro:  { kind: 'boost', grade: 1, name: '니트로 부스터', w: 7, energy: 36, cd: 90, dur: 24, mult: 2.2, desc: '1.2초 동안 속도 2.2배' },
    shield_plus:  { kind: 'shield', grade: 2, name: '강화 방어막', w: 10, energy: 58, cd: 150, dur: 50, reduce: 0.78, desc: '2.5초 동안 피해 78% 감소. 대가: 무겁다' },
    repair:       { kind: 'repair', grade: 2, name: '수리 드론', w: 9, energy: 60, cd: 220, dur: 60, heal: 30, desc: '3초 동안 HP 30 회복. 대가: 에너지를 많이 쓴다' },
    overclock:    { kind: 'overclock', grade: 2, name: '오버클럭', w: 6, energy: 40, cd: 180, dur: 60, heatPerTick: 0.5, desc: '3초 동안 계산량 2배. 대가: 그동안 열이 오른다' },
    mines:        { kind: 'mine', grade: 2, name: '지뢰 투하기', w: 9, energy: 25, cd: 60, max: 3, dmg: 22, trigger: 26, arm: 20, desc: '지뢰를 3개까지 깔 수 있다' },
    teleport:     { kind: 'teleport', grade: 3, name: '텔레포터', w: 10, energy: 45, cd: 120, range: 200, desc: '정한 방향으로 순간이동(최대 200). 텔레포트 블록이 생긴다' },
    cloak:        { kind: 'cloak', grade: 3, name: '은신 장치', w: 9, energy: 50, cd: 200, dur: 60, reveal: 110, desc: '3초 동안 110보다 먼 적에게 안 보인다. 쏘면 풀린다' },
    emp:          { kind: 'emp', grade: 3, name: 'EMP', w: 11, energy: 70, cd: 240, radius: 240, jam: 40, desc: '240 안의 적 센서와 모듈을 2초 동안 마비시킨다' },
    teleport_q:   { kind: 'teleport', grade: 4, name: '양자 텔레포터', w: 12, energy: 40, cd: 80, range: 300, desc: '최대 300, 더 자주 순간이동. 대가: 무겁다' },
  },
};

// What a build adds to the block language: blocks and sensors with a
// "need" only appear (and only work) when the build has that feature.
export function features(parts) {
  const f = new Set();
  const k = (slot) => PARTS[slot][parts?.[slot]]?.kind;
  if (PARTS.mobility[parts?.mobility]?.strafe) f.add('strafe');
  if (k('mobility') === 'thruster') f.add('dash');
  if (k('cpu') === 'neural') f.add('neural');
  if (k('sensor') === 'radar') f.add('radar');
  if (k('sensor') === 'thermal') f.add('thermal');
  const w = k('weapon'); if (['laser', 'mortar', 'missile', 'flame'].includes(w)) f.add(w);
  const m = k('module');
  if (m && m !== 'none') { f.add('module'); f.add('mod:' + m); }
  return f;
}
export const kindOf = (slot, id) => PARTS[slot]?.[id]?.kind || id;
export const isStarter = (slot, id) => !!PARTS[slot]?.[id]?.starter;
export const partItemId = (slot, id) => `part:${slot}:${id}`;
export function priceOf(grade) { return GRADES[grade]?.price ?? 0; }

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
