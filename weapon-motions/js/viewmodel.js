// 1인칭 뷰모델: 총 + 직육면체 팔 + 움직임 레이어.
//
// 최종 자세 = 기본 자세(허리/조준/달리기를 스프링으로 섞음)
//          + 시선 관성(sway) + 걸음 흔들림(bob) + 호흡(idle) + 좌우 이동 기울기 + 점프/착지
//          + 반동 스프링(빠른 것 + 느린 것) + 충격 스프링(손바닥 치기 등)
//          + 키프레임 동작(재장전/점검/꺼내기)
// 회전 중심은 손목 근처(pivot)라서 반동 때 총구가 손목을 축으로 들린다.
import * as THREE from 'three';
import { SO, clamp, lerp, smooth, wobble } from './dyn.js';
import { buildPistol, buildMag } from './pistol.js';
import { Arm, PALETTES } from './arms.js';
import { makePistolClips } from './clips.js';

const D2R = Math.PI / 180;
const rnd = (a, b) => a + Math.random() * (b - a);

const POSE = {
  hip: { p: [0.084, -0.1, -0.285], r: [0.5, 3.5, -1.5] },
  sprint: { p: [0.058, -0.13, -0.27], r: [-19, 24, 15] },
};
const SHOULDER_R = new THREE.Vector3(0.29, -0.27, 0.38);
const SHOULDER_L = new THREE.Vector3(-0.24, -0.3, 0.38);
const ADS_RELIEF = 0.235; // 눈에서 가늠자까지

const MAG_CAP = 12;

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

export class Viewmodel {
  constructor(scene) {
    this.scene = scene;
    this.p = buildPistol();
    const S = this.p.sockets;
    this.pose = new THREE.Group();
    this.p.root.position.copy(S.pivot).negate();
    this.pose.add(this.p.root);
    scene.add(this.pose);

    this.armR = new Arm('right');
    this.armL = new Arm('left');
    scene.add(this.armR.g, this.armL.g);

    this.carry = buildMag();
    this.carry.matrixAutoUpdate = false;
    this.carry.visible = false;
    scene.add(this.carry);
    this.drops = [];

    this.clips = makePistolClips(this.p);
    this.cur = null; // { c, t }
    this.fading = []; // 끊긴 동작이 서서히 빠지는 중

    // ADS 자세: 조준선 위의 점이 화면 정중앙 축에 오도록
    const s = S.sight.clone().sub(S.pivot);
    POSE.ads = { p: [-s.x, -s.y, -ADS_RELIEF - s.z], r: [0, 0, 0] };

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
    this.trig = new SO(1, 22, 0.9, 0);
    this.slideS = new SO(1, 26, 0.85, 0);

    this.layers = { sway: true, bob: true, idle: true, recoil: true };
    this.phase = 0;
    this.t = 0;
    this.timeScale = 1;
    this.xScale = 1;

    this.equipped = true;
    this.visible = true;
    this.mag = MAG_CAP;
    this.chambered = true;
    this.reserve = 60;
    this.locked = false; // 슬라이드 멈춤
    this.slideMode = 'spring';
    this.slideV = 0;
    this.fireT = -1;
    this.lastShot = -9;
    this.queuedShot = -9;
    this.sprintBlock = 0;
    this.triggerHeld = false;
    this.flashT = 9;
    this.on = { sound() {}, shot() {}, casing() {}, magDrop() {}, change() {} };

    this.buildFlash();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._m = new THREE.Matrix4();
    this.gravityCam = new THREE.Vector3(0, -9.8, 0);
    this.out = { cam: [0, 0, 0], ads: 0, sprint: 0, spread: 0 };
    this.setPalette(0);
    this.play('draw');
  }

  setPalette(i) {
    this.armR.setPalette(PALETTES[i]);
    this.armL.setPalette(PALETTES[i]);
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
    this.p.root.add(g);
    this.mLight = new THREE.PointLight(0xffb15a, 0, 1.2, 2);
    this.mLight.position.copy(this.p.sockets.muzzle).add(new THREE.Vector3(0, 0.01, -0.02));
    this.p.root.add(this.mLight);
  }

  // ───────── 동작 재생 ─────────
  play(name) {
    const c = this.clips[name];
    if (!c) return;
    if (this.cur) this.fadeOut(this.cur);
    this.cur = { c, t: 0, name };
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
  event(e) {
    const P = this.p;
    switch (e.type) {
      case 'sound': this.on.sound(e.name, { vol: e.vol ?? 1 }); break;
      case 'kick':
        this.shake.kick([...(e.pos || [0, 0, 0]), ...(e.rot || [0, 0, 0])]);
        break;
      case 'cam': this.camK.kick(e.rot); break;
      case 'show': this.visible = true; this.equipped = true; break;
      case 'hide': this.visible = false; this.equipped = false; break;
      case 'magOut': {
        P.mag.visible = false;
        this.on.sound('magOut', { vol: 0.9 });
        // 빈 탄창이 손잡이 축을 따라 미끄러져 떨어진다
        const m = buildMag();
        m.userData.round.visible = this.mag > 0;
        P.mag.updateWorldMatrix(true, false);
        P.mag.matrixWorld.decompose(m.position, m.quaternion, m.scale);
        const down = this._v.copy(P.sockets.mwDir).transformDirection(P.root.matrixWorld);
        m.userData.vel = down.multiplyScalar(0.7);
        m.userData.spin = new THREE.Vector3(rnd(-2, 2), rnd(-1, 1), rnd(-3, 3));
        m.userData.age = 0;
        this.scene.add(m);
        this.drops.push(m);
        if (this.mag > 0) { this.reserve += this.mag; this.mag = 0; }
        this.on.change();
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
        const take = Math.min(MAG_CAP, this.reserve);
        this.reserve -= take;
        this.mag = take;
        this.on.sound('magSeat', { vol: 1 });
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
      this.slideS.kick(-38);
      this.on.sound('slideRelease', { vol: 1 });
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
    if (this.t - this.lastShot < 0.115) return;
    this.queuedShot = -9;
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
    this.fire();
  }

  fire() {
    this.lastShot = this.t;
    this.chambered = false;
    if (this.mag > 0) { this.mag--; this.chambered = true; } else this.locked = true;
    this.fireT = 0;
    this.slideMode = 'fire';
    const ads = this.adsW.v;
    const R = this.layers.recoil ? 1 : 0;
    const k = lerp(1, 0.62, ads);
    // 빠른 반동: 총이 뒤로 밀리고 총구가 들린다(좌우·기울기는 매번 조금씩 다르게)
    this.rPos.kick([rnd(-0.12, 0.12) * k * R, 0.22 * k * R, lerp(1.35, 1.05, ads) * R]);
    this.rRot.kick([lerp(560, 330, ads) * R, rnd(-80, 80) * k * R, rnd(-170, 170) * k * R]);
    // 느린 반동: 손목이 돌아오는 여운
    this.rSlow.kick([0.05 * R, 0.16 * R, 95 * k * R, rnd(-40, 40) * R]);
    this.camK.kick([lerp(62, 40, ads) * R, rnd(-10, 10) * R, rnd(-12, 12) * R]);
    this.flashT = 0;
    this.flash.visible = true;
    const sc = rnd(0.8, 1.25);
    this.flash.scale.set(sc, sc, sc * rnd(0.85, 1.3));
    this.flashStar.rotation.z = Math.random() * Math.PI;
    for (const f of this.flames) f.scale.set(rnd(0.7, 1.2), rnd(0.7, 1.3), 1);
    this.on.sound('shot', { vol: 1 });
    this.pendingCasing = 0.012; // 슬라이드가 반쯤 열렸을 때 탄피가 튄다
    this.pendingShot = true;
    this.on.change();
  }

  reload() {
    if (!this.canAct() || this.busy()) return false;
    if (this.reserve <= 0) return false;
    if (this.mag >= MAG_CAP && this.chambered) return false;
    this.play(this.chambered && !this.locked ? 'reloadTac' : 'reloadEmpty');
    return true;
  }
  inspect() {
    if (!this.canAct() || this.busy()) return;
    this.play('inspect');
  }
  toggleHolster() {
    if (this.busy()) return;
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
    this.reserve = 60;
    this.on.change();
  }

  // ───────── 매 프레임 ─────────
  // inp: { lookX, lookY: 이번 프레임 시선 변화(라디안, +X 오른쪽, +Y 위),
  //        speed, vLat, vFwd, vy, grounded, landed, sprint, ads }
  update(dtReal, inp) {
    const dt = Math.min(dtReal, 1 / 20) * this.timeScale;
    if (dt <= 0) return this.out;
    this.t += dt;
    const P = this.p;

    // 동작 진행
    if (this.cur) {
      const t0 = this.cur.t;
      this.cur.t = Math.min(this.cur.t + dt, this.cur.c.dur);
      this.fireEvents(this.cur.c, t0, this.cur.t);
      if (this.cur.t >= this.cur.c.dur && !this.cur.c.keepEnd) this.cur = null;
      else if (this.cur && this.cur.t >= this.cur.c.dur && this.cur.c.keepEnd && !this.visible) this.cur = null;
    }
    for (const f of this.fading) f.t += dt;
    this.fading = this.fading.filter((f) => f.t < f.dur);
    this.sprintBlock = Math.max(0, this.sprintBlock - dt);
    if (this.queuedShot > 0) this.tryFire();

    // 자세 섞기
    const clipC = this.cur?.c;
    const adsT = inp.ads && this.canAct() && !(clipC && clipC.blockAds) ? 1 : 0;
    let sprT = inp.sprint && !inp.ads && inp.speed > 1 && this.sprintBlock <= 0 ? 1 : 0;
    if (clipC) sprT *= clipC.sprintScale ?? 0.5;
    const a = clamp(this.adsW.step(dt, adsT)[0], 0, 1.05);
    const sw = clamp(this.sprW.step(dt, sprT)[0], -0.05, 1.05);
    const H = POSE.hip, A = POSE.ads, Sp = POSE.sprint;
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
    pos[0] += rp[0] + sh[0];
    pos[1] += rp[1] + rs[0] + sh[1];
    pos[2] += rp[2] + rs[1] + sh[2];
    rot[0] += rr[0] + rs[2] + sh[3];
    rot[1] += rr[1] + sh[4];
    rot[2] += rr[2] + rs[3] + sh[5];

    // 키프레임 동작
    const cam = [0, 0, 0];
    const parts = [];
    if (this.cur) parts.push({ s: this.sampleClip(this.cur), w: 1 });
    for (const f of this.fading) parts.push({ s: f.snap, w: 1 - smooth(f.t / f.dur) });
    for (const { s, w } of parts) {
      if (s.gun) for (let i = 0; i < 3; i++) { pos[i] += s.gun[i] * w; rot[i] += s.gun[i + 3] * w; }
      if (s.cam) for (let i = 0; i < 3; i++) cam[i] += s.cam[i] * w;
    }

    // 적용
    this.pose.position.set(pos[0], pos[1], pos[2]);
    this._e.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'YXZ');
    this.pose.quaternion.setFromEuler(this._e);
    this.pose.visible = this.visible;
    this.pose.updateMatrixWorld(true);

    // 슬라이드
    if (this.slideMode === 'fire') {
      this.fireT += dt;
      const t = this.fireT;
      if (t < 0.016) this.slideV = 1 - (1 - t / 0.016) ** 2;
      else if (this.locked) { this.slideV = 1; this.slideMode = 'spring'; this.slideS.reset(1); }
      else if (t < 0.026) this.slideV = 1;
      else if (t < 0.07) { const u = (t - 0.026) / 0.044; this.slideV = 1 - u * u; }
      else { this.slideV = 0; this.slideMode = 'spring'; this.slideS.reset(0); }
    } else if (this.slideMode === 'track' && this.cur?.c.slide) {
      this.slideV = this.cur.c.slide.sample(this.cur.t)[0];
    } else {
      this.slideMode = this.slideMode === 'track' ? 'track' : 'spring';
      const tgt = this.locked ? 1 : 0;
      let v = this.slideS.step(dt, tgt)[0];
      if (v < 0) { v = 0; this.slideS.y[0] = 0; this.slideS.yd[0] = Math.abs(this.slideS.yd[0]) * 0.15; }
      this.slideV = v;
    }
    P.setSlide(this.slideV);
    P.chamber.visible = this.chambered;
    P.setTrigger(clamp(this.trig.step(dt, this.triggerHeld ? 0.35 : 0)[0], 0, 1));

    // 총구 화염
    if (this.flash.visible) {
      this.flashT += dt;
      const f = 1 - this.flashT / 0.05;
      if (f <= 0) this.flash.visible = false;
      else {
        this.flashStar.material.opacity = f;
        this.flames[0].material.opacity = f;
        this.flashStar.quaternion.copy(this.pose.quaternion).invert(); // 카메라를 향하게
      }
    }
    this.mLight.intensity = Math.max(0, 3.2 * (1 - this.flashT / 0.07)) * (this.flashT < 0.07 ? 1 : 0);

    // 탄피·발사 신호(총의 현재 위치가 확정된 뒤에 보낸다)
    if (this.pendingShot) {
      this.pendingShot = false;
      const m = this._v.copy(P.sockets.muzzle);
      P.root.localToWorld(m);
      this.on.shot({ muzzle: m.clone() });
    }
    if (this.pendingCasing !== undefined && this.pendingCasing !== null) {
      this.pendingCasing -= dt;
      if (this.pendingCasing <= 0) {
        this.pendingCasing = null;
        const ep = P.root.localToWorld(this._v.copy(P.sockets.eject)).clone();
        const ev = this._v2.set(rnd(2.1, 2.8), rnd(1.8, 2.6), rnd(0.2, 0.9)).transformDirection(P.root.matrixWorld).multiplyScalar(rnd(2.3, 3.0));
        this.on.casing({ pos: ep, vel: ev.clone() });
      }
    }

    // 팔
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
    for (const m of gone) { this.scene.remove(m); this.on.magDrop(); }
    if (gone.length) this.drops = this.drops.filter((m) => m.userData.age <= 0.9);

    // 카메라
    const ck = this.camK.step(dt, 0);
    this.out.cam[0] = ck[0] + cam[0];
    this.out.cam[1] = ck[1] + cam[1];
    this.out.cam[2] = ck[2] + cam[2] + (this.layers.bob ? Math.sin(this.phase) * 0.25 * amt * (1 - a) : 0);
    this.out.ads = clamp(a, 0, 1);
    this.out.sprint = clamp(sw, 0, 1);
    this.out.recoil = Math.abs(rr[0]) / 10;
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
    const P = this.p, S = P.sockets;
    const root = P.root;
    const up = this._v2.set(0, 1, 0).transformDirection(root.matrixWorld).clone();
    // 오른손: 손잡이를 감싼 채 어깨 쪽으로(재장전 땐 손목을 돌려 옆으로 비킨다)
    const rh = root.localToWorld(S.grip.clone());
    const rdir = this.blendDir(SHOULDER_R.clone().sub(rh).normalize(), parts, 'rhDir', 'rhW', root);
    this.armR.pose(rh, rdir, up, 8);
    this.armR.g.visible = this.visible;

    // 왼손: 기본은 받쳐 잡기, 동작 중엔 키프레임 위치·방향
    const lhL = S.support.clone();
    for (const { s, w } of parts) {
      if (s.lh) lhL.add(this._v.set(s.lh[0] - S.support.x, s.lh[1] - S.support.y, s.lh[2] - S.support.z).multiplyScalar(w));
    }
    const lh = root.localToWorld(lhL);
    let dw = 0;
    for (const { s, w } of parts) dw += (s.lhW || 0) * w;
    const dirL = this.blendDir(SHOULDER_L.clone().sub(lh).normalize(), parts, 'lhDir', 'lhW', root);
    this.armL.pose(lh, dirL, up, dw > 0.5 ? 0 : -10 * (1 - dw));
    this.armL.g.visible = this.visible;

    if (this.carry.visible) {
      this.armL.g.updateMatrix();
      this.carry.matrix.multiplyMatrices(this.armL.g.matrix, this.clips.magInHand);
      this.carry.matrixWorldNeedsUpdate = true;
    }
  }
}
