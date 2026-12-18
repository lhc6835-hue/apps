// MECHFORGE battle VM. Pure and deterministic: same robots + map + seed => same battle,
// in every browser and on the server.
import { dsin, dcos, datan2, dsqrt, normDeg, rng, round2 } from './dmath.js';
import { PARTS, MAPS, ARENA_W, ARENA_H, ROBOT_R, MAX_TICKS } from './parts.js';
import { compileProgram, SENSORS } from './compile.js';

const TURRET_RATE = 10;
const HARD_OP_CAP = 3000;

function rectHitPoint(rects, x, y, pad = 0) {
  for (const [rx, ry, rw, rh] of rects) {
    if (x > rx - pad && x < rx + rw + pad && y > ry - pad && y < ry + rh + pad) return true;
  }
  return false;
}

// segment vs rects (slab), returns true if blocked
function segBlocked(rects, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  for (const [rx, ry, rw, rh] of rects) {
    let tmin = 0, tmax = 1;
    if (dx === 0) { if (x0 <= rx || x0 >= rx + rw) continue; }
    else {
      let t1 = (rx - x0) / dx, t2 = (rx + rw - x0) / dx;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    if (dy === 0) { if (y0 <= ry || y0 >= ry + rh) continue; }
    else {
      let t1 = (ry - y0) / dy, t2 = (ry + rh - y0) / dy;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    return true;
  }
  return false;
}

function rayDist(rects, x, y, hd, maxD = 999) {
  const cx = dcos(hd), cy = dsin(hd);
  for (let d = 0; d < maxD; d += 6) {
    const px = x + cx * d, py = y + cy * d;
    if (px < 0 || py < 0 || px > ARENA_W || py > ARENA_H || rectHitPoint(rects, px, py)) return Math.max(0, d - ROBOT_R);
  }
  return maxD;
}

function makeRobot(def, idx, map, seed, jitter = false) {
  const parts = def.parts;
  const ch = PARTS.chassis[parts.chassis], mob = PARTS.mobility[parts.mobility];
  let [sx, sy, sh] = map.spawns[idx];
  // optional varied start (used by the version comparison only, so stored
  // battles and replays keep their exact starting positions)
  if (jitter) {
    const jr = rng((seed ^ (idx ? 0x2545f491 : 0x68e31da4)) >>> 0);
    const nx = sx + (jr() * 2 - 1) * 30, ny = sy + (jr() * 2 - 1) * 70, nh = sh + (jr() * 2 - 1) * 30;
    if (!rectHitPoint(map.rects, nx, ny, ROBOT_R + 4)) { sx = round2(nx); sy = round2(ny); }
    sh = round2(nh);
  }
  const prog = def.compiled || compileProgram(def.program);
  const maxHp = ch.hp + (mob.hp || 0);
  return {
    idx, name: def.name, parts, prog,
    ch, mob, cpu: PARTS.cpu[parts.cpu], sen: PARTS.sensor[parts.sensor], wpn: PARTS.weapon[parts.weapon], mod: PARTS.module[parts.module],
    x: sx, y: sy, hd: sh, tu: sh, vx: 0, vy: 0,
    hp: maxHp, maxHp, en: 100, heat: 0, over: false, cd: 0,
    lin: 0, strafe: 0, rotPend: 0, rotTarget: null, tPend: 0, tTarget: null,
    wantFire: false, wantModule: false, modCd: 0, modActive: 0, modKind: parts.module,
    state: prog.states.length ? 0 : -1,
    vars: new Float64Array(prog.nVars), mem: new Map(),
    threads: [], visible: false, lastSeenTick: -999, seen: null,
    hitFlag: false, hitDir: 0, wallFlag: false, seenFlag: false, wasVisible: false,
    say: null, rand: rng((seed ^ (idx ? 0x9e3779b9 : 0x85ebca6b)) >>> 0),
    stats: { shots: 0, hits: 0, dmg: 0, taken: 0, overheats: 0, cpuOver: 0, wall: 0, stateTicks: {}, blockRuns: {} },
  };
}

export function simulate({ robots, map: mapId = 'plain', seed = 1, maxTicks = MAX_TICKS, trace = [true, true], jitter = false }) {
  const map = MAPS[mapId] || MAPS.plain;
  const rects = map.rects;
  const R = [makeRobot(robots[0], 0, map, seed, jitter), makeRobot(robots[1], 1, map, seed, jitter)];
  const battleRand = rng(seed >>> 0);
  let bullets = [];
  let bulletId = 1;
  const frames = [];
  const events = [];
  const traces = [trace[0] ? [] : null, trace[1] ? [] : null];
  let winner = -1, reason = 'time', tick = 0;

  const enemyOf = (r) => R[1 - r.idx];

  function angleTo(r, x, y) { return datan2(y - r.y, x - r.x); }
  function dist(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return dsqrt(dx * dx + dy * dy); }

  function sensor(r, name) {
    const e = enemyOf(r);
    switch (name) {
      case 'enemy_dist': return r.visible ? round2(dist(r, e)) : 9999;
      case 'enemy_dir': return r.visible ? round2(normDeg(angleTo(r, e.x, e.y) - r.hd)) : 0;
      case 'turret_dir': return round2(normDeg(r.tu - r.hd));
      case 'my_hp': return round2(r.hp);
      case 'enemy_hp': return round2(e.hp);
      case 'wall_dist': return round2(rayDist(rects, r.x, r.y, r.hd));
      case 'energy': return round2(r.en);
      case 'heat': return round2(r.heat);
      case 'hit_dir': return round2(r.hitDir);
      case 'time': return round2(tick / 20);
      case 'enemy_visible': return r.visible ? 1 : 0;
      case 'can_fire': return r.cd <= 0 && !r.over ? 1 : 0;
      case 'overheated': return r.over ? 1 : 0;
      case 'module_ready': return r.modKind !== 'none' && r.modCd <= 0 && r.en >= r.mod.energy ? 1 : 0;
      case 'bullet_coming': case 'bullet_dir': {
        let best = null, bestD = 1e9;
        for (const b of bullets) {
          if (b.owner === r.idx) continue;
          const dx = r.x - b.x, dy = r.y - b.y;
          const d = dsqrt(dx * dx + dy * dy);
          if (d > 300) continue;
          const sp2 = b.vx * b.vx + b.vy * b.vy;
          let t = (dx * b.vx + dy * b.vy) / sp2;
          if (t < 0 || t > 25) continue;
          const cx = b.x + b.vx * t - r.x, cy = b.y + b.vy * t - r.y;
          if (cx * cx + cy * cy > (ROBOT_R + 8) * (ROBOT_R + 8)) continue;
          if (d < bestD) { bestD = d; best = b; }
        }
        if (name === 'bullet_coming') return best ? 1 : 0;
        return best ? round2(normDeg(datan2(best.y - r.y, best.x - r.x) - r.hd)) : 0;
      }
    }
    return 0;
  }

  function aimTargetAt(r) {
    const e = enemyOf(r);
    if (r.visible) return angleTo(r, e.x, e.y);
    if (r.seen && tick - r.lastSeenTick < 40) return angleTo(r, r.seen.x, r.seen.y);
    return null;
  }

  function act(r, name, arg, log) {
    switch (name) {
      case 'fwd': r.lin = Math.max(0, Math.min(100, arg)) / 100; r.strafe = 0; break;
      case 'back': r.lin = -Math.max(0, Math.min(100, arg)) / 100 * 0.7; r.strafe = 0; break;
      case 'stop': r.lin = 0; r.strafe = 0; r.rotPend = 0; r.rotTarget = null; break;
      case 'left': r.rotPend = -Math.abs(arg); r.rotTarget = null; break;
      case 'right': r.rotPend = Math.abs(arg); r.rotTarget = null; break;
      case 'face': { const a = aimTargetAt(r); if (a !== null) { r.rotTarget = a; r.rotPend = 0; } break; }
      case 'strafeL': case 'strafeR':
        if (!r.mob.strafe) { log('noStrafe'); break; }
        r.strafe = name === 'strafeL' ? -1 : 1; r.lin = 0; break;
      case 'fire': r.wantFire = true; break;
      case 'aim': { const a = aimTargetAt(r); if (a !== null) { r.tTarget = a; r.tPend = 0; } break; }
      case 'tleft': r.tPend = -Math.abs(arg); r.tTarget = null; break;
      case 'tright': r.tPend = Math.abs(arg); r.tTarget = null; break;
      case 'tcenter': r.tTarget = r.hd; r.tPend = 0; break;
      case 'predict': {
        const e = enemyOf(r);
        if (!r.visible) break;
        const tt = Math.max(0, Math.min(3, arg)) * 20;
        r.tTarget = angleTo(r, e.x + e.vx * tt, e.y + e.vy * tt); r.tPend = 0;
        break;
      }
      case 'module': r.wantModule = true; break;
    }
  }

  function binop(op, a, b) {
    switch (op) {
      case '+': return a + b; case '-': return a - b; case '*': return a * b;
      case '/': return b === 0 ? 0 : a / b;
      case '^': {
        if (b !== Math.floor(b) || b < -8 || b > 8) return 0;
        let v = 1; const n = b < 0 ? -b : b; for (let i = 0; i < n; i++) v *= a;
        return b < 0 ? (v === 0 ? 0 : 1 / v) : v;
      }
      case '==': return a === b ? 1 : 0; case '!=': return a !== b ? 1 : 0;
      case '<': return a < b ? 1 : 0; case '<=': return a <= b ? 1 : 0;
      case '>': return a > b ? 1 : 0; case '>=': return a >= b ? 1 : 0;
      case '&&': return a && b ? 1 : 0; case '||': return a || b ? 1 : 0;
    }
    return 0;
  }

  function math(r, op, args) {
    const a = args[0], b = args[1];
    switch (op) {
      case 'ABS': return a < 0 ? -a : a; case 'NEG': return -a; case 'ROOT': return a < 0 ? 0 : dsqrt(a);
      case 'ROUND': return Math.round(a); case 'ROUNDUP': return Math.ceil(a); case 'ROUNDDOWN': return Math.floor(a);
      case 'MIN': return a < b ? a : b; case 'MAX': return a > b ? a : b;
      case 'ANGDIFF': return normDeg(a - b);
      case 'RANDINT': { let lo = Math.ceil(Math.min(a, b)), hi = Math.floor(Math.max(a, b)); return lo + Math.floor(r.rand() * (hi - lo + 1)); }
    }
    return 0;
  }

  function runRobot(r, tr) {
    const P = r.prog, code = P.code;
    const ran = tr ? new Set() : null;
    const logs = [];
    const log = (k) => logs.push(k);
    // spawn new threads
    const spawn = (addr, kind) => { if (r.threads.length < 8) r.threads.push({ pc: addr, st: [], fr: [], kind }); };
    if (tick === 0) for (const a of P.handlers.start) spawn(a, 'start');
    if (r.hitFlag) for (const a of P.handlers.hit) spawn(a, 'hit');
    if (r.wallFlag) for (const a of P.handlers.wall) spawn(a, 'wall');
    if (r.seenFlag) for (const a of P.handlers.seen) spawn(a, 'seen');
    if (tick > 0) for (const tm of P.handlers.timers) if (tick % tm.every === 0) spawn(tm.addr, 'timer');
    if (!r.threads.some((t) => t.kind === 'tick')) for (const a of P.handlers.tick) spawn(a, 'tick');
    r.hitFlag = r.wallFlag = r.seenFlag = false;

    let budget = r.cpu.cycles, used = 0, ops = 0;
    const done = [];
    for (const th of r.threads) {
      let fin = false;
      while (!fin) {
        if (ops++ > HARD_OP_CAP) break;
        const ins = code[th.pc];
        if (!ins) { fin = true; break; }
        if (ins.c > 0 && budget < ins.c) break;
        budget -= ins.c; used += ins.c;
        if (ran && ins.id >= 0 && ins.c > 0) ran.add(ins.id);
        if (ins.id >= 0 && ins.c > 0) r.stats.blockRuns[ins.id] = (r.stats.blockRuns[ins.id] || 0) + 1;
        const st = th.st;
        th.pc++;
        switch (ins.o) {
          case 'PUSH': st.push(ins.a); break;
          case 'POP': st.pop(); break;
          case 'SENS': st.push(sensor(r, ins.a)); break;
          case 'LDV': st.push(r.vars[ins.a]); break;
          case 'STV': r.vars[ins.a] = st.pop() || 0; break;
          case 'LDL': { const f = th.fr[th.fr.length - 1]; st.push(f ? f.loc[ins.a] || 0 : 0); break; }
          case 'STL': { const f = th.fr[th.fr.length - 1]; const v = st.pop() || 0; if (f) f.loc[ins.a] = v; break; }
          case 'BIN': { const b = st.pop() || 0, a = st.pop() || 0; st.push(binop(ins.a, a, b)); break; }
          case 'NOT': st.push(st.pop() ? 0 : 1); break;
          case 'MATH': { const args = st.splice(st.length - ins.b, ins.b); st.push(math(r, ins.a, args)); break; }
          case 'ACT': { const arg = ins.b ? st.pop() || 0 : 0; act(r, ins.a, arg, log); break; }
          case 'SAY': r.say = { text: ins.a, until: tick + 40 }; break;
          case 'MEMS': r.mem.set(ins.a, st.pop() || 0); break;
          case 'MEMG': st.push(r.mem.get(ins.a) || 0); break;
          case 'JMP': th.pc = ins.a; break;
          case 'JZ': if (!st.pop()) th.pc = ins.a; break;
          case 'STIS': st.push(r.state === ins.a ? 1 : 0); break;
          case 'SETST': if (r.state !== ins.a) { r.state = ins.a; log('state:' + P.states[ins.a]); } break;
          case 'CALL': {
            if (th.fr.length >= 16) { log('deep'); for (let i = 0; i < ins.b; i++) st.pop(); if (ins.v) st.push(0); break; }
            const loc = ins.b ? st.splice(st.length - ins.b, ins.b) : [];
            th.fr.push({ ret: th.pc, loc, v: ins.v });
            th.pc = ins.a; break;
          }
          case 'RET': case 'RETV': {
            const v = ins.o === 'RETV' ? st.pop() || 0 : 0;
            const f = th.fr.pop();
            if (!f) { fin = true; break; }
            th.pc = f.ret;
            if (f.v) st.push(v);
            break;
          }
          case 'HALT': case 'END': fin = true; break;
        }
      }
      if (fin) done.push(th); else break; // out of budget: later threads wait
    }
    r.threads = r.threads.filter((t) => !done.includes(t));
    if (r.threads.length) { r.stats.cpuOver++; logs.push('cpu'); }
    if (tr) {
      const sens = {};
      for (const k in SENSORS) sens[k] = sensor(r, k);
      tr.push({ ran: ran ? [...ran] : [], used, cap: r.cpu.cycles, vars: Array.from(r.vars), state: r.state, sens, logs, mem: Object.fromEntries(r.mem) });
    }
    for (const l of logs) if (l === 'cpu' || l.startsWith('state:') || l === 'noStrafe') events.push({ t: tick, r: r.idx, k: l });
  }

  function rotateToward(cur, target, rate) {
    const d = normDeg(target - cur);
    if (d > rate) return normDeg(cur + rate);
    if (d < -rate) return normDeg(cur - rate);
    return target;
  }

  function moveRobot(r) {
    // body rotation
    const rate = r.mob.turn;
    let dRot = 0;
    if (r.rotTarget !== null) {
      const nh = rotateToward(r.hd, r.rotTarget, rate); dRot = normDeg(nh - r.hd);
      if (nh === r.rotTarget) r.rotTarget = null;
    } else if (r.rotPend !== 0) {
      dRot = Math.max(-rate, Math.min(rate, r.rotPend)); r.rotPend -= dRot;
      if (Math.abs(r.rotPend) < 1e-9) r.rotPend = 0;
    }
    r.hd = normDeg(r.hd + dRot);
    r.tu = normDeg(r.tu + dRot);
    if (r.tTarget !== null) { r.tTarget = normDeg(r.tTarget + 0); const nt = rotateToward(r.tu, r.tTarget, TURRET_RATE); if (nt === r.tTarget) r.tTarget = null; r.tu = nt; }
    else if (r.tPend !== 0) { const d = Math.max(-TURRET_RATE, Math.min(TURRET_RATE, r.tPend)); r.tPend -= d; if (Math.abs(r.tPend) < 1e-9) r.tPend = 0; r.tu = normDeg(r.tu + d); }

    const sp = r.mob.speed * (r.ch.slow || 1) * (r.modKind === 'boost' && r.modActive > 0 ? 2 : 1);
    let vx = dcos(r.hd) * r.lin * sp, vy = dsin(r.hd) * r.lin * sp;
    if (r.strafe) { vx += dcos(r.hd + 90 * r.strafe) * sp * 0.75; vy += dsin(r.hd + 90 * r.strafe) * sp * 0.75; }
    let blocked = false;
    const nx = r.x + vx;
    if (nx < ROBOT_R || nx > ARENA_W - ROBOT_R || rectHitPoint(rects, nx, r.y, ROBOT_R - 2)) blocked = true; else r.x = nx;
    const ny = r.y + vy;
    if (ny < ROBOT_R || ny > ARENA_H - ROBOT_R || rectHitPoint(rects, r.x, ny, ROBOT_R - 2)) blocked = true; else r.y = ny;
    r.vx = vx; r.vy = vy;
    if (blocked && (vx !== 0 || vy !== 0)) { if (!r.wasBlocked) { r.wallFlag = true; r.stats.wall++; } r.wasBlocked = true; } else r.wasBlocked = false;
  }

  function weapons(r) {
    if (r.cd > 0) r.cd--;
    r.heat = Math.max(0, r.heat - 1.1);
    if (r.over && r.heat <= 35) r.over = false;
    r.en = Math.min(100, r.en + 0.35);
    if (r.modCd > 0) r.modCd--;
    if (r.modActive > 0) r.modActive--;
    if (r.wantModule) {
      r.wantModule = false;
      if (r.modKind !== 'none' && r.modCd <= 0 && r.en >= r.mod.energy) {
        r.en -= r.mod.energy; r.modActive = r.mod.dur; r.modCd = r.mod.cd;
        events.push({ t: tick, r: r.idx, k: 'module:' + r.modKind });
      }
    }
    if (r.wantFire) {
      r.wantFire = false;
      if (r.cd <= 0 && !r.over) {
        const w = r.wpn;
        r.cd = w.cd; r.heat += w.heat; r.stats.shots++;
        if (r.heat >= 100) { r.over = true; r.stats.overheats++; events.push({ t: tick, r: r.idx, k: 'overheat' }); }
        const mx = r.x + dcos(r.tu) * 18, my = r.y + dsin(r.tu) * 18;
        for (let k = 0; k < w.pellets; k++) {
          const base = w.pellets > 1 ? (k / (w.pellets - 1) * 2 - 1) * w.spread : 0;
          const a = r.tu + base + (battleRand() * 2 - 1) * (w.pellets > 1 ? 2 : w.spread);
          bullets.push({ id: bulletId++, owner: r.idx, x: mx, y: my, vx: dcos(a) * w.speed, vy: dsin(a) * w.speed, life: w.life, dmg: w.dmg, kind: r.parts.weapon });
        }
        events.push({ t: tick, r: r.idx, k: 'fire', w: r.parts.weapon, x: mx, y: my, a: r.tu });
      }
    }
  }

  function stepBullets() {
    const alive = [];
    for (const b of bullets) {
      const sp = dsqrt(b.vx * b.vx + b.vy * b.vy);
      const steps = Math.max(1, Math.ceil(sp / 9));
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        b.x += b.vx / steps; b.y += b.vy / steps;
        if (b.x < 0 || b.y < 0 || b.x > ARENA_W || b.y > ARENA_H || rectHitPoint(rects, b.x, b.y)) {
          dead = true; events.push({ t: tick, k: 'spark', x: b.x, y: b.y }); break;
        }
        const v = R[1 - b.owner];
        const dx = v.x - b.x, dy = v.y - b.y;
        if (dx * dx + dy * dy < (ROBOT_R + 2) * (ROBOT_R + 2) && v.hp > 0) {
          let dmg = b.dmg;
          if (v.modKind === 'shield' && v.modActive > 0) dmg *= 0.3;
          v.hp = Math.max(0, v.hp - dmg);
          v.hitFlag = true;
          v.hitDir = round2(normDeg(datan2(-b.vy, -b.vx) - v.hd));
          const o = R[b.owner]; o.stats.hits++; o.stats.dmg += dmg; v.stats.taken += dmg;
          events.push({ t: tick, k: 'hit', r: v.idx, x: b.x, y: b.y, dmg: round2(dmg), shield: v.modKind === 'shield' && v.modActive > 0 });
          dead = true;
        }
      }
      if (!dead && --b.life > 0) alive.push(b);
      else if (!dead) events.push({ t: tick, k: 'fizzle', x: b.x, y: b.y });
    }
    bullets = alive;
  }

  function vision(r) {
    const e = enemyOf(r);
    const d = dist(r, e);
    let vis = false;
    if (d <= r.sen.range) {
      const off = normDeg(angleTo(r, e.x, e.y) - r.tu);
      if ((off < 0 ? -off : off) <= r.sen.fov / 2 && !segBlocked(rects, r.x, r.y, e.x, e.y)) vis = true;
    }
    if (vis && !r.wasVisible) r.seenFlag = true;
    r.wasVisible = vis;
    r.visible = vis;
    if (vis) { r.lastSeenTick = tick; r.seen = { x: e.x, y: e.y }; }
  }

  function snapshot() {
    frames.push({
      r: R.map((r) => [round2(r.x), round2(r.y), round2(r.hd), round2(r.tu), round2(r.hp), round2(r.heat), r.over ? 1 : 0, r.modActive > 0 ? r.modKind : '', r.say && r.say.until > tick ? r.say.text : '', r.state, round2(r.en), r.visible ? 1 : 0]),
      b: bullets.map((b) => [round2(b.x), round2(b.y), round2(b.vx), round2(b.vy), b.kind, b.owner, b.id]),
    });
  }

  for (const r of R) vision(r);
  r0: for (tick = 0; tick < maxTicks; tick++) {
    for (const r of R) runRobot(r, traces[r.idx]);
    for (const r of R) moveRobot(r);
    // robot-robot separation
    {
      const a = R[0], b = R[1];
      const dx = b.x - a.x, dy = b.y - a.y, d = dsqrt(dx * dx + dy * dy);
      const min = ROBOT_R * 2;
      if (d < min && d > 0) {
        const push = (min - d) / 2, ux = dx / d, uy = dy / d;
        const ax = a.x - ux * push, ay = a.y - uy * push, bx = b.x + ux * push, by = b.y + uy * push;
        if (!rectHitPoint(rects, ax, ay, ROBOT_R - 2) && ax > ROBOT_R && ax < ARENA_W - ROBOT_R && ay > ROBOT_R && ay < ARENA_H - ROBOT_R) { a.x = ax; a.y = ay; }
        if (!rectHitPoint(rects, bx, by, ROBOT_R - 2) && bx > ROBOT_R && bx < ARENA_W - ROBOT_R && by > ROBOT_R && by < ARENA_H - ROBOT_R) { b.x = bx; b.y = by; }
      }
    }
    for (const r of R) weapons(r);
    stepBullets();
    for (const r of R) { vision(r); if (r.state >= 0) { const n = r.prog.states[r.state]; r.stats.stateTicks[n] = (r.stats.stateTicks[n] || 0) + 1; } }
    snapshot();
    const dead = R.filter((r) => r.hp <= 0);
    if (dead.length) {
      reason = 'ko';
      winner = dead.length === 2 ? -1 : 1 - dead[0].idx;
      for (const d of dead) events.push({ t: tick, k: 'destroyed', r: d.idx, x: d.x, y: d.y });
      tick++;
      break r0;
    }
  }
  if (reason === 'time') {
    const p0 = R[0].hp / R[0].maxHp, p1 = R[1].hp / R[1].maxHp;
    winner = Math.abs(p0 - p1) < 1e-9 ? -1 : p0 > p1 ? 0 : 1;
  }
  return {
    winner, reason, ticks: tick, map: mapId, seed, jitter, frames, events, traces,
    robots: R.map((r) => ({ name: r.name, maxHp: r.maxHp, hp: round2(r.hp), stats: r.stats, states: r.prog.states, idList: r.prog.idList, varNames: r.prog.varNames, warnings: r.prog.warnings, parts: r.parts })),
  };
}
