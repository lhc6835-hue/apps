// MECHFORGE battle VM. Pure and deterministic: same robots + map + seed => same battle,
// in every browser and on the server.
import { dsin, dcos, datan2, dsqrt, normDeg, rng, round2 } from './dmath.js';
import { PARTS, MAPS, ARENA_W, ARENA_H, ROBOT_R, MAX_TICKS, features } from './parts.js';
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
  const prog = def.compiled || compileProgram(def.program, parts);
  const maxHp = ch.hp + (mob.hp || 0);
  return {
    idx, name: def.name, parts, prog,
    ch, mob, cpu: PARTS.cpu[parts.cpu], sen: PARTS.sensor[parts.sensor], wpn: PARTS.weapon[parts.weapon], mod: PARTS.module[parts.module],
    x: sx, y: sy, hd: sh, tu: sh, vx: 0, vy: 0,
    hp: maxHp, maxHp, en: 100, heat: 0, over: false, cd: 0,
    lin: 0, strafe: 0, rotPend: 0, rotTarget: null, tPend: 0, tTarget: null,
    wantFire: false, wantModule: false, modCd: 0, modActive: 0, modKind: PARTS.module[parts.module].kind, wk: PARTS.weapon[parts.weapon].kind,
    feat: features(parts), burn: 0, burnDmg: 0, jam: 0, charge: 0, charging: false, wantCharge: false, mortarRange: 300,
    dashCd: 0, dash: null, wantDash: null, wantTele: null, budgetLeft: 0,
    state: prog.states.length ? 0 : -1,
    vars: new Float64Array(prog.nVars), mem: new Map(),
    threads: [], visible: false, lastSeenTick: -999, seen: null,
    hitFlag: false, hitDir: 0, wallFlag: false, seenFlag: false, wasVisible: false,
    say: null, rand: rng((seed ^ (idx ? 0x9e3779b9 : 0x85ebca6b)) >>> 0),
    stats: { shots: 0, hits: 0, dmg: 0, taken: 0, overheats: 0, cpuOver: 0, wall: 0, stateTicks: {}, blockRuns: {} },
  };
}

// aimV1: the predictive aim of matches recorded before the fix, so old replays play out as they did
export function simulate({ robots, map: mapId = 'plain', seed = 1, maxTicks = MAX_TICKS, trace = [true, true], jitter = false, aimV1 = false }) {
  const map = MAPS[mapId] || MAPS.plain;
  const rects = map.rects;
  const R = [makeRobot(robots[0], 0, map, seed, jitter), makeRobot(robots[1], 1, map, seed, jitter)];
  const battleRand = rng(seed >>> 0);
  let bullets = [];
  const mines = [];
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
    const need = SENSORS[name]?.need;
    if (need && !r.feat.has(need)) return 0;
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
      // the turret gets to the angle the last aim asked for before this tick's shot leaves
      case 'aimed': { if (r.aimGoal == null) return 0; const d = normDeg(r.aimGoal - r.tu); return (d < 0 ? -d : d) <= TURRET_RATE ? 1 : 0; }
      case 'overheated': return r.over ? 1 : 0;
      case 'module_ready': return r.modKind !== 'none' && r.modCd <= 0 && r.en >= r.mod.energy && r.jam <= 0 ? 1 : 0;
      case 'cpu_left': return r.budgetLeft;
      case 'enemy_speed': return r.visible ? round2(dsqrt(e.vx * e.vx + e.vy * e.vy) * 20) : 0;
      case 'enemy_x': return r.visible ? round2(e.x) : -1;
      case 'enemy_y': return r.visible ? round2(e.y) : -1;
      case 'my_x': return round2(r.x);
      case 'my_y': return round2(r.y);
      case 'enemy_heat': return r.visible ? round2(e.heat) : 0;
      case 'laser_charge': return r.wk === 'laser' ? Math.round(r.charge / r.wpn.charge.max * 100) : 0;
      case 'my_missiles': { let n = 0; for (const b of bullets) if (b.owner === r.idx && b.wk === 'missile') n++; return n; }
      case 'my_mines': { let n = 0; for (const m of mines) if (m.owner === r.idx) n++; return n; }
      case 'enemy_burning': return e.burn > 0 ? 1 : 0;
      case 'dash_ready': return r.mob.dash && r.dashCd <= 0 && r.en >= r.mob.dash.energy ? 1 : 0;
      case 'cloaked': return r.modKind === 'cloak' && r.modActive > 0 ? 1 : 0;
      case 'jammed': return r.jam > 0 ? 1 : 0;
      case 'bullet_coming': case 'bullet_dir': {
        if (r.jam > 0) return 0;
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
      case 'aim': { const a = aimTargetAt(r); if (a !== null) { r.tTarget = a; r.tPend = 0; r.aimGoal = a; } break; }
      case 'tleft': r.tPend = -Math.abs(arg); r.tTarget = null; r.aimGoal = null; break;
      case 'tright': r.tPend = Math.abs(arg); r.tTarget = null; r.aimGoal = null; break;
      case 'tcenter': r.tTarget = r.hd; r.tPend = 0; r.aimGoal = null; break;
      case 'predict': {
        // where the enemy will be in `arg` seconds if it keeps moving the way it
        // actually moved last tick. +1 tick: the shot leaves after this tick's move.
        // Out of sight for a moment: carry on from where it was last seen.
        const e = enemyOf(r);
        if (aimV1) { if (r.visible) { const t1 = Math.max(0, Math.min(3, arg)) * 20; r.tTarget = angleTo(r, e.x + e.vx * t1, e.y + e.vy * t1); r.tPend = 0; } break; }
        let px, py, vx, vy, ahead = Math.max(0, Math.min(3, arg)) * 20 + 1;
        if (r.visible) { px = e.x; py = e.y; vx = e.vx; vy = e.vy; }
        else if (r.seen && tick - r.lastSeenTick < 40) { px = r.seen.x; py = r.seen.y; vx = r.seen.vx; vy = r.seen.vy; ahead += tick - r.lastSeenTick; }
        else break;
        // a robot can't go through the arena walls
        const tx = Math.max(ROBOT_R, Math.min(ARENA_W - ROBOT_R, px + vx * ahead));
        const ty = Math.max(ROBOT_R, Math.min(ARENA_H - ROBOT_R, py + vy * ahead));
        r.tTarget = angleTo(r, tx, ty); r.tPend = 0; r.aimGoal = r.tTarget;
        break;
      }
      case 'module': if (r.feat.has('module')) r.wantModule = true; break;
      case 'charge': if (r.feat.has('laser')) r.wantCharge = true; break;
      case 'mrange': if (r.feat.has('mortar')) r.mortarRange = Math.max(r.wpn.minR, Math.min(r.wpn.maxR, arg)); break;
      case 'tele_f': case 'tele_b': case 'tele_l': case 'tele_r':
        if (r.feat.has('mod:teleport')) r.wantTele = { dir: name.slice(5), dist: arg }; break;
      case 'dash_f': case 'dash_b': case 'dash_l': case 'dash_r':
        if (r.feat.has('dash')) r.wantDash = name.slice(5); break;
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
    // a handler that is still waiting ("기다리기") is not started again
    const spawn = (addr, kind) => { if (r.threads.length < 8 && !r.threads.some((t) => t.wake && t.addr === addr)) r.threads.push({ pc: addr, st: [], fr: [], kind, addr }); };
    if (tick === 0) for (const a of P.handlers.start) spawn(a, 'start');
    if (r.hitFlag) for (const a of P.handlers.hit) spawn(a, 'hit');
    if (r.wallFlag) for (const a of P.handlers.wall) spawn(a, 'wall');
    if (r.seenFlag) for (const a of P.handlers.seen) spawn(a, 'seen');
    if (tick > 0) for (const tm of P.handlers.timers) if (tick % tm.every === 0) spawn(tm.addr, 'timer');
    if (!r.threads.some((t) => t.kind === 'tick')) for (const a of P.handlers.tick) spawn(a, 'tick');
    r.hitFlag = r.wallFlag = r.seenFlag = false;

    const cap = r.cpu.cycles * (r.modKind === 'overclock' && r.modActive > 0 ? 2 : 1);
    let budget = cap, used = 0, ops = 0;
    const done = [];
    let over = false;
    for (const th of r.threads) {
      if (th.wake) { if (th.wake > tick) continue; th.wake = 0; }
      let fin = false, slept = false;
      while (!fin && !slept) {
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
          case 'SENS': r.budgetLeft = budget; st.push(sensor(r, ins.a)); break;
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
          case 'WAIT': { const sec = st.pop() || 0; th.wake = tick + Math.max(1, Math.min(MAX_TICKS, Math.round(sec * 20))); slept = true; break; }
        }
      }
      if (fin) done.push(th); else if (!slept) { over = true; break; } // out of budget: later threads wait
    }
    r.threads = r.threads.filter((t) => !done.includes(t));
    if (over) { r.stats.cpuOver++; logs.push('cpu'); }
    if (tr) {
      const sens = {};
      for (const k in SENSORS) sens[k] = sensor(r, k);
      tr.push({ ran: ran ? [...ran] : [], used, cap, wait: r.threads.filter((t) => t.wake > tick).length, vars: Array.from(r.vars), state: r.state, sens, logs, mem: Object.fromEntries(r.mem) });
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

    const sp = r.mob.speed * (r.ch.slow || 1) * (r.ch.fast || 1) * (r.modKind === 'boost' && r.modActive > 0 ? r.mod.mult : 1) * (r.charging ? 0.5 : 1);
    let vx = dcos(r.hd) * r.lin * sp, vy = dsin(r.hd) * r.lin * sp;
    if (r.strafe) { vx += dcos(r.hd + 90 * r.strafe) * sp * 0.75; vy += dsin(r.hd + 90 * r.strafe) * sp * 0.75; }
    if (r.dash && r.dash.t > 0) { vx = r.dash.dx * r.mob.speed * r.mob.dash.mult; vy = r.dash.dy * r.mob.speed * r.mob.dash.mult; r.dash.t--; }
    let blocked = false;
    const x0 = r.x, y0 = r.y;
    const nx = r.x + vx;
    if (nx < ROBOT_R || nx > ARENA_W - ROBOT_R || rectHitPoint(rects, nx, r.y, ROBOT_R - 2)) blocked = true; else r.x = nx;
    const ny = r.y + vy;
    if (ny < ROBOT_R || ny > ARENA_H - ROBOT_R || rectHitPoint(rects, r.x, ny, ROBOT_R - 2)) blocked = true; else r.y = ny;
    // how far it really moved (pushing into a wall is not moving)
    if (aimV1) { r.vx = vx; r.vy = vy; } else { r.vx = r.x - x0; r.vy = r.y - y0; }
    if (blocked && (vx !== 0 || vy !== 0)) { if (!r.wasBlocked) { r.wallFlag = true; r.stats.wall++; } r.wasBlocked = true; } else r.wasBlocked = false;
  }

  // every point of damage goes through here: shield, armor and stats
  function damage(v, dmg, from) {
    if (v.hp <= 0) return 0;
    if (v.modKind === 'shield' && v.modActive > 0) dmg *= 1 - v.mod.reduce;
    if (v.ch.armor) dmg *= 1 - v.ch.armor;
    dmg = round2(dmg);
    v.hp = Math.max(0, v.hp - dmg);
    v.stats.taken += dmg;
    if (from) { from.stats.dmg += dmg; }
    return dmg;
  }

  function freeSpot(x, y) { return x > ROBOT_R && x < ARENA_W - ROBOT_R && y > ROBOT_R && y < ARENA_H - ROBOT_R && !rectHitPoint(rects, x, y, ROBOT_R - 2); }
  const DIRS = { f: 0, b: 180, l: -90, r: 90 };

  function weapons(r) {
    const e = enemyOf(r);
    if (r.cd > 0) r.cd--;
    r.heat = Math.max(0, r.heat - 1.1 * (r.ch.cool || 1));
    if (r.over && r.heat <= 35) r.over = false;
    r.en = Math.min(100, r.en + 0.35 * (r.ch.enMul || 1));
    if (r.ch.regen && r.hp > 0) r.hp = Math.min(r.maxHp, r.hp + r.ch.regen);
    if (r.burn > 0) { r.burn--; damage(r, r.burnDmg, e); }
    if (r.jam > 0) r.jam--;
    if (r.dashCd > 0) r.dashCd--;
    if (r.modCd > 0) r.modCd--;
    if (r.modActive > 0) {
      r.modActive--;
      if (r.modKind === 'repair') r.hp = Math.min(r.maxHp, r.hp + r.mod.heal / r.mod.dur);
      if (r.modKind === 'overclock') r.heat += r.mod.heatPerTick;
    }
    const ready = r.modKind !== 'none' && r.modCd <= 0 && r.en >= r.mod.energy && r.jam <= 0;
    if (r.wantModule && r.modKind === 'teleport') { r.wantTele = r.wantTele || { dir: 'f', dist: r.mod.range }; r.wantModule = false; }
    if (r.wantModule) {
      r.wantModule = false;
      let used = false;
      if (ready) {
        if (r.modKind === 'mine') {
          let n = 0; for (const m of mines) if (m.owner === r.idx) n++;
          if (n < r.mod.max) { mines.push({ owner: r.idx, x: round2(r.x), y: round2(r.y), arm: tick + r.mod.arm }); used = true; }
        } else if (r.modKind === 'emp') {
          used = true;
          if (dist(r, e) <= r.mod.radius) e.jam = r.mod.jam;
          r.modActive = 10;
          events.push({ t: tick, r: r.idx, k: 'emp', x: round2(r.x), y: round2(r.y), rad: r.mod.radius, hit: dist(r, e) <= r.mod.radius });
        } else { used = true; r.modActive = r.mod.dur; }
      }
      if (used) { r.en -= r.mod.energy; r.modCd = r.mod.cd; events.push({ t: tick, r: r.idx, k: 'module:' + r.modKind, x: round2(r.x), y: round2(r.y) }); }
    }
    if (r.wantTele) {
      const want = r.wantTele; r.wantTele = null;
      if (ready && r.modKind === 'teleport') {
        const a = r.hd + DIRS[want.dir], d = Math.max(0, Math.min(r.mod.range, want.dist));
        let tx = r.x, ty = r.y;
        for (let s = d; s > 0; s -= 10) { const nx = r.x + dcos(a) * s, ny = r.y + dsin(a) * s; if (freeSpot(nx, ny)) { tx = nx; ty = ny; break; } }
        if (tx !== r.x || ty !== r.y) {
          events.push({ t: tick, r: r.idx, k: 'tele', x0: round2(r.x), y0: round2(r.y), x: round2(tx), y: round2(ty) });
          r.x = tx; r.y = ty; r.en -= r.mod.energy; r.modCd = r.mod.cd;
        }
      }
    }
    if (r.wantDash) {
      const dir = r.wantDash; r.wantDash = null;
      const D = r.mob.dash;
      if (D && r.dashCd <= 0 && r.en >= D.energy) {
        const a = r.hd + DIRS[dir];
        r.dash = { t: D.dur, dx: dcos(a), dy: dsin(a) }; r.en -= D.energy; r.dashCd = D.cd;
        events.push({ t: tick, r: r.idx, k: 'dash', x: round2(r.x), y: round2(r.y), a: round2(a) });
      }
    }
    // laser: charging builds damage (and heat) until the shot
    r.charging = false;
    if (r.wantCharge) {
      r.wantCharge = false;
      if (r.wk === 'laser' && !r.over && r.charge < r.wpn.charge.max) { r.charge++; r.heat += r.wpn.charge.heat; r.charging = true; }
      else if (r.wk === 'laser' && r.charge >= r.wpn.charge.max) r.charging = true;
    }
    if (r.heat >= 100 && !r.over) { r.over = true; r.stats.overheats++; events.push({ t: tick, r: r.idx, k: 'overheat' }); }
    if (r.wantFire) {
      r.wantFire = false;
      if (r.cd <= 0 && !r.over) {
        const w = r.wpn;
        r.cd = w.cd; r.heat += w.heat; r.stats.shots++;
        if (r.modKind === 'cloak' && r.modActive > 0) r.modActive = 0; // shooting gives you away
        if (r.heat >= 100) { r.over = true; r.stats.overheats++; events.push({ t: tick, r: r.idx, k: 'overheat' }); }
        const mx = r.x + dcos(r.tu) * 18, my = r.y + dsin(r.tu) * 18;
        let dmg = w.dmg, power = 0;
        if (r.wk === 'laser') { power = r.charge / w.charge.max; dmg = round2(w.dmg + r.charge * w.charge.dmg); r.charge = 0; }
        for (let k = 0; k < w.pellets; k++) {
          const base = w.pellets > 1 ? (k / (w.pellets - 1) * 2 - 1) * w.spread : 0;
          const a = r.tu + base + (battleRand() * 2 - 1) * (w.pellets > 1 ? 2 : w.spread);
          const b = { id: bulletId++, owner: r.idx, x: mx, y: my, vx: dcos(a) * w.speed, vy: dsin(a) * w.speed, life: w.life, dmg, kind: r.parts.weapon, wk: r.wk };
          if (r.wk === 'mortar') { const n = Math.max(2, Math.ceil(r.mortarRange / w.speed)); b.life = n; b.total = n; b.arc = true; }
          if (r.wk === 'missile') b.homing = w.homing;
          if (r.wk === 'flame') b.burn = w.burn;
          bullets.push(b);
        }
        events.push({ t: tick, r: r.idx, k: 'fire', w: r.parts.weapon, wk: r.wk, x: mx, y: my, a: r.tu, power });
      }
    }
    if (!r.charging && r.charge > 0) r.charge = Math.max(0, r.charge - 2);
  }

  function blast(x, y, rad, dmg, owner) {
    const v = R[1 - owner];
    const dx = v.x - x, dy = v.y - y;
    const hit = dx * dx + dy * dy <= (rad + ROBOT_R) * (rad + ROBOT_R) && v.hp > 0;
    let dealt = 0;
    if (hit) { dealt = damage(v, dmg, R[owner]); v.hitFlag = true; v.hitDir = round2(normDeg(datan2(y - v.y, x - v.x) - v.hd)); R[owner].stats.hits++; }
    events.push({ t: tick, k: 'blast', x: round2(x), y: round2(y), rad, r: v.idx, hit, dmg: dealt });
  }

  function stepMines() {
    for (let i = mines.length - 1; i >= 0; i--) {
      const m = mines[i];
      if (tick < m.arm) continue;
      const v = R[1 - m.owner], o = R[m.owner];
      const dx = v.x - m.x, dy = v.y - m.y, rr = o.mod.trigger + ROBOT_R;
      if (dx * dx + dy * dy <= rr * rr) { mines.splice(i, 1); blast(m.x, m.y, o.mod.trigger, o.mod.dmg, m.owner); }
    }
  }

  function stepBullets() {
    const alive = [];
    for (const b of bullets) {
      if (b.homing) {
        const v = R[1 - b.owner];
        const want = datan2(v.y - b.y, v.x - b.x), cur = datan2(b.vy, b.vx);
        const d = normDeg(want - cur), turn = Math.max(-b.homing, Math.min(b.homing, d));
        const spd = dsqrt(b.vx * b.vx + b.vy * b.vy), na = cur + turn;
        b.vx = dcos(na) * spd; b.vy = dsin(na) * spd;
      }
      if (b.arc) {
        b.x += b.vx; b.y += b.vy;
        if (--b.life > 0 && b.x > 0 && b.y > 0 && b.x < ARENA_W && b.y < ARENA_H) { alive.push(b); continue; }
        const w = R[b.owner].wpn;
        blast(Math.max(0, Math.min(ARENA_W, b.x)), Math.max(0, Math.min(ARENA_H, b.y)), w.splash, b.dmg, b.owner);
        continue;
      }
      const sp = dsqrt(b.vx * b.vx + b.vy * b.vy);
      const steps = Math.max(1, Math.ceil(sp / 9));
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        b.x += b.vx / steps; b.y += b.vy / steps;
        if (b.x < 0 || b.y < 0 || b.x > ARENA_W || b.y > ARENA_H || rectHitPoint(rects, b.x, b.y)) {
          dead = true; if (b.wk !== 'flame') events.push({ t: tick, k: 'spark', x: b.x, y: b.y }); break;
        }
        const v = R[1 - b.owner];
        const dx = v.x - b.x, dy = v.y - b.y;
        if (dx * dx + dy * dy < (ROBOT_R + 2) * (ROBOT_R + 2) && v.hp > 0) {
          const o = R[b.owner];
          const dmg = damage(v, b.dmg, o);
          v.hitFlag = true;
          v.hitDir = round2(normDeg(datan2(-b.vy, -b.vx) - v.hd));
          o.stats.hits++;
          if (b.burn) { v.burn = Math.max(v.burn, b.burn.ticks); v.burnDmg = b.burn.dmg; }
          if (b.wk !== 'flame' || tick % 4 === 0) events.push({ t: tick, k: 'hit', r: v.idx, x: b.x, y: b.y, dmg, shield: v.modKind === 'shield' && v.modActive > 0, wk: b.wk });
          dead = true;
        }
      }
      if (!dead && --b.life > 0) alive.push(b);
      else if (!dead && b.wk !== 'flame') events.push({ t: tick, k: 'fizzle', x: b.x, y: b.y });
    }
    bullets = alive;
  }

  function vision(r) {
    const e = enemyOf(r);
    const d = dist(r, e);
    let vis = false;
    if (d <= r.sen.range && r.jam <= 0) {
      const off = normDeg(angleTo(r, e.x, e.y) - r.tu);
      if ((off < 0 ? -off : off) <= r.sen.fov / 2 && (r.sen.throughWalls || !segBlocked(rects, r.x, r.y, e.x, e.y))) vis = true;
      if (vis && e.modKind === 'cloak' && e.modActive > 0 && d > e.mod.reveal && !r.sen.seesCloak) vis = false;
    }
    if (vis && !r.wasVisible) r.seenFlag = true;
    r.wasVisible = vis;
    r.visible = vis;
    if (vis) { r.lastSeenTick = tick; r.seen = { x: e.x, y: e.y, vx: e.vx, vy: e.vy }; }
  }

  function snapshot() {
    frames.push({
      r: R.map((r) => [round2(r.x), round2(r.y), round2(r.hd), round2(r.tu), round2(r.hp), round2(r.heat), r.over ? 1 : 0, r.modActive > 0 ? r.modKind : '', r.say && r.say.until > tick ? r.say.text : '', r.state, round2(r.en), r.visible ? 1 : 0,
        r.modKind === 'cloak' && r.modActive > 0 ? 1 : 0, r.burn > 0 ? 1 : 0, r.jam > 0 ? 1 : 0, r.wk === 'laser' ? round2(r.charge / r.wpn.charge.max) : 0, r.dash && r.dash.t > 0 ? 1 : 0]),
      b: bullets.map((b) => [round2(b.x), round2(b.y), round2(b.vx), round2(b.vy), b.kind, b.owner, b.id, b.arc ? round2(1 - b.life / b.total) : 0]),
      m: mines.map((m) => [m.x, m.y, m.owner, tick >= m.arm ? 1 : 0]),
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
    stepMines();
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
