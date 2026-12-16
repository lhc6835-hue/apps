// 큐브 생명체들. 모양은 복셀 격자로 정의하고, 가운데 코어(빛나는 칸)를 부수면 쓰러진다.
//  - 크롤러: 낮게 엎드려 튀어 오듯 달려와 덤벼든다(웅크림 → 돌진). 수가 많다.
//  - 스피터: 공중에 떠서 거리를 두고, 눈(앞쪽 구멍)에 빛을 모았다가 큐브 덩어리를 뱉는다.
//            눈 구멍 안쪽이 바로 코어라서, 눈을 맞히면 한 번에 코어를 때린다.
//  - 브루트: 크고 느리다. 팔을 들어 올렸다가 바닥을 내려찍는다(바닥 원이 예고, 점프로 피함).
//            껍질이 두껍고, 맞지 않고 있으면 떨어진 큐브가 조금씩 다시 붙는다.
//  - 골렘(보스): 브루트를 크게 키운 것. 다섯 번째 웨이브마다 나온다.
import * as THREE from 'three';
import { VoxelBody, shape } from './voxel.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

// ───────── 모양 ─────────
function crawlerSpec() {
  return shape(9, 9, 13, (x, y, z) => {
    const core = Math.abs(x) <= 1 && y >= 0 && y <= 2 && Math.abs(z) <= 1;
    if (core) return 2;
    const body = (x / 3.4) ** 2 + ((y - 1) / 2.5) ** 2 + (z / 4.6) ** 2 <= 1;
    const leg = y <= -1 && [[-3, -3.5], [3, -3.5], [-3, 3.2], [3, 3.2]].some(([lx, lz]) => Math.abs(x - lx) <= 0.6 && Math.abs(z - lz) <= 0.6 + (y === -1 ? 0.6 : 0));
    const head = (x / 2.2) ** 2 + ((y - 1.6) / 1.7) ** 2 + ((z - 4.6) / 1.6) ** 2 <= 1;
    const spine = Math.abs(x) <= 0 && y === 4 && Math.abs(z) <= 3 && z % 2 === 0;
    return body || leg || head || spine ? 1 : 0;
  });
}
function crawlerPalette(x, y, z, t, c) {
  if (t === 2) return { c: c.setRGB(1, 0.32, 0.08), g: 2.2 };
  // 눈
  if (z >= 5 && y === 2 && Math.abs(x) === 1) return { c: c.setRGB(0.3, 1, 1), g: 2.5 };
  const h = hash(x, y, z);
  // 주황 혈관 무늬
  const vein = Math.abs(Math.sin(x * 0.9 + z * 0.55 + y * 1.3)) < 0.1 && y >= 1;
  if (vein) return { c: c.setRGB(1, 0.45, 0.12), g: 0.7 };
  if (y === 4 && x === 0) return { c: c.setRGB(1, 0.4, 0.1), g: 1.0 }; // 등뼈
  const k = 0.42 + h * 0.16;
  return { c: c.setRGB(k, k * 0.98, k * 1.12), g: 0.05 };
}

function spitterSpec() {
  return shape(11, 11, 11, (x, y, z) => {
    const r = Math.hypot(x, y, z);
    if (Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1) return 2;
    // 앞쪽 눈 구멍(코어가 들여다보인다)
    if (z >= 2 && Math.hypot(x, y) <= 1.2) return 0;
    if (r <= 4.6) return 1;
    // 지느러미(좌우, 위)
    if (Math.abs(x) === 5 && Math.abs(y) <= 1 && z >= -3 && z <= 1) return 1;
    if (y === 5 && Math.abs(x) <= 0 && z >= -3 && z <= 0) return 1;
    return 0;
  });
}
function spitterPalette(x, y, z, t, c) {
  if (t === 2) return { c: c.setRGB(1, 0.2, 0.75), g: 2.2 };
  const rr = Math.hypot(x, y);
  if (z >= 3 && rr <= 2.4) return { c: c.setRGB(1, 0.15, 0.8), g: 1.1 }; // 눈 둘레
  if (y % 3 === 0 && Math.hypot(x, y, z) > 3.6 && hash(x, y, z) > 0.4) return { c: c.setRGB(0.55, 0.3, 1), g: 0.45 }; // 위도선
  const k = 0.3 + hash(x, y, z) * 0.12;
  return { c: c.setRGB(k * 1.15, k * 0.9, k * 1.45), g: 0.05 };
}

function bruteSpec() {
  return shape(17, 17, 11, (x, y, z) => {
    const ax = Math.abs(x), az = Math.abs(z);
    if (ax <= 1 && y >= 0 && y <= 2 && az <= 1) return 2;
    const torso = ax <= 5 && y >= -3 && y <= 4 && az <= 3 && !(ax === 5 && az === 3) && !(ax === 5 && y === 4);
    const chest = ax <= 4 && y >= 1 && y <= 4 && z === 4;
    const leg = ax >= 2 && ax <= 4 && y >= -8 && y <= -4 && az <= 1 + (y === -8 ? 1 : 0);
    const head = ax <= 2 && y >= 5 && y <= 7 && z >= -1 && z <= 3;
    const arm = ax >= 6 && ax <= 8 && y >= -4 && y <= 4 && az <= 1;
    const fist = ax >= 6 && ax <= 8 && y >= -7 && y <= -5 && az <= 2;
    return torso || chest || leg || head || arm || fist ? 1 : 0;
  });
}
function brutePalette(boss) {
  return (x, y, z, t, c) => {
    if (t === 2) return boss ? { c: c.setRGB(1, 0.75, 0.15), g: 3 } : { c: c.setRGB(1, 0.12, 0.08), g: 2.8 };
    if (y === 6 && z >= 3 && Math.abs(x) === 1) return { c: c.setRGB(1, 0.2, 0.1), g: 2.6 }; // 눈
    if (z === 4 && (y === 2 || y === 4) && Math.abs(x) <= 3) return boss ? { c: c.setRGB(1, 0.7, 0.15), g: 1.8 } : { c: c.setRGB(1, 0.18, 0.1), g: 1.6 }; // 가슴 줄
    if (Math.abs(x) >= 6 && y === -5) return { c: c.setRGB(1, 0.5, 0.1), g: 1.4 }; // 주먹 띠
    const h = hash(x, y, z);
    if (boss) { const k = 0.42 + h * 0.14; return h > 0.86 ? { c: c.setRGB(0.75, 0.55, 0.15), g: 0.35 } : { c: c.setRGB(k * 1.15, k, k * 0.75), g: 0 }; }
    const k = 0.5 + h * 0.16;
    return h > 0.9 ? { c: c.setRGB(0.7, 0.32, 0.16), g: 0.05 } : { c: c.setRGB(k, k * 1.03, k * 1.1), g: 0.04 };
  };
}

// ───────── 종류별 값 ─────────
export const TYPES = {
  crawler: { name: '크롤러', spec: crawlerSpec, pal: () => crawlerPalette, s: 0.11, hp: 40, speed: 4.4, r: 0.55, h: 0.95, score: 100, fly: false, chipK: 1 },
  spitter: { name: '스피터', spec: spitterSpec, pal: () => spitterPalette, s: 0.115, hp: 70, speed: 3.2, r: 0.7, h: 1.3, score: 150, fly: true, chipK: 1 },
  brute: { name: '브루트', spec: bruteSpec, pal: () => brutePalette(false), s: 0.14, hp: 260, speed: 1.9, r: 1.25, h: 2.4, score: 400, fly: false, chipK: 0.85, regrow: 0.18 },
  golem: { name: '골렘', spec: bruteSpec, pal: () => brutePalette(true), s: 0.2, hp: 1100, speed: 1.7, r: 1.8, h: 3.4, score: 2000, fly: false, chipK: 0.7, regrow: 0.08, boss: true },
};

let uid = 0;
export class Enemy {
  constructor(type, game, gate) {
    this.id = ++uid;
    this.type = type;
    this.T = TYPES[type];
    this.game = game;
    const sp = this.T.spec();
    this.body = new VoxelBody({ ...sp, size: this.T.s, palette: this.T.pal() }, game.scene);
    this.g = this.body.group;
    const s = this.T.s;
    // 발에서 격자 가운데까지 높이(가장 아래 칸 기준)
    this.lift = ((sp.dims[1] - 1) / 2 + 0.5) * s * 0.98;
    this.radius = Math.hypot(sp.dims[0], sp.dims[1], sp.dims[2]) * s * 0.5;
    const G = gate;
    this.pos = new THREE.Vector3(G.x + G.dir[0] * 2.2, 0, G.z + G.dir[1] * 2.2);
    if (this.T.fly) this.pos.y = 2.6;
    this.vel = new THREE.Vector3();
    this.yaw = Math.atan2(G.dir[0], G.dir[1]);
    this.pitch = 0;
    this.squash = 1;
    this.hp = this.T.hp;
    this.state = 'spawn';
    this.st = 0; // 상태 시간
    this.t = Math.random() * 10;
    this.cd = rnd(0.8, 1.8);
    this.lastHit = -9;
    this.flash = 0;
    this.dead = false;
    this.hitThisAttack = false;
    this.stuck = 0;
    this.strafe = Math.random() < 0.5 ? -1 : 1;
    this.fromLocal = new THREE.Vector3(0, 0, -6); // 문 안쪽에서 날아와 조립된다
    this.place();
    this.body.assemble(0, this.fromLocal);
    this.ring = null;
    if (type === 'brute' || type === 'golem') this.makeRing();
  }

  get center() { return _w.set(this.pos.x, this.pos.y + this.lift, this.pos.z); }

  makeRing() {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.15, 0.1).multiplyScalar(2.2), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), m);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.game.scene.add(this.ring);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ring.add(fill);
    this.ringFill = fill;
  }

  place() {
    // 입자 무리라 바닥에서 살짝 떠 있고 천천히 출렁인다
    const hov = this.T.fly ? 0 : this.T.s * 1.4 + Math.sin(this.t * 2.2) * this.T.s * 0.5;
    this.g.position.set(this.pos.x, this.pos.y + this.lift * this.squash + hov, this.pos.z);
    this.g.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.g.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
    this.g.updateMatrixWorld(true);
  }

  // 플레이어 쪽으로 갈 방향(단상 위에 있으면 계단으로 돌아간다)
  targetPoint(out) {
    const P = this.game.player;
    out.set(P.p.x, 0, P.p.z);
    if (this.T.fly) return out;
    const onPlaza = (p) => Math.abs(p.x) < 5 && Math.abs(p.z) < 5;
    const meHigh = this.pos.y > 0.7, heHigh = P.feet > 0.7 && onPlaza(P.p);
    if (heHigh && !meHigh) {
      // 가장 가까운 계단 아래로, 도착하면 위로
      const st = this.game.stairs;
      let best = st[0], bd = 1e9;
      for (const s of st) { const d = Math.hypot(s.bottom[0] - this.pos.x, s.bottom[1] - this.pos.z) + Math.hypot(s.top[0] - P.p.x, s.top[1] - P.p.z) * 0.6; if (d < bd) { bd = d; best = s; } }
      const db = Math.hypot(best.bottom[0] - this.pos.x, best.bottom[1] - this.pos.z);
      const inLane = Math.abs(this.pos.x - best.bottom[0]) < 1.1 && Math.sign(this.pos.z) === Math.sign(best.bottom[1]) && Math.abs(this.pos.z) > 4.5 && Math.abs(this.pos.z) < 9;
      if (db > 1.0 && !inLane) out.set(best.bottom[0], 0, best.bottom[1]);
      else out.set(best.top[0], 0, best.top[1] * 0.7);
    } else if (!heHigh && meHigh) {
      // 단상에서 내려가기: 가까운 계단으로
      const st = this.game.stairs;
      const s = Math.abs(this.pos.z) > 3.2 || Math.abs(this.pos.x) > 1.2 ? null : null;
      if (onPlaza(this.pos)) {
        let best = st[0], bd = 1e9;
        for (const q of st) { const d = Math.hypot(q.top[0] - this.pos.x, q.top[1] - this.pos.z) + Math.hypot(q.bottom[0] - P.p.x, q.bottom[1] - P.p.z) * 0.5; if (d < bd) { bd = d; best = q; } }
        out.set(best.bottom[0], 0, best.bottom[1] * 1.15);
      }
      void s;
    }
    return out;
  }

  // 땅 위 적: 거리 지도를 따라 걷는다(가깝고 같은 높이면 곧장)
  navYaw(toP, dist) {
    const G = this.game, P = G.player;
    if (dist < 2.2 && Math.abs(P.feet - this.pos.y) < 0.5) return Math.atan2(toP.x, toP.z);
    // 덩치 큰 적은 넓은 길 지도. 갈 데가 없으면(플레이어가 좁은 곳에) 보통 지도로
    let d = this.T.r > 1 ? G.navBig.dir(this.pos.x, this.pos.z) : null;
    if (!d || (this.T.r > 1 && G.navBig.distAt(this.pos.x, this.pos.z) > 1e8)) d = G.nav.dir(this.pos.x, this.pos.z);
    if (!d) return Math.atan2(toP.x, toP.z);
    return Math.atan2(d[0], d[1]);
  }

  // 걸을 수 있는 방향 고르기: 원하는 방향 둘레를 훑어 막히지 않은 쪽
  steer(dx, dz, dist) {
    const map = this.game.map;
    const base = Math.atan2(dx, dz);
    const look = Math.min(1.6, dist) + this.T.r;
    let best = base, bs = -1e9;
    for (const off of [0, 0.4, -0.4, 0.85, -0.85, 1.35, -1.35, 2.0, -2.0]) {
      const a = base + off * (off * this.strafe > 0 ? 1 : 1);
      const sx = Math.sin(a), sz = Math.cos(a);
      let ok = 1;
      for (const k of [0.5, 1]) {
        const x = this.pos.x + sx * look * k, z = this.pos.z + sz * look * k;
        const h = map.heightAt(x, z);
        if (!this.T.fly && h > this.pos.y + 0.45) { ok = 0; break; }
        if (this.T.fly && h > this.pos.y - 0.5) { ok = 0; break; }
      }
      const score = ok * 10 - Math.abs(off) * 1.6 + (off * this.strafe > 0 ? 0.25 : 0);
      if (score > bs) { bs = score; best = a; }
    }
    return best;
  }

  update(dt) {
    const G = this.game, P = G.player;
    this.t += dt;
    this.st += dt;
    this.cd -= dt;
    this.flash = Math.max(0, this.flash - dt * 6);
    const U = this.body.U;
    U.uTime.value = this.t;
    U.uFlash.value = this.flash * 0.6;
    U.uHitK.value *= Math.exp(-dt * 7);

    if (this.state === 'spawn') {
      const u = this.st / 1.15;
      this.body.assemble(Math.min(1, u), this.fromLocal);
      this.place();
      if (u >= 1) { this.body.settle(); this.state = this.T.fly ? 'hover' : 'chase'; this.st = 0; }
      return;
    }

    const toP = _v.set(P.p.x - this.pos.x, 0, P.p.z - this.pos.z);
    const dist = toP.length();
    const tgt = this.targetPoint(new THREE.Vector3());
    const tx = tgt.x - this.pos.x, tz = tgt.z - this.pos.z;
    const tdist = Math.hypot(tx, tz);
    const faceYaw = Math.atan2(toP.x, toP.z);
    let want = 0, wantYaw = this.yaw, moveYaw = this.yaw;
    const T = this.T;
    this.squash += (1 - this.squash) * Math.min(1, dt * 10);
    let pitchT = 0;

    if (this.type === 'crawler') {
      // 깡충깡충 뛰듯 다가온다
      if (this.state === 'chase') {
        moveYaw = this.navYaw(toP, dist);
        wantYaw = moveYaw;
        want = T.speed * (0.75 + 0.25 * Math.max(0, Math.sin(this.t * 9)));
        const dy = Math.abs(P.feet - this.pos.y);
        if (dist < 2.6 && this.cd <= 0 && dy < 1.2 && G.los(this.center, P.eye)) { this.state = 'wind'; this.st = 0; G.audio.play(Math.random() < 0.5 ? 'bug0' : 'bug1', { pos: this.center, vol: 0.7, rate: rnd(0.9, 1.2) }); }
      } else if (this.state === 'wind') {
        wantYaw = faceYaw; want = 0;
        this.squash = 1 - 0.25 * Math.min(1, this.st / 0.4);
        pitchT = 0.12;
        this.flash = Math.max(this.flash, 0.45 * (this.st / 0.5));
        if (this.st > 0.5) { this.state = 'lunge'; this.st = 0; this.hitThisAttack = false; this.lungeDir = faceYaw; this.vel.set(Math.sin(faceYaw) * 9.5, 0, Math.cos(faceYaw) * 9.5); this.squash = 1.18; }
      } else if (this.state === 'lunge') {
        wantYaw = this.lungeDir; want = -1; pitchT = -0.25;
        if (!this.hitThisAttack && dist < T.r + 0.45 && Math.abs(P.feet - this.pos.y) < 1.3) { this.hitThisAttack = true; G.hurt(7, this.center); P.v.addScaledVector(toP.normalize(), 4); }
        if (this.st > 0.3) { this.state = 'recover'; this.st = 0; }
      } else if (this.state === 'recover') {
        want = 0; wantYaw = faceYaw;
        if (this.st > 0.6) { this.state = 'chase'; this.cd = rnd(1.5, 2.4); }
      }
    } else if (this.type === 'spitter') {
      // 거리를 두고 옆으로 돌며, 빛을 모았다가 뱉는다
      wantYaw = faceYaw;
      const ideal = 10;
      const radial = dist > ideal + 2 ? 1 : dist < ideal - 3 ? -1 : 0;
      const ang = faceYaw + (radial === 0 ? this.strafe * Math.PI / 2 : radial < 0 ? Math.PI : 0) + (radial !== 0 ? this.strafe * 0.5 : 0);
      moveYaw = this.steer(Math.sin(ang), Math.cos(ang), 3);
      if (Math.random() < dt * 0.25) this.strafe *= -1;
      want = this.state === 'charge' ? T.speed * 0.25 : T.speed;
      if (this.state === 'hover') {
        if (this.cd <= 0 && dist < 26 && G.los(this.center, P.eye)) { this.state = 'charge'; this.st = 0; G.audio.play('charge', { pos: this.center, vol: 0.8, rate: rnd(0.85, 1.05) }); }
      } else if (this.state === 'charge') {
        this.flash = Math.max(this.flash, Math.min(1, this.st / 0.85) * 0.9);
        this.squash = 1 + Math.sin(this.st * 30) * 0.03 * (this.st / 0.85);
        if (this.st > 0.85) {
          this.state = 'hover'; this.cd = rnd(2.0, 3.4);
          const mouth = this.body.mesh.localToWorld(new THREE.Vector3(0, 0, 4.2 * T.s));
          G.spit(mouth);
          G.audio.play('spit', { pos: mouth, vol: 0.9, rate: rnd(0.8, 0.95) });
          this.squash = 0.9;
        }
      }
      // 높이: 바닥 + 2.6m 둘레에서 출렁
      const fl = G.map.floorAt(this.pos.x, this.pos.z, T.r, 9);
      const hy = fl + 2.5 + Math.sin(this.t * 1.7) * 0.35;
      this.pos.y += (hy - this.pos.y) * Math.min(1, dt * 2.2);
      pitchT = clamp((P.eye.y - this.center.y) / Math.max(dist, 1), -0.6, 0.6) * -1;
    } else {
      // 브루트·골렘: 묵직하게 걷다가 들어 올려 내려찍기
      const reach = this.type === 'golem' ? 4.6 : 3.4;
      if (this.state === 'chase') {
        moveYaw = this.navYaw(toP, dist); wantYaw = moveYaw;
        want = T.speed * (0.7 + 0.3 * Math.abs(Math.sin(this.t * 2.6)));
        if (dist < reach && this.cd <= 0 && Math.abs(P.feet - this.pos.y) < 1.3) {
          this.state = 'raise'; this.st = 0;
          G.audio.play('roar', { pos: this.center, vol: 1, rate: this.type === 'golem' ? 0.7 : rnd(0.85, 1) });
          const f = this.type === 'golem' ? 1.6 : 1.1;
          this.slamAt = new THREE.Vector3(this.pos.x + Math.sin(faceYaw) * f, this.pos.y + 0.03, this.pos.z + Math.cos(faceYaw) * f);
          this.ring.visible = true;
        }
      } else if (this.state === 'raise') {
        wantYaw = faceYaw; want = 0;
        const u = Math.min(1, this.st / 0.8);
        pitchT = -0.28 * u;
        this.squash = 1 + 0.06 * u;
        const R = reach + 0.3;
        this.ring.position.copy(this.slamAt);
        this.ring.scale.setScalar(R * (0.4 + 0.6 * u));
        this.ring.material.opacity = 0.5 + 0.5 * u;
        this.ringFill.material.opacity = 0.12 + 0.18 * u;
        if (this.st > 0.8) { this.state = 'slam'; this.st = 0; this.slam(reach + 0.3); }
      } else if (this.state === 'slam') {
        want = 0; pitchT = 0.38; this.squash = 0.86;
        this.ring.material.opacity *= 0.85; this.ringFill.material.opacity *= 0.8;
        if (this.st > 0.25) { this.state = 'recover'; this.st = 0; }
      } else if (this.state === 'recover') {
        want = 0; wantYaw = faceYaw; pitchT = 0.12 * (1 - this.st / 0.8);
        this.ring.material.opacity *= 0.85; this.ringFill.material.opacity *= 0.8;
        if (this.st > 0.8) { this.state = 'chase'; this.cd = rnd(1.4, 2.4); this.ring.visible = false; }
      }
      // 다시 붙기
      if (T.regrow && this.t - this.lastHit > 2.2 && Math.random() < dt / T.regrow) this.regrowOne();
    }

    // 회전
    let dy = wantYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const turn = this.type === 'crawler' ? 9 : this.type === 'spitter' ? 5 : 3;
    this.yaw += dy * Math.min(1, dt * turn);
    this.pitch += (pitchT - this.pitch) * Math.min(1, dt * (this.state === 'slam' ? 24 : 8));

    // 이동
    if (want >= 0) {
      const tvx = Math.sin(moveYaw) * want, tvz = Math.cos(moveYaw) * want;
      const k = Math.min(1, dt * (T.fly ? 2.5 : 7));
      this.vel.x += (tvx - this.vel.x) * k;
      this.vel.z += (tvz - this.vel.z) * k;
    }
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // 서로 밀어내기
    for (const o of G.enemies) {
      if (o === this || o.dead || o.state === 'spawn') continue;
      const ddx = this.pos.x - o.pos.x, ddz = this.pos.z - o.pos.z;
      if (Math.abs(this.pos.y - o.pos.y) > 1.6) continue;
      const rr = T.r + o.T.r, d2 = ddx * ddx + ddz * ddz;
      if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2), push = (rr - d) * 0.5; this.pos.x += (ddx / d) * push; this.pos.z += (ddz / d) * push; }
    }
    // 플레이어와 겹치지 않게
    {
      const ddx = this.pos.x - P.p.x, ddz = this.pos.z - P.p.z, rr = T.r + 0.35;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < rr * rr && d2 > 1e-6 && Math.abs(P.feet - this.pos.y) < T.h) { const d = Math.sqrt(d2); this.pos.x += (ddx / d) * (rr - d); this.pos.z += (ddz / d) * (rr - d); }
    }
    // 벽
    const feet = T.fly ? this.pos.y - 0.6 : this.pos.y;
    G.map.pushOut(this.pos, T.r * 0.85, feet, T.fly ? 1.2 : T.h, 0.45);
    if (!T.fly) {
      const fl = G.map.floorAt(this.pos.x, this.pos.z, T.r * 0.6, this.pos.y, 0.45);
      if (fl > this.pos.y) this.pos.y = Math.min(fl, this.pos.y + dt * 6);
      else this.pos.y = Math.max(fl, this.pos.y - dt * 7);
    }
    // 끼임 감지: 가려는데 못 가면 옆으로 도는 방향을 바꾼다
    const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz);
    if (want > 0.5 && moved < want * dt * 0.25) { this.stuck += dt; if (this.stuck > 0.6) { this.strafe *= -1; this.stuck = 0; } } else this.stuck = Math.max(0, this.stuck - dt);

    // 걷는 출렁임
    if (this.type === 'crawler' && this.state === 'chase') this.squash = 1 + Math.sin(this.t * 18) * 0.06;
    if ((this.type === 'brute' || this.type === 'golem') && this.state === 'chase') {
      this.squash = 1 - Math.abs(Math.sin(this.t * 2.6)) * 0.04;
      const ph = Math.sin(this.t * 2.6);
      if (this.lastPh !== undefined && Math.sign(ph) !== Math.sign(this.lastPh)) {
        G.audio.play('step' + ((Math.random() * 3) | 0), { pos: this.pos, vol: this.type === 'golem' ? 1 : 0.7, rate: this.type === 'golem' ? 0.45 : 0.6 });
        if (this.type === 'golem') G.shake(0.05 / Math.max(1, dist * 0.2));
      }
      this.lastPh = ph;
    }
    this.place();
  }

  slam(R) {
    const G = this.game, P = this.game.player;
    const d = Math.hypot(P.p.x - this.slamAt.x, P.p.z - this.slamAt.z);
    G.audio.play('slam', { pos: this.slamAt, vol: 1.1, rate: this.type === 'golem' ? 0.75 : 1 });
    G.shake(clamp(0.5 - d * 0.03, 0.08, 0.5) * (this.type === 'golem' ? 1.4 : 1));
    G.shockwave(this.slamAt, R, this.type === 'golem' ? 0xffb020 : 0xff3020);
    // 땅에서 튀는 파편
    const col = new THREE.Color(0.35, 0.36, 0.42);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * R * 0.8;
      G.debris.spawn(new THREE.Vector3(this.slamAt.x + Math.cos(a) * r, this.slamAt.y + 0.1, this.slamAt.z + Math.sin(a) * r), new THREE.Vector3(Math.cos(a) * rnd(1, 3), rnd(3, 6.5), Math.sin(a) * rnd(1, 3)), col, rnd(0.05, 0.11), 0, 2.5);
    }
    if (d < R && P.feet - G.map.floorAt(P.p.x, P.p.z, 0.3, P.feet + 0.1) < 0.25) {
      G.hurt(this.type === 'golem' ? 34 : 25, this.slamAt);
      const away = new THREE.Vector3(P.p.x - this.slamAt.x, 0, P.p.z - this.slamAt.z).normalize();
      P.v.addScaledVector(away, 6);
      P.vy = 3.2; P.grounded = false;
    }
  }

  regrowOne() {
    const b = this.body;
    // 원래 있던 칸 중 지금 비어 있고 옆에 큐브가 있는 칸 하나
    for (let tries = 0; tries < 30; tries++) {
      const c = (Math.random() * b.cells.length) | 0;
      if (b.cells[c] || b.spec0[c] !== 1) continue;
      const [i, j, k] = b.ijk(c);
      let nb = false;
      for (const [a, bb, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const I = i + a, J = j + bb, K = k + e;
        if (I < 0 || J < 0 || K < 0 || I >= b.nx || J >= b.ny || K >= b.nz) continue;
        if (b.cells[b.idx(I, J, K)]) { nb = true; break; }
      }
      if (!nb) continue;
      b.regrow(c);
      return true;
    }
    return false;
  }

  // 총알에 맞음. power: 무기 세기. 돌려준 값: 'core' | 'shell' | 'kill'
  hit(h, dir, W) {
    if (this.dead || this.state === 'spawn') return null;
    const G = this.game;
    this.lastHit = this.t;
    // 맞은 자리 둘레 입자가 순간 흩어졌다 돌아온다
    this.body.U.uHitP.value.copy(this.body.mesh.worldToLocal(h.p.clone()));
    this.body.U.uHitK.value = this.T.s * (h.core ? 1.2 : 2.2);
    const kb = dir.clone().multiplyScalar(W.push / (this.type === 'golem' ? 6 : this.type === 'brute' ? 3 : 1));
    this.vel.add(new THREE.Vector3(kb.x, 0, kb.z));
    const base = new THREE.Vector3(dir.x, 0, dir.z).multiplyScalar(1.2);
    if (h.core) {
      this.hp -= W.core;
      this.flash = 1;
      // 코어는 맞을수록 작아지고 불꽃이 튄다(칸은 죽을 때까지 남겨 둬서 다음 총알도 코어에 맞는다)
      this.body.setCoreScale(0.55 + 0.45 * Math.max(0, this.hp) / this.T.hp);
      const cc = new THREE.Color(1, 0.6, 0.25);
      for (let i = 0; i < 5; i++) G.debris.spawn(h.p.clone(), h.n.clone().multiplyScalar(rnd(2, 4)).add(new THREE.Vector3(rnd(-1.5, 1.5), rnd(0.5, 3), rnd(-1.5, 1.5))), cc, this.body.cube * 0.6, 4, 0.5);
      G.audio.play('coreHit', { pos: h.p, vol: 0.7, rate: rnd(1.3, 1.6) });
      if (this.hp <= 0) { this.die(dir); return 'kill'; }
      return 'core';
    }
    const n = this.body.chip(h.c, W.chip * this.T.chipK, h.n, G.debris, base, W.power);
    const loose = this.body.dropLoose(G.debris, new THREE.Vector3(dir.x, 0, dir.z));
    if (loose > 6) G.audio.play(Math.random() < 0.5 ? 'crumble0' : 'crumble1', { pos: h.p, vol: Math.min(1, 0.4 + loose / 40), rate: rnd(0.9, 1.1) });
    G.chipSound(h.p);
    this.flash = Math.max(this.flash, 0.25);
    void n;
    return 'shell';
  }

  die(dir) {
    const G = this.game;
    this.dead = true;
    const c = this.center.clone();
    this.body.mesh.updateWorldMatrix(true, false);
    this.body.collapse(G.debris, new THREE.Vector3(dir.x * 1.2, 0, dir.z * 1.2).add(this.vel.clone().multiplyScalar(0.4)));
    this.body.dispose(G.scene);
    if (this.ring) { G.scene.remove(this.ring); this.ring.geometry.dispose(); }
    G.onKill(this, c);
  }

  dispose() {
    if (!this.dead) this.body.dispose(this.game.scene);
    if (this.ring) this.game.scene.remove(this.ring);
  }
}

// ───────── 스피터가 뱉는 큐브 덩어리 ─────────
// 천천히 날아오고(살짝 따라옴) 총으로 쏘아 떨어뜨릴 수 있다.
export class Spit {
  constructor(game, from, to) {
    this.game = game;
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a0820, emissive: new THREE.Color(1, 0.15, 0.75), emissiveIntensity: 2.4, roughness: 0.4 });
    this.cubes = [];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(Spit.geo || (Spit.geo = new THREE.BoxGeometry(0.11, 0.11, 0.11)), mat);
      m.position.set(rnd(-0.09, 0.09), rnd(-0.09, 0.09), rnd(-0.09, 0.09));
      g.add(m);
      this.cubes.push(m);
    }
    this.mat = mat;
    g.position.copy(from);
    game.scene.add(g);
    this.g = g;
    this.pos = g.position;
    this.vel = to.clone().sub(from).normalize().multiplyScalar(10);
    this.t = 0;
    this.dead = false;
    this.r = 0.32;
  }
  update(dt) {
    const G = this.game, P = G.player;
    this.t += dt;
    // 약하게 따라가기(처음 0.6초만)
    if (this.t < 0.6) {
      const want = P.eye.clone().add(new THREE.Vector3(0, -0.3, 0)).sub(this.pos).normalize().multiplyScalar(10);
      this.vel.lerp(want, Math.min(1, dt * 1.2));
    }
    this.pos.addScaledVector(this.vel, dt);
    this.g.rotation.x += dt * 7; this.g.rotation.y += dt * 5;
    this.cubes.forEach((m, i) => m.scale.setScalar(0.85 + 0.3 * Math.sin(this.t * 20 + i)));
    // 맞았나
    const pc = P.eye.clone().add(new THREE.Vector3(0, -0.45, 0));
    if (this.pos.distanceTo(pc) < 0.62) { G.hurt(10, this.pos); this.burst(false); return; }
    const fl = G.map.heightAt(this.pos.x, this.pos.z);
    if (this.pos.y < fl + 0.05 || this.t > 5) this.burst(false);
  }
  burst(shot) {
    if (this.dead) return;
    this.dead = true;
    const G = this.game;
    const col = new THREE.Color(1, 0.2, 0.8);
    for (let i = 0; i < 10; i++) G.debris.spawn(this.pos.clone(), new THREE.Vector3(rnd(-3, 3), rnd(0, 4), rnd(-3, 3)).add(this.vel.clone().multiplyScalar(shot ? -0.1 : 0.15)), col, 0.09, 2.2, 1.5);
    G.audio.play(shot ? 'zap' : 'chip2', { pos: this.pos, vol: 0.7, rate: shot ? 1.4 : 0.8 });
    G.scene.remove(this.g);
    this.mat.dispose();
  }
}
