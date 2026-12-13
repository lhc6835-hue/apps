import { type Pose, dirToLocal, toLocal } from './boss';
import type { V3 } from './math';
import { BOXES } from './map';
import { type Body, rayVox } from './body';

export interface RayHit {
  t: number;
  /** 축 번호 (0,1,2) 와 부호 */
  axis: number;
  sign: number;
  point: V3;
}

/** 광선-AABB 교차 (slab). 시작점이 상자 안이면 null */
export function rayAABB(o: V3, d: V3, min: V3, max: V3, maxT: number): RayHit | null {
  let tmin = 0;
  let tmax = maxT;
  let axis = -1;
  let sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < min[i] || o[i] > max[i]) return null;
      continue;
    }
    const inv = 1 / d[i];
    let t1 = (min[i] - o[i]) * inv;
    let t2 = (max[i] - o[i]) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = i;
      sign = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (axis < 0) return null;
  return { t: tmin, axis, sign, point: [o[0] + d[0] * tmin, o[1] + d[1] * tmin, o[2] + d[2] * tmin] };
}

export interface CubeHit {
  t: number;
  local: V3;
  /** 맞은 면 (바깥 법선, 큐브 로컬) */
  face: number;
  /** 맞은 작은 큐브 번호 */
  idx: number;
}

/** 월드 광선 → 보스 몸에서 처음 맞는 작은 큐브 */
export function rayCube(pose: Pose, body: Body, o: V3, d: V3, maxT: number): CubeHit | null {
  const h = rayVox(body, toLocal(pose, o), dirToLocal(pose, d), maxT);
  return h ? { t: h.t, local: h.local, face: h.face, idx: h.idx } : null;
}

export function rayBoxes(o: V3, d: V3, maxT: number): RayHit | null {
  let best: RayHit | null = null;
  for (const b of BOXES) {
    const h = rayAABB(o, d, b.min, b.max, best ? best.t : maxT);
    if (h && (!best || h.t < best.t)) best = h;
  }
  // 바닥
  if (d[1] < -1e-6) {
    const t = -o[1] / d[1];
    if (t > 0 && t < (best ? best.t : maxT)) {
      best = { t, axis: 1, sign: 1, point: [o[0] + d[0] * t, 0, o[2] + d[2] * t] };
    }
  }
  return best;
}

/** 약점 큐브 번호 (-1 = 없음) */
export const isWeak = (weak: number, idx: number) => weak >= 0 && weak === idx;
