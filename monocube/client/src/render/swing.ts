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
  /** 준비 (끝에 hold초 동안 힘을 모아요. hold는 windup 안에 포함) */
  windup: number;
  hold?: number;
  /** 베기: 이 구간의 한가운데가 타격 순간이에요 */
  slash: number;
  /** 휘두른 뒤 기세가 남아 천천히 멈추는 구간 */
  follow: number;
  recover: number;
}

interface SwingDef {
  /** 준비 자세 (감아올린 끝) */
  wind: Pose;
  /** 타격 순간의 자세: 베는 길이 반드시 이 자세를 지나가요 */
  hit: Pose;
  /** 기세가 다 빠진 마지막 자세 */
  end: Pose;
  /** 카메라가 베는 방향으로 살짝 기우는 정도 (롤, 피치) */
  lean: [number, number];
  /** 타격 순간이 길 위 어디쯤인지 (0~1, 기본 0.55) */
  at?: number;
}

interface Style {
  rest: Pose;
  swings: SwingDef[];
  timing: SwingTiming[];
  /** 손을 따라오는 스프링 [단단함, 감쇠]. 무거울수록 늦게, 크게 따라와요 */
  spring: [number, number];
  /** 궤적을 그릴 칼 위의 두 점 (무기 모델 기준) */
  trail: [[number, number, number], [number, number, number]];
  /** 궤적 밝기 (넓적한 무기는 어둡게 해야 화면이 번지지 않아요) */
  trailK?: number;
  /** 꺼내기: 화면 밖(허리춤)에서 뽑아 올려 기본 자세로 */
  draw: SwingDef;
  drawTiming: SwingTiming;
  /** 갈고리 일격: 끌려가는 동안 준비 자세(fin[0].wind)로 버티다가, 만나는 순간 이어서 휘둘러요 */
  fin: SwingDef[];
  finTiming: SwingTiming[];
  finName: string;
}

type V3 = [number, number, number];
const T = (windup: number, slash: number, follow: number, recover: number, hold = 0): SwingTiming => ({ windup, hold, slash, follow, recover });
const P = (p: V3, r: V3): Pose => ({ p, r });

const EUL = new THREE.Euler(0, 0, 0, 'YXZ');
const quatOf = (r: [number, number, number], out = new THREE.Quaternion()) => out.setFromEuler(EUL.set(r[0], r[1], r[2], 'YXZ'));
const _m = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();

/** 무기가 향하는 방향(모델의 +Y)과 모델 +X가 향할 방향으로 자세를 만들어요 */
function aim(p: V3, d: V3, x: THREE.Vector3): Pose {
  _y.set(...d).normalize();
  _x.copy(x).addScaledVector(_y, -x.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  _e.setFromRotationMatrix(_m.makeBasis(_x, _y, _z), 'YXZ');
  return { p, r: [_e.x, _e.y, _e.z] };
}

/**
 * 휘두르기 하나를 "손 위치 + 무기 방향" 세 쌍(준비, 타격, 끝)으로 적어요.
 * 날(모델 +X)은 휘두르는 방향을 앞장서게 자동으로 맞춰요 (flip이면 반대: 낫의 갈고리가 앞장서요).
 * up을 주면 그 방향이 모델 +Z가 되게 해요 (찌르기·주먹처럼 방향이 거의 안 바뀌는 동작).
 */
function arc(p: [V3, V3, V3], d: [V3, V3, V3], lean: [number, number], o: { flip?: boolean; up?: V3; at?: number } = {}): SwingDef {
  const D = d.map((v) => new THREE.Vector3(...v).normalize());
  const n = new THREE.Vector3().crossVectors(D[0], D[1]).add(new THREE.Vector3().crossVectors(D[1], D[2])).normalize();
  const pose = (i: number) => {
    let x: THREE.Vector3;
    if (o.up) x = new THREE.Vector3().crossVectors(D[i], new THREE.Vector3(...o.up));
    else x = new THREE.Vector3().crossVectors(n, D[i]).multiplyScalar(o.flip ? -1 : 1);
    return aim(p[i], d[i], x);
  };
  return { wind: pose(0), hit: pose(1), end: pose(2), lean, at: o.at };
}

/** 꺼내기 동작: 준비(화면 밖) → 뽑아 올린 자세 → 기본 자세 */
function drawArc(rest: Pose, p: [V3, V3], d: [V3, V3], o: { flip?: boolean; up?: V3 } = {}): SwingDef {
  const q = quatOf(rest.r);
  const rd = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const a = arc([p[0], p[1], rest.p], [d[0], d[1], [rd.x, rd.y, rd.z]], [0, 0], { ...o, at: 0.5 });
  return { ...a, end: rest };
}

type StyleDef = Omit<Style, 'draw' | 'drawTiming' | 'fin' | 'finTiming' | 'finName'>;

const BASE: Record<string, StyleDef> = {
  // 외날 검: 사선 베기 ↙ → 되베기 ↘ → 머리 위에서 내려베기
  blade: {
    rest: P([0.3, -0.32, -0.55], [0.15, 0.1, -0.25]),
    swings: [
      arc([[0.42, 0.04, -0.4], [0.06, -0.2, -0.58], [-0.36, -0.3, -0.52]], [[0.6, 0.75, 0.2], [-0.25, 0.55, -0.8], [-0.75, -0.22, -0.62]], [0.045, 0.012]),
      arc([[-0.38, -0.02, -0.44], [0.0, -0.22, -0.6], [0.4, -0.3, -0.52]], [[-0.6, 0.72, 0.2], [0.25, 0.5, -0.82], [0.8, -0.2, -0.56]], [-0.045, 0.008]),
      arc([[0.1, 0.3, -0.3], [0.04, -0.12, -0.62], [0.02, -0.34, -0.58]], [[0.1, 0.95, 0.15], [0, 0.35, -0.94], [0, -0.42, -0.9]], [0, -0.055], { at: 0.5 }),
    ],
    timing: [T(0.1, 0.1, 0.07, 0.22), T(0.09, 0.1, 0.07, 0.22), T(0.17, 0.11, 0.08, 0.32, 0.04)],
    spring: [1500, 62],
    trail: [[0, 0.84, 0], [0, 1.08, 0]],
  },
  // 쌍날 단검: 짧고 빠른 X자 베기 → 찌르기
  twin: {
    rest: P([0.28, -0.3, -0.48], [0.25, 0.1, -0.35]),
    swings: [
      arc([[0.36, -0.04, -0.4], [0.05, -0.2, -0.52], [-0.3, -0.28, -0.46]], [[0.55, 0.8, 0.15], [-0.3, 0.55, -0.78], [-0.8, -0.2, -0.56]], [0.035, 0.008]),
      arc([[-0.3, -0.04, -0.42], [0.02, -0.2, -0.52], [0.36, -0.28, -0.46]], [[-0.55, 0.8, 0.15], [0.3, 0.55, -0.78], [0.8, -0.2, -0.56]], [-0.035, 0.008]),
      arc([[0.3, -0.26, -0.18], [0.12, -0.18, -0.68], [0.07, -0.16, -0.88]], [[-0.2, 0.35, -0.9], [-0.05, 0.06, -1], [0, 0.02, -1]], [0, 0.02], { up: [0, 1, 0] }),
    ],
    timing: [T(0.07, 0.08, 0.05, 0.17), T(0.06, 0.08, 0.05, 0.17), T(0.12, 0.08, 0.06, 0.24, 0.03)],
    spring: [1900, 70],
    trail: [[0, 0.47, 0], [0, 0.6, 0]],
    trailK: 0.8,
  },
  // 낫: 갈고리를 앞세워 크게 휘감는 가로 베기 → 되돌려 올려베기 → 머리 위에서 내리꽂기
  scythe: {
    rest: P([0.34, -0.4, -0.6], [-0.45, 0.25, -0.1]),
    swings: [
      arc([[0.44, -0.2, -0.45], [0.08, -0.3, -0.55], [-0.3, -0.34, -0.52]], [[0.75, 0.45, -0.35], [0, 0.5, -0.87], [-0.72, 0.4, -0.57]], [0.055, 0], { flip: true }),
      arc([[-0.3, -0.36, -0.5], [0.05, -0.3, -0.55], [0.4, -0.18, -0.5]], [[-0.75, 0.3, -0.45], [0.05, 0.55, -0.83], [0.7, 0.45, -0.55]], [-0.05, 0.012], { flip: true }),
      arc([[0.16, 0.24, -0.3], [0.06, -0.14, -0.6], [0.02, -0.32, -0.62]], [[0.15, 0.97, 0.1], [0, 0.3, -0.95], [0, -0.3, -0.95]], [0, -0.065], { flip: true, at: 0.5 }),
    ],
    timing: [T(0.13, 0.13, 0.09, 0.26), T(0.11, 0.13, 0.09, 0.26), T(0.19, 0.12, 0.1, 0.34, 0.05)],
    spring: [1250, 56],
    trail: [[-0.5, 0.88, 0], [-0.72, 0.76, 0]],
    trailK: 0.85,
  },
  // 해머: 크게 들어 올려 힘을 모았다가 쾅. 망치 면이 앞장서고, 스프링이 무겁게 따라와요
  hammer: {
    rest: P([0.32, -0.38, -0.55], [0.3, 0.1, -0.35]),
    swings: [
      arc([[0.46, 0.08, -0.34], [0.04, -0.2, -0.56], [-0.38, -0.32, -0.52]], [[0.6, 0.75, 0.25], [-0.25, 0.6, -0.76], [-0.75, -0.3, -0.58]], [0.06, 0.02]),
      arc([[-0.42, 0.06, -0.36], [0.0, -0.2, -0.56], [0.4, -0.32, -0.52]], [[-0.6, 0.75, 0.25], [0.25, 0.6, -0.76], [0.75, -0.3, -0.58]], [-0.06, 0.02]),
      arc([[0.08, 0.34, -0.26], [0.04, -0.14, -0.6], [0.02, -0.38, -0.6]], [[0.05, 0.98, 0.15], [0, 0.3, -0.95], [0, -0.55, -0.83]], [0, -0.09], { at: 0.5 }),
    ],
    timing: [T(0.13, 0.1, 0.07, 0.26, 0.03), T(0.12, 0.1, 0.07, 0.26, 0.03), T(0.22, 0.1, 0.08, 0.34, 0.07)],
    spring: [950, 50],
    trail: [[0, 0.41, 0], [0, 0.5, 0]],
    trailK: 0.55,
  },
  // 창: 앞을 겨누고 있다가 찌르기 → 가로로 휩쓸기 → 몸을 틀어 깊게 찌르기
  spear: {
    rest: P([0.26, -0.34, -0.32], [-1.05, 0.08, -0.1]),
    swings: [
      { wind: P([0.3, -0.3, -0.04], [-1.38, 0.08, -0.05]), hit: P([0.17, -0.24, -0.6], [-1.5, 0.03, -0.02]), end: P([0.1, -0.2, -0.95], [-1.56, 0, 0]), lean: [0, 0.014] },
      { wind: P([0.54, -0.16, -0.38], [-1.35, 1.0, 0]), hit: P([0.04, -0.24, -0.52], [-1.45, 0, 0]), end: P([-0.46, -0.28, -0.48], [-1.3, -1.0, 0]), lean: [0.035, 0] },
      { wind: P([0.36, -0.22, 0.06], [-1.4, 0.2, 0.75]), hit: P([0.15, -0.18, -0.66], [-1.5, 0.08, 0]), end: P([0.03, -0.14, -1.1], [-1.57, 0, -0.75]), lean: [0, 0.024] },
    ],
    timing: [T(0.09, 0.08, 0.07, 0.22), T(0.1, 0.11, 0.08, 0.24), T(0.16, 0.09, 0.08, 0.32, 0.04)],
    spring: [1600, 64],
    trail: [[0, 1.26, 0], [0, 1.47, 0]],
  },
  // 건틀릿: 잽 → 훅 → 위에서 내려치기
  gauntlet: {
    rest: P([0.28, -0.34, -0.5], [0.25, 0, -0.12]),
    swings: [
      { wind: P([0.32, -0.3, -0.34], [0.35, 0.05, -0.2]), hit: P([0.2, -0.23, -0.76], [-0.1, 0.02, -0.08]), end: P([0.15, -0.21, -1.0], [-0.25, 0, 0]), lean: [0, 0.014] },
      { wind: P([0.52, -0.2, -0.38], [0.2, 0.85, -0.6]), hit: P([0.16, -0.22, -0.74], [0.1, 0.15, 0.05]), end: P([-0.1, -0.24, -0.9], [0, -0.55, 0.6]), lean: [0.035, 0] },
      { wind: P([0.22, 0.1, -0.48], [1.2, 0, 0]), hit: P([0.16, -0.2, -0.78], [0.1, 0, 0]), end: P([0.12, -0.52, -0.9], [-1.0, 0, 0]), lean: [0, -0.07] },
    ],
    timing: [T(0.06, 0.06, 0.05, 0.16), T(0.08, 0.08, 0.06, 0.2), T(0.15, 0.09, 0.07, 0.3, 0.04)],
    spring: [1700, 62],
    trail: [[0, 0.2, 0], [0, 0.25, 0]],
    trailK: 0.3,
  },
};

const REST: Record<string, Pose> = Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, v.rest]));

/** 무기별 꺼내기 */
const DRAWS: Record<string, [SwingDef, SwingTiming]> = {
  // 칼: 왼쪽 허리춤에서 몸을 가로질러 오른쪽 위로 뽑아 올려요
  blade: [drawArc(REST.blade, [[-0.26, -0.44, -0.44], [0.2, -0.08, -0.52]], [[-0.55, -0.4, -0.73], [0.55, 0.78, -0.3]]), T(0, 0.2, 0.12, 0.16)],
  twin: [drawArc(REST.twin, [[-0.22, -0.42, -0.42], [0.24, -0.1, -0.46]], [[-0.55, -0.4, -0.73], [0.55, 0.78, -0.3]]), T(0, 0.16, 0.1, 0.14)],
  // 낫: 아래에서 갈고리를 앞세워 크게 돌려 올려요
  scythe: [drawArc(REST.scythe, [[0.46, -0.56, -0.48], [0.34, -0.2, -0.58]], [[0.5, -0.35, -0.8], [0.25, 0.55, -0.8]], { flip: true }), T(0, 0.22, 0.12, 0.18)],
  // 해머: 아래에서 끌어 올려 어깨 높이에 무겁게 얹어요
  hammer: [drawArc(REST.hammer, [[0.4, -0.6, -0.44], [0.36, -0.12, -0.46]], [[0.25, -0.2, -0.95], [0.35, 0.9, 0.15]]), T(0, 0.26, 0.14, 0.2)],
  // 창: 아래에서 창끝을 들어 올려 앞을 겨눠요
  spear: [drawArc(REST.spear, [[0.34, -0.52, -0.2], [0.28, -0.3, -0.36]], [[0.1, -0.2, -0.97], [0, 0.65, -0.76]], { up: [0, 0, 1] }), T(0, 0.2, 0.12, 0.16)],
  // 건틀릿: 아래에서 주먹을 들어 올리며 꽉 쥐어요
  gauntlet: [drawArc(REST.gauntlet, [[0.3, -0.56, -0.42], [0.26, -0.24, -0.46]], [[0.1, 0.85, 0.45], [0.15, 0.97, -0.2]], { up: [0, 0, 1] }), T(0, 0.18, 0.1, 0.16)],
};

/**
 * 갈고리 일격 (무기별 마무리 동작)
 * 끌려가는 동안 첫 동작의 준비 자세로 힘을 모으고 있다가, 큐블릿과 만나는 순간 휘둘러요.
 * 동작이 둘이면 첫 동작이 끝나자마자 둘째 동작으로 이어져요.
 */
const FINISHERS: Record<string, { name: string; fin: SwingDef[]; timing: SwingTiming[] }> = {
  // 칼: 칼을 왼쪽 아래로 눕혀 겨누고 있다가, 몸을 가로질러 한 번에 베어 넘기는 발도술
  blade: {
    name: '발도 일섬',
    fin: [arc([[-0.24, -0.3, -0.48], [0.0, -0.16, -0.62], [0.48, -0.2, -0.5]], [[-0.75, 0.3, -0.55], [0.0, 0.25, -0.97], [0.82, 0.22, -0.3]], [-0.075, 0.01], { up: [0, 1, 0] })],
    timing: [T(0.05, 0.1, 0.12, 0.38)],
  },
  // 쌍날 단검: 오른쪽 위에서 한 번, 왼쪽 위에서 한 번, 눈 깜짝할 새 X자로
  twin: {
    name: '십자 난도',
    fin: [
      arc([[0.36, -0.12, -0.48], [0.04, -0.16, -0.6], [-0.42, -0.34, -0.46]], [[0.45, 0.75, -0.48], [-0.3, 0.55, -0.78], [-0.8, -0.32, -0.5]], [0.05, 0.015]),
      arc([[-0.36, -0.06, -0.46], [0.0, -0.16, -0.6], [0.44, -0.34, -0.46]], [[-0.5, 0.75, -0.43], [0.3, 0.55, -0.78], [0.8, -0.32, -0.5]], [-0.05, 0.015]),
    ],
    timing: [T(0.04, 0.07, 0.04, 0.02), T(0.05, 0.07, 0.06, 0.32)],
  },
  // 해머: 오른쪽 어깨 위로 높이 치켜들었다가 떨어지는 운석처럼 내리찍기
  hammer: {
    name: '운석 낙하',
    fin: [arc([[0.32, -0.2, -0.5], [0.06, -0.12, -0.62], [0.02, -0.44, -0.6]], [[0.3, 0.8, -0.5], [-0.05, 0.3, -0.95], [0, -0.62, -0.78]], [0, -0.12], { at: 0.5 })],
    timing: [T(0.07, 0.1, 0.09, 0.42, 0.03)],
  },
  // 창: 오른쪽 옆구리로 당겨 겨누고 있다가 몸을 실어 꿰뚫는 찌르기
  spear: {
    name: '천공',
    fin: [{ wind: P([0.36, -0.26, -0.06], [-1.38, 0.12, 0.4]), hit: P([0.14, -0.2, -0.76], [-1.52, 0.03, 0]), end: P([0.05, -0.16, -1.22], [-1.57, 0, -0.45]), lean: [0, 0.03] }],
    timing: [T(0.05, 0.09, 0.1, 0.36)],
  },
  // 낫: 오른쪽 위로 갈고리를 치켜든 채 버티다가, 반 바퀴를 크게 휘감아 거둬들이기
  scythe: {
    name: '사신의 원무',
    fin: [arc([[0.4, -0.3, -0.52], [0.06, -0.26, -0.6], [-0.5, -0.24, -0.4]], [[0.62, 0.3, -0.72], [0, 0.45, -0.89], [-0.8, 0.35, -0.45]], [0.08, 0], { flip: true })],
    timing: [T(0.05, 0.14, 0.1, 0.4)],
  },
  // 건틀릿: 주먹을 낮게 끌어당겨 웅크렸다가 하늘로 솟구치는 올려치기
  gauntlet: {
    name: '승천권',
    fin: [{ wind: P([0.24, -0.32, -0.5], [-0.9, 0, 0.15]), hit: P([0.16, -0.16, -0.8], [0.1, 0, 0]), end: P([0.12, 0.2, -0.74], [1.2, 0, -0.1]), lean: [0, 0.065] }],
    timing: [T(0.05, 0.08, 0.08, 0.34)],
  },
};

const STYLES: Record<string, Style> = Object.fromEntries(
  Object.entries(BASE).map(([k, v]) => [
    k,
    { ...v, draw: DRAWS[k][0], drawTiming: DRAWS[k][1], fin: FINISHERS[k].fin, finTiming: FINISHERS[k].timing, finName: FINISHERS[k].name },
  ]),
);

export const STYLE_NAMES = Object.keys(STYLES);

export function styleOf(model: string): Style {
  return STYLES[model] ?? STYLES.blade;
}

/** 무기·콤보별 시간 (게임 쪽 타격 판정도 이 값을 써요: 준비 + 베기의 절반 시점) */
export function swingTiming(model: string, combo: number): SwingTiming {
  const t = styleOf(model).timing;
  return t[combo % t.length];
}


const smooth = (u: number) => u * u * (3 - 2 * u);
const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** 회전의 차이를 회전 벡터로 (q0 → q1) */
function logRel(q0: THREE.Quaternion, q1: THREE.Quaternion, out: THREE.Vector3) {
  const d = q0.clone().invert().multiply(q1);
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const s = Math.sqrt(Math.max(0, 1 - d.w * d.w));
  const ang = 2 * Math.acos(Math.min(1, d.w));
  return s > 1e-6 ? out.set(d.x / s, d.y / s, d.z / s).multiplyScalar(ang) : out.set(0, 0, 0);
}

/**
 * 한 번의 휘두르기. 시작 자세(지금 칼이 있던 곳)를 기억해서 거기서부터 이어가요.
 *
 * 시간 흐름: 준비(감아올리기, 끝에 잠깐 힘 모으기) → 베기(점점 빨라져 타격 순간에 가장 빠름)
 *          → 기세(속도를 이어받아 천천히 멈춤) → 돌아오기
 * 베는 길은 준비·타격·끝 세 자세를 지나는 매끈한 2차 곡선이에요 (위치와 회전 모두).
 * 타격 순간 앞뒤로 속도가 그대로 이어져서 끊기지 않아요.
 */
export class SwingClip {
  readonly def: SwingDef;
  readonly tm: Required<SwingTiming>;
  private startP = new THREE.Vector3();
  private startQ = new THREE.Quaternion();
  private restP: THREE.Vector3;
  private restQ: THREE.Quaternion;
  private windP: THREE.Vector3;
  private windQ: THREE.Quaternion;
  private hitP: THREE.Vector3;
  private hitQ: THREE.Quaternion;
  private endP: THREE.Vector3;
  private endQ: THREE.Quaternion;
  /** 타격 자세 기준으로 준비·끝 자세까지의 회전 벡터 */
  private rw = new THREE.Vector3();
  private re = new THREE.Vector3();
  /** 타격 뒤 감속 곡선의 굽기 (타격 순간 속도가 이어지도록 계산) */
  private decay: number;
  private h: number;

  constructor(style: Style, combo: number, fromP: THREE.Vector3, fromQ: THREE.Quaternion) {
    // combo가 -1이면 꺼내기, -2·-3이면 갈고리 일격의 첫째·둘째 동작
    const fi = -2 - combo;
    this.def = combo === -1 ? style.draw : combo <= -2 ? style.fin[fi] : style.swings[combo % style.swings.length];
    const tm = combo === -1 ? style.drawTiming : combo <= -2 ? style.finTiming[fi] : style.timing[combo % style.timing.length];
    this.tm = { ...tm, hold: tm.hold ?? 0 };
    this.startP.copy(fromP);
    this.startQ.copy(fromQ);
    this.restP = new THREE.Vector3(...style.rest.p);
    this.restQ = quatOf(style.rest.r);
    this.windP = new THREE.Vector3(...this.def.wind.p);
    this.windQ = quatOf(this.def.wind.r);
    this.hitP = new THREE.Vector3(...this.def.hit.p);
    this.hitQ = quatOf(this.def.hit.r);
    this.endP = new THREE.Vector3(...this.def.end.p);
    this.endQ = quatOf(this.def.end.r);
    logRel(this.hitQ, this.windQ, this.rw);
    logRel(this.hitQ, this.endQ, this.re);
    this.h = this.def.at ?? 0.55;
    const t1 = this.tm.slash / 2;
    const t2 = this.tm.slash / 2 + this.tm.follow;
    this.decay = Math.max(2, (3 * this.h * t2) / ((1 - this.h) * t1));
  }

  get duration() {
    return this.tm.windup + this.tm.slash + this.tm.follow + this.tm.recover;
  }

  /** 타격 순간 (준비 + 베기의 절반) */
  get hitAt() {
    return this.tm.windup + this.tm.slash / 2;
  }

  /** 베기가 끝나고 기세가 다 빠지는 시점 */
  get settleAt() {
    return this.tm.windup + this.tm.slash + this.tm.follow;
  }

  /** 베는 길 위의 자세 (0 = 준비, h = 타격, 1 = 기세가 다 빠진 자세) */
  private pathAt(e: number, outP: THREE.Vector3, outQ: THREE.Quaternion) {
    const h = this.h;
    // 세 점을 지나는 2차 곡선 (라그랑주)
    const l0 = ((e - h) * (e - 1)) / h;
    const lh = (e * (e - 1)) / (h * (h - 1));
    const l1 = (e * (e - h)) / (1 - h);
    outP.set(0, 0, 0).addScaledVector(this.windP, l0).addScaledVector(this.hitP, lh).addScaledVector(this.endP, l1);
    // 회전도 타격 자세를 기준으로 같은 곡선을 따라가요
    const v = _x.set(0, 0, 0).addScaledVector(this.rw, l0).addScaledVector(this.re, l1);
    const ang = v.length();
    if (ang > 1e-6) outQ.setFromAxisAngle(v.divideScalar(ang), ang).premultiply(this.hitQ);
    else outQ.copy(this.hitQ);
  }

  /** t초 시점의 자세 (t는 무기 속도가 반영된 시간) */
  sample(t: number, outP: THREE.Vector3, outQ: THREE.Quaternion) {
    const { windup: W, hold: H, slash: S, follow: F, recover: R } = this.tm;
    if (t <= W) {
      // 감아올리기: 처음엔 빠르게, 준비 자세에 가까울수록 천천히 (힘이 실리는 느낌)
      const u = clamp01(t / Math.max(1e-3, W - H));
      const e = 1 - Math.pow(1 - smooth(u), 1.6);
      outP.lerpVectors(this.startP, this.windP, e);
      outQ.slerpQuaternions(this.startQ, this.windQ, e);
      if (H > 0 && t > W - H) {
        // 힘 모으기: 타격 반대쪽으로 아주 조금 더 끌어당겨요
        const k = Math.sin(((t - (W - H)) / H) * Math.PI * 0.5);
        outP.addScaledVector(_z.subVectors(this.windP, this.hitP).normalize(), 0.02 * k);
      }
      return;
    }
    const tau = t - W;
    if (tau <= S + F) {
      const t1 = S / 2;
      const t2 = S / 2 + F;
      const h = this.h;
      let e: number;
      if (tau <= t1) e = h * Math.pow(tau / t1, 3);
      else e = h + (1 - h) * (1 - Math.pow(1 - clamp01((tau - t1) / t2), this.decay));
      if (H > 0 && tau < t1) {
        // 힘 모은 만큼 당겨진 자리에서 풀려나요
        const k = 1 - tau / t1;
        this.pathAt(e, outP, outQ);
        outP.addScaledVector(_z.subVectors(this.windP, this.hitP).normalize(), 0.02 * k * k);
        return;
      }
      this.pathAt(e, outP, outQ);
      return;
    }
    const u = smoother(clamp01((tau - S - F) / R));
    outP.lerpVectors(this.endP, this.restP, u);
    outQ.slerpQuaternions(this.endQ, this.restQ, u);
  }

  /** 카메라 기울기: 타격 순간을 중심으로 종 모양으로 올라갔다 내려와요 */
  lean(t: number): [number, number] {
    const { windup: W, slash: S, follow: F } = this.tm;
    const u = (t - W + 0.05) / (S + F + 0.14);
    if (u <= 0 || u >= 1) return [0, 0];
    const b = Math.sin(Math.PI * Math.pow(u, 0.8)) ** 2;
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

  /** 일정한 빠르기로 움직이는 목표를 따라갈 때 늦어지는 시간 (초) */
  get lag() {
    return this.c / this.k;
  }

  setParams(k: number, c: number) {
    this.k = k;
    this.c = c;
  }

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
  update(clip: SwingClip | null, t: number, a: THREE.Vector3, b: THREE.Vector3, scale: number, lag = 0.022, k = 1) {
    if (!clip) {
      this.mesh.visible = false;
      return;
    }
    const { windup: W, slash: S, follow: F } = clip.tm;
    // 칼이 빠르게 지나간 구간만 남겨요: 베기 시작 ~ 기세의 앞부분
    const end = W + S + F * 0.6;
    const span = S * 0.95;
    const now = t - lag;
    const t1 = Math.min(now, end);
    const t0 = Math.max(W - 0.005, now - span);
    // 기세가 빠지면 꼬리가 칼끝 쪽으로 사라져요
    const fadeOut = now > W + S ? 1 - Math.min(1, (now - W - S) / (F + 0.08)) : 1;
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
    this.u.uK.value = k * fadeOut * Math.min(1, (t1 - t0) / (S * 0.3));
    this.mesh.visible = true;
  }
}
