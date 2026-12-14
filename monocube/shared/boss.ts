// 보스 큐브의 움직임은 "서버 시각"만 알면 누구나 같은 자세를 계산할 수 있어요.
// 그래서 서버는 패턴 이름과 시작 시각만 보내고, 실제 움직임은 각 클라이언트가 계산해요.

import { ARENA_RADIUS, BOSS_HOVER_Y, BOSS_SCALE, CUBE_HALF } from './constants';
import {
  type Q4,
  type V3,
  clamp,
  easeInOut,
  easeOut,
  lerp,
  qAxisAngle,
  qConj,
  qMul,
  qRot,
  add3,
  sub3,
} from './math';

export const ACTION = {
  IDLE: 0,
  SLAM: 1, // 내려찍기 + 충격파 (땅)
  BEAM: 2, // 조준 광선 (땅, 한 명)
  RAIN: 3, // 타일 폭격: 붉은 원에 타일이 떨어짐 (땅)
  SWEEP: 4, // 회전 레이저: 바닥을 도는 레이저 줄넘기 (땅)
  SURGE: 5, // 표면 전류: 큐브 표면을 훑는 전류 띠 (올라탄 사람)
  SWARM: 6, // 큐블릿 소환: 쫓아와서 자폭하는 작은 큐브들
  CORE: 7, // 코어 노출: 한 면이 열리고 그 면 피해 ×4
  RAGE: 8, // 폭주: 붉어지며 패턴이 겹쳐서 빠르게
  GRID: 9, // 격자 폭발: 바닥 칸이 체스판처럼 번갈아 폭발 (땅, 페이즈 2부터)
  PULSE: 10, // 삼중 파동: 충격파 세 번 연달아 (땅, 페이즈 3부터)
  PHASE: 11, // 페이즈 전환: 떠올라 돌며 색이 바뀌어요 (연출)
} as const;

/** 큐브 자세(위치/회전)를 바꾸는 패턴. 동시에 하나만 진행돼요 */
export const POSE_KINDS: readonly number[] = [ACTION.SLAM, ACTION.BEAM, ACTION.CORE, ACTION.PHASE];

export interface BossAction {
  id: number;
  kind: number;
  start: number; // 서버 시각
  target: number; // BEAM: 대상 플레이어 id
  dir: V3 | null; // BEAM: 고정된 발사 방향 (lock 이후)
  /** 패턴별 추가 정보 (SLAM: [중심~가장 낮은 면 거리], RAIN: [x,z,지연]..., SWEEP: [시작각, 방향], SURGE: [축,부호,축,부호], SWARM: [큐브 번호...], CORE: [면]) */
  data?: number[];
}

// 거대한 질량이라 천천히 떠올랐다가, 떨어질 땐 순식간에
export const SLAM = {
  rise: 2.4, // 떠오르며 힘 모으기
  drop: 0.42, // 떨어지기
  rest: 2.6, // 바닥에 박혀 있는 시간 (근접 공격 기회)
  recover: 2.6,
  peakY: BOSS_HOVER_Y + 45,
  waveSpeed: 110,
  waveLife: 1.9,
  waveWidth: 3.5,
};
export const slamImpactAt = (a: BossAction) => a.start + SLAM.rise + SLAM.drop;
export const SLAM_TOTAL = SLAM.rise + SLAM.drop + SLAM.rest + SLAM.recover;

export const BEAM = {
  track: 1.7, // 조준 (대상을 따라감)
  lock: 0.38, // 방향 고정, 번쩍
  fire: 0.5, // 발사
  radius: 2.5,
};
export const BEAM_TOTAL = BEAM.track + BEAM.lock + BEAM.fire;

// ── 타일 폭격: 지연 시간마다 하나씩, 경고 원이 뜨고 tele초 뒤 떨어져요
export const RAIN = { tele: 1.7, radius: 8, count: 14, spread: 2.4 };
export interface RainImpact {
  x: number;
  z: number;
  /** 경고가 뜨는 시각 (= 타일이 큐브에서 날아오르는 시각) */
  warnAt: number;
  /** 떨어지는 시각 */
  at: number;
}
export function rainImpacts(a: BossAction): RainImpact[] {
  const d = a.data ?? [];
  const out: RainImpact[] = [];
  for (let i = 0; i + 2 < d.length; i += 3) {
    const warnAt = a.start + d[i + 2];
    out.push({ x: d[i], z: d[i + 1], warnAt, at: warnAt + RAIN.tele });
  }
  return out;
}
const rainDuration = (a: BossAction) => {
  const d = a.data ?? [];
  let m = 0;
  for (let i = 2; i < d.length; i += 3) m = Math.max(m, d[i]);
  return m + RAIN.tele + 0.8;
};

// ── 회전 레이저: 큐브 아래에서 바닥을 따라 뻗은 팔 3개가 돌아요. 점프로 넘어요
export const SWEEP = { tele: 1.8, active: 8.5, arms: 3, omega: 0.55, length: ARENA_RADIUS + 20, height: 1.0, halfWidth: 0.8 };
export const SWEEP_TOTAL = SWEEP.tele + SWEEP.active + 0.5;
/** 팔 0번의 각도 (나머지는 120°씩). 발사 전엔 시작각 그대로 */
export function sweepAngle(a: BossAction, t: number): number {
  const d = a.data ?? [0, 1];
  const el = Math.max(0, Math.min(SWEEP.active, t - a.start - SWEEP.tele));
  return d[0] + d[1] * SWEEP.omega * el;
}
/** 0: 예고 중, 1: 발사 중, -1: 끝 */
export function sweepPhase(a: BossAction, t: number): number {
  const el = t - a.start;
  if (el < 0 || el > SWEEP.tele + SWEEP.active) return -1;
  return el < SWEEP.tele ? 0 : 1;
}

// ── 표면 전류: 큐브 표면을 한쪽 끝에서 반대쪽 끝까지 훑는 띠 2개 (올라탄 사람용)
export const SURGE = { tele: 1.0, gap: 2.4, sweep: 3.8, halfWidth: 3.2, height: 1.1 };
export const SURGE_TOTAL = SURGE.tele + SURGE.gap + SURGE.sweep + 0.3;
export interface SurgeBand {
  /** 몇 번째 띠인지 (0, 1) */
  idx: number;
  axis: number;
  pos: number;
  /** 0~1: 띠가 지나가는 중 */
  live: boolean;
}
export function surgeBands(a: BossAction, t: number): SurgeBand[] {
  const d = a.data ?? [0, 1, 2, -1];
  const out: SurgeBand[] = [];
  for (let b = 0; b < 2; b++) {
    const t0 = a.start + SURGE.tele + b * SURGE.gap;
    const k = (t - t0) / SURGE.sweep;
    if (k < 0 || k > 1) continue;
    const ext = CUBE_HALF + SURGE.halfWidth + 1;
    out.push({ idx: b, axis: d[b * 2], pos: d[b * 2 + 1] * (-ext + 2 * ext * k), live: true });
  }
  return out;
}

// ── 큐블릿 소환
// 보스가 표면에서 큐블릿을 새로 만들어 내보내요 (몸은 그대로).
// 잡아도 보스 체력은 안 깎이고 파편만 받아요. 못 잡으면 자폭하거나 시간이 다 되면 사라져요.
export const SWARM = { tele: 1.4, total: 2.2 };
export const MINION = { hp: 90, speed: 19, radius: 2.0, explodeRange: 3.6, blast: 6, dmg: 18, life: 28, max: 24 };

// ── 코어 노출: 한 면이 열리고 큐브가 조금 내려와요
export const CORE = { open: 1.4, hold: 11, close: 1.4, drop: 22, mul: 4 };
export const CORE_TOTAL = CORE.open + CORE.hold + CORE.close;
/** 열린 정도 0~1 */
export function coreOpen(a: BossAction, t: number): number {
  const el = t - a.start;
  if (el < 0 || el > CORE_TOTAL) return 0;
  if (el < CORE.open) return easeInOut(el / CORE.open);
  if (el < CORE.open + CORE.hold) return 1;
  return 1 - easeInOut((el - CORE.open - CORE.hold) / CORE.close);
}

// ── 격자 폭발: 바닥을 체스판처럼 나눠서 한쪽 색 칸이 경고 후 폭발, 이어서 반대쪽 칸
// data: [격자 x 기준, z 기준, 먼저 터지는 쪽(0/1)]
export const GRID = { cell: 36, tele: 1.9, gap: 0.35, height: 4, boom: 0.5 };
export const GRID_TOTAL = GRID.tele * 2 + GRID.gap + GRID.boom + 0.3;
/** n번째(0, 1) 폭발: 경고 시작 시각과 터지는 시각 */
export function gridWave(a: BossAction, n: number): { warnAt: number; at: number } {
  const warnAt = a.start + n * (GRID.tele + GRID.gap);
  return { warnAt, at: warnAt + GRID.tele };
}
/** 그 자리가 n번째 폭발에서 터지는 칸인지 */
export function gridLit(a: BossAction, n: number, x: number, z: number): boolean {
  const d = a.data ?? [0, 0, 0];
  const cx = Math.floor((x - d[0]) / GRID.cell);
  const cz = Math.floor((z - d[1]) / GRID.cell);
  return ((cx + cz) & 1) === ((d[2] ^ n) & 1);
}

// ── 삼중 파동: 큐브 아래에서 충격파 고리가 박자 맞춰 세 번 퍼져요. 점프로 넘어요
export const PULSE = { tele: 1.5, rings: 3, gap: 0.85, speed: 82, life: 3.8, width: 3.2 };
export const PULSE_TOTAL = PULSE.tele + (PULSE.rings - 1) * PULSE.gap + PULSE.life;
export const pulseRingAt = (a: BossAction, i: number) => a.start + PULSE.tele + i * PULSE.gap;

// ── 페이즈 전환: 크게 떠올라 한 바퀴 돌며 색이 바뀌고, 빛이 터져요 (피해 없음)
export const PHASE_FX = { rise: 1.6, burst: 2.6, total: 5.2, lift: 30 };

// ── 폭주
export const RAGE = { total: 30, ramp: 1.5 };
/** 첫 폭주까지(초), 그 다음부터 폭주 사이 간격(초, +0~60 무작위) */
export const ARENA_PATTERN = { firstRage: 75, rageEvery: 140 };
export function rageAmount(list: readonly BossAction[], t: number): number {
  let m = 0;
  for (const a of list) {
    if (a.kind !== ACTION.RAGE) continue;
    const el = t - a.start;
    if (el < 0 || el > RAGE.total) continue;
    m = Math.max(m, Math.min(1, el / RAGE.ramp, (RAGE.total - el) / RAGE.ramp));
  }
  return m;
}

export function actionDuration(a: BossAction): number {
  switch (a.kind) {
    case ACTION.SLAM:
      return SLAM_TOTAL;
    case ACTION.BEAM:
      return BEAM_TOTAL;
    case ACTION.RAIN:
      return rainDuration(a);
    case ACTION.SWEEP:
      return SWEEP_TOTAL;
    case ACTION.SURGE:
      return SURGE_TOTAL;
    case ACTION.SWARM:
      return SWARM.total;
    case ACTION.CORE:
      return CORE_TOTAL;
    case ACTION.RAGE:
      return RAGE.total;
    case ACTION.GRID:
      return GRID_TOTAL;
    case ACTION.PULSE:
      return PULSE_TOTAL;
    case ACTION.PHASE:
      return PHASE_FX.total;
    default:
      return 0;
  }
}

/** 큐브 자세를 정하는 패턴 (내려찍기/광선/코어 노출) 중 지금 진행 중인 것 */
export function activeAction(list: readonly BossAction[], t: number): BossAction | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i];
    if (POSE_KINDS.includes(a.kind) && t >= a.start && t < a.start + actionDuration(a)) return a;
  }
  return null;
}

/** 지금 진행 중인 패턴 전부 */
export function runningActions(list: readonly BossAction[], t: number, kind?: number): BossAction[] {
  return list.filter((a) => (kind === undefined || a.kind === kind) && t >= a.start && t < a.start + actionDuration(a));
}

export interface Pose {
  pos: V3;
  rot: Q4;
  /** 연출용: 0~1, 내려찍기 힘 모으는 정도 */
  charge: number;
}

const baseY = (t: number) => BOSS_HOVER_Y + Math.sin(t * 0.5) * 0.5 * BOSS_SCALE;

export function bossPose(t: number, a: BossAction | null): Pose {
  let y = baseY(t);
  let tiltAmt = 1;
  let charge = 0;
  let shake = 0;
  let recoil: V3 | null = null;
  let spin = 0;

  if (a && a.kind === ACTION.SLAM) {
    const el = t - a.start;
    // 아랫부분이 부서져 나갔으면 그만큼 더 내려와서 땅에 닿아요
    const ground = (a.data?.[0] ?? CUBE_HALF) + 0.05;
    if (el < SLAM.rise) {
      const k = easeInOut(el / SLAM.rise);
      y = lerp(baseY(t), SLAM.peakY, k);
      tiltAmt = 1 - k;
      charge = k;
      shake = k * 0.02;
    } else if (el < SLAM.rise + SLAM.drop) {
      const k = (el - SLAM.rise) / SLAM.drop;
      y = lerp(SLAM.peakY, ground, k * k);
      tiltAmt = 0;
      charge = 1;
    } else if (el < SLAM.rise + SLAM.drop + SLAM.rest) {
      y = ground;
      tiltAmt = 0;
    } else {
      const k = easeOut(clamp((el - SLAM.rise - SLAM.drop - SLAM.rest) / SLAM.recover, 0, 1));
      y = lerp(ground, baseY(t), k);
      tiltAmt = k;
    }
  } else if (a && a.kind === ACTION.PHASE) {
    // 떠올라서 → 한 바퀴 반 돌며 떨다가 → 빛이 터지면 천천히 내려와요
    const el = t - a.start;
    const up = el < PHASE_FX.rise ? easeInOut(el / PHASE_FX.rise) : el < PHASE_FX.burst ? 1 : 1 - easeInOut(clamp((el - PHASE_FX.burst) / (PHASE_FX.total - PHASE_FX.burst), 0, 1));
    y = baseY(t) + PHASE_FX.lift * up;
    tiltAmt = 1 - up;
    shake = el < PHASE_FX.burst ? up * 0.03 : 0;
    charge = el < PHASE_FX.burst ? up : 0;
    spin = easeInOut(clamp(el / PHASE_FX.burst, 0, 1)) * Math.PI * 1.5;
  } else if (a && a.kind === ACTION.CORE) {
    const k = coreOpen(a, t);
    y = baseY(t) - CORE.drop * k;
    tiltAmt = 1 - k;
  } else if (a && a.kind === ACTION.BEAM && a.dir) {
    const el = t - a.start - BEAM.track - BEAM.lock;
    if (el > 0 && el < BEAM.fire + 0.4) {
      const k = Math.exp(-el * 6) * 0.5 * BOSS_SCALE;
      recoil = [-a.dir[0] * k, -a.dir[1] * k, -a.dir[2] * k];
    }
  }

  const yaw = (t * 0.05 + spin) % (Math.PI * 2);
  const tx = Math.sin(t * 0.37) * 0.02 * tiltAmt + Math.sin(t * 43) * shake * 0.4;
  const tz = Math.sin(t * 0.29 + 1) * 0.02 * tiltAmt + Math.cos(t * 39) * shake * 0.4;
  const rot = qMul(qMul(qAxisAngle([0, 1, 0], yaw), qAxisAngle([1, 0, 0], tx)), qAxisAngle([0, 0, 1], tz));
  let pos: V3 = [0, y, 0];
  if (recoil) pos = add3(pos, recoil);
  return { pos, rot, charge };
}

export const toLocal = (pose: Pose, w: V3): V3 => qRot(qConj(pose.rot), sub3(w, pose.pos));
export const toWorld = (pose: Pose, l: V3): V3 => add3(qRot(pose.rot, l), pose.pos);
export const dirToLocal = (pose: Pose, d: V3): V3 => qRot(qConj(pose.rot), d);
export const dirToWorld = (pose: Pose, d: V3): V3 => qRot(pose.rot, d);
