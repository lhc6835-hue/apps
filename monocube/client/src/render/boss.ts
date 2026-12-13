// 보스 "모노큐브" 연출.
// 몸은 진짜 작은 큐브 24x24x24개(한 변 6m)로 되어 있어요. 겉으로 드러난 큐브와 그 바로 안쪽 한 겹만 그려요.
// 겉으로는 그냥 정육면체지만 숨쉬고, 맞으면 물결치고, 체력이 줄어든 큐브엔 금이 가고,
// 다 닳은 큐브는 떨어져 나가 땅으로 굴러떨어져요.
import * as THREE from 'three';
import { BOSS_SCALE, CUBE_HALF, FACE_N } from '../../../shared/constants';
import { MINION, SURGE } from '../../../shared/boss';
import type { Pose } from '../../../shared/boss';
import { type Body, VCOUNT, VN, VS, VSTATE, vCenter, vCoords, vIdx } from '../../../shared/body';
import type { V3 } from '../../../shared/math';
import { PALETTE } from './stage';
import { spring } from './spring';

const H = CUBE_HALF;
/** 셰이더 숫자 → GLSL 실수 문자열 */
const f = (x: number) => x.toFixed(4);
/** 처음 타일(3m) 기준 크기 배율과 큐브 크기 배율 */
const T = VS / 3;
const S = BOSS_SCALE;
const MAX_HITS = 16;
/** 큐브 사이 틈 (틈 사이로 안쪽 면의 빛이 새어 나와요) */
const G = VS * 0.955;

/** 큐브 체력 그리기용 공통 GLSL (보스 몸과 떨어지는 큐브가 같이 써요) */
// 금 모양: 면 위 2D 보로노이 경계. 큐브 위에 서서 때리면 금 간 큐브가 화면을 꽉 채우니
// 3D로 계산하면 휴대폰에서 크게 느려져요. 면 좌표(uv)로 9칸만 봐요.
const CRACK_GLSL = /* glsl */ `
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 h22(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
  float crackDist(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p);
    float d1 = 8.0, d2 = 8.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + h22(i + g) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
    return sqrt(d2) - sqrt(d1);
  }
  // 체력이 줄수록 금이 넓게, 굵게, 뜨겁게 (lp: 면 좌표, 큐브 한 변 = 약 6칸)
  float crackAmt(vec2 lp, float dmg){
    if (dmg < 0.03) return 0.0;
    float cd = crackDist(lp * 0.95);
    float spread = step(h2(floor(lp * 0.7)), dmg * 1.6);
    float w = 0.015 + dmg * 0.05;
    float c = smoothstep(w, 0.0, cd) * spread;
    // 많이 깎인 큐브만 잔금 한 겹 더
    if (dmg > 0.55) c += smoothstep(0.025, 0.0, crackDist(lp * 2.3 + 7.3)) * 0.6;
    return c;
  }
`;

export class BossView {
  group = new THREE.Group();
  inner = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private aVox: THREE.InstancedBufferAttribute;
  private aInfo: THREE.InstancedBufferAttribute;
  /** 큐브 번호 → 그리는 칸 (-1 = 안 그림) */
  private slot = new Int32Array(VCOUNT).fill(-1);
  private builtVersion = -1;
  private mask = new Uint8Array(VCOUNT);
  /** 큐브별 체력 (0~255) */
  hpq = new Uint8Array(VCOUNT).fill(255);
  /** 큐블릿으로 떼어지기 직전 번쩍임 */
  private fxv = new Float32Array(VCOUNT);
  private fxList = new Set<number>();
  private rnd = new Float32Array(VCOUNT);
  private edges: THREE.InstancedMesh;
  private edgeMat: THREE.MeshBasicMaterial;
  private hitIdx = 0;
  private squash = 0;
  private squashV = 0;
  debris: VoxelDebris;
  U = {
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uCharge: { value: 0 },
    uBeamDir: { value: new THREE.Vector3(0, 0, 1) },
    uBeamAmt: { value: 0 },
    uWeak: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHits: { value: Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, -100)) },
    uHitAmp: { value: new Array(MAX_HITS).fill(0) },
    uHeat: { value: 0 },
    uFlash: { value: 0 },
    uDead: { value: 0 },
    /** 표면 전류 띠 2개: (축, 위치, 반폭, 세기) */
    uSurge: { value: [new THREE.Vector4(0, 0, 1, 0), new THREE.Vector4(0, 0, 1, 0)] },
    /** 코어 노출: (면, 열린 정도) */
    uOpen: { value: new THREE.Vector2(0, 0) },
    uSeam: { value: PALETTE.seam.clone() },
    uHot: { value: PALETTE.hot.clone() },
    uGold: { value: PALETTE.gold.clone() },
  };

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.add(this.inner);
    for (let n = 0; n < VCOUNT; n++) this.rnd[n] = Math.random();

    // ── 작은 큐브들
    const geo = new THREE.BoxGeometry(G, G, G);
    this.aVox = new THREE.InstancedBufferAttribute(new Float32Array(VCOUNT * 4), 4);
    this.aInfo = new THREE.InstancedBufferAttribute(new Float32Array(VCOUNT * 4), 4);
    this.aVox.setUsage(THREE.DynamicDrawUsage);
    this.aInfo.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aVox', this.aVox);
    geo.setAttribute('aInfo', this.aInfo);
    const mat = new THREE.MeshStandardMaterial({ color: 0xa3adbb, roughness: 0.5, metalness: 0.3 });
    this.patchMaterial(mat);
    this.mesh = new THREE.InstancedMesh(geo, mat, VCOUNT);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.inner.add(this.mesh);

    // ── 모서리 12개 (큐브 하나 길이씩 288토막): 멀리서도 또렷한 실루엣, 부서진 곳은 끊겨요
    this.edgeMat = new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone().multiplyScalar(3.5) });
    this.edgeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vEdgeD;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvEdgeD = -mvPosition.z;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vEdgeD;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.12, 1.0, smoothstep(4.0, 160.0, vEdgeD));');
    };
    const t = 0.22 * T * 1.5;
    this.edges = new THREE.InstancedMesh(new THREE.BoxGeometry(VS + 0.01, t, t), this.edgeMat, 12 * VN);
    this.edges.frustumCulled = false;
    this.inner.add(this.edges);

    this.debris = new VoxelDebris(scene);
  }

  private patchMaterial(mat: THREE.MeshStandardMaterial) {
    const U = this.U;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          attribute vec4 aVox;
          attribute vec4 aInfo;
          uniform float uTime, uCharge, uBeamAmt, uPulse, uDead;
          uniform vec3 uBeamDir;
          uniform vec4 uWeak;
          uniform vec4 uHits[${MAX_HITS}];
          uniform float uHitAmp[${MAX_HITS}];
          uniform vec4 uSurge[2];
          uniform vec2 uOpen;
          varying vec2 vTUv;
          varying float vOpenFace, vRipple, vWeak, vBeam, vRand, vSurge, vOpen, vCore, vHp, vFx, vWound;
          varying vec3 vLocal, vBoxP;`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          {
            vec3 tc = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float rnd = aVox.w;
            float hp = aInfo.x;
            int mask = int(aInfo.y + 0.5);
            // 이 꼭짓점이 속한 면이 바깥(빈칸)을 보고 있나
            int fi = normal.x > 0.5 ? 0 : normal.x < -0.5 ? 1 : normal.y > 0.5 ? 2 : normal.y < -0.5 ? 3 : normal.z > 0.5 ? 4 : 5;
            float openFace = float((mask >> fi) & 1);
            // 원래 덩어리 안쪽에서 드러난 면 = 상처 (부서진 구멍의 안벽)
            vec3 nb = aVox.xyz + normal;
            float inGrid = step(-0.5, min(min(nb.x, nb.y), nb.z)) * step(max(max(nb.x, nb.y), nb.z), ${f(VN - 0.5)});
            vWound = openFace * inGrid;
            // 바깥쪽 방향 (가장 큰 축)
            vec3 at = abs(tc);
            vec3 outD = at.x >= at.y && at.x >= at.z ? vec3(sign(tc.x), 0.0, 0.0) : (at.y >= at.z ? vec3(0.0, sign(tc.y), 0.0) : vec3(0.0, 0.0, sign(tc.z)));
            float disp = 0.0;
            // 숨쉬기: 면 중심에서 모서리로 퍼지는 느린 파동
            float lc = length(tc);
            disp += (0.09 + 0.06 * uPulse) * ${f(T)} * sin(uTime * 1.4 - lc * ${f(0.64 / S)});
            // 드문드문 큐브가 툭 튀어나왔다 들어감 (살아 있는 느낌)
            disp += ${f(0.5 * T)} * pow(max(0.0, sin(uTime * 0.55 + rnd * 61.0)), 40.0);
            // 피격 물결
            float rip = 0.0;
            for (int k = 0; k < ${MAX_HITS}; k++) {
              float age = uTime - uHits[k].w;
              if (age < 0.0 || age > 2.5) continue;
              float d = distance(tc, uHits[k].xyz);
              float w = exp(-pow((d - age * ${f(26 * S * 0.7)}) / ${f(2.4 * T * 1.5)}, 2.0)) * exp(-age * 2.0) * uHitAmp[k];
              rip += w;
              disp += min(w * ${f(0.5 * T)}, ${f(0.4 * T)});
              disp -= min(uHitAmp[k], 1.0) * ${f(0.35 * T)} * exp(-age * 9.0) * smoothstep(${f(3.2 * T)}, 0.0, d);
            }
            // 내려찍기 힘 모으기: 움츠러들며 떨림
            disp -= uCharge * ${f(0.4 * T)};
            disp += uCharge * ${f(0.13 * T)} * sin(uTime * 63.0 + rnd * 20.0);
            // 레이저 포신
            float beam = smoothstep(0.935, 0.995, dot(normalize(tc), uBeamDir)) * uBeamAmt;
            disp += beam * ${f(3.4 * T * 2)};
            // 약점 큐브
            float weak = uWeak.w * step(distance(aVox.xyz, uWeak.xyz), 0.5);
            disp += weak * ${f(T)} * (0.55 + 0.2 * sin(uTime * 7.0));
            // 거의 부서진 큐브는 덜덜 떨어요
            float dmg = 1.0 - hp;
            disp += smoothstep(0.7, 1.0, dmg) * ${f(0.06 * T)} * sin(uTime * 47.0 + rnd * 90.0);
            // 큐블릿으로 떼어지기 직전: 들썩이며 튀어나와요
            float fx = aInfo.z;
            disp += fx * ${f(0.8 * T)} * (0.6 + 0.4 * sin(uTime * 38.0 + rnd * 40.0));
            // 표면 전류: 띠가 지나가는 줄의 큐브가 솟구치며 번쩍
            float surge = 0.0;
            for (int k = 0; k < 2; k++) {
              if (uSurge[k].w <= 0.0) continue;
              float c = tc[int(uSurge[k].x + 0.5)];
              float dd = abs(c - uSurge[k].y);
              surge += smoothstep(uSurge[k].z * 1.4, 0.0, dd) * uSurge[k].w;
              surge += smoothstep(uSurge[k].z * 7.0, uSurge[k].z * 1.4, dd) * uSurge[k].w * 0.18;
            }
            disp += surge * ${f(T * 0.9)} * (0.7 + 0.3 * sin(uTime * 50.0 + rnd * 30.0));
            vec3 off = outD * disp;
            // 코어 노출: 열린 면 쪽 큐브들이 꽃잎처럼 바깥으로 벌어지고, 그 아래 한 겹이 금빛으로
            float open = 0.0;
            float core = 0.0;
            if (uOpen.y > 0.0) {
              int of = int(uOpen.x + 0.5);
              vec3 n = vec3(0.0);
              n[of / 2] = (of % 2 == 1) ? -1.0 : 1.0;
              float depth = ${f(H)} - dot(tc, n);
              if (((mask >> of) & 1) == 1) {
                vec3 tg = tc - n * dot(tc, n);
                float l = length(tg);
                vec2 dummy = vec2(0.0);
                vec3 dv = l > 0.01 ? tg / l : vec3(0.0);
                float k = uOpen.y;
                off += dv * k * (${f(VS * 1.7)} + l * 0.2);
                off += n * k * ${f(VS)} * (0.4 + 1.6 * (1.0 - l / ${f(H)}));
                open = k;
              } else if (depth < ${f(VS * 2.5)}) {
                core = uOpen.y;
              }
            }
            // 격파 상태: 큐브가 흩어진 채 멈춤
            off += outD * uDead * ${f(S * 0.7)} * (1.0 + rnd * 4.0);
            transformed += off;
            vSurge = surge;
            vOpen = open;
            vCore = core;
            vTUv = uv;
            vOpenFace = openFace;
            vRipple = rip;
            vWeak = weak;
            vBeam = beam;
            vRand = rnd;
            vHp = hp;
            vFx = fx;
            vBoxP = position;
            vLocal = (instanceMatrix * vec4(transformed, 1.0)).xyz;
          }`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform float uTime, uCharge, uBeamAmt, uPulse, uHeat, uFlash, uDead;
          uniform vec3 uSeam, uHot, uGold;
          varying vec2 vTUv;
          varying float vOpenFace, vRipple, vWeak, vBeam, vRand, vSurge, vOpen, vCore, vHp, vFx, vWound;
          varying vec3 vLocal, vBoxP;
          ${CRACK_GLSL}`,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `#include <color_fragment>
          // 금은 한 번만 계산해서 색과 발광에 같이 써요. 이웃을 향한(안 보이는) 면은 건너뛰어요
          float bossDmg = 1.0 - vHp;
          float bossCk = vOpenFace > 0.5 ? crackAmt(vTUv * ${f(VS)} + vRand * 13.0, bossDmg) : 0.0;
          // 금 간 자리는 그을린 것처럼 어둡게, 많이 깎인 큐브는 전체가 조금 어둡게
          diffuseColor.rgb *= (1.0 - bossDmg * 0.35) * (1.0 - bossCk * 0.6);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `#include <emissivemap_fragment>
          {
            float e = min(min(vTUv.x, 1.0 - vTUv.x), min(vTUv.y, 1.0 - vTUv.y));
            float top = vOpenFace;
            float hidden = 1.0 - vOpenFace;  // 이웃 큐브를 향한 면 = 틈으로만 보여요
            float seam = smoothstep(0.05, 0.0, e) * top;
            vec3 ls = vLocal * ${f(2 / S)};
            float flow = 0.5 + 0.5 * sin(dot(ls, vec3(0.37, 0.29, 0.21)) * 0.9 - uTime * 2.4);
            float flow2 = pow(0.5 + 0.5 * sin(dot(ls, vec3(-0.21, 0.33, 0.27)) * 0.45 + uTime * 1.3), 8.0);
            vec3 seamCol = mix(uSeam, uHot, uHeat);
            // 멀리서는 틈 빛을 낮춰서 격자가 아니라 묵직한 한 덩어리로 보이게
            float far = smoothstep(60.0, 260.0, length(vViewPosition));
            vec3 em = seamCol * seam * (0.3 + 0.8 * flow + 1.8 * flow2) * (0.7 + 0.6 * uPulse) * mix(1.0, 0.45, far);
            em += seamCol * vRipple * (seam * 3.0 + 0.08);
            // 눈앞(1~2m)에서는 발광을 줄여서 화면이 하얗게 덮이지 않게
            float camD = length(vViewPosition);
            float nearK = mix(0.22, 1.0, smoothstep(2.0, 28.0, camD));
            em *= nearK;
            // 틈 사이로 보이는 안쪽 면: 덩어리 속에서 빛이 새어 나와요
            em += seamCol * hidden * (0.55 + 0.75 * flow) * (0.8 + 0.4 * uPulse) * mix(0.12, 1.0, nearK) * mix(1.0, 0.45, far);
            // 부서진 구멍의 안벽: 달궈진 쇳물처럼 붉게
            vec3 wound = mix(uSeam, uHot, 0.75);
            em += wound * vWound * (0.1 + 0.14 * flow + seam * (1.1 + 1.0 * flow2)) * mix(0.15, 1.0, nearK);
            em += uGold * vWeak * (1.6 + 1.2 * sin(uTime * 7.0)) * (0.6 + seam * 4.0 + hidden * 2.0);
            em += uHot * vBeam * (1.5 + 3.5 * uBeamAmt) * (0.5 + seam * 2.5 + hidden * 1.5);
            em += uHot * uCharge * (seam * 3.5 + hidden * 2.5) * (0.6 + 0.4 * sin(uTime * 30.0));
            // 표면 전류: 하얗게 지지직
            em += mix(uSeam, vec3(1.0), 0.5) * vSurge * (1.2 + seam * 5.0 + hidden * 3.0) * (0.6 + 0.4 * sin(uTime * 60.0 + vRand * 40.0));
            // 열린 면: 벌어진 큐브 옆면은 금빛, 드러난 안쪽 한 겹은 맥박치는 금빛 격자
            em += uGold * vOpen * (hidden * 1.1 + seam * 1.2);
            float wave = pow(0.5 + 0.5 * sin(length(vLocal) * ${f(9 / H)} - uTime * 4.0), 6.0);
            em += uGold * vCore * (seam * (1.4 + wave * 1.8) + top * (0.12 + wave * 0.35) + hidden * 0.8);
            // 큐브 체력: 금 사이로 뜨거운 빛이 새어 나와요
            float dmg = bossDmg;
            float ck = bossCk;
            em += uHot * ck * top * (0.5 + 2.6 * dmg * dmg) * (0.75 + 0.25 * flow) * mix(1.0, 0.6, far) * mix(0.3, 1.0, nearK);
            // 떼어지기 직전
            em += uHot * vFx * (1.4 + 0.8 * sin(uTime * 30.0)) * (seam * 3.0 + hidden * 2.0 + 0.35);
            vec3 vd = normalize(vViewPosition);
            float fres = pow(1.0 - clamp(dot(normal, vd), 0.0, 1.0), 4.0);
            em += seamCol * fres * 0.12;
            em += seamCol * uFlash * 0.35;
            em *= 1.0 - uDead * 0.85;
            totalEmissiveRadiance += em;
          }`,
        );
    };
  }

  /** 몸이 바뀌었으면 그릴 큐브 목록을 다시 만들어요 (겉 + 바로 안쪽 한 겹) */
  sync(body: Body) {
    if (body.version === this.builtVersion) return;
    this.builtVersion = body.version;
    const st = body.st;
    const mask = this.mask;
    for (let n = 0; n < VCOUNT; n++) mask[n] = st[n] === VSTATE.SOLID ? body.openMask(n) : 0;
    const mArr = this.mesh.instanceMatrix.array as Float32Array;
    const va = this.aVox.array as Float32Array;
    const ia = this.aInfo.array as Float32Array;
    this.slot.fill(-1);
    let c = 0;
    for (let k = 0; k < VN; k++)
      for (let j = 0; j < VN; j++)
        for (let i = 0; i < VN; i++) {
          const n = i + VN * (j + VN * k);
          if (st[n] !== VSTATE.SOLID) continue;
          let show = mask[n] !== 0;
          if (!show) {
            // 바로 옆이 겉 큐브면 (겉 큐브가 움직일 때 안쪽이 비어 보이지 않게)
            show =
              (i > 0 && mask[n - 1] !== 0) ||
              (i < VN - 1 && mask[n + 1] !== 0) ||
              (j > 0 && mask[n - VN] !== 0) ||
              (j < VN - 1 && mask[n + VN] !== 0) ||
              (k > 0 && mask[n - VN * VN] !== 0) ||
              (k < VN - 1 && mask[n + VN * VN] !== 0);
          }
          if (!show) continue;
          const o = c * 16;
          mArr[o] = 1; mArr[o + 1] = 0; mArr[o + 2] = 0; mArr[o + 3] = 0;
          mArr[o + 4] = 0; mArr[o + 5] = 1; mArr[o + 6] = 0; mArr[o + 7] = 0;
          mArr[o + 8] = 0; mArr[o + 9] = 0; mArr[o + 10] = 1; mArr[o + 11] = 0;
          mArr[o + 12] = (i + 0.5) * VS - H; mArr[o + 13] = (j + 0.5) * VS - H; mArr[o + 14] = (k + 0.5) * VS - H; mArr[o + 15] = 1;
          va[c * 4] = i;
          va[c * 4 + 1] = j;
          va[c * 4 + 2] = k;
          va[c * 4 + 3] = this.rnd[n];
          ia[c * 4] = this.hpq[n] / 255;
          ia[c * 4 + 1] = mask[n];
          ia[c * 4 + 2] = this.fxv[n];
          ia[c * 4 + 3] = 0;
          this.slot[n] = c;
          c++;
        }
    this.mesh.count = c;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aVox.needsUpdate = true;
    this.aInfo.needsUpdate = true;

    // 모서리 토막: 그 자리 큐브가 남아 있을 때만
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    let e = 0;
    for (let a = 0; a < 3; a++) {
      if (a === 0) q.identity();
      else if (a === 1) q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      else q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
      for (const s1 of [-1, 1]) {
        for (const s2 of [-1, 1]) {
          for (let cc = 0; cc < VN; cc++) {
            const ci: [number, number, number] = [0, 0, 0];
            ci[a] = cc;
            ci[(a + 1) % 3] = s1 > 0 ? VN - 1 : 0;
            ci[(a + 2) % 3] = s2 > 0 ? VN - 1 : 0;
            if (!body.solid(ci[0], ci[1], ci[2])) {
              this.edges.setMatrixAt(e++, zero);
              continue;
            }
            const p: V3 = [0, 0, 0];
            p[a] = (cc + 0.5) * VS - H;
            p[(a + 1) % 3] = s1 * H;
            p[(a + 2) % 3] = s2 * H;
            m.compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(1, 1, 1));
            this.edges.setMatrixAt(e++, m);
          }
        }
      }
    }
    this.edges.instanceMatrix.needsUpdate = true;
  }

  /** 큐브 체력 바뀜 (0~255) */
  setHp(idx: number, q: number) {
    this.hpq[idx] = q;
    const s = this.slot[idx];
    if (s < 0) return;
    (this.aInfo.array as Float32Array)[s * 4] = q / 255;
    this.aInfo.needsUpdate = true;
  }

  /** 떼어지기 직전 번쩍임 (0~1) */
  setFx(idx: number, v: number) {
    if (this.fxv[idx] === v) return;
    this.fxv[idx] = v;
    if (v > 0) this.fxList.add(idx);
    else this.fxList.delete(idx);
    const s = this.slot[idx];
    if (s < 0) return;
    (this.aInfo.array as Float32Array)[s * 4 + 2] = v;
    this.aInfo.needsUpdate = true;
  }

  clearFx() {
    for (const idx of [...this.fxList]) this.setFx(idx, 0);
  }

  /** 맞은 위치(큐브 로컬)에 물결 시작 */
  addHit(local: V3, amp: number, time: number) {
    const k = this.hitIdx++ % MAX_HITS;
    this.U.uHits.value[k].set(local[0], local[1], local[2], time);
    this.U.uHitAmp.value[k] = amp;
  }

  /** 내려찍기 착지 같은 큰 충격 */
  impact(strength: number) {
    this.squashV -= strength * 6;
  }

  setPose(p: Pose) {
    this.group.position.set(p.pos[0], p.pos[1], p.pos[2]);
    this.group.quaternion.set(p.rot[0], p.rot[1], p.rot[2], p.rot[3]);
  }

  update(
    time: number,
    dt: number,
    opts: {
      charge: number;
      beamDir: V3 | null;
      beamAmt: number;
      weak: number;
      damage: number;
      dead: boolean;
      surge?: { axis: number; pos: number }[];
      open?: { face: number; k: number } | null;
      rage?: number;
    },
  ) {
    const U = this.U;
    U.uTime.value = time;
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(time * 1.4), 3);
    U.uPulse.value = pulse;
    U.uCharge.value = opts.charge;
    U.uBeamAmt.value += (opts.beamAmt - U.uBeamAmt.value) * Math.min(1, dt * 10);
    if (opts.beamDir) U.uBeamDir.value.set(opts.beamDir[0], opts.beamDir[1], opts.beamDir[2]).normalize();
    if (opts.weak >= 0) {
      const [i, j, k] = vCoords(opts.weak);
      U.uWeak.value.set(i, j, k, 1);
    } else U.uWeak.value.w = 0;
    U.uHeat.value = Math.max(Math.min(1, Math.max(0, (opts.damage - 0.7) / 0.1)), opts.charge * 0.6, (opts.rage ?? 0) * 0.85);
    for (let k = 0; k < 2; k++) {
      const b = opts.surge?.[k];
      if (b) U.uSurge.value[k].set(b.axis, b.pos, SURGE.halfWidth, 1);
      else U.uSurge.value[k].w = 0;
    }
    const op = opts.open;
    if (op) U.uOpen.value.set(op.face, op.k);
    else U.uOpen.value.y = 0;
    U.uFlash.value *= Math.exp(-dt * 8);
    U.uDead.value += ((opts.dead ? 1 : 0) - U.uDead.value) * Math.min(1, dt * 1.5);

    const seam = PALETTE.seam.clone().lerp(PALETTE.hot, U.uHeat.value);
    this.edgeMat.color.copy(seam).multiplyScalar(1.8 + pulse * 0.8 + opts.charge * 2.5);

    // 스프링으로 찌그러졌다 돌아오기
    [this.squash, this.squashV] = spring(this.squash, this.squashV, 90, 9, dt);
    const s = this.squash;
    this.inner.scale.set(1 - s * 0.5, 1 + s, 1 - s * 0.5);
  }

  get pulse() {
    return this.U.uPulse.value;
  }
}

// ─────────────────────────────────────────── 떨어져 나가는 큐브
interface Chunk {
  mode: 0 | 1 | 2; // 0: 떨어짐, 1: 몸으로 돌아감, 2: 큐블릿으로 튀어나감
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  scale: number;
  age: number;
  life: number;
  hp: number;
  bounced: number;
  // 돌아가기
  idx: number;
  from: THREE.Vector3;
  dur: number;
  done?: () => void;
}

export class VoxelDebris {
  private mesh: THREE.InstancedMesh;
  private aInfo: THREE.InstancedBufferAttribute;
  private list: Chunk[] = [];
  private max = 64;
  /** 땅에 쿵 떨어질 때 (위치, 세기) */
  onLand: ((p: V3, k: number) => void) | null = null;
  /** 다 굴러간 큐브가 부서질 때 */
  onShatter: ((p: V3) => void) | null = null;
  private uTime = { value: 0 };

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(G, G, G);
    this.aInfo = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    this.aInfo.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aInfo', this.aInfo);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.55, metalness: 0.3 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uHot = { value: PALETTE.hot.clone() };
      sh.uniforms.uSeam = { value: PALETTE.seam.clone() };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aInfo;\nvarying vec4 vInfo;\nvarying vec3 vBoxP;\nvarying vec2 vTUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo;\nvBoxP = position;\nvTUv = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform vec3 uHot, uSeam;\nvarying vec4 vInfo;\nvarying vec3 vBoxP;\nvarying vec2 vTUv;\n${CRACK_GLSL}`)
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `#include <emissivemap_fragment>
          {
            float ck = crackAmt(vBoxP + vInfo.w * 13.0, vInfo.x);
            float e = min(min(vTUv.x, 1.0 - vTUv.x), min(vTUv.y, 1.0 - vTUv.y));
            float seam = smoothstep(0.05, 0.0, e);
            // 식어가는 쇳덩이: 처음엔 금 사이로 벌겋다가 점점 어두워져요
            totalEmissiveRadiance += uHot * ck * (0.6 + 2.4 * vInfo.y) + mix(uSeam, uHot, vInfo.z) * seam * (0.3 + 1.6 * vInfo.y);
          }`,
        );
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  private add(c: Chunk) {
    if (this.list.length >= this.max) {
      // 가장 오래된 떨어진 큐브부터 정리
      const i = this.list.findIndex((x) => x.mode === 0);
      if (i < 0) return;
      this.onShatter?.([this.list[i].p.x, this.list[i].p.y, this.list[i].p.z]);
      this.list.splice(i, 1);
    }
    this.list.push(c);
  }

  /** 다 닳은 큐브가 몸에서 떨어져 나가요 (p: 월드 중심, out: 바깥 방향, rot: 큐브 회전) */
  drop(p: V3, out: V3, rot: THREE.Quaternion) {
    const v = new THREE.Vector3(out[0], out[1], out[2]).multiplyScalar(7 + Math.random() * 5);
    v.x += (Math.random() - 0.5) * 4;
    v.z += (Math.random() - 0.5) * 4;
    v.y += 3 + Math.random() * 4;
    const w = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(0.6 + Math.random() * 1.2);
    this.add({ mode: 0, p: new THREE.Vector3(...p), v, q: rot.clone(), w, scale: 1, age: 0, life: 7 + Math.random() * 2, hp: 1, bounced: 0, idx: -1, from: new THREE.Vector3(), dur: 0 });
  }

  /** 몸에서 큐블릿으로 튀어나가는 순간 (큐블릿 크기로 줄어들며 사라져요) */
  pop(p: V3, out: V3, rot: THREE.Quaternion) {
    const v = new THREE.Vector3(out[0], out[1], out[2]).multiplyScalar(22);
    this.add({ mode: 2, p: new THREE.Vector3(...p), v, q: rot.clone(), w: new THREE.Vector3(1, 0.4, 0.2).multiplyScalar(3), scale: 1, age: 0, life: 0.3, hp: 0.6, bounced: 0, idx: -1, from: new THREE.Vector3(), dur: 0 });
  }

  /** 살아남은 큐블릿이 몸의 빈자리로 날아가 다시 붙어요 */
  home(idx: number, from: V3, dur: number, done: () => void) {
    this.add({
      mode: 1,
      p: new THREE.Vector3(...from),
      v: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      w: new THREE.Vector3(2, 1, 0.5),
      scale: (MINION.radius * 2) / G,
      age: 0,
      life: dur,
      hp: 0.3,
      bounced: 0,
      idx,
      from: new THREE.Vector3(...from),
      dur: Math.max(0.2, dur),
      done,
    });
  }

  /** 돌아가던 큐브를 취소 (시즌 변경 등) */
  cancelHome() {
    this.list = this.list.filter((c) => c.mode !== 1);
  }

  update(dt: number, time: number, pose: Pose, inner: THREE.Object3D) {
    this.uTime.value = time;
    const m = new THREE.Matrix4();
    const tmpQ = new THREE.Quaternion();
    const bossQ = new THREE.Quaternion(pose.rot[0], pose.rot[1], pose.rot[2], pose.rot[3]);
    const ia = this.aInfo.array as Float32Array;
    const keep: Chunk[] = [];
    for (const c of this.list) {
      c.age += dt;
      let glow = 0;
      let alive = true;
      if (c.mode === 0) {
        c.v.y -= 26 * dt;
        c.p.addScaledVector(c.v, dt);
        const half = (G / 2) * 1.2;
        if (c.p.y < half) {
          c.p.y = half;
          if (c.v.y < -4) {
            const k = Math.min(1, -c.v.y / 40);
            if (c.bounced < 2) this.onLand?.([c.p.x, 0.5, c.p.z], k * (c.bounced ? 0.4 : 1));
            c.bounced++;
            c.v.y = -c.v.y * 0.22;
            c.w.multiplyScalar(0.5).add(new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(1.5 * k));
          } else c.v.y = 0;
          c.v.x *= Math.exp(-dt * 3);
          c.v.z *= Math.exp(-dt * 3);
          c.w.multiplyScalar(Math.exp(-dt * 2.5));
        }
        tmpQ.setFromAxisAngle(c.w.clone().normalize(), c.w.length() * dt);
        if (c.w.lengthSq() > 1e-8) c.q.premultiply(tmpQ);
        glow = Math.max(0, 1 - c.age / 2.5);
        if (c.age > c.life - 0.6) c.scale = Math.max(0, (c.life - c.age) / 0.6);
        if (c.age >= c.life) {
          this.onShatter?.([c.p.x, c.p.y, c.p.z]);
          alive = false;
        }
      } else if (c.mode === 2) {
        c.p.addScaledVector(c.v, dt);
        c.v.multiplyScalar(Math.exp(-dt * 4));
        const k = c.age / c.life;
        c.scale = 1 - k * (1 - (MINION.radius * 2) / G);
        glow = 1;
        if (c.age >= c.life) alive = false;
      } else {
        // 몸의 빈자리(큐브가 돌거나 움직여도 따라가요)로 휘어 들어가요
        const target = new THREE.Vector3(...vCenter(c.idx)).applyMatrix4(inner.matrixWorld);
        const k = Math.min(1, c.age / c.dur);
        const e = k * k * (3 - 2 * k);
        const mid = c.from.clone().lerp(target, 0.5);
        mid.y += 30 * (1 - Math.abs(0.5 - 0.5) * 2) * 0.6;
        // 2차 베지어
        const a = c.from.clone().lerp(mid, e);
        const b = mid.clone().lerp(target, e);
        c.p.copy(a.lerp(b, e));
        c.scale = (MINION.radius * 2) / G + (1 - (MINION.radius * 2) / G) * e;
        tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0.7, 0.3).normalize(), (1 - e) * 9);
        c.q.copy(bossQ).multiply(tmpQ);
        glow = 0.6 + 0.4 * (1 - e);
        if (k >= 1) {
          c.done?.();
          alive = false;
        }
      }
      if (!alive) continue;
      const i = keep.length;
      m.compose(c.p, c.q, new THREE.Vector3(c.scale, c.scale, c.scale));
      this.mesh.setMatrixAt(i, m);
      ia[i * 4] = c.mode === 0 ? 0.85 : 0.1;
      ia[i * 4 + 1] = glow;
      ia[i * 4 + 2] = c.mode === 0 ? 1 : 0;
      ia[i * 4 + 3] = (c.idx * 0.137) % 1;
      keep.push(c);
    }
    this.list = keep;
    this.mesh.count = keep.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aInfo.needsUpdate = true;
  }
}

/** 큐브의 바깥 방향(열린 면 중 중심에서 가장 바깥쪽) */
export function voxelOut(body: Body, idx: number): V3 {
  const mask = body.openMask(idx);
  const c = vCenter(idx);
  let best: V3 = [0, 1, 0];
  let bs = -Infinity;
  for (let fi = 0; fi < 6; fi++) {
    if (mask && !(mask & (1 << fi))) continue;
    const n = FACE_N[fi];
    const sc = n[0] * c[0] + n[1] * c[1] + n[2] * c[2];
    if (sc > bs) {
      bs = sc;
      best = n;
    }
  }
  return best;
}

export { vIdx };
