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
import { PoseSpring, SwingClip, SwingTrail, styleOf } from './swing';
import { screenFS } from './out';
import { type Gun, buildGun } from './guns';
import { type MeleeModel, buildMeleeModel } from './melee';
export { swingTiming } from './swing';

type Pose = { p: [number, number, number]; r: [number, number, number] };

const easeOutBack = (t: number) => {
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
const lerpPose = (a: Pose, b: Pose, t: number): Pose => ({
  p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t],
  r: [a.r[0] + (b.r[0] - a.r[0]) * t, a.r[1] + (b.r[1] - a.r[1]) * t, a.r[2] + (b.r[2] - a.r[2]) * t],
});
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
/** 앞 무기를 집어넣는 시간, 총을 꺼내는 시간 (초) */
const HOLSTER = 0.14;
const GUN_DRAW = 0.3;

const V0 = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);
const TMP = new THREE.Vector3();
const TA = new THREE.Vector3();
const TB = new THREE.Vector3();
const SWAYQ = new THREE.Quaternion();
const SWAYE = new THREE.Euler(0, 0, 0, 'YXZ');

export class ViewModel {
  root = new THREE.Group();
  private rifle = new THREE.Group();
  private blade = new THREE.Group();
  private hand = new THREE.Group();
  muzzle = new THREE.Object3D();
  private flash!: THREE.Mesh;
  private flashLight!: THREE.PointLight;
  // 근접 무기: 휘두르기 시간표, 무게감 스프링, 칼끝 궤적
  private meleeStyle = styleOf('blade');
  private clip: SwingClip | null = null;
  private meleeSpring = new PoseSpring();
  private trail = new SwingTrail();
  private idleT = 0;
  /** 베는 방향으로 카메라가 살짝 기우는 정도 [롤, 피치] (게임이 카메라에 더해요) */
  lean: [number, number] = [0, 0];
  private bladeGlow = new THREE.MeshBasicMaterial({ color: PALETTE.seam.clone(), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
  private cellMat!: THREE.MeshBasicMaterial;
  private slot = 0;
  /** 지금 화면에 보이는 무기 (교체 중엔 집어넣는 앞 무기) */
  private shown = 0;
  /** 교체가 시작된 뒤 지난 시간 (초) */
  private swapT = 9;
  /** 꺼내는 중인 근접 무기: 날에 빛이 붙는 연출용 */
  private drawing = false;
  /** 갈고리 일격: 0 없음, 1 끌려가며 준비 자세로 힘 모으는 중, 2 휘두르는 중 */
  private finState = 0;
  /** 일격의 몇 번째 동작인지 (-2 첫째, -3 둘째) */
  private finCombo = -2;
  /** 일격 때 날이 더 밝게 타오르는 정도 */
  private finGlow = 0;
  private readyT = 0;
  private meleeGlows: { m: THREE.MeshBasicMaterial; c: THREE.Color }[] = [];
  private swingT = -1;
  // 총 반동: 뒤로 밀림·들림·좌우·비틀림을 따로 스프링으로 (서로 다른 빠르기로 돌아와서 묵직해요)
  private rk = { z: 0, zv: 0, pitch: 0, pv: 0, yaw: 0, yv: 0, roll: 0, rv: 0 };
  private gun!: Gun;
  /** 총열 열기 (연사하면 오르고 쉬면 식어요) */
  private heat = 0;
  private slideK = 0;
  private pumpT = -1;
  private drumAngle = 0;
  private drumTarget = 0;
  private sinceShot = 9;
  private burstUsed = 0;
  private sprint = 0;
  private air = 0;
  private turnRoll = 0;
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
    // 총 재질: 어두운 화면에서도 모양이 읽히게 칼보다 조금 밝게
    this.gunMetal = new THREE.MeshStandardMaterial({ color: 0x323b4e, metalness: 0.75, roughness: 0.32 });
    this.gunMetal2 = new THREE.MeshStandardMaterial({ color: 0x566176, metalness: 0.6, roughness: 0.38 });
    this.polymer = new THREE.MeshStandardMaterial({ color: 0x1b212c, metalness: 0.1, roughness: 0.7 });
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.35),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uK: { value: 0 }, uRot: { value: 0 }, uColor: { value: new THREE.Color(0.6, 0.9, 1.0) } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: screenFS(`uniform float uK, uRot; uniform vec3 uColor; varying vec2 vUv;
          void main(){ vec2 c = vUv - 0.5; float r = length(c); float a = atan(c.y, c.x) + uRot;
            float star = pow(abs(cos(a * 3.0)), 18.0) * smoothstep(0.5, 0.0, r);
            float core = smoothstep(0.2, 0.0, r);
            gl_FragColor = vec4(uColor * (star * 2.5 + core * 4.0) * uK, 1.0); }`),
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

    this.root.add(this.hand, this.trail.mesh);
    this.applySlot();
  }

  // ─────────────────────────────────────────── 무기 모델 (등급이 높을수록 화려하게)
  private metal!: THREE.MeshStandardMaterial;
  private metal2!: THREE.MeshStandardMaterial;
  private polymer!: THREE.MeshStandardMaterial;
  private gunMetal!: THREE.MeshStandardMaterial;
  private gunMetal2!: THREE.MeshStandardMaterial;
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
          for (const mt of mats) if (mt !== this.metal && mt !== this.metal2 && mt !== this.polymer && mt !== this.gunMetal && mt !== this.gunMetal2 && mt !== this.flash.material && mt !== this.bladeGlow) mt.dispose();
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
    this.trail.setColor(colorOf(m.color).multiplyScalar(1.1));
    this.meleeStyle = styleOf(m.model);
    this.meleeSpring.setParams(...this.meleeStyle.spring);
    this.clip = null;
    this.swingT = -1;
    this.snapMelee();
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
    const c = colorOf(w.color);
    const shine = 1 + w.rarity * 0.1 + lv * 0.04;
    // 포인트 부품: 무기 색이 살짝 도는 금속 (등급이 높을수록 진하게)
    const tint = c.clone().multiplyScalar(1 / Math.max(c.r, c.g, c.b, 0.001));
    const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x6a7488).lerp(tint, 0.3 + w.rarity * 0.08), metalness: 0.85, roughness: 0.28 });
    const gun = buildGun(w.model, { M: this.gunMetal, M2: this.gunMetal2, P: this.polymer, A: accent, G: (k) => this.glowMat(c, k * shine) });
    this.gun = gun;
    const R = gun.root;
    this.cellMat = gun.cell;
    this.spinners = gun.spinners;
    // 강화 표시: 왼쪽 옆면에 작은 빛 점 (+1 ~ +5)
    const pip = this.glowMat(c, 3 * shine);
    for (let i = 0; i < lv; i++) {
      const o = box(0.004, 0.01, 0.01, pip, -0.04, -0.02, 0.08 - i * 0.02);
      R.add(o);
    }
    this.muzzle.position.copy(gun.muzzle);
    R.add(this.muzzle);
    this.flash.position.copy(gun.muzzle);
    R.add(this.flash);
    this.flashLight.position.copy(gun.muzzle);
    R.add(this.flashLight);
    this.heat = 0;
    this.slideK = 0;
    this.pumpT = -1;
    this.drumAngle = this.drumTarget = 0;
    this.burstUsed = 0;
    return R;
  }

  private melee: MeleeModel | null = null;

  private buildMelee(w: MeleeDef, lv: number): THREE.Group {
    const c = colorOf(w.color);
    const shine = 1 + w.rarity * 0.1 + lv * 0.04;
    const tint = c.clone().multiplyScalar(1 / Math.max(c.r, c.g, c.b, 0.001));
    const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x4a5266).lerp(tint, 0.25 + w.rarity * 0.08), metalness: 0.85, roughness: 0.3 });
    this.bladeGlow.color = tint.clone();
    const g0 = this.glows.length;
    const mm = buildMeleeModel(w.model, { M: this.metal, M2: this.gunMetal, P: this.polymer, A: accent, G: (k) => this.glowMat(c, k * shine), aura: this.bladeGlow }, w.length);
    this.meleeGlows = this.glows.slice(g0).map((it) => ({ m: it.m, c: it.m.color.clone() }));
    this.melee = mm;
    const B = mm.root;
    // 강화 표시: 손잡이 옆 작은 빛 점 (+1 ~ +5)
    const pip = this.glowMat(c, 3 * shine);
    for (let i = 0; i < lv; i++) B.add(box(0.01, 0.01, 0.01, pip, 0.03, -0.02 - i * 0.026, 0.022));
    return B;
  }

  private applySlot() {
    this.rifle.visible = this.shown === 0;
    this.blade.visible = this.shown === 1;
  }

  /**
   * 무기 교체: 앞 무기를 비틀며 아래로 집어넣고(HOLSTER초), 새 무기를 꺼내요.
   * 총 → 근접: 허리춤에서 몸을 가로질러 칼을 뽑아 올리고, 날에 빛이 확 붙어요.
   * 근접 → 총: 비스듬히 들어 올려 자리 잡고, 노리쇠·펌프를 한 번 철컥 당겨요.
   */
  setSlot(slot: number) {
    if (slot === this.slot) return;
    this.slot = slot;
    if (slot === this.shown) {
      // 집어넣는 도중에 다시 돌아오면 바로 다시 꺼내요
      this.swapT = HOLSTER;
      this.beginDraw();
    } else this.swapT = 0;
  }

  /** 새 무기를 손에 쥐는 순간 */
  private beginDraw() {
    this.shown = this.slot;
    this.applySlot();
    this.swingT = -1;
    this.clip = null;
    this.drawing = false;
    if (this.shown === 1) {
      const st = this.meleeStyle;
      const d = st.draw;
      this.meleeSpring.snap(new THREE.Vector3(...d.wind.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(d.wind.r[0], d.wind.r[1], d.wind.r[2], 'YXZ')));
      this.clip = new SwingClip(st, -1, this.meleeSpring.p, this.meleeSpring.q);
      this.swingT = 0;
      this.drawing = true;
    } else {
      this.rackAt = 0.2;
    }
  }

  /** 꺼내는 중인지 (게임이 이 동안 공격을 조금 늦춰요) */
  static readonly SWAP_LOCK = 0.36;

  /** 근접 무기를 기본 자세에 바로 놓아요 */
  private snapMelee() {
    const r = this.meleeStyle.rest;
    this.meleeSpring.snap(new THREE.Vector3(...r.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r.r[0], r.r[1], r.r[2], 'YXZ')));
  }

  /** kick: 무기 반동 배율 (연사가 빠른 무기는 섬광을 약하게) */
  fire(kick = 1) {
    const g = this.gun;
    const rc = g.recoil;
    // 정조준 중엔 반동이 절반
    const a = 1 - this.ads * 0.5;
    const rnd = () => Math.random() * 2 - 1;
    const r = this.rk;
    // 스프링이 받은 속도 v는 대략 v / (e·√k) 만큼까지 밀려요 → 표에 적힌 값이 가장 크게 밀리는 정도가 되게
    const st = rc.snap;
    const imp = (peak: number, k: number) => peak * Math.E * Math.sqrt(k * st);
    r.zv += imp(rc.back, 420) * a;
    r.pv += imp(rc.up, 200) * a * (0.85 + Math.random() * 0.3);
    r.yv += imp(rc.side, 160) * rnd() * a;
    r.rv += imp(rc.roll, 140) * rnd() * a;
    this.heat = Math.min(1, this.heat + 0.05 + kick * 0.035);
    this.sinceShot = 0;
    if (g.slide) this.slideK = 1;
    if (g.pump) this.pumpT = 0;
    if (g.drum) this.drumTarget += g.drumStep;
    if (g.counter.length) this.burstUsed = Math.min(g.counter.length, this.burstUsed + 1);
    const k = Math.min(1, 0.3 + kick * 0.45);
    (this.flash.material as THREE.ShaderMaterial).uniforms.uK.value = k;
    (this.flash.material as THREE.ShaderMaterial).uniforms.uRot.value = Math.random() * 6;
    this.flashLight.intensity = 6 * k;
  }

  /** 휘두르기 시작: 지금 칼이 있는 자세에서 다음 준비 자세로 이어가요 (연속 베기가 끊기지 않게) */
  swing(combo: number) {
    this.finState = 0;
    this.clip = new SwingClip(this.meleeStyle, combo, this.meleeSpring.p, this.meleeSpring.q);
    this.swingT = 0;
    this.drawing = false;
  }

  /** 갈고리가 큐블릿에 걸림: 끌려가는 동안 일격 준비 자세로 힘을 모아요 */
  finisherReady() {
    if (this.finState === 1) return;
    this.finState = 1;
    this.readyT = 0;
    if (this.shown === 1 && !this.drawing) {
      this.clip = null;
      this.swingT = -1;
    }
  }

  /** 만나는 순간: 무기별 일격 */
  finisher() {
    if (this.shown !== 1) {
      // 아직 근접 무기를 못 꺼냈으면 바로 손에 쥐어요
      this.slot = 1;
      this.swapT = HOLSTER;
      this.beginDraw();
      this.clip = null;
      this.swingT = -1;
      this.drawing = false;
      const w = this.meleeStyle.fin[0].wind;
      this.meleeSpring.snap(new THREE.Vector3(...w.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(w.r[0], w.r[1], w.r[2], 'YXZ')));
    }
    this.finState = 2;
    this.finCombo = -2;
    this.finGlow = 1;
    this.drawing = false;
    this.clip = new SwingClip(this.meleeStyle, -2, this.meleeSpring.p, this.meleeSpring.q);
    this.swingT = 0;
  }

  /** 일격을 그만둠 (줄을 끊었거나 놓쳤을 때) */
  finisherCancel() {
    if (this.finState === 1) this.finState = 0;
  }

  /** 일격 동작이 다 끝났나요 */
  get finishing() {
    return this.finState !== 0;
  }

  /** 일격 이름 (무기별) */
  get finisherName() {
    return this.meleeStyle.finName;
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

  private rackAt = -1;
  private igniteK = 1;

  /** 총을 쥐고 노리쇠·펌프를 한 번 당겨요 (쏘지는 않아요) */
  private rack() {
    const g = this.gun;
    if (g.slide) this.slideK = 1;
    if (g.pump) this.pumpT = 0.02;
    if (g.drum) this.drumTarget += g.drumStep;
    this.rk.zv += 0.35;
    this.rk.rv -= 0.6;
  }

  /** 근접 무기 자세: 시간표 → 스프링 → 궤적 */
  private updateMelee(dt: number) {
    const tp = new THREE.Vector3();
    const tq = new THREE.Quaternion();
    if (this.clip && this.swingT >= 0) {
      this.swingT += dt * (this.drawing || this.finState === 2 ? 1 : this.swingSpeed);
      if (this.swingT >= this.clip.duration) {
        this.swingT = -1;
        this.clip = null;
        this.drawing = false;
        if (this.finState === 2) {
          // 둘째 동작이 있으면 곧바로 이어서
          if (this.finCombo === -2 && this.meleeStyle.fin.length > 1) {
            this.finCombo = -3;
            this.finGlow = 1;
            this.clip = new SwingClip(this.meleeStyle, -3, this.meleeSpring.p, this.meleeSpring.q);
            this.swingT = 0;
          } else this.finState = 0;
        }
      }
    }
    this.finGlow = Math.max(0, this.finGlow - dt * 1.6);
    if (this.clip) {
      // 스프링이 늦게 따라오는 만큼 미리 앞의 자세를 줘서, 타격 순간과 칼 위치를 맞춰요
      this.clip.sample(this.swingT + this.meleeSpring.lag * (this.drawing ? 1 : this.swingSpeed) * 0.85, tp, tq);
      this.lean = this.drawing ? [0, 0] : this.clip.lean(this.swingT);
    } else if (this.finState === 1) {
      // 일격 준비: 준비 자세에서 힘을 꽉 모아 잘게 떨려요
      this.readyT += dt;
      const w = this.meleeStyle.fin[0].wind;
      const tr = Math.min(1, this.readyT / 0.25) * 0.004;
      tp.set(w.p[0] + (Math.random() - 0.5) * tr, w.p[1] + (Math.random() - 0.5) * tr, w.p[2] + Math.sin(this.readyT * 9) * 0.006);
      tq.setFromEuler(new THREE.Euler(w.r[0], w.r[1], w.r[2] + (Math.random() - 0.5) * tr * 3, 'YXZ'));
      this.lean = [0, 0];
    } else {
      // 가만히 있을 때: 숨 쉬듯 아주 조금 오르내리고 기울어요
      this.idleT += dt;
      const r = this.meleeStyle.rest;
      tp.set(r.p[0] + Math.sin(this.idleT * 1.3) * 0.004, r.p[1] + Math.sin(this.idleT * 1.9) * 0.006, r.p[2]);
      tq.setFromEuler(new THREE.Euler(r.r[0] + Math.sin(this.idleT * 1.6) * 0.015, r.r[1], r.r[2] + Math.sin(this.idleT * 1.1) * 0.02, 'YXZ'));
      this.lean = [0, 0];
    }
    this.meleeSpring.update(dt, tp, tq);
    const [a, b] = this.meleeStyle.trail;
    this.trail.update(this.clip, this.swingT, TA.set(...a), TB.set(...b), this.blade.scale.x, 0, (this.meleeStyle.trailK ?? 1) * (this.drawing ? 0.55 : 1 + this.finGlow * 0.6));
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

  /** 총의 움직이는 부품: 노리쇠, 펌프, 탄창, 날개, 코일, 열 */
  private updateGunParts(dt: number, time: number) {
    const g = this.gun;
    this.sinceShot += dt;
    this.heat *= Math.exp(-dt * (this.sinceShot > 0.4 ? 1.6 : 0.35));
    const h = this.heat;
    // 노리쇠: 순식간에 뒤로 갔다가 조금 느리게 돌아와요
    if (g.slide) {
      this.slideK *= Math.exp(-dt * 22);
      g.slide.position.z = 0.02 + g.slideTravel * this.slideK;
    }
    // 펌프: 쏘고 0.1초 뒤 뒤로 당겼다가 앞으로 (총도 살짝 들썩)
    if (g.pump) {
      let k = 0;
      if (this.pumpT >= 0) {
        this.pumpT += dt;
        const t = this.pumpT - 0.1;
        if (t > 0) k = t < 0.12 ? easeOut(t / 0.12) : t < 0.26 ? 1 - easeOut((t - 0.12) / 0.14) : 0;
        if (t > 0.12 && t - dt <= 0.12) this.rk.pv += 0.6;
        if (t > 0.26) this.pumpT = -1;
      }
      g.pump.position.z = -0.27 + k * 0.075;
    }
    // 회전 탄창: 한 칸씩 철컥 돌아요
    if (g.drum) {
      this.drumAngle += (this.drumTarget - this.drumAngle) * Math.min(1, dt * 18);
      g.drum.rotation.z = this.drumAngle;
    }
    // 날개: 열이 오르면 펼쳐져요
    for (const [o, sgn] of g.wings) o.rotation.y = sgn * (0.06 + h * 0.5 + Math.sin(time * 2) * 0.015);
    // 코일: 쏘면 확 커졌다가 앞에서부터 차례로 원래대로
    g.coils.forEach((o, i) => {
      const t = this.sinceShot * 3 - i * 0.35;
      o.scale.setScalar(1 + (t < 0 ? 0.3 : Math.max(0, 0.3 * (1 - t))));
    });
    for (const sp of this.spinners) sp.o.rotation[sp.axis] += dt * sp.speed * (1 + h * 4);
    // 열: 홈이 하얗게 달아올라요
    for (const it of g.heat) it.m.color.copy(it.base).multiplyScalar(0.55 + h * 1.1).lerp(WHITE, h * h * 0.35);
    // 점사 표시등: 쏜 만큼 꺼졌다가 쉬면 다시 켜져요
    if (this.sinceShot > 0.3) this.burstUsed = 0;
    g.counter.forEach((m, i) => m.color.copy(this.counterBase(i < g.counter.length - this.burstUsed)));
  }

  private counterOn = new THREE.Color();
  private counterOff = new THREE.Color(0.06, 0.08, 0.1);
  private counterBase(on: boolean) {
    const c = colorOf(this.rangedDef.color);
    this.counterOn.copy(c).multiplyScalar(1.4 / Math.max(c.r, c.g, c.b));
    return on ? this.counterOn : this.counterOff;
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
    [this.land, this.landV] = spring(this.land, this.landV, 160, 16, dt);
    // 교체: 앞 무기를 비틀며 집어넣고 → 새 무기를 꺼내요
    this.swapT += dt;
    if (this.shown !== this.slot && this.swapT >= HOLSTER) this.beginDraw();
    // 집어넣기: 점점 빨라지며 화면 밖으로
    const hk = this.shown !== this.slot ? Math.pow(Math.min(1, this.swapT / HOLSTER), 2) : 0;
    // 총 꺼내기: 아래에서 비스듬히 올라와 살짝 넘쳤다가 자리 잡아요
    const gd = (this.swapT - HOLSTER) / GUN_DRAW;
    const draw = this.shown === 0 && this.slot === 0 && gd < 1 ? 1 - easeOutBack(Math.max(0, gd)) : 0;
    if (this.rackAt >= 0) {
      this.rackAt -= dt;
      if (this.rackAt < 0) this.rack();
    }
    this.ads += ((s.ads && this.slot === 0 && this.shown === 0 ? 1 : 0) - this.ads) * Math.min(1, dt * 14);
    const adsE = this.ads * this.ads * (3 - 2 * this.ads);
    // 달리기·공중·회전
    const firing = this.sinceShot < 0.35;
    // 대시 중엔 총을 확 내리고, 그냥 뛰는 중엔 안 쏘고 있을 때만 살짝 내려요
    const runK = !s.ground || this.ads > 0.1 || firing || this.swapT < HOLSTER + 0.4 ? 0 : s.speed > 14 ? 1 : s.speed > 6 && this.sinceShot > 0.8 ? 0.35 : 0;
    this.sprint += (runK - this.sprint) * Math.min(1, dt * (runK > this.sprint ? 7 : 10));
    this.air += ((s.ground ? 0 : 1) - this.air) * Math.min(1, dt * 6);
    this.turnRoll += (Math.max(-1, Math.min(1, -s.mdx * 0.02)) - this.turnRoll) * Math.min(1, dt * 8);

    let pose: Pose;
    if (this.shown === 0) {
      const g = this.gun;
      const rest: Pose = { p: [...g.rest] as [number, number, number], r: [0, 0.035, 0] };
      const ads: Pose = { p: [-g.sight.x, -g.sight.y, -g.adsDist - g.sight.z], r: [0, 0, 0] };
      pose = lerpPose(rest, ads, adsE);
      // 반동 스프링 (빠르기는 무기마다)
      const r = this.rk;
      const st = g.recoil.snap;
      [r.z, r.zv] = spring(r.z, r.zv, 420 * st, 26 * Math.sqrt(st), dt);
      [r.pitch, r.pv] = spring(r.pitch, r.pv, 200 * st, 17 * Math.sqrt(st), dt);
      [r.yaw, r.yv] = spring(r.yaw, r.yv, 160 * st, 14 * Math.sqrt(st), dt);
      [r.roll, r.rv] = spring(r.roll, r.rv, 140 * st, 12 * Math.sqrt(st), dt);
      pose.p[2] += r.z;
      pose.p[1] += r.pitch * 0.08;
      pose.r[0] += r.pitch;
      pose.r[1] += r.yaw;
      pose.r[2] += r.roll;
      // 숨쉬기 (정조준하면 거의 멈춰요)
      const br = 1 - adsE * 0.85;
      pose.p[1] += Math.sin(s.time * 1.4) * 0.0035 * br;
      pose.r[0] += Math.sin(s.time * 1.1 + 1) * 0.006 * br;
      // 달릴 땐 총을 안쪽 아래로 비스듬히
      const sp = this.sprint * this.sprint * (3 - 2 * this.sprint);
      pose.p[0] -= 0.05 * sp;
      pose.p[1] -= 0.045 * sp;
      pose.p[2] += 0.04 * sp;
      pose.r[0] -= 0.32 * sp;
      pose.r[1] += 0.55 * sp;
      pose.r[2] += 0.3 * sp;
      // 공중에선 살짝 들려요
      pose.p[1] += 0.018 * this.air * (1 - adsE);
      pose.r[0] += 0.05 * this.air * (1 - adsE);
      // 고개를 돌리는 쪽으로 기울어요
      pose.r[2] += this.turnRoll * 0.12 * (1 - adsE * 0.7);
      // 꺼내기: 오른쪽 아래에서 총구를 숙인 채 비스듬히 올라와요
      pose.p[1] -= draw * 0.26;
      pose.p[0] += draw * 0.1;
      pose.p[2] += draw * 0.06;
      pose.r[0] -= draw * 0.95;
      pose.r[1] += draw * 0.35;
      pose.r[2] -= draw * 0.7;
      // 집어넣기: 총구를 숙이고 바깥으로 비틀며 아래로
      pose.p[1] -= hk * 0.34;
      pose.p[0] += hk * 0.08;
      pose.r[0] -= hk * 0.9;
      pose.r[2] -= hk * 0.75;
    } else {
      pose = this.meleeStyle.rest;
    }
    if (this.shown === 1) {
      this.updateMelee(dt);
      const mm = this.melee;
      if (mm) {
        const swingBoost = this.clip ? 3 : 1;
        for (const sp of mm.spinners) sp.o.rotation[sp.axis] += dt * sp.speed * swingBoost;
        // 쌍날 단검 전류: 지지직 깜빡여요
        for (const it of mm.pulse) it.m.color.copy(it.base).multiplyScalar(0.5 + Math.abs(Math.sin(s.time * 23) * Math.sin(s.time * 7.3)) * 0.9);
      }
      // 꺼낼 때 날에 빛이 붙어요: 꺼진 채 나왔다가 → 확 밝아졌다가 → 평소 밝기로
      const it = this.drawing ? this.swingT : 9;
      let ig = it < 0.07 ? 0.12 + (it / 0.07) * 0.2 : 1 + 0.85 * Math.exp(-(it - 0.07) * 9) * Math.min(1, (it - 0.07) / 0.03);
      // 일격: 준비하는 동안 점점 달아오르고, 휘두를 때 확 타올라요
      if (this.finState === 1) ig *= 1 + Math.min(1, this.readyT / 0.4) * 0.45;
      ig *= 1 + this.finGlow * 0.7;
      for (const gl of this.meleeGlows) gl.m.color.copy(gl.c).multiplyScalar(ig);
      this.igniteK = ig;
    }
    else {
      this.trail.update(null, 0, V0, V0, 1);
      this.lean = [0, 0];
    }
    const g = this.shown === 0 ? this.rifle : this.blade;
    const swayK = this.shown === 0 ? 1 - this.ads * 0.75 : 1;
    const offX = this.swayX * swayK + bobX * (1 - this.ads) * (1 + this.sprint * 1.2);
    const offY = this.swayY * swayK + bobY * (1 - this.ads) * (1 + this.sprint * 1.2) + this.land * 0.05;
    if (this.shown === 0) {
      g.position.set(pose.p[0] + offX, pose.p[1] + offY, pose.p[2]);
      g.rotation.set(pose.r[0] + this.swayY * 2 * swayK + this.land * 0.1, pose.r[1] + this.swayX * 2 * swayK, pose.r[2] + bobX * 1.5 * (1 - this.ads), 'YXZ');
      this.updateGunParts(dt, s.time);
    } else {
      // 휘두르는 동안은 마우스 흔들림을 줄여서 칼 궤적이 흐트러지지 않게
      const k = this.clip ? 0.35 : 1;
      g.position.copy(this.meleeSpring.p).add(TMP.set(offX * k + hk * 0.14, offY - hk * 0.42, hk * 0.06));
      g.quaternion.copy(this.meleeSpring.q).premultiply(SWAYQ.setFromEuler(SWAYE.set(this.swayY * 2 * k - hk * 0.9, this.swayX * 2 * k, -hk * 0.8, 'YXZ')));
    }

    // 총구 섬광
    const fm = this.flash.material as THREE.ShaderMaterial;
    fm.uniforms.uK.value *= Math.exp(-dt * 40);
    this.flashLight.intensity *= Math.exp(-dt * 30);
    const rc = colorOf(this.rangedDef.color);
    this.cellMat.color.copy(rc).multiplyScalar((0.75 + Math.sin(s.time * 3) * 0.25) / Math.max(rc.r, rc.g, rc.b));
    this.bladeGlow.opacity = (0.18 + 0.05 * Math.sin(s.time * 20)) * this.igniteK;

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
