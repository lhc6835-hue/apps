// 플레이어 CORE: 떠다니는 다면체. 이동, 점프, 대시, 3단 공격.
import { clamp, approach, damp, dampAngle, lerp, TAU, rand, sign, ease, angDiff, sectorCircle, len, rgba } from './math.js';
import { glow } from './render.js';
import { TS } from './world.js';

// ---- 다면체 모양 ----
function octa() {
  const v = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const f = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
  return { v, f };
}
function bipyramid(n) {
  const v = [[0, -1.25, 0], [0, 1.25, 0]];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; v.push([Math.cos(a), 0, Math.sin(a)]); }
  const f = [];
  for (let i = 0; i < n; i++) {
    const a = 2 + i, b = 2 + ((i + 1) % n);
    f.push([0, b, a]); f.push([1, a, b]);
  }
  return { v, f };
}
function icosa() {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const l = Math.hypot(1, t);
  v = v.map((p) => p.map((c) => c / l));
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return { v, f };
}
const SHAPES = { octa: octa(), hex: bipyramid(6), icosa: icosa() };
const LIGHT = (() => { const l = [-0.45, -0.75, 0.55]; const m = Math.hypot(...l); return l.map((c) => c / m); })();

const HITS = [
  { wind: 0.045, act: 0.075, rec: 0.16, dmg: 1, range: 31, half: 1.2, from: -1 },
  { wind: 0.045, act: 0.075, rec: 0.16, dmg: 1, range: 31, half: 1.2, from: 1 },
  { wind: 0.1, act: 0.09, rec: 0.27, dmg: 2, range: 37, half: 1.35, from: 0, finisher: true },
];

export class Player {
  constructor(game, x, y) {
    this.game = game;
    this.x = x; this.y = y;
    this.hw = 5.5; this.hh = 7;
    this.vx = 0; this.vy = 0;
    this.facing = 1;
    this.grounded = false; this.coyote = 0; this.jumpBuf = 0; this.jumpHeld = false;
    this.airDashes = 1; this.dashT = 0; this.dashCd = 0; this.dashDir = [1, 0]; this.dashHit = new Set();
    this.phase = false; this.dropThrough = false; this.dropT = 0;
    this.atk = null; this.atkQueued = false; this.comboIdx = 0; this.comboTimer = 0;
    this.slashes = [];
    this.iframes = 0; this.hurtT = 0;
    this.dead = false; this.frozen = false; this.hidden = false;
    this.energy = game.stats.maxEnergy;
    this.lastSafe = { x, y };
    this.revived = false;
    // 보이는 것
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.sqx = 1; this.sqy = 1;
    this.bob = 0;
    this.glowK = 0;
    this.ghosts = [];
    this.trail = [];
    this.shards = [];
    this.orbitA = 0;
    this.landT = 0;
    this.airTime = 0;
    this.fallSpeed = 0;
    this.syncShards();
  }

  get stats() { return this.game.stats; }

  syncShards() {
    const n = this.stats.shards;
    while (this.shards.length < n) this.shards.push({ x: this.x, y: this.y, z: 0, s: 1 });
    while (this.shards.length > n) this.shards.pop();
  }

  // 조준 방향 (단위 벡터)
  aimDir() {
    const g = this.game, inp = g.input;
    if (inp.lastDevice === 'mouse') {
      const w = g.screenToWorld(inp.mouse.x, inp.mouse.y);
      const dx = w.x - this.x, dy = w.y - this.y, d = len(dx, dy);
      if (d > 4) return [dx / d, dy / d];
    }
    if (inp.lastDevice === 'pad' && inp.aimStick) {
      const d = len(inp.aimStick.x, inp.aimStick.y);
      return [inp.aimStick.x / d, inp.aimStick.y / d];
    }
    if (inp.lastDevice === 'touch') {
      const s = inp.stickVec;
      if (s && len(s.x, s.y) > 0.55) {
        // 터치는 8방향으로 맞춘다
        const a = Math.round(Math.atan2(s.y, s.x) / (Math.PI / 4)) * (Math.PI / 4);
        return [Math.cos(a), Math.sin(a)];
      }
      const t = g.nearestTarget(this.x, this.y, 95);
      if (t) {
        const dx = t.x - this.x, dy = t.y - this.y, d = len(dx, dy) || 1;
        return [dx / d, dy / d];
      }
      return [this.facing, 0];
    }
    // 키보드/패드 방향키: 위, 아래(공중 또는 누르고 있을 때), 아니면 앞
    if (inp.moveY < -0.5) return [0, -1];
    if (inp.moveY > 0.5) return [0, 1];
    return [this.facing, 0];
  }

  hurt(dmg, fromX, fromY, opt = {}) {
    if (this.dead || this.iframes > 0 || this.frozen) return false;
    const g = this.game;
    if (g.debug && g.debug.god) return false;
    this.energy -= dmg;
    this.iframes = 1.1;
    this.hurtT = 0.22;
    const dir = sign(this.x - fromX) || -this.facing;
    this.vx = dir * 170; this.vy = -170;
    this.dashT = 0; this.atk = null; this.phase = false;
    g.hitstop(0.1);
    g.fx.shake(0.45, [dir, -0.4]);
    g.fx.flashScreen(0.35, '#ff6b5a');
    g.fx.sparks(this.x, this.y, 12, Math.atan2(-0.5, dir), 1.2, 220, '#ff8a75');
    g.fx.ring(this.x, this.y, 4, 26, '#ff8a75', 0.3, 2);
    g.audio.play('hurt');
    g.audio.duck(0.4, 0.6);
    if (this.energy <= 0) {
      if (this.stats.revive && !this.revived) {
        this.revived = true;
        this.energy = 2;
        g.fx.flashScreen(0.8, '#bff7f0');
        g.fx.ring(this.x, this.y, 6, 60, '#bff7f0', 0.6, 3);
        g.showToast('재구성 — 형태가 한 번 더 버텼다');
        g.audio.play('checkpoint', { rate: 0.8 });
      } else {
        this.energy = 0;
        this.die();
      }
    }
    if (opt.hazard && !this.dead) g.hazardRespawn();
    return true;
  }

  die() {
    if (this.dead) return;
    const g = this.game;
    this.dead = true;
    this.hidden = true;
    g.fx.shatter(this.hullPoly(), this.x, this.y, 0, -0.3, { cuts: 9, fill: '#7fe9dc', edge: '#ffffff', glow: '#46e0d0', power: 1.1, flashR: 50 });
    g.fx.flashScreen(0.6, '#ffffff');
    g.fx.shake(0.7);
    g.audio.play('bigshatter');
    g.onPlayerDeath();
  }

  hullPoly() {
    const r = 8;
    const pts = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + this.yaw; pts.push([this.x + Math.cos(a) * r, this.y + Math.sin(a) * r * 1.1]); }
    return pts;
  }

  update(dt) {
    const g = this.game, inp = g.input, st = this.stats, world = g.world;
    this.t = (this.t || 0) + dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.coyote = Math.max(0, this.coyote - dt);
    this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    this.landT = Math.max(0, this.landT - dt);
    if (this.dead) { this.updateVisual(dt); return; }

    const control = !this.frozen && this.hurtT <= 0;
    const mx = control ? inp.moveX : 0;

    // ---- 입력 ----
    this.captureInput();
    if (!control) { this.jumpBuf = 0; this.dashBuf = 0; }
    this.dashBuf = Math.max(0, (this.dashBuf || 0) - dt);
    const wantDash = this.dashBuf > 0;

    // 대시
    if (wantDash && this.dashCd <= 0 && this.dashT <= 0 && (this.grounded || this.airDashes > 0)) { this.dashBuf = 0; this.startDash(mx, inp.moveY); }

    // 공격 진행
    this.updateAttack(dt);

    // 아래 + 점프 = 발판 아래로 내려가기
    this.dropT = Math.max(0, this.dropT - dt);
    if (control && this.jumpBuf > 0 && inp.moveY > 0.5 && this.grounded && world.onOneWay(this)) {
      this.jumpBuf = 0; this.dropT = 0.22; this.grounded = false; this.vy = 40;
    }
    this.dropThrough = this.dropT > 0;

    if (this.dashT > 0) {
      this.dashT -= dt;
      const sp = st.dashSpeed;
      this.vx = this.dashDir[0] * sp;
      this.vy = this.dashDir[1] * sp;
      this.phase = g.save.abilities.includes('phase');
      // 잔상
      this.ghostTimer = (this.ghostTimer || 0) - dt;
      if (this.ghostTimer <= 0) { this.ghostTimer = 0.018; this.ghosts.push({ x: this.x, y: this.y, a: 0.55, yaw: this.yaw }); }
      // 대시 피해 (기동 3단계)
      if (st.dashDamage) {
        for (const t of g.targets()) {
          if (this.dashHit.has(t)) continue;
          if (t.overlapsCircle && t.overlapsCircle(this.x, this.y, 9)) {
            this.dashHit.add(t);
            t.takeHit(1, this.dashDir[0], this.dashDir[1], this.x, this.y, 'dash');
            g.fx.sparks(this.x, this.y, 6, Math.atan2(this.dashDir[1], this.dashDir[0]), 0.6, 200, '#bff7f0');
          }
        }
      }
      if (this.dashT <= 0) this.endDash();
    } else {
      // ---- 좌우 이동: 가속과 감속 ----
      const atkSlow = this.atk ? (this.grounded ? 0.35 : 0.75) : 1;
      const maxV = st.runSpeed * atkSlow;
      const target = mx * maxV;
      const accel = this.grounded ? 1500 : 1050;
      const decel = this.grounded ? 1700 : 650;
      if (Math.abs(target) > 1) {
        const turning = sign(target) !== sign(this.vx) && Math.abs(this.vx) > 10;
        this.vx = approach(this.vx, target, (turning ? accel * 1.6 : accel) * dt);
      } else this.vx = approach(this.vx, 0, decel * dt);
      if (Math.abs(this.vx) > maxV && this.hurtT <= 0) this.vx = approach(this.vx, sign(this.vx) * maxV, 900 * dt);
      if (mx && !this.atk) this.facing = sign(mx);

      // ---- 점프 ----
      if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0) && !(inp.moveY > 0.5 && world.onOneWay(this))) {
        this.vy = -st.jumpV;
        this.grounded = false; this.coyote = 0; this.jumpBuf = 0;
        this.jumpHeld = true;
        this.sqx = 0.78; this.sqy = 1.25;
        g.fx.ring(this.x, this.y + this.hh, 2, 12, '#bff7f0', 0.22, 1);
        g.audio.play('dash', { vol: 0.35, rate: 1.6, lowpass: 2600 });
      }
      if (!inp.held.jump || this.frozen) this.jumpHeld = false;
      // ---- 중력: 꼭대기에서 잠시 떠 있는 느낌 ----
      let grav = st.gravity;
      if (this.vy < 0 && !this.jumpHeld) grav *= 2.4; // 짧게 누르면 낮게
      if (Math.abs(this.vy) < 55 && this.jumpHeld) grav *= 0.45;
      if (this.atk && !this.grounded && this.atk.phase !== 'rec') grav *= 0.5; // 공중 공격 중 살짝 체공
      this.vy = Math.min(this.vy + grav * dt, st.fallMax);
    }

    // ---- 이동과 충돌 ----
    const wasGround = this.grounded;
    const preVy = this.vy;
    const res = world.moveBody(this, dt);
    if (this.phase && this.dashT <= 0) {
      // 장막 안에서 대시가 끝나면 빠져나올 때까지 민다
      if (world._overlapSolid({ x: this.x, y: this.y, hw: this.hw, hh: this.hh, phase: false })) {
        this.x += this.dashDir[0] * 160 * dt; this.y += this.dashDir[1] * 160 * dt;
      } else this.phase = false;
    }
    this.grounded = res.ground || (this.vy >= 0 && world.groundBelow(this));
    if (this.grounded) {
      if (!wasGround) this.onLand(preVy);
      this.coyote = 0.1;
      this.airDashes = st.airDashes;
      this.airTime = 0;
      // 안전한 땅이면 기억
      if (!world.touchesSpike({ x: this.x, y: this.y + 4, hw: this.hw + 10, hh: this.hh })) {
        const tl = world.tile(Math.floor((this.x - this.hw) / TS), Math.floor((this.y + this.hh + 2) / TS));
        const tr = world.tile(Math.floor((this.x + this.hw) / TS), Math.floor((this.y + this.hh + 2) / TS));
        if (tl === 1 && tr === 1) { this.lastSafe.x = this.x; this.lastSafe.y = this.y; }
      }
    } else this.airTime += dt;
    if (res.ceil && this.vy < 0) this.vy = 0;

    // ---- 위험물 ----
    if (world.touchesSpike(this)) this.hurt(1, this.x - this.facing, this.y, { hazard: true });

    this.updateVisual(dt);
  }

  // 히트스톱 중에도 눌림을 놓치지 않도록 버퍼에 담는다
  captureInput() {
    const inp = this.game.input;
    if (this.frozen || this.dead) return;
    if (inp.pressed.jump) this.jumpBuf = 0.13;
    if (inp.pressed.attack) this.atkQueued = true;
    if (inp.pressed.dash) this.dashBuf = 0.1;
  }

  startDash(mx, my) {
    const g = this.game;
    let dx = mx, dy = my;
    if (Math.abs(dx) < 0.3) dx = 0; else dx = sign(dx);
    if (Math.abs(dy) < 0.5) dy = 0; else dy = sign(dy);
    // 마우스로 움직임 키 없이 대시하면 앞으로
    if (!dx && !dy) dx = this.facing;
    if (this.grounded && dy > 0) dy = 0;
    const d = len(dx, dy);
    this.dashDir = [dx / d, dy / d];
    if (dx) this.facing = sign(dx);
    this.dashT = this.stats.dashTime;
    this.dashCd = this.stats.dashCooldown;
    if (!this.grounded) this.airDashes--;
    this.atk = null; this.atkQueued = false;
    this.dashHit.clear();
    this.iframes = Math.max(this.iframes, this.stats.dashTime + 0.04);
    this.sqx = 1.35; this.sqy = 0.7;
    g.fx.ring(this.x, this.y, 3, 18, '#bff7f0', 0.25, 1.5);
    g.fx.sparks(this.x, this.y, 8, Math.atan2(-this.dashDir[1], -this.dashDir[0]), 0.5, 180, '#7fe9dc');
    g.audio.play('dash', { vol: 0.9 });
  }
  endDash() {
    // 대시 끝은 부드럽게 이어 달리기로
    this.dashT = 0;
    this.vx = this.dashDir[0] * this.stats.runSpeed * 0.9;
    this.vy = this.dashDir[1] < -0.1 ? -110 : this.dashDir[1] * 60;
    this.sqx = 0.9; this.sqy = 1.1;
  }

  onLand(vy) {
    const g = this.game;
    const k = clamp(vy / 420, 0, 1);
    if (k > 0.25) {
      this.sqx = 1 + 0.35 * k; this.sqy = 1 - 0.3 * k;
      g.fx.ring(this.x, this.y + this.hh, 2, 10 + 10 * k, '#bff7f0', 0.25, 1);
      for (let i = 0; i < 3 + k * 5; i++) g.fx.mote(this.x + rand(-6, 6), this.y + this.hh, '#9ff5ea', { vx: rand(-60, 60), vy: rand(-40, -10), life: 0.35 });
      g.audio.play('land', { vol: 0.5 + k * 0.6 });
    }
    this.landT = 0.15;
  }

  // ---- 공격 ----
  updateAttack(dt) {
    const g = this.game;
    if (!this.atk && this.atkQueued && this.dashT <= 0 && this.hurtT <= 0) {
      this.atkQueued = false;
      if (this.comboTimer <= 0) this.comboIdx = 0;
      this.beginHit(this.comboIdx);
    }
    if (!this.atk) return;
    const a = this.atk;
    a.t += dt;
    const H = a.def;
    if (a.phase === 'wind' && a.t >= H.wind) { a.phase = 'act'; a.t = 0; this.onActiveStart(); }
    if (a.phase === 'act') {
      this.doHitTest();
      if (a.t >= H.act) { a.phase = 'rec'; a.t = 0; }
    }
    if (a.phase === 'rec') {
      // 다음 타 예약이 있으면 후딜 일부를 끊고 이어 친다
      if (this.atkQueued && a.t > H.rec * 0.25 && a.idx < 2) {
        this.atkQueued = false;
        this.beginHit(a.idx + 1);
        return;
      }
      if (a.t >= H.rec) {
        this.atk = null;
        this.comboIdx = a.idx < 2 ? a.idx + 1 : 0;
        this.comboTimer = a.idx < 2 ? 0.22 : 0;
      }
    }
  }

  beginHit(idx) {
    const g = this.game;
    const def = HITS[idx];
    const d = this.aimDir();
    if (Math.abs(d[0]) > 0.2) this.facing = sign(d[0]);
    this.atk = { idx, def, phase: 'wind', t: 0, dir: d, ang: Math.atan2(d[1], d[0]), hits: new Set(), pogo: false };
    this.glowK = 0.6;
    // 준비 동작: 살짝 뒤로 당긴다
    if (this.grounded) this.vx -= d[0] * 25;
  }

  onActiveStart() {
    const g = this.game, a = this.atk, st = this.stats;
    const range = a.def.range * st.rangeMul;
    // 앞으로 내딛는 움직임
    if (this.grounded && Math.abs(a.dir[1]) < 0.7) this.vx += a.dir[0] * (a.def.finisher ? 150 : 90);
    this.glowK = 1;
    g.audio.play(a.def.finisher ? 'swing3' : (a.idx === 0 ? 'swing1' : 'swing2'), { vol: 1 });
    this.slashes.push({ x: 0, y: 0, ang: a.ang, half: a.def.half, range, from: a.def.from, t: 0, dur: a.def.act + 0.09, finisher: !!a.def.finisher, follow: true });
    if (a.def.finisher) {
      g.fx.ring(this.x + a.dir[0] * 10, this.y + a.dir[1] * 10, 6, range * 0.9, '#d6fff9', 0.25, 1.5);
      if (st.finisherWave) g.spawnWave(this.x, this.y, a.dir[0], a.dir[1]);
    }
  }

  doHitTest() {
    const g = this.game, a = this.atk, st = this.stats;
    const range = a.def.range * st.rangeMul;
    const half = a.def.half;
    const ox = this.x, oy = this.y;
    let any = false, killedAny = false;
    for (const t of g.targets()) {
      if (a.hits.has(t)) continue;
      if (!t.hurtTest(ox, oy, a.ang, half, range)) continue;
      a.hits.add(t);
      const dmg = a.def.dmg * st.dmgMul;
      const ip = t.impactPoint ? t.impactPoint(ox, oy) : [t.x, t.y];
      const r = t.takeHit(dmg, a.dir[0], a.dir[1], ip[0], ip[1], 'slash', a.def.finisher);
      any = true;
      if (r === 'kill') killedAny = true;
      if (r !== 'deflect' && a.dir[1] > 0.6 && !this.grounded) a.pogo = true;
      if (r === 'deflect') { this.vx -= a.dir[0] * 160; a.pogo = a.dir[1] > 0.6 && !this.grounded; }
    }
    // 부서지는 벽
    const px = ox + a.dir[0] * range * 0.7, py = oy + a.dir[1] * range * 0.7;
    const c = g.world.crackAt(px, py, 6);
    if (c && !a.hits.has(c)) {
      a.hits.add(c);
      g.hitCrack(c, a.dir, px, py);
      any = true;
      if (a.dir[1] > 0.6 && !this.grounded) a.pogo = true;
    }
    // 가시를 아래로 치면 튕겨 오른다
    if (!any && a.dir[1] > 0.6 && !this.grounded && !a.hits.has('spike')) {
      const sx = ox, sy = oy + range * 0.8;
      if (g.world.tile(Math.floor(sx / TS), Math.floor(sy / TS)) === 3) {
        a.hits.add('spike'); a.pogo = true;
        g.fx.sparks(sx, sy, 6, -Math.PI / 2, 0.8, 160, '#9af7ec');
        g.audio.play('deflect', { vol: 0.6, rate: 1.3 });
      }
    }
    if (a.pogo && !a.pogoDone) {
      a.pogoDone = true;
      this.vy = -this.stats.jumpV * 0.82;
      this.airDashes = this.stats.airDashes;
      this.dashCd = 0;
      this.jumpHeld = true;
    }
    if (any && this.grounded && Math.abs(a.dir[1]) < 0.7 && !killedAny) this.vx -= a.dir[0] * 40;
  }

  // ---- 보이는 것 ----
  updateVisual(dt) {
    const g = this.game;
    const spd = Math.abs(this.vx);
    this.yaw += dt * (0.9 + spd * 0.012 + (this.dashT > 0 ? 9 : 0)) * (this.facing || 1);
    this.roll = damp(this.roll, clamp(-this.vx / 300, -0.45, 0.45), 10, dt);
    this.pitch = damp(this.pitch, clamp(this.vy / 600, -0.35, 0.35) + (this.atk ? this.atk.dir[1] * 0.3 : 0), 10, dt);
    this.sqx = damp(this.sqx, 1, 14, dt);
    this.sqy = damp(this.sqy, 1, 14, dt);
    this.bob = Math.sin((this.t || 0) * 2.6) * (this.grounded ? 1.4 : 0.6);
    this.glowK = damp(this.glowK, this.dashT > 0 ? 0.8 : 0, 6, dt);
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      this.ghosts[i].a -= dt * 3.2;
      if (this.ghosts[i].a <= 0) this.ghosts.splice(i, 1);
    }
    // 빛 꼬리 (기동 성장)
    if (this.stats.trail && !this.hidden) {
      this.trail.push({ x: this.x, y: this.y + this.bob - 2, a: 1 });
      if (this.trail.length > 14) this.trail.shift();
    } else this.trail.length = 0;
    for (const p of this.trail) p.a -= dt * 3;
    // 슬래시 수명
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.t += dt;
      if (s.t >= s.dur) this.slashes.splice(i, 1);
    }
    // 궤도 파편
    this.syncShards();
    this.orbitA += dt * (2.2 + (this.atk ? 4 : 0));
    const n = this.shards.length;
    const cy = this.y + this.bob - 2;
    const sl = this.slashes.find((s) => s.follow && s.t < s.dur - 0.09);
    for (let i = 0; i < n; i++) {
      const sh = this.shards[i];
      let tx, ty, tz, rate = 16;
      if (sl) {
        // 휘두르는 호의 앞쪽을 따라 날아간다
        const k = ease.outCubic(clamp(sl.t / (sl.dur - 0.09), 0, 1));
        const lead = sl.from === 0 ? 0 : sl.from;
        const a0 = sl.ang + (lead ? lead * sl.half : 0);
        const a1 = sl.ang - (lead ? lead * sl.half : 0);
        const spread = (i / Math.max(1, n - 1) - 0.5) * (sl.finisher ? 0.9 : 0.5);
        let a, r;
        if (sl.from === 0) { a = sl.ang + spread * 1.6; r = lerp(8, sl.range * 0.95, k); }
        else { a = lerp(a0, a1, clamp(k - Math.abs(spread) * 0.3, 0, 1)) + spread * 0.25; r = sl.range * 0.82; }
        tx = this.x + Math.cos(a) * r; ty = cy + Math.sin(a) * r; tz = 1;
        rate = 40;
      } else {
        const a = this.orbitA + (i / n) * TAU;
        const R = 14 + n * 0.7;
        const ex = Math.cos(a) * R, ez = Math.sin(a);
        const ey = Math.sin(a) * R * 0.32;
        const tilt = -0.35 * this.facing;
        tx = this.x + ex * Math.cos(tilt) - ey * Math.sin(tilt);
        ty = cy + ex * Math.sin(tilt) + ey * Math.cos(tilt);
        tz = ez;
      }
      sh.x = damp(sh.x, tx, rate, dt); sh.y = damp(sh.y, ty, rate, dt); sh.z = tz;
    }
  }

  drawPoly(ctx, x, y, yaw, scale, alphaOverride, tint) {
    const st = this.stats;
    const shape = SHAPES[st.form];
    const R = 8.4 * scale;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cr = Math.cos(this.roll), sr = Math.sin(this.roll);
    const P = shape.v.map(([vx, vy, vz]) => {
      // yaw(y축) -> pitch(x축) -> roll(z축)
      let x1 = vx * cyw + vz * syw, z1 = -vx * syw + vz * cyw, y1 = vy;
      let y2 = y1 * cp - z1 * sp, z2 = y1 * sp + z1 * cp;
      let x3 = x1 * cr - y2 * sr, y3 = x1 * sr + y2 * cr;
      return [x3, y3, z2];
    });
    const faces = [];
    for (const f of shape.f) {
      const a = P[f[0]], b = P[f[1]], c = P[f[2]];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      // 바깥을 향하게
      const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3, mz = (a[2] + b[2] + c[2]) / 3;
      if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      if (nz < -0.02) continue; // 뒷면 (화면 쪽이 +z)
      faces.push({ a, b, c, nx, ny, nz, z: mz });
    }
    faces.sort((p, q) => p.z - q.z);
    const sx = this.sqx * R, sy = this.sqy * R;
    const lowHp = this.energy <= 1 && !alphaOverride;
    for (const F of faces) {
      const l = Math.max(0, F.nx * LIGHT[0] + F.ny * LIGHT[1] + F.nz * LIGHT[2]);
      const k = 0.18 + 0.82 * Math.pow(l, 1.2);
      let r = lerp(10, 200, k), gg = lerp(58, 255, k), b = lerp(74, 246, k);
      if (tint) { r = lerp(r, 255, 0.4); gg = lerp(gg, 140, 0.4); b = lerp(b, 120, 0.4); }
      ctx.fillStyle = alphaOverride != null ? `rgba(${r | 0},${gg | 0},${b | 0},${alphaOverride})` : `rgb(${r | 0},${gg | 0},${b | 0})`;
      ctx.beginPath();
      ctx.moveTo(x + F.a[0] * sx, y + F.a[1] * sy);
      ctx.lineTo(x + F.b[0] * sx, y + F.b[1] * sy);
      ctx.lineTo(x + F.c[0] * sx, y + F.c[1] * sy);
      ctx.closePath();
      ctx.fill();
      if (alphaOverride == null) {
        ctx.strokeStyle = `rgba(230,255,251,${0.25 + 0.5 * l})`;
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
    }
    if (lowHp) {
      // 위태로울 때 몸에 금이 간다
      ctx.strokeStyle = 'rgba(255,120,100,0.9)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x - sx * 0.6, y - sy * 0.2); ctx.lineTo(x - sx * 0.1, y + sy * 0.1); ctx.lineTo(x + sx * 0.2, y - sy * 0.5);
      ctx.moveTo(x - sx * 0.1, y + sy * 0.1); ctx.lineTo(x + sx * 0.1, y + sy * 0.6);
      ctx.stroke();
    }
  }

  draw(ctx) {
    if (this.hidden) return;
    const g = this.game, st = this.stats;
    const x = this.x, y = this.y + this.bob - 2;
    const flick = this.iframes > 0 && this.hurtT <= 0 && this.dashT <= 0 && Math.floor(this.iframes * 20) % 2 === 0;

    // 빛 꼬리
    if (this.trail.length > 2) {
      ctx.lineCap = 'round';
      for (let i = 1; i < this.trail.length; i++) {
        const p = this.trail[i - 1], q = this.trail[i];
        const k = i / this.trail.length;
        ctx.strokeStyle = rgba('#7fe9dc', Math.max(0, q.a) * k * 0.35);
        ctx.lineWidth = 1 + k * 3;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
    }
    // 대시 잔상
    for (const gh of this.ghosts) {
      glow(ctx, gh.x, gh.y, 14, '#46e0d0', gh.a * 0.45);
      this.drawPoly(ctx, gh.x, gh.y, gh.yaw, 0.95, gh.a * 0.45);
    }
    // 슬래시 (몸 뒤쪽 레이어)
    this.drawSlashes(ctx);

    // 뒤쪽 궤도 파편
    this.drawShards(ctx, -1);
    // 몸빛
    const pulse = 0.55 + 0.12 * Math.sin((this.t || 0) * 3);
    glow(ctx, x, y, 26 + st.coreLevel * 2 + this.glowK * 14, '#2fc9bb', (pulse + this.glowK * 0.6) * 0.55);
    if (st.halo) {
      ctx.strokeStyle = rgba('#bff7f0', 0.35);
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.ellipse(x, y, 13, 4, -0.25 * this.facing, 0, TAU); ctx.stroke();
    }
    if (!flick) this.drawPoly(ctx, x, y, this.yaw, 1, null, this.hurtT > 0);
    glow(ctx, x, y, 7, '#e6fffb', 0.5 + this.glowK * 0.5);
    // 앞쪽 궤도 파편
    this.drawShards(ctx, 1);
  }

  drawShards(ctx, side) {
    const st = this.stats;
    const big = st.shardSize;
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if ((s.z >= 0 ? 1 : -1) !== side) continue;
      const depth = 0.75 + 0.25 * s.z;
      const r = 3.1 * big * depth;
      const a = this.orbitA * 2 + i;
      ctx.fillStyle = side > 0 ? '#e6fffb' : '#5fb9b2';
      ctx.beginPath();
      ctx.moveTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
      ctx.lineTo(s.x + Math.cos(a + 2.3) * r * 0.8, s.y + Math.sin(a + 2.3) * r * 0.8);
      ctx.lineTo(s.x + Math.cos(a + 4.1) * r * 0.8, s.y + Math.sin(a + 4.1) * r * 0.8);
      ctx.closePath();
      ctx.fill();
      if (side > 0) glow(ctx, s.x, s.y, 6 * big, '#46e0d0', 0.35 + this.glowK * 0.4);
    }
  }

  drawSlashes(ctx) {
    for (const s of this.slashes) {
      const k = s.t / s.dur;
      const x = this.x, y = this.y + this.bob - 2;
      const R = s.range;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (s.from === 0) {
        // 마지막 타: 앞으로 뻗는 쐐기 + 넓은 초승달
        const e = ease.outExpo(clamp(k * 1.4, 0, 1));
        const a = s.ang;
        const alpha = (1 - k) * 0.9;
        const w = s.half * 0.9;
        ctx.fillStyle = `rgba(190,255,246,${alpha * 0.55})`;
        ctx.beginPath();
        ctx.arc(x, y, R * (0.55 + 0.45 * e), a - w, a + w);
        ctx.arc(x, y, R * (0.25 + 0.4 * e), a + w * 0.7, a - w * 0.7, true);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(x, y, R * (0.55 + 0.45 * e), a - w, a + w);
        ctx.stroke();
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a + 1.4) * 3, y + Math.sin(a + 1.4) * 3);
        ctx.lineTo(x + Math.cos(a) * R * 1.05 * e, y + Math.sin(a) * R * 1.05 * e);
        ctx.lineTo(x + Math.cos(a - 1.4) * 3, y + Math.sin(a - 1.4) * 3);
        ctx.closePath();
        ctx.fill();
      } else {
        // 1, 2타: 한쪽에서 반대쪽으로 쓸어가는 초승달
        const sweep = ease.outCubic(clamp(k * 1.5, 0, 1));
        const tail = ease.inQuad(clamp(k * 1.2, 0, 1));
        const a0 = s.ang + s.from * s.half, a1 = s.ang - s.from * s.half;
        const head = lerp(a0, a1, sweep), back = lerp(a0, a1, tail);
        const ccw = s.from > 0;
        const steps = 14;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const a = lerp(back, head, t);
          const r = R * (0.88 + 0.12 * t);
          const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        for (let i = steps; i >= 0; i--) {
          const t = i / steps;
          const a = lerp(back, head, t);
          const r = R * (0.88 - 0.38 * Math.sin(t * Math.PI) * (1 - k * 0.6));
          ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = `rgba(160,255,240,${(1 - k) * 0.55})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.95})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const a = lerp(back, head, t);
          const px = x + Math.cos(a) * R * (0.88 + 0.12 * t), py = y + Math.sin(a) * R * (0.88 + 0.12 * t);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        void ccw;
      }
      ctx.restore();
    }
  }
}
