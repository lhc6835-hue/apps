// 1인칭 원거리 무기 모델. 옆모습 실루엣을 깎아 만든 몸통에 조준경, 방열판, 빛나는 홈, 움직이는 부품을 붙여요.
// 앞이 -Z, 위가 +Y. 손잡이가 원점 근처(z 0.1)에 와요.
// 안 움직이는 부품은 재질별로 한 덩어리로 합쳐서 그리기 횟수를 줄여요.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface GunKit {
  /** 어두운 금속 */
  M: THREE.Material;
  /** 조금 밝은 금속 */
  M2: THREE.Material;
  /** 무광 강화 플라스틱 (손잡이, 개머리) */
  P: THREE.Material;
  /** 무기 색이 살짝 도는 금속 (포인트 부품) */
  A: THREE.Material;
  /** 빛나는 재질 (k: 밝기) */
  G: (k: number) => THREE.MeshBasicMaterial;
}

export type Recoil = {
  /** 한 발 쐈을 때 가장 크게 밀리는 정도: 뒤로(m), 총구 들림(rad), 좌우(rad), 비틀림(rad) / 되돌아오는 빠르기(1 = 보통) */
  back: number;
  up: number;
  side: number;
  roll: number;
  snap: number;
};

export interface Gun {
  root: THREE.Group;
  muzzle: THREE.Vector3;
  /** 정조준하면 이 점이 화면 한가운데로 와요 (조준경 십자선) */
  sight: THREE.Vector3;
  /** 정조준할 때 조준경이 눈에서 떨어진 거리 */
  adsDist: number;
  /** 평소 들고 있는 자리 */
  rest: [number, number, number];
  recoil: Recoil;
  /** 쏠 때마다 뒤로 튀었다 돌아오는 부품 (노리쇠) */
  slide: THREE.Object3D | null;
  slideTravel: number;
  /** 쏘고 나서 펌프질하는 부품 (스캐터) */
  pump: THREE.Object3D | null;
  /** 쏠 때마다 한 칸씩 도는 탄창 (런처) */
  drum: THREE.Object3D | null;
  drumStep: number;
  /** 열이 오르면 펼쳐지는 날개 (스타폴) [오브젝트, 펼치는 방향 ±1] */
  wings: [THREE.Object3D, number][];
  /** 쏘고 나면 꺼졌다가 차례로 다시 충전되는 코일 */
  coils: THREE.Object3D[];
  /** 계속 도는 부품 (열이 오르면 더 빨리) */
  spinners: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[];
  /** 열이 오르면 밝아지는 홈 */
  heat: { m: THREE.MeshBasicMaterial; base: THREE.Color }[];
  /** 점사 남은 발 수 표시등 */
  counter: THREE.MeshBasicMaterial[];
  /** 에너지 셀 (숨 쉬듯 깜빡여요) */
  cell: THREE.MeshBasicMaterial;
}

// ─────────────────────────────────────────── 만들기 도구
export class Builder {
  /** 안 움직이는 부품 (나중에 합쳐요) */
  S = new THREE.Group();
  root = new THREE.Group();
  heat: Gun['heat'] = [];
  private gCache = new Map<number, THREE.MeshBasicMaterial>();
  private hCache = new Map<number, THREE.MeshBasicMaterial>();

  constructor(public k: GunKit) {
    this.root.add(this.S);
  }

  g(k: number) {
    let m = this.gCache.get(k);
    if (!m) this.gCache.set(k, (m = this.k.G(k)));
    return m;
  }

  /** 열이 오르면 밝아지는 빛 */
  h(k: number) {
    let m = this.hCache.get(k);
    if (!m) {
      m = this.k.G(k);
      this.hCache.set(k, m);
      this.heat.push({ m, base: m.color.clone() });
    }
    return m;
  }

  private put(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D, rx = 0, ry = 0, rz = 0) {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    parent.add(o);
    return o;
  }

  /** 옆모습 [z, y] 점들을 두께 w만큼 깎아 만든 판 (모서리는 살짝 깎아요) */
  side(pts: [number, number][], w: number, m: THREE.Material, x = 0, parent: THREE.Object3D = this.S, bevel = 0.004) {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
    const depth = Math.max(0.002, w - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 1, curveSegments: 4 });
    geo.rotateY(Math.PI / 2);
    geo.translate(-depth / 2, 0, 0);
    return this.put(geo, m, x, 0, 0, parent);
  }

  /** 앞모습 [x, y] 점들을 두께 d만큼 (칼날처럼 납작한 것) */
  flat(pts: [number, number][], d: number, m: THREE.Material, z = 0, parent: THREE.Object3D = this.S, bevel = 0.002) {
    const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const depth = Math.max(0.001, d - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 1, curveSegments: 6 });
    geo.translate(0, 0, -depth / 2);
    return this.put(geo, m, 0, 0, z, parent);
  }

  /** 위아래로 선 원통 (자루) */
  post(r1: number, r2: number, len: number, m: THREE.Material, x: number, y: number, z = 0, seg = 12, parent: THREE.Object3D = this.S) {
    return this.put(new THREE.CylinderGeometry(r1, r2, len, seg), m, x, y, z, parent);
  }

  /** 곡선을 따라가는 가는 관 (빛나는 날 끝) */
  along(curve: THREE.Curve<THREE.Vector3>, r: number, m: THREE.Material, seg = 24, parent: THREE.Object3D = this.S) {
    return this.put(new THREE.TubeGeometry(curve, seg, r, 5, false), m, 0, 0, 0, parent);
  }

  /** 아무 모양이나 */
  mesh(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.S, rx = 0, ry = 0, rz = 0) {
    return this.put(geo, m, x, y, z, parent, rx, ry, rz);
  }

  /** 모서리가 둥근 상자 */
  box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.S, rx = 0, ry = 0, rz = 0) {
    const r = Math.min(w, h, d) * 0.18;
    const geo = r > 0.0015 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d);
    return this.put(geo, m, x, y, z, parent, rx, ry, rz);
  }

  /** 각진 상자 (빛나는 홈, 얇은 판) */
  slab(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.S, rx = 0, ry = 0, rz = 0) {
    return this.put(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent, rx, ry, rz);
  }

  /** 앞뒤로 누운 원통 */
  tube(r1: number, r2: number, len: number, m: THREE.Material, z: number, y: number, x = 0, seg = 16, parent: THREE.Object3D = this.S, open = false) {
    return this.put(new THREE.CylinderGeometry(r1, r2, len, seg, 1, open), m, x, y, z, parent, Math.PI / 2);
  }

  /** 앞을 보는 고리 */
  ring(r: number, t: number, m: THREE.Material, z: number, y: number, x = 0, parent: THREE.Object3D = this.S, seg = 24) {
    return this.put(new THREE.TorusGeometry(r, t, 6, seg), m, x, y, z, parent);
  }

  /** 눈 쪽(+Z)을 보는 원판 (조준경 렌즈, 탄창 약실) */
  disc(r: number, m: THREE.Material, z: number, y: number, x = 0, parent: THREE.Object3D = this.S, seg = 20) {
    return this.put(new THREE.CircleGeometry(r, seg), m, x, y, z, parent);
  }

  /** 양옆에 같은 걸 하나씩 */
  both(fn: (sx: number) => void) {
    fn(1);
    fn(-1);
  }

  /** 옆면 환기구: 가는 빛 홈 n개 */
  vents(x: number, y: number, z0: number, z1: number, n: number, h: number, m: THREE.Material) {
    const step = (z1 - z0) / Math.max(1, n - 1);
    for (let i = 0; i < n; i++) this.both((s) => this.slab(0.003, h, 0.009, m, s * x, y, z0 + step * i));
  }

  /** 위에 솟은 방열판 n장 */
  fins(y: number, z0: number, z1: number, n: number, w: number, h: number, m: THREE.Material) {
    const step = (z1 - z0) / Math.max(1, n - 1);
    for (let i = 0; i < n; i++) this.box(w, h, 0.007, m, 0, y + h / 2, z0 + step * i);
  }

  /** 위쪽 레일: 홈이 파인 받침 */
  rail(y: number, z0: number, z1: number, w = 0.028) {
    const len = Math.abs(z1 - z0);
    this.box(w, 0.012, len, this.k.M2, 0, y, (z0 + z1) / 2);
    const n = Math.floor(len / 0.022);
    for (let i = 0; i < n; i++) this.slab(w + 0.004, 0.006, 0.008, this.k.M, 0, y + 0.007, Math.min(z0, z1) + 0.011 + i * 0.022);
  }

  /** 기울어진 손잡이와 방아쇠 */
  grip(z: number, y = -0.035, m = this.k.P) {
    this.side([[z - 0.03, y], [z + 0.03, y], [z + 0.06, y - 0.135], [z + 0.045, y - 0.15], [z, y - 0.15], [z - 0.022, y - 0.05]], 0.048, m);
    // 손가락 홈
    for (let i = 0; i < 3; i++) this.slab(0.05, 0.004, 0.01, this.k.M, 0, y - 0.05 - i * 0.032, z - 0.012 + i * 0.012, this.S, -0.38);
    // 방아쇠울과 방아쇠
    this.side([[z - 0.1, y], [z - 0.035, y], [z - 0.035, y - 0.01], [z - 0.088, y - 0.01], [z - 0.1, y - 0.055], [z - 0.11, y - 0.055]], 0.012, this.k.M2);
    this.box(0.01, 0.032, 0.008, this.k.A, 0, y - 0.022, z - 0.06, this.S, 0.25);
  }

  /** 홀로그램 조준기: 틀 + 빛나는 십자선. 십자선 위치를 돌려줘요 */
  holo(y: number, z: number, glow: THREE.Material): THREE.Vector3 {
    const { M, A } = this.k;
    this.box(0.034, 0.012, 0.06, M, 0, y + 0.006, z);
    this.both((s) => this.slab(0.004, 0.04, 0.01, A, s * 0.019, y + 0.032, z - 0.018));
    this.slab(0.042, 0.004, 0.012, A, 0, y + 0.054, z - 0.018);
    const ry = y + 0.032;
    this.ring(0.0065, 0.0012, glow, z - 0.019, ry, 0, this.S, 18);
    this.slab(0.0022, 0.0022, 0.001, glow, 0, ry, z - 0.019);
    return new THREE.Vector3(0, ry, z - 0.019);
  }

  /** 에너지 셀 탄창: 빛나는 창이 숨 쉬듯 깜빡여요 */
  cellMag(z: number, y: number, h = 0.1, tilt = 0.18) {
    const cell = this.k.G(1.5);
    const g = new THREE.Group();
    g.position.set(0, y, z);
    g.rotation.x = tilt;
    this.root.add(g);
    this.box(0.05, h, 0.056, this.k.P, 0, -h / 2, 0, g);
    this.slab(0.052, h * 0.55, 0.026, cell, 0, -h * 0.48, -0.006, g);
    this.box(0.054, 0.012, 0.06, this.k.M2, 0, -h, 0, g);
    return cell;
  }

  /** 개머리판 */
  stock(z: number, y: number, len = 0.16, m = this.k.P) {
    this.side([[z, y + 0.035], [z + len, y + 0.03], [z + len + 0.018, y], [z + len + 0.012, y - 0.085], [z + len - 0.035, y - 0.09], [z + 0.04, y - 0.03], [z, y - 0.03]], 0.046, m);
    this.slab(0.05, 0.08, 0.008, this.k.M, 0, y - 0.03, z + len + 0.014);
  }

  /** 안 움직이는 부품을 재질별로 한 덩어리로 */
  merge() {
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
    this.S.updateMatrixWorld(true);
    for (const o of [...this.S.children]) {
      if (!(o instanceof THREE.Mesh)) continue;
      let geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrix);
      if (geo.index) geo = geo.toNonIndexed();
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
      geo.clearGroups();
      const list = by.get(o.material as THREE.Material) ?? [];
      list.push(geo);
      by.set(o.material as THREE.Material, list);
      o.geometry.dispose();
      this.S.remove(o);
    }
    for (const [m, list] of by) {
      const geo = mergeGeometries(list);
      for (const g of list) g.dispose();
      if (geo) this.S.add(new THREE.Mesh(geo, m));
    }
  }
}

const empty = (b: Builder, cell: THREE.MeshBasicMaterial): Omit<Gun, 'muzzle' | 'sight' | 'adsDist' | 'rest' | 'recoil'> => ({
  root: b.root,
  slide: null,
  slideTravel: 0,
  pump: null,
  drum: null,
  drumStep: 0,
  wings: [],
  coils: [],
  spinners: [],
  heat: b.heat,
  counter: [],
  cell,
});

// ─────────────────────────────────────────── 무기별 모델
/** 펄스 라이플: 날렵한 기본 소총. 홀로 조준기, 옆면 환기구, 노리쇠 */
function pulseRifle(b: Builder): Gun {
  const { M, M2, A } = b.k;
  // 몸통 옆모습
  b.side([[0.16, 0.03], [0.12, 0.062], [-0.06, 0.062], [-0.1, 0.048], [-0.2, 0.048], [-0.2, -0.04], [-0.02, -0.045], [0.07, -0.04], [0.16, -0.035]], 0.07, M);
  // 앞쪽 덮개 (총열 감쌈)
  b.side([[-0.08, 0.058], [-0.36, 0.05], [-0.39, 0.03], [-0.39, -0.012], [-0.34, -0.03], [-0.08, -0.03]], 0.058, M2);
  b.vents(0.03, 0.022, -0.15, -0.33, 6, 0.026, b.h(1.6));
  // 옆 빛줄
  b.both((s) => b.slab(0.003, 0.006, 0.26, b.g(1.5), s * 0.036, 0.04, 0.0));
  b.both((s) => b.slab(0.003, 0.004, 0.2, b.g(1.2), s * 0.036, -0.022, 0.03));
  // 총열과 소염기
  b.tube(0.014, 0.016, 0.12, M, -0.43, 0.012);
  b.box(0.04, 0.038, 0.05, A, 0, 0.012, -0.5);
  b.both((s) => b.slab(0.003, 0.02, 0.006, b.h(2), s * 0.0205, 0.012, -0.49));
  b.both((s) => b.slab(0.003, 0.02, 0.006, b.h(2), s * 0.0205, 0.012, -0.505));
  b.ring(0.017, 0.003, b.g(2.2), -0.527, 0.012);
  // 레일과 조준기
  b.rail(0.068, 0.12, -0.2);
  const sight = b.holo(0.074, -0.02, b.g(3));
  // 손잡이, 탄창, 개머리
  b.grip(0.09);
  const cell = b.cellMag(-0.02, -0.04);
  b.stock(0.15, 0.0, 0.15);
  // 아래 손잡이 (앞손)
  b.box(0.034, 0.05, 0.03, b.k.P, 0, -0.055, -0.24, b.S, 0.15);
  // 노리쇠 (오른쪽 옆, 쏠 때마다 뒤로 철컥)
  const slide = new THREE.Group();
  slide.position.set(0.04, 0.028, 0.02);
  b.box(0.016, 0.02, 0.05, A, 0, 0, 0, slide);
  b.slab(0.004, 0.006, 0.03, b.g(2.2), 0.009, 0, 0, slide);
  b.root.add(slide);
  b.merge();
  return {
    ...empty(b, cell),
    slide,
    slideTravel: 0.035,
    muzzle: new THREE.Vector3(0, 0.012, -0.535),
    sight,
    adsDist: 0.3,
    rest: [0.21, -0.215, -0.4],
    recoil: { back: 0.028, up: 0.045, side: 0.012, roll: 0.025, snap: 1.2 },
  };
}

/** 스캐터 캐논: 굵은 두 총열, 방열판, 쏘고 나면 펌프질 */
function scatterCannon(b: Builder): Gun {
  const { M, M2, A, P } = b.k;
  b.side([[0.15, 0.04], [0.1, 0.075], [-0.12, 0.075], [-0.16, 0.05], [-0.16, -0.05], [0.0, -0.055], [0.08, -0.05], [0.15, -0.045]], 0.1, M);
  // 두 총열
  b.both((s) => {
    b.tube(0.025, 0.027, 0.3, M2, -0.3, 0.022, s * 0.028);
    b.ring(0.027, 0.004, A, -0.445, 0.022, s * 0.028);
    b.ring(0.02, 0.004, b.h(1.8), -0.452, 0.022, s * 0.028);
  });
  // 총구 판
  b.box(0.11, 0.07, 0.02, A, 0, 0.022, -0.43);
  // 위 덮개와 방열판
  b.box(0.086, 0.018, 0.22, M2, 0, 0.06, -0.27);
  b.fins(0.069, -0.17, -0.37, 8, 0.07, 0.02, M);
  b.vents(0.051, 0.03, -0.02, -0.12, 4, 0.04, b.h(1.5));
  // 탄 표시등 3개
  for (let i = 0; i < 3; i++) b.both((s) => b.box(0.006, 0.012, 0.012, b.g(2.4), s * 0.051, -0.02, 0.02 - i * 0.03));
  // 가늠쇠
  b.box(0.012, 0.02, 0.01, A, 0, 0.09, -0.4);
  b.box(0.036, 0.014, 0.012, A, 0, 0.088, -0.05);
  const sight = new THREE.Vector3(0, 0.1, -0.4);
  b.slab(0.004, 0.004, 0.004, b.g(4), 0, 0.1, -0.402);
  b.grip(0.08, -0.045);
  const cell = b.cellMag(-0.06, -0.05, 0.06, 0.05);
  b.stock(0.14, 0.01, 0.13);
  // 펌프 (앞손잡이)
  const pump = new THREE.Group();
  pump.position.set(0, -0.03, -0.27);
  b.box(0.1, 0.045, 0.12, P, 0, 0, 0, pump);
  for (let i = 0; i < 4; i++) b.slab(0.104, 0.004, 0.008, M, 0, -0.012, -0.045 + i * 0.03, pump);
  b.slab(0.102, 0.004, 0.09, b.g(1.4), 0, 0.012, 0, pump);
  b.root.add(pump);
  b.merge();
  return {
    ...empty(b, cell),
    pump,
    muzzle: new THREE.Vector3(0, 0.022, -0.46),
    sight,
    adsDist: 0.34,
    rest: [0.21, -0.22, -0.39],
    recoil: { back: 0.06, up: 0.14, side: 0.03, roll: 0.06, snap: 0.75 },
  };
}

/** 트윈 버스트: 짧고 각진 카빈. 위아래 두 총구, 점사 표시등, 도트 조준기 */
function twinCarbine(b: Builder): Gun {
  const { M, M2, A, P } = b.k;
  b.side([[0.13, 0.03], [0.1, 0.06], [-0.04, 0.06], [-0.12, 0.035], [-0.3, 0.035], [-0.33, 0.0], [-0.3, -0.04], [-0.05, -0.04], [0.06, -0.035], [0.13, -0.035]], 0.066, M);
  // 비스듬히 깎인 덮개
  b.side([[-0.04, 0.064], [-0.2, 0.052], [-0.26, 0.01], [-0.1, 0.01]], 0.07, M2);
  b.vents(0.036, 0.034, -0.08, -0.18, 5, 0.018, b.h(1.6));
  // 두 총구 (위아래)
  for (const y of [0.022, -0.012]) {
    b.tube(0.012, 0.013, 0.1, M2, -0.36, y);
    b.ring(0.014, 0.003, b.h(2), -0.41, y);
  }
  b.box(0.034, 0.07, 0.018, A, 0, 0.005, -0.39);
  // 도트 조준기 (짧은 통)
  b.rail(0.064, 0.08, -0.12, 0.024);
  b.box(0.022, 0.016, 0.04, M, 0, 0.078, -0.02);
  b.tube(0.016, 0.016, 0.055, A, -0.025, 0.1, 0, 18, b.S, true);
  b.ring(0.016, 0.003, M2, -0.053, 0.1);
  b.ring(0.016, 0.003, M2, 0.003, 0.1);
  b.disc(0.0022, b.g(4.5), -0.04, 0.1);
  const sight = new THREE.Vector3(0, 0.1, -0.04);
  // 점사 표시등 3개 (윗면 뒤쪽)
  const counter: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const m = b.k.G(2.2);
    counter.push(m);
    b.slab(0.012, 0.004, 0.012, m, 0, 0.063, 0.09 - i * 0.02);
  }
  b.grip(0.07);
  const cell = b.cellMag(-0.04, -0.035, 0.085, 0.1);
  // 접는 뼈대 개머리
  b.both((s) => b.slab(0.006, 0.01, 0.14, M2, s * 0.018, 0.018, 0.2));
  b.slab(0.006, 0.01, 0.14, M2, 0, -0.03, 0.2, b.S, -0.3);
  b.box(0.04, 0.085, 0.016, P, 0, -0.01, 0.27);
  b.both((s) => b.slab(0.003, 0.004, 0.2, b.g(1.4), s * 0.034, 0.045, 0.0));
  b.merge();
  return {
    ...empty(b, cell),
    counter,
    muzzle: new THREE.Vector3(0, 0.005, -0.42),
    sight,
    adsDist: 0.28,
    rest: [0.2, -0.21, -0.39],
    recoil: { back: 0.022, up: 0.035, side: 0.01, roll: 0.018, snap: 1.4 },
  };
}

/** 레일 랜스: 긴 저격총. 두 갈래 레일 사이에 코일, 망원 조준경 */
function railLance(b: Builder): Gun {
  const { M, M2, A } = b.k;
  b.side([[0.18, 0.03], [0.14, 0.06], [-0.06, 0.06], [-0.1, 0.04], [-0.24, 0.04], [-0.24, -0.035], [-0.02, -0.045], [0.08, -0.04], [0.18, -0.035]], 0.072, M);
  // 두 갈래 레일
  b.both((s) => {
    b.side([[-0.2, 0.036], [-0.76, 0.03], [-0.8, 0.012], [-0.76, -0.006], [-0.2, -0.012]], 0.012, A, s * 0.026);
    b.slab(0.003, 0.004, 0.52, b.h(1.6), s * 0.0335, 0.012, -0.48);
  });
  // 레일 사이 빛 심지
  b.tube(0.005, 0.005, 0.56, b.h(1.8), -0.5, 0.012, 0, 8);
  // 받침 지느러미
  b.both((s) => b.side([[-0.2, -0.02], [-0.3, -0.06], [-0.34, -0.06], [-0.28, -0.02]], 0.006, M2, s * 0.03));
  // 망원 조준경
  b.box(0.022, 0.02, 0.03, M2, 0, 0.07, 0.04);
  b.box(0.022, 0.02, 0.03, M2, 0, 0.07, -0.1);
  b.tube(0.021, 0.024, 0.2, M, -0.03, 0.098, 0, 20, b.S, true);
  b.ring(0.024, 0.004, A, -0.13, 0.098);
  b.ring(0.022, 0.004, A, 0.07, 0.098);
  // 들여다보는 십자선 (가운데는 비워서 과녁이 보여요)
  const xh = b.g(3);
  b.both((s) => b.slab(0.012, 0.0008, 0.0005, xh, s * 0.01, 0.098, 0.066));
  b.both((s) => b.slab(0.0008, 0.012, 0.0005, xh, 0, 0.098 + s * 0.01, 0.066));
  b.ring(0.016, 0.0007, b.g(2), 0.066, 0.098, 0, b.S, 28);
  b.disc(0.0012, b.g(5), 0.066, 0.098);
  const sight = new THREE.Vector3(0, 0.098, 0.066);
  b.both((s) => b.slab(0.003, 0.005, 0.3, b.g(1.5), s * 0.037, 0.03, -0.02));
  b.grip(0.1);
  const cell = b.cellMag(0.0, -0.04, 0.09, 0.12);
  // 볼받침이 있는 긴 개머리
  b.stock(0.17, 0.0, 0.2);
  b.box(0.036, 0.02, 0.1, b.k.P, 0, 0.05, 0.26);
  // 코일 4개 (쏘면 꺼졌다가 차례로 충전)
  const coils: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    g.position.set(0, 0.012, -0.32 - i * 0.12);
    b.ring(0.045, 0.006, b.k.G(2.4), 0, 0, 0, g, 6);
    b.ring(0.036, 0.003, M2, 0, 0, 0, g, 6);
    b.root.add(g);
    coils.push(g);
  }
  b.merge();
  return {
    ...empty(b, cell),
    coils,
    spinners: coils.map((o, i) => ({ o, axis: 'z' as const, speed: i % 2 ? 0.8 : -0.8 })),
    muzzle: new THREE.Vector3(0, 0.012, -0.82),
    sight,
    adsDist: 0.17,
    rest: [0.21, -0.22, -0.36],
    recoil: { back: 0.08, up: 0.13, side: 0.025, roll: 0.05, snap: 0.6 },
  };
}

/** 프리즘 빔: 세 갈퀴가 붙든 수정, 도는 고리, 옆구리 빛관 */
function prismBeam(b: Builder): Gun {
  const { M, M2, A, P } = b.k;
  b.side([[0.15, 0.025], [0.1, 0.058], [-0.12, 0.058], [-0.2, 0.03], [-0.22, 0.0], [-0.2, -0.035], [0.0, -0.045], [0.07, -0.04], [0.15, -0.035]], 0.07, M);
  b.tube(0.036, 0.05, 0.1, M2, -0.24, 0.012, 0, 6);
  b.ring(0.05, 0.005, A, -0.19, 0.012, 0, b.S, 6);
  // 세 갈퀴
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const cx = Math.cos(a) * 0.05;
    const cy = 0.012 + Math.sin(a) * 0.05;
    const prong = b.box(0.012, 0.012, 0.16, A, cx, cy, -0.35);
    prong.rotation.set(-Math.sin(a) * 0.2, Math.cos(a) * 0.2, 0);
    b.slab(0.004, 0.004, 0.06, b.h(2), cx * 0.86, 0.012 + (cy - 0.012) * 0.86, -0.42);
  }
  // 옆구리 빛관
  b.both((s) => {
    b.tube(0.007, 0.007, 0.26, b.h(1.5), -0.07, 0.02, s * 0.04, 8);
    b.tube(0.01, 0.01, 0.02, M2, 0.06, 0.02, s * 0.04, 8);
    b.tube(0.01, 0.01, 0.02, M2, -0.19, 0.02, s * 0.04, 8);
  });
  b.rail(0.064, 0.1, -0.1, 0.024);
  const sight = b.holo(0.07, -0.02, b.g(3));
  b.grip(0.08);
  const cell = b.cellMag(-0.03, -0.04, 0.08, 0.15);
  b.stock(0.14, 0.0, 0.12, P);
  // 수정과 도는 고리
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), b.h(1.6));
  crystal.scale.set(1, 1, 1.5);
  crystal.position.set(0, 0.012, -0.42);
  b.root.add(crystal);
  const rings: THREE.Object3D[] = [];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    g.position.set(0, 0.012, -0.42);
    g.rotation.y = i ? 0.9 : -0.9;
    b.ring(0.068 + i * 0.016, 0.0035, b.k.G(1.8), 0, 0, 0, g, 32);
    b.root.add(g);
    rings.push(g);
  }
  b.merge();
  return {
    ...empty(b, cell),
    spinners: [
      { o: crystal, axis: 'z', speed: 2.5 },
      { o: rings[0], axis: 'x', speed: -2.2 },
      { o: rings[1], axis: 'x', speed: 2.6 },
    ],
    muzzle: new THREE.Vector3(0, 0.012, -0.48),
    sight,
    adsDist: 0.3,
    rest: [0.21, -0.215, -0.4],
    recoil: { back: 0.006, up: 0.008, side: 0.004, roll: 0.006, snap: 1.5 },
  };
}

/** 노바 런처: 굵은 발사관, 쏠 때마다 한 칸 도는 탄창, 사다리 조준기 */
function novaLauncher(b: Builder): Gun {
  const { M, M2, A, P } = b.k;
  b.tube(0.062, 0.066, 0.5, M, -0.18, 0.025, 0, 20);
  b.tube(0.07, 0.07, 0.05, A, -0.42, 0.025, 0, 20);
  b.ring(0.064, 0.006, b.h(2.2), -0.447, 0.025, 0, b.S, 28);
  b.ring(0.05, 0.004, b.h(1.4), -0.447, 0.025, 0, b.S, 28);
  b.ring(0.067, 0.004, A, -0.08, 0.025, 0, b.S, 28);
  b.ring(0.067, 0.004, A, -0.3, 0.025, 0, b.S, 28);
  // 경고 줄무늬
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.slab(0.012, 0.004, 0.05, b.g(1.3), Math.cos(a) * 0.066, 0.025 + Math.sin(a) * 0.066, -0.36, b.S, 0, 0, a + Math.PI / 2);
  }
  // 몸통과 손잡이
  b.side([[0.18, 0.0], [0.18, -0.03], [-0.02, -0.04], [-0.06, -0.03], [-0.06, 0.0]], 0.06, M2);
  b.grip(0.1, -0.035);
  b.box(0.034, 0.09, 0.034, P, 0, -0.07, -0.25, b.S, 0.1);
  b.box(0.05, 0.03, 0.12, M, 0, 0.1, -0.12);
  // 사다리 조준기
  b.both((s) => b.box(0.006, 0.05, 0.008, A, s * 0.02, 0.12, -0.2));
  for (let i = 0; i < 3; i++) b.slab(0.04, 0.003, 0.004, i === 1 ? b.g(3) : A, 0, 0.105 + i * 0.016, -0.2);
  const sight = new THREE.Vector3(0, 0.121, -0.2);
  b.stock(0.16, 0.0, 0.14, P);
  const cell = b.k.G(1.5);
  b.slab(0.064, 0.02, 0.08, cell, 0, -0.02, 0.05);
  // 회전 탄창: 여섯 약실
  const drum = new THREE.Group();
  drum.position.set(0, 0.025, 0.12);
  b.tube(0.072, 0.072, 0.1, M2, 0, 0, 0, 6, drum);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.disc(0.016, b.k.G(i === 0 ? 2.6 : 1.4), 0.053, Math.sin(a) * 0.045, Math.cos(a) * 0.045, drum, 12);
    b.tube(0.018, 0.018, 0.104, M, 0, Math.sin(a) * 0.045, Math.cos(a) * 0.045, 10, drum);
  }
  b.root.add(drum);
  b.merge();
  return {
    ...empty(b, cell),
    drum,
    drumStep: Math.PI / 3,
    muzzle: new THREE.Vector3(0, 0.025, -0.46),
    sight,
    adsDist: 0.3,
    rest: [0.22, -0.24, -0.4],
    recoil: { back: 0.08, up: 0.16, side: 0.035, roll: 0.07, snap: 0.55 },
  };
}

/** 스타폴: 금빛 전설 총. 펼쳐지는 날개, 별 심장 주위를 도는 조각, 새겨진 빛줄 */
function starfall(b: Builder): Gun {
  const gold = new THREE.MeshStandardMaterial({ color: 0x8a6420, metalness: 1, roughness: 0.22 });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, metalness: 0.2, roughness: 0.45 });
  b.side([[0.16, 0.03], [0.12, 0.066], [-0.04, 0.066], [-0.12, 0.05], [-0.34, 0.04], [-0.38, 0.016], [-0.34, -0.02], [-0.04, -0.045], [0.07, -0.04], [0.16, -0.035]], 0.066, ivory);
  b.side([[0.1, 0.07], [-0.1, 0.07], [-0.2, 0.055], [-0.2, 0.035], [0.1, 0.04]], 0.07, gold);
  b.side([[-0.04, -0.035], [-0.3, -0.018], [-0.34, -0.03], [-0.05, -0.05]], 0.07, gold);
  // 새겨진 빛줄 (물결)
  b.both((s) => {
    for (let i = 0; i < 6; i++) b.slab(0.003, 0.004, 0.04, b.h(1.6), s * 0.034, 0.012 + (i % 2) * 0.012, 0.06 - i * 0.065, b.S, (i % 2 ? 0.3 : -0.3));
  });
  b.tube(0.014, 0.02, 0.12, gold, -0.42, 0.016);
  b.rail(0.074, 0.1, -0.16, 0.024);
  const sight = b.holo(0.08, -0.03, b.g(3.2));
  b.grip(0.09, -0.035, ivory);
  const cell = b.cellMag(-0.02, -0.04, 0.09, 0.16);
  b.stock(0.15, 0.0, 0.15, ivory);
  b.both((s) => b.slab(0.004, 0.01, 0.12, gold, s * 0.025, 0.0, 0.23));
  // 날개 (열이 오르면 펼쳐져요)
  const wings: [THREE.Object3D, number][] = [];
  b.both((s) => {
    const pv = new THREE.Group();
    pv.position.set(s * 0.036, 0.03, -0.06);
    b.side([[0.0, 0.0], [-0.22, 0.03], [-0.3, 0.012], [-0.16, -0.008], [0.0, -0.01]], 0.006, gold, 0, pv, 0.002);
    b.slab(0.0035, 0.004, 0.2, b.g(2), 0, 0.008, -0.12, pv, 0.06);
    b.root.add(pv);
    wings.push([pv, s]);
  });
  // 별 심장과 도는 조각
  const halo = new THREE.Group();
  halo.position.set(0, 0.016, -0.5);
  b.ring(0.05, 0.003, b.k.G(2.2), 0, 0, 0, halo, 32);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const sh = new THREE.Mesh(new THREE.TetrahedronGeometry(0.011, 0), b.g(2.6));
    sh.position.set(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0);
    halo.add(sh);
  }
  b.root.add(halo);
  const star = new THREE.Mesh(new THREE.IcosahedronGeometry(0.022, 0), b.h(2.4));
  star.position.set(0, 0.016, -0.5);
  b.root.add(star);
  b.merge();
  return {
    ...empty(b, cell),
    wings,
    spinners: [
      { o: halo, axis: 'z', speed: 1.6 },
      { o: star, axis: 'y', speed: 3 },
    ],
    muzzle: new THREE.Vector3(0, 0.016, -0.53),
    sight,
    adsDist: 0.3,
    rest: [0.21, -0.215, -0.4],
    recoil: { back: 0.026, up: 0.042, side: 0.012, roll: 0.03, snap: 1.2 },
  };
}

export function buildGun(model: string, kit: GunKit): Gun {
  const b = new Builder(kit);
  switch (model) {
    case 'scatter':
      return scatterCannon(b);
    case 'carbine':
      return twinCarbine(b);
    case 'rail':
      return railLance(b);
    case 'prism':
      return prismBeam(b);
    case 'launcher':
      return novaLauncher(b);
    case 'star':
      return starfall(b);
    default:
      return pulseRifle(b);
  }
}
