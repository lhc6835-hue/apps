// 방(room)으로 이루어진 지역: 전역 타일 격자, 충돌, 지형 그리기
import { clamp, rgba, TAU, rand, rng } from './math.js';
import { CrackNet, CRACK_STYLE } from './crack.js';
import { glow } from './render.js';

export const TS = 16;
export const T = { EMPTY: 0, SOLID: 1, ONEWAY: 2, SPIKE: 3, CRACK: 4, VEIL: 5, GATE: 6 };
const CH = { '#': T.SOLID, '-': T.ONEWAY, '^': T.SPIKE, x: T.CRACK, '~': T.VEIL, G: T.GATE };

export class World {
  constructor(zone, save) {
    this.zone = zone;
    this.theme = zone.theme;
    this.rooms = zone.rooms;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of this.rooms) {
      minX = Math.min(minX, r.gx); minY = Math.min(minY, r.gy);
      maxX = Math.max(maxX, r.gx + r.w); maxY = Math.max(maxY, r.gy + r.h);
    }
    this.ox = minX; this.oy = minY;
    this.gw = maxX - minX; this.gh = maxY - minY;
    this.grid = new Uint8Array(this.gw * this.gh).fill(255); // 255 = 방 바깥 (막힘)
    this.owner = new Int16Array(this.gw * this.gh).fill(-1);
    this.roomById = {};
    this.rooms.forEach((r, ri) => {
      this.roomById[r.id] = r;
      r.index = ri;
      r.px = r.gx * TS; r.py = r.gy * TS; r.pw = r.w * TS; r.ph = r.h * TS;
      for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
        const i = this.idx(r.gx + x, r.gy + y);
        this.grid[i] = CH[r.grid[y][x]] ?? T.EMPTY;
        this.owner[i] = ri;
      }
    });
    this.gates = {}; // roomId -> 닫힘 정도 0..1
    this.cracks = []; // 부술 수 있는 벽 묶음
    this._buildCracks(save);
    for (const r of this.rooms) this._buildRoomGeo(r);
    this.time = 0;
  }

  idx(tx, ty) { return (ty - this.oy) * this.gw + (tx - this.ox); }
  tile(tx, ty) {
    if (tx < this.ox || ty < this.oy || tx >= this.ox + this.gw || ty >= this.oy + this.gh) return 255;
    return this.grid[this.idx(tx, ty)];
  }
  setTile(tx, ty, v) { this.grid[this.idx(tx, ty)] = v; }

  roomAt(x, y) {
    const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
    if (tx < this.ox || ty < this.oy || tx >= this.ox + this.gw || ty >= this.oy + this.gh) return null;
    const o = this.owner[this.idx(tx, ty)];
    return o >= 0 ? this.rooms[o] : null;
  }

  isSolidType(t, body) {
    if (t === T.SOLID || t === T.CRACK || t === 255) return true;
    if (t === T.VEIL) return !(body && body.phase);
    if (t === T.GATE) return true; // GATE 칸은 닫혔을 때만 격자에 남는다 (열리면 EMPTY로 바꾼다)
    return false;
  }
  solidAt(x, y, body) {
    return this.isSolidType(this.tile(Math.floor(x / TS), Math.floor(y / TS)), body);
  }

  // 축 분리 이동. body: {x,y(중심), hw, hh, vx, vy, phase, dropThrough}
  moveBody(b, dt) {
    const res = { hitX: 0, hitY: 0, ground: false, ceil: false };
    let dx = b.vx * dt, dy = b.vy * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 4));
    dx /= steps; dy /= steps;
    for (let s = 0; s < steps; s++) {
      if (dx) {
        b.x += dx;
        if (this._overlapSolid(b)) {
          // 한 칸 이하 턱은 넘지 않는다. 겹침 해소
          const dir = Math.sign(dx);
          if (dir > 0) b.x = Math.floor((b.x + b.hw) / TS) * TS - b.hw - 0.001;
          else b.x = (Math.floor((b.x - b.hw) / TS) + 1) * TS + b.hw + 0.001;
          if (this._overlapSolid(b)) b.x -= dx; // 안전장치
          res.hitX = dir; dx = 0; b.vx = 0;
        }
      }
      if (dy) {
        const prevBottom = b.y + b.hh;
        b.y += dy;
        if (this._overlapSolid(b) || (dy > 0 && this._landOneWay(b, prevBottom))) {
          const dir = Math.sign(dy);
          if (dir > 0) { b.y = Math.floor((b.y + b.hh) / TS) * TS - b.hh - 0.001; res.ground = true; }
          else { b.y = (Math.floor((b.y - b.hh) / TS) + 1) * TS + b.hh + 0.001; res.ceil = true; }
          if (this._overlapSolid(b)) b.y -= dy;
          res.hitY = dir; dy = 0; b.vy = 0;
        }
      }
    }
    return res;
  }

  _overlapSolid(b) {
    const x0 = Math.floor((b.x - b.hw) / TS), x1 = Math.floor((b.x + b.hw) / TS);
    const y0 = Math.floor((b.y - b.hh) / TS), y1 = Math.floor((b.y + b.hh) / TS);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (this.isSolidType(this.tile(tx, ty), b)) return true;
    }
    return false;
  }
  _landOneWay(b, prevBottom) {
    if (b.dropThrough) return false;
    const bottom = b.y + b.hh;
    const ty = Math.floor(bottom / TS);
    const top = ty * TS;
    if (prevBottom > top + 0.01) return false;
    const x0 = Math.floor((b.x - b.hw + 1) / TS), x1 = Math.floor((b.x + b.hw - 1) / TS);
    for (let tx = x0; tx <= x1; tx++) if (this.tile(tx, ty) === T.ONEWAY) return true;
    return false;
  }
  // 발밑이 단단한지 (지면 판정)
  groundBelow(b) {
    const y = b.y + b.hh + 1;
    const ty = Math.floor(y / TS);
    const x0 = Math.floor((b.x - b.hw + 0.5) / TS), x1 = Math.floor((b.x + b.hw - 0.5) / TS);
    for (let tx = x0; tx <= x1; tx++) {
      const t = this.tile(tx, ty);
      if (this.isSolidType(t, b)) return true;
      if (t === T.ONEWAY && !b.dropThrough && Math.abs(b.y + b.hh - ty * TS) < 1.5) return true;
    }
    return false;
  }
  onOneWay(b) {
    const ty = Math.floor((b.y + b.hh + 1) / TS);
    const x0 = Math.floor((b.x - b.hw + 0.5) / TS), x1 = Math.floor((b.x + b.hw - 0.5) / TS);
    let ow = false;
    for (let tx = x0; tx <= x1; tx++) {
      const t = this.tile(tx, ty);
      if (this.isSolidType(t, b)) return false;
      if (t === T.ONEWAY) ow = true;
    }
    return ow;
  }
  touchesSpike(b) {
    const x0 = Math.floor((b.x - b.hw + 2) / TS), x1 = Math.floor((b.x + b.hw - 2) / TS);
    const y0 = Math.floor((b.y - b.hh) / TS), y1 = Math.floor((b.y + b.hh) / TS);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (this.tile(tx, ty) === T.SPIKE && b.y + b.hh > ty * TS + 7) return true;
    }
    return false;
  }
  // 두 점 사이 시야
  los(ax, ay, bx, by) {
    const d = Math.hypot(bx - ax, by - ay), n = Math.ceil(d / 6);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const tt = this.tile(Math.floor((ax + (bx - ax) * t) / TS), Math.floor((ay + (by - ay) * t) / TS));
      if (tt === T.SOLID || tt === T.CRACK || tt === 255 || tt === T.GATE) return false;
    }
    return true;
  }

  // ---- 문 (전투방 잠금) ----
  setGate(roomId, closed) {
    const r = this.roomById[roomId];
    if (!r) return;
    for (const g of r.gateTiles) this.setTile(g[0], g[1], closed ? T.GATE : T.EMPTY);
    this.gates[roomId] = closed ? 1 : 0;
  }

  // ---- 부서지는 벽 ----
  _buildCracks(save) {
    const seen = new Set();
    for (const r of this.rooms) {
      for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
        if (r.grid[y][x] !== 'x') continue;
        const key = (r.gx + x) + ',' + (r.gy + y);
        if (seen.has(key)) continue;
        // 이어진 칸 묶기
        const tiles = [], stack = [[r.gx + x, r.gy + y]];
        seen.add(key);
        while (stack.length) {
          const [cx, cy] = stack.pop();
          tiles.push([cx, cy]);
          for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
            const k = nx + ',' + ny;
            if (!seen.has(k) && this.tile(nx, ny) === T.CRACK) { seen.add(k); stack.push([nx, ny]); }
          }
        }
        const id = `${r.id}:crack:${tiles[0][0]},${tiles[0][1]}`;
        const c = { id, tiles, hp: 3, flash: 0, room: r.id, broken: false, seed: Math.random() * 1000 };
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [tx, ty] of tiles) { x0 = Math.min(x0, tx); y0 = Math.min(y0, ty); x1 = Math.max(x1, tx); y1 = Math.max(y1, ty); }
        c.x = x0 * TS; c.y = y0 * TS; c.w = (x1 - x0 + 1) * TS; c.h = (y1 - y0 + 1) * TS;
        // 처음부터 가는 실금이 몇 줄 나 있다 (부술 수 있다는 표시)
        const hw = c.w / 2, hh = c.h / 2;
        c.net = new CrackNet([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]], { rng: rng(x0 * 7919 + y0 * 104729), w: 0.9 });
        const R0 = c.net.rng;
        for (let k = 0; k < 2; k++) {
          const a = R0() * Math.PI * 2;
          c.net.hit(Math.cos(a) * hw, Math.sin(a) * hh, 0.6, a + Math.PI + (R0() - 0.5));
        }
        for (const b of c.net.br) b.ws = b.ws.map((w) => w * 0.4);
        c.net.chips = []; c.net.impacts = [];
        c.net.t = 10;
        if (save && save.broken && save.broken.includes(id)) {
          c.broken = true;
          for (const [tx, ty] of tiles) this.setTile(tx, ty, T.EMPTY);
        }
        this.cracks.push(c);
      }
    }
  }
  crackAt(x, y, r = 0) {
    for (const c of this.cracks) {
      if (c.broken) continue;
      if (x + r > c.x && x - r < c.x + c.w && y + r > c.y && y - r < c.y + c.h) return c;
    }
    return null;
  }
  breakCrack(c) {
    c.broken = true;
    for (const [tx, ty] of c.tiles) this.setTile(tx, ty, T.EMPTY);
  }

  // ---- 지형 모양 미리 계산 ----
  _buildRoomGeo(r) {
    const solid = (x, y) => {
      if (x < 0 || y < 0 || x >= r.w || y >= r.h) {
        const t = this.tile(r.gx + x, r.gy + y);
        return t === T.SOLID || t === 255;
      }
      return r.grid[y][x] === '#';
    };
    // 직사각형 병합 (가로 먼저, 다음 세로)
    const used = Array.from({ length: r.h }, () => new Array(r.w).fill(false));
    const rects = [];
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      if (used[y][x] || r.grid[y][x] !== '#') continue;
      let w = 1;
      while (x + w < r.w && !used[y][x + w] && r.grid[y][x + w] === '#') w++;
      let h = 1;
      outer: while (y + h < r.h) {
        for (let i = 0; i < w; i++) if (used[y + h][x + i] || r.grid[y + h][x + i] !== '#') break outer;
        h++;
      }
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) used[y + yy][x + xx] = true;
      rects.push([(r.gx + x) * TS, (r.gy + y) * TS, w * TS, h * TS]);
    }
    const path = new Path2D();
    for (const q of rects) path.rect(q[0], q[1], q[2], q[3]);
    r.solidPath = path;
    // 드러난 가장자리
    const tops = [], bottoms = [], lefts = [], rights = [];
    for (let y = 0; y < r.h; y++) {
      let runT = -1, runB = -1;
      for (let x = 0; x <= r.w; x++) {
        const s = x < r.w && solid(x, y);
        const openT = s && !solid(x, y - 1) && (r.grid[y - 1]?.[x] ?? '#') !== 'x';
        const openB = s && !solid(x, y + 1);
        if (openT && runT < 0) runT = x;
        if (!openT && runT >= 0) { tops.push([(r.gx + runT) * TS, (r.gy + y) * TS, (x - runT) * TS]); runT = -1; }
        if (openB && runB < 0) runB = x;
        if (!openB && runB >= 0) { bottoms.push([(r.gx + runB) * TS, (r.gy + y + 1) * TS, (x - runB) * TS]); runB = -1; }
      }
    }
    for (let x = 0; x < r.w; x++) {
      let runL = -1, runR = -1;
      for (let y = 0; y <= r.h; y++) {
        const s = y < r.h && solid(x, y);
        const openL = s && !solid(x - 1, y);
        const openR = s && !solid(x + 1, y);
        if (openL && runL < 0) runL = y;
        if (!openL && runL >= 0) { lefts.push([(r.gx + x) * TS, (r.gy + runL) * TS, (y - runL) * TS]); runL = -1; }
        if (openR && runR < 0) runR = y;
        if (!openR && runR >= 0) { rights.push([(r.gx + x + 1) * TS, (r.gy + runR) * TS, (y - runR) * TS]); runR = -1; }
      }
    }
    r.edges = { tops, bottoms, lefts, rights };
    // 발판, 가시, 장막, 문 칸
    r.plats = []; r.spikes = []; r.veils = []; r.gateTiles = [];
    for (let y = 0; y < r.h; y++) {
      let runP = -1, runS = -1;
      for (let x = 0; x <= r.w; x++) {
        const c = x < r.w ? r.grid[y][x] : ' ';
        if (c === '-' && runP < 0) runP = x;
        if (c !== '-' && runP >= 0) { r.plats.push([(r.gx + runP) * TS, (r.gy + y) * TS, (x - runP) * TS]); runP = -1; }
        if (c === '^' && runS < 0) runS = x;
        if (c !== '^' && runS >= 0) { r.spikes.push([(r.gx + runS) * TS, (r.gy + y) * TS, (x - runS) * TS]); runS = -1; }
        if (c === '~') r.veils.push([(r.gx + x) * TS, (r.gy + y) * TS]);
        if (c === 'G') r.gateTiles.push([r.gx + x, r.gy + y]);
      }
    }
    // 문 칸은 기본으로 열림
    for (const g of r.gateTiles) this.setTile(g[0], g[1], T.EMPTY);
    // 지형 위 장식점 (모서리 마디)
    r.nodes = [];
    for (const [x, y, w] of tops) { r.nodes.push([x, y]); r.nodes.push([x + w, y]); }
  }

  // ---- 그리기 ----
  draw(ctx, cam, game) {
    this.time = game.time;
    const th = this.theme;
    const vx0 = cam.x - cam.w / 2 - 32, vx1 = cam.x + cam.w / 2 + 32;
    const vy0 = cam.y - cam.h / 2 - 32, vy1 = cam.y + cam.h / 2 + 32;
    const vis = this.rooms.filter((r) => r.px < vx1 && r.px + r.pw > vx0 && r.py < vy1 && r.py + r.ph > vy0);

    // 발판 (지형 뒤)
    for (const r of vis) this._drawPlats(ctx, r, th);
    // 장막
    for (const r of vis) this._drawVeils(ctx, r, th, game);

    // 단단한 지형
    if (!this._fillGrad || this._fillGradKey !== th.rockTop) {
      this._fillGradKey = th.rockTop;
    }
    for (const r of vis) this.fillRock(ctx, cam, r.solidPath);
    // 가장자리 빛
    for (const r of vis) this._drawEdges(ctx, r, th);
    // 가시
    for (const r of vis) this._drawSpikes(ctx, r, th);
    // 부서지는 벽
    for (const c of this.cracks) if (!c.broken) this._drawCrack(ctx, c, th);
    // 문
    for (const r of vis) if (r.gateTiles.length) this._drawGates(ctx, r, th, game);
  }

  // 바위 면 채우기 (지형과 비밀 덮개가 같은 모양이 되도록 공용)
  fillRock(ctx, cam, clipPath, alpha = 1) {
    const th = this.theme;
    const vx0 = cam.x - cam.w / 2 - 32, vx1 = cam.x + cam.w / 2 + 32;
    const vy0 = cam.y - cam.h / 2 - 32, vy1 = cam.y + cam.h / 2 + 32;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.clip(clipPath);
    const g = ctx.createLinearGradient(0, vy0, 0, vy1);
    g.addColorStop(0, th.rockTop);
    g.addColorStop(1, th.rockBottom);
    ctx.fillStyle = g;
    ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    ctx.strokeStyle = th.lattice;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    const step = 48, h = vy1 - vy0;
    const sx = Math.floor((vx0 - h) / step) * step;
    for (let x = sx; x < vx1 + h; x += step) {
      ctx.moveTo(x, vy0); ctx.lineTo(x + h * 0.577, vy1);
      ctx.moveTo(x, vy0); ctx.lineTo(x - h * 0.577, vy1);
    }
    const hy = Math.floor(vy0 / (step * 0.866)) * step * 0.866;
    for (let y = hy; y < vy1; y += step * 0.866) { ctx.moveTo(vx0, y); ctx.lineTo(vx1, y); }
    ctx.stroke();
    ctx.restore();
  }

  _drawEdges(ctx, r, th) {
    const E = r.edges;
    // 윗면 아래쪽 은은한 빛 띠
    if (!this._bandGrad) {
      // 0..1 세로 그라데이션 (좌표 변환으로 늘려 쓴다)
      this._bandGrad = true;
    }
    for (const [x, y, w] of E.tops) {
      const g = ctx.createLinearGradient(0, y, 0, y + 10);
      g.addColorStop(0, rgba(th.edge, 0.22));
      g.addColorStop(1, rgba(th.edge, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, 10);
    }
    ctx.lineCap = 'butt';
    ctx.strokeStyle = rgba(th.edgeSide, 0.5);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const [x, y, h] of E.lefts) { ctx.moveTo(x + 0.4, y); ctx.lineTo(x + 0.4, y + h); }
    for (const [x, y, h] of E.rights) { ctx.moveTo(x - 0.4, y); ctx.lineTo(x - 0.4, y + h); }
    ctx.stroke();
    ctx.strokeStyle = rgba(th.edgeSide, 0.28);
    ctx.beginPath();
    for (const [x, y, w] of E.bottoms) { ctx.moveTo(x, y - 0.4); ctx.lineTo(x + w, y - 0.4); }
    ctx.stroke();
    ctx.strokeStyle = th.edge;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const [x, y, w] of E.tops) { ctx.moveTo(x, y + 0.7); ctx.lineTo(x + w, y + 0.7); }
    ctx.stroke();
    // 모서리 마디
    ctx.fillStyle = th.node;
    for (const [x, y] of r.nodes) {
      ctx.beginPath();
      ctx.moveTo(x, y - 2); ctx.lineTo(x + 2, y + 0.7); ctx.lineTo(x, y + 3.4); ctx.lineTo(x - 2, y + 0.7);
      ctx.closePath(); ctx.fill();
    }
  }

  _drawPlats(ctx, r, th) {
    for (const [x, y, w] of r.plats) {
      // 떠 있는 결정 판: 위는 밝게, 아래로 갈수록 좁아지는 사다리꼴
      ctx.fillStyle = th.platFill;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 4, y + 5); ctx.lineTo(x + 4, y + 5);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = th.platUnder;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 5); ctx.lineTo(x + w - 4, y + 5); ctx.lineTo(x + w / 2, y + 11);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = th.edge;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x, y + 0.6); ctx.lineTo(x + w, y + 0.6); ctx.stroke();
      ctx.fillStyle = th.node;
      ctx.fillRect(x - 1, y - 0.5, 2, 2); ctx.fillRect(x + w - 1, y - 0.5, 2, 2);
    }
  }

  _drawSpikes(ctx, r, th) {
    for (const [x, y, w] of r.spikes) {
      const n = Math.round(w / 8);
      for (let i = 0; i < n; i++) {
        const sx = x + i * 8, h = 9 + ((i * 7) % 3) * 2;
        ctx.fillStyle = th.spike;
        ctx.beginPath();
        ctx.moveTo(sx, y + TS); ctx.lineTo(sx + 4, y + TS - h); ctx.lineTo(sx + 8, y + TS);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = th.spikeLight;
        ctx.beginPath();
        ctx.moveTo(sx + 4, y + TS - h); ctx.lineTo(sx + 8, y + TS); ctx.lineTo(sx + 4.6, y + TS);
        ctx.closePath(); ctx.fill();
      }
      glow(ctx, x + w / 2, y + TS - 4, Math.min(40, w * 0.6), th.spikeGlow, 0.25);
    }
  }

  _drawVeils(ctx, r, th, game) {
    if (!r.veils.length) return;
    const t = game.time;
    const can = game.save.abilities.includes('phase');
    for (const [x, y] of r.veils) {
      const ph = Math.sin(t * 2 + x * 0.05 + y * 0.08);
      ctx.fillStyle = rgba(th.veil, 0.10 + 0.05 * ph);
      ctx.fillRect(x, y, TS, TS);
      ctx.strokeStyle = rgba(th.veil, 0.35 + 0.2 * ph);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x, y + TS); ctx.lineTo(x + TS / 2, y); ctx.lineTo(x + TS, y + TS);
      ctx.stroke();
    }
    // 장막 가운데 흐르는 빛
    const xs = r.veils.map((v) => v[0]), ys = r.veils.map((v) => v[1]);
    const cx = (Math.min(...xs) + Math.max(...xs) + TS) / 2, cy = (Math.min(...ys) + Math.max(...ys) + TS) / 2;
    glow(ctx, cx, cy + Math.sin(t) * 10, 40, th.veil, can ? 0.35 : 0.18);
  }

  _drawGates(ctx, r, th, game) {
    const closed = this.gates[r.id] || 0;
    if (!closed) return;
    for (const [tx, ty] of r.gateTiles) {
      const x = tx * TS, y = ty * TS;
      ctx.fillStyle = rgba(th.gate, 0.18);
      ctx.fillRect(x + 3, y, TS - 6, TS);
      ctx.strokeStyle = th.gate;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + 4, y); ctx.lineTo(x + 4, y + TS);
      ctx.moveTo(x + TS - 4, y); ctx.lineTo(x + TS - 4, y + TS);
      ctx.moveTo(x + 4, y + 2); ctx.lineTo(x + TS - 4, y + TS - 2);
      ctx.stroke();
    }
    const xs = r.gateTiles.map((g) => g[0] * TS);
    glow(ctx, xs[0] + 8, r.gateTiles[0][1] * TS + 30, 30, th.gate, 0.25 + 0.1 * Math.sin(game.time * 6));
  }

  _drawCrack(ctx, c, th) {
    const shake = c.flash > 0 ? Math.sin(c.flash * 40) * 1.2 * c.flash : 0;
    ctx.save();
    ctx.translate(shake, 0);
    ctx.fillStyle = th.crackFill;
    ctx.fillRect(c.x, c.y, c.w, c.h);
    // 위쪽이 살짝 밝은 돌 면
    const grd = ctx.createLinearGradient(0, c.y, 0, c.y + c.h);
    grd.addColorStop(0, 'rgba(116,244,226,0.07)'); grd.addColorStop(1, 'rgba(0,0,0,0.15)');
    ctx.fillStyle = grd; ctx.fillRect(c.x, c.y, c.w, c.h);
    ctx.strokeStyle = rgba(th.edge, 0.45);
    ctx.lineWidth = 1;
    ctx.strokeRect(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1);
    c.net.draw(ctx, c.x + c.w / 2, c.y + c.h / 2, 0, 1, CRACK_STYLE.rock, { glowMul: 1 + (3 - c.hp) * 0.4 });
    if (c.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${c.flash * 0.35})`; ctx.fillRect(c.x, c.y, c.w, c.h); }
    ctx.restore();
  }

}
