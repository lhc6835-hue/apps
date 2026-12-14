// 무기 카탈로그와 뽑기 규칙. 서버(판정, 뽑기)와 화면(모델, 상점)이 같은 표를 써요.

export const RARITY = {
  COMMON: 0,
  RARE: 1,
  EPIC: 2,
  LEGEND: 3,
} as const;
export const RARITY_NAME = ['일반', '희귀', '영웅', '전설'];
/** 상점, 테두리, 뽑기 빛 색 */
export const RARITY_COLOR = ['#c6d2e3', '#4fb3ff', '#c06bff', '#ffc24a'];
/** 뽑기 확률 (합 = 1) */
export const RARITY_RATE = [0.6, 0.3, 0.085, 0.015];
/** 최대 강화를 넘긴 중복은 파편으로 돌려받아요 */
export const DUP_REFUND = [20, 50, 150, 500];

export const GACHA = {
  cost1: 100,
  cost10: 900,
  /** 이 횟수 안에 전설이 반드시 나와요 */
  pity: 80,
  maxLevel: 5,
  /** 강화 1단계마다 피해 +6% */
  levelBonus: 0.06,
};

export type Pool = 'ranged' | 'melee';

interface Base {
  id: string;
  name: string;
  rarity: number;
  desc: string;
  /** 시즌 한정이면 그 시즌 번호 */
  season?: number;
  /** 화면: 주 색 (선형 RGB, 1보다 크면 빛 번짐) */
  color: [number, number, number];
  /** 화면: 모델 모양 */
  model: string;
}

export interface RangedDef extends Base {
  pool: 'ranged';
  dmg: number;
  /** 한 번 쏘고 다음 발사까지 (버스트면 한 묶음 사이) */
  interval: number;
  /** 한 발에 나가는 탄 수 (산탄) */
  pellets: number;
  /** 탄 퍼짐 (라디안) */
  spread: number;
  range: number;
  critMul: number;
  /** 버스트 사격: 한 번 누르면 연속 발사 수와 간격 */
  burst?: number;
  burstGap?: number;
  /** 맞은 곳 주변 큐블릿도 터뜨려요 */
  splash?: number;
  /** 큐블릿을 꿰뚫어요 */
  pierce?: boolean;
  /** 화면: 탄 궤적 굵기 배율, 반동 배율, 효과음 */
  tracer: number;
  kick: number;
  sound: 'pulse' | 'heavy' | 'rail' | 'beam' | 'nova' | 'star';
}

export interface MeleeDef extends Base {
  pool: 'melee';
  /** 콤보 1, 2, 3타 피해 */
  dmg: [number, number, number];
  /** 휘두르는 간격 */
  interval: number;
  comboWindow: number;
  range: number;
  critMul: number;
  /** 3타째 주변 큐블릿 범위 피해 반경 */
  quake?: number;
  /** 화면: 칼날 길이 배율, 휘두르는 속도 배율 */
  length: number;
  speed: number;
  sound: 'blade' | 'heavy' | 'fast';
}

export type WeaponDef = RangedDef | MeleeDef;

// DPS 목표 (보스에 꾸준히 맞혔을 때): 원거리 일반 ~105, 희귀 ~125, 영웅 ~150, 전설 ~185
// 근접은 올라타야 해서 더 세요: 일반 ~165, 희귀 ~195, 영웅 ~230, 전설 ~280
export const RANGED: RangedDef[] = [
  {
    id: 'pulse', pool: 'ranged', name: '펄스 라이플', rarity: 0, model: 'rifle',
    desc: '빠르게 연사하는 기본 소총. 어디서나 무난해요.',
    dmg: 12, interval: 0.115, pellets: 1, spread: 0, range: 480, critMul: 3,
    color: [0.55, 0.85, 1.25], tracer: 1, kick: 1, sound: 'pulse',
  },
  {
    id: 'scatter', pool: 'ranged', name: '스캐터 캐논', rarity: 0, model: 'scatter',
    desc: '탄 8발을 흩뿌려요. 가까이 붙을수록 강해요. 큐블릿 처리에 좋아요.',
    dmg: 7, interval: 0.52, pellets: 8, spread: 0.05, range: 200, critMul: 2.5,
    color: [1.3, 0.75, 0.4], tracer: 0.7, kick: 2.4, sound: 'heavy',
  },
  {
    id: 'burst', pool: 'ranged', name: '트윈 버스트', rarity: 1, model: 'carbine',
    desc: '한 번에 3발씩 끊어 쏘는 카빈. 약점에 몰아 넣기 좋아요.',
    dmg: 17, interval: 0.4, pellets: 1, spread: 0.004, range: 520, critMul: 3, burst: 3, burstGap: 0.065,
    color: [0.45, 1.3, 0.85], tracer: 1.1, kick: 1.3, sound: 'pulse',
  },
  {
    id: 'rail', pool: 'ranged', name: '레일 랜스', rarity: 1, model: 'rail',
    desc: '느리지만 한 발이 무거운 저격총. 큐블릿을 꿰뚫고, 약점 배율이 ×4예요.',
    dmg: 95, interval: 0.75, pellets: 1, spread: 0, range: 760, critMul: 4, pierce: true,
    color: [0.5, 0.75, 1.6], tracer: 2.6, kick: 3.2, sound: 'rail',
  },
  {
    id: 'prism', pool: 'ranged', name: '프리즘 빔', rarity: 2, model: 'prism',
    desc: '끊기지 않는 빛줄기를 쏘아요. 조준만 유지하면 피해가 쌓여요.',
    dmg: 8, interval: 0.052, pellets: 1, spread: 0, range: 420, critMul: 3,
    color: [1.4, 0.55, 1.5], tracer: 1.4, kick: 0.25, sound: 'beam',
  },
  {
    id: 'nova', pool: 'ranged', name: '노바 런처', rarity: 2, model: 'launcher',
    desc: '맞은 곳이 폭발해서 주변 큐블릿까지 휩쓸어요.',
    dmg: 128, interval: 0.85, pellets: 1, spread: 0, range: 520, critMul: 2.5, splash: 14,
    color: [1.6, 0.6, 0.3], tracer: 2.2, kick: 3.6, sound: 'nova',
  },
  {
    id: 'star', pool: 'ranged', name: '스타폴', rarity: 3, model: 'star',
    desc: '별빛을 쏟아붓는 전설의 총. 빠르고, 세고, 큐블릿을 꿰뚫어요.',
    dmg: 22, interval: 0.12, pellets: 1, spread: 0.002, range: 600, critMul: 3.5, pierce: true,
    color: [1.7, 1.3, 0.55], tracer: 1.6, kick: 1.1, sound: 'star',
  },
];

export const MELEE: MeleeDef[] = [
  {
    id: 'blade', pool: 'melee', name: '에너지 블레이드', rarity: 0, model: 'blade',
    desc: '기본 광검. 세 번째 베기가 강해요.',
    dmg: [34, 34, 90], interval: 0.32, comboWindow: 0.9, range: 4.4, critMul: 2.5,
    color: [0.55, 0.85, 1.25], length: 1, speed: 1, sound: 'blade',
  },
  {
    id: 'twin', pool: 'melee', name: '쌍날 단검', rarity: 1, model: 'twin',
    desc: '짧지만 아주 빠른 쌍검. 약점을 정신없이 난도질해요.',
    dmg: [26, 26, 66], interval: 0.2, comboWindow: 0.7, range: 3.6, critMul: 2.8,
    color: [0.4, 1.4, 0.9], length: 0.55, speed: 1.6, sound: 'fast',
  },
  {
    id: 'hammer', pool: 'melee', name: '중력 해머', rarity: 1, model: 'hammer',
    desc: '느리고 무거운 망치. 세 번째 내려찍기가 주변 큐블릿까지 부숴요.',
    dmg: [90, 90, 240], interval: 0.72, comboWindow: 1.4, range: 5.2, critMul: 2.2, quake: 9,
    color: [1.3, 0.7, 0.35], length: 1.05, speed: 0.6, sound: 'heavy',
  },
  {
    id: 'spear', pool: 'melee', name: '이온 창', rarity: 2, model: 'spear',
    desc: '멀리 닿는 창. 큐브 위에서 넓게 찔러요.',
    dmg: [48, 48, 124], interval: 0.32, comboWindow: 0.9, range: 7.5, critMul: 2.5,
    color: [0.5, 1.0, 1.6], length: 1.6, speed: 1, sound: 'blade',
  },
  {
    id: 'scythe', pool: 'melee', name: '플라즈마 낫', rarity: 2, model: 'scythe',
    desc: '크게 휘두르는 낫. 앞의 큐블릿을 넓게 베어요.',
    dmg: [55, 55, 140], interval: 0.36, comboWindow: 1.0, range: 6.2, critMul: 2.5, quake: 6,
    color: [1.4, 0.45, 1.4], length: 1.35, speed: 0.9, sound: 'blade',
  },
  {
    id: 'gauntlet', pool: 'melee', name: '붕괴의 건틀릿', rarity: 3, model: 'gauntlet',
    desc: '전설의 주먹. 세 번째 일격이 큐브를 울리고 주변을 날려버려요.',
    dmg: [60, 60, 180], interval: 0.34, comboWindow: 0.95, range: 4.2, critMul: 3, quake: 12,
    color: [1.7, 1.25, 0.5], length: 0.5, speed: 1.1, sound: 'heavy',
  },
];

export const ALL_WEAPONS: WeaponDef[] = [...RANGED, ...MELEE];
const BY_ID = new Map<string, WeaponDef>(ALL_WEAPONS.map((w) => [w.id, w]));
export const DEFAULT_LOADOUT = { ranged: 'pulse', melee: 'blade' };

export function weaponById(id: string | null | undefined): WeaponDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
export function rangedDef(id: string | null | undefined): RangedDef {
  const w = weaponById(id);
  return w && w.pool === 'ranged' ? w : RANGED[0];
}
export function meleeDef(id: string | null | undefined): MeleeDef {
  const w = weaponById(id);
  return w && w.pool === 'melee' ? w : MELEE[0];
}

/** 강화 단계에 따른 피해 배율 */
export const levelMul = (level: number) => 1 + Math.max(0, Math.min(GACHA.maxLevel, level)) * GACHA.levelBonus;

/** 초당 최대 발사 수 (서버 연사 검사용) */
export function shotsPerSec(w: RangedDef) {
  return (w.burst ?? 1) / w.interval;
}

/** 원거리 한 발(탄 하나)의 피해 */
export function rangedDamage(w: RangedDef, level: number, crit: boolean) {
  return Math.round(w.dmg * levelMul(level) * (crit ? w.critMul : 1));
}
/** 근접 한 번의 피해 */
export function meleeDamage(w: MeleeDef, level: number, combo: number, crit: boolean) {
  return Math.round(w.dmg[combo % 3] * levelMul(level) * (crit ? w.critMul : 1));
}
/** 근접 콤보 단계: 서버와 화면이 같은 규칙 */
export function nextComboFor(w: MeleeDef, prevCombo: number, lastSwingAt: number, now: number) {
  return now - lastSwingAt < w.comboWindow ? (prevCombo + 1) % 3 : 0;
}

/** 이번 시즌 뽑기에 나오는 무기 (다른 시즌 한정은 빠져요) */
export function poolWeapons(pool: Pool, season: number): WeaponDef[] {
  return (pool === 'ranged' ? RANGED : MELEE).filter((w) => w.season === undefined || w.season === season);
}

// ─────────────────────────────────────────── 뽑기

export interface GachaState {
  /** 마지막 전설 이후 뽑은 횟수 */
  pity: number;
  /** 갖고 있는 무기 → 강화 단계 (0 = 막 얻음) */
  owned: Map<string, number>;
}

export interface GachaResult {
  id: string;
  rarity: number;
  /** 처음 얻은 무기 */
  isNew: boolean;
  /** 이번 결과 이후 강화 단계 */
  level: number;
  /** 최대 강화를 넘겨 돌려받은 파편 */
  refund: number;
  /** 천장으로 나온 전설 */
  byPity: boolean;
}

export function rollRarity(r: number): number {
  let acc = 0;
  for (let i = RARITY_RATE.length - 1; i >= 1; i--) {
    acc += RARITY_RATE[i];
    if (r < acc) return i;
  }
  return 0;
}

/**
 * 뽑기 한 번(1회 또는 10회). state를 바꿔요.
 * rng: [0,1) 난수. 서버는 crypto 난수를 넣어요.
 */
export function rollGacha(pool: Pool, count: 1 | 10, season: number, state: GachaState, rng: () => number): GachaResult[] {
  const list = poolWeapons(pool, season);
  const out: GachaResult[] = [];
  let gotRare = false;
  for (let n = 0; n < count; n++) {
    let rarity = rollRarity(rng());
    let byPity = false;
    if (state.pity + 1 >= GACHA.pity) {
      rarity = RARITY.LEGEND;
      byPity = true;
    } else if (count === 10 && n === count - 1 && !gotRare && rarity === RARITY.COMMON) {
      rarity = RARITY.RARE; // 10회 뽑기는 희귀 이상 1개 보장
    }
    let cands = list.filter((w) => w.rarity === rarity);
    // 그 등급 무기가 없으면 한 단계씩 낮춰요 (표가 바뀌어도 안전하게)
    while (!cands.length && rarity > 0) cands = list.filter((w) => w.rarity === --rarity);
    const w = cands[Math.min(cands.length - 1, Math.floor(rng() * cands.length))];
    if (rarity >= RARITY.RARE) gotRare = true;
    state.pity = rarity === RARITY.LEGEND ? 0 : state.pity + 1;

    const had = state.owned.get(w.id);
    let level = 0;
    let refund = 0;
    if (had === undefined) state.owned.set(w.id, 0);
    else if (had < GACHA.maxLevel) {
      level = had + 1;
      state.owned.set(w.id, level);
    } else {
      level = had;
      refund = DUP_REFUND[rarity];
    }
    out.push({ id: w.id, rarity, isNew: had === undefined, level, refund, byPity });
  }
  return out;
}

// ─────────────────────────────────────────── 파편 벌기 (목표: 1시간에 뽑기 7번쯤 = 약 700)
export const EARN = {
  /** 보스에 준 피해 이만큼마다 1 */
  perDamage: 330,
  minionKill: 3,
  /** 코어 노출 중에 피해를 넣으면 */
  coreBonus: 20,
  /** 폭주가 끝날 때 살아 있으면 */
  rageSurvive: 12,
  /** 작은 큐브에 마지막 일격을 넣어 떼어내면 */
  voxelBreak: 2,
  /** 페이즈 경계를 넘는 순간 경기장에 있으면 */
  phase: 30,
};
