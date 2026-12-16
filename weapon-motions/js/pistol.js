// KP-9: 이 프로젝트를 위해 새로 디자인한 9mm 권총.
// 옆모습 윤곽을 2D로 그려 둥근 모서리로 압출하고, 배출구·톱니·총구·탄창 구멍은
// CSG(불리언 빼기)로 깎아 낸다.
//
// 총 로컬 좌표: -Z가 총구 방향, +Y가 위, +X가 오른쪽. 단위는 미터.
// 윤곽은 밀리미터로 그린다: u = 슬라이드 뒤끝에서 앞으로, v = 총열 축에서 위로.
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const MM = 0.001;
const D2R = Math.PI / 180;

// 둥근 모서리 다각형 경로. pts: [[u, v, 반지름?], ...]
function polyPath(path, pts) {
  const n = pts.length;
  const P = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const corner = (i) => {
    const c = P[i], a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    const r = Math.min(pts[i][2] || 0, c.distanceTo(a) / 2, c.distanceTo(b) / 2);
    return {
      c, r,
      i: c.clone().add(a.clone().sub(c).normalize().multiplyScalar(r)),
      o: c.clone().add(b.clone().sub(c).normalize().multiplyScalar(r)),
    };
  };
  const cs = P.map((_, i) => corner(i));
  path.moveTo(cs[0].o.x, cs[0].o.y);
  for (let k = 1; k <= n; k++) {
    const q = cs[k % n];
    path.lineTo(q.i.x, q.i.y);
    if (q.r > 0) path.quadraticCurveTo(q.c.x, q.c.y, q.o.x, q.o.y);
  }
  return path;
}

// 옆모습 윤곽을 폭(width, mm)만큼 압출해서 총 좌표계로 돌린다.
function extrude(pts, width, bevel, holes = [], x = 0) {
  const shape = polyPath(new THREE.Shape(), pts);
  for (const h of holes) shape.holes.push(polyPath(new THREE.Path(), h));
  const depth = Math.max(0.2, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 10,
  });
  g.translate(0, 0, -depth / 2 + x);
  g.rotateY(Math.PI / 2);
  g.scale(MM, MM, MM);
  return g;
}

// 축 정렬 상자(mm). x: 좌우, v: 위아래, u: 앞뒤
function boxMM(x0, x1, v0, v1, u0, u1) {
  const g = new THREE.BoxGeometry((x1 - x0) * MM, (v1 - v0) * MM, (u1 - u0) * MM);
  g.translate(((x0 + x1) / 2) * MM, ((v0 + v1) / 2) * MM, (-(u0 + u1) / 2) * MM);
  return g;
}
function rboxMM(x0, x1, v0, v1, u0, u1, r) {
  const g = new RoundedBoxGeometry((x1 - x0) * MM, (v1 - v0) * MM, (u1 - u0) * MM, 2, r * MM);
  g.translate(((x0 + x1) / 2) * MM, ((v0 + v1) / 2) * MM, (-(u0 + u1) / 2) * MM);
  return g;
}
// u축(앞뒤)을 따라 놓인 원기둥
function cylU(r, v, u0, u1, seg = 28, x = 0) {
  const g = new THREE.CylinderGeometry(r * MM, r * MM, (u1 - u0) * MM, seg);
  g.rotateX(Math.PI / 2);
  g.translate(x * MM, v * MM, (-(u0 + u1) / 2) * MM);
  return g;
}

const ev = new Evaluator();
ev.attributes = ['position', 'normal'];
ev.useGroups = false;
function strip(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return g.index ? g.toNonIndexed() : g;
}
function carve(base, cutters) {
  let a = new Brush(strip(base));
  a.updateMatrixWorld();
  for (const c of cutters) {
    const b = new Brush(strip(c));
    b.updateMatrixWorld();
    a = ev.evaluate(a, b, SUBTRACTION);
  }
  return a.geometry;
}

// 슬라이드 옆면 각인
function engraving(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(210,214,220,0.55)';
  x.font = '700 64px "Chakra Petch", "Arial Narrow", sans-serif';
  x.textBaseline = 'middle';
  x.fillText(text, 8, 56);
  x.font = '500 26px "Chakra Petch", Arial, sans-serif';
  x.fillStyle = 'rgba(210,214,220,0.38)';
  x.fillText('9×19 · MADE FOR MOTION', 10, 104);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const MAT = {};
function materials() {
  if (MAT.slide) return MAT;
  MAT.slide = new THREE.MeshStandardMaterial({ color: 0x2c2f34, metalness: 0.72, roughness: 0.36 });
  MAT.frame = new THREE.MeshStandardMaterial({ color: 0x7d6a4f, metalness: 0.0, roughness: 0.74 });
  MAT.black = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.35, roughness: 0.5 });
  MAT.gold = new THREE.MeshStandardMaterial({ color: 0xc99d55, metalness: 1, roughness: 0.27 });
  MAT.brass = new THREE.MeshStandardMaterial({ color: 0xd6a94e, metalness: 1, roughness: 0.3 });
  MAT.copper = new THREE.MeshStandardMaterial({ color: 0xb8663c, metalness: 1, roughness: 0.34 });
  MAT.mag = new THREE.MeshStandardMaterial({ color: 0x33363b, metalness: 0.65, roughness: 0.42 });
  MAT.base = new THREE.MeshStandardMaterial({ color: 0x1e1f21, metalness: 0.0, roughness: 0.62 });
  MAT.bore = new THREE.MeshBasicMaterial({ color: 0x050505 });
  MAT.dotFront = new THREE.MeshBasicMaterial({ color: 0xff7a1a, toneMapped: false });
  MAT.dotRear = new THREE.MeshBasicMaterial({ color: 0xf4f1e6, toneMapped: false });
  return MAT;
}

function mesh(g, m) {
  const o = new THREE.Mesh(g, m);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

// ───────────── 탄창 ─────────────
// 원점: 탄창 위끝 중앙(급탄구). -Y: 탄창 아래쪽, -Z: 앞쪽
export const MAG_LEN = 0.117;
export function buildMag() {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'mag';
  const body = new RoundedBoxGeometry(0.0212, 0.106, 0.0312, 2, 0.0014);
  body.translate(0, -0.053, 0);
  g.add(mesh(body, M.mag));
  // 밑판: 앞쪽이 살짝 튀어나온 손잡이 모양
  const bp = new RoundedBoxGeometry(0.0238, 0.0112, 0.0352, 3, 0.0026);
  bp.translate(0, -0.1112, -0.0012);
  g.add(mesh(bp, M.base));
  const lip = new RoundedBoxGeometry(0.0202, 0.004, 0.006, 2, 0.0015);
  lip.translate(0, -0.1048, -0.0186);
  g.add(mesh(lip, M.base));
  // 맨 위 탄
  const round = new THREE.Group();
  const caseG = new THREE.CylinderGeometry(0.0048, 0.0049, 0.019, 20);
  caseG.rotateX(Math.PI / 2);
  caseG.translate(0, 0, -0.0005);
  round.add(mesh(caseG, M.brass));
  const tip = new THREE.SphereGeometry(0.0045, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  tip.scale(1, 1.6, 1);
  tip.rotateX(-Math.PI / 2);
  tip.translate(0, 0, -0.0098);
  round.add(mesh(tip, M.copper));
  round.position.set(0, -0.0035, 0.0);
  round.name = 'topRound';
  g.add(round);
  g.userData.round = round;
  return g;
}

// ───────────── 권총 ─────────────
export function buildPistol() {
  const M = materials();
  const root = new THREE.Group();
  root.name = 'KP-9';

  // 슬라이드
  const slidePts = [
    [0, -14, 0.6], [181, -14, 1.2], [186, -10, 1.0], [186, 8, 1.2], [180.5, 16, 2.4], [3.5, 16, 1.6], [0, 12, 1.0],
  ];
  let slideG = extrude(slidePts, 24, 1.5);
  const grooves = [];
  for (let i = 0; i < 8; i++) {
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(2.0 * MM, 23 * MM, 1.3 * MM);
      g.rotateX(-11 * D2R);
      g.translate(s * 12.05 * MM, 0.8 * MM, -(7 + i * 3.0) * MM);
      grooves.push(g);
    }
  }
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(2.0 * MM, 17 * MM, 1.1 * MM);
      g.rotateX(11 * D2R);
      g.translate(s * 12.05 * MM, 1.5 * MM, -(150 + i * 3.0) * MM);
      grooves.push(g);
    }
  }
  slideG = carve(slideG, [
    boxMM(-3.6, 14, 3.4, 22, 37, 79), // 배출구
    boxMM(-9.3, 9.3, -7.5, 13.0, 30.5, 81), // 배출구 안쪽 공간
    cylU(6.1, 0, 176, 190), // 총구 구멍
    cylU(3.5, -8.6, 177, 190, 20), // 리코일 가이드 구멍
    mergeGeometries(grooves.map((g) => g.toNonIndexed())),
  ]);
  slideG.computeBoundingSphere();
  const slide = new THREE.Group();
  slide.name = 'slide';
  slide.add(mesh(slideG, M.slide));

  // 가늠자(뒤)와 가늠쇠(앞): 위끝이 같은 높이(23mm)라 조준선이 맞는다
  slide.add(mesh(rboxMM(-6.3, 6.3, 15.4, 19.2, 7, 17.5, 0.8), M.black));
  slide.add(mesh(rboxMM(-6.3, -2.1, 18.4, 23, 8.5, 16.5, 0.6), M.black));
  slide.add(mesh(rboxMM(2.1, 6.3, 18.4, 23, 8.5, 16.5, 0.6), M.black));
  slide.add(mesh(rboxMM(-1.5, 1.5, 15.4, 23, 173.5, 179.5, 0.5), M.black));
  const dot = new THREE.CircleGeometry(0.00078, 16);
  for (const s of [-1, 1]) {
    const d = new THREE.Mesh(dot, M.dotRear);
    d.position.set(s * 0.0042, 0.0209, -0.00845);
    slide.add(d);
  }
  const fdot = new THREE.Mesh(new THREE.CircleGeometry(0.00092, 18), M.dotFront);
  fdot.position.set(0, 0.0204, -0.17345);
  slide.add(fdot);
  // 추출기, 뒷면 덮개
  slide.add(mesh(rboxMM(11.6, 12.5, 5, 8.6, 27, 37, 0.3), M.black));
  slide.add(mesh(rboxMM(-7, 7, -7, 9, -0.5, 0.4, 1.0), M.black));
  // 왼쪽 각인
  const eng = new THREE.Mesh(
    new THREE.PlaneGeometry(0.048, 0.012),
    new THREE.MeshStandardMaterial({ map: engraving('KP-9'), transparent: true, metalness: 0.4, roughness: 0.5, depthWrite: false })
  );
  eng.rotation.y = -Math.PI / 2;
  eng.position.set(-0.01212, -0.0035, -0.122);
  slide.add(eng);
  root.add(slide);

  // 총열: 금색 질화 코팅. 슬라이드가 뒤로 가면 잠깐 같이 가다가 뒤끝이 내려간다
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 0, -0.184);
  const barrel = new THREE.Group();
  barrel.position.set(0, 0, 0.184);
  barrelPivot.add(barrel);
  barrel.add(mesh(cylU(5.6, 0, 31, 184.2), M.gold));
  barrel.add(mesh(rboxMM(-8.6, 8.6, -4, 12.4, 31, 77, 0.8), M.gold));
  const bore = new THREE.Mesh(new THREE.CircleGeometry(0.0044, 24), M.bore);
  bore.rotation.y = Math.PI;
  bore.position.set(0, 0, -0.18425);
  barrel.add(bore);
  // 약실에 든 탄의 뒷면(슬라이드를 당기면 보인다)
  const chamber = new THREE.Group();
  const head = new THREE.CylinderGeometry(0.0049, 0.0049, 0.0012, 20);
  head.rotateX(Math.PI / 2);
  chamber.add(mesh(head, M.brass));
  const primer = new THREE.Mesh(new THREE.CircleGeometry(0.0021, 16), M.copper);
  primer.position.z = 0.00062;
  chamber.add(primer);
  chamber.position.set(0, 0, -0.0306);
  barrel.add(chamber);
  root.add(barrelPivot);
  const guide = mesh(cylU(3.0, -8.6, 172, 185, 16), M.black);
  root.add(guide);

  // 프레임(폴리머)
  const framePts = [
    [10, -14, 0.5], [-7, -14.4, 2], [-12.5, -17.5, 3], [-10, -21.5, 3], [3, -27, 8],
    [-4.2, -47, 30], [-15.5, -82, 30], [-21, -104, 4], [-23.5, -111, 3], [21, -114, 3], [25.5, -106, 4],
    [39.5, -72, 26], [44, -55, 18], [52, -40, 4], [56, -48, 3], [90, -48, 3], [96.5, -41, 6], [96.5, -29, 3],
    [104, -23.5, 3], [169, -23.5, 3], [173, -19, 2], [171, -14, 1],
  ];
  const guardHole = [[59, -27.5, 3], [85, -27.5, 5], [90.5, -33, 3], [89.5, -42.5, 2], [61, -42.5, 3], [58, -37, 3]];
  let frameG = extrude(framePts, 26, 2.4, [guardHole]);
  const magCut = new THREE.BoxGeometry(0.0228, 0.13, 0.0328);
  magCut.translate(0, -0.064, 0);
  magCut.rotateX(-20 * D2R);
  magCut.translate(0, -0.0145, -0.040);
  const rails = [120, 132, 144, 156].map((u) => boxMM(-15, 15, -26, -21.8, u, u + 3.2).toNonIndexed());
  frameG = carve(frameG, [magCut, mergeGeometries(rails)]);
  const frame = mesh(frameG, M.frame);
  frame.name = 'frame';
  root.add(frame);
  // 레일 옆 홈 띠, 슬라이드 멈치, 탄창 멈치, 분해 레버
  root.add(mesh(rboxMM(-13.9, -12.3, -19.5, -14.8, 60, 80, 0.6), M.black));
  root.add(mesh(rboxMM(-14.4, -12.4, -20.5, -16.5, 62, 70, 0.8), M.black));
  root.add(mesh(rboxMM(-14.2, -12, -34.5, -28.5, 50.5, 56.5, 1.2), M.black));
  for (const s of [-1, 1]) root.add(mesh(rboxMM(s > 0 ? 12.2 : -13.8, s > 0 ? 13.8 : -12.2, -21, -17, 86, 95, 0.7), M.black));

  // 방아쇠
  const trigPts = [[63.5, -26.5, 0.5], [68.5, -26.5, 0.5], [70, -31.5, 2.5], [68.8, -37.5, 2.5], [66.6, -42, 1.2], [64.6, -41.5, 1.0], [65.6, -37, 2.5], [65.2, -31.5, 2]];
  const trigG = extrude(trigPts, 5.6, 1.0);
  trigG.translate(0, 0.027, 0.066);
  const trigger = new THREE.Group();
  trigger.position.set(0, -0.027, -0.066);
  trigger.add(mesh(trigG, M.black));
  const safety = rboxMM(-0.9, 0.9, -38, -30, 66.2, 68.6, 0.4);
  safety.translate(0, 0.027, 0.066);
  trigger.add(mesh(safety, M.black));
  root.add(trigger);

  // 탄창 자리(손잡이 축을 따라 20도 기울어 있다)
  const magwell = new THREE.Group();
  magwell.position.set(0, -0.0145, -0.040);
  magwell.rotation.x = -20 * D2R;
  root.add(magwell);
  const mag = buildMag();
  magwell.add(mag);

  // 위치 표시용 소켓
  const mwDir = new THREE.Vector3(0, -1, 0).applyEuler(magwell.rotation);
  const sockets = {
    pivot: new THREE.Vector3(0, -0.052, -0.022), // 손목 근처: 회전의 중심
    grip: new THREE.Vector3(0.0, -0.055, -0.043), // 오른손 상자 끝
    support: new THREE.Vector3(-0.036, -0.074, -0.06), // 왼손 상자 끝
    muzzle: new THREE.Vector3(0, 0, -0.188),
    eject: new THREE.Vector3(0.006, 0.011, -0.058),
    sight: new THREE.Vector3(0, 0.0229, -0.012), // 조준선 위의 한 점
    mwTop: magwell.position.clone(),
    mwDir,
    slideGrab: new THREE.Vector3(0.004, 0.03, -0.008), // 슬라이드를 위에서 잡는 손 위치
  };

  const travel = 0.0285;
  const api = {
    root, slide, barrel, barrelPivot, trigger, magwell, mag, chamber, sockets,
    slideTravel: travel,
    setSlide(v) {
      slide.position.z = v * travel;
      // 총열: 3mm 함께 뒤로, 그다음 뒤끝이 살짝 내려간다
      const back = Math.min(v * travel, 0.0032);
      barrelPivot.position.z = -0.184 + back;
      const tilt = THREE.MathUtils.smoothstep(v * travel, 0.003, 0.009);
      barrel.rotation.x = 2.2 * D2R * tilt;
      guide.position.z = 0;
    },
    setTrigger(v) {
      trigger.rotation.x = -15 * D2R * v;
    },
  };
  api.setSlide(0);
  return api;
}

// 탄피(월드용)
export function buildCasingGeometry() {
  const g = new THREE.CylinderGeometry(0.0048, 0.0049, 0.019, 14, 1, false);
  g.rotateX(Math.PI / 2);
  return g;
}
export { materials };
