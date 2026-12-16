// 첫 번째 보스: THE COLLAPSED
// 바깥 껍질(판 6장)이 돌며 공격하고, 판 4장이 깨지면 안쪽 코어가 드러난다.
import { TAU, clamp, lerp, rand, len, damp, dampAngle, angDiff, ease, sectorCircle, circleRect, transformPoly, regPoly, rgba, choose } from './math.js';
import { glow, facetPoly, pathPoly } from './render.js';
import { Bolt, EC } from './enemies.js';
import { TS } from './world.js';
import { CrackNet, CRACK_STYLE } from './crack.js';

const R_IN = 17, R_OUT = 34, SPAN = 0.46;

function platePoly(cx, cy, th, rin = R_IN, rout = R_OUT, span = SPAN) {
  const pts = [];
  pts.push([cx + Math.cos(th - span * 0.82) * rin, cy + Math.sin(th - span * 0.82) * rin]);
  pts.push([cx + Math.cos(th - span) * rout, cy + Math.sin(th - span) * rout]);
  pts.push([cx + Math.cos(th) * (rout + 3), cy + Math.sin(th) * (rout + 3)]);
  pts.push([cx + Math.cos(th + span) * rout, cy + Math.sin(th + span) * rout]);
  pts.push([cx + Math.cos(th + span * 0.82) * rin, cy + Math.sin(th + span * 0.82) * rin]);
  return pts;
}
// 판 하나의 로컬 모양 (판 위치 = 중심에서 25만큼 떨어진 곳)
const PLATE_LOCAL = platePoly(0, 0, 0).map(([x, y]) => [x - 25, y]);
const CORE_LOCAL = regPoly(10, 15);
const PLATE_C = PLATE_LOCAL.reduce((a, q) => [a[0] + q[0] / PLATE_LOCAL.length, a[1] + q[1] / PLATE_LOCAL.length], [0, 0]);

// 바닥을 따라 달리는 충격파
class GroundWave {
  constructor(game, x, y, dir) { this.game = game; this.x = x; this.y = y; this.dir = dir; this.t = 0; this.alive = true; this.minor = true; }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    this.x += this.dir * 210 * dt;
    if (this.t > 2.2 || g.world.solidAt(this.x + this.dir * 4, this.y - 4)) { this.alive = false; return; }
    if (Math.random() < 0.5) g.fx.spark(this.x, this.y - 2, -Math.PI / 2 + rand(-0.4, 0.4), 80, '#ffb4a6', { life: 0.25, g: 300 });
    if (p && !p.dead && circleRect(this.x, this.y - 6, 6, p.x - p.hw, p.y - p.hh, p.hw * 2, p.hh * 2)) p.hurt(1, this.x - this.dir * 10, this.y);
  }
  draw(ctx) {
    glow(ctx, this.x, this.y - 5, 18, '#ff8a75', 0.55);
    ctx.fillStyle = '#ffe2da';
    ctx.beginPath();
    ctx.moveTo(this.x - this.dir * 10, this.y);
    ctx.lineTo(this.x + this.dir * 3, this.y - 13);
    ctx.lineTo(this.x + this.dir * 6, this.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,138,117,0.7)';
    ctx.beginPath();
    ctx.moveTo(this.x - this.dir * 18, this.y);
    ctx.lineTo(this.x - this.dir * 8, this.y - 7);
    ctx.lineTo(this.x - this.dir * 4, this.y);
    ctx.closePath(); ctx.fill();
  }
  hurtTest() { return false; }
}

export class Collapsed {
  constructor(game, x, y, room) {
    this.game = game;
    this.room = room;
    this.kind = 'boss';
    this.home = { x, y };
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.floorY = (room.gy + 20) * TS; // 아레나 바닥
    this.left = (room.gx + 2) * TS; this.right = (room.gx + room.w - 2) * TS;
    this.ringA = 0; this.ringV = 0.5;
    this.plates = [];
    for (let i = 0; i < 6; i++) this.plates.push({ i, hp: 5, max: 5, alive: true, net: new CrackNet(PLATE_LOCAL, { R: 13, w: 0.75 }), flash: 0, free: false, fx: 0, fy: 0, fa: 0, asm: rand(0, 1) });
    this.core = { crack: 0, max: 16, net: new CrackNet(CORE_LOCAL, { R: 15, w: 0.8 }), flash: 0 };
    this.phase = 0; // 0 등장 전, 1 껍질, 2 코어, 3 쓰러짐
    this.state = 'dormant'; this.st = 0; this.t = 0;
    this.alive = true;
    this.lastPattern = '';
    this.markers = []; // 예고 표시
    this.offset = { x: 0, y: 0 };
    this.assembleK = 0;
    this.r = 34;
    this.pull = 0;
  }

  get player() { return this.game.player; }
  setState(s) { this.state = s; this.st = 0; }
  platesAlive() { return this.plates.filter((p) => p.alive).length; }
  integrity() {
    if (this.phase <= 1) return { segs: 6, filled: this.platesAlive(), core: 1 };
    return { segs: 6, filled: 0, core: 1 - this.core.crack / this.core.max };
  }

  plateAngle(p) { return this.ringA + (p.i / 6) * TAU; }
  platePos(p) {
    if (p.free) return [p.fx, p.fy];
    const a = this.plateAngle(p);
    return [this.x + this.offset.x + Math.cos(a) * 25, this.y + this.offset.y + Math.sin(a) * 25];
  }
  platePolyWorld(p) {
    if (p.free) {
      const pts = platePoly(0, 0, 0);
      const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
      return transformPoly(pts.map((q) => [q[0] - c[0], q[1] - c[1]]), p.fx, p.fy, p.fa);
    }
    return platePoly(this.x + this.offset.x, this.y + this.offset.y, this.plateAngle(p));
  }

  plateRot(p) { return p.free ? p.fa : this.plateAngle(p); }
  // 판 로컬 좌표의 원점 (떨어져 나간 판은 무게중심 기준으로 돌기 때문에 보정)
  plateOrigin(p) {
    if (!p.free) return this.platePos(p);
    const c = Math.cos(p.fa), s = Math.sin(p.fa);
    return [p.fx - PLATE_C[0] * c + PLATE_C[1] * s, p.fy - PLATE_C[0] * s - PLATE_C[1] * c];
  }
  coreScale() { return this.phase >= 2 ? 1 : 13 / 15; }
  coreSpin() { return this.spinA || 0; }

  // ---- 등장 ----
  awaken() {
    this.phase = 1;
    this.setState('assemble');
    for (const p of this.plates) { p.sx = this.x + rand(-160, 160); p.sy = this.floorY - rand(0, 20); }
    this.game.audio.play('rumble');
  }

  // ---- 피격 판정 ----
  hurtTest(ox, oy, ang, half, range) {
    if (this.phase < 1 || this.phase > 2 || this.state === 'assemble') return false;
    this._part = null;
    let best = null, bd = 1e9;
    if (this.phase === 1) {
      for (const p of this.plates) {
        if (!p.alive) continue;
        const [px, py] = this.platePos(p);
        if (sectorCircle(ox, oy, ang, half, range, px, py, 10)) {
          const d = len(px - ox, py - oy);
          if (d < bd) { bd = d; best = p; }
        }
      }
    } else {
      const cx = this.x + this.offset.x, cy = this.y + this.offset.y;
      if (sectorCircle(ox, oy, ang, half, range, cx, cy, 15)) best = 'core';
    }
    this._part = best;
    return !!best;
  }
  overlapsCircle(x, y, r) {
    if (this.phase < 1 || this.phase > 2) return false;
    this._part = null;
    if (this.phase === 1) {
      for (const p of this.plates) {
        if (!p.alive) continue;
        const [px, py] = this.platePos(p);
        if (len(px - x, py - y) < 10 + r) { this._part = p; return true; }
      }
      return false;
    }
    if (len(this.x - x, this.y - y) < 15 + r) { this._part = 'core'; return true; }
    return false;
  }
  impactPoint(ox, oy) {
    if (this._part && this._part !== 'core') {
      const [px, py] = this.platePos(this._part);
      return [lerp(px, ox, 0.25), lerp(py, oy, 0.25)];
    }
    const dx = ox - this.x, dy = oy - this.y, d = len(dx, dy) || 1;
    return [this.x + (dx / d) * 13, this.y + (dy / d) * 13];
  }

  takeHit(dmg, dx, dy, ix, iy, src, heavy) {
    const g = this.game;
    const part = this._part;
    this._part = null;
    if (!part) return null;
    this.offset.x += dx * (heavy ? 4 : 2.5); this.offset.y += dy * (heavy ? 4 : 2.5);
    if (part === 'core') {
      const c = this.core;
      c.crack += dmg; c.flash = 1;
      const spin = this.coreSpin(), cs = this.coreScale();
      const lx = (ix - this.x) / cs, ly = (iy - this.y) / cs, k1 = Math.cos(-spin), k2 = Math.sin(-spin);
      c.net.hit(lx * k1 - ly * k2, lx * k2 + ly * k1, dmg * (1 + c.crack / c.max), Math.atan2(dy, dx) - spin);
      if (c.crack >= c.max) { this.defeat(dx, dy, ix, iy); return 'kill'; }
      g.onEnemyHit(this, dx, dy, ix, iy, heavy, true);
      return 'hit';
    }
    const p = part;
    p.hp -= dmg; p.flash = 1;
    const [px, py] = this.platePos(p);
    {
      const rot = this.plateRot(p), [ox, oy] = this.plateOrigin(p), lx = ix - ox, ly = iy - oy, k1 = Math.cos(-rot), k2 = Math.sin(-rot);
      p.net.hit(lx * k1 - ly * k2, lx * k2 + ly * k1, dmg * (1 + 0.5 * (1 - p.hp / p.max)), Math.atan2(dy, dx) - rot);
    }
    if (p.hp <= 0) { this.breakPlate(p, dx, dy, ix, iy); return 'kill'; }
    g.onEnemyHit(this, dx, dy, ix, iy, heavy, true);
    return 'hit';
  }

  breakPlate(p, dx, dy, ix, iy) {
    const g = this.game;
    p.alive = false;
    g.fx.shatter(this.platePolyWorld(p), ix, iy, dx, dy, { cuts: 7, fill: '#d7dee6', edge: '#ffffff', glow: '#ff8a75', power: 1.1, flashR: 40, sparks: 16 });
    g.spawnFrags(ix, iy, 5);
    g.hitstop(0.12);
    g.fx.shake(0.5, [dx, dy]);
    g.audio.play('rockbreak');
    g.audio.play('shatter1', { delay: 0.03 });
    if (this.phase === 1 && this.platesAlive() <= 2) this.toPhase2();
  }

  toPhase2() {
    const g = this.game;
    this.phase = 2;
    for (const p of this.plates) {
      if (!p.alive) continue;
      p.alive = false;
      const [px, py] = this.platePos(p);
      g.fx.shatter(this.platePolyWorld(p), px, py, (px - this.x) / 25, (py - this.y) / 25, { cuts: 6, fill: '#d7dee6', edge: '#fff', glow: '#ff8a75', power: 1.3 });
    }
    this.markers = [];
    this.setState('expose');
    g.fx.flashScreen(0.6, '#ffd2c4');
    g.fx.shake(0.8);
    g.audio.play('bossbreak', { vol: 0.7 });
    g.audio.play('rumble', { delay: 0.2 });
    g.audio.duck(0.2, 1.2);
    g.slowmo(0.35, 0.9);
  }

  defeat(dx, dy, ix, iy) {
    const g = this.game;
    this.phase = 3;
    this.setState('dying');
    this.markers = [];
    g.bossDying(this);
  }

  finishDeath() {
    const g = this.game;
    this.alive = false;
    const cx = this.x + this.offset.x, cy = this.y + this.offset.y;
    g.fx.shatter(transformPoly(regPoly(10, 16), cx, cy, this.t), cx, cy, 0, -0.2, { cuts: 12, fill: '#ffe2da', edge: '#ffffff', glow: '#ffd98a', power: 1.8, flashR: 120, sparks: 40, lifeMul: 1.6 });
    for (let i = 0; i < 3; i++) g.fx.ring(cx, cy, 10, 120 + i * 60, i ? '#ffd98a' : '#ffffff', 0.7 + i * 0.25, 3);
    g.spawnFrags(cx, cy, 40);
    g.spawnFrags(cx, cy, 3, { heal: true });
    g.audio.play('bossbreak');
    g.audio.play('bigshatter', { delay: 0.08 });
  }

  // ---- 갱신 ----
  update(dt) {
    const g = this.game, p = this.player;
    this.t += dt; this.st += dt;
    this.spinA = (this.spinA || 0) + dt * (this.phase >= 2 ? 1.4 : 0.6);
    this.offset.x = damp(this.offset.x, 0, 10, dt); this.offset.y = damp(this.offset.y, 0, 10, dt);
    for (const pl of this.plates) { pl.flash = Math.max(0, pl.flash - dt * 7); pl.net.update(dt); }
    this.core.flash = Math.max(0, this.core.flash - dt * 7);
    this.core.net.update(dt);
    for (let i = this.markers.length - 1; i >= 0; i--) { const m = this.markers[i]; m.t += dt; if (m.t > m.life) this.markers.splice(i, 1); }
    if (this.phase === 0) { this.ringA += dt * 0.1; return; }
    this.ringA += dt * this.ringV;

    switch (this.state) {
      case 'assemble': {
        const k = ease.inOutCubic(clamp(this.st / 1.8, 0, 1));
        this.assembleK = k;
        this.ringV = lerp(0.1, 0.6, k);
        if (this.st > 2.2) { this.assembleK = 1; this.setState('idle'); this.nextAt = 0.8; }
        break;
      }
      case 'idle': {
        // 플레이어 위쪽을 천천히 따라간다
        const tx = clamp(p ? lerp(this.home.x, p.x, 0.35) : this.home.x, this.left + 60, this.right - 60);
        this.x = damp(this.x, tx, 1.2, dt);
        this.y = damp(this.y, this.home.y + Math.sin(this.t * 1.3) * 6, 2, dt);
        this.ringV = damp(this.ringV, this.phase === 2 ? 1.2 : 0.6, 2, dt);
        if (this.st > this.nextAt) this.choosePattern();
        break;
      }
      case 'slam': this.updSlam(dt); break;
      case 'sweep': this.updSweep(dt); break;
      case 'rain': this.updRain(dt); break;
      case 'radiant': this.updRadiant(dt); break;
      case 'pull': this.updPull(dt); break;
      case 'expose': {
        this.x = damp(this.x, this.home.x, 2, dt);
        this.y = damp(this.y, this.home.y, 2, dt);
        this.ringV = 3;
        if (this.st > 1.6) { this.setState('idle'); this.nextAt = 0.4; }
        break;
      }
      case 'dying': {
        // 금이 퍼지며 떨린다
        this.offset.x = rand(-3, 3) * (1 + this.st); this.offset.y = rand(-3, 3) * (1 + this.st);
        if (Math.random() < 0.4) { const a = rand(0, TAU); this.core.net.hit(Math.cos(a) * 14, Math.sin(a) * 14, 1.2, a + Math.PI); }
        if (Math.random() < 0.5) g.fx.sparks(this.x, this.y, 2, rand(0, TAU), 1, 200, '#ffd98a');
        if (this.st > 1.6 && this.alive) { this.finishDeath(); g.bossDefeated(this); }
        break;
      }
    }

    // 접촉 피해 (몸통)
    if (p && !p.dead && this.phase >= 1 && this.phase <= 2 && this.state !== 'assemble' && this.state !== 'dying') {
      const cx = this.x + this.offset.x, cy = this.y + this.offset.y;
      if (circleRect(cx, cy, 13, p.x - p.hw, p.y - p.hh, p.hw * 2, p.hh * 2)) p.hurt(1, cx, cy);
      for (const pl of this.plates) {
        if (!pl.alive) continue;
        const [px, py] = this.platePos(pl);
        if (circleRect(px, py, pl.free ? 11 : 8.5, p.x - p.hw, p.y - p.hh, p.hw * 2, p.hh * 2)) p.hurt(1, px, py);
      }
    }
  }

  choosePattern() {
    let opts;
    if (this.phase === 1) opts = ['slam', 'sweep', 'rain'];
    else opts = ['slam', 'radiant', 'pull'];
    opts = opts.filter((o) => o !== this.lastPattern);
    if (this.phase === 1 && this.platesAlive() < 2) opts = opts.filter((o) => o !== 'sweep');
    const pick = choose(opts);
    this.lastPattern = pick;
    this.setState(pick);
    this.sub = {};
  }

  // 1) 내려찍기: 위로 올라 겨눈 뒤 떨어져 양쪽으로 충격파
  updSlam(dt) {
    const g = this.game, p = this.player, S = this.sub;
    const fast = this.phase === 2 ? 0.75 : 1;
    const bottom = this.phase === 2 ? 15 : 34;
    if (this.st < 0.5 * fast) {
      this.y = damp(this.y, this.home.y - 30, 6, dt);
      this.ringV = damp(this.ringV, 2.5, 4, dt);
    } else if (this.st < 1.15 * fast) {
      const tx = clamp(p ? p.x : this.x, this.left + 40, this.right - 40);
      this.x = damp(this.x, tx, 5, dt);
      if (!S.marked) { S.marked = true; g.audio.play('charge', { rate: 0.6 }); }
      S.tx = this.x;
    } else if (!S.fell) {
      if (!S.drop) S.drop = { y0: this.y, t: 0 };
      S.drop.t += dt;
      const k = ease.inCubic(clamp(S.drop.t / 0.17, 0, 1));
      this.y = lerp(S.drop.y0, this.floorY - bottom, k);
      if (k >= 1) {
        S.fell = true;
        S.landT = this.st;
        g.fx.shake(0.75, [0, 1]);
        g.audio.play('slam');
        g.audio.play('rockbreak', { vol: 0.6 });
        for (const dir of [-1, 1]) g.spawnHazard(new GroundWave(g, this.x + dir * 30, this.floorY, dir));
        if (this.phase === 2) for (const dir of [-1, 1]) {
          const w = new GroundWave(g, this.x + dir * 30, this.floorY, dir);
          w.t = -0.35; w.x -= dir * 0; g.spawnHazard(w);
        }
        g.fx.ring(this.x, this.floorY, 10, 90, '#ff8a75', 0.45, 3);
        for (let i = 0; i < 14; i++) g.fx.tri(this.x + rand(-30, 30), this.floorY - 4, { ang: -Math.PI / 2 + rand(-1.1, 1.1), speed: rand(100, 260), fill: '#bfe0ea' });
      }
    } else {
      const sit = this.phase === 2 ? 0.8 : 1.4;
      if (this.st - S.landT > sit) {
        this.y = damp(this.y, this.home.y, 3.5, dt);
        if (this.st - S.landT > sit + 0.8) { this.setState('idle'); this.nextAt = this.phase === 2 ? 0.7 : 1.1; }
      } else this.ringV = damp(this.ringV, 0.15, 4, dt);
    }
    if (this.st > 0.5 * fast && this.st < 1.15 * fast + 0.17) this.markers.length === 0 && this.markers.push({ kind: 'column', t: 0, life: 0.1, follow: true });
    for (const m of this.markers) if (m.follow) { m.x = this.x; m.life = m.t + 0.05; }
  }

  // 2) 휩쓸기: 판 두 장이 양 끝에서 같은 높이로 가로지른다
  updSweep(dt) {
    const g = this.game, S = this.sub;
    if (!S.init) {
      S.init = true;
      const alive = this.plates.filter((q) => q.alive);
      S.ps = [alive[0], alive[Math.floor(alive.length / 2)]].filter((v, i, a) => a.indexOf(v) === i);
      S.low = Math.random() < 0.55;
      S.h = S.low ? this.floorY - 9 : this.floorY - 52;
      S.ps.forEach((pl, k) => {
        const [px, py] = this.platePos(pl);
        pl.free = true; pl.fx = px; pl.fy = py; pl.fa = this.plateAngle(pl);
        pl.side = k === 0 ? -1 : 1;
        pl.sx = px; pl.sy = py;
      });
      if (S.ps.length === 1) S.ps[0].side = this.player && this.player.x > this.x ? -1 : 1;
      g.audio.play('charge', { rate: 0.8 });
    }
    const tGo = 1.05, tCross = 1.0;
    for (const pl of S.ps) {
      const ex = pl.side < 0 ? this.left + 10 : this.right - 10;
      if (this.st < tGo) {
        const k = ease.inOutCubic(clamp(this.st / 0.75, 0, 1));
        pl.fx = lerp(pl.sx, ex, k); pl.fy = lerp(pl.sy, S.h, k);
        pl.fa = dampAngle(pl.fa, pl.side < 0 ? 0 : Math.PI, 6, dt);
      } else if (this.st < tGo + tCross) {
        const k = ease.inOutSine(clamp((this.st - tGo) / tCross, 0, 1));
        const ox = pl.side < 0 ? this.left + 10 : this.right - 10, tx2 = pl.side < 0 ? this.right - 10 : this.left + 10;
        pl.fx = lerp(ox, tx2, k);
        pl.fa += dt * 14 * -pl.side;
        if (Math.random() < 0.6) g.fx.spark(pl.fx, pl.fy, pl.side < 0 ? Math.PI : 0, 120, '#ffb4a6', { life: 0.2 });
        if (!S.sound) { S.sound = true; g.audio.play('swing3', { rate: 0.5, vol: 1 }); }
      } else {
        // 돌아간다
        const k = ease.inOutCubic(clamp((this.st - tGo - tCross) / 0.7, 0, 1));
        if (!pl.rx) { pl.rx = pl.fx; pl.ry = pl.fy; }
        const a = this.plateAngle(pl);
        const hx = this.x + Math.cos(a) * 25, hy = this.y + Math.sin(a) * 25;
        pl.fx = lerp(pl.rx, hx, k); pl.fy = lerp(pl.ry, hy, k);
        pl.fa = dampAngle(pl.fa, a, 8, dt);
      }
    }
    if (this.st < tGo && this.markers.length === 0) this.markers.push({ kind: 'hline', y: S.h, t: 0, life: tGo + 0.2 });
    if (this.st > tGo + tCross + 0.7) {
      for (const pl of S.ps) { pl.free = false; pl.rx = null; }
      this.setState('idle'); this.nextAt = 1.0;
    }
  }

  // 3) 잔해비: 천장에서 표시된 줄로 파편이 떨어진다
  updRain(dt) {
    const g = this.game, S = this.sub;
    if (!S.init) { S.init = true; S.wave = 0; S.next = 0.3; g.audio.play('rumble', { vol: 0.7 }); }
    this.offset.x += rand(-0.6, 0.6);
    if (S.wave < 3 && this.st > S.next) {
      const cols = [];
      const n = 6;
      const w = (this.right - this.left) / n;
      const skip = Math.floor(rand(0, n));
      const shift = (S.wave % 2) * w * 0.5;
      for (let i = 0; i < n; i++) if (i !== skip) cols.push(this.left + w * (i + 0.5) + shift - (S.wave % 2 ? w * 0.25 : 0));
      for (const x of cols) this.markers.push({ kind: 'drop', x, t: 0, life: 0.7, spawn: true });
      S.wave++; S.next += 1.05;
      g.audio.play('debris', { vol: 0.8 });
    }
    for (const m of this.markers) {
      if (m.kind === 'drop' && m.spawn && m.t > 0.62) {
        m.spawn = false;
        const top = (this.room.gy + 2) * TS + 4;
        g.spawnBolt(m.x, top, 0, 60, { grav: 700, r: 4.2, life: 2, color: '#ffb4a6' });
      }
    }
    if (S.wave >= 3 && this.st > S.next + 0.4) { this.setState('idle'); this.nextAt = 0.9; }
  }

  // 4) 방사: 코어가 원형으로 파편을 쏜다 (2단계)
  updRadiant(dt) {
    const g = this.game, S = this.sub;
    if (!S.init) { S.init = true; S.burst = 0; S.next = 0.55; }
    this.x = damp(this.x, this.home.x, 1.5, dt);
    this.y = damp(this.y, this.home.y - 10, 2, dt);
    if (S.burst < 3 && this.st > S.next) {
      const n = 11, off = S.burst * 0.29 + rand(0, 0.2);
      for (let i = 0; i < n; i++) {
        const a = off + (i / n) * TAU;
        g.spawnBolt(this.x + Math.cos(a) * 14, this.y + Math.sin(a) * 14, Math.cos(a) * 105, Math.sin(a) * 105, { life: 3.2 });
      }
      g.fx.ring(this.x, this.y, 10, 40, '#ff8a75', 0.3, 2);
      g.audio.play('swing3', { rate: 1.3, vol: 0.8 });
      g.fx.shake(0.15);
      S.burst++; S.next += 0.75;
    }
    S.glow = this.st > S.next - 0.4 ? 1 : 0;
    if (S.burst >= 3 && this.st > S.next) { this.setState('idle'); this.nextAt = 0.8; }
  }

  // 5) 끌어당긴 뒤 터뜨리기 (2단계)
  updPull(dt) {
    const g = this.game, p = this.player, S = this.sub;
    if (!S.init) { S.init = true; g.audio.play('charge', { rate: 0.5, vol: 1 }); g.audio.play('rumble', { vol: 0.5 }); }
    this.x = damp(this.x, this.home.x, 1.5, dt);
    this.y = damp(this.y, this.home.y, 2, dt);
    if (this.st < 1.5) {
      this.pull = clamp(this.st / 0.4, 0, 1);
      if (p && !p.dead) {
        const dx = this.x - p.x, dy = this.y - p.y, d = len(dx, dy) || 1;
        const f = 150 * this.pull;
        p.vx += (dx / d) * f * dt * 4;
        if (!p.grounded) p.vy += (dy / d) * f * dt * 2;
      }
      if (Math.random() < 0.8) {
        const a = rand(0, TAU), r = rand(80, 160);
        g.fx.mote(this.x + Math.cos(a) * r, this.y + Math.sin(a) * r, '#ffb4a6', { vx: -Math.cos(a) * r * 1.5, vy: -Math.sin(a) * r * 1.5, life: 0.6, drag: 0, r: 1 });
      }
    } else if (!S.blown) {
      S.blown = true; this.pull = 0;
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rand(0, 0.2);
        g.spawnBolt(this.x + Math.cos(a) * 14, this.y + Math.sin(a) * 14, Math.cos(a) * 150, Math.sin(a) * 150, { life: 2.6 });
      }
      g.fx.ring(this.x, this.y, 10, 80, '#ffd2c4', 0.4, 3);
      g.fx.flashScreen(0.25, '#ffd2c4');
      g.fx.shake(0.4);
      g.audio.play('bigshatter', { vol: 0.5, rate: 0.7 });
    }
    if (this.st > 2.4) { this.setState('idle'); this.nextAt = 0.9; }
  }

  // ---- 그리기 ----
  drawMarkers(ctx) {
    const top = (this.room.gy + 2) * TS;
    for (const m of this.markers) {
      const k = m.t / m.life;
      if (m.kind === 'column') {
        const w = 34, pulse = 0.5 + 0.5 * Math.sin(m.t * 18), a = Math.min(1, m.t * 5);
        const grd = ctx.createLinearGradient(0, top, 0, this.floorY);
        grd.addColorStop(0, 'rgba(255,110,90,0)');
        grd.addColorStop(0.7, `rgba(255,110,90,${0.1 * a})`);
        grd.addColorStop(1, `rgba(255,110,90,${(0.26 + 0.12 * k) * a})`);
        ctx.fillStyle = grd;
        ctx.fillRect(m.x - w / 2, top, w, this.floorY - top);
        // 양쪽 경계선이 아래에서 위로 차오른다
        const fill = this.floorY - (this.floorY - top) * Math.min(1, k * 1.3);
        ctx.strokeStyle = `rgba(255,150,128,${(0.35 + 0.35 * pulse) * a})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(m.x - w / 2, this.floorY); ctx.lineTo(m.x - w / 2, fill);
        ctx.moveTo(m.x + w / 2, this.floorY); ctx.lineTo(m.x + w / 2, fill);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,190,170,${0.9 * a})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(m.x - w / 2 - 4, this.floorY - 1); ctx.lineTo(m.x + w / 2 + 4, this.floorY - 1); ctx.stroke();
        glow(ctx, m.x, this.floorY - 2, 26, '#ff6b5a', (0.35 + 0.25 * pulse) * a);
      } else if (m.kind === 'hline') {
        const a = Math.min(1, m.t * 3) * (0.6 + 0.3 * Math.sin(m.t * 20));
        ctx.strokeStyle = `rgba(255,150,128,${a})`;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.moveTo(this.left, m.y); ctx.lineTo(this.right, m.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(255,110,90,${a * 0.2})`;
        ctx.fillRect(this.left, m.y - 12, this.right - this.left, 24);
      } else if (m.kind === 'drop') {
        const a = Math.min(1, m.t * 4);
        ctx.fillStyle = `rgba(255,138,117,${0.12 * a})`;
        ctx.fillRect(m.x - 6, top, 12, this.floorY - top);
        glow(ctx, m.x, top + 4, 12, '#ff8a75', 0.6 * a);
        ctx.fillStyle = `rgba(255,210,196,${a})`;
        ctx.beginPath(); ctx.moveTo(m.x - 4, top + 1); ctx.lineTo(m.x + 4, top + 1); ctx.lineTo(m.x, top + 7); ctx.closePath(); ctx.fill();
      }
    }
  }

  draw(ctx) {
    if (!this.alive) return;
    this.drawMarkers(ctx);
    const cx = this.x + this.offset.x, cy = this.y + this.offset.y;
    const g = this.game;
    // 잠든 상태: 흩어진 판들이 바닥에 놓여 있다
    if (this.phase === 0) {
      for (const p of this.plates) {
        const x = this.x - 100 + p.i * 40, y = this.floorY - 6;
        const pts = transformPoly(platePoly(0, 0, -Math.PI / 2).map((q) => [q[0], q[1] + 25]), x, y, (p.i % 2 ? 0.4 : -0.3) + p.i);
        facetPoly(ctx, x, y, pts, '#151c27', '#6f7f90', { edge: 'rgba(255,255,255,0.25)', edgeW: 0.7 });
      }
      glow(ctx, this.x, this.floorY - 10, 20, EC.core, 0.25 + 0.1 * Math.sin(this.t * 2));
      return;
    }
    const exposed = this.phase >= 2;
    const S = this.sub || {};
    const boost = (this.state === 'radiant' && S.glow) ? 0.6 : this.pull * 0.6 + (this.state === 'dying' ? this.st * 0.5 : 0);
    glow(ctx, cx, cy, 90, EC.core, 0.12 + (exposed ? 0.15 : 0) + boost * 0.3);
    // 판
    if (this.phase === 1) {
      for (const p of this.plates) {
        if (!p.alive) continue;
        let pts;
        if (this.state === 'assemble' && !p.free) {
          const k = ease.outCubic(clamp((this.assembleK - p.asm * 0.3) / 0.7, 0, 1));
          const target = this.platePolyWorld(p);
          const [tx, ty] = this.platePos(p);
          pts = target.map(([x, y]) => [lerp(p.sx, x, k) + (x - tx) * (1 - k) * 0.3, lerp(p.sy, y, k)]);
        } else pts = this.platePolyWorld(p);
        const [px, py] = this.platePos(p);
        facetPoly(ctx, px, py, pts, '#1a2331', '#e8eef3', { edge: 'rgba(255,255,255,0.85)', edgeW: 0.9, spokes: 'rgba(255,255,255,0.12)' });
        { const [ox, oy] = this.plateOrigin(p); p.net.draw(ctx, ox, oy, this.plateRot(p), 1, CRACK_STYLE.ember); }
        if (p.flash) { ctx.fillStyle = `rgba(255,255,255,${p.flash * 0.8})`; pathPoly(ctx, pts); ctx.fill(); }
        if (p.free) glow(ctx, px, py, 20, '#ff8a75', 0.35);
      }
    }
    // 코어 (2D 다면 보석)
    const coreR = 15 * this.coreScale();
    const spin = this.coreSpin();
    const outer = transformPoly(regPoly(10, coreR), cx, cy, spin);
    const inner = transformPoly(regPoly(5, coreR * 0.55), cx, cy, -spin * 1.3);
    if (this.assembleK > 0 || this.phase >= 1) {
      facetPoly(ctx, cx, cy, outer, exposed ? '#3a1d22' : '#2a1c24', exposed ? '#ffe9e2' : '#c9a8a2', { edge: 'rgba(255,240,235,0.9)', edgeW: 0.9 });
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 0.6;
      pathPoly(ctx, inner); ctx.stroke();
      this.core.net.draw(ctx, cx, cy, spin, this.coreScale(), CRACK_STYLE.core, { glowMul: 1 + boost });
      glow(ctx, cx, cy, 22 + boost * 16, '#ff8a75', 0.55 + boost * 0.5 + 0.1 * Math.sin(this.t * 5));
      glow(ctx, cx, cy, 8, '#ffffff', 0.6 + boost * 0.4);
      if (this.core.flash) { ctx.fillStyle = `rgba(255,255,255,${this.core.flash * 0.8})`; pathPoly(ctx, outer); ctx.fill(); }
    }
    // 2단계: 코어 주위를 빠르게 도는 잔해 고리
    if (exposed && this.state !== 'dying') {
      for (let i = 0; i < 8; i++) {
        const a = this.ringA * 1.5 + (i / 8) * TAU;
        const r = 26 + Math.sin(this.t * 3 + i) * 3;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.9;
        ctx.fillStyle = 'rgba(232,238,243,0.85)';
        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3); ctx.lineTo(x + Math.cos(a + 2.2) * 2.4, y + Math.sin(a + 2.2) * 2.4); ctx.lineTo(x + Math.cos(a - 2.2) * 2.4, y + Math.sin(a - 2.2) * 2.4); ctx.closePath(); ctx.fill();
      }
    }
  }
}

