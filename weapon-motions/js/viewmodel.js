// 1인칭 뷰모델: 총 + 직육면체 팔 + 움직임 레이어. 무기 여러 개를 들고 바꿔 쥘 수 있다.
//
// 최종 자세 = 기본 자세(허리/조준/달리기를 스프링으로 섞음)
//          + 시선 관성(sway) + 걸음 흔들림(bob) + 호흡(idle) + 좌우 이동 기울기 + 점프/착지
//          + 반동 스프링(빠른 것 + 느린 것) + 충격 스프링(손바닥 치기 등)
//          + 키프레임 동작(재장전/점검/꺼내기)
// 회전 중심은 손목 근처(pivot)라서 반동 때 총구가 손목을 축으로 들린다.
// 무기마다 다른 값(자세, 반동, 연사 속도, 탄창, 동작)은 weapons.js의 정의에서 읽는다.
import * as THREE from 'three';
import { SO, clamp, lerp, smooth, wobble } from './dyn.js';
import { Arm, PALETTES } from './arms.js';
import { WEAPONS } from './weapons.js';

const D2R = Math.PI / 180;
// 동작 따라가기 스프링 [진동수, 감쇠, 초기 반응]
const CLIP_SPRING = { pos: [5.2, 0.6, 1.25], rot: [4.4, 0.56, 1.25], cam: [3.6, 0.7, 1] };
const rnd = (a, b) => a + Math.random() * (b - a);

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,250,225,1)');
  g.addColorStop(0.18, 'rgba(255,214,120,0.95)');
  g.addColorStop(0.45, 'rgba(255,140,40,0.45)');
  g.addColorStop(1, 'rgba(255,90,10,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
    x.save();
    x.translate(64, 64);
    x.rotate(a);
    const sg = x.createLinearGradient(0, 0, 60, 0);
    sg.addColorStop(0, 'rgba(255,230,160,0.9)');
    sg.addColorStop(1, 'rgba(255,120,30,0)');
    x.fillStyle = sg;
    x.beginPath();
    x.moveTo(0, -5);
    x.lineTo(58, 0);
    x.lineTo(0, 5);
    x.fill();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function flameTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(255,245,210,1)');
  g.addColorStop(0.35, 'rgba(255,180,70,0.8)');
  g.addColorStop(1, 'rgba(255,90,20,0)');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(0, 26);
  x.quadraticCurveTo(70, 4, 128, 32);
  x.quadraticCurveTo(70, 60, 0, 38);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 무기 하나분의 모델·동작·탄 상태
class Rig {
  constructor(def, scene) {
    this.def = def;
    this.p = def.build();
    const S = this.p.sockets;
    this.pose = new THREE.Group();
    this.pose.name = def.id;
    this.p.root.position.copy(S.pivot).negate();
    this.pose.add(this.p.root);
    this.pose.visible = false;
    scene.add(this.pose);

    this.carry = def.buildMag();
    this.carry.matrixAutoUpdate = false;
    this.carry.visible = false;
    scene.add(this.carry);

    this.clips = def.clips(this.p, def);
    // ADS 자세: 조준선 위의 점이 화면 정중앙 축에 오도록
    const s = S.sight.clone().sub(S.pivot);
    this.ads = { p: [-s.x, -s.y, -def.adsRelief - s.z], r: [0, 0, 0] };
    this.shoulderR = new THREE.Vector3(...def.shoulderR);
    this.shoulderL = new THREE.Vector3(...def.shoulderL);

    this.mag = def.cap;
    this.chambered = true;
    this.reserve = def.reserve;
    this.locked = false; // 슬라이드·노리쇠가 뒤에 멈춤
    this.mode = def.modes[0];
    this.buildFlash();
  }
  buildFlash() {
    const g = new THREE.Group();
    g.position.copy(this.p.sockets.muzzle);
    const mat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.flashStar = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.075), mat(flashTexture()));
    g.add(this.flashStar);
    const fm = mat(flameTexture());
    this.flames = [];
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PlaneGeometry(0.09, 0.03);
      pl.translate(0.045, 0, 0);
      const m = new THREE.Mesh(pl, fm);
      m.rotation.set(0, Math.PI / 2, 0);
      const holder = new THREE.Group();
      holder.rotation.z = (i / 3) * Math.PI;
      holder.add(m);
      g.add(holder);
      this.flames.push(m);
    }
    g.visible = false;
    this.flash = g;
    this.flashBase = this.def.flash.scale;
    this.p.root.add(g);
    this.mLight = new THREE.PointLight(0xffb15a, 0, 1.2 * this.def.flash.scale, 2);
    this.mLight.position.copy(this.p.sockets.muzzle).add(new THREE.Vector3(0, 0.01, -0.02));
    this.p.root.add(this.mLight);
  }
}

export class Viewmodel {
  constructor(scene) {
    this.scene = scene;
    this.rigs = WEAPONS.map((d) => new Rig(d, scene));
    this.W = this.rigs[0];

    this.armR = new Arm('right');
    this.armL = new Arm('left');
    scene.add(this.armR.g, this.armL.g);
    this.drops = [];

    this.cur = null; // { c, t, name }
    this.fading = []; // 끊긴 동작이 서서히 빠지는 중

    // 스프링들
    this.adsW = new SO(1, 3.1, 0.92, 0);
    this.sprW = new SO(1, 2.0, 0.85, 0);
    this.sway = new SO(5, 2.7, 0.58, 0);
    this.move = new SO(3, 2.2, 0.9, 0); // [이동량, 좌우속도, 앞뒤속도]
    this.vert = new SO(2, 3.0, 0.45, 0); // [y, 피치]
    this.rPos = new SO(3, 8.5, 0.42, 0);
    this.rRot = new SO(3, 7.4, 0.36, 0);
    this.rSlow = new SO(4, 2.5, 0.72, 0); // 느린 반동 [y, z, 피치, 롤]
    this.shake = new SO(6, 5.5, 0.36, 0); // 동작 중 충격
    this.camK = new SO(3, 4.2, 0.62, 0); // 카메라 반동
    this.climb = new SO(2, 1.15, 0.95, 0); // 연사할 때 총구가 올라가는 느린 반동 [피치, 요]
    this.trig = new SO(1, 22, 0.9, 0);
    this.slideS = new SO(1, 26, 0.85, 0);
    this.selS = new SO(1, 7, 0.55, 0); // 조정간 레버
    // 키프레임 동작을 한 번 더 스프링으로 따라가게 해서 무게감(늦게 따라오고, 멈출 때 살짝 넘침)을 준다.
    // 회전을 위치보다 조금 느리게 두면 총이 손을 따라 "휘둘리는" 겹침이 생긴다.
    this.clipP = new SO(3, ...CLIP_SPRING.pos);
    this.clipR = new SO(3, ...CLIP_SPRING.rot);
    this.clipC = new SO(3, ...CLIP_SPRING.cam);
    // 팔 방향(카메라 공간)도 살짝 늦게 따라가 팔이 무겁게 흔들린다
    this.dirR = new SO(3, 9, 0.8, 0.4);
    this.dirL = new SO(3, 8, 0.78, 0.4);
    this.dirInit = false;

    this.layers = { sway: true, bob: true, idle: true, recoil: true };
    this.phase = 0;
    this.t = 0;
    this.timeScale = 1;
    this.xScale = 1;

    this.equipped = true;
    this.visible = true;
    this.slideMode = 'spring';
    this.slideV = 0;
    this.handleV = 0;
    this.fireT = -1;
    this.lastShot = -9;
    this.queuedShot = -9;
    this.streak = 0; // 이어 쏜 발수
    this.sprintBlock = 0;
    this.triggerHeld = false;
    this.flashT = 9;
    this.pendingWeapon = null;
    this.on = { sound() {}, shot() {}, casing() {}, magDrop() {}, change() {}, weapon() {} };

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.gravityCam = new THREE.Vector3(0, -9.8, 0);
    this.out = { cam: [0, 0, 0], ads: 0, sprint: 0, recoil: 0 };
    this.setPalette(0);
    this.setRig(0);
    this.play('draw');
  }

  // 현재 무기의 값들
  get def() { return this.W.def; }
  get p() { return this.W.p; }
  get clips() { return this.W.clips; }
  get carry() { return this.W.carry; }
  get mag() { return this.W.mag; }
  set mag(v) { this.W.mag = v; }
  get chambered() { return this.W.chambered; }
  set chambered(v) { this.W.chambered = v; }
  get reserve() { return this.W.reserve; }
  set reserve(v) { this.W.reserve = v; }
  get locked() { return this.W.locked; }
  set locked(v) { this.W.locked = v; }
  get mode() { return this.W.mode; }
  get index() { return this.rigs.indexOf(this.W); }

  setPalette(i) {
    this.armR.setPalette(PALETTES[i]);
    this.armL.setPalette(PALETTES[i]);
  }

  setRig(i) {
    for (const r of this.rigs) { r.pose.visible = false; r.carry.visible = false; r.flash.visible = false; r.mLight.intensity = 0; }
    this.W = this.rigs[i];
    const d = this.def;
    this.rPos.set(d.springs.rPos[0], d.springs.rPos[1]);
    this.rRot.set(d.springs.rRot[0], d.springs.rRot[1]);
    this.rSlow.set(d.springs.rSlow[0], d.springs.rSlow[1]);
    this.fading = [];
    this.slideMode = 'spring';
    this.slideV = this.locked ? 1 : 0;
    this.slideS.reset(this.slideV);
    this.handleV = 0;
    this.selS.reset(this.modeAngle());
    this.climb.reset(0);
    this.on.weapon(this.W);
    this.on.change();
  }

  // 무기 바꾸기: 지금 무기를 넣고(넣기 동작이 끝나면) 새 무기를 꺼낸다
  switchTo(i) {
    if (i < 0 || i >= this.rigs.length) return;
    if (this.busy() && !(this.cur && (this.cur.name === 'holster' || this.cur.name === 'draw'))) return; // 재장전 중엔 못 바꾼다
    if (this.rigs[i] === this.W && this.equipped) return;
    if (this.cur && this.cur.c.cancelable) { this.fadeOut(this.cur); this.cur = null; }
    if (this.visible && this.equipped && !(this.cur && this.cur.name === 'holster')) {
      this.pendingWeapon = i;
      this.play('holster');
    } else if (this.cur && this.cur.name === 'holster') {
      this.pendingWeapon = i;
    } else {
      this.setRig(i);
      this.play('draw');
    }
  }

  modeAngle() { return this.W.p.setSelector ? (this.mode === 'auto' ? 2 : 1) : 0; }
  toggleMode() {
    const m = this.def.modes;
    if (m.length < 2 || !this.canAct()) return false;
    this.W.mode = m[(m.indexOf(this.mode) + 1) % m.length];
    this.on.sound('selector', { vol: 0.8 });
    this.shake.kick([0, 0, 0, 0, 0, this.mode === 'auto' ? 22 : -22]);
    this.on.change();
    return true;
  }

  // ───────── 동작 재생 ─────────
  play(name) {
    const c = this.clips[name];
    if (!c) return;
    if (this.cur) this.fadeOut(this.cur);
    this.cur = { c, t: 0, name };
    const sp = c.spring || CLIP_SPRING;
    this.clipP.set(...(sp.pos || CLIP_SPRING.pos));
    this.clipR.set(...(sp.rot || CLIP_SPRING.rot));
    if (!this.visible) {
      // 안 보이던 상태에서 시작하면(꺼내기) 스프링을 첫 자세에 바로 놓는다
      this.fading = [];
      const g = c.gun ? c.gun.sample(0) : [0, 0, 0, 0, 0, 0];
      this.clipP.reset(g.slice(0, 3));
      this.clipR.reset(g.slice(3, 6));
      this.clipC.reset(c.cam ? c.cam.sample(0) : 0);
      this.dirInit = false;
    }
    this.fireEvents(c, -1, 0);
  }
  fadeOut(inst) {
    // 끊긴 동작의 마지막 값을 붙잡고 0.24초 동안 빼낸다
    const snap = this.sampleClip(inst);
    this.fading.push({ snap, t: 0, dur: 0.24 });
    if (this.slideMode === 'track') this.releaseSlide(true);
    if (this.carry.visible) {
      // 탄창을 들고 있다가 끊기는 일은 없게 막아 두었지만, 혹시 몰라 총에 다시 꽂는다
      this.carry.visible = false;
      this.p.mag.visible = true;
    }
  }
  sampleClip(inst) {
    const c = inst.c, t = inst.t;
    const r = { gun: c.gun ? c.gun.sample(t) : null, cam: c.cam ? c.cam.sample(t) : null, lh: c.lh ? c.lh.sample(t) : null };
    r.lhW = c.lhDirW ? c.lhDirW.sample(t)[0] : 0;
    r.lhDir = c.lhDir ? c.lhDir.sample(t) : null;
    r.rhW = c.rhDirW ? c.rhDirW.sample(t)[0] : 0;
    r.rhDir = c.rhDir ? c.rhDir.sample(t) : null;
    return r;
  }
  fireEvents(c, t0, t1) {
    for (const e of c.events) if (e.t > t0 && e.t <= t1) this.event(e);
  }
  // 총에서 떨어져 나가는 탄창(빈 탄창 떨구기, 손으로 뽑아 던지기)
  dropMag(matrixWorld, vel, withRound) {
    const m = this.def.buildMag();
    m.userData.round.visible = withRound;
    matrixWorld.decompose(m.position, m.quaternion, m.scale);
    m.userData.vel = vel;
    m.userData.spin = new THREE.Vector3(rnd(-2, 2), rnd(-1, 1), rnd(-3, 3));
    m.userData.age = 0;
    m.userData.def = this.def;
    this.scene.add(m);
    this.drops.push(m);
  }
  event(e) {
    const P = this.p;
    switch (e.type) {
      case 'sound': this.on.sound(e.name, { vol: e.vol ?? 1, rate: e.rate ?? 1 }); break;
      case 'kick':
        this.shake.kick([...(e.pos || [0, 0, 0]), ...(e.rot || [0, 0, 0])]);
        break;
      case 'cam': this.camK.kick(e.rot); break;
      case 'show': this.visible = true; this.equipped = true; break;
      case 'hide':
        this.visible = false;
        this.equipped = false;
        if (this.pendingWeapon !== null) {
          const i = this.pendingWeapon;
          this.pendingWeapon = null;
          this.setRig(i);
          this.cur = null;
          this.play('draw');
        }
        break;
      case 'magOut': {
        // 빈 탄창이 탄창 축을 따라 미끄러져 떨어진다
        P.mag.visible = false;
        this.on.sound('magOut', { vol: 0.9, rate: this.def.id === 'kp9' ? 1 : 0.8 });
        P.mag.updateWorldMatrix(true, false);
        const down = this._v.copy(P.sockets.mwDir).transformDirection(P.root.matrixWorld).multiplyScalar(0.7).clone();
        this.dropMag(P.mag.matrixWorld, down, this.mag > 0);
        if (this.mag > 0) { this.reserve += this.mag; this.mag = 0; }
        this.on.change();
        break;
      }
      case 'magPull': {
        // 손으로 탄창을 뽑는다(남은 탄은 예비로 돌아간다)
        P.mag.visible = false;
        this.carry.visible = true;
        this.carry.userData.round.visible = this.mag > 0;
        this.on.sound('magOut', { vol: 0.7, rate: 0.8 });
        if (this.mag > 0) { this.reserve += this.mag; this.mag = 0; }
        this.on.change();
        break;
      }
      case 'magToss': {
        // 들고 있던 탄창을 왼쪽 아래로 놓아 버린다
        this.carry.visible = false;
        const v = this._v.set(-0.7, -0.5, 0.25).multiplyScalar(1.3).clone();
        this.dropMag(this.carry.matrix, v, this.carry.userData.round.visible);
        break;
      }
      case 'magGrab':
        this.carry.visible = true;
        this.carry.userData.round.visible = true;
        this.on.sound('pouch', { vol: 0.7 });
        break;
      case 'magSeat': {
        this.carry.visible = false;
        P.mag.visible = true;
        P.mag.userData.round.visible = true;
        const take = Math.min(this.def.cap, this.reserve);
        this.reserve -= take;
        this.mag = take;
        this.on.sound('magSeat', { vol: 1, rate: this.def.id === 'kp9' ? 1 : 0.82 });
        this.on.change();
        break;
      }
      case 'slideGrab':
        this.slideMode = 'track';
        break;
      case 'slideRelease':
        this.releaseSlide(!!e.gentle);
        break;
    }
  }
  releaseSlide(gentle) {
    if (this.slideMode !== 'track') return;
    this.slideMode = 'spring';
    if (!gentle) {
      if (this.locked) {
        this.locked = false;
        if (!this.chambered && this.mag > 0) { this.mag--; this.chambered = true; }
        this.on.change();
      }
      this.slideS.reset(this.slideV);
      this.slideS.kick(this.def.cycle.kick);
      this.on.sound(this.def.sounds.release, { vol: 1 });
    } else {
      this.slideS.reset(this.slideV);
    }
  }

  // ───────── 입력 ─────────
  canAct() { return this.equipped && this.visible; }
  busy() { return this.cur && !this.cur.c.cancelable; }

  pressTrigger() {
    this.triggerHeld = true;
    this.queuedShot = this.t;
    this.tryFire();
  }
  releaseTrigger() { this.triggerHeld = false; }

  tryFire() {
    if (this.queuedShot < 0) return;
    if (this.t - this.queuedShot > 0.14) { this.queuedShot = -9; return; } // 입력 버퍼 140ms
    if (!this.canAct() || this.busy()) return;
    if (this.t - this.lastShot < Math.max(this.def.interval, 0.09)) return;
    this.queuedShot = -9;
    this.shootOnce(false);
  }
  shootOnce(auto) {
    if (this.cur && this.cur.c.cancelable) { this.fadeOut(this.cur); this.cur = null; }
    this.sprintBlock = 0.42;
    this.trig.reset(1);
    if (!this.chambered || this.locked) {
      // 빈 총: 방아쇠만 딸깍
      this.lastShot = this.t;
      this.on.sound('dry', { vol: 0.9 });
      this.shake.kick([0, 0, 0.02, -14, 0, 0]);
      if (this.mag === 0 && this.reserve > 0) setTimeout(() => this.reload(), 260);
      return;
    }
    this.fire(auto);
  }

  fire(auto) {
    // 연발은 발사 간격을 정확히 지킨다(프레임이 늦어도 분당 발수가 같게)
    const iv = this.def.interval;
    if (auto && this.t - this.lastShot < iv * 2) { this.lastShot += iv; this.streak++; }
    else { this.lastShot = this.t; this.streak = this.t - this.lastShotEnd < 0.25 ? this.streak + 1 : 0; }
    this.lastShotEnd = this.t;
    this.chambered = false;
    if (this.mag > 0) { this.mag--; this.chambered = true; } else this.locked = true;
    this.fireT = 0;
    this.slideMode = 'fire';
    const ads = this.adsW.v;
    const R = this.layers.recoil ? 1 : 0;
    this.def.recoil(this, clamp(ads, 0, 1), R, this.streak);
    const W = this.W;
    this.flashT = 0;
    W.flash.visible = true;
    const sc = rnd(0.8, 1.25) * W.flashBase;
    W.flash.scale.set(sc, sc, sc * rnd(0.85, 1.3));
    W.flashStar.rotation.z = Math.random() * Math.PI;
    for (const f of W.flames) f.scale.set(rnd(0.7, 1.2), rnd(0.7, 1.3), 1);
    this.on.sound(this.def.sounds.shot, { vol: 1 });
    this.pendingCasing = this.def.eject.delay; // 슬라이드(노리쇠)가 반쯤 열렸을 때 탄피가 튄다
    this.pendingShot = true;
    this.on.change();
  }

  reload() {
    if (!this.canAct() || this.busy()) return false;
    if (this.reserve <= 0) return false;
    if (this.mag >= this.def.cap && this.chambered) return false;
    this.play(this.chambered && !this.locked ? 'reloadTac' : 'reloadEmpty');
    return true;
  }
  inspect() {
    if (!this.canAct() || this.busy()) return;
    this.play('inspect');
  }
  toggleHolster() {
    if (this.busy() && this.cur.name !== 'draw') return;
    if (this.cur && this.cur.name === 'holster') { this.pendingWeapon = null; this.play('draw'); return; }
    if (this.equipped) this.play('holster');
    else this.play('draw');
  }
  emptyMag() {
    // 시험용: 탄창만 비워서 마지막 한 발을 남긴다
    this.mag = 0;
    if (!this.chambered && !this.locked) this.chambered = true;
    this.on.change();
  }
  refill() {
    this.reserve = this.def.reserve;
    this.on.change();
  }

  // ───────── 매 프레임 ─────────
  // inp: { lookX, lookY: 이번 프레임 시선 변화(라디안, +X 오른쪽, +Y 위),
  //        speed, vLat, vFwd, vy, grounded, landed, sprint, ads }
  update(dtReal, inp) {
    const dt = Math.min(dtReal, 1 / 20) * this.timeScale;
    if (dt <= 0) return this.out;
    this.t += dt;

    // 동작 진행
    if (this.cur) {
      const c0 = this.cur;
      const t0 = c0.t;
      c0.t = Math.min(c0.t + dt, c0.c.dur);
      this.fireEvents(c0.c, t0, c0.t);
      if (this.cur === c0) {
        if (c0.t >= c0.c.dur && !c0.c.keepEnd) this.cur = null;
        else if (c0.t >= c0.c.dur && c0.c.keepEnd && !this.visible) this.cur = null;
      }
    }
    for (const f of this.fading) f.t += dt;
    this.fading = this.fading.filter((f) => f.t < f.dur);
    this.sprintBlock = Math.max(0, this.sprintBlock - dt);
    if (this.queuedShot > 0) this.tryFire();
    else if (this.triggerHeld && this.mode === 'auto' && this.chambered && !this.locked && this.canAct() && !this.busy() && this.t - this.lastShot >= this.def.interval) this.shootOnce(true);
    // (무기를 바꾸는 이벤트가 위에서 일어날 수 있어 여기서 현재 무기를 읽는다)
    const P = this.p, W = this.W, D = this.def;

    // 자세 섞기
    const clipC = this.cur?.c;
    const adsT = inp.ads && this.canAct() && !(clipC && clipC.blockAds) ? 1 : 0;
    let sprT = inp.sprint && !inp.ads && inp.speed > 1 && this.sprintBlock <= 0 ? 1 : 0;
    if (clipC) sprT *= clipC.sprintScale ?? 0.5;
    const a = clamp(this.adsW.step(dt, adsT)[0], 0, 1.05);
    const sw = clamp(this.sprW.step(dt, sprT)[0], -0.05, 1.05);
    const H = D.pose.hip, A = W.ads, Sp = D.pose.sprint;
    const pos = [0, 0, 0], rot = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const k = i === 0 ? this.xScale : 1; // 세로 화면에선 총을 가운데 쪽으로
      pos[i] = lerp(lerp(H.p[i] * k, A.p[i], a), Sp.p[i] * k, sw);
      rot[i] = lerp(lerp(H.r[i], A.r[i], a), Sp.r[i], sw);
    }
    // 조준 들어갈 때 살짝 호를 그리며 들어간다
    const arc = Math.sin(Math.PI * clamp(a, 0, 1));
    rot[2] += -5.5 * arc * (adsT ? 1 : -0.6);
    pos[1] -= 0.008 * arc;

    const adsDamp = lerp(1, 0.22, clamp(a, 0, 1));

    // 시선 관성
    const lx = clamp(inp.lookX / dt / this.timeScale, -14, 14);
    const ly = clamp(inp.lookY / dt / this.timeScale, -14, 14);
    const L = this.layers.sway ? adsDamp : 0;
    const sw5 = this.sway.step(dt, [
      clamp(-ly * 1.15, -6, 6) * L, // 피치: 위를 보면 총구가 늦게 따라와 아래로
      clamp(lx * 1.5, -7, 7) * L, // 요: 오른쪽으로 돌면 총구가 왼쪽에 남는다
      clamp(-lx * 1.1, -6, 6) * L, // 롤
      clamp(-lx * 0.0042, -0.018, 0.018) * L,
      clamp(-ly * 0.0032, -0.014, 0.014) * L,
    ]);
    rot[0] += sw5[0]; rot[1] += sw5[1]; rot[2] += sw5[2];
    pos[0] += sw5[3]; pos[1] += sw5[4];

    // 이동량·좌우·앞뒤 속도
    const mv = this.move.step(dt, [clamp(inp.speed / 4.3, 0, 1.7) * (inp.grounded ? 1 : 0.15), clamp(inp.vLat, -8, 8), clamp(inp.vFwd, -8, 8)]);
    const amt = Math.max(0, mv[0]);
    // 걸음 흔들림: 8자 궤적. 한 걸음에 위상 π.
    const stepRate = inp.speed > 0.2 ? 1.55 + 0.2 * inp.speed : 1.9;
    const prevPhase = this.phase;
    this.phase += dt * Math.PI * stepRate * clamp(amt * 1.2, 0, 1);
    if (Math.floor((prevPhase + Math.PI / 2) / Math.PI) !== Math.floor((this.phase + Math.PI / 2) / Math.PI) && amt > 0.25 && inp.grounded) {
      this.on.sound('step', { vol: clamp(amt, 0.2, 1) * 0.5 });
    }
    if (this.layers.bob) {
      const B = amt * lerp(1, 2.1, clamp(sw, 0, 1)) * lerp(1, 0.18, clamp(a, 0, 1));
      const ph = this.phase;
      pos[0] += Math.sin(ph) * 0.0065 * B;
      pos[1] += (Math.cos(2 * ph) * 0.5 - 0.5) * 0.0085 * B;
      rot[2] += Math.sin(ph) * 1.6 * B;
      rot[1] += Math.sin(ph) * 0.9 * B;
      rot[0] += Math.cos(2 * ph) * 0.7 * B;
      // 좌우 이동 → 기울기, 앞으로 → 살짝 뒤로 밀림
      rot[2] += -mv[1] * 0.85 * adsDamp;
      pos[0] += -mv[1] * 0.0018 * adsDamp;
      pos[2] += mv[2] * 0.0016 * adsDamp;
    }

    // 점프·착지
    if (inp.landed > 0) this.vert.kick([-clamp(inp.landed, 0, 9) * 0.012, -clamp(inp.landed, 0, 9) * 3.5]);
    const vy = this.vert.step(dt, [clamp(-inp.vy * 0.004, -0.02, 0.025), clamp(-inp.vy * 0.6, -3, 4)]);
    pos[1] += vy[0] * adsDamp;
    rot[0] += vy[1] * adsDamp;

    // 호흡
    if (this.layers.idle) {
      const I = lerp(1, 0.45, clamp(a, 0, 1)) * (1 - 0.7 * clamp(amt, 0, 1));
      const t = this.t;
      pos[1] += Math.sin(t * 1.55) * 0.0013 * I;
      pos[0] += wobble(t * 0.6, 1) * 0.0008 * I;
      rot[0] += Math.sin(t * 1.55 + 0.7) * 0.32 * I;
      rot[1] += wobble(t * 0.55, 2) * 0.35 * I;
      rot[2] += wobble(t * 0.5, 3) * 0.45 * I;
    }

    // 반동 스프링
    const rp = this.rPos.step(dt, 0), rr = this.rRot.step(dt, 0), rs = this.rSlow.step(dt, 0), sh = this.shake.step(dt, 0);
    const cl = this.climb.step(dt, 0);
    pos[0] += rp[0] + sh[0];
    pos[1] += rp[1] + rs[0] + sh[1];
    pos[2] += rp[2] + rs[1] + sh[2];
    rot[0] += rr[0] + rs[2] + sh[3];
    rot[1] += rr[1] + sh[4];
    rot[2] += rr[2] + rs[3] + sh[5];
    // 연사로 올라간 시선을 총도 조금 덜 따라간다(총구가 화면 안에서 살짝 들린다)
    rot[0] += cl[0] * 0.18 * (1 - 0.7 * clamp(a, 0, 1));

    // 키프레임 동작
    const parts = [];
    if (this.cur) parts.push({ s: this.sampleClip(this.cur), w: 1 });
    for (const f of this.fading) parts.push({ s: f.snap, w: 1 - smooth(f.t / f.dur) });
    const gp = [0, 0, 0], gr = [0, 0, 0], gc = [0, 0, 0];
    for (const { s, w } of parts) {
      if (s.gun) for (let i = 0; i < 3; i++) { gp[i] += s.gun[i] * w; gr[i] += s.gun[i + 3] * w; }
      if (s.cam) for (let i = 0; i < 3; i++) gc[i] += s.cam[i] * w;
    }
    const fp = this.clipP.step(dt, gp), fr = this.clipR.step(dt, gr);
    const cam = this.clipC.step(dt, gc);
    for (let i = 0; i < 3; i++) { pos[i] += fp[i]; rot[i] += fr[i]; }

    // 적용
    const pose = W.pose;
    pose.position.set(pos[0], pos[1], pos[2]);
    this._e.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'YXZ');
    pose.quaternion.setFromEuler(this._e);
    pose.visible = this.visible;
    pose.updateMatrixWorld(true);

    // 슬라이드(권총) / 노리쇠·장전 손잡이(소총)
    const C = D.cycle;
    if (this.slideMode === 'fire') {
      this.fireT += dt;
      const t = this.fireT;
      if (t < C.back) this.slideV = 1 - (1 - t / C.back) ** 2;
      else if (this.locked) { this.slideV = 1; this.slideMode = 'spring'; this.slideS.reset(1); }
      else if (t < C.hold) this.slideV = 1;
      else if (t < C.fwd) { const u = (t - C.hold) / (C.fwd - C.hold); this.slideV = 1 - u * u; }
      else { this.slideV = 0; this.slideMode = 'spring'; this.slideS.reset(0); }
    } else if (this.slideMode === 'track' && this.cur?.c.slide) {
      const h = this.cur.c.slide.sample(this.cur.t)[0];
      if (P.handle) { this.handleV = h; this.slideV = this.locked ? Math.max(1, h) : h; }
      else this.slideV = h;
    } else if (this.slideMode !== 'track') {
      const tgt = this.locked ? 1 : 0;
      let v = this.slideS.step(dt, tgt)[0];
      if (v < 0) { v = 0; this.slideS.y[0] = 0; this.slideS.yd[0] = Math.abs(this.slideS.yd[0]) * 0.15; }
      this.slideV = v;
    }
    // 장전 손잡이는 노리쇠에 밀려 함께 돌아올 뿐, 쏠 때는 따라가지 않는다
    if (this.slideMode !== 'track') this.handleV = Math.min(this.handleV, this.slideV);
    P.setSlide(this.slideV, this.handleV);
    P.chamber.visible = this.chambered || (this.slideMode === 'fire' && this.slideV > 0.05);
    P.setTrigger(clamp(this.trig.step(dt, this.triggerHeld ? 0.35 : 0)[0], 0, 1));
    if (P.setSelector) P.setSelector(this.selS.step(dt, this.modeAngle())[0]);

    // 총구 화염
    if (W.flash.visible) {
      this.flashT += dt;
      const f = 1 - this.flashT / 0.05;
      if (f <= 0) W.flash.visible = false;
      else {
        W.flashStar.material.opacity = f;
        W.flames[0].material.opacity = f;
        W.flashStar.quaternion.copy(pose.quaternion).invert(); // 카메라를 향하게
      }
    }
    W.mLight.intensity = this.flashT < 0.07 ? Math.max(0, D.flash.light * (1 - this.flashT / 0.07)) : 0;

    // 탄피·발사 신호(총의 현재 위치가 확정된 뒤에 보낸다)
    if (this.pendingShot) {
      this.pendingShot = false;
      const m = this._v.copy(P.sockets.muzzle);
      P.root.localToWorld(m);
      this.on.shot({ muzzle: m.clone(), def: D });
    }
    if (this.pendingCasing !== undefined && this.pendingCasing !== null) {
      this.pendingCasing -= dt;
      if (this.pendingCasing <= 0) {
        this.pendingCasing = null;
        const E = D.eject;
        const ep = P.root.localToWorld(this._v.copy(P.sockets.eject)).clone();
        const ev = this._v2.set(rnd(...E.dir[0]), rnd(...E.dir[1]), rnd(...E.dir[2])).transformDirection(P.root.matrixWorld).multiplyScalar(rnd(...E.speed));
        this.on.casing({ pos: ep, vel: ev.clone(), def: D });
      }
    }

    // 팔
    this.lastDt = dt;
    this.updateArms(parts);

    // 떨어지는 탄창
    for (const m of this.drops) {
      m.userData.age += dt;
      m.userData.vel.addScaledVector(this.gravityCam, dt);
      m.position.addScaledVector(m.userData.vel, dt);
      const s = m.userData.spin;
      m.rotateX(s.x * dt); m.rotateY(s.y * dt); m.rotateZ(s.z * dt);
    }
    const gone = this.drops.filter((m) => m.userData.age > 0.9);
    for (const m of gone) { this.scene.remove(m); this.on.magDrop(m.userData.def); }
    if (gone.length) this.drops = this.drops.filter((m) => m.userData.age <= 0.9);

    // 카메라
    const ck = this.camK.step(dt, 0);
    this.out.cam[0] = ck[0] + cam[0] + cl[0];
    this.out.cam[1] = ck[1] + cam[1] + cl[1];
    this.out.cam[2] = ck[2] + cam[2] + (this.layers.bob ? Math.sin(this.phase) * 0.25 * amt * (1 - a) : 0);
    this.out.ads = clamp(a, 0, 1);
    this.out.sprint = clamp(sw, 0, 1);
    this.out.recoil = Math.abs(rr[0]) / 10 + Math.abs(cl[0]) * 0.25;
    return this.out;
  }

  // 어깨를 향한 기본 방향과, 동작이 정한 방향(총 로컬)을 섞는다
  blendDir(base, parts, dk, wk, root) {
    let dw = 0;
    const sum = new THREE.Vector3();
    for (const { s, w } of parts) {
      if (s[dk] && s[wk] > 0) {
        sum.add(this._v.set(s[dk][0], s[dk][1], s[dk][2]).normalize().multiplyScalar(s[wk] * w));
        dw += s[wk] * w;
      }
    }
    if (dw <= 0) return base;
    const k = Math.min(dw, 1);
    const kd = sum.normalize().transformDirection(root.matrixWorld);
    return base.multiplyScalar(1 - k).addScaledVector(kd, k).normalize();
  }

  updateArms(parts) {
    const W = this.W, P = W.p, S = P.sockets;
    const root = P.root;
    const up = this._v2.set(0, 1, 0).transformDirection(root.matrixWorld).clone();
    // 오른손: 손잡이를 감싼 채 어깨 쪽으로(권총 재장전 땐 손목을 돌려 옆으로 비킨다)
    const rh = root.localToWorld(S.grip.clone());
    let rdir = this.blendDir(W.shoulderR.clone().sub(rh).normalize(), parts, 'rhDir', 'rhW', root);
    this.armR.g.visible = this.visible;

    // 왼손: 기본은 받쳐 잡기, 동작 중엔 키프레임 위치·방향
    const lhL = S.support.clone();
    for (const { s, w } of parts) {
      if (s.lh) lhL.add(this._v.set(s.lh[0] - S.support.x, s.lh[1] - S.support.y, s.lh[2] - S.support.z).multiplyScalar(w));
    }
    const lh = root.localToWorld(lhL);
    let dw = 0;
    for (const { s, w } of parts) dw += (s.lhW || 0) * w;
    let dirL = this.blendDir(W.shoulderL.clone().sub(lh).normalize(), parts, 'lhDir', 'lhW', root);
    // 팔 방향은 스프링으로 따라간다(손끝 위치는 정확히 붙어 있고, 팔뚝만 살짝 늦게 휜다)
    if (!this.dirInit || !this.visible) { this.dirR.reset(rdir.toArray()); this.dirL.reset(dirL.toArray()); this.dirInit = this.visible; }
    rdir = new THREE.Vector3(...this.dirR.step(this.lastDt, rdir.toArray())).normalize();
    dirL = new THREE.Vector3(...this.dirL.step(this.lastDt, dirL.toArray())).normalize();
    this.armR.pose(rh, rdir, up, this.def.armRollR);
    this.armL.pose(lh, dirL, up, -10 * (1 - clamp(dw, 0, 1)));
    this.armL.g.visible = this.visible;

    if (this.carry.visible) {
      this.armL.g.updateMatrix();
      this.carry.matrix.multiplyMatrices(this.armL.g.matrix, this.clips.magInHand);
      this.carry.matrixWorldNeedsUpdate = true;
    }
  }
}
