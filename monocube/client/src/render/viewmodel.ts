// 1인칭 손에 든 무기. 별도 장면/카메라로 그려서 벽에 파묻히지 않아요.
import * as THREE from 'three';
import { PALETTE } from './stage';
import { MELEE, type MeleeDef, RANGED, type RangedDef } from '../../../shared/weapons';

const colorOf = (c: [number, number, number]) => new THREE.Color(c[0], c[1], c[2]);
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  return o;
};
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
  private flash!: THREE.Mesh;
  private flashLight!: THREE.PointLight;
  private slash: THREE.Mesh;
  private slashU = { uK: { value: 0 }, uSweep: { value: 0 }, uColor: { value: PALETTE.seam.clone() } };
  private bladeGlow = new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone(), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
  private cellMat!: THREE.MeshBasicMaterial;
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
  // 갈고리 장치: 반동/당김 스프링, 장전된 갈고리 머리
  private handKick = 0;
  private handKickV = 0;
  private handAim = new THREE.Quaternion();
  private hookLoaded!: THREE.Group;
  private loadPop = 1;
  private loadPopV = 0;
  private hookOut = false;
  private hookCoil!: THREE.Mesh;
  private handShake = 0;
  /** 갈고리 줄이 나가는 구멍 */
  private hookMuzzle = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    const metal = new THREE.MeshStandardMaterial({ color: 0x1a2130, metalness: 0.85, roughness: 0.28 });
    const metal2 = new THREE.MeshStandardMaterial({ color: 0x2b3446, metalness: 0.7, roughness: 0.35 });
    const glow = (k: number) => new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone().multiplyScalar(k) });

    this.metal = metal;
    this.metal2 = metal2;
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.35),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uK: { value: 0 }, uRot: { value: 0 }, uColor: { value: new THREE.Color(0.6, 0.9, 1.0) } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform float uK, uRot; uniform vec3 uColor; varying vec2 vUv;
          void main(){ vec2 c = vUv - 0.5; float r = length(c); float a = atan(c.y, c.x) + uRot;
            float star = pow(abs(cos(a * 3.0)), 18.0) * smoothstep(0.5, 0.0, r);
            float core = smoothstep(0.2, 0.0, r);
            gl_FragColor = vec4(uColor * (star * 2.5 + core * 4.0) * uK, 1.0); }`,
      }),
    );
    this.flashLight = new THREE.PointLight(PALETTE.seam, 0, 2.5, 2);
    this.setWeapons(RANGED[0], 0, MELEE[0], 0);

    // ── 왼손 갈고리 장치 (손목에 찬 발사기, -Z가 앞)
    const Hd = this.hand;
    Hd.add(box(0.1, 0.075, 0.2, metal, 0, 0, 0.02));
    Hd.add(box(0.06, 0.03, 0.16, metal2, 0, 0.05, 0.03));
    // 줄 감개 (돌아가요)
    this.hookCoil = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 12), metal2);
    this.hookCoil.rotation.z = Math.PI / 2;
    this.hookCoil.position.set(0.065, -0.005, 0.05);
    Hd.add(this.hookCoil);
    const coilGlow = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.007, 6, 18), glow(3));
    coilGlow.rotation.y = Math.PI / 2;
    coilGlow.position.copy(this.hookCoil.position);
    Hd.add(coilGlow);
    const hr = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.01, 8, 16), glow(4));
    hr.position.set(0, 0, -0.085);
    Hd.add(hr);
    // 장전된 갈고리 머리 (쏘면 사라졌다가 감겨 돌아오면 철컥 다시 보여요)
    const hl = new THREE.Group();
    const tipM = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.08, 6), glow(5));
    tipM.rotation.x = -Math.PI / 2;
    tipM.position.z = -0.05;
    hl.add(tipM);
    for (let i = 0; i < 3; i++) {
      const pv = new THREE.Group();
      pv.rotation.z = (i / 3) * Math.PI * 2;
      const cl = box(0.012, 0.012, 0.06, metal2, 0, 0.026, -0.02);
      cl.rotation.x = 0.35;
      pv.add(cl);
      hl.add(pv);
    }
    hl.position.z = -0.1;
    Hd.add(hl);
    this.hookMuzzle.position.set(0, 0, -0.13);
    Hd.add(this.hookMuzzle);
    this.hookLoaded = hl;
    Hd.position.set(-0.32, -0.42, -0.45);
    Hd.scale.setScalar(0.75);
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

    this.root.add(this.hand, this.slash);
    this.applySlot();
  }

  // ─────────────────────────────────────────── 무기 모델 (등급이 높을수록 화려하게)
  private metal!: THREE.MeshStandardMaterial;
  private metal2!: THREE.MeshStandardMaterial;
  private spinners: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
  private glows: { m: THREE.MeshBasicMaterial; base: THREE.Color; k: number }[] = [];
  private rangedDef: RangedDef = RANGED[0];
  private meleeDef: MeleeDef = MELEE[0];
  private swingSpeed = 1;

  /** 장착 무기가 바뀌면 손에 든 모델을 다시 만들어요 */
  setWeapons(r: RangedDef, rLv: number, m: MeleeDef, mLv: number) {
    for (const g of [this.rifle, this.blade]) {
      this.root.remove(g);
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const mt of mats) if (mt !== this.metal && mt !== this.metal2 && mt !== this.flash.material && mt !== this.bladeGlow) mt.dispose();
        }
      });
    }
    this.spinners = [];
    this.glows = [];
    this.rangedDef = r;
    this.meleeDef = m;
    this.swingSpeed = m.speed;
    this.rifle = this.buildRanged(r, rLv);
    this.blade = this.buildMelee(m, mLv);
    this.root.add(this.rifle, this.blade);
    (this.flash.material as THREE.ShaderMaterial).uniforms.uColor.value = colorOf(r.color).multiplyScalar(0.8);
    this.flashLight.color = colorOf(r.color).multiplyScalar(0.6);
    this.slashU.uColor.value = colorOf(m.color);
    this.applySlot();
  }

  /** 손에 든 무기는 카메라 바로 앞이라 조금만 밝아도 화면 전체가 번져요. 색은 가장 밝은 채널을 1로 맞추고 약하게 */
  private glowMat(c: THREE.Color, k: number) {
    const n = c.clone().multiplyScalar(1 / Math.max(c.r, c.g, c.b, 0.001));
    const m = new THREE.MeshBasicMaterial({ color: n.multiplyScalar(k * 0.62) });
    this.glows.push({ m, base: c.clone(), k });
    return m;
  }

  private buildRanged(w: RangedDef, lv: number): THREE.Group {
    const R = new THREE.Group();
    const c = colorOf(w.color);
    const shine = 1 + w.rarity * 0.1 + lv * 0.04;
    const G = (k: number) => this.glowMat(c, k * shine);
    const M = this.metal;
    const M2 = this.metal2;
    let muzzleZ = -0.62;
    let muzzleY = 0.015;
    const cyl = (r1: number, r2: number, len: number, m: THREE.Material, z: number, y = 0.015, seg = 12) => {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), m);
      o.rotation.x = Math.PI / 2;
      o.position.set(0, y, z);
      R.add(o);
      return o;
    };
    const ring = (r: number, t: number, z: number, k: number, y = 0.015) => {
      const o = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 24), G(k));
      o.position.set(0, y, z);
      R.add(o);
      return o;
    };
    switch (w.model) {
      case 'scatter': {
        R.add(box(0.13, 0.12, 0.4, M, 0, 0, -0.04));
        R.add(box(0.07, 0.15, 0.07, M2, 0, -0.11, 0.1)).rotation.x = 0.35;
        for (const x of [-0.035, 0.035]) {
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.26, 12), M2);
          b.rotation.x = Math.PI / 2;
          b.position.set(x, 0.02, -0.34);
          R.add(b);
          const rr = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 8, 18), G(2.2));
          rr.position.set(x, 0.02, -0.47);
          R.add(rr);
        }
        for (let i = 0; i < 3; i++) R.add(box(0.135, 0.012, 0.03, G(1.8), 0, 0.03 - i * 0.03, 0.02 - i * 0.06));
        muzzleZ = -0.5;
        muzzleY = 0.02;
        break;
      }
      case 'carbine': {
        R.add(box(0.075, 0.1, 0.38, M, 0, 0, -0.02));
        R.add(box(0.05, 0.03, 0.42, M2, 0, 0.065, -0.07));
        R.add(box(0.06, 0.13, 0.06, M2, 0, -0.1, 0.06)).rotation.x = 0.3;
        cyl(0.02, 0.022, 0.3, M2, -0.36);
        R.add(box(0.08, 0.006, 0.36, G(2), 0, 0.082, -0.08));
        for (let i = 0; i < 3; i++) R.add(box(0.082, 0.02, 0.018, G(1.7), 0, 0.0, -0.12 - i * 0.05));
        ring(0.026, 0.006, -0.52, 2.4);
        muzzleZ = -0.54;
        break;
      }
      case 'rail': {
        R.add(box(0.08, 0.11, 0.42, M, 0, 0, 0.0));
        R.add(box(0.07, 0.15, 0.07, M2, 0, -0.11, 0.1)).rotation.x = 0.35;
        cyl(0.018, 0.02, 0.62, M2, -0.5);
        for (let i = 0; i < 4; i++) {
          const o = ring(0.034, 0.008, -0.28 - i * 0.12, 2.4);
          this.spinners.push({ o, axis: 'z', speed: 0 });
        }
        R.add(box(0.04, 0.05, 0.16, M, 0, 0.11, -0.02));
        R.add(box(0.016, 0.016, 0.004, G(5), 0, 0.12, -0.1));
        R.add(box(0.004, 0.01, 0.55, G(2), 0.026, 0.035, -0.4));
        R.add(box(0.004, 0.01, 0.55, G(2), -0.026, 0.035, -0.4));
        muzzleZ = -0.83;
        break;
      }
      case 'prism': {
        R.add(box(0.08, 0.1, 0.34, M, 0, 0, 0));
        R.add(box(0.06, 0.13, 0.06, M2, 0, -0.1, 0.08)).rotation.x = 0.3;
        cyl(0.03, 0.02, 0.18, M2, -0.24);
        const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), G(1.8));
        cr.position.set(0, 0.015, -0.4);
        R.add(cr);
        this.spinners.push({ o: cr, axis: 'z', speed: 3 });
        for (let i = 0; i < 2; i++) {
          const o = ring(0.075 + i * 0.02, 0.005, -0.4, 1.8);
          o.rotation.y = i ? 0.9 : -0.9;
          this.spinners.push({ o, axis: 'x', speed: i ? 2.2 : -2.6 });
        }
        muzzleZ = -0.47;
        break;
      }
      case 'launcher': {
        cyl(0.07, 0.07, 0.6, M, -0.1, 0.02, 16);
        R.add(box(0.06, 0.14, 0.07, M2, 0, -0.12, 0.08)).rotation.x = 0.3;
        R.add(box(0.05, 0.06, 0.14, M2, 0.0, 0.1, -0.02));
        ring(0.07, 0.012, -0.4, 2.6, 0.02);
        ring(0.072, 0.008, -0.12, 1.4, 0.02);
        const core = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), G(1.1));
        core.position.set(0, 0.02, -0.398);
        core.rotation.y = Math.PI;
        R.add(core);
        muzzleZ = -0.42;
        muzzleY = 0.02;
        break;
      }
      case 'star': {
        const gold = new THREE.MeshStandardMaterial({ color: 0x3a2a12, metalness: 0.95, roughness: 0.2 });
        R.add(box(0.085, 0.11, 0.44, gold, 0, 0, -0.04));
        R.add(box(0.06, 0.035, 0.36, M, 0, 0.07, -0.08));
        R.add(box(0.07, 0.15, 0.07, gold, 0, -0.11, 0.08)).rotation.x = 0.35;
        cyl(0.02, 0.026, 0.3, gold, -0.4);
        R.add(box(0.09, 0.008, 0.3, G(2), 0, 0.058, -0.12));
        for (const x of [-1, 1]) R.add(box(0.004, 0.012, 0.36, G(1.8), x * 0.044, 0.02, -0.1));
        const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.032, 0), G(2.2));
        st.position.set(0, 0.015, -0.6);
        R.add(st);
        this.spinners.push({ o: st, axis: 'y', speed: 4 });
        for (let i = 0; i < 3; i++) {
          const o = ring(0.05 + i * 0.012, 0.004, -0.6, 2.4 - i * 0.4);
          o.rotation.x = i * 1.1;
          this.spinners.push({ o, axis: (['x', 'y', 'z'] as const)[i], speed: 1.5 + i });
        }
        muzzleZ = -0.66;
        break;
      }
      default: {
        // 펄스 라이플
        R.add(box(0.085, 0.11, 0.46, M, 0, 0, -0.05));
        R.add(box(0.06, 0.035, 0.36, M2, 0, 0.07, -0.08));
        R.add(box(0.07, 0.15, 0.07, M2, 0, -0.11, 0.08)).rotation.x = 0.35;
        cyl(0.022, 0.026, 0.34, M2, -0.42);
        R.add(box(0.09, 0.008, 0.3, G(1.8), 0, 0.058, -0.12));
        for (const x of [-1, 1]) R.add(box(0.004, 0.012, 0.34, G(1.6), x * 0.044, 0.02, -0.1));
        ring(0.03, 0.008, -0.59, 2.2);
        R.add(box(0.03, 0.04, 0.08, M, 0, 0.11, -0.02));
        R.add(box(0.012, 0.012, 0.005, G(5), 0, 0.12, -0.065));
      }
    }
    // 에너지 셀 (맥박)
    this.cellMat = G(1.6);
    R.add(box(0.092, 0.05, 0.16, this.cellMat, 0, -0.005, 0.02));
    // 강화 표시: 옆면에 작은 빛 점 (+1 ~ +5)
    for (let i = 0; i < lv; i++) R.add(box(0.006, 0.012, 0.012, G(3), 0.05, -0.03, 0.07 - i * 0.025));
    this.muzzle.position.set(0, muzzleY, muzzleZ);
    R.add(this.muzzle);
    this.flash.position.copy(this.muzzle.position);
    R.add(this.flash);
    this.flashLight.position.copy(this.muzzle.position);
    R.add(this.flashLight);
    return R;
  }

  private buildMelee(w: MeleeDef, lv: number): THREE.Group {
    const B = new THREE.Group();
    B.rotation.order = 'YXZ';
    const c = colorOf(w.color);
    const shine = 1 + w.rarity * 0.1 + lv * 0.04;
    const G = (k: number) => this.glowMat(c, k * shine);
    const M = this.metal;
    const M2 = this.metal2;
    const hilt = (len: number) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, len, 10), M);
      h.position.y = -0.04 - (len - 0.2) / 2;
      B.add(h);
    };
    this.bladeGlow.color = c.clone().multiplyScalar(1 / Math.max(c.r, c.g, c.b, 0.001));
    switch (w.model) {
      case 'hammer': {
        hilt(0.55);
        const head = box(0.15, 0.11, 0.11, M, 0, 0.38, 0);
        B.add(head);
        B.add(box(0.155, 0.01, 0.115, G(1.5), 0, 0.38, 0));
        for (const x of [-1, 1]) B.add(box(0.004, 0.07, 0.07, G(1.3), x * 0.077, 0.38, 0));
        B.add(box(0.03, 0.03, 0.03, G(1.8), 0, 0.445, 0));
        break;
      }
      case 'spear': {
        hilt(0.35);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 1.35, 8), M2);
        shaft.position.y = 0.6;
        B.add(shaft);
        const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), G(2.4));
        tip.scale.set(0.6, 2.4, 0.35);
        tip.position.y = 1.38;
        B.add(tip);
        for (let i = 0; i < 3; i++) {
          const rr = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.005, 6, 14), G(2));
          rr.rotation.x = Math.PI / 2;
          rr.position.y = 0.95 + i * 0.08;
          B.add(rr);
        }
        B.add(box(0.03, 1.25, 0.03, this.bladeGlow, 0, 0.7, 0));
        break;
      }
      case 'scythe': {
        hilt(0.3);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 1.0, 8), M2);
        shaft.position.y = 0.45;
        B.add(shaft);
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.014, 6, 28, Math.PI * 0.85), G(1.6));
        arc.position.set(-0.3, 0.92, 0);
        arc.rotation.z = -0.25;
        arc.scale.set(1, 0.75, 1);
        B.add(arc);
        const arcGlow = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 6, 28, Math.PI * 0.85), this.bladeGlow);
        arcGlow.position.copy(arc.position);
        arcGlow.rotation.copy(arc.rotation);
        arcGlow.scale.copy(arc.scale);
        B.add(arcGlow);
        break;
      }
      case 'gauntlet': {
        const gold = new THREE.MeshStandardMaterial({ color: 0x3a2a12, metalness: 0.95, roughness: 0.22 });
        B.scale.setScalar(1.35);
        B.add(box(0.14, 0.2, 0.13, gold, 0, 0.05, 0));
        for (let i = 0; i < 4; i++) {
          B.add(box(0.03, 0.06, 0.05, gold, -0.05 + i * 0.033, 0.18, 0.02));
          B.add(box(0.026, 0.006, 0.05, G(1.6), -0.05 + i * 0.033, 0.212, 0.02));
        }
        B.add(box(0.145, 0.008, 0.135, G(1.4), 0, -0.04, 0));
        const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.03, 0), G(2.2));
        core.position.set(0, 0.06, 0.07);
        B.add(core);
        this.spinners.push({ o: core, axis: 'y', speed: 3 });
        break;
      }
      case 'twin': {
        hilt(0.14);
        B.add(box(0.1, 0.02, 0.045, M2, 0, 0.05, 0));
        const bl = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), G(1.9));
        bl.scale.set(0.35, 4.6, 0.25);
        bl.position.y = 0.32;
        B.add(bl);
        B.add(box(0.03, 0.5, 0.045, this.bladeGlow, 0, 0.32, 0));
        break;
      }
      default: {
        // 에너지 블레이드
        hilt(0.2);
        B.add(box(0.14, 0.025, 0.05, M2, 0, 0.07, 0));
        B.add(box(0.15, 0.008, 0.055, G(2.2), 0, 0.084, 0));
        const L = w.length;
        B.add(box(0.014, 0.95 * L, 0.026, G(1.5), 0, 0.085 + 0.475 * L, 0));
        B.add(box(0.034, 1.0 * L, 0.05, this.bladeGlow, 0, 0.085 + 0.485 * L, 0));
      }
    }
    for (let i = 0; i < lv; i++) B.add(box(0.012, 0.012, 0.012, G(3), 0.03, -0.02 - i * 0.03, 0.025));
    return B;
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

  /** kick: 무기 반동 배율 (연사가 빠른 무기는 섬광을 약하게) */
  fire(kick = 1) {
    this.recoilV += 9 * Math.min(2.2, Math.max(0.35, kick));
    const k = Math.min(1, 0.3 + kick * 0.45);
    (this.flash.material as THREE.ShaderMaterial).uniforms.uK.value = k;
    (this.flash.material as THREE.ShaderMaterial).uniforms.uRot.value = Math.random() * 6;
    this.flashLight.intensity = 6 * k;
  }

  swing(combo: number) {
    this.combo = combo;
    this.swingT = 0;
  }

  /** 갈고리 발사: 손목이 뒤로 튀고 장전된 머리가 사라져요 */
  grapple(on: boolean) {
    this.hand.visible = true;
    if (on) {
      this.handOut = Math.max(this.handOut, 0.6);
      this.handKickV += 9;
      this.hookOut = true;
    }
  }

  /** 꽂힘: 줄이 팽팽해지며 팔이 앞으로 확 끌려가요 */
  hookLatch() {
    this.handKickV -= 14;
    this.handShake = 1;
  }

  /** 감겨 돌아옴: 철컥 장전 */
  hookHome() {
    this.hookOut = false;
    this.loadPop = -0.6;
    this.loadPopV = 0;
    this.handKickV += 3;
  }

  landing(speed: number) {
    this.landV -= Math.min(1, speed / 25) * 4;
  }

  /** 화면에서 갈고리 발사구가 보이는 위치 (NDC) */
  hookNDC(viewCam: THREE.Camera): THREE.Vector3 {
    return this.hookMuzzle.getWorldPosition(new THREE.Vector3()).project(viewCam);
  }

  /** 화면에서 총구가 보이는 위치 (NDC) */
  muzzleNDC(viewCam: THREE.Camera): THREE.Vector3 {
    return this.muzzle.getWorldPosition(new THREE.Vector3()).project(viewCam);
  }

  get swinging() {
    return this.swingT >= 0;
  }

  update(
    dt: number,
    s: { mdx: number; mdy: number; speed: number; ground: boolean; ads: boolean; time: number; grappling: boolean; tint: THREE.Color; hookDir?: THREE.Vector3 | null; hookTaut?: boolean },
  ) {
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
        this.swingT += dt * this.swingSpeed;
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
    const rc = colorOf(this.rangedDef.color);
    this.cellMat.color.copy(rc).multiplyScalar((0.75 + Math.sin(s.time * 3) * 0.25) / Math.max(rc.r, rc.g, rc.b));
    for (const sp of this.spinners) sp.o.rotation[sp.axis] += dt * sp.speed;
    // 레일 랜스: 쏘고 나면 코일이 차례로 다시 충전돼요
    if (this.rangedDef.model === 'rail') this.spinners.forEach((sp, i) => sp.o.scale.setScalar(1 + Math.min(0.35, Math.max(0, this.recoil * 1.2 - i * 0.04))));
    this.bladeGlow.opacity = 0.18 + 0.05 * Math.sin(s.time * 20);

    // 왼손: 갈고리를 쓰는 동안 앞으로 뻗어 줄 끝을 겨눠요
    const want = s.grappling || this.hookOut ? 1 : 0;
    this.handOut += (want - this.handOut) * Math.min(1, dt * (want ? 14 : 6));
    [this.handKick, this.handKickV] = spring(this.handKick, this.handKickV, 180, 13, dt);
    let lpd: number;
    [lpd, this.loadPopV] = spring(this.loadPop - 1, this.loadPopV, 300, 14, dt);
    this.loadPop = lpd + 1;
    this.handShake *= Math.exp(-dt * 5);
    this.hand.visible = this.handOut > 0.02;
    const shake = (this.handShake * 0.012 + (s.hookTaut ? Math.min(0.006, s.speed * 0.00008) : 0)) * Math.sin(s.time * 83);
    const shake2 = (this.handShake * 0.01 + (s.hookTaut ? Math.min(0.005, s.speed * 0.00006) : 0)) * Math.sin(s.time * 71 + 1);
    const ho = easeOut(Math.min(1, this.handOut));
    this.hand.position.set(
      -0.36 + ho * 0.12 + shake + this.swayX,
      -0.5 + ho * 0.26 + shake2 + this.swayY + this.land * 0.04,
      -0.42 - ho * 0.12 + this.handKick * 0.025,
    );
    // 줄 끝 방향으로 손목을 돌려요 (너무 꺾이지는 않게)
    const aim = new THREE.Quaternion();
    if (s.hookDir && s.hookDir.lengthSq() > 0.01) {
      const d = s.hookDir.clone().normalize();
      d.z = Math.min(d.z, -0.35);
      aim.setFromUnitVectors(new THREE.Vector3(0, 0, -1), d.normalize());
      // 손목이 줄 쪽으로 살짝만 돌아가요 (장치 옆면이 화면을 가리지 않게)
      aim.slerp(new THREE.Quaternion(), 0.55);
    }
    this.handAim.slerp(aim, Math.min(1, dt * 16));
    this.hand.quaternion.copy(this.handAim).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.handKick * 0.09 + 0.08, 0.12, -0.15)));
    this.hookLoaded.visible = !this.hookOut;
    this.hookLoaded.scale.setScalar(Math.max(0.01, this.loadPop));
    this.hookCoil.rotation.x += dt * (this.hookOut ? (s.hookTaut ? 6 : 28) : 0);
  }
}
