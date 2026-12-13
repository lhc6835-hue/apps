import { type Pose, dirToLocal, toLocal } from './boss';
import type { V3 } from './math';
import { BOXES } from './map';
import { type Body, VN, VS, cellOf, rayVox, vCenter, vIdx } from './body';
import { CUBE_HALF, FACE_N } from './constants';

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
export function rayCube(pose: Pose, body: Body, o: V3, d: V3, maxT: number, openFace = -1): CubeHit | null {
  const lo = toLocal(pose, o);
  const ld = dirToLocal(pose, d);
  if (openFace >= 0) {
    const c = coreRay(body, lo, ld, maxT, openFace);
    if (c) return c;
  }
  const h = rayVox(body, lo, ld, maxT);
  return h ? { t: h.t, local: h.local, face: h.face, idx: h.idx } : null;
}

/**
 * 코어 노출 중: 열린 면의 네모 안으로 들어간 공격은 무조건 코어 피해로 쳐요.
 * 화면에서는 겉 큐브가 꽃잎처럼 벌어져 있어서, 구멍 벽에 맞든 안쪽에 맞든 "열린 면을 맞힌 것"으로 봐요.
 * 맞는 큐브는 광선이 처음 닿는 큐브, 없으면(뚫린 굴) 그 자리에서 안쪽으로 처음 만나는 큐브예요.
 */
function coreRay(body: Body, o: V3, d: V3, maxT: number, face: number): CubeHit | null {
  const n = FACE_N[face];
  const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  const on = o[0] * n[0] + o[1] * n[1] + o[2] * n[2];
  // 그 면 쪽에서 안으로 들어가는 광선만 (면 위에 서서 발밑을 때리거나, 구멍 속에서 더 파고드는 것도 포함)
  if (dn > -1e-4 || on < -CUBE_HALF) return null;
  const t0 = Math.max(0, (CUBE_HALF - on) / dn);
  if (t0 > maxT) return null;
  const p: V3 = [o[0] + d[0] * t0, o[1] + d[1] * t0, o[2] + d[2] * t0];
  const ax = face >> 1;
  const margin = VS * 0.35;
  for (let i = 0; i < 3; i++) if (i !== ax && Math.abs(p[i]) > CUBE_HALF + margin) return null;
  // 1) 광선이 처음 닿는 큐브 (구멍 안쪽 벽이나 바닥)
  const back: V3 = [p[0] - d[0] * 0.01, p[1] - d[1] * 0.01, p[2] - d[2] * 0.01];
  const h = rayVox(body, back, d, Math.min(maxT - t0, CUBE_HALF * 2.2) + 0.01);
  if (h) return { t: t0 + h.t, local: h.local, face, idx: h.idx };
  // 2) 아무것도 없이 뚫고 지나가면: 들어간 자리에서 안쪽으로 파고들며 처음 만나는 큐브
  const c = [cellOf(p[0]), cellOf(p[1]), cellOf(p[2])].map((v) => Math.max(0, Math.min(VN - 1, v)));
  const step = n[ax] > 0 ? -1 : 1;
  c[ax] = n[ax] > 0 ? VN - 1 : 0;
  for (let k = 0; k < VN; k++, c[ax] += step) {
    if (body.solid(c[0], c[1], c[2])) {
      const idx = vIdx(c[0], c[1], c[2]);
      return { t: t0, local: vCenter(idx), face, idx };
    }
  }
  return null;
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
