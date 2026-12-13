// 갈고리 연출: 날아가는 갈고리 머리, 출렁이는 줄, 꽂힐 때의 불꽃과 줄 튕김, 감아 들이기.
// 물리(서버 판정)는 shared/physics.ts에 있고, 여기는 보이는 것만 담당해요.
// 내 갈고리와 다른 플레이어의 갈고리가 같은 클래스를 써요.

import * as THREE from 'three';
import { PALETTE } from './stage';
import type { Particles } from './effects';
import { spring } from './spring';
import { screenFS } from './out';

type V3 = [number, number, number];

const ROPE_SEG = 72;

const ropeVS = /* glsl */ `
uniform vec3 uA, uB, uCam;
uniform float uSlack, uWave, uWaveK, uPhase, uR, uBuzz, uTime;
varying float vT;
varying float vLen;
varying float vCam;
void main() {
  float t = position.y;
  vec3 D = uB - uA;
  float L = max(length(D), 1e-3);
  vec3 dir = D / L;
  vec3 ref = abs(dir.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 side = normalize(cross(dir, ref));
  vec3 up = cross(side, dir);
  // 처짐: 줄에 수직인 중력 방향으로 포물선
  vec3 g = vec3(0.0, -1.0, 0.0);
  vec3 gp = g - dir * dot(g, dir);
  float env = sin(3.14159 * t);
  vec3 c = uA + D * t + gp * (uSlack * 4.0 * t * (1.0 - t));
  // 출렁임: 갈고리 쪽에서 손 쪽으로 흘러가는 나선 파동
  float ph = t * uWaveK - uPhase;
  c += (side * sin(ph) + up * cos(ph * 0.83 + 1.3)) * uWave * env;
  // 팽팽할 때의 잔떨림
  c += (side * sin(t * L * 2.4 + uTime * 61.0) + up * sin(t * L * 1.9 - uTime * 47.0)) * uBuzz * env;
  float camD = length(c - uCam);
  // 멀리서도 가는 선으로 보이게 거리에 따라 굵어져요
  float r = max(uR, camD * 0.0009);
  vec3 p = c + (side * position.x + up * position.z) * r;
  vT = t;
  vLen = L;
  vCam = camD;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const ropeFS = /* glsl */ `
uniform vec3 uColor;
uniform float uBright, uPulse, uFade;
varying float vT;
varying float vLen;
varying float vCam;
void main() {
  // 사슬 마디처럼 밝고 어두운 무늬
  float link = 0.85 + 0.15 * step(0.5, fract(vT * vLen / 0.32));
  // 줄을 타고 흘러가는 빛 (꽂히는 순간의 팽팽함)
  float pulse = uPulse >= 0.0 ? exp(-pow((vT - uPulse) * vLen / 2.5, 2.0)) * 3.0 : 0.0;
  // 손 바로 앞은 살짝 흐리게 (화면을 가리지 않게)
  float nearFade = 0.25 + 0.75 * smoothstep(0.4, 6.0, vCam);
  float a = (link * uBright + pulse) * nearFade * uFade;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

/** 동그란 빛 번짐 텍스처 (한 번만 만들어요) */
let glowTex: THREE.Texture | null = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

const easeIn = (k: number) => k * k;
const easeOut = (k: number) => 1 - (1 - k) * (1 - k);

export type HookPhase = 'idle' | 'fly' | 'latched' | 'reel' | 'miss';

export interface HookFrame {
  /** 줄이 시작되는 곳 (월드) */
  anchor: V3;
  /** 갈고리 목표 (월드, 날아가거나 꽂혀 있을 때) */
  target?: V3;
  /** 날아간 정도 0~1 */
  prog?: number;
  /** 끌려가는 속도 (m/s) */
  speed?: number;
}

export class HookRope {
  phase: HookPhase = 'idle';
  private rope: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;
  private head = new THREE.Group();
  private prongs: THREE.Object3D[] = [];
  private headGlow: THREE.Sprite;
  private ring: THREE.Mesh;
  private ringT = -1;
  private color: THREE.Color;

  /** 갈고리 머리의 현재 위치와 날아가는 방향 */
  private end = new THREE.Vector3();
  private dir = new THREE.Vector3(0, 0, -1);
  private normal = new THREE.Vector3(0, 1, 0);
  // 줄 처짐 스프링 (꽂히는 순간 팽팽하게 튕겨요)
  private slack = 0;
  private slackV = 0;
  private wave = 0;
  private phase0 = 0;
  private pulse = -1;
  private open = 0;
  private openV = 0;
  private t = 0;
  // 감아 들이기 / 빗나감
  private from = new THREE.Vector3();
  private missTo = new THREE.Vector3();
  private dur = 0.25;
  /** 감아 들이기가 끝나는 순간 한 번 불러요 (손에 철컥 돌아옴) */
  onHome: (() => void) | null = null;

  constructor(
    scene: THREE.Scene,
    private particles: Particles,
    private mine: boolean,
  ) {
    this.color = PALETTE.seam.clone().multiplyScalar(mine ? 2.2 : 1.8);
    const g = new THREE.CylinderGeometry(1, 1, 1, 6, ROPE_SEG, true);
    g.translate(0, 0.5, 0);
    this.u = {
      uA: { value: new THREE.Vector3() },
      uB: { value: new THREE.Vector3() },
      uCam: { value: new THREE.Vector3() },
      uSlack: { value: 0 },
      uWave: { value: 0 },
      uWaveK: { value: 12 },
      uPhase: { value: 0 },
      uR: { value: mine ? 0.01 : 0.03 },
      uBuzz: { value: 0 },
      uTime: { value: 0 },
      uColor: { value: this.color },
      uBright: { value: 1 },
      uPulse: { value: -1 },
      uFade: { value: 1 },
    };
    this.rope = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: ropeVS,
        fragmentShader: screenFS(ropeFS),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.rope.frustumCulled = false;
    this.rope.visible = false;

    // ── 갈고리 머리: 가운데 촉 + 갈퀴 3개. +Z가 날아가는 방향
    const hot = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(1.4) });
    const dark = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.07, 0.09) });
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 6), hot);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 0.16;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.26, 6), dark);
    core.rotation.x = Math.PI / 2;
    core.position.z = -0.1;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.022, 6, 14), hot);
    band.position.z = -0.02;
    this.head.add(tip, core, band);
    for (let i = 0; i < 3; i++) {
      // 갈퀴: 뿌리는 몸통에, 끝은 앞쪽으로 휘어 있어요
      const pivot = new THREE.Group();
      pivot.rotation.z = (i / 3) * Math.PI * 2;
      const arm = new THREE.Group();
      arm.position.set(0, 0.1, -0.12);
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.04, 0.34), dark);
      shaft.position.z = 0.15;
      const claw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), hot);
      claw.position.set(0, -0.05, 0.31);
      claw.rotation.x = 0.6;
      arm.add(shaft, claw);
      pivot.add(arm);
      this.head.add(pivot);
      this.prongs.push(arm);
    }
    this.headGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: this.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    this.head.add(this.headGlow);
    this.head.visible = false;

    // 꽂힌 자리에 퍼지는 고리
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 1, 40),
      new THREE.MeshBasicMaterial({ color: this.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.visible = false;
    scene.add(this.rope, this.head, this.ring);
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.rope, this.head, this.ring);
    this.rope.geometry.dispose();
    (this.rope.material as THREE.Material).dispose();
  }

  /** 갈고리 머리의 현재 위치 (월드) */
  get tip() {
    return this.end;
  }

  get busy() {
    return this.phase !== 'idle';
  }

  /** 발사: 손에서 갈고리가 튀어 나가요 */
  fire(anchor: V3) {
    this.phase = 'fly';
    this.end.set(...anchor);
    this.slack = 0;
    this.slackV = 0;
    this.wave = 1;
    this.pulse = -1;
    this.open = 0;
    this.openV = 0;
  }

  /** 빗나감: 바라보는 쪽으로 조금 날아갔다가 힘없이 돌아와요 */
  miss(anchor: V3, look: V3) {
    this.phase = 'miss';
    this.t = 0;
    this.end.set(...anchor);
    this.from.set(...anchor);
    this.missTo.set(...anchor).addScaledVector(new THREE.Vector3(...look), 38);
    this.dir.set(...look).normalize();
    this.wave = 1;
    this.slack = 0;
    this.open = 0;
  }

  /** 꽂힘: 갈퀴가 벌어져 박히고, 불꽃이 튀고, 줄이 팽팽하게 튕겨요 */
  latch(at: V3, normal?: V3) {
    if (this.phase === 'idle' || this.phase === 'reel') this.phase = 'fly';
    this.end.set(...at);
    if (normal) this.normal.set(...normal).normalize();
    else this.normal.copy(this.dir).negate();
    this.phase = 'latched';
    // 처져 있던 줄이 위로 한 번 튕겼다가 팽팽해져요
    this.slackV = -Math.max(6, this.slack * 30) - 4;
    this.pulse = 1;
    this.openV = 26;
    this.wave *= 0.5;
    // 불꽃
    const n: V3 = [this.normal.x, this.normal.y, this.normal.z];
    const hot = this.color.clone().multiplyScalar(1.6);
    const white = new THREE.Color(2.2, 2.2, 2.4);
    this.particles.burst(at, this.mine ? 34 : 16, 22, hot, { spread: n, cone: 2.4, life: 0.45, size: 0.14, grav: 16 });
    this.particles.burst(at, 3, 1, white, { life: 0.1, size: this.mine ? 1.6 : 1.1 });
    this.ring.position.set(...at).addScaledVector(this.normal, 0.06);
    this.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.normal);
    this.ringT = 0;
  }

  /** 줄을 풀고 손으로 감아 들여요 (착지, 점프로 끊기, 빗나감) */
  reel() {
    if (this.phase === 'idle' || this.phase === 'reel') return;
    this.phase = 'reel';
    this.t = 0;
    this.from.copy(this.end);
    this.slackV = 5;
    this.wave = Math.max(this.wave, 0.7);
    this.openV = -18;
  }

  /** 꽂힐 자리가 부서져 떨어져 나감: 불꽃만 튀고 감아 들여요 */
  lost() {
    const p: V3 = [this.end.x, this.end.y, this.end.z];
    this.particles.burst(p, 14, 10, this.color.clone().multiplyScalar(1.2), { life: 0.35, size: 0.12, grav: 20 });
    this.reel();
  }

  update(dt: number, cam: THREE.Camera, f: HookFrame, time: number) {
    if (this.phase === 'idle') {
      this.rope.visible = this.head.visible = false;
      this.updateRing(dt);
      return;
    }
    this.t += dt;
    const A = new THREE.Vector3(...f.anchor);
    const L0 = this.end.distanceTo(A);

    if (this.phase === 'fly') {
      if (f.target) {
        const T = new THREE.Vector3(...f.target);
        const k = Math.max(0, Math.min(1, f.prog ?? 0));
        const p = A.clone().lerp(T, k);
        const d = p.clone().sub(this.end);
        if (d.lengthSq() > 1e-6) this.dir.copy(T).sub(A).normalize();
        this.end.copy(p);
        // 흐르는 불씨 꼬리
        // 손 바로 앞에서는 불씨를 안 뿌려요 (화면을 가리지 않게)
        if (p.distanceTo(cam.position) > 5 && Math.random() < (this.mine ? 0.9 : 0.5)) {
          const back = this.dir.clone().multiplyScalar(-6);
          this.particles.emit([p.x, p.y, p.z], [back.x + (Math.random() - 0.5) * 2, back.y + (Math.random() - 0.5) * 2, back.z + (Math.random() - 0.5) * 2], 0.22, 0.32, this.color, 4, 0);
        }
      }
      // 풀려 나가는 줄: 느슨하게 처지고 크게 출렁여요
      const L = this.end.distanceTo(A);
      this.slack = Math.min(6, 0.04 * L) * (1 - 0.5 * (f.prog ?? 0));
      this.wave = Math.min(1.8, 0.012 * L + 0.25);
    } else if (this.phase === 'latched') {
      if (f.target) this.end.set(...f.target);
      // 팽팽해지는 스프링 (살짝 넘쳤다 돌아오는 '팅')
      [this.slack, this.slackV] = spring(this.slack, this.slackV, 260, 9, dt);
      this.wave *= Math.exp(-dt * 7);
    } else if (this.phase === 'reel' || this.phase === 'miss') {
      if (this.phase === 'miss') {
        // 0.14초 동안 날아가고, 이어서 감아 들여요
        const k = Math.min(1, this.t / 0.14);
        this.end.copy(this.from).lerp(this.missTo, easeOut(k));
        if (k >= 1) {
          this.phase = 'reel';
          this.t = 0;
          this.from.copy(this.end);
          this.slackV = 3;
        }
      } else {
        this.dur = Math.max(0.16, Math.min(0.38, this.from.distanceTo(A) / 260));
        const k = Math.min(1, this.t / this.dur);
        this.end.copy(this.from).lerp(A, easeIn(k));
        this.dir.copy(this.end).sub(A).normalize().negate();
        if (k >= 1) {
          this.phase = 'idle';
          this.rope.visible = this.head.visible = false;
          this.onHome?.();
          return;
        }
      }
      const L = this.end.distanceTo(A);
      // 느슨해진 줄이 출렁이며 딸려 와요
      this.slack += (Math.min(4, 0.05 * L) - this.slack) * Math.min(1, dt * 10);
      this.wave += (Math.min(1.4, 0.015 * L + 0.2) - this.wave) * Math.min(1, dt * 8);
    }

    // 갈퀴: 날 때는 접혀 있다가 꽂히는 순간 확 벌어져 박혀요
    const openTarget = this.phase === 'latched' ? 1 : 0;
    let od: number;
    [od, this.openV] = spring(this.open - openTarget, this.openV, 420, 18, dt);
    this.open = od + openTarget;
    for (const arm of this.prongs) arm.rotation.x = -0.15 - this.open * 0.75;

    // ── 줄
    this.phase0 += dt * (this.phase === 'latched' ? 22 : 34);
    const speed = f.speed ?? 0;
    this.u.uA.value.copy(A);
    this.u.uB.value.copy(this.end);
    this.u.uCam.value.copy(cam.position);
    this.u.uSlack.value = this.slack;
    this.u.uWave.value = this.wave;
    this.u.uWaveK.value = Math.max(6, Math.min(26, L0 / 6));
    this.u.uPhase.value = this.phase0;
    this.u.uBuzz.value = this.phase === 'latched' ? 0.004 + speed * 0.00012 : 0;
    this.u.uTime.value = time;
    if (this.pulse >= 0) {
      this.pulse -= dt / 0.16;
      if (this.pulse < 0) this.pulse = -1;
    }
    this.u.uPulse.value = this.pulse;
    this.u.uBright.value = this.phase === 'latched' ? 1.15 + speed * 0.006 : 0.75;
    this.rope.visible = true;

    // ── 머리
    this.head.visible = true;
    this.head.position.copy(this.end);
    const fwd = this.phase === 'latched' ? this.normal.clone().negate() : this.dir;
    this.head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd);
    if (this.phase !== 'latched') this.head.rotateZ(time * (this.phase === 'fly' ? 26 : -14));
    const camD = this.end.distanceTo(cam.position);
    // 멀리 가도 보이게 거리에 따라 조금씩 커져요
    this.head.scale.setScalar(Math.max(1, camD * 0.018) * (this.mine ? 1 : 1.3));
    const gs = (this.phase === 'latched' ? 1.4 : 1) * (0.9 + Math.sin(time * 30) * 0.1);
    this.headGlow.scale.setScalar(gs);
    this.headGlow.material.opacity = this.phase === 'latched' ? 0.8 : 0.55;
    this.updateRing(dt);
  }

  private updateRing(dt: number) {
    if (this.ringT < 0) {
      this.ring.visible = false;
      return;
    }
    this.ringT += dt;
    const k = this.ringT / 0.35;
    if (k >= 1) {
      this.ringT = -1;
      this.ring.visible = false;
      return;
    }
    this.ring.visible = true;
    this.ring.scale.setScalar(0.4 + easeOut(k) * (this.mine ? 4.5 : 3));
    (this.ring.material as THREE.MeshBasicMaterial).opacity = (1 - k) * (1 - k);
  }
}
