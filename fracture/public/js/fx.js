// 파편, 불꽃, 빛, 고리 이펙트와 화면 흔들림
import { TAU, rand, clipPoly, polyCentroid, polyArea, choose, clamp, lerp } from './math.js';
import { glow, pathPoly } from './render.js';

export class FX {
  constructor() {
    this.parts = [];   // 일반 입자 (월드 공간)
    this.top = [];     // 위에 그리는 것 (고리, 섬광)
    this.trauma = 0;
    this.shakeX = 0; this.shakeY = 0; this.shakeT = 0;
    this.flash = 0; this.flashColor = '#ffffff';
    this.kick = { x: 0, y: 0 }; // 방향성 흔들림
  }

  shake(amount, dir) {
    this.trauma = Math.min(1, this.trauma + amount);
    if (dir) { this.kick.x += dir[0] * amount * 10; this.kick.y += dir[1] * amount * 10; }
  }
  flashScreen(a, color = '#ffffff') { this.flash = Math.max(this.flash, a); this.flashColor = color; }

  update(dt, world) {
    this.shakeT += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma * (this.shakeScale ?? 1);
    this.shakeX = s * 7 * (Math.sin(this.shakeT * 83.1) * 0.6 + Math.sin(this.shakeT * 47.3) * 0.4) + this.kick.x;
    this.shakeY = s * 6 * (Math.sin(this.shakeT * 71.7 + 1.3) * 0.6 + Math.sin(this.shakeT * 39.9) * 0.4) + this.kick.y;
    this.kick.x *= Math.exp(-dt * 18); this.kick.y *= Math.exp(-dt * 18);
    this.flash = Math.max(0, this.flash - dt * 3.2);

    for (const arr of [this.parts, this.top]) {
      for (let i = arr.length - 1; i >= 0; i--) {
        const p = arr[i];
        p.t += dt;
        if (p.t >= p.life) { arr.splice(i, 1); continue; }
        if (p.update) { p.update(p, dt); continue; }
        p.vx *= Math.exp(-(p.drag ?? 0) * dt);
        p.vy *= Math.exp(-(p.drag ?? 0) * dt);
        p.vy += (p.g ?? 0) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.vr) p.rot += p.vr * dt;
        if (p.bounce && world && p.vy > 0 && world.solidAt(p.x, p.y + 1)) {
          p.vy *= -p.bounce; p.vx *= 0.6; p.vr *= 0.5;
          p.y -= 1;
        }
      }
    }
  }

  // ---- 만들기 ----
  spark(x, y, ang, speed, color, opt = {}) {
    this.parts.push({ kind: 'spark', x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, t: 0,
      life: opt.life ?? rand(0.15, 0.3), color, w: opt.w ?? 1.2, len: opt.len ?? 0.035, drag: opt.drag ?? 6, g: opt.g ?? 0 });
  }
  sparks(x, y, n, ang, spread, speed, color, opt = {}) {
    for (let i = 0; i < n; i++) this.spark(x, y, ang + rand(-spread, spread), speed * rand(0.5, 1.2), color, opt);
  }
  mote(x, y, color, opt = {}) {
    this.parts.push({ kind: 'mote', x, y, vx: opt.vx ?? rand(-20, 20), vy: opt.vy ?? rand(-30, -5), t: 0,
      life: opt.life ?? rand(0.4, 0.9), color, r: opt.r ?? rand(0.6, 1.4), drag: opt.drag ?? 2, g: opt.g ?? 0, glow: opt.glow ?? 0 });
  }
  glowPuff(x, y, r, color, life = 0.3, alpha = 1, top = false) {
    (top ? this.top : this.parts).push({ kind: 'glow', x, y, vx: 0, vy: 0, t: 0, life, r, color, alpha });
  }
  ring(x, y, r0, r1, color, life = 0.35, w = 2, top = true) {
    (top ? this.top : this.parts).push({ kind: 'ring', x, y, vx: 0, vy: 0, t: 0, life, r0, r1, color, w });
  }
  tri(x, y, opt = {}) {
    const s = opt.size ?? rand(1.5, 3.5);
    const pts = [[0, -s], [s * 0.9, s * 0.7], [-s * 0.9, s * 0.6]];
    const a = opt.ang ?? rand(0, TAU), sp = opt.speed ?? rand(40, 160);
    this.parts.push({ kind: 'piece', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: rand(0, TAU), vr: rand(-12, 12),
      t: 0, life: opt.life ?? rand(0.5, 1.0), pts, fill: opt.fill ?? '#bff7f0', edge: opt.edge ?? null, g: opt.g ?? 260,
      drag: opt.drag ?? 1.5, bounce: opt.bounce ?? 0.35, glowC: opt.glow ?? null });
  }

  // 볼록 다각형(월드 좌표)을 충격점 기준 부채꼴로 쪼개 날린다
  shatter(poly, ix, iy, dirx, diry, opt = {}) {
    const cuts = opt.cuts ?? 7;
    const c = polyCentroid(poly);
    const px = ix ?? c[0], py = iy ?? c[1];
    // 충격점은 다각형 안쪽으로 살짝 당긴다
    const ox = lerp(px, c[0], 0.45), oy = lerp(py, c[1], 0.45);
    const base = rand(0, TAU);
    const angs = [];
    for (let i = 0; i < cuts; i++) angs.push(base + (i / cuts) * TAU + rand(-0.25, 0.25));
    const pieces = [];
    for (let i = 0; i < cuts; i++) {
      const a0 = angs[i], a1 = angs[(i + 1) % cuts] + (i === cuts - 1 ? TAU : 0);
      // 부채꼴 = 두 반평면의 교집합
      let p = poly.map((q) => [q[0] - ox, q[1] - oy]);
      p = clipPoly(p, Math.sin(a0), -Math.cos(a0), 0); // a0 반직선에서 a1 쪽으로 도는 영역
      if (p.length < 3) continue;
      p = clipPoly(p, -Math.sin(a1), Math.cos(a1), 0);
      if (p.length < 3) continue;
      // 반쯤은 한 번 더 가로로 자른다
      if (Math.random() < (opt.split ?? 0.55)) {
        const mid = (a0 + a1) / 2, r = rand(3, 7) * (opt.scale ?? 1);
        const nx = Math.cos(mid), ny = Math.sin(mid);
        const inner = clipPoly(p, nx, ny, r), outer = clipPoly(p, -nx, -ny, -r);
        if (inner.length >= 3) pieces.push(inner);
        if (outer.length >= 3) pieces.push(outer);
      } else pieces.push(p);
    }
    const power = opt.power ?? 1;
    for (const pc of pieces) {
      if (polyArea(pc) < 0.6) continue;
      const cc = polyCentroid(pc);
      const local = pc.map((q) => [q[0] - cc[0], q[1] - cc[1]]);
      const dl = Math.hypot(cc[0], cc[1]) || 1;
      const out = rand(60, 150) * power;
      const vx = (cc[0] / dl) * out + dirx * rand(60, 160) * power;
      const vy = (cc[1] / dl) * out + diry * rand(60, 160) * power - rand(40, 110) * power;
      this.parts.push({
        kind: 'piece', x: ox + cc[0], y: oy + cc[1], vx, vy, rot: 0, vr: rand(-10, 10) * (opt.spin ?? 1),
        t: 0, life: rand(0.7, 1.25) * (opt.lifeMul ?? 1), pts: local, fill: opt.fill ?? '#dfe9f0', edge: opt.edge ?? '#ffffff',
        g: opt.g ?? 380, drag: 1.2, bounce: 0.3, glowC: opt.glow ?? null, fadeFill: opt.fadeFill ?? null,
      });
    }
    // 가운데 빛과 가는 불꽃
    if (opt.glow) {
      this.glowPuff(ox, oy, (opt.flashR ?? 34), opt.glow, 0.32, 1, true);
      this.sparks(ox, oy, opt.sparks ?? 14, Math.atan2(diry, dirx), Math.PI, 260 * power, opt.glow, { life: 0.35, len: 0.04 });
    }
  }

  // ---- 그리기 ----
  draw(ctx, layer = 'parts') {
    const arr = layer === 'top' ? this.top : this.parts;
    for (const p of arr) {
      const k = p.t / p.life;
      switch (p.kind) {
        case 'spark': {
          const a = 1 - k;
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = a;
          ctx.lineWidth = p.w * (1 - k * 0.5);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * p.len, p.y - p.vy * p.len);
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'mote': {
          const a = Math.sin(Math.min(1, k * 3) * Math.PI / 2) * (1 - k);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = a;
          ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
          ctx.globalAlpha = 1;
          if (p.glow) glow(ctx, p.x, p.y, p.glow, p.color, a * 0.5);
          break;
        }
        case 'glow': {
          glow(ctx, p.x, p.y, p.r * (0.7 + k * 0.5), p.color, p.alpha * (1 - k) * (1 - k));
          break;
        }
        case 'ring': {
          const e = 1 - Math.pow(1 - k, 3);
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = (1 - k);
          ctx.lineWidth = p.w * (1 - k * 0.7);
          ctx.beginPath();
          ctx.arc(p.x, p.y, lerp(p.r0, p.r1, e), 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'piece': {
          const fade = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
          const c = Math.cos(p.rot), s = Math.sin(p.rot);
          ctx.globalAlpha = fade;
          ctx.beginPath();
          for (let i = 0; i < p.pts.length; i++) {
            const q = p.pts[i];
            const x = p.x + q[0] * c - q[1] * s, y = p.y + q[0] * s + q[1] * c;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fillStyle = p.fill;
          ctx.fill();
          if (p.edge) { ctx.strokeStyle = p.edge; ctx.lineWidth = 0.7; ctx.globalAlpha = fade * (1 - k * 0.6); ctx.stroke(); }
          ctx.globalAlpha = 1;
          if (p.glowC && k < 0.35) glow(ctx, p.x, p.y, 7, p.glowC, (0.35 - k) * 1.6);
          break;
        }
        case 'custom':
          p.draw(ctx, p, k);
          break;
      }
    }
  }
}
