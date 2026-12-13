// 보스 "모노큐브" 연출.
// 큐브를 면당 8x8 = 384개의 타일(인스턴싱)로 쪼개서, 셰이더로 타일 하나하나를 움직여요.
// 겉으로는 그냥 정육면체지만 숨쉬고, 맞으면 물결치고, 힘을 모으면 움츠러들어요.
import * as THREE from 'three';
import { BOSS_SCALE, CUBE_HALF, FACE_N, TILE, TILE_N, faceUV } from '../../../shared/constants';
import { SURGE } from '../../../shared/boss';
import type { Pose } from '../../../shared/boss';
import type { V3 } from '../../../shared/math';
import { PALETTE } from './stage';
import { spring } from './spring';

const H = CUBE_HALF;
/** 셰이더 숫자 → GLSL 실수 문자열 */
const f = (x: number) => x.toFixed(4);
/** 타일 한 장 크기 배율(처음 3m 기준)과 큐브 크기 배율 */
const T = TILE / 3;
const S = BOSS_SCALE;
const MAX_HITS = 16;

export class BossView {
  group = new THREE.Group();
  inner = new THREE.Group();
  private tiles: THREE.InstancedMesh;
  private coreMat: THREE.MeshBasicMaterial;
  private coreGrid = { value: 0 };
  private edgeMat: THREE.MeshBasicMaterial;
  private hitIdx = 0;
  private squash = 0;
  private squashV = 0;
  U = {
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uCharge: { value: 0 },
    uBeamDir: { value: new THREE.Vector3(0, 0, 1) },
    uBeamAmt: { value: 0 },
    uWeak: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHits: { value: Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, -100)) },
    uHitAmp: { value: new Array(MAX_HITS).fill(0) },
    uDamage: { value: 0 },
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

    // ── 타일
    const geo = new THREE.BoxGeometry(TILE * 0.955, TILE * 0.955, 1.6 * T);
    geo.translate(0, 0, -0.8 * T); // 윗면이 z=0
    const mat = new THREE.MeshStandardMaterial({ color: 0xa3adbb, roughness: 0.5, metalness: 0.3 });
    this.patchTileMaterial(mat);
    const count = 6 * TILE_N * TILE_N;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const aTile = new Float32Array(count * 4);
    const m = new THREE.Matrix4();
    let k = 0;
    for (let f = 0; f < 6; f++) {
      const n = new THREE.Vector3(...FACE_N[f]);
      const [ua, va] = faceUV(f);
      const U = new THREE.Vector3().setComponent(ua, 1);
      const V = new THREE.Vector3().setComponent(va, 1);
      // 회전 행렬이 반전(행렬식 -1)되지 않도록 V 방향을 맞춰요
      const Vb = U.clone().cross(V).dot(n) < 0 ? V.clone().negate() : V.clone();
      for (let i = 0; i < TILE_N; i++) {
        for (let j = 0; j < TILE_N; j++) {
          const pos = n.clone().multiplyScalar(H)
            .addScaledVector(U, (i + 0.5) * TILE - H)
            .addScaledVector(V, (j + 0.5) * TILE - H);
          m.makeBasis(U, Vb, n).setPosition(pos);
          mesh.setMatrixAt(k, m);
          aTile.set([f, i, j, Math.random()], k * 4);
          k++;
        }
      }
    }
    geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(aTile, 4));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.tiles = mesh;
    this.inner.add(mesh);

    // ── 안쪽 코어: 타일 틈 사이로 빛이 새어 나와요
    this.coreMat = new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone().multiplyScalar(1.4) });
    // 코어가 드러나면 통째로 빛나면 눈이 멀어요. 어두운 금속 위에 빛의 격자가 맥박치며 퍼지게
    this.coreMat.onBeforeCompile = (sh) => {
      sh.uniforms.uGrid = this.coreGrid;
      sh.uniforms.uTime = this.U.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCP = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCP;\nuniform float uGrid;\nuniform float uTime;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if (uGrid > 0.001) {
            vec3 g = abs(fract(vCP / ${f(TILE)}) - 0.5);
            float m = min(min(max(g.x, g.y), max(g.y, g.z)), max(g.x, g.z));
            float line = smoothstep(0.43, 0.49, m);
            float r = length(vCP) / ${f(H)};
            float wave = pow(0.5 + 0.5 * sin(r * 9.0 - uTime * 4.0), 6.0);
            diffuseColor.rgb *= mix(1.0, 0.28 + line * (1.4 + wave * 1.8) + wave * 0.25, uGrid);
          }`,
        );
    };    const core = new THREE.Mesh(new THREE.BoxGeometry(2 * H - T, 2 * H - T, 2 * H - T), this.coreMat);
    this.inner.add(core);

    // ── 모서리 12개: 멀리서도 또렷한 실루엣
    this.edgeMat = new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone().multiplyScalar(3.5) });
    // 멀리서는 또렷한 실루엣, 올라타서 바로 앞에 있을 땐 눈부시지 않게 어둡게
    this.edgeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vEdgeD;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvEdgeD = -mvPosition.z;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vEdgeD;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.12, 1.0, smoothstep(4.0, 160.0, vEdgeD));');
    };
    const t = 0.22 * T * 1.5;
    for (let a = 0; a < 3; a++) {
      for (const s1 of [-1, 1]) {
        for (const s2 of [-1, 1]) {
          const size = [t, t, t];
          size[a] = 2 * H + t;
          const e = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), this.edgeMat);
          const p = [0, 0, 0];
          p[(a + 1) % 3] = s1 * H;
          p[(a + 2) % 3] = s2 * H;
          e.position.set(p[0], p[1], p[2]);
          this.inner.add(e);
        }
      }
    }
  }

  private patchTileMaterial(mat: THREE.MeshStandardMaterial) {
    const U = this.U;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          attribute vec4 aTile;
          uniform float uTime, uCharge, uBeamAmt, uPulse, uDead;
          uniform vec3 uBeamDir;
          uniform vec4 uWeak;
          uniform vec4 uHits[${MAX_HITS}];
          uniform float uHitAmp[${MAX_HITS}];
          uniform vec4 uSurge[2];
          uniform vec2 uOpen;
          varying vec2 vTUv;
          varying float vSide, vRipple, vWeak, vBeam, vRand, vSurge, vOpen;
          varying vec3 vLocal;`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          {
            vec3 tc = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float rnd = aTile.w;
            float disp = 0.0;
            // 숨쉬기: 면 중심에서 모서리로 퍼지는 느린 파동
            float lc = length(tc);
            disp += (0.09 + 0.06 * uPulse) * ${f(T)} * sin(uTime * 1.4 - lc * ${f(0.64 / S)});
            // 드문드문 타일이 툭 튀어나왔다 들어감 (살아 있는 느낌)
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
            // 약점 타일
            float weak = uWeak.w * step(abs(aTile.x - uWeak.x), 0.5) * step(abs(aTile.y - uWeak.y), 0.5) * step(abs(aTile.z - uWeak.z), 0.5);
            disp += weak * ${f(T)} * (0.55 + 0.2 * sin(uTime * 7.0));
            // 표면 전류: 띠가 지나가는 줄의 타일이 솟구치며 번쩍
            float surge = 0.0;
            for (int k = 0; k < 2; k++) {
              if (uSurge[k].w <= 0.0) continue;
              float c = tc[int(uSurge[k].x + 0.5)];
              float dd = abs(c - uSurge[k].y);
              surge += smoothstep(uSurge[k].z * 1.4, 0.0, dd) * uSurge[k].w;
              surge += smoothstep(uSurge[k].z * 7.0, uSurge[k].z * 1.4, dd) * uSurge[k].w * 0.18;
            }
            disp += surge * ${f(T * 0.9)} * (0.7 + 0.3 * sin(uTime * 50.0 + rnd * 30.0));
            // 코어 노출: 열린 면의 타일들이 꽃잎처럼 바깥으로 벌어져요
            float open = 0.0;
            if (uOpen.y > 0.0 && abs(aTile.x - uOpen.x) < 0.5) {
              vec3 fc = vec3(0.0);
              int fa = int(uOpen.x + 0.5) / 2;
              fc[fa] = (mod(uOpen.x, 2.0) > 0.5 ? -1.0 : 1.0) * ${f(H)};
              vec3 lo = transpose(mat3(instanceMatrix)) * (tc - fc);
              float l = length(lo.xy);
              vec2 dv = l > 0.01 ? lo.xy / l : vec2(0.0);
              float k = uOpen.y;
              transformed.xy += dv * k * (${f(TILE * 1.7)} + l * 0.2);
              disp += k * ${f(TILE)} * (0.4 + 1.6 * (1.0 - l / ${f(H)}));
              open = k;
            }
            // 격파 상태: 타일이 흩어진 채 멈춤
            disp += uDead * ${f(S * 0.7)} * (1.0 + rnd * 4.0);
            transformed.z += disp;
            vSurge = surge;
            vOpen = open;
            vTUv = uv;
            vSide = 1.0 - step(0.5, normal.z);
            vRipple = rip;
            vWeak = weak;
            vBeam = beam;
            vRand = rnd;
            vLocal = (instanceMatrix * vec4(transformed, 1.0)).xyz;
          }`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform float uTime, uCharge, uBeamAmt, uPulse, uDamage, uHeat, uFlash, uDead;
          uniform vec3 uSeam, uHot, uGold;
          varying vec2 vTUv;
          varying float vSide, vRipple, vWeak, vBeam, vRand, vSurge, vOpen;
          varying vec3 vLocal;
          float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          vec3 h33(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1,311.7,74.7)), dot(p, vec3(269.5,183.3,246.1)), dot(p, vec3(113.5,271.9,124.6)))) * 43758.5453); }
          // 보로노이 경계 = 균열 모양
          float crackDist(vec3 p){
            vec3 i = floor(p); vec3 f = fract(p);
            float d1 = 8.0, d2 = 8.0;
            for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
              vec3 g = vec3(float(x), float(y), float(z));
              vec3 r = g + h33(i + g) - f;
              float d = dot(r, r);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
            }
            return sqrt(d2) - sqrt(d1);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `#include <emissivemap_fragment>
          {
            float e = min(min(vTUv.x, 1.0 - vTUv.x), min(vTUv.y, 1.0 - vTUv.y));
            float top = 1.0 - vSide;
            float seam = smoothstep(0.05, 0.0, e) * top;
            vec3 ls = vLocal * ${f(2 / S)};
            float flow = 0.5 + 0.5 * sin(dot(ls, vec3(0.37, 0.29, 0.21)) * 0.9 - uTime * 2.4);
            float flow2 = pow(0.5 + 0.5 * sin(dot(ls, vec3(-0.21, 0.33, 0.27)) * 0.45 + uTime * 1.3), 8.0);
            vec3 seamCol = mix(uSeam, uHot, uHeat);
            // 멀리서는 틈 빛을 낮춰서 격자가 아니라 묵직한 한 덩어리로 보이게
            float far = smoothstep(60.0, 260.0, length(vViewPosition));
            vec3 em = seamCol * seam * (0.3 + 0.8 * flow + 1.8 * flow2) * (0.7 + 0.6 * uPulse) * mix(1.0, 0.45, far);
            em += seamCol * vSide * (0.35 + 0.6 * flow);
            em += seamCol * vRipple * (seam * 3.0 + 0.08);
            // 눈앞(1~2m)에서는 발광을 줄여서 화면이 하얗게 덮이지 않게
            float camD = length(vViewPosition);
            em *= mix(0.22, 1.0, smoothstep(2.0, 28.0, camD));
            em += uGold * vWeak * (1.6 + 1.2 * sin(uTime * 7.0)) * (0.6 + seam * 4.0 + vSide * 2.0);
            em += uHot * vBeam * (1.5 + 3.5 * uBeamAmt) * (0.5 + seam * 2.5 + vSide * 1.5);
            em += uHot * uCharge * (seam * 3.5 + vSide * 2.5) * (0.6 + 0.4 * sin(uTime * 30.0));
            // 표면 전류: 하얗게 지지직
            em += mix(uSeam, vec3(1.0), 0.5) * vSurge * (1.2 + seam * 5.0 + vSide * 3.0) * (0.6 + 0.4 * sin(uTime * 60.0 + vRand * 40.0));
            // 열린 면: 안쪽 옆면이 금빛으로
            em += uGold * vOpen * (vSide * 1.1 + seam * 1.2);
            // 균열: 전 세계 체력이 줄어들수록 더 넓게 퍼져요
            if (uDamage > 0.001) {
              float cd = crackDist(ls * 0.16);
              float spread = h3(floor(ls * 0.05));
              float mask = step(spread, uDamage * 1.15);
              em += uHot * smoothstep(0.07, 0.0, cd) * mask * top * (2.2 + 1.5 * flow);
            }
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
      weak: { face: number; i: number; j: number } | null;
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
    if (opts.weak) U.uWeak.value.set(opts.weak.face, opts.weak.i, opts.weak.j, 1);
    else U.uWeak.value.w = 0;
    U.uDamage.value = opts.damage;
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
    const openK = op ? op.k : 0;
    this.coreGrid.value = openK;
    this.coreMat.color.copy(seam).lerp(PALETTE.gold, openK * 0.75).multiplyScalar((0.8 + pulse * 0.6 + openK * 0.5) * (1 - U.uDead.value * 0.8));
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
