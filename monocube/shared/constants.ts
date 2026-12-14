import type { V3 } from './math';

/** 물리 고정 틱 (클라이언트 예측과 서버가 똑같은 간격으로 계산) */
export const DT = 1 / 60;
/** 서버가 스냅샷을 보내는 횟수 (초당) */
export const SERVER_TICK_HZ = 20;
/** 클라이언트가 입력을 몇 틱씩 묶어서 보내는지 (60Hz / 3 = 초당 20번 전송) */
export const INPUTS_PER_PACKET = 3;
/** 다른 플레이어를 몇 초 과거 시점으로 보간해서 그릴지 */
export const INTERP_DELAY = 0.1;

/** 서버 시각 기준점 (초). 부동소수 정밀도를 위해 유닉스 시간에서 뺀 값 사용 */
export const TIME_EPOCH = 1_780_000_000;
export const serverClock = () => Date.now() / 1000 - TIME_EPOCH;

// ── 보스 큐브 ──────────────────────────────
export const CUBE_HALF = 72; // 한 변 144m: 올려다보면 하늘이 반쯤 가려지는 크기
/** 처음 만든 큐브(한 변 24m) 대비 몇 배인지. 패턴/연출 크기를 이 값에 맞춰요 */
export const BOSS_SCALE = CUBE_HALF / 12;
export const TILE_N = 24; // 면당 24x24 타일 (타일 한 장 6m)
export const TILE = (CUBE_HALF * 2) / TILE_N;
/** 큐브 중심 높이: 바닥면이 땅에서 30m 떠 있어요 */
export const BOSS_HOVER_Y = CUBE_HALF + 30;

/** 면 번호: 0:+X 1:-X 2:+Y 3:-Y 4:+Z 5:-Z */
export const FACE_N: V3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
export const FACE_TOP = 2;
export const FACE_BOTTOM = 3;
export const faceAxis = (f: number) => f >> 1;
export const faceSign = (f: number) => (f & 1 ? -1 : 1);
export const faceOf = (axis: number, sign: number) => axis * 2 + (sign < 0 ? 1 : 0);
/** 면 위 타일 좌표계: u = (축+1)%3, v = (축+2)%3 */
export const faceUV = (f: number): [number, number] => {
  const a = faceAxis(f);
  return [(a + 1) % 3, (a + 2) % 3];
};

// ── 경기장 ──────────────────────────────
export const ARENA_RADIUS = 300;

// ── 플레이어 ──────────────────────────────
export const PLAYER = {
  radius: 0.45,
  height: 1.8,
  eye: 1.6,
  speed: 9.5,
  groundAccel: 14,
  airAccel: 2.6,
  gravity: 30,
  /** 큐브 꼭대기(약 170m)에서 떨어져도 너무 빨라지지 않게 */
  maxFall: 48,
  jumpV: 11,
  maxJumps: 2,
  dashSpeed: 27,
  dashTime: 0.17,
  dashCd: 0.85,
  /** 끌려갈 때 최고 속도 */
  grappleSpeed: 85,
  grappleRange: 260,
  grappleCd: 1.1,
  /** 꽂힌 뒤 이 시간 안에 못 닿으면 풀려요 */
  grappleMaxTime: 4.2,
  /** 갈고리가 날아가는 속도 (260m면 0.6초) */
  hookSpeed: 420,
  /** 꽂히는 순간 몸을 잡아채는 속도 */
  hookYank: 16,
  /** 줄 방향 가속 */
  hookPull: 130,
  /** 도착 직전 감속 */
  hookBrake: 190,
  /** 표면에 닿는 순간 속도 */
  hookArrive: 13,
  /** 끌려가는 동안 이동키로 옆으로 흔드는 힘 */
  hookSteer: 28,
  maxHp: 100,
  respawnSec: 5,
};

export const BTN = {
  JUMP: 1,
  DASH: 2,
  GRAPPLE: 4,
  RELEASE: 8,
};

// 무기 성능은 shared/weapons.ts

// ── 보스가 플레이어에게 주는 피해 ──────────────────────────────
export const BOSS_DMG = {
  shockwave: 30,
  beam: 38,
  crush: 45,
  rain: 28,
  sweep: 22,
  surge: 24,
  grid: 26,
  pulse: 20,
};

export const MAX_PLAYERS_PER_ARENA = 30;
