// 보스 페이즈: 전 세계 체력이 줄어들수록 보스가 4단계로 거세져요.
// 서버와 화면이 같은 표를 써요. 페이즈는 체력 비율만으로 정해지니 따로 저장하지 않아요.

import { ACTION } from './boss';

export interface PhaseDef {
  /** 1~4 */
  n: number;
  name: string;
  /** 이 페이즈가 시작되는 남은 체력 비율 (이하) */
  at: number;
  /** 패턴 사이 쉬는 시간 배율 (작을수록 몰아쳐요) */
  gapMul: number;
  /** 보스가 주는 피해 배율 */
  dmgMul: number;
  /** 폭주 간격 배율 */
  rageMul: number;
  /** 타일 폭격 개수 / 큐블릿 수 추가 */
  rainExtra: number;
  swarmExtra: number;
  /** 다른 패턴과 동시에 하나 더 나올 확률 */
  double: number;
  /** 이 페이즈부터 새로 나오는 패턴 */
  unlock: number[];
  /** 전환 때 보여줄 설명 */
  desc: string;
  /** 큐브 틈과 경기장 빛 색 (선형 RGB) */
  color: [number, number, number];
}

export const PHASES: PhaseDef[] = [
  { n: 1, name: '정적', at: 1, gapMul: 1, dmgMul: 1, rageMul: 1, rainExtra: 0, swarmExtra: 0, double: 0, unlock: [], desc: '', color: [0.55, 0.85, 1.0] },
  {
    n: 2, name: '공명', at: 0.75, gapMul: 0.85, dmgMul: 1.1, rageMul: 0.9, rainExtra: 3, swarmExtra: 1, double: 0, unlock: [ACTION.GRID],
    desc: '새 패턴 「격자 폭발」: 바닥 칸이 번갈아 폭발해요. 빛나는 칸에서 벗어나세요',
    color: [0.66, 0.5, 1.0],
  },
  {
    n: 3, name: '붕괴', at: 0.5, gapMul: 0.72, dmgMul: 1.2, rageMul: 0.8, rainExtra: 5, swarmExtra: 2, double: 0.15, unlock: [ACTION.PULSE],
    desc: '새 패턴 「삼중 파동」: 충격파가 세 번 연달아 퍼져요. 박자에 맞춰 점프',
    color: [1.0, 0.62, 0.24],
  },
  {
    n: 4, name: '특이점', at: 0.25, gapMul: 0.6, dmgMul: 1.3, rageMul: 0.65, rainExtra: 7, swarmExtra: 3, double: 0.4, unlock: [],
    desc: '패턴이 둘씩 겹쳐서 나와요. 마지막까지 버텨내세요',
    color: [1.0, 0.3, 0.52],
  },
];

/** 남은 체력으로 페이즈 (1~4). 체력을 아직 모르면 1 */
export function phaseOf(hp: number, maxHp: number): number {
  if (!(maxHp > 1)) return 1;
  const r = hp / maxHp;
  let n = 1;
  for (const p of PHASES) if (r <= p.at) n = p.n;
  return n;
}

export const phaseDef = (n: number): PhaseDef => PHASES[Math.max(1, Math.min(PHASES.length, n)) - 1];

/** 그 페이즈에서 쓸 수 있는 새 패턴인지 */
export function patternUnlocked(kind: number, phase: number): boolean {
  for (const p of PHASES) if (p.unlock.includes(kind)) return phase >= p.n;
  return true;
}
