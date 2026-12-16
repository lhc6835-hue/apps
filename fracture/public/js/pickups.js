// 파편(성장 에너지), 회복 조각, 그리고 방 안의 상호작용 물체들
import { TAU, rand, len, damp, clamp, ease, rgba, lerp, transformPoly, regPoly } from './math.js';
import { CrackNet, CRACK_STYLE } from './crack.js';
import { glow, facetPoly, pathPoly, text, diamond } from './render.js';

export class Fragment {
  constructor(game, x, y, opt = {}) {
    this.game = game;
    this.x = x; this.y = y;
    const a = opt.ang ?? rand(-Math.PI * 0.95, -Math.PI * 0.05);
    const sp = opt.speed ?? rand(70, 190);
    this.vx = Math.cos(a) * sp + (opt.vx ?? 0); this.vy = Math.sin(a) * sp + (opt.vy ?? 0);
    this.t = 0; this.alive = true;
    this.heal = !!opt.heal;
    this.value = opt.value ?? 1;
    this.rot = rand(0, TAU); this.vr = rand(-8, 8);
    this.delay = opt.delay ?? rand(0.25, 0.45);
    this.s = this.heal ? 3.2 : rand(1.8, 2.6);
  }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    this.rot += this.vr * dt;
    if (!p || p.dead) { this.vx *= 0.95; this.vy *= 0.95; this.x += this.vx * dt; this.y += this.vy * dt; return; }
    const dx = p.x - this.x, dy = p.y - this.y, d = len(dx, dy) || 1;
    const mag = g.stats.magnet;
    if (this.t > this.delay && (d < mag || this.t > 2.6)) {
      // 끌려간다: 점점 빨라지는 유도
      const k = clamp((this.t - this.delay) * 2.2, 0, 1);
      const sp = lerp(120, 520, k);
      this.vx = damp(this.vx, (dx / d) * sp, 9, dt);
      this.vy = damp(this.vy, (dy / d) * sp, 9, dt);
    } else {
      this.vx *= Math.exp(-2.6 * dt); this.vy *= Math.exp(-2.6 * dt);
      this.vy += Math.sin(this.t * 4 + this.rot) * 8 * dt;
    }
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (d < 8 && this.t > this.delay * 0.6) {
      this.alive = false;
      g.absorb(this);
    }
  }
  draw(ctx) {
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 10);
    if (this.heal) {
      glow(ctx, this.x, this.y, 12, '#ffffff', 0.45 * pulse);
      ctx.fillStyle = '#ffffff';
      diamond(ctx, this.x, this.y, this.s);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,240,225,0.9)'; ctx.lineWidth = 0.6; ctx.stroke();
      return;
    }
    glow(ctx, this.x, this.y, 8, '#46e0d0', 0.45 * pulse);
    const pts = transformPoly([[this.s, 0], [-this.s * 0.7, -this.s * 0.8], [-this.s * 0.5, this.s * 0.9]], this.x, this.y, this.rot);
    ctx.fillStyle = '#dffffa';
    pathPoly(ctx, pts); ctx.fill();
  }
}

// ---------- 고정 물체 ----------
// 공명석(체크포인트): 닿으면 저장하고 회복
export class Checkpoint {
  constructor(game, x, y, opt) {
    this.game = game; this.x = x; this.y = y; this.cid = opt.cid;
    this.t = 0; this.lit = 0;
    this.active = game.save.checkpoint === this.cid;
    this.lit = this.active ? 1 : 0;
    this.touched = false;
  }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    this.lit = damp(this.lit, this.active ? 1 : 0, 3, dt);
    if (!p || p.dead) return;
    const near = Math.abs(p.x - this.x) < 18 && Math.abs(p.y - (this.y - 20)) < 30;
    if (near && !this.touched) {
      this.touched = true;
      g.activateCheckpoint(this);
    }
    if (!near) this.touched = false;
  }
  draw(ctx) {
    const x = this.x, y = this.y;
    const L = this.lit;
    // 바닥 받침
    ctx.fillStyle = '#16384a';
    ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x - 9, y - 4); ctx.lineTo(x + 9, y - 4); ctx.lineTo(x + 14, y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba('#74f4e2', 0.6); ctx.lineWidth = 0.8; ctx.stroke();
    // 떠 있는 길쭉한 결정
    const fy = y - 26 + Math.sin(this.t * 1.6) * 2;
    glow(ctx, x, fy, 40, '#46e0d0', 0.15 + L * 0.35);
    const pts = [[x, fy - 14], [x + 5, fy - 2], [x + 3, fy + 12], [x - 3, fy + 12], [x - 5, fy - 2]];
    facetPoly(ctx, x, fy, pts, L > 0.5 ? '#0e5a5e' : '#13293a', L > 0.5 ? '#e6fffb' : '#7aa7b4', { edge: rgba('#e6fffb', 0.5 + L * 0.5), edgeW: 0.8 });
    // 주위를 도는 작은 고리
    ctx.strokeStyle = rgba('#bff7f0', 0.2 + L * 0.5);
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.ellipse(x, fy, 12, 3.5, 0, 0, TAU); ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = this.t * 1.4 + (i / 3) * TAU;
      const px = x + Math.cos(a) * 12, py = fy + Math.sin(a) * 3.5;
      ctx.fillStyle = rgba('#e6fffb', 0.3 + L * 0.7);
      ctx.fillRect(px - 1, py - 1, 2, 2);
    }
  }
}

// 파편 저장소: 치면 한꺼번에 쏟아진다
export class Cache {
  constructor(game, x, y, opt) {
    this.game = game; this.x = x; this.y = y - 9; this.n = opt.n ?? 12; this.key = opt.key;
    this.r = 9; this.hp = 3; this.alive = true; this.t = 0; this.flash = 0;
    this.net = new CrackNet(regPoly(5, 9), { w: 0.5 });
    this.minor = true;
  }
  hurtTest(ox, oy, ang, half, range) {
    const dx = this.x - ox, dy = this.y - oy, d = len(dx, dy);
    if (d > range + this.r) return false;
    return Math.abs(((Math.atan2(dy, dx) - ang + Math.PI * 3) % TAU) - Math.PI) <= half + 0.4;
  }
  overlapsCircle(x, y, r) { return len(this.x - x, this.y - y) < this.r + r; }
  takeHit(dmg, dx, dy, ix, iy) {
    const g = this.game;
    this.hp -= 1; this.flash = 1;
    {
      const rot = this.t * 0.3, lx = ix - this.x, ly = iy - this.y, k1 = Math.cos(-rot), k2 = Math.sin(-rot);
      this.net.hit(lx * k1 - ly * k2, lx * k2 + ly * k1, 1 + (3 - this.hp) * 0.4, Math.atan2(dy, dx) - rot);
    }
    g.fx.sparks(this.x, this.y, 6, Math.atan2(dy, dx), 1, 160, '#bff7f0');
    g.audio.play('hit1', { rate: 1.3 });
    g.spawnFrags(this.x, this.y, 2);
    if (this.hp <= 0) {
      this.alive = false;
      g.fx.shatter(transformPoly(regPoly(5, 10), 0, 0, 0).map(([a, b]) => [a + this.x, b + this.y]), this.x, this.y, dx, dy, { cuts: 6, fill: '#a7f3ea', edge: '#fff', glow: '#46e0d0', power: 0.8 });
      g.spawnFrags(this.x, this.y, this.n);
      g.audio.play('shatter2', { rate: 1.2 });
      g.markTaken(this.key);
      g.hitstop(0.06);
    } else g.hitstop(0.03);
    return 'hit';
  }
  update(dt) { this.t += dt; this.flash = Math.max(0, this.flash - dt * 6); this.net.update(dt); }
  draw(ctx) {
    const y = this.y + Math.sin(this.t * 2) * 1.2;
    glow(ctx, this.x, y, 26, '#46e0d0', 0.35);
    const pts = transformPoly(regPoly(5, 9), this.x, y, this.t * 0.3);
    facetPoly(ctx, this.x, y, pts, '#0f4b52', '#c9fff6', { edge: '#e6fffb', edgeW: 0.8, spokes: 'rgba(255,255,255,0.3)' });
    this.net.draw(ctx, this.x, y, this.t * 0.3, 1, CRACK_STYLE.crystal);
    if (this.flash) { ctx.fillStyle = `rgba(255,255,255,${this.flash})`; pathPoly(ctx, pts); ctx.fill(); }
  }
}

// 기억 조각 (ORIGIN의 기록) — 닿으면 문장이 떠오른다
export class Memory {
  constructor(game, x, y, opt) {
    this.game = game; this.x = x; this.y = y - 12; this.idx = opt.idx; this.key = opt.key;
    this.t = rand(0, 5); this.taken = false; this.k = 0;
  }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    if (this.taken) { this.k += dt; return; }
    if (p && !p.dead && Math.abs(p.x - this.x) < 12 && Math.abs(p.y - this.y) < 16) {
      this.taken = true;
      g.readMemory(this);
    }
  }
  get alive() { return !this.taken || this.k < 0.6; }
  draw(ctx) {
    const a = this.taken ? 1 - this.k / 0.6 : 1;
    const y = this.y + Math.sin(this.t * 1.8) * 2.5;
    ctx.globalAlpha = a;
    glow(ctx, this.x, y, 22, '#ffd98a', 0.4);
    // 고리 안의 원 (ORIGIN의 문양)
    ctx.strokeStyle = 'rgba(255,230,170,0.9)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(this.x, y, 6, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(this.x, y, 3.2, this.t, this.t + 4.2); ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(this.x - 1, y - 1, 2, 2);
    for (let i = 0; i < 4; i++) {
      const aa = this.t * 0.7 + (i / 4) * TAU;
      ctx.fillRect(this.x + Math.cos(aa) * 9 - 0.6, y + Math.sin(aa) * 9 - 0.6, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;
  }
}

// 틈의 사당: 위상 능력을 준다
export class Shrine {
  constructor(game, x, y, opt) {
    this.game = game; this.x = x; this.y = y; this.ability = opt.ability; this.t = 0;
    this.done = game.save.abilities.includes(opt.ability);
    this.k = this.done ? 1 : 0;
  }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    if (!this.done && p && !p.dead && Math.abs(p.x - this.x) < 16 && Math.abs(p.y - (this.y - 12)) < 26) {
      this.done = true;
      g.grantAbility(this);
    }
    if (this.done) this.k = Math.min(1, this.k + dt * 0.5);
  }
  draw(ctx) {
    const x = this.x, y = this.y;
    // 두 개의 기울어진 판 사이에 갈라진 빛
    const open = this.k;
    const gap = 3 + open * 4;
    glow(ctx, x, y - 22, 46, '#c3a4ff', 0.25 + (1 - open) * 0.2);
    for (const s of [-1, 1]) {
      const pts = [[x + s * gap, y], [x + s * (gap + 9), y], [x + s * (gap + 5), y - 40], [x + s * gap, y - 46]];
      facetPoly(ctx, x + s * (gap + 4), y - 22, pts, '#1f1a3a', '#cdb8ff', { edge: 'rgba(230,220,255,0.8)', edgeW: 0.8 });
    }
    if (!this.done) {
      ctx.strokeStyle = `rgba(230,215,255,${0.6 + 0.4 * Math.sin(this.t * 5)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y - 44);
      for (let i = 1; i <= 6; i++) ctx.lineTo(x + Math.sin(i * 2.1 + this.t * 3) * 1.5, y - 44 + i * 7.3);
      ctx.stroke();
    }
  }
}

// 균열 너머로 가는 틈 (1지역 끝)
export class Rift {
  constructor(game, x, y) { this.game = game; this.x = x; this.y = y - 24; this.t = 0; this.used = false; }
  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    if (!this.used && p && !p.dead && Math.abs(p.x - this.x) < 16 && Math.abs(p.y - this.y) < 34) {
      this.used = true;
      g.enterRift();
    }
  }
  draw(ctx) {
    const x = this.x, y = this.y;
    glow(ctx, x, y, 70, '#ffd98a', 0.3);
    glow(ctx, x, y, 30, '#ffffff', 0.4);
    ctx.strokeStyle = 'rgba(255,245,220,0.95)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y - 30);
    for (let i = 1; i <= 10; i++) ctx.lineTo(x + Math.sin(i * 1.9 + this.t * 2.2) * (3 + Math.sin(i) * 2), y - 30 + i * 6);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = this.t * 0.8 + i;
      const r = 14 + (i % 3) * 7;
      ctx.fillStyle = 'rgba(255,240,200,0.8)';
      ctx.fillRect(x + Math.cos(a) * r - 1, y + Math.sin(a * 1.3) * 26 - 1, 2, 2);
    }
  }
}
