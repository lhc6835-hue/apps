// 균열 그물: 충격점에서 금이 뻗어 나가고, 가지를 치고, 가장자리나 다른 금에 닿으면 멈춘다.
// 모든 좌표는 몸의 로컬 좌표. 그릴 때 몸의 위치·회전·크기를 받아 몸 모양 안으로 잘라 그린다.
import { clamp, lerp, pointInPoly } from './math.js';

const TAU = Math.PI * 2;

// 재질별 색
export const CRACK_STYLE = {
  // 어두운 몸 + 붉은 속빛 (적, 보스)
  ember: { gap: '6,7,11', glow: '255,107,90', line: '255,138,112', hot: '255,246,240', rim: '255,255,255', glowA: 0.85, rimA: 0.55 },
  // 보스 코어: 속이 더 뜨겁다
  core: { gap: '24,6,8', glow: '255,120,96', line: '255,190,170', hot: '255,255,255', rim: '255,240,235', glowA: 0.8, rimA: 0.45 },
  // 청록 결정 (상자)
  crystal: { gap: '3,30,36', glow: '70,224,208', line: '191,247,240', hot: '255,255,255', rim: '230,255,251', glowA: 0.55, rimA: 0.55 },
  // 바위 벽
  rock: { gap: '1,4,8', glow: '95,230,214', line: '116,244,226', hot: '230,255,251', rim: '116,244,226', glowA: 0.3, rimA: 0.22 },
};

function segHit(ax, ay, bx, by, cx, cy, dx, dy) {
  // 선분 ab 와 cd 의 교점 (ab 위의 비율 t, cd 위의 비율 u)
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = cx - ax, qy = cy - ay;
  const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
  if (t <= 1e-4 || t > 1 || u < 0 || u > 1) return null;
  return t;
}
function angLerp(a, b, k) {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * k;
}

export class CrackNet {
  // poly: 로컬 다각형, opt.R: 대략적인 반지름, opt.w: 큰 금의 굵기, opt.rng: 난수
  constructor(poly, opt = {}) {
    this.poly = poly;
    this.R = opt.R ?? Math.max(...poly.map(([x, y]) => Math.hypot(x, y)));
    this.w = opt.w ?? clamp(this.R * 0.065, 0.45, 1.4);
    this.rng = opt.rng ?? Math.random;
    this.speed = opt.speed ?? Math.max(150, this.R * 15); // 금이 번지는 속도 (단위/초)
    this.br = []; // 갈래: { pts, ws, ts, heat }
    this.tips = [];
    this.impacts = [];
    this.chips = [];
    this.t = 0;
  }
  r(a, b) { return a + (b - a) * this.rng(); }
  update(dt) { this.t += dt; }
  get empty() { return this.br.length === 0; }

  inside(x, y) {
    if (pointInPoly(x, y, this.poly)) return [x, y];
    for (let k = 0.9; k > 0; k -= 0.1) if (pointInPoly(x * k, y * k, this.poly)) return [x * k, y * k];
    return [0, 0];
  }
  edgePoint(a) {
    const P = this.poly, ex = Math.cos(a) * this.R * 3, ey = Math.sin(a) * this.R * 3;
    let best = 1;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      const t = segHit(0, 0, ex, ey, p[0], p[1], q[0], q[1]);
      if (t != null && t < best) best = t;
    }
    return [ex * best, ey * best];
  }

  // 충격 한 번. lx, ly: 로컬 충격점, power: 피해량 비슷한 값, dirA: 힘이 들어온 방향(로컬 각도)
  hit(lx, ly, power = 1, dirA = null) {
    const R = this.R;
    const [px, py] = this.inside(lx * 0.9, ly * 0.9);
    const heading = dirA ?? Math.atan2(-py, -px);
    const near = this.impacts.find((i) => Math.hypot(i.x - px, i.y - py) < R * 0.42);
    if (near) {
      // 같은 자리를 또 맞으면: 이미 난 금이 벌어지고, 끝이 더 뻗어 나간다
      near.n++;
      for (const b of this.br) {
        let touched = false;
        for (let i = 0; i < b.pts.length; i++) {
          const d = Math.hypot(b.pts[i][0] - near.x, b.pts[i][1] - near.y);
          if (d < R * 0.6) { b.ws[i] = Math.min(b.ws[i] * (1 + 0.35 * (1 - d / (R * 0.6))), this.w * 2.2); touched = true; }
        }
        if (touched) b.heat = this.t;
      }
      const tips = this.tips.slice().sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
      const n = Math.min(tips.length, 1 + Math.round(power));
      for (let i = 0; i < n; i++) {
        const tp = tips[i];
        this.tips.splice(this.tips.indexOf(tp), 1);
        this.grow(tp.x, tp.y, tp.a, Math.max(tp.w, this.w * 0.5), R * this.r(0.4, 0.7) * Math.sqrt(power), this.t, tp.depth);
      }
      if (n === 0 || near.n > 2) this.grow(px, py, heading + this.r(-1.3, 1.3), this.w * 0.8, R * this.r(0.6, 1.0), this.t, 0);
      this.addChip(px, py, power * 0.7);
      return;
    }
    // 새 충격점: 별 모양으로 금이 퍼진다
    this.impacts.push({ x: px, y: py, n: 1 });
    const n = 3 + (this.rng() < 0.4 ? 1 : 0) + (power >= 2 ? 1 : 0);
    const spread = power >= 2 ? 3.0 : 2.4;
    const firsts = [];
    const mainI = Math.floor(this.rng() * n);
    for (let i = 0; i < n; i++) {
      const a = heading + (i / (n - 1) - 0.5) * spread + this.r(-0.25, 0.25);
      const main = i === mainI;
      const budget = R * (main ? this.r(1.2, 1.7) : this.r(0.35, 0.85)) * Math.pow(power, 0.35);
      const w = this.w * (main ? 1.2 : this.r(0.55, 0.85)) * Math.pow(power, 0.2);
      const first = this.grow(px, py, a, w, budget, this.t + i * 0.004, 0);
      if (first) firsts.push(first);
    }
    // 묵직한 타격: 충격점 둘레에 고리 금 (깨진 유리처럼)
    if (power >= 2 && firsts.length > 2) {
      for (let i = 0; i < firsts.length - 1; i++) {
        const a = firsts[i], b = firsts[i + 1];
        const mx = (a[0] + b[0]) / 2 + this.r(-0.5, 0.5), my = (a[1] + b[1]) / 2 + this.r(-0.5, 0.5);
        const t0 = this.t + 0.05;
        this.br.push({ pts: [[a[0], a[1]], [mx, my], [b[0], b[1]]], ws: [this.w * 0.4, this.w * 0.3, this.w * 0.35], ts: [t0, t0 + 0.015, t0 + 0.03], heat: t0 });
      }
    }
    this.addChip(px, py, power);
  }

  addChip(px, py, power) {
    if (this.chips.length > 5) return;
    const a = Math.atan2(py, px);
    const [ex, ey] = this.edgePoint(a + this.r(-0.12, 0.12));
    const s = this.R * this.r(0.05, 0.09) * Math.min(1.4, Math.sqrt(power));
    this.chips.push({ x: ex, y: ey, a, s, t0: this.t, k: this.r(-0.5, 0.5) });
  }

  // 지금까지의 금과 부딪히는지 (자기 갈래의 바로 앞 마디는 뺀다)
  _blocked(x, y, nx, ny, self) {
    let tHit = 1, hit = false;
    const P = this.poly;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      const th = segHit(x, y, nx, ny, p[0], p[1], q[0], q[1]);
      if (th != null && th < tHit) { tHit = th; hit = true; }
    }
    for (const b of this.br) {
      const pts = b.pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], c = pts[i + 1];
        if (b === self && i >= pts.length - 2) continue;
        if ((Math.abs(a[0] - x) < 1e-6 && Math.abs(a[1] - y) < 1e-6) || (Math.abs(c[0] - x) < 1e-6 && Math.abs(c[1] - y) < 1e-6)) continue;
        const th = segHit(x, y, nx, ny, a[0], a[1], c[0], c[1]);
        if (th != null && th < tHit) { tHit = th; hit = true; }
      }
    }
    return hit ? tHit : null;
  }

  // 한 갈래를 키운다. 첫 마디 끝점을 돌려준다
  grow(x, y, a, w, budget, t0, depth) {
    const R = this.R;
    const total = budget, head = a;
    const b = { pts: [[x, y]], ws: [w], ts: [t0], heat: t0 };
    this.br.push(b);
    let t = t0, ended = false, guard = 0;
    const branches = [];
    while (budget > R * 0.05 && guard++ < 20) {
      const L = Math.min(budget, R * this.r(0.2, 0.36));
      // 대체로 곧게, 가끔 날카롭게 꺾인다
      a += this.rng() < 0.25 ? (this.rng() < 0.5 ? 1 : -1) * this.r(0.35, 0.65) : this.r(-0.16, 0.16);
      a = angLerp(a, head, 0.3);
      let nx = x + Math.cos(a) * L, ny = y + Math.sin(a) * L;
      const th = this._blocked(x, y, nx, ny, b);
      if (th != null) { nx = x + (nx - x) * th; ny = y + (ny - y) * th; ended = true; }
      const used = Math.hypot(nx - x, ny - y);
      budget -= used;
      t += used / this.speed;
      x = nx; y = ny;
      b.pts.push([x, y]);
      b.ws.push(Math.max(0.1, w * Math.pow(Math.max(0, budget) / total, 0.75) * (ended ? 1.4 : 1)));
      b.ts.push(t);
      if (ended) break;
      if (depth < 2 && budget > R * 0.25 && this.rng() < (depth === 0 ? 0.28 : 0.14)) {
        branches.push([x, y, a + (this.rng() < 0.5 ? 1 : -1) * this.r(0.55, 1.1), w * this.r(0.45, 0.6) * Math.pow(budget / total, 0.75), budget * this.r(0.35, 0.6), t]);
      }
    }
    if (b.pts.length < 2) { this.br.splice(this.br.indexOf(b), 1); return null; }
    if (!ended) this.tips.push({ x, y, a, w: b.ws[b.ws.length - 1] + w * 0.3, depth });
    for (const q of branches) this.grow(q[0], q[1], q[2], q[3], q[4], q[5], depth + 1);
    return b.pts[1];
  }

  // 갈래를 지금 시각까지 보이는 만큼 잘라 낸다
  _visible(b, now) {
    const { pts, ws, ts } = b;
    if (now <= ts[0]) return null;
    const out = [[pts[0][0], pts[0][1], ws[0]]];
    let growing = false;
    for (let i = 1; i < pts.length; i++) {
      if (now >= ts[i]) { out.push([pts[i][0], pts[i][1], ws[i]]); continue; }
      const f = (now - ts[i - 1]) / Math.max(1e-6, ts[i] - ts[i - 1]);
      out.push([lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f), lerp(ws[i - 1], ws[i], f)]);
      growing = true;
      break;
    }
    return { p: out, growing };
  }

  // 그리기: (cx, cy) 위치, rot 회전, sc 크기
  draw(ctx, cx, cy, rot, sc, style = CRACK_STYLE.ember, opt = {}) {
    if (!this.br.length && !this.chips.length) return;
    const now = this.t, S = style;
    const cr = Math.cos(-rot), sr = Math.sin(-rot);
    const llx = -0.55 * cr + 0.83 * sr, lly = -0.55 * sr - 0.83 * cr; // 빛 방향(로컬)
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(sc, sc);
    const P = opt.clip ?? this.poly;
    ctx.beginPath();
    ctx.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]);
    ctx.closePath();
    ctx.clip();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    const vis = [];
    for (const b of this.br) {
      const v = this._visible(b, now);
      if (v) { v.heat = clamp(1 - (now - b.heat) / 0.4, 0, 1); vis.push(v); }
    }
    const poly = (ctx2, p) => { ctx2.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) ctx2.lineTo(p[i][0], p[i][1]); };

    // 1) 떨어져 나간 가장자리
    for (const c of this.chips) {
      const k = clamp((now - c.t0) / 0.05, 0, 1);
      if (k <= 0) continue;
      const s = c.s * k, tx = -Math.sin(c.a), ty = Math.cos(c.a), ia = c.a + Math.PI + c.k * 0.5;
      const p1 = [c.x + tx * s * (1 + c.k * 0.3), c.y + ty * s * (1 + c.k * 0.3)];
      const p2 = [c.x - tx * s * (1 - c.k * 0.3), c.y - ty * s * (1 - c.k * 0.3)];
      const p3 = [c.x + Math.cos(ia) * s * 0.85, c.y + Math.sin(ia) * s * 0.85];
      ctx.fillStyle = `rgba(${S.gap},0.55)`;
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p2[0], p2[1]); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(${S.rim},${S.rimA})`;
      ctx.lineWidth = 0.25;
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
    }

    // 2) 틈 사이로 새어 나오는 속빛 (굵기·밝기가 비슷한 것끼리 묶어서 한 번에)
    ctx.globalCompositeOperation = 'lighter';
    const glowB = new Map();
    for (const v of vis) {
      const a = S.glowA * (0.3 + 0.7 * v.heat) * (opt.glowMul ?? 1);
      if (a < 0.02) continue;
      const key = `${Math.round(a * 10)}|${Math.round(v.p[0][2] * 5)}`;
      let g = glowB.get(key);
      if (!g) glowB.set(key, (g = { a: Math.round(a * 10) / 10, w: Math.round(v.p[0][2] * 5) / 5, path: new Path2D() }));
      poly(g.path, v.p);
    }
    for (const g of glowB.values()) {
      ctx.strokeStyle = `rgba(${S.glow},${g.a * 0.28})`;
      ctx.lineWidth = g.w * 3 + 0.9;
      ctx.stroke(g.path);
    }
    ctx.globalCompositeOperation = 'source-over';

    // 3) 벌어진 틈: 갈래 하나를 한 덩어리 띠로 (끝으로 갈수록 가늘게)
    ctx.fillStyle = `rgba(${S.gap},0.95)`;
    ctx.beginPath();
    const sides = [];
    for (const v of vis) {
      const p = v.p, n = p.length, L = [], Rr = [];
      for (let i = 0; i < n; i++) {
        const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
        let dx = b[0] - a[0], dy = b[1] - a[1];
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l, ny = dx / l, h = p[i][2] / 2;
        L.push([p[i][0] + nx * h, p[i][1] + ny * h]);
        Rr.push([p[i][0] - nx * h, p[i][1] - ny * h]);
      }
      ctx.moveTo(L[0][0], L[0][1]);
      for (let i = 1; i < n; i++) ctx.lineTo(L[i][0], L[i][1]);
      ctx.lineTo(p[n - 1][0], p[n - 1][1]);
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
      ctx.closePath();
      // 빛을 받는 쪽 (갈래 전체 방향으로 한쪽을 고른다)
      const dx = p[n - 1][0] - p[0][0], dy = p[n - 1][1] - p[0][1];
      sides.push((-dy * llx + dx * lly) > 0 ? L : Rr);
    }
    ctx.fill();

    // 4) 깨진 단면 테두리: 빛을 받는 쪽만 가늘게
    ctx.strokeStyle = `rgba(${S.rim},${S.rimA})`;
    ctx.lineWidth = 0.28;
    ctx.beginPath();
    vis.forEach((v, i) => { if (v.p[0][2] > 0.3) poly(ctx, sides[i]); });
    ctx.stroke();

    // 5) 틈 한가운데 가는 빛줄기: 막 생긴 금은 하얗게 달아올랐다가 식는다
    const lineB = new Map();
    for (const v of vis) {
      const h = Math.round(v.heat * 5) / 5;
      const w = Math.max(0.16, Math.round(v.p[0][2] * (0.3 + 0.25 * h) * 10) / 10);
      const key = `${h}|${w}`;
      let g = lineB.get(key);
      if (!g) lineB.set(key, (g = { h, w, path: new Path2D() }));
      poly(g.path, v.p);
    }
    for (const g of lineB.values()) {
      ctx.strokeStyle = g.h > 0 ? `rgba(${S.hot},${0.6 + 0.4 * g.h})` : `rgba(${S.line},${0.8 * (opt.lineMul ?? 1)})`;
      ctx.lineWidth = g.w;
      ctx.stroke(g.path);
    }

    // 6) 번지고 있는 끝의 불꽃
    ctx.globalCompositeOperation = 'lighter';
    for (const v of vis) {
      if (!v.growing) continue;
      const e = v.p[v.p.length - 1];
      ctx.fillStyle = `rgba(${S.hot},0.9)`;
      ctx.beginPath(); ctx.arc(e[0], e[1], 0.45 + v.p[0][2] * 0.4, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(${S.glow},0.3)`;
      ctx.beginPath(); ctx.arc(e[0], e[1], 1.6 + v.p[0][2], 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}
