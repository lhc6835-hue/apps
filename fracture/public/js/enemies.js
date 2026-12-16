// 적: 체력 대신 균열이 번지고, 한계에 이르면 형태가 무너진다.
import { TAU, clamp, lerp, rand, sign, len, damp, dampAngle, angDiff, regPoly, transformPoly, sectorCircle, circleRect, ease, rgba } from './math.js';
import { glow, facetPoly, pathPoly } from './render.js';
import { TS } from './world.js';

export const EC = { base: '#1a2331', light: '#eef3f6', edge: '#ffffff', core: '#ff6b5a', crack: '#ff7a63', crackHot: '#ffd2c4' };

let nextId = 1;

export class Enemy {
  constructor(game, x, y, opt = {}) {
    this.game = game;
    this.uid = nextId++;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.r = 8; this.rot = 0; this.scale = 1;
    this.crack = 0; this.crackMax = 3; this.cracks = [];
    this.flash = 0; this.punch = 0;
    this.alive = true; this.state = 'idle'; this.st = 0; this.t = rand(0, 10);
    this.aggro = false;
    this.frags = 3;
    this.contact = true;
    this.stun = 0;
    this.minor = false;
    this.spawnT = opt.spawnIn ? 0.6 : 0;
    this.key = opt.key;
  }
  get player() { return this.game.player; }
  setState(s) { this.state = s; this.st = 0; }

  hurtTest(ox, oy, ang, half, range) { return this.alive && this.spawnT <= 0 && sectorCircle(ox, oy, ang, half, range, this.x, this.y, this.r); }
  overlapsCircle(x, y, r) { return this.alive && this.spawnT <= 0 && len(this.x - x, this.y - y) < this.r + r; }
  impactPoint(ox, oy) {
    const dx = ox - this.x, dy = oy - this.y, d = len(dx, dy) || 1;
    return [this.x + (dx / d) * this.r * 0.85, this.y + (dy / d) * this.r * 0.85];
  }
  shielded() { return false; }

  takeHit(dmg, dx, dy, ix, iy, src, heavy) {
    if (!this.alive) return null;
    const g = this.game;
    if (this.shielded(dx, dy, src)) {
      g.onDeflect(this, dx, dy, ix, iy);
      return 'deflect';
    }
    this.crack += dmg;
    this.aggro = true;
    this.flash = 1; this.punch = 1;
    this.addCracks(ix, iy, dmg);
    const kb = (heavy ? 1.6 : 1) * this.kbMul();
    this.vx += dx * 120 * kb; this.vy += dy * 120 * kb - (this.flying ? 0 : 30 * kb);
    this.onHurt(heavy);
    if (this.crack >= this.crackMax) {
      this.kill(dx, dy, ix, iy);
      return 'kill';
    }
    g.onEnemyHit(this, dx, dy, ix, iy, heavy);
    return 'hit';
  }
  kbMul() { return 1; }
  onHurt() {}

  addCracks(ix, iy, dmg) {
    // 월드 충격점을 몸의 로컬 좌표로 (회전 되돌리기)
    const c = Math.cos(-this.rot), s = Math.sin(-this.rot);
    const wx = (ix - this.x) / this.scale, wy = (iy - this.y) / this.scale;
    let px = wx * c - wy * s, py = wx * s + wy * c;
    const n = Math.max(1, Math.round(dmg * 1.5));
    for (let k = 0; k < n; k++) {
      const pts = [[px + rand(-1.5, 1.5), py + rand(-1.5, 1.5)]];
      let x = pts[0][0], y = pts[0][1];
      const toC = Math.atan2(-y, -x);
      const steps = 3 + Math.floor(Math.random() * 2);
      const stepL = this.r * 0.32;
      let a = toC + rand(-0.6, 0.6);
      for (let i = 0; i < steps; i++) {
        a += rand(-0.55, 0.55);
        x += Math.cos(a) * stepL; y += Math.sin(a) * stepL;
        pts.push([x, y]);
        if (Math.random() < 0.35 && i > 0) {
          const ba = a + (Math.random() < 0.5 ? 1 : -1) * rand(0.7, 1.2);
          this.cracks.push({ pts: [[x, y], [x + Math.cos(ba) * stepL * 0.8, y + Math.sin(ba) * stepL * 0.8]], t: 0 });
        }
      }
      this.cracks.push({ pts, t: 0 });
    }
  }

  kill(dx, dy, ix, iy) {
    this.alive = false;
    this.game.onEnemyKilled(this, dx, dy, ix, iy);
  }

  localShape() { return this.shape; }
  worldPoly() { return transformPoly(this.localShape(), this.x, this.y, this.rot, this.scale * (1 + this.punch * 0.12)); }

  baseUpdate(dt) {
    this.t += dt; this.st += dt;
    this.flash = Math.max(0, this.flash - dt * 7);
    this.punch = Math.max(0, this.punch - dt * 6);
    this.stun = Math.max(0, this.stun - dt);
    if (this.spawnT > 0) this.spawnT = Math.max(0, this.spawnT - dt);
    for (const c of this.cracks) c.t += dt;
    // 접촉 피해
    const p = this.player;
    if (this.contact && this.alive && this.spawnT <= 0 && p && !p.dead && circleRect(this.x, this.y, this.r * 0.85, p.x - p.hw, p.y - p.hh, p.hw * 2, p.hh * 2)) {
      if (p.dashT > 0 && this.game.stats.dashDamage) return;
      p.hurt(1, this.x, this.y);
    }
  }

  seesPlayer(range) {
    const p = this.player;
    if (!p || p.dead) return false;
    const d = len(p.x - this.x, p.y - this.y);
    return d < range && this.game.world.los(this.x, this.y, p.x, p.y);
  }

  // ---- 그리기 ----
  drawBody(ctx, opt = {}) {
    const poly = this.worldPoly();
    const sp = this.spawnT > 0 ? 1 - this.spawnT / 0.6 : 1;
    if (sp < 1) {
      ctx.globalAlpha = sp;
      glow(ctx, this.x, this.y, this.r * 3 * (1.5 - sp), EC.crackHot, (1 - sp));
    }
    const ratio = this.crack / this.crackMax;
    // 금이 많이 갈수록 조각이 살짝 어긋난다
    if (ratio > 0.5 && this.alive) {
      const j = (ratio - 0.5) * 1.2;
      for (const q of poly) { q[0] += rand(-j, j) * 0.6; q[1] += rand(-j, j) * 0.6; }
    }
    glow(ctx, this.x, this.y, this.r * 2.6, opt.coreColor ?? EC.core, 0.18 + 0.25 * ratio + (opt.coreBoost ?? 0));
    facetPoly(ctx, this.x, this.y, poly, opt.base ?? EC.base, opt.light ?? EC.light, { edge: opt.edge ?? 'rgba(255,255,255,0.85)', edgeW: 0.9, spokes: 'rgba(255,255,255,0.12)', contrast: 1 });
    this.drawCracks(ctx);
    // 속 빛
    const cr = (opt.coreR ?? this.r * 0.28) * (1 + 0.15 * Math.sin(this.t * 6));
    glow(ctx, this.x, this.y, cr * 3.2, opt.coreColor ?? EC.core, 0.55 + (opt.coreBoost ?? 0));
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.85})`;
      pathPoly(ctx, poly);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawCracks(ctx) {
    if (!this.cracks.length) return;
    const c = Math.cos(this.rot), s = Math.sin(this.rot), k = this.scale;
    const tf = (p) => [this.x + (p[0] * c - p[1] * s) * k, this.y + (p[0] * s + p[1] * c) * k];
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const cr of this.cracks) {
      const grow = clamp(cr.t / 0.08, 0, 1);
      const n = Math.max(2, Math.ceil(cr.pts.length * grow));
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const [x, y] = tf(cr.pts[i]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      const hot = Math.max(0, 1 - cr.t * 3);
      ctx.strokeStyle = rgba(EC.crack, 0.45);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.strokeStyle = hot > 0 ? `rgba(255,${210 + 45 * hot | 0},${196 + 59 * hot | 0},1)` : EC.crackHot;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ===================== SHARD: 돌진하는 삼각형 =====================
export class Shard extends Enemy {
  constructor(game, x, y, opt) {
    super(game, x, y, opt);
    this.kind = 'shard';
    this.r = 8; this.crackMax = 3; this.frags = 3;
    this.flying = true;
    this.shape = [[11, 0], [-7, -7.5], [-4, 0], [-7, 7.5]];
    this.home = { x, y };
    this.aimA = 0; this.cool = rand(0.3, 1);
    this.body = { x, y, hw: 5, hh: 5, vx: 0, vy: 0 };
  }
  localShape() { return this.shape; }
  kbMul() { return this.state === 'charge' ? 0.4 : 1.2; }
  onHurt() {
    if (this.state === 'aim') { this.setState('recover'); this.stun = 0.3; }
  }
  update(dt) {
    this.baseUpdate(dt);
    const g = this.game, p = this.player;
    this.cool = Math.max(0, this.cool - dt);
    const sees = this.seesPlayer(175);
    if (sees) this.aggro = true;
    const toP = p ? Math.atan2(p.y - this.y, p.x - this.x) : 0;
    switch (this.state) {
      case 'idle': {
        const hx = this.home.x + Math.sin(this.t * 0.8) * 14, hy = this.home.y + Math.sin(this.t * 1.3) * 6;
        this.vx = damp(this.vx, (hx - this.x) * 2, 4, dt);
        this.vy = damp(this.vy, (hy - this.y) * 2, 4, dt);
        this.rot = dampAngle(this.rot, sees ? toP : Math.atan2(this.vy, this.vx + 0.001) * 0.3, 5, dt);
        if (sees && this.cool <= 0 && this.stun <= 0) { this.setState('aim'); this.aimA = toP; g.audio.play('charge', { vol: 0.6, rate: 1.4 }); }
        break;
      }
      case 'aim': {
        // 뒤로 살짝 물러나며 빛을 모은다
        this.aimA = dampAngle(this.aimA, toP, 7, dt);
        this.rot = dampAngle(this.rot, this.aimA, 14, dt);
        this.vx = damp(this.vx, -Math.cos(this.aimA) * 28, 8, dt);
        this.vy = damp(this.vy, -Math.sin(this.aimA) * 28, 8, dt);
        if (this.st > 0.48) {
          this.setState('charge');
          this.vx = Math.cos(this.aimA) * 330; this.vy = Math.sin(this.aimA) * 330;
          g.fx.ring(this.x, this.y, 4, 16, '#ffb4a6', 0.2, 1.2);
          g.audio.play('dash', { vol: 0.55, rate: 0.8 });
        }
        break;
      }
      case 'charge': {
        this.rot = Math.atan2(this.vy, this.vx);
        if (Math.random() < 0.6) g.fx.spark(this.x, this.y, this.rot + Math.PI + rand(-0.3, 0.3), 60, '#ffb4a6', { life: 0.2 });
        if (this.st > 0.55) { this.setState('recover'); }
        break;
      }
      case 'stuck': {
        this.vx = 0; this.vy = 0;
        this.rot += Math.sin(this.st * 60) * 0.02;
        if (this.st > 0.75) { this.setState('recover'); }
        break;
      }
      case 'recover': {
        this.vx = damp(this.vx, 0, 5, dt); this.vy = damp(this.vy, 0, 5, dt);
        if (this.st > 0.5) { this.home = { x: this.x, y: this.y }; this.setState('idle'); this.cool = rand(0.6, 1.1); }
        break;
      }
    }
    // 이동
    const b = this.body;
    b.x = this.x; b.y = this.y; b.vx = this.vx; b.vy = this.vy;
    const res = g.world.moveBody(b, dt);
    this.x = b.x; this.y = b.y;
    if ((res.hitX || res.hitY) && this.state === 'charge') {
      this.setState('stuck');
      g.fx.sparks(this.x, this.y, 8, this.rot + Math.PI, 1, 150, '#ffd2c4');
      g.fx.shake(0.12);
      g.audio.play('land', { vol: 0.9, rate: 1.5 });
    } else if (res.hitX) this.vx = -this.vx * 0.3;
    else if (res.hitY) this.vy = -this.vy * 0.3;
  }
  draw(ctx) {
    if (this.state === 'aim') {
      // 예고선
      const k = this.st / 0.48;
      ctx.strokeStyle = rgba('#ff8a75', 0.15 + 0.35 * k);
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(this.x + Math.cos(this.aimA) * 120, this.y + Math.sin(this.aimA) * 120);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    this.drawBody(ctx, { coreBoost: this.state === 'aim' ? this.st : this.state === 'charge' ? 0.5 : 0 });
  }
}

// ===================== BULWARK: 정면이 단단한 사각형 =====================
export class Bulwark extends Enemy {
  constructor(game, x, y, opt) {
    super(game, x, y, opt);
    this.kind = 'bulwark';
    this.r = 13; this.crackMax = 8; this.frags = 7;
    this.hw = 11; this.hh = 11;
    this.y = y - 11 + 0.01;
    this.facing = opt.facing ?? -1;
    this.face = this.facing; // 보이는 방향 (부드럽게 돈다)
    this.shape = [[-12, -12], [12, -12], [12, 12], [-12, 12]];
    this.behindT = 0;
    this.lift = 0;
  }
  kbMul() { return 0.25; }
  shielded(dx, dy, src) {
    if (this.state === 'turn') return false;
    if (dy > 0.6) return false; // 위에서 내려치면 통한다
    // 공격이 정면에서 들어오면 (공격 방향이 바라보는 방향과 반대)
    return dx * this.facing < -0.25;
  }
  impactPoint(ox, oy) {
    return [this.x + clamp(ox - this.x, -11, 11), this.y + clamp(oy - this.y, -11, 11)];
  }
  update(dt) {
    this.baseUpdate(dt);
    const g = this.game, p = this.player, w = g.world;
    const sees = this.seesPlayer(200);
    if (sees) this.aggro = true;
    this.vy = Math.min(this.vy + 900 * dt, 400);
    const pdx = p ? p.x - this.x : 0;
    const behind = p && sign(pdx) !== this.facing && Math.abs(pdx) < 160 && Math.abs(p.y - this.y) < 60;
    switch (this.state) {
      case 'idle': {
        // 천천히 순찰, 낭떠러지와 벽에서 돈다
        this.vx = damp(this.vx, this.facing * (this.aggro ? 34 : 18), 6, dt);
        const aheadX = this.x + this.facing * (this.hw + 4);
        const footY = this.y + this.hh + 4;
        if (!w.solidAt(aheadX, footY) || w.solidAt(aheadX, this.y)) { this.startTurn(); break; }
        if (behind) this.behindT += dt; else this.behindT = Math.max(0, this.behindT - dt);
        if (this.behindT > 0.85) { this.startTurn(); break; }
        if (p && !behind && sees && Math.abs(pdx) < 62 && Math.abs(p.y - this.y) < 40) {
          this.setState('wind'); g.audio.play('charge', { vol: 0.7, rate: 0.7 });
        }
        break;
      }
      case 'turn': {
        this.vx = damp(this.vx, 0, 10, dt);
        if (this.st > 0.45) { this.facing = -this.facing; this.behindT = 0; this.setState('idle'); }
        break;
      }
      case 'wind': {
        this.vx = damp(this.vx, -this.facing * 20, 8, dt);
        this.lift = ease.outCubic(clamp(this.st / 0.55, 0, 1));
        if (this.st > 0.6) {
          this.setState('slam');
          this.vx = this.facing * 190;
          g.audio.play('swing3', { vol: 0.9, rate: 0.6 });
        }
        break;
      }
      case 'slam': {
        this.lift = Math.max(0, 1 - this.st * 6);
        this.vx = damp(this.vx, 0, 5, dt);
        if (this.st > 0.12 && !this.slammed) {
          this.slammed = true;
          g.fx.shake(0.25, [this.facing, 0]);
          g.audio.play('slam', { vol: 0.5 });
          const fx = this.x + this.facing * 18;
          g.fx.sparks(fx, this.y + this.hh, 10, this.facing > 0 ? -0.3 : Math.PI + 0.3, 0.5, 200, '#ffd2c4');
          g.fx.ring(fx, this.y + this.hh, 3, 30, '#ff8a75', 0.3, 1.5);
          // 앞쪽 피해 범위
          if (p && !p.dead && Math.abs(p.x - fx) < 26 && Math.abs(p.y - this.y) < 26) p.hurt(1, this.x, this.y);
        }
        if (this.st > 0.75) { this.slammed = false; this.setState('idle'); }
        break;
      }
    }
    const res = w.moveBody(this, dt);
    if (res.hitX && this.state === 'idle') this.startTurn();
  }
  startTurn() {
    if (this.state === 'turn') return;
    this.setState('turn');
  }
  draw(ctx) {
    const turnK = this.state === 'turn' ? ease.inOutCubic(clamp(this.st / 0.45, 0, 1)) : 0;
    const face = this.state === 'turn' ? lerp(this.facing, -this.facing, turnK) : this.facing;
    this.scale = 1;
    this.rot = this.state === 'wind' ? -this.facing * 0.18 * this.lift : this.state === 'slam' ? this.facing * 0.1 * this.lift : 0;
    const yOff = -this.lift * 6;
    this.y += yOff;
    this.drawBody(ctx, { coreBoost: this.state === 'wind' ? this.st : 0 });
    // 방패 판: 바라보는 쪽에 두꺼운 밝은 면
    const sx = this.x + face * 13;
    const w = 5 * Math.abs(face);
    if (Math.abs(face) > 0.05) {
      const c = Math.cos(this.rot), s = Math.sin(this.rot);
      const pts = [[face * 10, -15], [face * 10 + face * w, -12], [face * 10 + face * w, 12], [face * 10, 15]]
        .map(([px, py]) => [this.x + px * c - py * s, this.y + px * s + py * c]);
      ctx.fillStyle = '#d8e6ee';
      pathPoly(ctx, pts); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.strokeStyle = 'rgba(26,35,49,0.6)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) { ctx.moveTo(pts[0][0] + face * 1, this.y + i * 5); ctx.lineTo(pts[1][0] - face * 0.5, this.y + i * 5 + 1.5); }
      ctx.stroke();
      glow(ctx, sx, this.y, 16, '#bfe9ff', 0.18);
    }
    this.y -= yOff;
  }
}

// ===================== FRACTAL: 부서지면 작게 나뉘는 육각형 =====================
const FR_SIZE = [{ r: 5, crack: 1, frags: 1 }, { r: 8, crack: 2, frags: 1 }, { r: 12, crack: 4, frags: 2 }];
export class Fractal extends Enemy {
  constructor(game, x, y, opt) {
    super(game, x, y, opt);
    this.kind = 'fractal';
    this.size = opt.size ?? 2;
    const S = FR_SIZE[this.size];
    this.r = S.r; this.crackMax = S.crack; this.frags = S.frags;
    this.hw = S.r * 0.8; this.hh = S.r * 0.8;
    if (!opt.keepY) this.y = y - this.hh + 0.01;
    this.shape = regPoly(6, S.r, 0);
    this.cool = rand(0.3, 1.0);
    this.grounded = false;
    this.minor = this.size < 2 && !!opt.child;
  }
  kbMul() { return 1.4 - this.size * 0.2; }
  update(dt) {
    this.baseUpdate(dt);
    const g = this.game, p = this.player;
    const sees = this.seesPlayer(190);
    if (sees) this.aggro = true;
    this.vy = Math.min(this.vy + 800 * dt, 420);
    switch (this.state) {
      case 'idle':
        if (this.grounded) this.vx = damp(this.vx, 0, 8, dt);
        this.cool -= dt;
        if (this.grounded && this.cool <= 0 && (this.aggro || Math.random() < 0.01)) this.setState('crouch');
        break;
      case 'crouch':
        this.vx = damp(this.vx, 0, 12, dt);
        if (this.st > 0.32 - this.size * 0.02) {
          const dir = p && this.aggro ? sign(p.x - this.x) || 1 : (Math.random() < 0.5 ? -1 : 1);
          const dist = p ? clamp(Math.abs(p.x - this.x), 30, 120) : 50;
          this.vx = dir * dist * (1.25 + (2 - this.size) * 0.25);
          this.vy = -(230 + (2 - this.size) * 30);
          this.grounded = false;
          this.setState('hop');
          g.audio.play('land', { vol: 0.5, rate: 1.6 - this.size * 0.2 });
        }
        break;
      case 'hop':
        this.rot += this.vx * dt / this.r;
        break;
    }
    const res = g.world.moveBody(this, dt);
    const was = this.grounded;
    this.grounded = res.ground || g.world.groundBelow(this);
    if (this.grounded && !was && this.state === 'hop') {
      this.setState('idle');
      this.cool = rand(0.45, 0.9);
      g.fx.ring(this.x, this.y + this.hh, 2, 10 + this.size * 4, '#ffd2c4', 0.2, 1);
      // 육각형이 바닥에 맞게 회전 정렬
    }
    if (this.grounded) this.rot = dampAngle(this.rot, Math.round(this.rot / (TAU / 6)) * (TAU / 6), 12, dt);
    if (res.hitX) this.vx = -this.vx * 0.5;
  }
  draw(ctx) {
    this.scale = this.state === 'crouch' ? 1 : 1;
    const sq = this.state === 'crouch' ? ease.outCubic(clamp(this.st / 0.3, 0, 1)) * 0.18 : 0;
    const yOff = sq * this.r * 0.5;
    this.y += yOff;
    const shape0 = this.shape;
    this.shape = shape0.map(([x, y]) => [x * (1 + sq), y * (1 - sq)]);
    this.drawBody(ctx, { coreBoost: sq * 2 });
    // 안쪽 작은 육각형 (자기 닮음)
    if (this.size > 0) {
      const inner = transformPoly(regPoly(6, this.r * 0.45, 0), this.x, this.y, -this.rot * 0.5 + this.t * 0.6);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 0.6;
      pathPoly(ctx, inner); ctx.stroke();
    }
    this.shape = shape0;
    this.y -= yOff;
  }
}

// ===================== ORBIT: 돌던 파편을 쏘는 원 =====================
export class Orbit extends Enemy {
  constructor(game, x, y, opt) {
    super(game, x, y, opt);
    this.kind = 'orbit';
    this.r = 9; this.crackMax = 5; this.frags = 5;
    this.flying = true;
    this.shape = regPoly(12, 9.5, 0);
    this.home = { x, y };
    this.spin = 0;
    this.count = 4;
    this.slots = [true, true, true, true];
    this.regrow = [0, 0, 0, 0];
    this.cool = rand(1.5, 2.5);
    this.body = { x, y, hw: 8, hh: 8, vx: 0, vy: 0 };
    this.fired = 0;
  }
  kbMul() { return 0.7; }
  orbPos(i) {
    const a = this.spin + (i / this.count) * TAU;
    return [this.x + Math.cos(a) * 21, this.y + Math.sin(a) * 21, a];
  }
  update(dt) {
    this.baseUpdate(dt);
    const g = this.game, p = this.player;
    const sees = this.seesPlayer(200);
    if (sees) this.aggro = true;
    // 플레이어와 거리를 두고 떠 있다
    let tx = this.home.x + Math.sin(this.t * 0.6) * 18, ty = this.home.y + Math.sin(this.t * 1.1) * 8;
    if (this.aggro && p) {
      const dx = this.x - p.x, dy = this.y - p.y, d = len(dx, dy) || 1;
      const want = 105;
      tx = p.x + (dx / d) * want; ty = p.y - 40 + Math.sin(this.t) * 10;
      tx = lerp(tx, this.home.x, 0.35); ty = lerp(ty, this.home.y, 0.3);
    }
    const sp = this.state === 'align' ? 1 : 2.2;
    this.vx = damp(this.vx, clamp((tx - this.x) * sp, -70, 70), 3, dt);
    this.vy = damp(this.vy, clamp((ty - this.y) * sp, -70, 70), 3, dt);

    switch (this.state) {
      case 'idle':
        this.spin += dt * 2.1;
        this.cool -= dt;
        if (this.aggro && sees && this.cool <= 0 && this.slots.some((s) => s)) {
          this.setState('align'); g.audio.play('charge', { vol: 0.6 });
        }
        break;
      case 'align': {
        // 남은 파편이 플레이어 쪽으로 모인다
        const toP = p ? Math.atan2(p.y - this.y, p.x - this.x) : 0;
        this.spin = dampAngle(this.spin, toP, 5, dt);
        if (this.st > 0.65) { this.setState('fire'); this.fired = 0; }
        break;
      }
      case 'fire': {
        const idxs = this.slots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
        if (idxs.length && this.st > this.fired * 0.13) {
          const i = idxs[0];
          this.slots[i] = false;
          this.regrow[i] = 0;
          const [ox, oy] = this.orbPos(i);
          const tx2 = p ? p.x : ox, ty2 = p ? p.y : oy;
          const d = len(tx2 - ox, ty2 - oy) || 1;
          g.spawnBolt(ox, oy, ((tx2 - ox) / d) * 215, ((ty2 - oy) / d) * 215);
          this.fired++;
          g.audio.play('swing1', { vol: 0.7, rate: 1.4 });
        }
        if (!idxs.length) { this.setState('idle'); this.cool = 3.2; }
        break;
      }
    }
    // 빈 자리는 천천히 다시 자란다
    for (let i = 0; i < this.count; i++) {
      if (!this.slots[i] && this.state === 'idle') {
        this.regrow[i] += dt;
        if (this.regrow[i] > 2.2 + i * 0.35) { this.slots[i] = true; g.fx.glowPuff(...this.orbPos(i).slice(0, 2), 10, '#ffb4a6', 0.3); }
      }
    }
    const b = this.body;
    b.x = this.x; b.y = this.y; b.vx = this.vx; b.vy = this.vy;
    g.world.moveBody(b, dt);
    this.x = b.x; this.y = b.y;
    // 궤도 파편 접촉
    if (p && !p.dead) {
      for (let i = 0; i < this.count; i++) {
        if (!this.slots[i]) continue;
        const [ox, oy] = this.orbPos(i);
        if (circleRect(ox, oy, 3.5, p.x - p.hw, p.y - p.hh, p.hw * 2, p.hh * 2)) p.hurt(1, ox, oy);
      }
    }
  }
  // 궤도 파편도 칠 수 있다 (한 번에 깨짐)
  hurtTest(ox, oy, ang, half, range) {
    if (!this.alive || this.spawnT > 0) return false;
    if (sectorCircle(ox, oy, ang, half, range, this.x, this.y, this.r)) return true;
    for (let i = 0; i < this.count; i++) {
      if (!this.slots[i]) continue;
      const [px, py] = this.orbPos(i);
      if (sectorCircle(ox, oy, ang, half, range, px, py, 4)) { this._orbHit = i; return true; }
    }
    return false;
  }
  takeHit(dmg, dx, dy, ix, iy, src, heavy) {
    if (this._orbHit != null) {
      const i = this._orbHit; this._orbHit = null;
      // 본체도 범위 안이면 본체를 친다
      const p = this.player;
      if (!(p && sectorCircle(p.x, p.y, Math.atan2(dy, dx), 1.3, 40 * this.game.stats.rangeMul, this.x, this.y, this.r))) {
        this.slots[i] = false; this.regrow[i] = -1.5;
        const [px, py] = this.orbPos(i);
        this.game.fx.shatter(transformPoly([[4, 0], [-3, -3], [-3, 3]], px, py, 0), px, py, dx, dy, { cuts: 3, fill: '#ffd2c4', edge: '#fff', glow: '#ff8a75', power: 0.6, flashR: 14, sparks: 5 });
        this.game.audio.play('shatter3', { vol: 0.5, rate: 1.5 });
        this.game.spawnFrags(px, py, 1);
        this.game.hitstop(0.035);
        return 'hit';
      }
    }
    return super.takeHit(dmg, dx, dy, ix, iy, src, heavy);
  }
  draw(ctx) {
    // 궤도 선
    ctx.strokeStyle = 'rgba(255,180,166,0.18)';
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(this.x, this.y, 21, 0, TAU); ctx.stroke();
    this.rot = this.t * 0.5;
    this.drawBody(ctx, { coreBoost: this.state === 'align' ? 0.6 : 0, coreR: 4 });
    // 안쪽 고리
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(this.x, this.y, 5, 0, TAU); ctx.stroke();
    for (let i = 0; i < this.count; i++) {
      const [ox, oy, a] = this.orbPos(i);
      if (!this.slots[i]) {
        const k = clamp(this.regrow[i] / 2.2, 0, 1);
        if (k > 0) { ctx.fillStyle = `rgba(255,180,166,${k * 0.3})`; ctx.fillRect(ox - 1, oy - 1, 2, 2); }
        continue;
      }
      const pts = transformPoly([[4.5, 0], [-3, -3.2], [-3, 3.2]], ox, oy, this.state === 'idle' ? a + Math.PI / 2 : this.spin);
      facetPoly(ctx, ox, oy, pts, '#3a2630', '#ffe6df', { edge: 'rgba(255,255,255,0.9)', edgeW: 0.7 });
      glow(ctx, ox, oy, 8, '#ff8a75', this.state === 'align' ? 0.6 : 0.25);
    }
  }
}

// ===================== 적 탄환 (궤도 파편) =====================
export class Bolt {
  constructor(game, x, y, vx, vy, opt = {}) {
    this.game = game; this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.r = opt.r ?? 3.5; this.life = opt.life ?? 2.2; this.alive = true; this.t = 0;
    this.color = opt.color ?? '#ff8a75';
    this.big = !!opt.big;
    this.minor = true;
    this.grav = opt.grav ?? 0;
  }
  hurtTest(ox, oy, ang, half, range) { return this.alive && sectorCircle(ox, oy, ang, half, range, this.x, this.y, this.r + 2); }
  overlapsCircle(x, y, r) { return this.alive && len(this.x - x, this.y - y) < this.r + r; }
  takeHit(dmg, dx, dy) {
    this.alive = false;
    const g = this.game;
    g.fx.sparks(this.x, this.y, 7, Math.atan2(dy, dx), 0.9, 180, '#ffd2c4');
    g.fx.glowPuff(this.x, this.y, 14, this.color, 0.2);
    g.audio.play('hit2', { vol: 0.5, rate: 1.5 });
    g.hitstop(0.03);
    return 'hit';
  }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    this.vy += this.grav * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (this.t > this.life || g.world.solidAt(this.x, this.y)) {
      this.alive = false;
      g.fx.sparks(this.x, this.y, 5, Math.atan2(-this.vy, -this.vx), 1, 120, this.color);
      return;
    }
    if (p && !p.dead && circleRect(this.x, this.y, this.r, p.x - p.hw, p.y - p.hh, p.hw * 2, p.hh * 2)) {
      if (p.hurt(1, this.x, this.y)) this.alive = false;
    }
  }
  draw(ctx) {
    const a = Math.atan2(this.vy, this.vx);
    glow(ctx, this.x, this.y, this.r * 4, this.color, 0.5);
    ctx.strokeStyle = rgba(this.color, 0.5);
    ctx.lineWidth = this.r * 0.9;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(this.x - Math.cos(a) * this.r * 4, this.y - Math.sin(a) * this.r * 4); ctx.stroke();
    const pts = transformPoly([[this.r * 1.4, 0], [-this.r, -this.r], [-this.r, this.r]], this.x, this.y, a);
    facetPoly(ctx, this.x, this.y, pts, '#3a2630', '#fff1ec', { edge: '#ffffff', edgeW: 0.6 });
  }
}

// 플레이어의 파동 (공격 3단계 성장)
export class Wave {
  constructor(game, x, y, dx, dy) {
    this.game = game; this.x = x; this.y = y; this.dx = dx; this.dy = dy;
    this.t = 0; this.life = 0.38; this.alive = true; this.hit = new Set();
  }
  update(dt) {
    const g = this.game;
    this.t += dt;
    this.x += this.dx * 260 * dt; this.y += this.dy * 260 * dt;
    if (this.t > this.life || g.world.solidAt(this.x, this.y)) { this.alive = false; return; }
    for (const t of g.targets()) {
      if (this.hit.has(t) || t === this) continue;
      if (t.overlapsCircle && t.overlapsCircle(this.x, this.y, 10)) {
        this.hit.add(t);
        t.takeHit(1 * g.stats.dmgMul, this.dx, this.dy, this.x, this.y, 'wave');
      }
    }
  }
  draw(ctx) {
    const k = this.t / this.life;
    const a = Math.atan2(this.dy, this.dx);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(200,255,248,${1 - k})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(this.x - this.dx * 8, this.y - this.dy * 8, 12, a - 0.9, a + 0.9); ctx.stroke();
    ctx.strokeStyle = `rgba(120,240,225,${(1 - k) * 0.5})`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(this.x - this.dx * 10, this.y - this.dy * 10, 12, a - 0.7, a + 0.7); ctx.stroke();
    ctx.restore();
  }
}

export function makeEnemy(game, type, x, y, opt = {}) {
  switch (type) {
    case 'shard': return new Shard(game, x, y, opt);
    case 'bulwark': return new Bulwark(game, x, y, opt);
    case 'fractal': return new Fractal(game, x, y, opt);
    case 'orbit': return new Orbit(game, x, y, opt);
  }
  return null;
}
