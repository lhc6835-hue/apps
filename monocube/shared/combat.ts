import { CUBE_HALF, TILE, TILE_N, faceOf, faceUV, WEAPONS } from './constants';
import { type Pose, dirToLocal, toLocal } from './boss';
import type { V3 } from './math';
import { BOXES } from './map';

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
  face: number;
  i: number;
  j: number;
}

const H = CUBE_HALF;
export function rayCube(pose: Pose, o: V3, d: V3, maxT: number): CubeHit | null {
  const lo = toLocal(pose, o);
  const ld = dirToLocal(pose, d);
  const h = rayAABB(lo, ld, [-H, -H, -H], [H, H, H], maxT);
  if (!h) return null;
  const face = faceOf(h.axis, h.sign);
  const [i, j] = tileIndex(face, h.point);
  return { t: h.t, local: h.point, face, i, j };
}

export function tileIndex(face: number, local: V3): [number, number] {
  const [u, v] = faceUV(face);
  const i = Math.min(TILE_N - 1, Math.max(0, Math.floor((local[u] + H) / TILE)));
  const j = Math.min(TILE_N - 1, Math.max(0, Math.floor((local[v] + H) / TILE)));
  return [i, j];
}

/** 큐브 표면 위 점이 어느 면인지 (가장 큰 성분) */
export function faceOfLocal(p: V3): number {
  const ax = Math.abs(p[0]);
  const ay = Math.abs(p[1]);
  const az = Math.abs(p[2]);
  if (ax >= ay && ax >= az) return faceOf(0, p[0]);
  if (ay >= az) return faceOf(1, p[1]);
  return faceOf(2, p[2]);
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

export interface WeakTile {
  face: number;
  i: number;
  j: number;
}
export const isWeak = (w: WeakTile | null, face: number, i: number, j: number) =>
  !!w && w.face === face && w.i === i && w.j === j;

export function rifleDamage(crit: boolean) {
  return Math.round(WEAPONS.rifle.damage * (crit ? WEAPONS.rifle.critMul : 1));
}
export function bladeDamage(combo: number, crit: boolean) {
  return Math.round(WEAPONS.blade.damage[combo % 3] * (crit ? WEAPONS.blade.critMul : 1));
}

/** 근접 콤보 단계 계산: 서버와 클라이언트가 같은 규칙으로 계산 */
export function nextCombo(prevCombo: number, lastSwingAt: number, now: number) {
  return now - lastSwingAt < WEAPONS.blade.comboWindow ? (prevCombo + 1) % 3 : 0;
}
