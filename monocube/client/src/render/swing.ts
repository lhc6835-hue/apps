// 근접 무기 휘두르기: 자세 시간표(준비 → 베기 → 돌아오기), 무게감을 주는 스프링, 칼끝을 따라가는 궤적.
//
// 부드러움의 핵심
//  - 회전은 쿼터니언으로 보간해요. 오일러 각을 그냥 섞으면 큰 각도에서 칼이 비틀리며 흔들려요.
//  - 구간이 바뀌는 순간 속도가 0이 되게 이어 붙여요 (준비 끝 = 베기 시작, 베기 끝 = 돌아오기 시작).
//  - 베기는 위치를 곧은 선이 아니라 앞으로 불룩한 곡선(호)으로 움직여요.
//  - 연속 베기는 "지금 칼이 있는 자세"에서 바로 다음 준비 자세로 이어가요. 기본 자세로 순간이동하지 않아요.
//  - 마지막에 가벼운 스프링을 한 겹 씌워서, 남은 꺾임을 지우고 살짝 무게가 실린 듯 따라오게 해요.

import * as THREE from 'three';
import { screenFS } from './out';

export type Pose = { p: [number, number, number]; r: [number, number, number] };

export interface SwingTiming {
  windup: number;
  slash: number;
  recover: number;
}

/** 콤보별 시간 (게임 쪽 타격 판정도 이 값을 써요: 준비 + 베기의 절반 시점) */
export const SWING_TIMING: SwingTiming[] = [
  { windup: 0.09, slash: 0.1, recover: 0.26 },
  { windup: 0.09, slash: 0.1, recover: 0.26 },
  { windup: 0.16, slash: 0.11, recover: 0.4 },
];

interface SwingDef {
  wind: Pose;
  end: Pose;
  /** 베는 길이 앞으로 불룩하게 휘는 정도 (뷰 공간 m) */
  bulge: [number, number, number];
  /** 카메라가 베는 방향으로 살짝 기우는 정도 (롤, 피치) */
  lean: [number, number];
}

interface Style {
  rest: Pose;
  swings: SwingDef[];
  /** 궤적을 그릴 칼 위의 두 점 (무기 모델 기준) */
  trail: [[number, number, number], [number, number, number]];
}

const BLADE_SWINGS: SwingDef[] = [
  // 오른쪽 위 → 왼쪽 아래 대각선
  { wind: { p: [0.48, 0.02, -0.42], r: [0.35, 0.3, -1.2] }, end: { p: [-0.42, -0.36, -0.5], r: [-0.45, 0.45, 1.35] }, bulge: [0, 0.06, -0.28], lean: [0.035, 0.01] },
  // 왼쪽 위 → 오른쪽 아래 (되돌려 베기)
  { wind: { p: [-0.38, 0.04, -0.42], r: [0.25, -0.35, 1.25] }, end: { p: [0.5, -0.34, -0.5], r: [-0.35, -0.35, -1.45] }, bulge: [0, 0.05, -0.28], lean: [-0.035, 0.01] },
  // 머리 위 → 아래로 내려찍기
  { wind: { p: [0.08, 0.36, -0.3], r: [1.2, 0, 0.1] }, end: { p: [0.04, -0.46, -0.6], r: [-1.4, 0, 0] }, bulge: [0, 0.05, -0.34], lean: [0, -0.045] },
];

const STYLES: Record<string, Style> = {
  blade: {
    rest: { p: [0.3, -0.32, -0.55], r: [0.15, 0.1, -0.25] },
    swings: BLADE_SWINGS,
    trail: [[0, 0.8, 0], [0, 1.07, 0]],
  },
  twin: {
    rest: { p: [0.3, -0.3, -0.5], r: [0.2, 0.1, -0.3] },
    swings: BLADE_SWINGS,
    trail: [[0, 0.42, 0], [0, 0.6, 0]],
  },
  scythe: {
    rest: { p: [0.32, -0.36, -0.6], r: [0.1, 0.15, -0.2] },
    swings: BLADE_SWINGS,
    trail: [[-0.42, 0.9, 0], [-0.64, 0.8, 0]],
  },
  hammer: {
    rest: { p: [0.32, -0.36, -0.55], r: [0.25, 0.1, -0.3] },
    swings: [
      { ...BLADE_SWINGS[0], wind: { p: [0.5, 0.1, -0.35], r: [0.6, 0.35, -1.3] }, lean: [0.045, 0.015] },
      { ...BLADE_SWINGS[1], wind: { p: [-0.4, 0.1, -0.35], r: [0.5, -0.35, 1.3] }, lean: [-0.045, 0.015] },
      // 크게 들어 올렸다가 쾅
      { wind: { p: [0.06, 0.48, -0.18], r: [1.55, 0, 0.12] }, end: { p: [0.03, -0.5, -0.62], r: [-1.5, 0, 0] }, bulge: [0, 0.1, -0.4], lean: [0, -0.07] },
    ],
    trail: [[0, 0.36, 0], [0, 0.47, 0]],
  },
  spear: {
    // 창은 앞을 겨누고 있다가 찌르고(1, 3타), 가로로 휩쓸어요(2타)
    rest: { p: [0.26, -0.34, -0.32], r: [-1.05, 0.08, -0.1] },
    swings: [
      { wind: { p: [0.3, -0.3, -0.08], r: [-1.4, 0.06, -0.05] }, end: { p: [0.1, -0.2, -0.9], r: [-1.56, 0, 0] }, bulge: [0, 0.02, 0], lean: [0, 0.012] },
      { wind: { p: [0.52, -0.18, -0.4], r: [-1.35, 0.95, 0] }, end: { p: [-0.42, -0.26, -0.5], r: [-1.35, -0.95, 0] }, bulge: [0, 0.03, -0.25], lean: [0.03, 0] },
      { wind: { p: [0.34, -0.22, 0.02], r: [-1.42, 0.18, 0.7] }, end: { p: [0.03, -0.14, -1.05], r: [-1.57, 0, -0.7] }, bulge: [0, 0.03, 0], lean: [0, 0.02] },
    ],
    trail: [[0, 1.26, 0], [0, 1.45, 0]],
  },
  gauntlet: {
    // 주먹: 잽 → 훅 → 내려치기
    rest: { p: [0.28, -0.32, -0.5], r: [0.25, 0, -0.12] },
    swings: [
      { wind: { p: [0.32, -0.28, -0.36], r: [0.35, 0.05, -0.2] }, end: { p: [0.16, -0.22, -1.0], r: [-0.25, 0, 0] }, bulge: [0, 0.02, 0], lean: [0, 0.012] },
      { wind: { p: [0.5, -0.22, -0.4], r: [0.2, 0.8, -0.6] }, end: { p: [-0.06, -0.22, -0.92], r: [0, -0.5, 0.55] }, bulge: [0, 0.03, -0.2], lean: [0.03, 0] },
      { wind: { p: [0.22, 0.06, -0.52], r: [1.15, 0, 0] }, end: { p: [0.12, -0.5, -0.9], r: [-0.95, 0, 0] }, bulge: [0, 0.04, -0.25], lean: [0, -0.06] },
    ],
    trail: [[0, 0.15, 0], [0, 0.26, 0]],
  },
};

export function styleOf(model: string): Style {
  return STYLES[model] ?? STYLES.blade;
}

const EUL = new THREE.Euler(0, 0, 0, 'YXZ');
const quatOf = (r: [number, number, number], out = new THREE.Quaternion()) => out.setFromEuler(EUL.set(r[0], r[1], r[2], 'YXZ'));

const smooth = (u: number) => u * u * (3 - 2 * u);
const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);
/** 빠르게 가속해서 한가운데서 가장 빠르고, 끝에서 멈춰요 (타격 = 한가운데) */
const slashEase = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** 한 번의 휘두르기. 시작 자세(지금 칼이 있던 곳)를 기억해서 거기서부터 이어가요 */
export class SwingClip {
  readonly def: SwingDef;
  readonly tm: SwingTiming;
  private startP = new THREE.Vector3();
  private startQ = new THREE.Quaternion();
  private restP: THREE.Vector3;
  private restQ: THREE.Quaternion;
  private windP: THREE.Vector3;
  private windQ: THREE.Quaternion;
  private endP: THREE.Vector3;
  private endQ: THREE.Quaternion;
  private ctrl: THREE.Vector3;

  constructor(style: Style, combo: number, fromP: THREE.Vector3, fromQ: THREE.Quaternion) {
    this.def = style.swings[combo % style.swings.length];
    this.tm = SWING_TIMING[combo % SWING_TIMING.length];
    this.startP.copy(fromP);
    this.startQ.copy(fromQ);
    this.restP = new THREE.Vector3(...style.rest.p);
    this.restQ = quatOf(style.rest.r);
    this.windP = new THREE.Vector3(...this.def.wind.p);
    this.windQ = quatOf(this.def.wind.r);
    this.endP = new THREE.Vector3(...this.def.end.p);
    this.endQ = quatOf(this.def.end.r);
    // 베는 길의 곡선 조절점: 가운데에서 앞으로 불룩하게
    this.ctrl = this.windP.clone().add(this.endP).multiplyScalar(0.5).add(new THREE.Vector3(...this.def.bulge));
  }

  get duration() {
    return this.tm.windup + this.tm.slash + this.tm.recover;
  }

  /** t초 시점의 자세 (t는 무기 속도가 반영된 시간) */
  sample(t: number, outP: THREE.Vector3, outQ: THREE.Quaternion) {
    const { windup: W, slash: S, recover: R } = this.tm;
    if (t <= W) {
      const e = smooth(clamp01(t / W));
      outP.lerpVectors(this.startP, this.windP, e);
      outQ.slerpQuaternions(this.startQ, this.windQ, e);
    } else if (t <= W + S) {
      const e = slashEase(clamp01((t - W) / S));
      // 2차 베지어: wind → ctrl → end
      const a = 1 - e;
      outP.set(0, 0, 0).addScaledVector(this.windP, a * a).addScaledVector(this.ctrl, 2 * a * e).addScaledVector(this.endP, e * e);
      outQ.slerpQuaternions(this.windQ, this.endQ, e);
    } else {
      const e = smoother(clamp01((t - W - S) / R));
      outP.lerpVectors(this.endP, this.restP, e);
      outQ.slerpQuaternions(this.endQ, this.restQ, e);
    }
  }

  /** 베기 구간 안에서 얼마나 왔는지 (0~1), 밖이면 -1 */
  slashProgress(t: number) {
    const { windup: W, slash: S } = this.tm;
    return t >= W && t <= W + S ? (t - W) / S : -1;
  }

  /** 카메라 기울기: 베는 동안 종 모양으로 올라갔다 내려와요 */
  lean(t: number): [number, number] {
    const { windup: W, slash: S } = this.tm;
    const u = (t - W + 0.04) / (S + 0.18);
    if (u <= 0 || u >= 1) return [0, 0];
    const b = Math.sin(Math.PI * u) ** 2;
    return [this.def.lean[0] * b, this.def.lean[1] * b];
  }
}

/** 스프링으로 자세를 따라가요. 연결부의 남은 꺾임을 지우고 무게감을 줘요 */
export class PoseSpring {
  p = new THREE.Vector3();
  q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  constructor(
    private k = 1500,
    private c = 62,
  ) {}

  snap(p: THREE.Vector3, q: THREE.Quaternion) {
    this.p.copy(p);
    this.q.copy(q);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
  }

  update(dt: number, tp: THREE.Vector3, tq: THREE.Quaternion) {
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    const d = new THREE.Vector3();
    const dq = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const step = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      d.subVectors(tp, this.p);
      this.v.addScaledVector(d, this.k * h).multiplyScalar(Math.max(0, 1 - this.c * h));
      this.p.addScaledVector(this.v, h);
      // 회전 차이를 회전 벡터로 바꿔서 같은 스프링을 걸어요
      dq.copy(tq).multiply(step.copy(this.q).invert());
      if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const s = Math.sqrt(Math.max(0, 1 - dq.w * dq.w));
      const ang = 2 * Math.acos(Math.min(1, dq.w));
      if (s > 1e-6) axis.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(ang);
      else axis.set(0, 0, 0);
      this.w.addScaledVector(axis, this.k * h).multiplyScalar(Math.max(0, 1 - this.c * h));
      const wl = this.w.length();
      if (wl > 1e-8) {
        step.setFromAxisAngle(axis.copy(this.w).divideScalar(wl), wl * h);
        this.q.premultiply(step).normalize();
      }
    }
  }
}

// ─────────────────────────────────────────── 칼끝 궤적 (리본)
const TRAIL_N = 30;

const trailVS = /* glsl */ `
attribute vec2 aT;
varying vec2 vT;
void main() {
  vT = aT;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const trailFS = /* glsl */ `
uniform vec3 uColor;
uniform float uK;
varying vec2 vT;
void main() {
  // vT.x: 0 = 오래된 끝, 1 = 지금 칼 위치 / vT.y: 0 = 칼 안쪽, 1 = 칼끝
  float age = vT.x;
  float body = pow(age, 1.6) * (1.0 - smoothstep(0.96, 1.0, age) * 0.5);
  // 칼끝 쪽 가장자리가 가장 밝고, 안쪽은 금방 사라져요
  float edge = smoothstep(0.0, 0.9, vT.y) * (1.0 - smoothstep(0.96, 1.0, vT.y) * 0.6);
  float core = smoothstep(0.7, 0.95, vT.y) * smoothstep(0.6, 1.0, age);
  float a = body * edge * uK;
  vec3 col = mix(uColor, vec3(1.0), 0.15 + core * 0.55);
  gl_FragColor = vec4(col * a * 0.8, 1.0);
}`;

export class SwingTrail {
  mesh: THREE.Mesh;
  private pos: Float32Array;
  private u = { uColor: { value: new THREE.Color(1, 1, 1) }, uK: { value: 0 } };

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(TRAIL_N * 2 * 3);
    const at = new Float32Array(TRAIL_N * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_N; i++) {
      const x = i / (TRAIL_N - 1);
      at.set([x, 0, x, 1], i * 4);
      if (i < TRAIL_N - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aT', new THREE.BufferAttribute(at, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: trailVS,
        fragmentShader: screenFS(trailFS),
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
  }

  setColor(c: THREE.Color) {
    this.u.uColor.value.copy(c);
  }

  /**
   * 시간표를 촘촘히 다시 계산해서 궤적을 그려요. 화면이 느려도 매끈한 호가 나와요.
   * lag: 스프링 때문에 칼이 시간표보다 살짝 늦게 따라오는 만큼 궤적도 늦춰요.
   */
  update(clip: SwingClip | null, t: number, a: THREE.Vector3, b: THREE.Vector3, scale: number, lag = 0.022) {
    if (!clip) {
      this.mesh.visible = false;
      return;
    }
    const { windup: W, slash: S } = clip.tm;
    const span = S * 0.9;
    const now = t - lag;
    const t1 = Math.min(now, W + S);
    const t0 = Math.max(W - 0.01, now - span);
    // 베기가 끝난 뒤에는 꼬리가 칼끝 쪽으로 사라져요
    const fadeOut = now > W + S ? 1 - Math.min(1, (now - W - S) / 0.12) : 1;
    if (t1 <= t0 + 1e-4 || fadeOut <= 0) {
      this.mesh.visible = false;
      return;
    }
    const P = new THREE.Vector3();
    const Q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    for (let i = 0; i < TRAIL_N; i++) {
      const tt = t0 + ((t1 - t0) * i) / (TRAIL_N - 1);
      clip.sample(tt, P, Q);
      v.copy(a).multiplyScalar(scale).applyQuaternion(Q).add(P);
      this.pos.set([v.x, v.y, v.z], i * 6);
      v.copy(b).multiplyScalar(scale).applyQuaternion(Q).add(P);
      this.pos.set([v.x, v.y, v.z], i * 6 + 3);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.u.uK.value = fadeOut * Math.min(1, (t1 - t0) / (S * 0.35));
    this.mesh.visible = true;
  }
}
