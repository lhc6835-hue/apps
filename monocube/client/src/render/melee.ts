// 1인칭 근접 무기 모델. 칼날은 +Y 방향, 손잡이가 원점 아래예요.
// 휘두를 때 남는 궤적(swing.ts의 trail)이 칼끝에 맞도록, 칼끝 위치는 무기마다 정해진 자리에 둬요.
import * as THREE from 'three';
import { Builder, type GunKit } from './guns';

export interface MeleeModel {
  root: THREE.Group;
  /** 계속 도는 부품 */
  spinners: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[];
  /** 숨 쉬듯 밝아졌다 어두워지는 빛 */
  pulse: { m: THREE.MeshBasicMaterial; base: THREE.Color }[];
}

export interface MeleeKit extends GunKit {
  /** 날 주위 번짐 (더하기 섞기, 깜빡임은 바깥에서) */
  aura: THREE.Material;
}

type B = Builder & { k: MeleeKit };

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** 손잡이: 감긴 띠, 빛 고리, 끝 장식 */
function hilt(b: B, top: number, len: number, r = 0.021, pommel = true) {
  const { M, M2, P, A } = b.k;
  const mid = top - len / 2;
  b.post(r, r * 1.08, len, P, 0, mid, 0, 12);
  const n = Math.max(3, Math.round(len / 0.03));
  for (let i = 0; i < n; i++) b.post(r * 1.12, r * 1.12, 0.006, M, 0, top - 0.015 - i * (len - 0.02) / (n - 1), 0, 12);
  b.post(r * 1.2, r * 1.2, 0.01, b.g(1.6), 0, top - len * 0.5, 0, 12);
  if (pommel) {
    b.post(r * 1.35, r * 0.9, 0.035, A, 0, top - len - 0.018, 0, 8);
    b.mesh(new THREE.OctahedronGeometry(r * 0.8, 0), b.g(2.2), 0, top - len - 0.045, 0);
  }
  b.post(r * 1.3, r * 1.3, 0.016, M2, 0, top - 0.004, 0, 8);
}

/** 위로 뻗은 칼날 모양 [x, y] (spine: 등 쪽 x, edge: 날 쪽 x, curve: 휨) */
function bladeShape(y0: number, y1: number, spine: number, edge: number, curve: number, tipBack = 0.3): [number, number][] {
  const pts: [number, number][] = [];
  const n = 10;
  const len = y1 - y0;
  const bend = (t: number) => curve * t * t;
  // 날 쪽 (아래 → 끝 직전)
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 0.86;
    pts.push([edge + bend(t), y0 + len * t]);
  }
  // 끝: 날 쪽에서 등 쪽으로 비스듬히 깎인 칼끝
  pts.push([spine * tipBack + bend(1), y1]);
  // 등 쪽 (끝 → 아래)
  for (let i = n; i >= 0; i--) {
    const t = (i / n) * 0.93;
    pts.push([spine + bend(t), y0 + len * t]);
  }
  return pts;
}

/** 에너지 블레이드: 살짝 휜 외날 검. 금속 등줄 + 빛나는 날 + 바깥 번짐, 각진 날밑 */
function energyBlade(b: B, L: number): MeleeModel {
  const { M, M2, A } = b.k;
  hilt(b, 0.06, 0.2);
  // 날밑: 양쪽으로 뻗은 각진 날개와 가운데 방출구
  b.flat([[-0.075, 0.062], [-0.03, 0.05], [0.03, 0.05], [0.085, 0.064], [0.07, 0.09], [0.03, 0.082], [-0.03, 0.082], [-0.062, 0.088]], 0.05, M2);
  b.flat([[-0.024, 0.08], [0.028, 0.08], [0.022, 0.104], [-0.018, 0.104]], 0.056, A);
  b.both((s) => b.slab(0.004, 0.012, 0.03, b.g(2), s * 0.06, 0.07, 0.0));
  b.slab(0.034, 0.004, 0.058, b.g(2.4), 0, 0.1, 0);
  const y0 = 0.1;
  const y1 = 0.085 + 1.0 * L;
  // 금속 등줄 (날의 뼈대)
  b.flat(bladeShape(y0, y1 - 0.03, -0.013, 0.002, -0.03), 0.012, M);
  // 빛나는 날
  b.flat(bladeShape(y0 + 0.01, y1, -0.002, 0.015, -0.03), 0.006, b.g(1.6));
  // 피홈 빛줄 (양면)
  b.both((s) => b.flat(bladeShape(y0 + 0.05, y1 - 0.3, -0.009, -0.006, -0.022, 1), 0.001, b.g(2.2), s * 0.0065, b.S, 0));
  // 바깥 번짐 (얇은 판)
  b.flat(bladeShape(y0 + 0.02, y1 + 0.01, -0.006, 0.026, -0.03), 0.002, b.k.aura, 0, b.S, 0);
  b.merge();
  return { root: b.root, spinners: [], pulse: [] };
}

/** 쌍날 단검: 두 갈래로 갈라진 날 사이로 전류가 흐르는 단검, 고리 끝장식 */
function twinDagger(b: B): MeleeModel {
  const { M, M2, A } = b.k;
  hilt(b, 0.04, 0.13, 0.019, false);
  // 고리 끝장식
  b.mesh(new THREE.TorusGeometry(0.03, 0.007, 6, 16), A, 0, -0.125, 0);
  b.mesh(new THREE.TorusGeometry(0.03, 0.0025, 4, 16), b.g(2), 0, -0.125, 0.008);
  // 날밑
  b.flat([[-0.05, 0.04], [0.05, 0.04], [0.035, 0.07], [-0.035, 0.07]], 0.042, M2);
  b.slab(0.07, 0.004, 0.046, b.g(2.2), 0, 0.068, 0);
  // 두 갈래 날
  b.both((s) => {
    const x0 = s * 0.016;
    b.flat([[x0 - 0.01, 0.07], [x0 + 0.01, 0.07], [x0 + s * 0.014 + 0.003 * s, 0.4], [x0 + s * 0.006, 0.6], [x0 - s * 0.006, 0.42]], 0.012, M);
    b.flat([[x0 + s * 0.006, 0.09], [x0 + s * 0.012, 0.09], [x0 + s * 0.02, 0.4], [x0 + s * 0.007, 0.59], [x0 + s * 0.004, 0.42]], 0.006, b.g(1.8));
  });
  // 날 사이 전류
  const arc = b.k.G(2.4);
  for (let i = 0; i < 5; i++) b.slab(0.022, 0.003, 0.002, arc, 0, 0.12 + i * 0.07, 0, b.S, 0, 0, (i % 2 ? 0.5 : -0.5));
  b.flat([[-0.012, 0.1], [0.012, 0.1], [0.016, 0.42], [0, 0.6], [-0.016, 0.42]], 0.002, b.k.aura, 0, b.S, 0);
  b.merge();
  return { root: b.root, spinners: [], pulse: [{ m: arc, base: arc.color.clone() }] };
}

/** 중력 해머: 육각 망치 머리, 양면 충격판, 머리 주위를 도는 중력 고리 */
function gravityHammer(b: B): MeleeModel {
  const { M, M2, A, P } = b.k;
  hilt(b, 0.06, 0.24, 0.022);
  // 긴 자루 (빛 띠가 감긴)
  b.post(0.017, 0.019, 0.3, M2, 0, 0.21, 0, 10);
  for (let i = 0; i < 3; i++) b.post(0.021, 0.021, 0.008, b.g(1.4), 0, 0.1 + i * 0.09, 0, 10);
  // 육각 머리 (옆으로 누운 육각기둥)
  const head = new THREE.CylinderGeometry(0.075, 0.075, 0.2, 6);
  b.mesh(head, M, 0, 0.42, 0, b.S, 0, 0, Math.PI / 2);
  // 양 끝 충격판
  b.both((s) => {
    b.mesh(new THREE.CylinderGeometry(0.082, 0.07, 0.03, 6), M2, s * 0.112, 0.42, 0, b.S, 0, 0, Math.PI / 2);
    b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 6), b.g(1.0), s * 0.128, 0.42, 0, b.S, 0, 0, Math.PI / 2);
    b.mesh(new THREE.TorusGeometry(0.066, 0.004, 4, 6), b.g(1.6), s * 0.098, 0.42, 0, b.S, 0, Math.PI / 2, 0);
  });
  // 머리 가운데 빛 띠와 위쪽 뿔
  b.mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.014, 6), b.h(2), 0, 0.42, 0, b.S, 0, 0, Math.PI / 2);
  b.flat([[-0.02, 0.49], [0.02, 0.49], [0.006, 0.56], [-0.006, 0.56]], 0.03, A);
  b.box(0.06, 0.05, 0.12, P, 0, 0.35, 0);
  b.merge();
  // 중력 고리 (머리 주위를 돌아요)
  const ring = new THREE.Group();
  ring.position.set(0, 0.42, 0);
  b.mesh(new THREE.TorusGeometry(0.12, 0.004, 4, 40), b.k.G(2), 0, 0, 0, ring, Math.PI / 2 + 0.35, 0, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.mesh(new THREE.OctahedronGeometry(0.012, 0), b.k.G(2.6), Math.cos(a) * 0.12, Math.sin(a) * 0.04, Math.sin(a) * 0.11, ring);
  }
  b.root.add(ring);
  return { root: b.root, spinners: [{ o: ring, axis: 'y', speed: 2.4 }], pulse: [] };
}

/** 이온 창: 마디진 긴 자루, 잎사귀 모양 창날과 옆날개, 창날 아래를 도는 이온 고리 */
function ionSpear(b: B): MeleeModel {
  const { M, M2, A } = b.k;
  hilt(b, 0.06, 0.32, 0.019);
  // 마디진 자루
  for (let i = 0; i < 6; i++) {
    b.post(0.015, 0.016, 0.16, M2, 0, 0.15 + i * 0.165, 0, 8);
    b.post(0.02, 0.02, 0.014, i % 2 ? A : b.g(1.4), 0, 0.235 + i * 0.165, 0, 8);
  }
  // 창날 받침
  b.post(0.03, 0.018, 0.07, A, 0, 1.13, 0, 6);
  // 옆날개
  b.both((s) => b.flat([[s * 0.02, 1.15], [s * 0.1, 1.2], [s * 0.085, 1.22], [s * 0.02, 1.2]], 0.012, M));
  // 잎사귀 창날 (금속 + 빛 테두리)
  const leaf: [number, number][] = [[0, 1.17], [0.045, 1.25], [0.04, 1.36], [0, 1.47], [-0.04, 1.36], [-0.045, 1.25]];
  b.flat(leaf, 0.016, M);
  b.along(new THREE.CatmullRomCurve3([V(0, 1.18), V(0.044, 1.25), V(0.04, 1.36), V(0, 1.47), V(-0.04, 1.36), V(-0.044, 1.25), V(0, 1.18)]), 0.0045, b.g(2.2), 40);
  b.flat([[0, 1.2], [0.01, 1.3], [0, 1.42], [-0.01, 1.3]], 0.018, b.h(2));
  b.flat([[0, 1.16], [0.058, 1.25], [0.052, 1.37], [0, 1.49], [-0.052, 1.37], [-0.058, 1.25]], 0.002, b.k.aura, 0, b.S, 0);
  b.merge();
  // 이온 고리
  const rings: THREE.Object3D[] = [];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    g.position.set(0, 1.02 + i * 0.06, 0);
    b.mesh(new THREE.TorusGeometry(0.035 + i * 0.008, 0.003, 4, 6), b.k.G(2.2), 0, 0, 0, g, Math.PI / 2, 0, 0);
    b.root.add(g);
    rings.push(g);
  }
  return { root: b.root, spinners: rings.map((o, i) => ({ o, axis: 'y' as const, speed: i ? -3 : 3 })), pulse: [] };
}

/** 플라즈마 낫: 초승달 날에 빛나는 안쪽 날, 날 뿌리의 수정 */
function plasmaScythe(b: B): MeleeModel {
  const { M, M2, A } = b.k;
  hilt(b, 0.06, 0.28, 0.02);
  b.post(0.016, 0.018, 0.86, M2, 0, 0.49, 0, 8);
  for (let i = 0; i < 4; i++) b.post(0.021, 0.021, 0.008, i % 2 ? A : b.g(1.4), 0, 0.2 + i * 0.18, 0, 8);
  // 날 뿌리
  b.box(0.07, 0.09, 0.04, A, -0.005, 0.93, 0);
  b.mesh(new THREE.OctahedronGeometry(0.022, 0), b.h(2.2), -0.005, 0.93, 0.024);
  // 초승달 날: 바깥 곡선 → 끝 → 안쪽 곡선
  const outer = new THREE.QuadraticBezierCurve(new THREE.Vector2(0.01, 0.99), new THREE.Vector2(-0.34, 1.13), new THREE.Vector2(-0.76, 0.72));
  const inner = new THREE.QuadraticBezierCurve(new THREE.Vector2(-0.76, 0.72), new THREE.Vector2(-0.38, 0.93), new THREE.Vector2(0.01, 0.89));
  const pts: [number, number][] = [...outer.getPoints(14), ...inner.getPoints(14).slice(1)].map((p) => [p.x, p.y]);
  b.flat(pts, 0.014, M);
  // 안쪽 날 (빛)
  const edge = new THREE.CatmullRomCurve3(inner.getPoints(14).map((p) => V(p.x, p.y - 0.004)));
  b.along(edge, 0.008, b.g(2), 30);
  // 등줄
  const spine = new THREE.CatmullRomCurve3(outer.getPoints(14).slice(0, 12).map((p) => V(p.x, p.y + 0.002)));
  b.along(spine, 0.005, b.h(1.6), 24);
  // 날 위 빛 새김
  for (let i = 0; i < 4; i++) {
    const p = inner.getPoint(0.2 + i * 0.17);
    b.slab(0.03, 0.004, 0.016, b.g(1.8), p.x, p.y + 0.04 + i * 0.004, 0, b.S, 0, 0, -0.35 + i * 0.12);
  }
  // 바깥 번짐
  const glow = [...outer.getPoints(14), ...inner.getPoints(14).slice(1)].map((p): [number, number] => [p.x * 1.03, p.y + (p.y - 0.9) * 0.1 - 0.01]);
  b.flat(glow, 0.002, b.k.aura, 0, b.S, 0);
  b.merge();
  return { root: b.root, spinners: [], pulse: [] };
}

/** 붕괴의 건틀릿: 겹판 팔뚝 보호대, 마디마디 갈라진 손가락, 손등의 붕괴 핵 */
function collapseGauntlet(b: B): MeleeModel {
  const { M, A } = b.k;
  const gold = new THREE.MeshStandardMaterial({ color: 0x8a6420, metalness: 1, roughness: 0.24 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1712, metalness: 0.7, roughness: 0.4 });
  // 팔뚝 보호대: 겹친 판 3장
  for (let i = 0; i < 3; i++) {
    b.box(0.13 - i * 0.006, 0.055, 0.125 - i * 0.006, i % 2 ? dark : gold, 0, -0.11 + i * 0.05, 0);
    b.slab(0.134 - i * 0.006, 0.004, 0.129 - i * 0.006, b.g(1.4), 0, -0.083 + i * 0.05, 0);
  }
  // 손등과 손바닥
  b.box(0.13, 0.1, 0.12, gold, 0, 0.07, 0);
  b.box(0.11, 0.07, 0.02, dark, 0, 0.07, -0.06);
  // 움켜쥔 손가락 4개: 손가락 뿌리 → 앞으로 꺾인 마디 → 아래로 말린 끝, 주먹 마디엔 빛나는 덮개
  for (let f = 0; f < 4; f++) {
    const x = -0.045 + f * 0.03;
    b.box(0.027, 0.034, 0.05, gold, x, 0.137, 0.012);
    b.box(0.026, 0.03, 0.044, dark, x, 0.16, -0.032);
    b.box(0.025, 0.036, 0.028, gold, x, 0.136, -0.062);
    b.box(0.029, 0.012, 0.034, A, x, 0.158, 0.016);
    b.slab(0.022, 0.003, 0.026, b.g(1.8), x, 0.165, 0.016);
  }
  // 엄지
  b.box(0.028, 0.06, 0.034, gold, -0.072, 0.1, -0.02, b.S, 0, 0, 0.5);
  // 손등 장갑판과 환기구
  b.flat([[-0.05, 0.03], [0.05, 0.03], [0.06, 0.1], [0, 0.12], [-0.06, 0.1]], 0.012, dark, 0.064);
  b.both((s) => b.slab(0.004, 0.04, 0.008, b.h(1.8), s * 0.068, 0.06, 0.03));
  b.merge();
  // 붕괴 핵: 손등 위에서 돌아요
  const core = new THREE.Group();
  core.position.set(0, 0.07, 0.08);
  b.mesh(new THREE.IcosahedronGeometry(0.018, 0), b.k.G(1.3), 0, 0, 0, core);
  b.mesh(new THREE.TorusGeometry(0.034, 0.0025, 4, 24), b.k.G(1.2), 0, 0, 0, core);
  b.root.add(core);
  b.root.scale.setScalar(1.35);
  return { root: b.root, spinners: [{ o: core, axis: 'z', speed: 2.5 }], pulse: [] };
}

export function buildMeleeModel(model: string, kit: MeleeKit, length: number): MeleeModel {
  const b = new Builder(kit) as B;
  b.root.rotation.order = 'YXZ';
  switch (model) {
    case 'twin':
      return twinDagger(b);
    case 'hammer':
      return gravityHammer(b);
    case 'spear':
      return ionSpear(b);
    case 'scythe':
      return plasmaScythe(b);
    case 'gauntlet':
      return collapseGauntlet(b);
    default:
      return energyBlade(b, length);
  }
}
