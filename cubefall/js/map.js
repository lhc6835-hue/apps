// 사이버펑크 교차로 맵: "네온 교차로 7구역".
// 밤, 비에 젖은 아스팔트, 네온 간판, 홀로그램 광고판, 머리 위를 지나는 모노레일.
// 가운데에는 계단으로 오르는 광장 단상과 회전하는 홀로그램 큐브 조형물이 있다.
//
// 충돌은 모두 축 정렬 상자(AABB)로 한다. 바닥 높이는 0.25m 격자 높이 지도에 미리 구워 둔다
// (플레이어·적·떨어지는 큐브가 같은 지도를 쓴다).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const AREA = 26.6; // 도로·인도 안쪽 경계(건물 앞면)
export const GATES = [
  { x: 0, z: -33.5, dir: [0, 1] },
  { x: 0, z: 33.5, dir: [0, -1] },
  { x: -33.5, z: 0, dir: [1, 0] },
  { x: 33.5, z: 0, dir: [-1, 0] },
];
export const AMMO_STATIONS = [
  { x: 23.6, z: -20.5 },
  { x: -23.6, z: 20.5 },
];
// 단상 계단 아래·위 지점(땅에 있는 적이 단상 위 플레이어를 쫓을 때 쓴다)
export const STAIRS = [
  { bottom: [0, -8.2], top: [0, -4.2] },
  { bottom: [0, 8.2], top: [0, 4.2] },
];

const rnd = (a, b) => a + Math.random() * (b - a);
let seed = 7;
const srnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + ((seed - 1) / 2147483646) * (b - a); };

// ───────── 텍스처 ─────────
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function asphaltTextures() {
  const N = 1024;
  const col = canvas(N, N), rough = canvas(N, N);
  const g = col.getContext('2d'), r = rough.getContext('2d');
  g.fillStyle = '#1b1c22'; g.fillRect(0, 0, N, N);
  r.fillStyle = '#b8b8b8'; r.fillRect(0, 0, N, N);
  // 자갈 알갱이
  for (let i = 0; i < 26000; i++) {
    const x = Math.random() * N, y = Math.random() * N, s = Math.random() * 2.2 + 0.4;
    const v = 20 + Math.random() * 26;
    g.fillStyle = `rgb(${v},${v},${v + 6})`; g.fillRect(x, y, s, s);
  }
  // 얼룩, 금
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = Math.random() * 2 + 0.5;
    g.beginPath(); let x = Math.random() * N, y = Math.random() * N; g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += rnd(-30, 30); y += rnd(-30, 30); g.lineTo(x, y); }
    g.stroke();
  }
  // 물웅덩이: 색은 더 어둡고 반들반들(거칠기 낮음)
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * N, y = Math.random() * N, rx = rnd(40, 140), ry = rx * rnd(0.4, 0.9);
    for (const [ctx, fill] of [[g, 'rgba(6,6,12,.55)'], [r, 'rgba(10,10,10,.92)']]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.random() * 3); ctx.beginPath();
      for (let a = 0; a <= 24; a++) { const t = (a / 24) * Math.PI * 2, k = 1 + 0.25 * Math.sin(t * 3 + i); ctx.lineTo(Math.cos(t) * rx * k, Math.sin(t) * ry * k); }
      ctx.fillStyle = fill; ctx.fill(); ctx.restore();
    }
  }
  // 전체적으로 젖은 느낌: 거칠기를 군데군데 낮춘다
  for (let i = 0; i < 300; i++) { r.fillStyle = `rgba(40,40,40,${Math.random() * 0.25})`; r.beginPath(); r.arc(Math.random() * N, Math.random() * N, rnd(10, 60), 0, 7); r.fill(); }
  const t1 = new THREE.CanvasTexture(col), t2 = new THREE.CanvasTexture(rough);
  for (const t of [t1, t2]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  t1.colorSpace = THREE.SRGBColorSpace;
  return { map: t1, roughnessMap: t2 };
}

// 도로 표시(차선, 횡단보도)는 바닥 위에 얇은 판으로 깐다
function markingTexture() {
  const N = 1024, c = canvas(N, N), g = c.getContext('2d');
  g.clearRect(0, 0, N, N);
  const S = N / 56; // 1m = S px (맵 56m를 한 장에)
  const m = (x) => (x + 28) * S;
  g.globalAlpha = 0.75;
  // 중앙 노란 겹선(남북, 동서) – 단상 근처는 비운다
  g.fillStyle = '#d9b21f';
  for (const off of [-0.12, 0.12]) {
    g.fillRect(m(off) - 0.06 * S, m(-26), 0.12 * S, (26 - 7.5) * S);
    g.fillRect(m(off) - 0.06 * S, m(7.5), 0.12 * S, (26 - 7.5) * S);
    g.fillRect(m(-26), m(off) - 0.06 * S, (26 - 7.5) * S, 0.12 * S);
    g.fillRect(m(7.5), m(off) - 0.06 * S, (26 - 7.5) * S, 0.12 * S);
  }
  // 흰 점선 차선
  g.fillStyle = '#cfd6dc';
  for (const L of [-4.5, 4.5]) {
    for (let p = -26; p < 26; p += 4) {
      if (Math.abs(p) < 9) continue;
      g.fillRect(m(L) - 0.07 * S, m(p), 0.14 * S, 2 * S);
      g.fillRect(m(p), m(L) - 0.07 * S, 2 * S, 0.14 * S);
    }
  }
  // 횡단보도 네 군데
  const zebra = (cx, cz, alongX) => {
    for (let k = -5; k <= 5; k++) {
      if (alongX) g.fillRect(m(cx + k * 0.9) - 0.25 * S, m(cz) - 1.6 * S, 0.5 * S, 3.2 * S);
      else g.fillRect(m(cx) - 1.6 * S, m(cz + k * 0.9) - 0.25 * S, 3.2 * S, 0.5 * S);
    }
  };
  zebra(0, -20, true); zebra(0, 20, true); zebra(-20, 0, false); zebra(20, 0, false);
  // 닳은 자국
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.8})`; g.fillRect(Math.random() * N, Math.random() * N, rnd(2, 10), rnd(2, 10)); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// 건물 벽: 창문 격자(일부만 불이 켜짐). 4m마다 반복.
function facadeTextures(tint) {
  const N = 256, c = canvas(N, N), e = canvas(N, N);
  const g = c.getContext('2d'), h = e.getContext('2d');
  g.fillStyle = tint; g.fillRect(0, 0, N, N);
  h.fillStyle = '#000'; h.fillRect(0, 0, N, N);
  for (let i = 0; i < 800; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`; g.fillRect(Math.random() * N, Math.random() * N, 3, 3); }
  const cols = 4, rows = 4, cw = N / cols, rh = N / rows;
  const lit = ['#ffcf8a', '#ffd9a8', '#8ee8ff', '#ff8ad8', '#b8a4ff', '#fff2c4'];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const wx = x * cw + cw * 0.18, wy = y * rh + rh * 0.22, ww = cw * 0.64, wh = rh * 0.5;
    g.fillStyle = '#0a0c12'; g.fillRect(wx, wy, ww, wh);
    if (Math.random() < 0.42) {
      const L = lit[(Math.random() * lit.length) | 0];
      h.fillStyle = L; h.globalAlpha = rnd(0.35, 1); h.fillRect(wx, wy, ww, wh);
      // 블라인드
      h.globalAlpha = 0.5; h.fillStyle = '#000';
      for (let k = 0; k < 5; k++) if (Math.random() < 0.5) h.fillRect(wx, wy + (k / 5) * wh, ww, wh / 12);
      h.globalAlpha = 1;
    }
    g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(wx - 2, wy + wh, ww + 4, 3);
  }
  const map = new THREE.CanvasTexture(c), em = new THREE.CanvasTexture(e);
  for (const t of [map, em]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
  return { map, emissiveMap: em };
}

function concreteTexture() {
  const N = 256, c = canvas(N, N), g = c.getContext('2d');
  g.fillStyle = '#5a5d66'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 4000; i++) { const v = 70 + Math.random() * 40; g.fillStyle = `rgba(${v},${v},${v + 8},.35)`; g.fillRect(Math.random() * N, Math.random() * N, 2, 2); }
  for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.18})`; g.fillRect(Math.random() * N, 0, rnd(4, 30), N); }
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(1, 1, N - 2, N - 2);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 경고 줄무늬(바리케이드), 컨테이너 골판
function stripeTexture(a, b) {
  const N = 128, c = canvas(N, N), g = c.getContext('2d');
  g.fillStyle = a; g.fillRect(0, 0, N, N);
  g.fillStyle = b;
  for (let i = -N; i < N * 2; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - N, N); g.lineTo(i - N, N); g.fill(); }
  for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`; g.fillRect(Math.random() * N, Math.random() * N, 3, 3); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 네온 간판 글씨: 테두리가 번지는 글로우 텍스트
export function neonSign(text, { color = '#2ef2ff', w = 512, h = 128, font = '700 84px "Black Han Sans","Chakra Petch",sans-serif', vertical = false, bg = 'rgba(8,6,16,.85)', border = true } = {}) {
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = color; g.lineWidth = 6; g.shadowColor = color; g.shadowBlur = 18; g.strokeRect(10, 10, w - 20, h - 20); }
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = color; g.fillStyle = color;
  const draw = () => {
    if (!vertical) g.fillText(text, w / 2, h / 2 + 4);
    else { const chars = [...text]; const step = (h - 40) / chars.length; chars.forEach((ch, i) => g.fillText(ch, w / 2, 20 + step * (i + 0.5))); }
  };
  for (const b of [30, 14]) { g.shadowBlur = b; draw(); }
  g.shadowBlur = 0; g.fillStyle = '#ffffff'; g.globalAlpha = 0.85; draw(); g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ───────── 상자 지오메트리(면 크기에 맞춘 UV, 여러 개를 합쳐도 텍스처 크기가 같다) ─────────
function boxGeo(w, h, d, tile = 4) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // 면 순서: +x, -x, +y, -y, +z, -z (각 4정점)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}

// 쇼윈도 안쪽: 따뜻한 실내 그라데이션 + 진열대 + 창살 + 사람 그림자
function shopTex(hue, wm) {
  const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const c = (l, a = 1) => `hsla(${(hue * 360) | 0},70%,${l}%,${a})`;
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c(30)); g.addColorStop(0.6, c(16)); g.addColorStop(1, c(6));
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,240,220,.55)'; x.fillRect(0, 6, W, 3);            // 천장 조명 띠
  for (let r = 0; r < 3; r++) {                                              // 진열대
    const y = 40 + r * 26; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, y + 14, W, 4);
    for (let k = 0; k < 26; k++) { x.fillStyle = `hsla(${(Math.random() * 360) | 0},60%,${40 + Math.random() * 25}%,.8)`; x.fillRect(k * 10 + Math.random() * 3, y + 4 + Math.random() * 3, 6, 10 - Math.random() * 4); }
  }
  x.fillStyle = 'rgba(0,0,0,.7)';                                            // 사람 그림자
  for (let k = 0; k < 2; k++) { const px = 30 + Math.random() * (W - 60); x.beginPath(); x.arc(px, 62, 8, 0, 7); x.fill(); x.fillRect(px - 11, 70, 22, 60); }
  const n = Math.max(2, Math.round(wm / 1.6));                               // 창살
  x.fillStyle = '#05070c'; for (let k = 0; k <= n; k++) x.fillRect(k * W / n - 3, 0, 6, H); x.fillRect(0, 0, W, 4); x.fillRect(0, H - 6, W, 6);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class CityMap {
  constructor(scene) {
    this.scene = scene;
    this.boxes = []; // 충돌 상자 {min:[x,y,z], max:[x,y,z], kind}
    this.buckets = new Map(); // 재질 이름 → 지오메트리 목록(마지막에 합친다)
    this.mats = {};
    this.anim = []; // 매 프레임 움직이는 것들(홀로그램, 깜빡이는 간판)
    this.lights = [];
    this.t = 0;
    this.buildMaterials();
    this.buildGround();
    this.buildBuildings();
    this.buildPlaza();
    this.buildMonorail();
    this.buildProps();
    this.buildGates();
    this.buildAmmoStations();
    this.flush();
    this.buildLights();
    this.buildSky();
    this.buildRain();
    this.bakeHeight();
  }

  // ── 재질 ──
  buildMaterials() {
    const M = this.mats;
    const asp = asphaltTextures();
    asp.map.repeat.set(9, 9); asp.roughnessMap.repeat.set(9, 9);
    M.asphalt = new THREE.MeshStandardMaterial({ map: asp.map, roughnessMap: asp.roughnessMap, roughness: 1, metalness: 0.15, envMapIntensity: 1.4 });
    M.sidewalk = new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.55, metalness: 0.05, color: 0x8a8ea0, envMapIntensity: 1.1 });
    const tints = ['#262833', '#2b2531', '#1f2a30', '#2d2a26'];
    M.facade = tints.map((tn) => { const f = facadeTextures(tn); return new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.7, metalness: 0.2 }); });
    M.concrete = new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.85, metalness: 0.05, color: 0x9a9caa });
    M.metal = new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.35, metalness: 0.8 });
    M.dark = new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.5, metalness: 0.6 });
    M.barrier = new THREE.MeshStandardMaterial({ map: stripeTexture('#c9c3b5', '#d0352a'), roughness: 0.6, metalness: 0.05 });
    M.hazard = new THREE.MeshStandardMaterial({ map: stripeTexture('#1a1a1e', '#e8b41c'), roughness: 0.5, metalness: 0.3 });
    M.container = [0x2a6f8a, 0x8a2a4a, 0x6a5a2a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.5 }));
    M.glass = new THREE.MeshStandardMaterial({ color: 0x0b1420, roughness: 0.08, metalness: 0.9, envMapIntensity: 2 });
    const neon = (hex, k = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: true });
    M.neonCyan = neon(0x2ef2ff); M.neonMagenta = neon(0xff2bd6); M.neonYellow = neon(0xffd23a); M.neonGreen = neon(0x5dff6a); M.neonRed = neon(0xff3b3b, 3.5); M.neonViolet = neon(0x8a5bff);
    M.lampWarm = neon(0xffb36b, 2.5);
  }

  add(matName, geo, x, y, z, ry = 0) {
    if (ry) geo.rotateY(ry);
    geo.translate(x, y, z);
    if (!this.buckets.has(matName)) this.buckets.set(matName, []);
    this.buckets.get(matName).push(geo);
    return geo;
  }
  // 바닥에 놓인 상자: (x,z) 중심, 바닥 높이 y0, 크기 w,h,d. collide면 충돌 상자로도 등록
  box(mat, x, z, w, h, d, { y0 = 0, collide = true, tile = 4, kind = 'solid' } = {}) {
    this.add(mat, boxGeo(w, h, d, tile), x, y0 + h / 2, z);
    if (collide) this.collider(x, z, w, h, d, y0, kind);
  }
  collider(x, z, w, h, d, y0 = 0, kind = 'solid') {
    this.boxes.push({ min: [x - w / 2, y0, z - d / 2], max: [x + w / 2, y0 + h, z + d / 2], kind });
  }
  flush() {
    for (const [name, list] of this.buckets) {
      const [base, idx] = name.split('#');
      let mat = this.mats[base];
      if (Array.isArray(mat)) mat = mat[+idx || 0];
      const g = mergeGeometries(list, false);
      const mesh = new THREE.Mesh(g, mat);
      const isNeon = mat.isMeshBasicMaterial;
      mesh.castShadow = !isNeon && base !== 'asphalt' && base !== 'facade';
      mesh.receiveShadow = !isNeon;
      this.scene.add(mesh);
    }
    this.buckets.clear();
  }

  // ── 바닥: 아스팔트 + 인도(살짝 높음) + 골목 ──
  buildGround() {
    const g = new THREE.PlaneGeometry(120, 120);
    g.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(g, this.mats.asphalt);
    ground.receiveShadow = true;
    this.scene.add(ground);
    const mk = new THREE.Mesh(new THREE.PlaneGeometry(56, 56).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: markingTexture(), transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    mk.position.y = 0.005; mk.receiveShadow = true;
    this.scene.add(mk);
    // 인도: 건물 앞 2.2m 띠, 높이 0.15(턱은 그냥 넘어간다)
    const H = 0.15, W = 2.2, A = AREA;
    for (const s of [-1, 1]) {
      for (const [x0, x1] of [[-A, -3.2], [3.2, A]]) {
        const cx = (x0 + x1) / 2, len = x1 - x0;
        this.box('sidewalk', cx, s * (A - W / 2), len, H, W, { kind: 'floor' });
        this.box('sidewalk', s * (A - W / 2), cx, W, H, len, { kind: 'floor' });
      }
    }
  }

  // ── 둘레 건물(벽 역할) ──
  buildBuildings() {
    const A = AREA;
    // 한쪽 변을 여러 동으로 나눈다. 가운데 6m는 골목(적이 나오는 균열 문)
    const side = (sgn, axis) => {
      const segs = [[-46, -3], [3, 46]];
      for (const [a0, a1] of segs) {
        let p = a0;
        while (p < a1 - 0.5) {
          const len = Math.min(a1 - p, srnd(7, 13));
          const h = srnd(14, 46), d = srnd(10, 16);
          const c = p + len / 2;
          const tint = (srnd() * 4) | 0;
          const off = sgn * (A + d / 2 + 0.01);
          if (axis === 'z') this.box(`facade#${tint}`, c, off, len, h, d);
          else this.box(`facade#${tint}`, off, c, d, h, len);
          // 1층 상가: 유리창 + 차양 + 간판
          this.shopFront(axis, sgn, c, len);
          // 옥상 구조물
          if (srnd() < 0.6) {
            const rw = len * srnd(0.3, 0.5), rd = d * 0.4;
            const rx = axis === 'z' ? c + srnd(-1, 1) : off, rz = axis === 'z' ? off : c + srnd(-1, 1);
            this.box('dark', rx, rz, axis === 'z' ? rw : rd, srnd(2, 5), axis === 'z' ? rd : rw, { y0: h, collide: false });
          }
          p += len;
        }
      }
    };
    side(-1, 'z'); side(1, 'z'); side(-1, 'x'); side(1, 'x');
    // 골목 양옆 벽과 바닥, 끝은 막힌 벽(균열 문 뒤)
    for (const g of GATES) {
      const ax = g.dir[0] !== 0; // 동서 골목
      for (const s of [-1, 1]) {
        if (ax) this.box('concrete', g.x - g.dir[0] * 0 + (g.x > 0 ? 3.5 : -3.5) * 0, s * 3.4, 14, 9, 0.8, { tile: 3 });
        else this.box('concrete', s * 3.4, g.z, 0.8, 9, 14, { tile: 3 });
      }
    }
  }

  shopFront(axis, sgn, c, len) {
    const A = AREA;
    const names = [
      ['큐브 라멘', '#ff2bd6'], ['NEON 24', '#2ef2ff'], ['편의점', '#5dff6a'], ['VOXEL BAR', '#8a5bff'], ['호텔 미러', '#ff3b3b'],
      ['CYBER CLINIC', '#2ef2ff'], ['노래방', '#ffd23a'], ['ARCADE', '#ff2bd6'], ['국수', '#ffb36b'], ['DATA 은행', '#5dff6a'], ['수리점', '#2ef2ff'], ['K-BBQ', '#ff3b3b'],
    ];
    const face = sgn * (A - 0.02);
    const put = (mesh, along, y, out = 0) => {
      if (axis === 'z') { mesh.position.set(along, y, face - sgn * out); mesh.rotation.y = sgn < 0 ? 0 : Math.PI; }
      else { mesh.position.set(face - sgn * out, y, along); mesh.rotation.y = sgn < 0 ? Math.PI / 2 : -Math.PI / 2; }
      this.scene.add(mesh);
    };
    // 유리 쇼윈도(빛나는 실내)
    const win = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.8, 2.4), new THREE.MeshStandardMaterial({ color: 0x05070c, emissive: 0xffffff, emissiveMap: shopTex(srnd(0, 1), len * 0.8), emissiveIntensity: 0.9, roughness: 0.12, metalness: 0.3, envMapIntensity: 0.35 }));
    put(win, c, 1.6, 0.01);
    // 간판
    const [txt, col] = names[(srnd() * names.length) | 0];
    const sw = Math.min(len * 0.75, 6.5);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 4), new THREE.MeshBasicMaterial({ map: neonSign(txt, { color: col }), color: new THREE.Color(1.8, 1.8, 1.8) }));
    put(sign, c, 3.5, 0.06);
    if (srnd() < 0.35) this.anim.push({ type: 'flicker', m: sign.material, base: 1.8, ph: srnd(0, 9) });
    // 세로 간판(서울 골목처럼)
    if (srnd() < 0.7) {
      const vt = ['오락실', '피시방', '사우나', '24시', '만화방', '전당포', '약국'][(srnd() * 7) | 0];
      const vc = ['#ff2bd6', '#2ef2ff', '#ffd23a', '#5dff6a', '#ff3b3b'][(srnd() * 5) | 0];
      const v = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 3.2), new THREE.MeshBasicMaterial({ map: neonSign(vt, { color: vc, w: 128, h: 448, vertical: true, font: '700 92px "Black Han Sans",sans-serif' }), color: new THREE.Color(1.7, 1.7, 1.7), side: THREE.DoubleSide }));
      const along = c + (srnd() < 0.5 ? -1 : 1) * len * 0.42;
      put(v, along, 6.2, 0.7);
      v.rotation.y += Math.PI / 2;
    }
    // 차양(네온 띠)
    const aw = new THREE.Mesh(new THREE.BoxGeometry(len * 0.9, 0.06, 0.9), this.mats.dark);
    put(aw, c, 2.95, 0.45);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(len * 0.9, 0.04, 0.04), [this.mats.neonCyan, this.mats.neonMagenta, this.mats.neonYellow][(srnd() * 3) | 0]);
    put(strip, c, 2.92, 0.9);
  }

  // ── 가운데 광장 단상(높이 1m) + 계단 + 홀로그램 큐브 ──
  buildPlaza() {
    const S = 10, H = 1.0;
    // 단상을 네 조각으로(계단 자리를 비운다)
    this.box('concrete', -3.25, 0, 3.5, H, S, { tile: 2 });
    this.box('concrete', 3.25, 0, 3.5, H, S, { tile: 2 });
    this.box('concrete', 0, -3.25, 3, H, 3.5, { tile: 2 });
    this.box('concrete', 0, 3.25, 3, H, 3.5, { tile: 2 });
    this.box('concrete', 0, 0, 3, H, 3, { tile: 2 });
    // 테두리 네온
    for (const s of [-1, 1]) {
      this.add('neonCyan', new THREE.BoxGeometry(S, 0.05, 0.05), 0, H - 0.02, s * (S / 2 + 0.01));
      this.add('neonCyan', new THREE.BoxGeometry(0.05, 0.05, S), s * (S / 2 + 0.01), H - 0.02, 0);
    }
    // 계단: 북·남, 4칸(0.25m씩)
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const h = (k + 1) * 0.25;
        const z = s * (S / 2 + 1.5 - k * 0.5 - 0.25);
        this.box('concrete', 0, z, 3, h, 0.5, { tile: 2, kind: 'floor' });
      }
      this.add('neonYellow', new THREE.BoxGeometry(3, 0.03, 0.03), 0, 0.27, s * (S / 2 + 1.75));
    }
    // 조형물 받침대(엄폐물 역할)
    this.box('dark', 0, 0, 1.8, 0.9, 1.8, { y0: H });
    this.add('neonMagenta', new THREE.BoxGeometry(1.84, 0.05, 1.84), 0, H + 0.88, 0);
    // 홀로그램 큐브: 선으로 된 큰 큐브 + 안쪽에 도는 작은 큐브들
    const holo = new THREE.Group();
    holo.position.set(0, H + 3.4, 0);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2.2, 2.2, 2.2)), new THREE.LineBasicMaterial({ color: new THREE.Color(0x2ef2ff).multiplyScalar(3), transparent: true, opacity: 0.9 }));
    holo.add(edges);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.1, 2.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2ef2ff).multiplyScalar(0.6), transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    holo.add(inner);
    const small = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(i % 2 ? 0xff2bd6 : 0x2ef2ff).multiplyScalar(2.5), transparent: true, opacity: 0.85 }));
      holo.add(m); small.push(m);
    }
    this.scene.add(holo);
    this.anim.push({ type: 'holo', g: holo, small, edges });
    // 빔: 받침대에서 위로
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 2.2, 24, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2ef2ff).multiplyScalar(0.8), transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beam.position.set(0, H + 1.95, 0);
    this.scene.add(beam);
  }

  // ── 머리 위 모노레일(지나가는 열차) ──
  buildMonorail() {
    const z = -13, y = 8;
    this.add('dark', boxGeo(100, 0.8, 1.6), 0, y, z);
    this.add('neonMagenta', new THREE.BoxGeometry(100, 0.05, 0.05), 0, y - 0.42, z - 0.8);
    this.add('neonMagenta', new THREE.BoxGeometry(100, 0.05, 0.05), 0, y - 0.42, z + 0.8);
    for (const x of [-15, 15]) {
      this.box('concrete', x, z, 1.3, y - 0.4, 1.3, { tile: 2 });
      this.box('hazard', x, z, 1.34, 1.2, 1.34, { collide: false, tile: 1 });
      this.add('dark', boxGeo(3.2, 0.6, 1.8), x, y - 0.6, z);
    }
    // 열차: 여섯 칸, 창문이 빛난다
    const train = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0xc8ccd6, roughness: 0.3, metalness: 0.7 });
    const win = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xbfefff).multiplyScalar(2.2) });
    for (let i = 0; i < 6; i++) {
      const car = new THREE.Mesh(new THREE.BoxGeometry(9.4, 2.4, 2.6), body);
      car.position.set(i * 9.8, 1.6, 0);
      car.castShadow = true;
      train.add(car);
      for (const s of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 0.8), win);
        w.position.set(i * 9.8, 1.9, s * 1.31);
        w.rotation.y = s > 0 ? 0 : Math.PI;
        train.add(w);
      }
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.12, 2.64), this.mats.neonMagenta);
      stripe.position.set(i * 9.8, 0.9, 0);
      train.add(stripe);
    }
    train.position.set(-200, y, z);
    this.scene.add(train);
    this.train = { g: train, x: -200, wait: 6 };
  }

  // ── 엄폐물과 소품 ──
  buildProps() {
    // 콘크리트 방호벽(줄무늬)
    const jersey = [[-8, 15, 3, 0], [9, 12, 3, 1], [-16, -3, 3, 1], [17, 4, 3, 0], [-6, -18, 3, 0], [7, -20, 3, 0], [20, -9, 3, 1], [-20, 9, 3, 1], [-11, 6, 2.2, 0], [12, -5, 2.2, 1]];
    for (const [x, z, L, rot] of jersey) this.box('barrier', x, z, rot ? 0.6 : L, 0.95, rot ? L : 0.6, { tile: 1 });
    // 화물 컨테이너(높은 엄폐물)
    this.box('container#0', -19, -17, 2.4, 2.6, 6, { tile: 2 });
    this.box('container#1', 19, 17, 6, 2.6, 2.4, { tile: 2 });
    this.box('container#2', 19, 19.8, 2.4, 2.6, 2.4, { y0: 0, tile: 2 });
    for (const [x, z, rx] of [[-19, -17, 0], [19, 17, 1]]) {
      // 컨테이너 위 경고등
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.3), this.mats.neonRed);
      l.position.set(x, 2.7, z); this.scene.add(l);
      this.anim.push({ type: 'blink', m: l, ph: rx });
    }
    // 포장마차(분홍 차양, 따뜻한 불빛)
    this.stall(-17, 13);
    this.stall(16, -16, Math.PI / 2);
    // 주차된 차 두 대(바닥 네온)
    this.car(15, -2, true, 0x2ef2ff);
    this.car(-13, -12, false, 0xff2bd6);
    // 나무 상자 더미
    for (const [x, z, n] of [[-21.5, 18, 3], [22, -13, 2], [9, 21.5, 2], [-9, -22, 3]]) {
      for (let i = 0; i < n; i++) this.box('container#2', x + (i % 2) * 1.1 - 0.5, z + ((i / 2) | 0) * 1.1, 1, 1, 1, { tile: 1 });
      if (n === 3) this.box('container#0', x, z + 0.3, 1, 1, 1, { y0: 1, tile: 1 });
    }
    // 자판기(인도 위, 벽에 붙음)
    for (const [x, z, ry, c] of [[-10, -25.2, 0, 0x2ef2ff], [-8.8, -25.2, 0, 0xff2bd6], [11, 25.2, Math.PI, 0xffd23a], [25.2, 9, -Math.PI / 2, 0x5dff6a], [-25.2, -9, Math.PI / 2, 0x2ef2ff]]) this.vending(x, z, ry, c);
    // 가로등
    for (const [x, z] of [[-9, -9], [9, 9], [-9, 9], [9, -9], [-22, 0.5], [22, -0.5], [0.5, -22], [-0.5, 22]]) this.lamp(x, z);
    // 볼라드
    for (const [x, z] of [[-6.5, -6.5], [6.5, -6.5], [-6.5, 6.5], [6.5, 6.5]]) {
      this.box('dark', x, z, 0.3, 0.9, 0.3, { tile: 1 });
      this.add('neonYellow', new THREE.BoxGeometry(0.32, 0.05, 0.32), x, 0.8, z);
    }
    // 머리 위 전선
    const wireMat = new THREE.LineBasicMaterial({ color: 0x050507 });
    for (let i = 0; i < 10; i++) {
      const pts = [];
      const a = new THREE.Vector3(-AREA, srnd(9, 14), srnd(-24, 24)), b = new THREE.Vector3(AREA, srnd(9, 14), srnd(-24, 24));
      if (i % 2) { a.set(srnd(-24, 24), a.y, -AREA); b.set(srnd(-24, 24), b.y, AREA); }
      for (let k = 0; k <= 20; k++) { const t = k / 20; pts.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -Math.sin(t * Math.PI) * 1.6, 0))); }
      this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
    }
    // 홀로그램 광고판(건물 벽, 움직이는 그림)
    this.billboard(-14, -AREA + 0.1, 0, 12, 6.5, 12);
    this.billboard(AREA - 0.1, 14, -Math.PI / 2, 10, 5.5, 10);
    this.billboard(12, AREA - 0.1, Math.PI, 9, 5, 15);
  }

  stall(x, z, ry = 0) {
    const g = new THREE.Group();
    const w = 3.2, d = 2.2;
    const counter = new THREE.Mesh(boxGeo(w, 1.05, d, 1), this.mats.metal); counter.position.y = 0.525; g.add(counter);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.12, d + 0.8), new THREE.MeshStandardMaterial({ color: 0xc2185b, roughness: 0.6 }));
    roof.position.y = 2.5; g.add(roof);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5), this.mats.dark); p.position.set(sx * (w / 2 - 0.1), 1.8, sz * (d / 2 - 0.1)); g.add(p); }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: neonSign('포장마차', { color: '#ffb36b', w: 512, h: 128 }), color: new THREE.Color(1.6, 1.6, 1.6) }));
    sign.position.set(0, 2.25, d / 2 + 0.41); g.add(sign);
    const sign2 = sign.clone(); sign2.position.z = -d / 2 - 0.41; sign2.rotation.y = Math.PI; g.add(sign2);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), this.mats.lampWarm); lamp.position.y = 2.3; g.add(lamp);
    g.position.set(x, 0, z); g.rotation.y = ry;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(g);
    const W = ry ? d : w, D = ry ? w : d;
    this.collider(x, z, W, 1.05, D);
    this.lights.push({ p: [x, 2.0, z], c: 0xffa860, i: 7, r: 9 });
  }

  car(x, z, alongZ, glow) {
    const g = new THREE.Group();
    const L = 4.4, W = 1.9;
    const bodyM = new THREE.MeshStandardMaterial({ color: 0x1b1e28, roughness: 0.25, metalness: 0.85, envMapIntensity: 1.6 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(L, 0.7, W), bodyM); b.position.y = 0.6; g.add(b);
    const top = new THREE.Mesh(new THREE.BoxGeometry(L * 0.55, 0.55, W * 0.88), this.mats.glass); top.position.set(-0.2, 1.22, 0); g.add(top);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdff6ff).multiplyScalar(3) })); hl.position.set(L / 2 + 0.01, 0.7, s * 0.6); g.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.7), this.mats.neonRed); tl.position.set(-L / 2 - 0.01, 0.75, s * 0.55); g.add(tl);
    }
    const under = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.1, W * 1.25), new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(1.2), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    under.rotation.x = -Math.PI / 2; under.position.y = 0.02; g.add(under);
    g.position.set(x, 0, z); if (alongZ) g.rotation.y = Math.PI / 2;
    g.traverse((o) => { if (o.isMesh && o !== under) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(g);
    this.collider(x, z, alongZ ? W : L, 1.5, alongZ ? L : W);
    this.lights.push({ p: [x, 0.3, z], c: glow, i: 4, r: 5 });
  }

  vending(x, z, ry, c) {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1.9, 0.8), this.mats.dark); b.position.y = 0.95; g.add(b);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6) })); f.position.set(0, 1.2, 0.41); g.add(f);
    g.position.set(x, 0.15, z); g.rotation.y = ry; this.scene.add(g);
    this.collider(x, z, 1, 2.05, 1);
  }

  lamp(x, z) {
    this.box('dark', x, z, 0.16, 6, 0.16, { tile: 1 });
    this.add('dark', new THREE.BoxGeometry(1.4, 0.12, 0.25), x + 0.6, 6, z);
    this.add('neonCyan', new THREE.BoxGeometry(1.0, 0.04, 0.18), x + 0.7, 5.93, z);
  }

  billboard(x, z, ry, w, h, y) {
    const c = canvas(512, 280), g = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.6, 1.6) }));
    m.position.set(x, y, z); m.rotation.y = ry;
    this.scene.add(m);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, h + 0.4, 0.2), this.mats.dark);
    frame.position.copy(m.position); frame.rotation.y = ry; frame.translateZ(-0.12);
    this.scene.add(frame);
    this.anim.push({ type: 'board', c, g, tex, t: Math.random() * 10, acc: 0 });
  }

  // ── 균열 문(적이 나오는 곳) ──
  buildGates() {
    this.gateFx = [];
    for (const G of GATES) {
      const ax = G.dir[0] !== 0;
      const grp = new THREE.Group();
      grp.position.set(G.x, 0, G.z);
      grp.rotation.y = ax ? Math.PI / 2 : 0;
      // 틀
      const fm = this.mats.dark;
      for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5, 0.5), fm); p.position.set(s * 2.9, 2.5, 0); grp.add(p); }
      const top = new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.5, 0.5), fm); top.position.y = 5.1; grp.add(top);
      for (const s of [-1, 1]) { const n = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.8, 0.06), this.mats.neonMagenta); n.position.set(s * 2.62, 2.5, 0.28 * G.dir[ax ? 0 : 1]); grp.add(n); }
      // 균열 막(일렁이는 셰이더)
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { t: { value: 0 }, k: { value: 0.4 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec2 vUv; uniform float t; uniform float k;
          float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
          void main(){
            vec2 p = vUv; vec2 c = p - .5;
            float cell = h(floor(p * vec2(14., 22.) + floor(t * 6.)));
            float r = length(c * vec2(1.2, .8));
            float sw = sin(p.y * 30. - t * 4. + sin(p.x * 9. + t) * 2.) * .5 + .5;
            float a = smoothstep(.55, .1, r) * (.25 + .5 * sw) + step(.93, cell) * smoothstep(.6, .2, r) * .8;
            vec3 col = mix(vec3(1., .15, .85), vec3(.2, .9, 1.), sw * .5 + cell * .3);
            gl_FragColor = vec4(col * (1.2 + k * 3.), a * (.5 + k));
          }`,
      });
      const film = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 4.8), mat);
      film.position.y = 2.4;
      grp.add(film);
      this.scene.add(grp);
      this.gateFx.push({ mat, pulse: 0, G });
      // 문 뒤는 막는다(적만 앞쪽에 나타난다)
      if (ax) this.collider(G.x + Math.sign(G.x) * 0.6, 0, 0.4, 6, 6.2);
      else this.collider(0, G.z + Math.sign(G.z) * 0.6, 6.2, 6, 0.4);
      this.lights.push({ p: [G.x + G.dir[0] * 1.5, 2.5, G.z + G.dir[1] * 1.5], c: 0xff2bd6, i: 6, r: 10 });
    }
  }
  pulseGate(i) { if (this.gateFx[i]) this.gateFx[i].pulse = 1; }

  // ── 탄약 자판기 ──
  buildAmmoStations() {
    this.stations = [];
    for (const S of AMMO_STATIONS) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.0), this.mats.dark); b.position.y = 1.1; g.add(b);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9), new THREE.MeshBasicMaterial({ map: neonSign('탄약', { color: '#5dff6a', w: 256, h: 200, font: '700 96px "Black Han Sans",sans-serif' }), color: new THREE.Color(1.5, 1.5, 1.5) }));
      scr.position.set(0, 1.55, 0.51); g.add(scr);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.04), this.mats.neonGreen); bar.position.set(0, 0.8, 0.52); g.add(bar);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.25, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5dff6a).multiplyScalar(2), transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.17, 1.4); g.add(ring);
      g.position.set(S.x, 0.15, S.z);
      g.rotation.y = S.x > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.traverse((o) => { if (o.isMesh && o.material === this.mats.dark) o.castShadow = true; });
      this.scene.add(g);
      this.collider(S.x, S.z, 1.2, 2.4, 1.4);
      const front = new THREE.Vector3(0, 0, 1.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y).add(g.position);
      this.stations.push({ g, bar, ring, scr, pos: front, ready: true, cd: 0 });
      this.lights.push({ p: [front.x, 1.5, front.z], c: 0x5dff6a, i: 3, r: 6 });
    }
  }

  // ── 조명 ──
  buildLights() {
    const hemi = new THREE.HemisphereLight(0x5a4a9a, 0x0a0a14, 0.9);
    this.scene.add(hemi);
    const moon = new THREE.DirectionalLight(0x9fb4ff, 0.9);
    moon.position.set(-18, 40, 12);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const sc = moon.shadow.camera; sc.left = -32; sc.right = 32; sc.top = 32; sc.bottom = -32; sc.near = 5; sc.far = 90;
    moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03;
    this.scene.add(moon, moon.target);
    this.moon = moon;
    // 색 점광원: 비용 때문에 가까운 것들만 몇 개 둔다
    const base = [
      { p: [0, 4.5, 0], c: 0x2ef2ff, i: 14, r: 16 },
      { p: [-15, 6.5, -13], c: 0xff2bd6, i: 10, r: 14 },
      { p: [15, 6.5, -13], c: 0xff2bd6, i: 10, r: 14 },
    ];
    for (const L of [...base, ...this.lights]) {
      const l = new THREE.PointLight(L.c, L.i, L.r, 1.6);
      l.position.set(...L.p);
      this.scene.add(l);
    }
  }

  // ── 하늘: 아래쪽이 도시 불빛으로 물든 짙은 남보라 ──
  buildSky() {
    const g = new THREE.SphereGeometry(220, 32, 16);
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {},
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vP;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vP); float y = d.y;
          vec3 top = vec3(.012,.010,.035), mid = vec3(.09,.035,.16), glow = vec3(.45,.12,.32);
          vec3 c = mix(mid, top, smoothstep(.05,.6,y));
          c = mix(c, glow, smoothstep(.22,-.02,y) * .55);
          float s = step(.9985, h(floor(d * 300.))) * smoothstep(.2,.6,y);
          c += s * .6;
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    this.sky = new THREE.Mesh(g, m);
    this.scene.add(this.sky);
    // 먼 스카이라인: 창문 불빛이 있는 검은 빌딩들
    const far = [];
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2 + srnd(-0.03, 0.03), r = srnd(90, 140), h = srnd(30, 110), w = srnd(8, 22);
      const b = boxGeo(w, h, w, 8);
      b.translate(Math.cos(a) * r, h / 2, Math.sin(a) * r);
      far.push(b);
    }
    const fm = this.mats.facade[0].clone(); fm.emissiveIntensity = 1.2; fm.color = new THREE.Color(0x30303a);
    const farMesh = new THREE.Mesh(mergeGeometries(far), fm);
    this.scene.add(farMesh);
    this.scene.fog = new THREE.FogExp2(0x120a22, 0.014);
  }

  // ── 비 ──
  buildRain() {
    const N = 2600;
    const pos = new Float32Array(N * 6);
    this.rainSeed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this.rainSeed[i * 3] = rnd(-22, 22); this.rainSeed[i * 3 + 1] = rnd(0, 24); this.rainSeed[i * 3 + 2] = rnd(-22, 22); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.LineBasicMaterial({ color: 0x9fb8ff, transparent: true, opacity: 0.32, depthWrite: false });
    this.rain = new THREE.LineSegments(g, m);
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  // ── 높이 지도: 0.25m 격자마다 걸어 올라설 수 있는 가장 높은 바닥 ──
  bakeHeight() {
    const R = 0.25, X0 = -40, N = 320;
    this.hm = { R, X0, N, h: new Float32Array(N * N) };
    for (const b of this.boxes) {
      const i0 = Math.max(0, Math.floor((b.min[0] - X0) / R)), i1 = Math.min(N - 1, Math.ceil((b.max[0] - X0) / R) - 1);
      const k0 = Math.max(0, Math.floor((b.min[2] - X0) / R)), k1 = Math.min(N - 1, Math.ceil((b.max[2] - X0) / R) - 1);
      const top = b.max[1] > 2.6 ? 99 : b.max[1]; // 높은 것은 벽
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        const j = k * N + i;
        if (top > this.hm.h[j]) this.hm.h[j] = top;
      }
    }
  }
  heightAt(x, z) {
    const { R, X0, N, h } = this.hm;
    const i = Math.floor((x - X0) / R), k = Math.floor((z - X0) / R);
    if (i < 0 || k < 0 || i >= N || k >= N) return 99;
    return h[k * N + i];
  }
  // 반지름 r 원 아래에서 발이 올라설 수 있는 바닥 높이(feet + step 이하인 것 중 최고)
  floorAt(x, z, r, feet, step = 0.42) {
    let best = 0;
    for (const b of this.boxes) {
      if (b.max[1] > feet + step || b.max[1] <= best) continue;
      if (x + r * 0.7 < b.min[0] || x - r * 0.7 > b.max[0] || z + r * 0.7 < b.min[2] || z - r * 0.7 > b.max[2]) continue;
      best = b.max[1];
    }
    return best;
  }
  // 원기둥(반지름 r, 발 높이 feet, 키 h)을 벽 밖으로 민다. 부딪혔으면 true
  pushOut(p, r, feet, h, step = 0.42) {
    let hit = false;
    for (const b of this.boxes) {
      if (b.max[1] <= feet + step || b.min[1] >= feet + h) continue;
      const cx = Math.max(b.min[0], Math.min(p.x, b.max[0])), cz = Math.max(b.min[2], Math.min(p.z, b.max[2]));
      let dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 < 1e-9) {
        // 중심이 상자 안: 가장 가까운 면으로
        const ex = [p.x - b.min[0], b.max[0] - p.x, p.z - b.min[2], b.max[2] - p.z];
        const m = Math.min(...ex), k = ex.indexOf(m);
        if (k === 0) p.x = b.min[0] - r; else if (k === 1) p.x = b.max[0] + r; else if (k === 2) p.z = b.min[2] - r; else p.z = b.max[2] + r;
      } else {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
      }
      hit = true;
    }
    return hit;
  }
  // 광선과 충돌 상자: 가장 가까운 {t, n, box}
  raycast(o, d, maxT = 200) {
    let best = null;
    for (const b of this.boxes) {
      let t0 = 0, t1 = maxT, n = 0, ns = 0;
      let ok = true;
      for (let a = 0; a < 3; a++) {
        const oa = a === 0 ? o.x : a === 1 ? o.y : o.z, da = a === 0 ? d.x : a === 1 ? d.y : d.z;
        if (Math.abs(da) < 1e-9) { if (oa < b.min[a] || oa > b.max[a]) { ok = false; break; } continue; }
        let ta = (b.min[a] - oa) / da, tb = (b.max[a] - oa) / da, s = -1;
        if (ta > tb) { [ta, tb] = [tb, ta]; s = 1; }
        if (ta > t0) { t0 = ta; n = a; ns = s; }
        if (tb < t1) t1 = tb;
        if (t0 > t1) { ok = false; break; }
      }
      if (!ok || t0 <= 0) continue;
      if (!best || t0 < best.t) best = { t: t0, n: [n === 0 ? ns : 0, n === 1 ? ns : 0, n === 2 ? ns : 0], box: b };
    }
    // 바닥(y=0)
    if (d.y < -1e-6) {
      const t = -o.y / d.y;
      if (t > 0 && t < maxT && (!best || t < best.t)) best = { t, n: [0, 1, 0], box: null };
    }
    return best;
  }

  // 환경 반사: 한 번만 도시를 찍어 젖은 바닥·차에 비치게 한다
  bakeEnv(renderer) {
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const cam = new THREE.CubeCamera(0.5, 200, rt);
    cam.position.set(0, 3, 6);
    this.rain.visible = false;
    cam.update(renderer, this.scene);
    this.rain.visible = true;
    const env = pm.fromCubemap(rt.texture).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.55;
    rt.dispose(); pm.dispose();
  }

  update(dt, camPos) {
    this.t += dt;
    const t = this.t;
    for (const a of this.anim) {
      if (a.type === 'holo') {
        a.g.rotation.y = t * 0.5; a.g.rotation.x = Math.sin(t * 0.3) * 0.3;
        a.g.position.y = 4.4 + Math.sin(t * 1.3) * 0.15;
        a.small.forEach((m, i) => {
          const k = i / a.small.length * Math.PI * 2 + t * (i % 2 ? 0.9 : -0.7);
          m.position.set(Math.cos(k) * 0.55, Math.sin(k * 2 + i) * 0.5, Math.sin(k) * 0.55);
          m.rotation.set(t * 2 + i, t * 1.4, 0);
        });
        a.edges.material.opacity = 0.75 + Math.sin(t * 13) * 0.08 + (Math.random() < 0.01 ? -0.5 : 0);
      } else if (a.type === 'flicker') {
        const off = Math.sin(t * 0.7 + a.ph) > 0.92 && Math.random() < 0.5;
        a.m.color.setScalar(off ? 0.25 : a.base);
      } else if (a.type === 'blink') {
        a.m.visible = Math.sin(t * 4 + a.ph * 2) > 0;
      } else if (a.type === 'board') {
        a.t += dt; a.acc += dt;
        if (a.acc > 0.08) { a.acc = 0; this.drawBoard(a); }
      }
    }
    for (const G of this.gateFx) {
      G.pulse = Math.max(0, G.pulse - dt * 0.8);
      G.mat.uniforms.t.value = t;
      G.mat.uniforms.k.value = 0.35 + G.pulse;
    }
    // 모노레일 열차
    const tr = this.train;
    if (tr.wait > 0) tr.wait -= dt;
    else {
      tr.x += dt * 26;
      if (tr.x > 120) { tr.x = -170; tr.wait = 18 + Math.random() * 12; }
    }
    tr.g.position.x = tr.x;
    // 비: 카메라 주위에서 떨어진다
    const P = this.rain.geometry.attributes.position.array, S = this.rainSeed;
    const n = S.length / 3;
    for (let i = 0; i < n; i++) {
      let y = S[i * 3 + 1] - dt * 17;
      if (y < 0) y += 24;
      S[i * 3 + 1] = y;
      const x = camPos.x + S[i * 3], z = camPos.z + S[i * 3 + 2];
      P[i * 6] = x; P[i * 6 + 1] = y; P[i * 6 + 2] = z;
      P[i * 6 + 3] = x + 0.05; P[i * 6 + 4] = y + 0.55; P[i * 6 + 5] = z + 0.02;
    }
    this.rain.geometry.attributes.position.needsUpdate = true;
    // 달빛 그림자는 플레이어를 따라간다(그림자 해상도 아끼기)
  }

  drawBoard(a) {
    const g = a.g, W = a.c.width, H = a.c.height, t = a.t;
    const ph = Math.floor(t / 5) % 3;
    const grd = g.createLinearGradient(0, 0, W, H);
    const cols = [['#ff2bd6', '#2a0b4a'], ['#2ef2ff', '#04203a'], ['#ffd23a', '#3a1404']][ph];
    grd.addColorStop(0, cols[1]); grd.addColorStop(1, '#05030a');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // 돌아가는 큐브(광고 그림)
    g.save(); g.translate(W * 0.28, H * 0.52);
    const r = 70, a0 = t * 1.2;
    const P = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const X = x * Math.cos(a0) - z * Math.sin(a0), Z = x * Math.sin(a0) + z * Math.cos(a0);
      const Y = y * Math.cos(0.5) - Z * Math.sin(0.5);
      P.push([X * r * 0.7, Y * r * 0.7]);
    }
    g.strokeStyle = cols[0]; g.lineWidth = 4; g.shadowColor = cols[0]; g.shadowBlur = 16;
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { const d = i ^ j; if (d === 1 || d === 2 || d === 4) { g.beginPath(); g.moveTo(...P[i]); g.lineTo(...P[j]); g.stroke(); } }
    g.restore();
    g.shadowBlur = 12; g.shadowColor = cols[0];
    g.fillStyle = '#ffffff';
    g.font = '700 52px "Black Han Sans","Chakra Petch",sans-serif';
    g.textAlign = 'left';
    const lines = [['큐브 코퍼레이션', '당신의 내일을 조립합니다'], ['NEO-SEOUL 7', '밤이 끝나지 않는 도시'], ['VOXEL ENERGY', '한 칸 더 밝게']][ph];
    g.fillText(lines[0], W * 0.5, H * 0.45);
    g.font = '600 26px "IBM Plex Sans KR",sans-serif'; g.fillStyle = cols[0];
    g.fillText(lines[1], W * 0.5, H * 0.62);
    // 주사선
    g.shadowBlur = 0; g.fillStyle = 'rgba(0,0,0,.18)';
    for (let y = (t * 40) % 4; y < H; y += 4) g.fillRect(0, y, W, 1);
    if (Math.random() < 0.04) { g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, Math.random() * H, W, rnd(4, 20)); }
    a.tex.needsUpdate = true;
  }
}
