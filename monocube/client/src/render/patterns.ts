// 새 보스 패턴 연출: 타일 폭격(경고 원 + 날아오는 타일), 회전 레이저, 큐블릿(잡몹)
import * as THREE from 'three';
import { MINION, RAIN, SWEEP } from '../../../shared/boss';
import type { V3 } from '../../../shared/math';
import { PALETTE } from './stage';
import { screenFS } from './out';

const additive = (u: Record<string, { value: unknown }>, frag: string) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: u,
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: screenFS(frag),
  });

// ─────────────────────────────────────────── 타일 폭격
export interface RainView {
  key: string;
  x: number;
  z: number;
  warnAt: number;
  at: number;
  from: V3;
}

export class RainFx {
  private decals: { m: THREE.Mesh; u: { uK: { value: number }; uT: { value: number } } }[] = [];
  private meteors: THREE.Mesh[] = [];
  private glow: THREE.Mesh[] = [];
  constructor(scene: THREE.Scene, n = 24) {
    const disc = new THREE.CircleGeometry(1, 56);
    disc.rotateX(-Math.PI / 2);
    const box = new THREE.BoxGeometry(3.6, 3.6, 3.6);
    const mMat = new THREE.MeshStandardMaterial({ color: 0x8b93a3, roughness: 0.4, metalness: 0.3, emissive: PALETTE.hot.clone(), emissiveIntensity: 1.4 });
    const gMat = new THREE.MeshBasicMaterial({ color: PALETTE.hot.clone().multiplyScalar(2.5), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
    const gGeo = new THREE.BoxGeometry(5.2, 5.2, 5.2);
    for (let i = 0; i < n; i++) {
      const u = { uK: { value: 0 }, uT: { value: 0 }, uColor: { value: PALETTE.hot.clone() } };
      const m = new THREE.Mesh(
        disc,
        additive(
          u,
          /* glsl */ `
          uniform float uK, uT; uniform vec3 uColor; varying vec2 vUv;
          void main(){
            float r = length(vUv - 0.5) * 2.0;
            if (r > 1.0) discard;
            float edge = smoothstep(0.9, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r));
            float fill = step(r, uK) * 0.22;                       // 시간이 갈수록 차오르는 원
            float front = smoothstep(0.06, 0.0, abs(r - uK)) * 0.9; // 차오르는 경계
            float pulse = 0.65 + 0.35 * sin(uT * 18.0);
            float a = (edge * 1.4 + fill + front) * pulse;
            gl_FragColor = vec4(uColor * a * 1.6, 1.0);
          }`,
        ),
      );
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      this.decals.push({ m, u });
      const mt = new THREE.Mesh(box, mMat);
      mt.castShadow = true;
      mt.visible = false;
      scene.add(mt);
      this.meteors.push(mt);
      const g = new THREE.Mesh(gGeo, gMat);
      g.visible = false;
      scene.add(g);
      this.glow.push(g);
    }
  }

  /** 날아가는 타일 위치 (발사점 → 착탄점, 포물선) */
  static meteorPos(r: RainView, t: number): V3 | null {
    const k = (t - r.warnAt) / (r.at - r.warnAt);
    if (k < 0 || k > 1) return null;
    const e = k * k * (1.6 - 0.6 * k); // 처음엔 천천히, 끝에선 빠르게
    const x = r.from[0] + (r.x - r.from[0]) * e;
    const z = r.from[2] + (r.z - r.from[2]) * e;
    const y = r.from[1] + (1.8 - r.from[1]) * e + Math.sin(Math.PI * k) * 35;
    return [x, y, z];
  }

  update(list: RainView[], t: number) {
    let i = 0;
    for (const r of list) {
      if (i >= this.decals.length) break;
      if (t < r.warnAt || t > r.at + 0.25) continue;
      const d = this.decals[i];
      d.m.visible = true;
      d.m.position.set(r.x, 0.07, r.z);
      d.m.scale.setScalar(RAIN.radius);
      d.u.uK.value = Math.min(1, (t - r.warnAt) / (r.at - r.warnAt));
      d.u.uT.value = t;
      const mp = RainFx.meteorPos(r, t);
      const mt = this.meteors[i];
      const g = this.glow[i];
      mt.visible = g.visible = !!mp;
      if (mp) {
        mt.position.set(...mp);
        mt.rotation.set(t * 3.1 + i, t * 2.3, t * 1.7);
        g.position.copy(mt.position);
        g.rotation.copy(mt.rotation);
      }
      i++;
    }
    for (; i < this.decals.length; i++) {
      this.decals[i].m.visible = false;
      this.meteors[i].visible = false;
      this.glow[i].visible = false;
    }
  }
}

// ─────────────────────────────────────────── 회전 레이저
export class SweepFx {
  group = new THREE.Group();
  private arms: THREE.Mesh[] = [];
  private floors: THREE.Mesh[] = [];
  private armU = { uK: { value: 0 }, uT: { value: 0 }, uLive: { value: 0 }, uColor: { value: PALETTE.hot.clone() } };
  private floorU = { uK: { value: 0 }, uLive: { value: 0 }, uColor: { value: PALETTE.hot.clone() } };
  private column: THREE.Mesh;
  private colU = { uK: { value: 0 }, uT: { value: 0 }, uColor: { value: PALETTE.hot.clone() } };
  constructor(scene: THREE.Scene) {
    // 팔: 큐브 아래 중심에서 바깥으로 뻗은 붉은 빛 벽
    const armGeo = new THREE.PlaneGeometry(1, 1);
    armGeo.translate(0.5, 0.5, 0);
    const armMat = additive(
      this.armU,
      /* glsl */ `
      uniform float uK, uT, uLive; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        // 아래 40%(= 맞는 높이)는 진한 띠, 그 위로는 옅은 열기: 멀리서도 다가오는 게 보여요
        float band = smoothstep(0.42, 0.34, vUv.y);
        float haze = pow(1.0 - vUv.y, 2.0) * 0.45;
        float core = band + haze;
        float dash = mix(0.35 + 0.65 * step(0.5, fract(vUv.x * 60.0 - uT * 3.0)), 1.0, uLive);
        float flick = 0.85 + 0.15 * sin(uT * 40.0 + vUv.x * 30.0);
        float tip = smoothstep(1.0, 0.96, vUv.x);
        float a = core * dash * flick * tip * uK * mix(0.35, 2.2, uLive);
        gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.85, 0.75), band * uLive * 0.6) * a * 1.8, 1.0);
      }`,
    );
    const floorGeo = new THREE.PlaneGeometry(1, 1);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(0.5, 0, 0);
    const floorMat = additive(
      this.floorU,
      /* glsl */ `
      uniform float uK, uLive; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float w = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float a = pow(w, 3.0) * uK * mix(0.25, 1.0, uLive) * smoothstep(1.0, 0.95, vUv.x);
        gl_FragColor = vec4(uColor * a * 1.2, 1.0);
      }`,
    );
    for (let k = 0; k < SWEEP.arms; k++) {
      const arm = new THREE.Group();
      const wall = new THREE.Mesh(armGeo, armMat);
      wall.scale.set(SWEEP.length, SWEEP.height * 2.8, 1);
      const wall2 = wall.clone();
      wall2.rotation.x = Math.PI / 2; // 위에서 봐도 보이게 십자 모양
      wall2.position.y = SWEEP.height * 0.5;
      wall2.scale.set(SWEEP.length, SWEEP.halfWidth * 2, 1);
      wall2.position.z = -SWEEP.halfWidth;
      const fl = new THREE.Mesh(floorGeo, floorMat);
      fl.scale.set(SWEEP.length, 1, 16);
      fl.position.y = 0.06;
      arm.add(wall, wall2, fl);
      this.group.add(arm);
      this.arms.push(wall);
      this.floors.push(fl);
    }
    // 큐브 밑면에서 땅까지 내려오는 빛 기둥
    const colGeo = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true);
    colGeo.translate(0, 0.5, 0);
    this.column = new THREE.Mesh(
      colGeo,
      additive(
        this.colU,
        /* glsl */ `
        uniform float uK, uT; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          float s = 0.6 + 0.4 * sin(vUv.y * 40.0 - uT * 20.0);
          gl_FragColor = vec4(uColor * s * uK * 1.4, 1.0);
        }`,
      ),
    );
    this.group.add(this.column);
    this.group.visible = false;
    scene.add(this.group);
  }

  /** phase: -1 숨김, 0 예고, 1 발사 */
  set(phase: number, angle: number, cx: number, cz: number, bottomY: number, k: number, t: number) {
    if (phase < 0) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(cx, 0, cz);
    for (let i = 0; i < this.group.children.length - 1; i++) {
      this.group.children[i].rotation.y = -(angle + (i * Math.PI * 2) / SWEEP.arms);
    }
    this.armU.uK.value = k;
    this.armU.uT.value = t;
    this.armU.uLive.value = phase;
    this.floorU.uK.value = k;
    this.floorU.uLive.value = phase;
    this.colU.uK.value = k * (phase ? 1 : 0.4);
    this.colU.uT.value = t;
    this.column.scale.set(phase ? 3 : 1.5, Math.max(1, bottomY), phase ? 3 : 1.5);
  }
}

// ─────────────────────────────────────────── 큐블릿
export interface MinionDraw {
  id: number;
  p: V3;
  hp: number;
  flash: number;
}

export class MinionView {
  private body: THREE.InstancedMesh;
  private core: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private c = new THREE.Color();
  constructor(scene: THREE.Scene) {
    const s = MINION.radius * 1.35;
    // 하얀 보스와 대비되게: 검은 금속 몸통이 붉게 달아올라 있어요 (빛 번짐으로 멀리서도 보임)
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.3, metalness: 0.6, emissive: PALETTE.hot.clone(), emissiveIntensity: 1.6 });
    this.body = new THREE.InstancedMesh(new THREE.BoxGeometry(s, s, s), bodyMat, MINION.max);
    this.body.castShadow = true;
    this.body.frustumCulled = false;
    this.body.count = 0;
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    this.core = new THREE.InstancedMesh(new THREE.BoxGeometry(s * 1.45, s * 1.45, s * 1.45), coreMat, MINION.max);
    this.core.frustumCulled = false;
    this.core.count = 0;
    this.core.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MINION.max * 3), 3);
    scene.add(this.body, this.core);
  }

  set(list: MinionDraw[], t: number) {
    const n = Math.min(list.length, MINION.max);
    for (let i = 0; i < n; i++) {
      const d = list[i];
      const sp = 1.3 + (d.id % 5) * 0.2;
      this.e.set(t * sp + d.id, t * sp * 0.7, t * 0.5 + d.id * 0.3);
      this.q.setFromEuler(this.e);
      const pulse = 1 + 0.06 * Math.sin(t * 9 + d.id);
      const sc = (1 + d.flash * 0.25) * pulse;
      this.m.compose(new THREE.Vector3(...d.p), this.q, new THREE.Vector3(sc, sc, sc));
      this.body.setMatrixAt(i, this.m);
      this.core.setMatrixAt(i, this.m);
      // 체력이 줄수록 붉게 달아오르고, 맞으면 하얗게 번쩍
      const hurt = 1 - d.hp / MINION.hp;
      this.c.copy(PALETTE.hot).lerp(new THREE.Color(1, 0.6, 0.2), hurt * 0.6).multiplyScalar(0.22 + 0.1 * Math.sin(t * 12 + d.id));
      this.c.lerp(new THREE.Color(1, 1, 1), d.flash * 0.8);
      this.core.setColorAt(i, this.c);
    }
    this.body.count = this.core.count = n;
    this.body.instanceMatrix.needsUpdate = true;
    this.core.instanceMatrix.needsUpdate = true;
    if (this.core.instanceColor) this.core.instanceColor.needsUpdate = true;
  }
}
