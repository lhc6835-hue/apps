// 1인칭 손에 든 무기. 별도 장면/카메라로 그려서 벽에 파묻히지 않아요.
import * as THREE from 'three';
import { PALETTE } from './stage';
import { spring } from './spring';

type Pose = { p: [number, number, number]; r: [number, number, number] };

const REST_RIFLE: Pose = { p: [0.27, -0.25, -0.5], r: [0, 0.04, 0] };
const ADS_RIFLE: Pose = { p: [0, -0.155, -0.36], r: [0, 0, 0] };
const REST_BLADE: Pose = { p: [0.3, -0.32, -0.55], r: [0.15, 0.1, -0.25] };

// 콤보별 [준비자세, 끝자세]
const SWINGS: [Pose, Pose][] = [
  [{ p: [0.5, 0.0, -0.45], r: [0.35, 0.3, -1.25] }, { p: [-0.4, -0.38, -0.5], r: [-0.45, 0.45, 1.4] }],
  [{ p: [-0.38, 0.02, -0.45], r: [0.25, -0.35, 1.3] }, { p: [0.5, -0.36, -0.5], r: [-0.35, -0.35, -1.5] }],
  [{ p: [0.08, 0.38, -0.32], r: [1.25, 0, 0.1] }, { p: [0.04, -0.48, -0.62], r: [-1.45, 0, 0] }],
];
export const SWING_TIMING = [
  { windup: 0.07, slash: 0.09, recover: 0.22 },
  { windup: 0.07, slash: 0.09, recover: 0.22 },
  { windup: 0.15, slash: 0.1, recover: 0.38 },
];

const lerpPose = (a: Pose, b: Pose, t: number): Pose => ({
  p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t],
  r: [a.r[0] + (b.r[0] - a.r[0]) * t, a.r[1] + (b.r[1] - a.r[1]) * t, a.r[2] + (b.r[2] - a.r[2]) * t],
});
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIn = (t: number) => t * t * t;

export class ViewModel {
  root = new THREE.Group();
  private rifle = new THREE.Group();
  private blade = new THREE.Group();
  private hand = new THREE.Group();
  muzzle = new THREE.Object3D();
  private flash: THREE.Mesh;
  private flashLight: THREE.PointLight;
  private slash: THREE.Mesh;
  private slashU = { uK: { value: 0 }, uSweep: { value: 0 }, uColor: { value: PALETTE.seam.clone() } };
  private bladeGlow: THREE.MeshBasicMaterial;
  private cellMat: THREE.MeshBasicMaterial;
  private slot = 0;
  private switchT = 1;
  private swingT = -1;
  private combo = 0;
  private recoil = 0;
  private recoilV = 0;
  private swayX = 0;
  private swayY = 0;
  private bobT = 0;
  private land = 0;
  private landV = 0;
  private ads = 0;
  private handOut = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    const metal = new THREE.MeshStandardMaterial({ color: 0x1a2130, metalness: 0.85, roughness: 0.28 });
    const metal2 = new THREE.MeshStandardMaterial({ color: 0x2b3446, metalness: 0.7, roughness: 0.35 });
    const glow = (k: number) => new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone().multiplyScalar(k) });
    const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      return o;
    };

    // ── 펄스 라이플
    const R = this.rifle;
    R.add(box(0.085, 0.11, 0.46, metal, 0, 0, -0.05));
    R.add(box(0.06, 0.035, 0.36, metal2, 0, 0.07, -0.08));
    R.add(box(0.07, 0.15, 0.07, metal2, 0, -0.11, 0.08)).children;
    R.children[R.children.length - 1].rotation.x = 0.35;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.34, 12), metal2);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.015, -0.42);
    R.add(barrel);
    this.cellMat = glow(1.6);
    R.add(box(0.092, 0.05, 0.16, this.cellMat, 0, -0.005, 0.02));
    R.add(box(0.09, 0.008, 0.3, glow(1.8), 0, 0.058, -0.12));
    for (const s of [-1, 1]) R.add(box(0.004, 0.012, 0.34, glow(1.6), s * 0.044, 0.02, -0.1));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 8, 20), glow(2.2));
    ring.position.set(0, 0.015, -0.59);
    R.add(ring);
    // 조준경
    R.add(box(0.03, 0.04, 0.08, metal, 0, 0.11, -0.02));
    R.add(box(0.012, 0.012, 0.005, glow(5), 0, 0.12, -0.065));
    this.muzzle.position.set(0, 0.015, -0.62);
    R.add(this.muzzle);
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.35),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uK: { value: 0 }, uRot: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform float uK, uRot; varying vec2 vUv;
          void main(){ vec2 c = vUv - 0.5; float r = length(c); float a = atan(c.y, c.x) + uRot;
            float star = pow(abs(cos(a * 3.0)), 18.0) * smoothstep(0.5, 0.0, r);
            float core = smoothstep(0.2, 0.0, r);
            gl_FragColor = vec4(vec3(0.6, 0.9, 1.0) * (star * 2.5 + core * 4.0) * uK, 1.0); }`,
      }),
    );
    this.flash.position.copy(this.muzzle.position);
    R.add(this.flash);
    this.flashLight = new THREE.PointLight(PALETTE.seam, 0, 2.5, 2);
    this.flashLight.position.copy(this.muzzle.position);
    R.add(this.flashLight);

    // ── 에너지 블레이드 (자루를 원점으로)
    const B = this.blade;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.2, 10), metal);
    hilt.position.y = -0.04;
    B.add(hilt);
    B.add(box(0.14, 0.025, 0.05, metal2, 0, 0.07, 0));
    B.add(box(0.15, 0.008, 0.055, glow(2.2), 0, 0.084, 0));
    const bladeCore = box(0.014, 0.95, 0.026, glow(1.5), 0, 0.56, 0);
    B.add(bladeCore);
    this.bladeGlow = new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone().multiplyScalar(1.0), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
    B.add(box(0.034, 1.0, 0.05, this.bladeGlow, 0, 0.57, 0));
    B.rotation.order = 'YXZ';

    // ── 왼손 갈고리 장치
    const Hd = this.hand;
    Hd.add(box(0.09, 0.07, 0.16, metal, 0, 0, 0));
    const hr = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.01, 8, 16), glow(4));
    hr.position.set(0, 0, -0.085);
    Hd.add(hr);
    Hd.position.set(-0.32, -0.42, -0.45);
    Hd.visible = false;

    // ── 베기 궤적
    this.slash = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 1.05, 48, 1, 0, Math.PI * 1.1),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: this.slashU,
        vertexShader: `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform float uK, uSweep; uniform vec3 uColor; varying vec2 vUv; varying vec3 vP;
          void main(){
            float ang = atan(vP.y, vP.x) / 3.4558;
            float r = length(vP.xy);
            float band = smoothstep(0.78, 0.97, r) * smoothstep(1.05, 0.99, r);
            float head = smoothstep(uSweep - 0.45, uSweep, ang) * step(ang, uSweep);
            float a = band * head * head * uK;
            gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.25) * a * 0.9, 1.0);
          }`,
      }),
    );
    this.slash.position.set(0, -0.05, -1.1);
    this.slash.visible = false;

    this.root.add(this.rifle, this.blade, this.hand, this.slash);
    this.applySlot();
  }

  private applySlot() {
    this.rifle.visible = this.slot === 0;
    this.blade.visible = this.slot === 1;
  }

  setSlot(slot: number) {
    if (slot === this.slot) return;
    this.slot = slot;
    this.switchT = 0;
    this.swingT = -1;
  }

  fire() {
    this.recoilV += 9;
    (this.flash.material as THREE.ShaderMaterial).uniforms.uK.value = 1;
    (this.flash.material as THREE.ShaderMaterial).uniforms.uRot.value = Math.random() * 6;
    this.flashLight.intensity = 6;
  }

  swing(combo: number) {
    this.combo = combo;
    this.swingT = 0;
  }

  grapple(on: boolean) {
    this.hand.visible = true;
    if (on) this.handOut = 1;
  }

  landing(speed: number) {
    this.landV -= Math.min(1, speed / 25) * 4;
  }

  /** 화면에서 총구가 보이는 위치 (NDC) */
  muzzleNDC(viewCam: THREE.Camera): THREE.Vector3 {
    return this.muzzle.getWorldPosition(new THREE.Vector3()).project(viewCam);
  }

  get swinging() {
    return this.swingT >= 0;
  }

  update(dt: number, s: { mdx: number; mdy: number; speed: number; ground: boolean; ads: boolean; time: number; grappling: boolean; tint: THREE.Color }) {
    // 마우스 움직임에 따라 무기가 살짝 늦게 따라옴
    this.swayX += (-s.mdx * 0.0006 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (s.mdy * 0.0006 - this.swayY) * Math.min(1, dt * 10);
    this.swayX = Math.max(-0.06, Math.min(0.06, this.swayX));
    this.swayY = Math.max(-0.06, Math.min(0.06, this.swayY));
    // 걸을 때 흔들림
    const moving = s.ground ? Math.min(1, s.speed / 9) : 0;
    this.bobT += dt * (6 + s.speed * 0.6) * (moving > 0.1 ? 1 : 0);
    const bobX = Math.sin(this.bobT) * 0.012 * moving;
    const bobY = Math.abs(Math.cos(this.bobT)) * 0.014 * moving;
    // 반동 / 착지 스프링
    [this.recoil, this.recoilV] = spring(this.recoil, this.recoilV, 260, 22, dt);
    [this.land, this.landV] = spring(this.land, this.landV, 160, 16, dt);
    // 교체
    this.switchT = Math.min(1, this.switchT + dt / 0.35);
    const sw = this.switchT < 1 ? Math.sin(this.switchT * Math.PI) : 0;
    if (this.switchT > 0.5) this.applySlot();
    this.ads += ((s.ads && this.slot === 0 ? 1 : 0) - this.ads) * Math.min(1, dt * 14);

    let pose: Pose;
    if (this.slot === 0) {
      pose = lerpPose(REST_RIFLE, ADS_RIFLE, this.ads);
      pose.p[2] += this.recoil * 0.06;
      pose.r[0] += this.recoil * 0.12;
    } else {
      pose = REST_BLADE;
      if (this.swingT >= 0) {
        const tm = SWING_TIMING[this.combo];
        this.swingT += dt;
        const [wind, end] = SWINGS[this.combo];
        const t = this.swingT;
        if (t < tm.windup) pose = lerpPose(REST_BLADE, wind, easeOut(t / tm.windup));
        else if (t < tm.windup + tm.slash) pose = lerpPose(wind, end, easeIn(Math.min(1, (t - tm.windup) / tm.slash)) * 0.7 + ((t - tm.windup) / tm.slash) * 0.3);
        else if (t < tm.windup + tm.slash + tm.recover) pose = lerpPose(end, REST_BLADE, easeOut((t - tm.windup - tm.slash) / tm.recover));
        else this.swingT = -1;
        // 베기 궤적
        const st = (t - tm.windup) / (tm.slash + 0.12);
        if (st > 0 && st < 1) {
          this.slash.visible = true;
          this.slashU.uK.value = 1 - st;
          this.slashU.uSweep.value = Math.min(1.1, st * 2.2);
          this.slash.rotation.set(this.combo === 2 ? 0 : -0.3, this.combo === 2 ? Math.PI / 2 : 0, this.combo === 0 ? Math.PI + 0.5 : this.combo === 1 ? -0.4 : 0);
          if (this.combo === 1) this.slash.rotation.y = Math.PI;
        } else this.slash.visible = false;
      } else this.slash.visible = false;
    }
    const g = this.slot === 0 ? this.rifle : this.blade;
    g.position.set(pose.p[0] + this.swayX + bobX * (1 - this.ads), pose.p[1] + this.swayY + bobY * (1 - this.ads) - sw * 0.45 + this.land * 0.05, pose.p[2]);
    g.rotation.set(pose.r[0] + this.swayY * 2, pose.r[1] + this.swayX * 2, pose.r[2]);

    // 총구 섬광
    const fm = this.flash.material as THREE.ShaderMaterial;
    fm.uniforms.uK.value *= Math.exp(-dt * 40);
    this.flashLight.intensity *= Math.exp(-dt * 30);
    this.cellMat.color.copy(s.tint).multiplyScalar(1.4 + Math.sin(s.time * 3) * 0.4);
    this.bladeGlow.opacity = 0.18 + 0.05 * Math.sin(s.time * 20);

    // 왼손
    this.handOut += ((s.grappling ? 1 : 0) - this.handOut) * Math.min(1, dt * 8);
    this.hand.visible = this.handOut > 0.02;
    this.hand.position.set(-0.3, -0.45 + this.handOut * 0.15, -0.45 - this.handOut * 0.12);
  }
}
