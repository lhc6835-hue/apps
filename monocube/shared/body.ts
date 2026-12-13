// 보스의 몸 = 작은 큐브(복셀) 24x24x24개.
// 서버와 클라이언트가 똑같은 구조를 들고 있어서, 광선 판정과 표면 걷기 물리를 둘 다 같은 코드로 계산해요.
//
// 상태
//  0 DEAD  : 체력이 다 닳아 떨어져 나감 (시즌이 바뀔 때까지 빈칸)
//  1 SOLID : 붙어 있음
//  2 AWAY  : 큐블릿이 되어 잠깐 몸에서 떨어져 나가 있음 (경기장마다 따로)

import { CUBE_HALF, TILE, TILE_N, faceOf } from './constants';
import type { V3 } from './math';

export const VN = TILE_N;
export const VS = TILE;
export const VCOUNT = VN * VN * VN;
export const VSTATE = { DEAD: 0, SOLID: 1, AWAY: 2 } as const;

const H = CUBE_HALF;

export const vIdx = (i: number, j: number, k: number) => i + VN * (j + VN * k);
export function vCoords(idx: number): [number, number, number] {
  const i = idx % VN;
  const j = Math.floor(idx / VN) % VN;
  const k = Math.floor(idx / (VN * VN));
  return [i, j, k];
}
/** 칸 중심 (큐브 로컬) */
export function vCenter(idx: number): V3 {
  const [i, j, k] = vCoords(idx);
  return [(i + 0.5) * VS - H, (j + 0.5) * VS - H, (k + 0.5) * VS - H];
}
/** 로컬 좌표 한 성분 → 칸 번호 (범위 밖일 수 있음) */
export const cellOf = (x: number) => Math.floor((x + H) / VS);
/** 칸 번호 → 그 칸의 아래쪽 경계 좌표 */
export const cellLo = (c: number) => c * VS - H;

/** 겉에서 몇 번째 껍질인지 (0 = 맨 바깥) */
export function vLayer(idx: number): number {
  const [i, j, k] = vCoords(idx);
  return Math.min(i, j, k, VN - 1 - i, VN - 1 - j, VN - 1 - k);
}

// ── 체력 나누기: 겉은 약하고 속으로 갈수록 단단해요
const LAYER_W = (l: number) => 1 + l * 0.22;
let WSUM = 0;
for (let n = 0; n < VCOUNT; n++) WSUM += LAYER_W(vLayer(n));
/** 이 큐브 하나의 최대 체력 (보스 전체 체력 maxHp 기준) */
export const voxelMaxHp = (idx: number, maxHp: number) => (maxHp * LAYER_W(vLayer(idx))) / WSUM;
export const layerMaxHp = (layer: number, maxHp: number) => (maxHp * LAYER_W(layer)) / WSUM;

const NB: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export class Body {
  st = new Uint8Array(VCOUNT).fill(VSTATE.SOLID);
  /** 바뀔 때마다 1씩 올라가요 (그리기 쪽에서 다시 만들지 판단) */
  version = 0;
  solidCount = VCOUNT;

  reset() {
    this.st.fill(VSTATE.SOLID);
    this.solidCount = VCOUNT;
    this.version++;
  }

  set(idx: number, s: number) {
    const was = this.st[idx];
    if (was === s) return;
    if (was === VSTATE.SOLID) this.solidCount--;
    if (s === VSTATE.SOLID) this.solidCount++;
    this.st[idx] = s;
    this.version++;
  }

  solid(i: number, j: number, k: number): boolean {
    if (i < 0 || j < 0 || k < 0 || i >= VN || j >= VN || k >= VN) return false;
    return this.st[i + VN * (j + VN * k)] === VSTATE.SOLID;
  }

  isSolid(idx: number) {
    return this.st[idx] === VSTATE.SOLID;
  }

  /** 6방향 중 비어 있는 쪽 (비트 = 면 번호) */
  openMask(idx: number): number {
    const [i, j, k] = vCoords(idx);
    let m = 0;
    for (let f = 0; f < 6; f++) {
      const d = NB[f];
      if (!this.solid(i + d[0], j + d[1], k + d[2])) m |= 1 << f;
    }
    return m;
  }

  /** 로컬 AABB가 붙어 있는 큐브와 겹치는지 */
  overlaps(min: V3, max: V3): boolean {
    const i0 = Math.max(0, cellOf(min[0])), i1 = Math.min(VN - 1, cellOf(max[0] - 1e-7));
    const j0 = Math.max(0, cellOf(min[1])), j1 = Math.min(VN - 1, cellOf(max[1] - 1e-7));
    const k0 = Math.max(0, cellOf(min[2])), k1 = Math.min(VN - 1, cellOf(max[2] - 1e-7));
    for (let k = k0; k <= k1; k++)
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) if (this.st[i + VN * (j + VN * k)] === VSTATE.SOLID) return true;
    return false;
  }

  /** 내려찍기 때 땅에 닿는 가장 낮은 면 (로컬 y). 다 부서졌으면 -H */
  lowestY(): number {
    for (let j = 0; j < VN; j++)
      for (let k = 0; k < VN; k++) for (let i = 0; i < VN; i++) if (this.st[i + VN * (j + VN * k)] === VSTATE.SOLID) return cellLo(j);
    return -H;
  }

  /** 면 f 쪽에서 들여다봤을 때 (u,v) 줄의 가장 바깥 큐브. 없으면 -1 */
  outermost(f: number, u: number, v: number): number {
    const a = f >> 1;
    const sg = f & 1 ? -1 : 1;
    const ua = (a + 1) % 3;
    const va = (a + 2) % 3;
    const c: [number, number, number] = [0, 0, 0];
    c[ua] = u;
    c[va] = v;
    for (let s = 0; s < VN; s++) {
      c[a] = sg > 0 ? VN - 1 - s : s;
      if (this.solid(c[0], c[1], c[2])) return vIdx(c[0], c[1], c[2]);
    }
    return -1;
  }

  // ── 네트워크용: 큐브마다 1바이트 (0 = 없음, 1~255 = 체력 비율)
  static packHp(st: Uint8Array, hpFrac: (idx: number) => number): Uint8Array {
    const out = new Uint8Array(VCOUNT);
    for (let n = 0; n < VCOUNT; n++) out[n] = st[n] === VSTATE.DEAD ? 0 : Math.max(1, Math.min(255, Math.ceil(hpFrac(n) * 255)));
    return out;
  }
}

export interface VoxHit {
  t: number;
  idx: number;
  /** 맞은 면 (바깥쪽 법선) */
  face: number;
  local: V3;
}

/**
 * 로컬 광선 → 처음 맞는 큐브 (DDA로 칸을 하나씩 건너가요)
 * 시작점이 큐브 덩어리 밖이면 먼저 바깥 상자에 들어오는 지점부터 시작해요.
 */
export function rayVox(body: Body, o: V3, d: V3, maxT: number): VoxHit | null {
  let t0 = 0;
  let t1 = maxT;
  let face = -1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < -H || o[a] > H) return null;
      continue;
    }
    const inv = 1 / d[a];
    let ta = (-H - o[a]) * inv;
    let tb = (H - o[a]) * inv;
    let f = faceOf(a, -1);
    if (ta > tb) {
      const x = ta;
      ta = tb;
      tb = x;
      f = faceOf(a, 1);
    }
    if (ta > t0) {
      t0 = ta;
      face = f;
    }
    if (tb < t1) t1 = tb;
    if (t0 > t1) return null;
  }
  const p: V3 = [o[0] + d[0] * t0, o[1] + d[1] * t0, o[2] + d[2] * t0];
  const c: [number, number, number] = [0, 0, 0];
  const step: [number, number, number] = [0, 0, 0];
  const tMax: [number, number, number] = [Infinity, Infinity, Infinity];
  const tDelta: [number, number, number] = [Infinity, Infinity, Infinity];
  for (let a = 0; a < 3; a++) {
    // 경계에 정확히 걸친 경우 진행 방향 쪽 칸으로
    let ci = cellOf(p[a] + (d[a] > 0 ? 1e-6 : d[a] < 0 ? -1e-6 : 0));
    ci = Math.max(0, Math.min(VN - 1, ci));
    c[a] = ci;
    if (d[a] > 1e-12) {
      step[a] = 1;
      tMax[a] = t0 + (cellLo(ci + 1) - p[a]) / d[a];
      tDelta[a] = VS / d[a];
    } else if (d[a] < -1e-12) {
      step[a] = -1;
      tMax[a] = t0 + (cellLo(ci) - p[a]) / d[a];
      tDelta[a] = -VS / d[a];
    }
  }
  let t = t0;
  if (face < 0) {
    // 큐브 덩어리 안에서 쏨: 가장 많이 향하는 반대 방향을 맞은 면으로
    let a = 0;
    for (let k = 1; k < 3; k++) if (Math.abs(d[k]) > Math.abs(d[a])) a = k;
    face = faceOf(a, -Math.sign(d[a]) || 1);
  }
  for (let guard = 0; guard < VN * 3 + 3; guard++) {
    if (body.solid(c[0], c[1], c[2])) {
      return { t, idx: vIdx(c[0], c[1], c[2]), face, local: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] };
    }
    let a = 0;
    if (tMax[1] < tMax[a]) a = 1;
    if (tMax[2] < tMax[a]) a = 2;
    t = tMax[a];
    if (t > t1) return null;
    c[a] += step[a];
    if (c[a] < 0 || c[a] >= VN) return null;
    tMax[a] += tDelta[a];
    face = faceOf(a, -step[a]);
  }
  return null;
}

// ── 네트워크 인코딩 (base64)
export function toB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s: string): Uint8Array {
  const b = atob(s);
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}
