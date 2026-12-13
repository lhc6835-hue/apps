// 보스 큐브의 움직임은 "서버 시각"만 알면 누구나 같은 자세를 계산할 수 있어요.
// 그래서 서버는 패턴 이름과 시작 시각만 보내고, 실제 움직임은 각 클라이언트가 계산해요.

import { BOSS_HOVER_Y, BOSS_SCALE, CUBE_HALF } from './constants';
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

export const ACTION = { IDLE: 0, SLAM: 1, BEAM: 2 } as const;

export interface BossAction {
  id: number;
  kind: number;
  start: number; // 서버 시각
  target: number; // BEAM: 대상 플레이어 id
  dir: V3 | null; // BEAM: 고정된 발사 방향 (lock 이후)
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

export const actionDuration = (a: BossAction) =>
  a.kind === ACTION.SLAM ? SLAM_TOTAL : a.kind === ACTION.BEAM ? BEAM_TOTAL : 0;

export function activeAction(list: readonly BossAction[], t: number): BossAction | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i];
    if (t >= a.start && t < a.start + actionDuration(a)) return a;
  }
  return null;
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

  if (a && a.kind === ACTION.SLAM) {
    const el = t - a.start;
    const ground = CUBE_HALF + 0.05;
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
  } else if (a && a.kind === ACTION.BEAM && a.dir) {
    const el = t - a.start - BEAM.track - BEAM.lock;
    if (el > 0 && el < BEAM.fire + 0.4) {
      const k = Math.exp(-el * 6) * 0.5 * BOSS_SCALE;
      recoil = [-a.dir[0] * k, -a.dir[1] * k, -a.dir[2] * k];
    }
  }

  const yaw = (t * 0.05) % (Math.PI * 2);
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
