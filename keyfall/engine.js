/* KEYFALL — 키프레임 보간 + 결정적 물리 엔진 (브라우저/Node 공용) */
(function (root) {
  'use strict';
  const FPS = 30;          // 타임라인 프레임
  const STEP = 1 / 480;    // 물리 스텝
  const W = 1280, H = 720; // 컴포지션 크기
  const G = 1700;          // 중력 px/s²
  const MU = 0.06;         // 마찰
  const REC = 8;           // 8스텝(=60Hz)마다 궤적 기록

  const EASES = {
    linear: { name: '선형', en: 'Linear', f: u => u },
    ease:   { name: '이지 이즈', en: 'Easy Ease', f: u => u * u * (3 - 2 * u) },
    in:     { name: '가속', en: 'Ease In', f: u => u * u * u },
    out:    { name: '감속', en: 'Ease Out', f: u => 1 - (1 - u) * (1 - u) * (1 - u) }
  };
  const PROPS = {
    pos: { name: '위치', unit: '' },
    rot: { name: '회전', unit: '°' },
    scl: { name: '크기', unit: '%' }
  };

  /* ---------- 도형 ---------- */
  function parts(o) {
    const w = o.w, h = o.h;
    switch (o.shape) {
      case 'circle': return [{ c: 1, x: 0, y: 0, r: o.r }];
      case 'tri': return [{ p: [[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] }];
      case 'ramp': return [{ p: [[-w / 2, h / 2], [w / 2, -h / 2], [w / 2, h / 2]] }];
      case 'rampL': return [{ p: [[-w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] }];
      case 'cup': {
        const t = o.t || 18;
        return [
          { p: box(0, h / 2 - t / 2, w, t) },
          { p: box(-w / 2 + t / 2, 0, t, h) },
          { p: box(w / 2 - t / 2, 0, t, h) }
        ];
      }
      default: return [{ p: box(0, 0, w, h) }];
    }
  }
  function box(cx, cy, w, h) {
    return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
  }

  /* ---------- 키프레임 ---------- */
  function baseVal(m, prop) {
    return prop === 'pos' ? [m.x, m.y] : prop === 'rot' ? (m.rot || 0) : (m.scl || 100);
  }
  function evalTrack(keys, base, t) {
    let pt = 0, pv = base;
    if (keys) for (let i = 0; i < keys.length; i++) {
      const k = keys[i], kt = k.f / FPS;
      if (t <= kt) {
        const u = EASES[k.e || 'linear'].f(Math.min(1, Math.max(0, (t - pt) / (kt - pt))));
        if (Array.isArray(pv)) return [pv[0] + (k.v[0] - pv[0]) * u, pv[1] + (k.v[1] - pv[1]) * u];
        return pv + (k.v - pv) * u;
      }
      pt = kt; pv = k.v;
    }
    return pv;
  }
  function xform(m, mk, t) {
    mk = mk || {};
    const p = evalTrack(mk.pos, [m.x, m.y], t);
    const r = evalTrack(mk.rot, m.rot || 0, t);
    const s = evalTrack(mk.scl, m.scl || 100, t);
    const a = r * Math.PI / 180;
    return { x: p[0], y: p[1], r, s, a, c: Math.cos(a), n: Math.sin(a), k: s / 100 };
  }
  function staticX(o) {
    const a = (o.rot || 0) * Math.PI / 180;
    return { x: o.x, y: o.y, r: o.rot || 0, s: 100, a, c: Math.cos(a), n: Math.sin(a), k: 1 };
  }
  function toWorld(T, lx, ly) {
    lx *= T.k; ly *= T.k;
    return [T.x + lx * T.c - ly * T.n, T.y + lx * T.n + ly * T.c];
  }
  function toLocal(T, wx, wy) {
    const dx = wx - T.x, dy = wy - T.y;
    return [(dx * T.c + dy * T.n) / T.k, (-dx * T.n + dy * T.c) / T.k];
  }

  /* ---------- 충돌 ---------- */
  // 반환: [nx, ny(월드, 도형→공), depth(월드), lx, ly(로컬 접점)] 또는 null
  function hit(part, T, bx, by, br) {
    const L = toLocal(T, bx, by), r = br / T.k;
    let nx, ny, d, cx, cy;
    if (part.c) {
      const dx = L[0] - part.x, dy = L[1] - part.y, dist = Math.hypot(dx, dy);
      if (dist >= part.r + r) return null;
      if (dist < 1e-6) { nx = 0; ny = -1; } else { nx = dx / dist; ny = dy / dist; }
      d = part.r + r - dist; cx = part.x + nx * part.r; cy = part.y + ny * part.r;
    } else {
      const P = part.p, n = P.length;
      let inside = true, best = 1e9, bnx = 0, bny = 0, bcx = 0, bcy = 0, minPen = 1e9, pnx = 0, pny = 0, pcx = 0, pcy = 0;
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[(i + 1) % n];
        const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey);
        const ox = ey / el, oy = -ex / el; // 바깥 법선 (시계방향 정점, y 아래)
        const side = (L[0] - a[0]) * ox + (L[1] - a[1]) * oy;
        if (side > 0) inside = false;
        let u = ((L[0] - a[0]) * ex + (L[1] - a[1]) * ey) / (el * el);
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        const qx = a[0] + ex * u, qy = a[1] + ey * u;
        const dd = Math.hypot(L[0] - qx, L[1] - qy);
        if (dd < best) { best = dd; bcx = qx; bcy = qy; bnx = ox; bny = oy; }
        if (-side < minPen) { minPen = -side; pnx = ox; pny = oy; pcx = qx; pcy = qy; }
      }
      if (inside) {
        nx = pnx; ny = pny; d = minPen + r;
        cx = L[0] + pnx * minPen; cy = L[1] + pny * minPen;
      } else {
        if (best >= r) return null;
        if (best < 1e-6) { nx = bnx; ny = bny; } else { nx = (L[0] - bcx) / best; ny = (L[1] - bcy) / best; }
        d = r - best; cx = bcx; cy = bcy;
      }
    }
    return [nx * T.c - ny * T.n, nx * T.n + ny * T.c, d * T.k, cx, cy];
  }
  function circRect(bx, by, r, z) {
    const qx = Math.max(z.x - z.w / 2, Math.min(bx, z.x + z.w / 2));
    const qy = Math.max(z.y - z.h / 2, Math.min(by, z.y + z.h / 2));
    return Math.hypot(bx - qx, by - qy) < r;
  }
  function inRect(bx, by, z) {
    return Math.abs(bx - z.x) <= z.w / 2 && Math.abs(by - z.y) <= z.h / 2;
  }

  /* ---------- 시뮬레이션 ---------- */
  function prep(level) {
    if (level._p) return level._p;
    const mats = level.mats.map(m => ({ m, parts: parts(m), bounce: m.bounce ?? 0.25, mu: m.grip ?? MU }));
    const walls = (level.walls || []).map(o => ({ o, parts: parts(o), T: staticX(o), bounce: o.bounce ?? 0.2, mu: o.grip ?? MU }));
    return (level._p = { mats, walls });
  }

  function simulate(level, keys, opt) {
    opt = opt || {};
    const P = prep(level), b = level.ball, br = b.r || 18;
    const dur = level.dur, n = Math.ceil(dur / STEP);
    let x = b.x, y = b.y, vx = 0, vy = 0;
    const path = [[0, x, y]], hits = [];
    let status = 'timeout', reason = '시간 안에 목표에 닿지 못했어요', endT = dur;
    let lastHit = -1;
    const tf = P.mats.map(() => null), tp = P.mats.map(() => null);
    for (let i = 1; i <= n; i++) {
      const t = i * STEP;
      if (t < b.t) { if (i % REC === 0) path.push([t, x, y]); continue; }
      vy += G * STEP;
      x += vx * STEP; y += vy * STEP;
      for (let j = 0; j < P.mats.length; j++) {
        const M = P.mats[j], mk = keys[M.m.id];
        tf[j] = xform(M.m, mk, t); tp[j] = xform(M.m, mk, t - STEP);
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < P.mats.length; j++) {
          const M = P.mats[j];
          for (const part of M.parts) {
            const h = hit(part, tf[j], x, y, br);
            if (!h) continue;
            const w1 = toWorld(tf[j], h[3], h[4]), w0 = toWorld(tp[j], h[3], h[4]);
            const r = resolve(h, (w1[0] - w0[0]) / STEP, (w1[1] - w0[1]) / STEP, M.bounce, M.mu);
            if (r > 140 && t - lastHit > 0.06) { hits.push([t, r, M.m.id]); lastHit = t; }
          }
        }
        for (const Wl of P.walls) for (const part of Wl.parts) {
          const h = hit(part, Wl.T, x, y, br);
          if (!h) continue;
          const r = resolve(h, 0, 0, Wl.bounce, Wl.mu);
          if (r > 140 && t - lastHit > 0.06) { hits.push([t, r, 'wall']); lastHit = t; }
        }
      }
      const sp = Math.hypot(vx, vy);
      if (sp > 4200) { vx *= 4200 / sp; vy *= 4200 / sp; }
      if (i % REC === 0) path.push([t, x, y]);
      if (inRect(x, y, level.goal)) { status = 'win'; reason = '목표 도착!'; endT = t; break; }
      let bad = false;
      for (const z of level.hazards || []) if (circRect(x, y, br, z)) { bad = true; break; }
      if (bad) { status = 'hazard'; reason = '금지 구역에 닿았어요'; endT = t; break; }
      if (x < -80 || x > W + 80 || y > H + 80) { status = 'out'; reason = '공이 화면 밖으로 나갔어요'; endT = t; break; }
    }
    if (path[path.length - 1][0] < endT) path.push([endT, x, y]);
    return { status, reason, t: endT, path, hits };

    function resolve(h, svx, svy, bounce, mu) {
      const nx = h[0], ny = h[1];
      x += nx * h[2]; y += ny * h[2];
      const rvx = vx - svx, rvy = vy - svy, vn = rvx * nx + rvy * ny;
      if (vn >= 0) return 0;
      const e = -vn > 70 ? bounce : 0;
      let tx = rvx - vn * nx, ty = rvy - vn * ny;
      const tl = Math.hypot(tx, ty), jn = -(1 + e) * vn;
      if (tl > 1e-6) { const f = Math.min(mu * jn, tl) / tl; tx -= tx * f; ty -= ty * f; }
      vx = svx + tx - e * vn * nx; vy = svy + ty - e * vn * ny;
      return -vn;
    }
  }

  function countKeys(mk) {
    if (!mk) return 0;
    return (mk.pos ? mk.pos.length : 0) + (mk.rot ? mk.rot.length : 0) + (mk.scl ? mk.scl.length : 0);
  }
  function totalKeys(keys) {
    let n = 0; for (const id in keys) n += countKeys(keys[id]); return n;
  }

  const KF = { FPS, STEP, W, H, G, EASES, PROPS, parts, evalTrack, xform, staticX, toWorld, toLocal, simulate, countKeys, totalKeys, baseVal };
  if (typeof module !== 'undefined' && module.exports) module.exports = KF; else root.KF = KF;
})(typeof window !== 'undefined' ? window : globalThis);
