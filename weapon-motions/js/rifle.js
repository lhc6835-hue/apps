// KR-21: 이 프로젝트를 위해 새로 디자인한 5.56mm 돌격소총.
// 검은 알루미늄 몸통(위·아래 리시버, 총열 덮개, 레일) + 세이지색 폴리머(손잡이, 개머리판)
// + 모래색 곡선 탄창. 상자형 홀로그램 조준경을 얹었다.
// 장전 손잡이는 왼쪽 옆에 있고 쏠 때는 움직이지 않는다(노리쇠만 오간다).
//
// 총 로컬 좌표: -Z가 총구 방향, +Y가 위, +X가 오른쪽. 단위는 미터.
// 치수는 밀리미터: u = 리시버 뒤끝에서 앞으로, v = 총열 축에서 위로.
import * as THREE from 'three';
import { MM, D2R, extrude, extrudeU, boxMM, rboxMM, cylU, carve, merge, mesh } from './modelkit.js';
import { engraving } from './pistol.js';

export const RMAT = {};
function mats() {
  if (RMAT.recv) return RMAT;
  RMAT.recv = new THREE.MeshStandardMaterial({ color: 0x25272b, metalness: 0.55, roughness: 0.46 });
  RMAT.dark = new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0.3, roughness: 0.6 });
  RMAT.steel = new THREE.MeshStandardMaterial({ color: 0x2f3236, metalness: 0.8, roughness: 0.38 });
  RMAT.bolt = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 1, roughness: 0.3 });
  RMAT.furn = new THREE.MeshStandardMaterial({ color: 0x5d644f, metalness: 0, roughness: 0.78 });
  RMAT.optic = new THREE.MeshStandardMaterial({ color: 0x30343a, metalness: 0.35, roughness: 0.55 });
  RMAT.rubber = new THREE.MeshStandardMaterial({ color: 0x1c1d1e, metalness: 0, roughness: 0.92 });
  RMAT.mag = new THREE.MeshStandardMaterial({ color: 0x8b7454, metalness: 0, roughness: 0.72 });
  RMAT.magBase = new THREE.MeshStandardMaterial({ color: 0x6f5c42, metalness: 0, roughness: 0.75 });
  RMAT.brass = new THREE.MeshStandardMaterial({ color: 0xd6a94e, metalness: 1, roughness: 0.3 });
  RMAT.copper = new THREE.MeshStandardMaterial({ color: 0xb8663c, metalness: 1, roughness: 0.34 });
  RMAT.bore = new THREE.MeshBasicMaterial({ color: 0x050505 });
  RMAT.glass = new THREE.MeshStandardMaterial({ color: 0x86c8e0, metalness: 1, roughness: 0.06, transparent: true, opacity: 0.2, depthWrite: false });
  RMAT.reticle = new THREE.MeshBasicMaterial({ color: 0xff2b2b, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false });
  return RMAT;
}

// ───────────── 탄 ─────────────
// 5.56 탄피(병목형). 원점은 탄피 바닥 중앙, -Z가 앞.
function caseProfile() {
  return [
    [0, 0], [4.6, 0], [4.8, 0.4], [4.8, 1.0], [4.2, 1.3], [4.2, 2.6], [4.75, 3.1],
    [4.5, 36.5], [3.2, 39.6], [3.1, 44.7], [2.9, 45], [0, 45],
  ].map(([r, y]) => new THREE.Vector2(r * MM, y * MM));
}
export function buildRifleCasingGeometry() {
  const g = new THREE.LatheGeometry(caseProfile(), 14);
  g.rotateX(-Math.PI / 2);
  return g;
}
function cartridge() {
  const M = mats();
  const g = new THREE.Group();
  const c = new THREE.LatheGeometry(caseProfile(), 20);
  c.rotateX(-Math.PI / 2);
  g.add(mesh(c, M.brass));
  const bp = [[0, 44], [2.85, 44], [2.85, 49], [2.5, 52.5], [1.6, 55.3], [0.5, 56.8], [0, 57]].map(([r, y]) => new THREE.Vector2(r * MM, y * MM));
  const b = new THREE.LatheGeometry(bp, 20);
  b.rotateX(-Math.PI / 2);
  g.add(mesh(b, M.copper));
  return g;
}

// ───────────── 곡선 탄창 ─────────────
// 원점: 탄창 위끝 중앙. 탄창은 아래로 갈수록 앞으로 휜다(반지름 MAG_R 원호).
const MAG_R = 420, MAG_H = 29.5, MAG_LEN_MM = 165;
const MAG_TH = Math.asin(MAG_LEN_MM / MAG_R);
function magAt(len, off = 0) {
  // 중심선에서 len(mm)만큼 내려간 곳, 앞쪽으로 off(mm) 떨어진 점(u, v)과 접선·법선
  const th = Math.asin(Math.min(len, MAG_R * 0.99) / MAG_R);
  const c = [MAG_R - MAG_R * Math.cos(th), -MAG_R * Math.sin(th)];
  const n = [Math.cos(th), Math.sin(th)];
  return { p: [c[0] + n[0] * off, c[1] + n[1] * off], n, t: [Math.sin(th), -Math.cos(th)], th };
}
export const RMAG = {
  len: MAG_LEN_MM * MM,
  // 바닥판 아래 중심(탄창 로컬, 미터)
  bottom: (() => { const m = magAt(MAG_LEN_MM); return new THREE.Vector3(0, (m.p[1] + m.t[1] * 9) * MM, -(m.p[0] + m.t[0] * 9) * MM); })(),
  bottomDir: (() => { const m = magAt(MAG_LEN_MM); return new THREE.Vector3(0, m.t[1], -m.t[0]).normalize(); })(),
};
export function buildRifleMag() {
  const M = mats();
  const g = new THREE.Group();
  g.name = 'rmag';
  const N = 16;
  const front = [], rear = [];
  for (let i = 0; i <= N; i++) {
    const L = (MAG_LEN_MM * i) / N;
    // 위쪽 18mm는 탄이 나오는 입구라 살짝 좁다
    const h = L < 14 ? MAG_H - 3.5 : MAG_H;
    const a = magAt(L, h), b = magAt(L, -h);
    const r = i === 0 || i === N ? 2 : 10;
    front.push([a.p[0], a.p[1], r]);
    rear.push([b.p[0], b.p[1], r]);
  }
  // 입구 턱
  const pts = [[-MAG_H + 3.5, 0, 1.5], [MAG_H - 3.5, 0, 1.5], ...front.slice(1), ...rear.slice(1).reverse()];
  let body = extrude(pts, 22, 1.8);
  // 옆면 미끄럼 방지 홈(탄창 축에 수직)
  const grooves = [];
  for (let i = 0; i < 6; i++) {
    const m = magAt(96 + i * 10);
    for (const s of [-1, 1]) {
      const bx = new THREE.BoxGeometry(2.4 * MM, 2.2 * MM, 44 * MM);
      bx.rotateX(m.th);
      bx.translate(s * 11.2 * MM, m.p[1] * MM, -m.p[0] * MM);
      grooves.push(bx);
    }
  }
  // 앞뒤로 길게 파인 줄(강성 리브 사이)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const L = 24 + i * 15, m = magAt(L + 7.5);
      const bx = new THREE.BoxGeometry(2.2 * MM, 13 * MM, 5 * MM);
      bx.rotateX(m.th);
      const p = magAt(L + 7.5, -16).p;
      bx.translate(s * 11.2 * MM, p[1] * MM, -p[0] * MM);
      grooves.push(bx);
    }
  }
  body = carve(body, [merge(grooves)]);
  g.add(mesh(body, M.mag));
  // 바닥판
  const e = magAt(MAG_LEN_MM);
  const q = (o, d) => [e.p[0] + e.n[0] * o + e.t[0] * d, e.p[1] + e.n[1] * o + e.t[1] * d];
  const plate = [[...q(-MAG_H - 2, -4), 1], [...q(MAG_H + 3, -4), 1], [...q(MAG_H + 4.5, 5), 3], [...q(MAG_H + 1.5, 9.5), 3], [...q(-MAG_H - 1.5, 9.5), 3], [...q(-MAG_H - 3, 4), 3]];
  g.add(mesh(extrude(plate, 25.5, 2.4), M.magBase));
  // 맨 위 탄(엇갈려 쌓여 오른쪽으로 살짝)
  const round = cartridge();
  round.position.set(2.6 * MM, -5.2 * MM, 24 * MM);
  round.name = 'topRound';
  g.add(round);
  g.userData.round = round;
  return g;
}

// ───────────── 소총 ─────────────
export function buildRifle() {
  const M = mats();
  const root = new THREE.Group();
  root.name = 'KR-21';

  // 위 리시버: 노리쇠가 지나는 굴, 오른쪽 배출구, 왼쪽 장전 손잡이 홈
  let up = extrude([[0, -15, 1.5], [178, -15, 0.5], [178, 13.5, 0.5], [5, 13.5, 2], [0, 8, 2.5]], 25, 1.6);
  up = carve(up, [
    cylU(10.2, 0, 4, 176.5, 28),
    boxMM(5.5, 16, -5.5, 8.5, 72, 128),
    boxMM(-16, -8, 0.5, 7.5, 92, 176.5),
  ]);
  root.add(mesh(up, M.recv));
  // 탄피 막이(배출구 뒤)
  root.add(mesh(rboxMM(12, 17.5, 1, 12, 58, 70, 2), M.recv));
  // 위 레일(리시버~총열 덮개)
  let rail = rboxMM(-10.5, 10.5, 13, 21, 2, 466, 0.8);
  const slots = [];
  for (let u = 8; u < 461; u += 10) slots.push(boxMM(-12, 12, 18.2, 22, u, u + 5.2));
  rail = carve(rail, [merge(slots)]);
  root.add(mesh(rail, M.recv));

  // 노리쇠 뭉치(밝은 니켈색이라 배출구로 오가는 게 잘 보인다)
  const bolt = new THREE.Group();
  bolt.name = 'bolt';
  bolt.add(mesh(cylU(9.3, 0, 24, 128, 28), M.bolt));
  bolt.add(mesh(cylU(6.6, 0, 128, 137, 20), M.bolt));
  bolt.add(mesh(rboxMM(-3, 3, 7, 12.5, 80, 118, 1), M.steel));
  // 노리쇠 면에 물린 탄(약실 탄): 노리쇠가 물러나면 같이 끌려 나온다
  const chamber = cartridge();
  chamber.position.set(0, 0, -137 * MM);
  bolt.add(chamber);
  root.add(bolt);

  // 장전 손잡이(왼쪽, 쏠 때는 가만히 있다)
  const handle = new THREE.Group();
  handle.name = 'chargingHandle';
  handle.add(mesh(rboxMM(-18, -9, 1, 7, 162, 175, 1), M.dark));
  handle.add(mesh(rboxMM(-27.5, -17, -2.5, 10.5, 160, 176, 2.4), M.dark));
  for (let i = 0; i < 4; i++) handle.add(mesh(rboxMM(-28.6, -27, -1 + i * 3, 0.6 + i * 3, 161, 175, 0.4), M.recv));
  root.add(handle);

  // 아래 리시버: 탄창 구멍과 방아쇠울
  const lowerPts = [
    [16, -15, 1], [178, -15, 1], [181, -22, 3], [160, -30, 4], [159, -66, 1], [163, -73, 2.5], [87, -73, 2.5],
    [91, -66, 1], [91, -42, 3], [90, -57, 5], [60, -59, 5], [56, -44, 4], [18, -40, 5], [12, -24, 3],
  ];
  const guard = [[62, -41, 2], [86, -41, 2], [86, -52.5, 3], [64, -53.5, 3]];
  let low = extrude(lowerPts, 23, 1.8, [guard]);
  low = carve(low, [boxMM(-11.4, 11.4, -80, -13.5, 94, 155.5)]);
  root.add(mesh(low, M.recv));
  // 탄창 멈치(오른쪽), 노리쇠 멈치(왼쪽)
  root.add(mesh(rboxMM(11.2, 13.8, -32, -25, 84, 92, 1.1), M.steel));
  root.add(mesh(rboxMM(-14, -11.2, -29, -19, 92, 105, 1.1), M.steel));
  // 왼쪽 각인
  const eng = new THREE.Mesh(
    new THREE.PlaneGeometry(0.056, 0.014),
    new THREE.MeshStandardMaterial({ map: engraving('KR-21', '5.56×45 · SEMI / AUTO'), transparent: true, metalness: 0.4, roughness: 0.5, depthWrite: false })
  );
  eng.rotation.y = -Math.PI / 2;
  eng.position.set(-0.01162, -0.047, -0.126);
  root.add(eng);

  // 조정간(양쪽): 0 = 안전, 1 = 단발, 2 = 연발
  const selector = new THREE.Group();
  selector.position.set(0, -0.027, -0.036);
  const hub = new THREE.CylinderGeometry(4 * MM, 4 * MM, 28.6 * MM, 18);
  hub.rotateZ(Math.PI / 2);
  selector.add(mesh(hub, M.steel));
  for (const s of [-1, 1]) selector.add(mesh(rboxMM(s > 0 ? 11.8 : -14.6, s > 0 ? 14.6 : -11.8, -2.2, 2.2, -15, 1, 1.1), M.steel));
  root.add(selector);

  // 권총 손잡이
  let grip = extrude([[62, -36, 3], [60, -62, 10], [43, -127, 7], [10, -130, 7], [21, -64, 18], [16, -40, 4]], 28, 3);
  const gg = [];
  for (let i = 0; i < 6; i++) {
    const v = -76 - i * 8;
    for (const s of [-1, 1]) gg.push(boxMM(s > 0 ? 12.6 : -16, s > 0 ? 16 : -12.6, v, v + 2.4, 0, 80));
  }
  grip = carve(grip, [merge(gg)]);
  root.add(mesh(grip, M.furn));
  root.add(mesh(extrude([[43, -124, 4], [10, -127, 4], [9, -132, 3], [44, -130, 3]], 26, 1.5), M.dark));

  // 방아쇠
  const trig = extrude([[68, -38, 0.5], [73, -38, 0.5], [74.5, -43, 2.5], [73.3, -48, 2.5], [71, -52, 1.2], [69.2, -51.5, 1], [70.2, -47, 2.5], [69.6, -43, 2]], 5.4, 0.9);
  trig.translate(0, 0.036, 0.071);
  const trigger = new THREE.Group();
  trigger.position.set(0, -0.036, -0.071);
  trigger.add(mesh(trig, M.steel));
  root.add(trigger);

  // 총열 덮개: 팔각 단면, 옆과 아래에 긴 구멍
  const hgSec = [[-19, 13, 3], [19, 13, 3], [21.5, 7.5, 3], [21.5, -17, 7], [12, -27, 4], [-12, -27, 4], [-21.5, -17, 7], [-21.5, 7.5, 3]];
  let hg = extrudeU(hgSec, 179, 468, 1.4);
  const hc = [boxMM(-17.5, 17.5, -23, 9, 170, 480)];
  for (let i = 0; i < 6; i++) {
    const u0 = 214 + i * 40;
    hc.push(boxMM(15, 25, -11.5, -1.5, u0, u0 + 27), boxMM(-25, -15, -11.5, -1.5, u0, u0 + 27), boxMM(-4.5, 4.5, -31, -20, u0, u0 + 27));
  }
  hg = carve(hg, [merge(hc)]);
  root.add(mesh(hg, M.recv));

  // 총열, 소염기
  root.add(mesh(cylU(9, 0, 136, 472, 24), M.dark));
  root.add(mesh(cylU(8.1, 0, 470, 596, 24), M.dark));
  root.add(mesh(rboxMM(-12.5, 12.5, -13.5, 11, 468, 474, 1.5), M.steel));
  let comp = cylU(11.5, 0, 588, 642, 28);
  const cc = [cylU(4.3, 0, 618, 648, 18)];
  for (const u of [600, 612, 624]) cc.push(boxMM(-3, 3, 5, 14, u, u + 7.5));
  for (const s of [-1, 1]) cc.push(boxMM(s > 0 ? 6 : -14, s > 0 ? 14 : -6, -3.2, 3.2, 606, 634));
  comp = carve(comp, [merge(cc)]);
  root.add(mesh(comp, M.steel));
  const bore = new THREE.Mesh(new THREE.CircleGeometry(4.25 * MM, 20), M.bore);
  bore.position.set(0, 0, -0.63);
  root.add(bore);

  // 개머리판: 완충 튜브 + 뼈대형 몸통 + 고무 패드
  root.add(mesh(cylU(15.5, -2, -168, 2, 28), M.recv));
  const stockPts = [[-108, 16, 3], [-246, 21, 5], [-262, 26, 3], [-266, -92, 4], [-252, -96, 4], [-200, -52, 12], [-128, -22, 7], [-108, -20, 3]];
  const stockHole = [[-148, -7, 5], [-232, -2, 8], [-238, -62, 10], [-206, -40, 12]];
  root.add(mesh(extrude(stockPts, 38, 4, [stockHole]), M.furn));
  root.add(mesh(extrude([[-261, 27, 3], [-277, 28, 4], [-281, -95, 4], [-265, -98, 3]], 40, 3.5), M.rubber));

  // 조준경: 받침 + 상자형 후드 + 유리 + 붉은 점
  root.add(mesh(rboxMM(-12, 12, 20.5, 30, 126, 190, 1.5), M.recv));
  root.add(mesh(rboxMM(-17.5, -11, 22, 27.5, 150, 170, 1.6), M.steel));
  let hood = extrude([[128, 30, 2], [190, 30, 2], [190, 41, 2], [184.5, 78, 5], [156, 79, 4], [150, 74, 3], [149, 40, 1.5], [131, 39, 3], [128, 35, 2]], 40, 2.5);
  hood = carve(hood, [boxMM(-15, 15, 40, 69, 110, 210)]);
  root.add(mesh(hood, M.optic));
  // 굴 안쪽은 무광 검정으로 덮어 빛이 번들거리지 않게 한다
  const liner = new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.95, metalness: 0 });
  for (const [w, h, x, y, ry, rx] of [[0.04, 0.029, -0.0149, 0.0545, Math.PI / 2, 0], [0.04, 0.029, 0.0149, 0.0545, -Math.PI / 2, 0], [0.0298, 0.04, 0, 0.0401, 0, -Math.PI / 2], [0.0298, 0.04, 0, 0.0689, 0, Math.PI / 2]]) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), liner);
    pl.position.set(x, y, -0.17);
    pl.rotation.set(rx, ry, 0);
    root.add(pl);
  }
  for (const v of [32.5, 35.6]) root.add(mesh(rboxMM(-21.6, -19.4, v - 1.2, v + 1.2, 134, 141, 0.6), M.steel));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.0302, 0.0292), M.glass);
  glass.position.set(0, 0.0545, -0.177);
  glass.renderOrder = 2;
  root.add(glass);
  const ret = new THREE.Group();
  ret.add(new THREE.Mesh(new THREE.CircleGeometry(0.00062, 16), M.reticle));
  ret.add(new THREE.Mesh(new THREE.RingGeometry(0.0056, 0.0063, 48), M.reticle));
  for (let i = 0; i < 4; i++) {
    const tk = new THREE.Mesh(new THREE.PlaneGeometry(0.00068, 0.0016), M.reticle);
    const a = (i * Math.PI) / 2;
    tk.position.set(Math.sin(a) * 0.0068, Math.cos(a) * 0.0068, 0);
    tk.rotation.z = -a;
    ret.add(tk);
  }
  ret.position.set(0, 0.0545, -0.1766);
  ret.renderOrder = 1;
  root.add(ret);

  // 탄창 자리
  const magwell = new THREE.Group();
  magwell.position.set(0, -0.0135, -0.1245);
  root.add(magwell);
  const mag = buildRifleMag();
  magwell.add(mag);

  const mwDir = new THREE.Vector3(0, -1, 0);
  const sockets = {
    pivot: new THREE.Vector3(0, -0.045, -0.06),
    grip: new THREE.Vector3(0, -0.084, -0.036),
    support: new THREE.Vector3(-0.006, -0.046, -0.335),
    muzzle: new THREE.Vector3(0, 0, -0.644),
    eject: new THREE.Vector3(0.014, 0.002, -0.098),
    sight: new THREE.Vector3(0, 0.0545, -0.1766),
    mwTop: magwell.position.clone(),
    mwDir,
    chGrab: new THREE.Vector3(-0.031, 0.004, -0.168),
  };

  const travel = 0.072;
  const SEL = [0, 50, 100];
  const api = {
    root, bolt, handle, trigger, magwell, mag, chamber, selector, sockets, glass, reticle: ret,
    slideTravel: travel,
    setSlide(v, h = 0) {
      bolt.position.z = v * travel;
      handle.position.z = h * travel;
    },
    setTrigger(v) {
      trigger.rotation.x = -13 * D2R * v;
    },
    // a: 0~2 사이 실수(조정간 각도를 스프링으로 넘긴다)
    setSelector(a) {
      const i = Math.max(0, Math.min(1.999, a)), k = Math.floor(i), f = i - k;
      selector.rotation.x = (SEL[k] + (SEL[k + 1] - SEL[k]) * f) * D2R;
    },
  };
  api.setSlide(0);
  api.setSelector(2);
  return api;
}
