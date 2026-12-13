// 플레이어 이동 물리. 서버(권위)와 클라이언트(예측)가 이 함수를 똑같이 돌려요.
// 같은 입력 → 같은 결과가 나와야 예측과 보정이 부드럽게 맞아떨어져요.
//
// 모드
//  0 WORLD   : 일반 지형 위. 좌표는 월드 기준
//  1 CUBE    : 보스 큐브 표면에 붙어 있음. 좌표/속도는 "큐브 로컬" 기준.
//              붙은 면이 곧 바닥이고, 가장자리를 넘어가면 옆면으로 넘어가요.
//  2 GRAPPLE : 갈고리에 끌려가는 중. 좌표는 월드 기준

import {
  ARENA_RADIUS,
  BTN,
  CUBE_HALF,
  DT,
  FACE_BOTTOM,
  FACE_N,
  FACE_TOP,
  PLAYER,
  faceAxis,
  faceOf,
} from './constants';
import { type BossAction, type Pose, bossPose, dirToLocal, dirToWorld, toLocal, toWorld } from './boss';
import { rayBoxes, rayCube, faceOfLocal } from './combat';
import {
  type V3,
  clampLen3,
  copy3,
  cross3,
  dot3,
  len3,
  madd3,
  norm3,
  rot90,
  scale3,
  sub3,
} from './math';
import { BOXES } from './map';

export const MODE = { WORLD: 0, CUBE: 1, GRAPPLE: 2 } as const;

export interface Phys {
  mode: number;
  face: number;
  p: V3;
  v: V3;
  ground: boolean;
  jumps: number;
  dashT: number;
  dashCd: number;
  gp: V3; // 갈고리 목표 (gk=0: 큐브 로컬, gk=1: 월드)
  gk: number;
  gT: number;
  gCd: number;
}

export interface InputCmd {
  seq: number;
  /** 이 입력이 적용되는 서버 시각 */
  t: number;
  /** 원하는 이동 방향 (현재 모드의 좌표계 기준, 길이 ≤ 1) */
  wish: V3;
  /** 바라보는 방향 (월드 기준 단위벡터) */
  look: V3;
  btn: number;
}

export interface StepEvents {
  jumped?: boolean;
  dashed?: boolean;
  landed?: number; // 착지 속도
  grappleFired?: boolean;
  grappleMiss?: boolean;
  attached?: boolean;
  detached?: boolean;
  crushed?: boolean;
}

export function newPhys(spawn: V3): Phys {
  return {
    mode: MODE.WORLD,
    face: FACE_TOP,
    p: copy3(spawn),
    v: [0, 0, 0],
    ground: true,
    jumps: 0,
    dashT: 0,
    dashCd: 0,
    gp: [0, 0, 0],
    gk: 0,
    gT: 0,
    gCd: 0,
  };
}

export function clonePhys(s: Phys): Phys {
  return { ...s, p: copy3(s.p), v: copy3(s.v), gp: copy3(s.gp) };
}

const H = CUBE_HALF;
const BODY_R = 0.9; // 큐브 충돌용 구 반지름 (몸 중심 기준)

/** 현재 눈 위치(월드) */
export function eyeWorld(s: Phys, pose: Pose): V3 {
  if (s.mode === MODE.CUBE) {
    return toWorld(pose, madd3(s.p, FACE_N[s.face], PLAYER.eye));
  }
  return [s.p[0], s.p[1] + PLAYER.eye, s.p[2]];
}

/** 발 위치(월드) */
export function feetWorld(s: Phys, pose: Pose): V3 {
  return s.mode === MODE.CUBE ? toWorld(pose, s.p) : copy3(s.p);
}

/** 현재 "위" 방향(월드) */
export function upWorld(s: Phys, pose: Pose): V3 {
  return s.mode === MODE.CUBE ? dirToWorld(pose, FACE_N[s.face]) : [0, 1, 0];
}

function approach(v: V3, target: V3, k: number): V3 {
  const f = Math.min(1, k * DT);
  return [v[0] + (target[0] - v[0]) * f, v[1] + (target[1] - v[1]) * f, v[2] + (target[2] - v[2]) * f];
}

export function step(s: Phys, inp: InputCmd, action: BossAction | null, ev: StepEvents = {}): void {
  const pose = bossPose(inp.t, action);
  if (s.dashCd > 0) s.dashCd = Math.max(0, s.dashCd - DT);
  if (s.gCd > 0) s.gCd = Math.max(0, s.gCd - DT);

  if (inp.btn & BTN.GRAPPLE && s.gCd <= 0 && s.mode !== MODE.GRAPPLE) {
    tryGrapple(s, inp, pose, ev);
  }

  if (s.mode === MODE.WORLD) stepWorld(s, inp, pose, ev);
  else if (s.mode === MODE.CUBE) stepCube(s, inp, pose, ev);
  else stepGrapple(s, inp, pose, ev);
}

// ─────────────────────────────────────────── 갈고리
function tryGrapple(s: Phys, inp: InputCmd, pose: Pose, ev: StepEvents) {
  const eye = eyeWorld(s, pose);
  const look = norm3(inp.look);
  const ch = rayCube(pose, eye, look, PLAYER.grappleRange);
  const bh = rayBoxes(eye, look, PLAYER.grappleRange);
  const useCube = ch && (!bh || ch.t <= bh.t);
  if (!useCube && !(bh && bh.point[1] > 0.5)) {
    s.gCd = 0.25;
    ev.grappleMiss = true;
    return;
  }
  // 큐브 위에 있었다면 먼저 월드로 빠져나와요
  if (s.mode === MODE.CUBE) detach(s, pose, 0);
  if (useCube) {
    s.gp = ch!.local;
    s.gk = 0;
  } else {
    s.gp = bh!.point;
    s.gk = 1;
  }
  s.mode = MODE.GRAPPLE;
  s.gT = 0;
  s.gCd = PLAYER.grappleCd;
  s.ground = false;
  ev.grappleFired = true;
}

function stepGrapple(s: Phys, inp: InputCmd, pose: Pose, ev: StepEvents) {
  s.gT += DT;
  const target = s.gk === 0 ? toWorld(pose, s.gp) : s.gp;
  const center: V3 = [s.p[0], s.p[1] + 0.9, s.p[2]];
  const to = sub3(target, center);
  const dist = len3(to);
  const dir = scale3(to, 1 / Math.max(dist, 1e-6));

  if (inp.btn & BTN.JUMP) {
    // 갈고리 끊고 점프
    s.mode = MODE.WORLD;
    s.v = madd3(scale3(s.v, 0.6), [0, 1, 0], PLAYER.jumpV * 0.7);
    s.jumps = 1;
    ev.jumped = true;
    return;
  }

  if (dist < 1.9 || s.gT > PLAYER.grappleMaxTime) {
    if (s.gk === 0 && s.gT <= PLAYER.grappleMaxTime) {
      // 큐브 표면에 착지 → 그 면이 바닥이 돼요
      const face = faceOfLocal(s.gp);
      const a = faceAxis(face);
      const lp = copy3(s.gp);
      lp[a] = FACE_N[face][a] * H;
      for (let i = 0; i < 3; i++) if (i !== a) lp[i] = Math.max(-H + 0.5, Math.min(H - 0.5, lp[i]));
      s.mode = MODE.CUBE;
      s.face = face;
      s.p = lp;
      s.v = [0, 0, 0];
      s.ground = true;
      s.jumps = 0;
      ev.attached = true;
    } else {
      s.mode = MODE.WORLD;
      s.v = s.gk === 1 ? madd3(scale3(dir, 10), [0, 1, 0], 9) : scale3(s.v, 0.4);
      s.jumps = 1;
    }
    return;
  }

  const speed = PLAYER.grappleSpeed * Math.min(1, 0.45 + s.gT * 3);
  s.v = scale3(dir, speed);
  s.p = madd3(s.p, s.v, DT);
  if (s.p[1] < 0) s.p[1] = 0;
  collideWorldStatic(s, null);
}

// ─────────────────────────────────────────── 월드 모드
function stepWorld(s: Phys, inp: InputCmd, pose: Pose, ev: StepEvents) {
  const wasGround = s.ground;
  const prevY = s.p[1];
  let wish: V3 = clampLen3([inp.wish[0], 0, inp.wish[2]], 1);

  if (inp.btn & BTN.DASH && s.dashCd <= 0) {
    let d = norm3(wish);
    if (len3(d) < 0.1) d = norm3([inp.look[0], 0, inp.look[2]]);
    s.v = [d[0] * PLAYER.dashSpeed, Math.max(0, s.v[1]), d[2] * PLAYER.dashSpeed];
    s.dashT = PLAYER.dashTime;
    s.dashCd = PLAYER.dashCd;
    ev.dashed = true;
  }

  if (s.dashT > 0) {
    s.dashT -= DT;
  } else {
    const hv: V3 = [s.v[0], 0, s.v[2]];
    const target = scale3(wish, PLAYER.speed);
    let nv: V3;
    if (s.ground) nv = approach(hv, target, PLAYER.groundAccel);
    else if (len3(wish) > 0.05) nv = approach(hv, target, PLAYER.airAccel);
    else nv = hv;
    s.v[0] = nv[0];
    s.v[2] = nv[2];
  }

  if (inp.btn & BTN.JUMP) {
    if (s.ground || s.jumps < PLAYER.maxJumps) {
      s.v[1] = PLAYER.jumpV;
      s.jumps = s.ground ? 1 : s.jumps + 1;
      s.ground = false;
      ev.jumped = true;
    }
  }

  if (s.dashT <= 0) s.v[1] = Math.max(-PLAYER.maxFall, s.v[1] - PLAYER.gravity * DT);
  const fallSpeed = -s.v[1];
  s.p = madd3(s.p, s.v, DT);
  s.ground = false;

  collideWorldStatic(s, prevY);
  collideCube(s, pose, ev);

  if (s.mode === MODE.WORLD) {
    if (s.ground) {
      s.jumps = 0;
      if (!wasGround && fallSpeed > 4) ev.landed = fallSpeed;
    } else if (wasGround) {
      s.jumps = Math.max(s.jumps, 1);
    }
  }
}

function collideWorldStatic(s: Phys, prevY: number | null) {
  const R = PLAYER.radius;
  // 바닥
  if (s.p[1] <= 0) {
    s.p[1] = 0;
    if (s.v[1] < 0) s.v[1] = 0;
    s.ground = true;
  }
  // 상자 (기둥/계단/엄폐물)
  for (const b of BOXES) {
    const feet = s.p[1];
    if (feet >= b.max[1] + 0.001 || feet + PLAYER.height <= b.min[1]) continue;
    const cx = Math.max(b.min[0], Math.min(b.max[0], s.p[0]));
    const cz = Math.max(b.min[2], Math.min(b.max[2], s.p[2]));
    const dx = s.p[0] - cx;
    const dz = s.p[2] - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= R * R) continue;
    const top = b.max[1];
    const cameFromAbove = prevY !== null && prevY >= top - 0.05;
    if ((cameFromAbove || top - feet <= 0.45) && s.v[1] <= 0.5) {
      // 위에 올라섬 (낮은 턱은 자동으로 올라감)
      s.p[1] = top;
      if (s.v[1] < 0) s.v[1] = 0;
      s.ground = true;
      continue;
    }
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      s.p[0] += nx * (R - d);
      s.p[2] += nz * (R - d);
      const vn = s.v[0] * nx + s.v[2] * nz;
      if (vn < 0) {
        s.v[0] -= nx * vn;
        s.v[2] -= nz * vn;
      }
    } else {
      // 중심이 상자 안: 가장 가까운 옆면으로 밀어냄
      const pens = [
        [s.p[0] - b.min[0] + R, -1, 0],
        [b.max[0] - s.p[0] + R, 1, 0],
        [s.p[2] - b.min[2] + R, 0, -1],
        [b.max[2] - s.p[2] + R, 0, 1],
      ];
      pens.sort((a, c) => a[0] - c[0]);
      const [pen, nx, nz] = pens[0];
      s.p[0] += nx * pen;
      s.p[2] += nz * pen;
    }
  }
  // 경기장 경계
  const r = Math.hypot(s.p[0], s.p[2]);
  const maxR = ARENA_RADIUS - R;
  if (r > maxR) {
    const nx = s.p[0] / r;
    const nz = s.p[2] / r;
    s.p[0] = nx * maxR;
    s.p[2] = nz * maxR;
    const vn = s.v[0] * nx + s.v[2] * nz;
    if (vn > 0) {
      s.v[0] -= nx * vn;
      s.v[2] -= nz * vn;
    }
  }
}

function collideCube(s: Phys, pose: Pose, ev: StepEvents) {
  const center: V3 = [s.p[0], s.p[1] + 0.9, s.p[2]];
  const lc = toLocal(pose, center);
  const cl: V3 = [
    Math.max(-H, Math.min(H, lc[0])),
    Math.max(-H, Math.min(H, lc[1])),
    Math.max(-H, Math.min(H, lc[2])),
  ];
  const d = sub3(lc, cl);
  const dist = len3(d);
  if (dist >= BODY_R) return;

  let n: V3;
  if (dist > 1e-6) {
    n = scale3(d, 1 / dist);
    const push = BODY_R - dist;
    lc[0] += n[0] * push;
    lc[1] += n[1] * push;
    lc[2] += n[2] * push;
  } else {
    // 큐브가 플레이어를 덮침 (내려찍기 등) → 옆으로 튕겨냄
    const ax = H - Math.abs(lc[0]);
    const az = H - Math.abs(lc[2]);
    const ay = lc[1] > 0 ? H - lc[1] : Infinity;
    if (ay < ax && ay < az) {
      n = [0, 1, 0];
      lc[1] = H + BODY_R;
    } else if (ax < az) {
      n = [Math.sign(lc[0]) || 1, 0, 0];
      lc[0] = n[0] * (H + BODY_R);
    } else {
      n = [0, 0, Math.sign(lc[2]) || 1];
      lc[2] = n[2] * (H + BODY_R);
    }
    if (n[1] === 0) ev.crushed = true;
  }

  const wc = toWorld(pose, lc);
  s.p = [wc[0], wc[1] - 0.9, wc[2]];
  if (s.p[1] < 0) s.p[1] = 0;
  const nw = dirToWorld(pose, n);
  const vn = dot3(s.v, nw);
  if (vn < 0) s.v = madd3(s.v, nw, -vn);

  // 윗면에 내려앉으면 큐브에 올라탐
  if (n[1] > 0.7 && s.v[1] <= 0.5 && Math.abs(lc[0]) < H && Math.abs(lc[2]) < H) {
    s.mode = MODE.CUBE;
    s.face = FACE_TOP;
    s.p = [lc[0], H, lc[2]];
    const lv = dirToLocal(pose, s.v);
    lv[1] = 0;
    s.v = lv;
    s.ground = true;
    s.jumps = 0;
    ev.attached = true;
  }
}

// ─────────────────────────────────────────── 큐브 모드 (로컬 좌표)
function stepCube(s: Phys, inp: InputCmd, pose: Pose, ev: StepEvents) {
  const n = FACE_N[s.face];
  const wasGround = s.ground;
  let wish = inp.wish;
  wish = clampLen3(madd3(wish, n, -dot3(wish, n)), 1);

  let vn = dot3(s.v, n);
  let vt = madd3(s.v, n, -vn);

  if (inp.btn & BTN.DASH && s.dashCd <= 0) {
    let d = norm3(wish);
    if (len3(d) < 0.1) {
      const ll = dirToLocal(pose, inp.look);
      d = norm3(madd3(ll, n, -dot3(ll, n)));
    }
    vt = scale3(d, PLAYER.dashSpeed);
    vn = Math.max(0, vn);
    s.dashT = PLAYER.dashTime;
    s.dashCd = PLAYER.dashCd;
    ev.dashed = true;
  }

  if (s.dashT > 0) s.dashT -= DT;
  else if (s.ground) vt = approach(vt, scale3(wish, PLAYER.speed), PLAYER.groundAccel);
  else if (len3(wish) > 0.05) vt = approach(vt, scale3(wish, PLAYER.speed), PLAYER.airAccel);

  if (inp.btn & BTN.JUMP && (s.ground || s.jumps < PLAYER.maxJumps)) {
    vn = PLAYER.jumpV;
    s.jumps = s.ground ? 1 : s.jumps + 1;
    s.ground = false;
    ev.jumped = true;
  }
  if (s.dashT <= 0) vn -= PLAYER.gravity * DT;
  const fallSpeed = -vn;

  s.v = madd3(vt, n, vn);
  s.p = madd3(s.p, s.v, DT);

  let hgt = dot3(s.p, n) - H;
  if (hgt <= 0) {
    s.p = madd3(s.p, n, -hgt);
    hgt = 0;
    const vnn = dot3(s.v, n);
    if (vnn < 0) s.v = madd3(s.v, n, -vnn);
    if (!wasGround && fallSpeed > 4) ev.landed = fallSpeed;
    s.ground = true;
    s.jumps = 0;
  } else {
    if (wasGround) s.jumps = Math.max(s.jumps, 1);
    s.ground = false;
  }

  // 가장자리 넘기
  const a = faceAxis(s.face);
  for (let k = 0; k < 3; k++) {
    if (k === a) continue;
    const pk = s.p[k];
    if (Math.abs(pk) <= H) continue;
    if (hgt < 0.8) {
      const m: V3 = [0, 0, 0];
      m[k] = Math.sign(pk);
      const axis = norm3(cross3(n, m));
      const edge = madd3(scale3(n, H), m, H);
      s.p = madd3(edge, rot90(axis, sub3(s.p, edge)), 1);
      s.v = rot90(axis, s.v);
      s.face = faceOf(k, m[k]);
      break; // 한 틱에 한 번만
    } else {
      detach(s, pose, 0);
      ev.detached = true;
      return;
    }
  }

  if (inp.btn & BTN.RELEASE || hgt > 10) {
    detach(s, pose, 5);
    ev.detached = true;
    return;
  }

  // 아랫면에 매달려 있는데 큐브가 땅에 내려앉으면 깔려요
  if (s.face === FACE_BOTTOM && pose.pos[1] - H < 2.3) {
    detach(s, pose, 0);
    const r = Math.hypot(s.p[0], s.p[2]) || 1;
    const out: V3 = [(s.p[0] / r) * (H + 1.5), 0, (s.p[2] / r) * (H + 1.5)];
    s.p = out;
    s.v = [(s.p[0] / r) * 14, 6, (s.p[2] / r) * 14];
    ev.crushed = true;
    ev.detached = true;
  }
}

function detach(s: Phys, pose: Pose, push: number) {
  const n = FACE_N[s.face];
  const wp = toWorld(pose, s.p);
  const wv = dirToWorld(pose, madd3(s.v, n, push));
  s.mode = MODE.WORLD;
  s.p = wp;
  s.v = wv;
  s.ground = false;
  s.jumps = Math.max(s.jumps, 1);
  if (s.p[1] < 0) s.p[1] = 0;
}
