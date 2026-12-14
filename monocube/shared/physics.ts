// 플레이어 이동 물리. 서버(권위)와 클라이언트(예측)가 이 함수를 똑같이 돌려요.
// 같은 입력 → 같은 결과가 나와야 예측과 보정이 부드럽게 맞아떨어져요.
//
// 모드
//  0 WORLD   : 일반 지형 위. 좌표는 월드 기준
//  1 CUBE    : 보스 몸(작은 큐브 덩어리) 표면에 붙어 있음. 좌표/속도는 "큐브 로컬" 기준.
//              face 방향이 곧 "위"예요. 가장자리를 넘어가면 옆면으로 돌아 내려가고,
//              구멍에 빠지면 떨어지고, 벽으로 걸어 들어가면 그 벽을 타고 올라가요.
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
  faceSign,
} from './constants';
import { type BossAction, type Pose, bossPose, dirToLocal, dirToWorld, toLocal, toWorld } from './boss';
import { rayBoxes, rayCube } from './combat';
import { type Body, VN, VS, cellLo, cellOf } from './body';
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

/**
 * 큐블릿 갈고리 일격
 * meet: 둘 사이 어디서 만날지 (0 = 내 자리, 1 = 큐블릿 자리)
 * reach: 이만큼 가까워지면 베어요 / arrive: 만날 때 남는 속도
 */
export const MOB_HOOK = { meet: 0.6, reach: 3.2, arrive: 34, radius: 2.4, splash: 7 };

export interface Phys {
  mode: number;
  face: number;
  p: V3;
  v: V3;
  ground: boolean;
  jumps: number;
  dashT: number;
  dashCd: number;
  gp: V3; // 갈고리 목표 (gk=0: 큐브 로컬, gk=1: 월드, gk=2: 큐블릿과 만날 자리(월드))
  /** 갈고리가 걸린 것: 0 큐브, 1 기둥·발판, 2 큐블릿 */
  gk: number;
  /** 갈고리 단계: 0 없음, 1 갈고리가 날아가는 중(몸은 그대로), 2 걸려서 끌려가는 중 */
  gs: number;
  /** 갈고리가 꽂히기까지 남은 거리(m). 쏠 때 정해져서, 서버와 화면이 같은 틱에 꽂혀요 */
  gd: number;
  /** 갈고리가 꽂힌 면 (큐브에 붙을 때 이 면이 바닥이 돼요) */
  gf: number;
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
  /** 갈고리를 큐블릿에 걸 때: 클라이언트가 본 큐블릿 id와 위치 (서버가 확인해요) */
  mob?: { id: number; p: V3 };
}

export interface StepEvents {
  jumped?: boolean;
  dashed?: boolean;
  landed?: number; // 착지 속도
  grappleFired?: boolean;
  grappleMiss?: boolean;
  /** 갈고리가 꽂혀서 당기기 시작함 */
  latched?: boolean;
  /** 갈고리가 꽂히기 전에 목표가 사라져서 빗나감 */
  hookLost?: boolean;
  /** 당겨지다가 점프로 줄을 끊음 */
  released?: boolean;
  attached?: boolean;
  detached?: boolean;
  crushed?: boolean;
  /** 벽을 타거나 모서리를 돌아서 "위"가 바뀜 */
  turned?: boolean;
  /** 큐블릿과 만나는 순간: 갈고리 일격 */
  struck?: boolean;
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
    gs: 0,
    gd: 0,
    gf: FACE_TOP,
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

export function step(s: Phys, inp: InputCmd, action: BossAction | null, body: Body, ev: StepEvents = {}): void {
  const pose = bossPose(inp.t, action);
  if (s.dashCd > 0) s.dashCd = Math.max(0, s.dashCd - DT);
  if (s.gCd > 0) s.gCd = Math.max(0, s.gCd - DT);

  if (inp.btn & BTN.GRAPPLE && s.gCd <= 0 && s.gs === 0) {
    tryGrapple(s, inp, pose, body, ev);
  }
  if (s.gs === 1) flyHook(s, pose, body, ev);

  if (s.mode === MODE.WORLD) stepWorld(s, inp, pose, body, ev);
  else if (s.mode === MODE.CUBE) stepCube(s, inp, pose, body, ev);
  else stepGrapple(s, inp, pose, body, ev, action);
}

// ─────────────────────────────────────────── 갈고리
// 1) 발사: 갈고리만 먼저 날아가요. 몸은 하던 대로 움직여요 (큐브 위면 큐브 위에 그대로).
// 2) 꽂힘: 갈고리가 닿는 순간 줄이 팽팽해지며 몸이 "확" 당겨져요.
// 3) 당기기: 줄 방향으로 점점 가속, 옆으로 남은 속도는 서서히 줄어 살짝 휘어지는 궤적이 돼요.
//    이동키로 옆으로 조금 흔들 수 있어요.
// 4) 도착 직전: 일정하게 감속해서, 부딪히듯 착 붙어요.

/** 갈고리 목표 (월드) */
export function hookTarget(s: Phys, pose: Pose): V3 {
  return s.gk === 0 ? toWorld(pose, s.gp) : copy3(s.gp);
}

/** 줄이 시작되는 곳 (가슴 높이, 월드) */
export function ropeAnchor(s: Phys, pose: Pose): V3 {
  if (s.mode === MODE.CUBE) return toWorld(pose, madd3(s.p, FACE_N[s.face], 1.2));
  return [s.p[0], s.p[1] + 1.2, s.p[2]];
}

function tryGrapple(s: Phys, inp: InputCmd, pose: Pose, body: Body, ev: StepEvents) {
  const eye = eyeWorld(s, pose);
  const look = norm3(inp.look);
  const ch = rayCube(pose, body, eye, look, PLAYER.grappleRange);
  const bh = rayBoxes(eye, look, PLAYER.grappleRange);
  // 큐블릿: 클라이언트가 조준한 것을 그대로 믿되, 그 앞을 큐브나 기둥이 막고 있으면 안 돼요
  if (inp.mob) {
    const mt = len3(sub3(inp.mob.p, eye));
    const blocked = (ch && ch.t < mt - MOB_HOOK.radius) || (bh && bh.t < mt - MOB_HOOK.radius);
    if (mt <= PLAYER.grappleRange && !blocked) {
      s.gp = [inp.mob.p[0], inp.mob.p[1], inp.mob.p[2]];
      s.gk = 2;
      s.gf = FACE_TOP;
      s.gs = 1;
      s.gd = len3(sub3(s.gp, ropeAnchor(s, pose)));
      s.gT = 0;
      s.gCd = PLAYER.grappleCd;
      ev.grappleFired = true;
      return;
    }
  }
  const useCube = ch && (!bh || ch.t <= bh.t);
  if (!useCube && !(bh && bh.point[1] > 0.5)) {
    s.gCd = 0.35;
    ev.grappleMiss = true;
    return;
  }
  if (useCube) {
    s.gp = ch!.local;
    s.gk = 0;
    s.gf = ch!.face;
  } else {
    s.gp = bh!.point;
    s.gk = 1;
  }
  s.gs = 1;
  s.gd = len3(sub3(hookTarget(s, pose), ropeAnchor(s, pose)));
  s.gT = 0;
  s.gCd = PLAYER.grappleCd;
  ev.grappleFired = true;
}

/** 꽂힐 자리의 작은 큐브가 아직 붙어 있나요? */
function hookHolds(s: Phys, body: Body): boolean {
  if (s.gk !== 0) return true;
  const n = FACE_N[s.gf];
  const c: V3 = madd3(s.gp, n, -VS * 0.5);
  const i = cellOf(c[0]);
  const j = cellOf(c[1]);
  const k = cellOf(c[2]);
  return body.solid(i, j, k);
}

function flyHook(s: Phys, pose: Pose, body: Body, ev: StepEvents) {
  s.gd -= PLAYER.hookSpeed * DT;
  if (s.gd > 0) return;
  if (!hookHolds(s, body)) {
    // 날아가는 사이 그 큐브가 부서졌어요
    s.gs = 0;
    s.gCd = Math.min(s.gCd, 0.35);
    ev.hookLost = true;
    return;
  }
  // 꽂힘 → 끌려가기 시작
  if (s.mode === MODE.CUBE) detach(s, pose, 0);
  s.mode = MODE.GRAPPLE;
  s.gs = 2;
  s.gT = 0;
  s.ground = false;
  const center: V3 = [s.p[0], s.p[1] + 0.9, s.p[2]];
  if (s.gk === 2) {
    // 큐블릿: 서로 끌려와 가운데보다 조금 큐블릿 쪽에서 만나요 (서버가 큐블릿을 이 자리로 당겨와요)
    const m = madd3(center, sub3(s.gp, center), MOB_HOOK.meet);
    s.gp = [m[0], Math.max(1.4, m[1]), m[2]];
  }
  const dir = norm3(sub3(hookTarget(s, pose), center));
  // 줄이 팽팽해지며 확 잡아채요. 원래 속도는 반쯤 남겨서 휘어지는 궤적이 생겨요
  s.v = madd3(scale3(s.v, 0.5), dir, PLAYER.hookYank);
  ev.latched = true;
}

function endHook(s: Phys) {
  s.gs = 0;
  s.gd = 0;
}

function stepGrapple(s: Phys, inp: InputCmd, pose: Pose, body: Body, ev: StepEvents, action: BossAction | null) {
  s.gT += DT;
  const target = hookTarget(s, pose);
  // 큐브가 움직이면 꽂힌 자리도 같이 움직여요. 그 속도를 빼고(자리 기준으로) 당겨야
  // 큐브가 돌거나 내려찍는 중에도 곧게 다가가고, 면을 뚫고 들어가지 않아요.
  const vt: V3 = s.gk === 0 ? clampLen3(scale3(sub3(target, hookTarget(s, bossPose(inp.t - DT, action))), 1 / DT), 120) : [0, 0, 0];
  const center: V3 = [s.p[0], s.p[1] + 0.9, s.p[2]];
  const to = sub3(target, center);
  const dist = len3(to);
  const dir = scale3(to, 1 / Math.max(dist, 1e-6));

  if (inp.btn & BTN.JUMP) {
    // 줄을 끊고 그 기세 그대로 날아가요 (새총처럼)
    s.mode = MODE.WORLD;
    s.v = madd3(scale3(s.v, 0.85), [0, 1, 0], PLAYER.jumpV * 0.6);
    s.jumps = 1;
    endHook(s);
    ev.jumped = true;
    ev.released = true;
    return;
  }

  // 큐브에 꽂혔는데 그 자리가 부서지면 줄이 풀려요
  if (s.gk === 0 && !hookHolds(s, body)) {
    s.mode = MODE.WORLD;
    s.jumps = 1;
    endHook(s);
    ev.hookLost = true;
    return;
  }

  const vrel = sub3(s.v, vt);
  const vr0 = dot3(vrel, dir);
  if (s.gk === 2 && (dist < MOB_HOOK.reach || s.gT > PLAYER.grappleMaxTime)) {
    // 만나는 순간 베고, 그 기세로 살짝 떠올라 지나쳐요
    s.mode = MODE.WORLD;
    s.v = madd3(scale3(dir, Math.min(10, Math.max(4, vr0 * 0.12))), [0, 1, 0], 8);
    s.jumps = 1;
    endHook(s);
    if (s.gT <= PLAYER.grappleMaxTime) ev.struck = true;
    return;
  }
  if (dist < 1.9 || s.gT > PLAYER.grappleMaxTime) {
    if (s.gk === 0 && s.gT <= PLAYER.grappleMaxTime) {
      // 큐브 표면에 착지 → 맞은 면이 바닥이 돼요
      const face = s.gf;
      const a = faceAxis(face);
      const lp = copy3(s.gp);
      for (let i = 0; i < 3; i++) if (i !== a) lp[i] = Math.max(-H + 0.5, Math.min(H - 0.5, lp[i]));
      s.mode = MODE.CUBE;
      s.face = face;
      s.p = lp;
      // 벽에 바짝 붙은 자리면 살짝 안쪽으로
      unstick(s, body);
      s.v = [0, 0, 0];
      s.ground = true;
      s.jumps = 0;
      ev.attached = true;
      ev.landed = Math.max(0, vr0);
    } else {
      // 기둥·발판: 가장자리를 짚고 넘어가듯 위로 튀어 올라요
      s.mode = MODE.WORLD;
      s.v = s.gk === 1 ? madd3(scale3(dir, Math.min(14, Math.max(8, vr0))), [0, 1, 0], 10) : scale3(s.v, 0.4);
      s.jumps = 1;
    }
    endHook(s);
    return;
  }

  // 줄 방향 속도: 점점 빨라지다가, 도착 직전에는 일정하게 감속 (v² = v₁² + 2·a·d)
  let vr = Math.min(PLAYER.grappleSpeed, vr0 + PLAYER.hookPull * DT * (vr0 < 0 ? 2 : 1));
  const arrive = s.gk === 2 ? MOB_HOOK.arrive : PLAYER.hookArrive;
  const vStop = Math.sqrt(arrive ** 2 + 2 * PLAYER.hookBrake * Math.max(0, dist - (s.gk === 2 ? MOB_HOOK.reach : 1.9)));
  vr = Math.min(vr, vStop);

  // 옆 방향 속도: 중력에 살짝 처지고, 이동키로 흔들고, 가까워질수록 빨리 사라져요
  let vp = madd3(vrel, dir, -vr0);
  const g: V3 = [0, -PLAYER.gravity * 0.4, 0];
  vp = madd3(vp, madd3(g, dir, -dot3(g, dir)), DT);
  const w: V3 = [inp.wish[0], 0, inp.wish[2]];
  vp = madd3(vp, madd3(w, dir, -dot3(w, dir)), PLAYER.hookSteer * DT);
  vp = scale3(vp, Math.exp(-(1.6 + 45 / Math.max(dist, 3)) * DT));

  s.v = madd3(madd3(vp, dir, vr), vt, 1);
  s.p = madd3(s.p, s.v, DT);
  if (s.gk === 0) keepInFront(s, pose);
  if (s.p[1] < 0) s.p[1] = 0;
  collideWorldStatic(s, null);
}

/** 꽂힌 면의 뒤쪽(큐브 속)으로는 못 들어가게 막아요 */
function keepInFront(s: Phys, pose: Pose) {
  const n = FACE_N[s.gf];
  const lc = toLocal(pose, [s.p[0], s.p[1] + 0.9, s.p[2]]);
  const sd = dot3(sub3(lc, s.gp), n);
  if (sd >= 0.4) return;
  const fixed = toWorld(pose, madd3(lc, n, 0.4 - sd));
  s.p = [fixed[0], fixed[1] - 0.9, fixed[2]];
  const nw = dirToWorld(pose, n);
  const into = dot3(s.v, nw);
  if (into < 0) s.v = madd3(s.v, nw, -into);
}

// ─────────────────────────────────────────── 월드 모드
function stepWorld(s: Phys, inp: InputCmd, pose: Pose, body: Body, ev: StepEvents) {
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
  collideCube(s, pose, body, ev);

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

function collideCube(s: Phys, pose: Pose, body: Body, ev: StepEvents) {
  const center: V3 = [s.p[0], s.p[1] + 0.9, s.p[2]];
  const lc = toLocal(pose, center);
  if (Math.abs(lc[0]) > H + BODY_R || Math.abs(lc[1]) > H + BODY_R || Math.abs(lc[2]) > H + BODY_R) return;

  // 몸(구)과 겹치는 작은 큐브들에서 밀려나요
  let n: V3 | null = null;
  let inside = false;
  const c0 = [cellOf(lc[0] - BODY_R), cellOf(lc[1] - BODY_R), cellOf(lc[2] - BODY_R)];
  const c1 = [cellOf(lc[0] + BODY_R), cellOf(lc[1] + BODY_R), cellOf(lc[2] + BODY_R)];
  for (let k = c0[2]; k <= c1[2]; k++)
    for (let j = c0[1]; j <= c1[1]; j++)
      for (let i = c0[0]; i <= c1[0]; i++) {
        if (!body.solid(i, j, k)) continue;
        const lo: V3 = [cellLo(i), cellLo(j), cellLo(k)];
        const cl: V3 = [
          Math.max(lo[0], Math.min(lo[0] + VS, lc[0])),
          Math.max(lo[1], Math.min(lo[1] + VS, lc[1])),
          Math.max(lo[2], Math.min(lo[2] + VS, lc[2])),
        ];
        const d = sub3(lc, cl);
        const dist = len3(d);
        if (dist >= BODY_R) continue;
        if (dist < 1e-6) {
          inside = true;
          continue;
        }
        const nn = scale3(d, 1 / dist);
        lc[0] += nn[0] * (BODY_R - dist);
        lc[1] += nn[1] * (BODY_R - dist);
        lc[2] += nn[2] * (BODY_R - dist);
        if (!n || nn[1] > n[1]) n = nn;
      }

  if (inside) {
    // 큐브가 플레이어를 덮침 (내려찍기 등) → 덩어리 바깥으로 튕겨냄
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
  if (!n) return;

  const wc = toWorld(pose, lc);
  s.p = [wc[0], wc[1] - 0.9, wc[2]];
  if (s.p[1] < 0) s.p[1] = 0;
  const nw = dirToWorld(pose, n);
  const vn = dot3(s.v, nw);
  if (vn < 0) s.v = madd3(s.v, nw, -vn);

  // 위를 향한 면에 내려앉으면 큐브에 올라탐
  let a = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(n[k]) > Math.abs(n[a])) a = k;
  const face = faceOf(a, n[a]);
  const upW = dirToWorld(pose, FACE_N[face]);
  if (!inside && upW[1] > 0.7 && s.v[1] <= 0.5) {
    // 발 = 몸 중심에서 "위" 반대로 내려간 표면 위 점
    const feet = madd3(lc, FACE_N[face], -BODY_R);
    s.mode = MODE.CUBE;
    s.face = face;
    s.p = feet;
    const lv = dirToLocal(pose, s.v);
    lv[a] = 0;
    s.v = lv;
    s.ground = true;
    s.jumps = 0;
    unstick(s, body);
    ev.attached = true;
  }
}

// ─────────────────────────────────────────── 큐브 모드 (로컬 좌표)
const R = PLAYER.radius;
const HT = PLAYER.height;

/** 큐브 모드 몸통 상자: 발에서 "위"로 키만큼, 옆으로 반지름만큼 */
function boxOf(p: V3, face: number): [V3, V3] {
  const a = faceAxis(face);
  const sg = faceSign(face);
  const min: V3 = [p[0] - R, p[1] - R, p[2] - R];
  const max: V3 = [p[0] + R, p[1] + R, p[2] + R];
  if (sg > 0) {
    min[a] = p[a];
    max[a] = p[a] + HT;
  } else {
    min[a] = p[a] - HT;
    max[a] = p[a];
  }
  return [min, max];
}

/** 한 축으로만 움직이고, 큐브에 막히면 경계에 딱 붙여요. 막혔으면 true */
function moveAxis(s: Phys, body: Body, k: number, delta: number): boolean {
  if (delta === 0) return false;
  s.p[k] += delta;
  const [min, max] = boxOf(s.p, s.face);
  if (!body.overlaps(min, max)) return false;
  if (delta > 0) {
    const wall = cellLo(cellOf(max[k] - 1e-7));
    s.p[k] += wall - max[k] - 1e-4;
  } else {
    const wall = cellLo(cellOf(min[k]) + 1);
    s.p[k] += wall - min[k] + 1e-4;
  }
  return true;
}

/** 큐브가 몸속으로 들어와 있으면(돌아온 큐블릿 등) "위"로 밀어 올려요 */
function unstick(s: Phys, body: Body): boolean {
  const a = faceAxis(s.face);
  const sg = faceSign(s.face);
  for (let i = 0; i < 4; i++) {
    const [min, max] = boxOf(s.p, s.face);
    if (!body.overlaps(min, max)) return true;
    // 발이 걸친 칸의 윗면으로
    const c = cellOf(s.p[a] + sg * 1e-4);
    s.p[a] = sg > 0 ? cellLo(c + 1) + 1e-4 : cellLo(c) - 1e-4;
  }
  const [min, max] = boxOf(s.p, s.face);
  return !body.overlaps(min, max);
}

/** 발밑(위 반대 방향)으로 가장 가까운 큐브 표면까지 거리. 아무것도 없으면 Infinity */
export function gapBelow(body: Body, p: V3, face: number): number {
  const a = faceAxis(face);
  const sg = faceSign(face);
  const u = (a + 1) % 3;
  const v = (a + 2) % 3;
  const u0 = cellOf(p[u] - R + 1e-4), u1 = cellOf(p[u] + R - 1e-4);
  const v0 = cellOf(p[v] - R + 1e-4), v1 = cellOf(p[v] + R - 1e-4);
  let c = cellOf(p[a] - sg * 1e-4);
  if (sg > 0) c = Math.min(c, VN - 1);
  else c = Math.max(c, 0);
  const cc: [number, number, number] = [0, 0, 0];
  for (; c >= 0 && c < VN; c -= sg) {
    cc[a] = c;
    for (let x = u0; x <= u1; x++) {
      cc[u] = x;
      for (let y = v0; y <= v1; y++) {
        cc[v] = y;
        if (body.solid(cc[0], cc[1], cc[2])) {
          const surf = sg > 0 ? cellLo(c + 1) : cellLo(c);
          return (p[a] - surf) * sg;
        }
      }
    }
  }
  return Infinity;
}

/** 발밑을 받치던 큐브를 찾아요 (직전 위치 기준) */
function supportCell(body: Body, p: V3, face: number): [number, number, number] | null {
  const a = faceAxis(face);
  const sg = faceSign(face);
  const u = (a + 1) % 3;
  const v = (a + 2) % 3;
  const c: [number, number, number] = [0, 0, 0];
  c[a] = cellOf(p[a] - sg * 0.05);
  let best: [number, number, number] | null = null;
  let bd = Infinity;
  for (const du of [-R, 0, R]) {
    for (const dv of [-R, 0, R]) {
      c[u] = cellOf(p[u] + du);
      c[v] = cellOf(p[v] + dv);
      if (!body.solid(c[0], c[1], c[2])) continue;
      // 발 중심에서 가장 가까운 칸
      const d = Math.abs(cellLo(c[u]) + VS / 2 - p[u]) + Math.abs(cellLo(c[v]) + VS / 2 - p[v]);
      if (d < bd) {
        bd = d;
        best = [c[0], c[1], c[2]];
      }
    }
  }
  return best;
}

function stepCube(s: Phys, inp: InputCmd, pose: Pose, body: Body, ev: StepEvents) {
  if (!unstick(s, body)) {
    detach(s, pose, 3);
    ev.detached = true;
    return;
  }
  const n = FACE_N[s.face];
  const a = faceAxis(s.face);
  const sg = faceSign(s.face);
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

  let jumped = false;
  if (inp.btn & BTN.JUMP && (s.ground || s.jumps < PLAYER.maxJumps)) {
    vn = PLAYER.jumpV;
    s.jumps = s.ground ? 1 : s.jumps + 1;
    s.ground = false;
    jumped = true;
    ev.jumped = true;
  }
  if (s.dashT <= 0) vn = Math.max(-PLAYER.maxFall, vn - PLAYER.gravity * DT);
  const fallSpeed = -vn;

  s.v = madd3(vt, n, vn);
  const prevP = copy3(s.p);
  const vBefore = copy3(s.v);

  // 옆 방향 먼저, 그다음 위아래
  let wallK = -1;
  for (let k = 0; k < 3; k++) {
    if (k === a) continue;
    if (moveAxis(s, body, k, s.v[k] * DT)) {
      wallK = k;
      s.v[k] = 0;
    }
  }
  let grounded = false;
  if (moveAxis(s, body, a, s.v[a] * DT)) {
    if (s.v[a] * sg < 0) grounded = true;
    s.v[a] = 0;
  }

  if (grounded) {
    if (!wasGround && fallSpeed > 4) ev.landed = fallSpeed;
    s.ground = true;
    s.jumps = 0;
  } else {
    if (wasGround) s.jumps = Math.max(s.jumps, 1);
    s.ground = false;
  }

  // 벽으로 걸어 들어가면 그 벽을 타고 올라가요 (벽이 새 바닥)
  if (wallK >= 0) {
    const m = -Math.sign(vBefore[wallK]); // 벽 → 나 방향
    const into = -wish[wallK] * m; // 벽 쪽으로 미는 정도
    if (into > 0.5) {
      const np = copy3(s.p);
      np[wallK] = s.p[wallK] - m * R;
      np[a] = s.p[a] + sg * (R + 0.02);
      const nf = faceOf(wallK, m);
      const [min, max] = boxOf(np, nf);
      if (!body.overlaps(min, max)) {
        const speed = Math.max(Math.abs(vBefore[wallK]), 3);
        const nv: V3 = [0, 0, 0];
        const other = 3 - a - wallK;
        nv[other] = s.v[other];
        nv[a] = sg * speed;
        s.face = nf;
        s.p = np;
        s.v = nv;
        s.ground = true;
        s.jumps = 0;
        ev.turned = true;
      }
    }
  }

  if (!s.ground && s.face === faceOf(a, sg)) {
    const gap = gapBelow(body, s.p, s.face);
    if (gap === Infinity) {
      // 발밑에 아무것도 없음: 막 걸어 나간 거면 모서리를 돌아 옆면으로, 아니면 떨어져 나가요
      const sup = wasGround && !jumped ? supportCell(body, prevP, s.face) : null;
      if (!sup || !wrapEdge(s, body, sup, n, a, sg)) {
        detach(s, pose, 0);
        ev.detached = true;
        return;
      }
      ev.turned = true;
    } else if (gap > 12) {
      detach(s, pose, 0);
      ev.detached = true;
      return;
    }
  }

  if (inp.btn & BTN.RELEASE) {
    detach(s, pose, 5);
    ev.detached = true;
    return;
  }

  // 아랫면에 매달려 있는데 큐브가 땅에 내려앉으면 깔려요
  if (s.face === FACE_BOTTOM && toWorld(pose, s.p)[1] < 2.3) {
    detach(s, pose, 0);
    const r = Math.hypot(s.p[0], s.p[2]) || 1;
    const out: V3 = [(s.p[0] / r) * (H + 1.5), 0, (s.p[2] / r) * (H + 1.5)];
    s.p = out;
    s.v = [(s.p[0] / r) * 14, 6, (s.p[2] / r) * 14];
    ev.crushed = true;
    ev.detached = true;
  }
}

/** 받치던 큐브 sup 의 모서리를 돌아 옆면으로 넘어가요 */
function wrapEdge(s: Phys, body: Body, sup: [number, number, number], n: V3, a: number, sg: number): boolean {
  let k = -1;
  let mk = 0;
  let over = 0;
  for (let q = 0; q < 3; q++) {
    if (q === a) continue;
    const lo = cellLo(sup[q]);
    const hi = lo + VS;
    if (s.p[q] - hi > over) {
      over = s.p[q] - hi;
      k = q;
      mk = 1;
    }
    if (lo - s.p[q] > over) {
      over = lo - s.p[q];
      k = q;
      mk = -1;
    }
  }
  if (k < 0) return false;
  const m: V3 = [0, 0, 0];
  m[k] = mk;
  const edge = copy3(s.p);
  edge[a] = sg > 0 ? cellLo(sup[a] + 1) : cellLo(sup[a]);
  edge[k] = mk > 0 ? cellLo(sup[k] + 1) : cellLo(sup[k]);
  const axis = norm3(cross3(n, m));
  const np = madd3(edge, rot90(axis, sub3(s.p, edge)), 1);
  // 중력 때문에 살짝 가라앉은 높이가 옆면 안쪽으로 들어가지 않게
  np[k] = edge[k] + mk * Math.max(1e-4, (np[k] - edge[k]) * mk);
  const nf = faceOf(k, mk);
  const [min, max] = boxOf(np, nf);
  if (body.overlaps(min, max)) return false;
  s.p = np;
  s.v = rot90(axis, s.v);
  s.face = nf;
  return true;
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
