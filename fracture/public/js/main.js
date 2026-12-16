// FRACTURE — 게임 본체: 루프, 상태, 방 이동, 카메라, 저장, 연출
import { clamp, lerp, damp, rand, len, ease, TAU, choose } from './math.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { FX } from './fx.js';
import { World, TS } from './world.js';
import { Background } from './background.js';
import { Player } from './player.js';
import { makeEnemy, Bolt, Wave, Fractal } from './enemies.js';
import { Collapsed } from './boss.js';
import { Fragment, Checkpoint, Cache, Memory, Shrine, Rift } from './pickups.js';
import { computeStats, needFor, BRANCHES } from './growth.js';
import { buildRemnants } from './zones/remnants.js';
import * as STORY from './story.js';
import { HUD } from './hud.js';

const STEP = 1 / 120;
const SAVE_KEY = 'fracture.save.v1';
const SET_KEY = 'fracture.settings.v1';

function freshSave() {
  return {
    v: 1, checkpoint: null, levels: { attack: 0, mobility: 0, core: 0 }, gauge: 0, frags: 0,
    abilities: [], memories: [], taken: [], broken: [], secrets: [], cleared: [], bossDefeated: false,
    visited: [], time: 0, deaths: 0, started: false, finished: false,
  };
}

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.input = new Input(this.canvas);
    this.audio = new Audio();
    this.fx = new FX();
    this.hud = new HUD(this);
    this.debug = new URLSearchParams(location.search).has('debug') ? { god: false } : null;
    this.settings = Object.assign({ music: true, sfx: true, shake: true }, JSON.parse(localStorage.getItem(SET_KEY) || '{}'));
    this.applySettings();
    this.save = this.loadSave();
    this.state = 'boot';
    this.time = 0; this.realTime = 0;
    this.cam = { x: 0, y: 0, w: 480, h: 270, zoom: 1 };
    this.timeScale = 1; this.slowT = 0; this.slowTarget = 1;
    this.hitstopT = 0;
    this.texts = [];
    this.toasts = [];
    this.scripts = [];
    this.entities = []; this.enemies = []; this.hazards = []; this.pwaves = []; this.pickups = [];
    this.killed = new Set();
    this.pickCombo = 0; this.pickLast = 0;
    this.combatCalm = 0;
    this.fade = 1; this.fadeTarget = 0;
    this.cinematic = 0;
    this.growthReady = false;
    this.input.onFirstGesture = () => this.onGesture();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.last = performance.now();
    this.acc = 0;
    window.__game = this;
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- 저장 ----------
  loadSave() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (s && s.v === 1) return Object.assign(freshSave(), s);
    } catch (e) {}
    return freshSave();
  }
  writeSave() {
    this.save.levels = this.levels;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch (e) {}
  }
  hasSave() { return !!localStorage.getItem(SAVE_KEY) && this.loadSave().started; }
  applySettings() {
    this.audio.settings.musicOn = this.settings.music;
    this.audio.settings.sfxOn = this.settings.sfx;
    this.audio.applySettings();
    this.fx.shakeScale = this.settings.shake ? 1 : 0.15;
    try { localStorage.setItem(SET_KEY, JSON.stringify(this.settings)); } catch (e) {}
  }

  get levels() { return this.save.levels; }
  set levels(v) { this.save.levels = v; }

  onGesture() {
    this.audio.unlock();
    if (this.state === 'boot') this.toTitle();
  }

  resize() {
    const W = window.innerWidth, H = window.innerHeight;
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.dpr = Math.min(window.devicePixelRatio || 1, coarse ? 2 : 2);
    this.W = W; this.H = H;
    this.canvas.width = Math.round(W * this.dpr);
    this.canvas.height = Math.round(H * this.dpr);
    let scale = H / 270;
    if (W / scale > 600) scale = W / 600;
    this.scale = scale;
    this.cam.w = W / scale; this.cam.h = H / scale;
    this.vignette = null;
    this.hud.resize();
  }

  // 디버그: 방으로 바로 이동
  warp(roomId, tx, ty) {
    const r = this.world.roomById[roomId];
    const p = this.player;
    p.x = (r.gx + tx) * TS + 8; p.y = (r.gy + ty) * TS + 8; p.vx = p.vy = 0;
    this.transition = null;
    this.enterRoom(r, true);
    this.snapCamera();
  }

  screenToWorld(sx, sy) {
    const s = this.scale * this.cam.zoom;
    return { x: (sx - this.W / 2) / s + this.cam.x, y: (sy - this.H / 2) / s + this.cam.y };
  }

  // ---------- 상태 전환 ----------
  toTitle() {
    this.state = 'title';
    this.hud.menuIndex = 0;
    if (!this.titleBg) this.titleBg = new Background(buildRemnants().theme, 3);
    this.audio.music('title', 2.5);
  }

  newGame() {
    localStorage.removeItem(SAVE_KEY);
    this.save = freshSave();
    this.save.started = true;
    this.startGame(true);
  }
  continueGame() {
    this.save = this.loadSave();
    this.startGame(false);
  }

  startGame(fresh) {
    this.stats = computeStats(this.levels);
    this.zone = buildRemnants();
    this.world = new World(this.zone, this.save);
    this.bg = new Background(this.zone.theme, 7);
    this.killed = new Set();
    this.texts = []; this.toasts = []; this.scripts = [];
    this.fx = new FX(); this.applySettings();
    // 시작 위치: 공명석 또는 깨어난 자리
    const start = this.spawnPoint();
    this.player = new Player(this, start.x, start.y);
    this.room = null;
    this.enterRoom(this.world.roomAt(start.x, start.y), true);
    this.snapCamera();
    this.state = 'play';
    this.growthReady = this.save.gauge >= needFor(this.stats.total);
    if (fresh) this.run(this.introScript());
    else {
      this.fade = 1; this.fadeTarget = 0;
      this.audio.music(this.room && this.room.meta.boss && !this.save.bossDefeated ? null : 'remnants', 2);
      this.showZoneTitle();
    }
    this.writeSave();
  }

  spawnPoint() {
    if (this.save.checkpoint) {
      for (const r of this.zone.rooms) for (const e of r.ents) {
        if (e.type === 'checkpoint' && e.cid === this.save.checkpoint) return { x: (r.gx + e.x) * TS + 8 + 16, y: (r.gy + e.y + 1) * TS - 8 };
      }
    }
    const r = this.zone.rooms[0], e = r.ents.find((q) => q.type === 'player');
    return { x: (r.gx + e.x) * TS + 8, y: (r.gy + e.y + 1) * TS - 8 };
  }

  // ---------- 스크립트 (연출) ----------
  run(gen) { this.scripts.push({ it: gen, wait: 0 }); }
  updateScripts(dt) {
    for (let i = this.scripts.length - 1; i >= 0; i--) {
      const s = this.scripts[i];
      s.wait -= dt;
      while (s.wait <= 0) {
        const r = s.it.next();
        if (r.done) { this.scripts.splice(i, 1); break; }
        s.wait += r.value || 0;
      }
    }
  }
  say(lines, opt = {}) {
    const t = { lines: Array.isArray(lines) ? lines : [lines], t: 0, dur: opt.dur ?? 3.2 + lines.length * 1.4, style: opt.style ?? 'center', title: opt.title };
    this.texts.push(t);
    return t;
  }
  showToast(msg, dur = 2.6) { this.toasts.push({ msg, t: 0, dur }); }

  *introScript() {
    const p = this.player;
    p.frozen = true; p.hidden = true;
    this.cinematic = 1;
    this.fade = 1; this.fadeTarget = 1;
    this.audio.music('title', 2);
    yield 0.8;
    this.introCard = { lines: STORY.INTRO, t: 0 };
    yield 2.6 * STORY.INTRO.length + 1.6;
    this.introCard = null;
    this.audio.music(null, 2.5);
    yield 1.0;
    this.audio.play('rumble', { vol: 0.5 });
    this.fadeTarget = 0;
    yield 1.2;
    // 깨어남: 빛이 깜빡이다 형태를 이룬다
    this.awakenFx = 0;
    for (let i = 0; i < 4; i++) {
      this.fx.glowPuff(p.x, p.y, 20 + i * 8, '#46e0d0', 0.5, 0.8);
      this.audio.play('pickup', { rate: 0.6 + i * 0.15, vol: 1.2 });
      yield 0.45 - i * 0.06;
    }
    p.hidden = false;
    p.sqx = 0.2; p.sqy = 2;
    this.fx.ring(p.x, p.y, 4, 60, '#bff7f0', 0.8, 2);
    this.fx.flashScreen(0.4, '#bff7f0');
    this.audio.play('checkpoint', { rate: 0.8 });
    this.audio.music('awaken', 3);
    yield 0.8;
    this.say(STORY.AWAKEN, { dur: 5.5 });
    yield 2.4;
    p.frozen = false;
    this.cinematic = 0;
    yield 3;
    this.showZoneTitle();
    yield 6;
    this.audio.music('remnants', 6);
  }

  showZoneTitle() { this.zoneCard = { t: 0 }; }

  // ---------- 방 ----------
  enterRoom(room, instant = false) {
    if (!room) return;
    const prev = this.room;
    this.room = room;
    if (!this.save.visited.includes(room.id)) this.save.visited.push(room.id);
    // 이전 방 물체 정리
    this.enemies = []; this.hazards = []; this.pwaves = []; this.entities = []; this.boss = null;
    this.pickups = this.pickups.filter((f) => !f.heal && len(f.x - this.player.x, f.y - this.player.y) < 200);
    room.ents.forEach((e, i) => {
      const x = (room.gx + e.x) * TS + 8, y = (room.gy + e.y + 1) * TS;
      const key = `${room.id}:${i}`;
      switch (e.type) {
        case 'shard': case 'bulwark': case 'fractal': case 'orbit': {
          if (this.killed.has(key)) break;
          const yy = e.type === 'shard' || e.type === 'orbit' ? y - 8 : y;
          const en = makeEnemy(this, e.type, x, yy, { ...e, key });
          if (en) this.enemies.push(en);
          break;
        }
        case 'frags':
          if (this.save.taken.includes(key)) break;
          for (let k = 0; k < e.n; k++) {
            const f = new Fragment(this, x + rand(-24, 24), y - 8 + rand(-10, 10), { speed: 0, delay: 99 });
            f.key = key; f.idle = true; f.baseY = f.y;
            this.pickups.push(f);
          }
          break;
        case 'cache': if (!this.save.taken.includes(key)) this.entities.push(new Cache(this, x, y, { ...e, key })); break;
        case 'memory': if (!this.save.memories.includes(e.idx)) this.entities.push(new Memory(this, x, y, { ...e, key })); break;
        case 'checkpoint': this.entities.push(new Checkpoint(this, x + 16, y, e)); break;
        case 'shrine': this.entities.push(new Shrine(this, x, y, e)); break;
        case 'rift': this.entities.push(new Rift(this, x, y)); break;
        case 'boss':
          if (!this.save.bossDefeated) this.boss = new Collapsed(this, x, y, room);
          break;
      }
    });
    this.arena = null;
    if (room.meta.arena && !this.save.cleared.includes(room.id)) this.arena = { room, wave: -1, locked: false, cleared: false, delay: 0 };
    this.bossTriggered = false;
    if (prev && !instant) this.writeSave();
  }

  roomClamp(room, x, y) {
    const hw = this.cam.w / 2 / this.cam.zoom, hh = this.cam.h / 2 / this.cam.zoom;
    const cx = room.pw <= hw * 2 ? room.px + room.pw / 2 : clamp(x, room.px + hw, room.px + room.pw - hw);
    const cy = room.ph <= hh * 2 ? room.py + room.ph / 2 : clamp(y, room.py + hh, room.py + room.ph - hh);
    return { x: cx, y: cy };
  }
  camTarget() {
    const p = this.player;
    if (this.camFocus) return this.camFocus;
    const t = { x: p.x + p.facing * 22 + p.vx * 0.12, y: p.y - 18 + clamp(p.vy * 0.08, -10, 24) };
    const b = this.boss;
    if (b && b.alive && b.phase >= 1 && b.room === this.room) {
      // 보스전에서는 CORE와 보스가 함께 보이도록 시선을 위로 끌어올린다
      t.y = Math.min(t.y, lerp(p.y, b.y, 0.5) + 10);
      t.x = lerp(t.x, b.x, 0.18);
    }
    return t;
  }
  snapCamera() {
    const t = this.camTarget();
    const c = this.roomClamp(this.room, t.x, t.y);
    this.cam.x = c.x; this.cam.y = c.y;
  }
  updateCamera(dt) {
    const p = this.player;
    if (this.transition) return;
    const t = this.camTarget();
    const c = this.roomClamp(this.room, t.x, t.y);
    const rx = this.camFocus ? 3 : 7, ry = this.camFocus ? 3 : (p.vy > 220 ? 10 : 5);
    this.cam.x = damp(this.cam.x, c.x, rx, dt);
    this.cam.y = damp(this.cam.y, c.y, ry, dt);
    this.cam.zoom = damp(this.cam.zoom, this.zoomTarget ?? 1, 3, dt);
  }

  checkRoomChange() {
    const p = this.player;
    if (p.dead || this.transition) return;
    const r = this.world.roomAt(p.x, p.y);
    if (!r) {
      // 지도 밖으로 떨어지면 안전한 땅으로
      if (!this.hazardT) p.hurt(1, p.x, p.y, { hazard: true });
      return;
    }
    if (r !== this.room) {
      const from = { x: this.cam.x, y: this.cam.y };
      const old = this.room;
      this.enterRoom(r);
      const t = this.camTarget();
      const to = this.roomClamp(r, t.x, t.y);
      this.transition = { from, to, t: 0, dur: 0.42, old };
      // 들어선 방향으로 살짝 밀어 넣는다
      p.x += Math.sign(p.vx || p.facing) * 2;
      if (r.py + r.ph <= old.py + 1 || p.vy < -50) p.vy = Math.min(p.vy, -260);
    }
  }

  // ---------- 전투 공용 ----------
  targets() {
    const t = [];
    for (const e of this.enemies) if (e.alive) t.push(e);
    for (const h of this.hazards) if (h.alive && h.hurtTest && h instanceof Bolt) t.push(h);
    for (const e of this.entities) if (e instanceof Cache && e.alive) t.push(e);
    if (this.boss && this.boss.alive && this.boss.phase >= 1) t.push(this.boss);
    return t;
  }
  nearestTarget(x, y, maxD) {
    let best = null, bd = maxD;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = len(e.x - x, e.y - y);
      if (d < bd) { bd = d; best = e; }
    }
    if (this.boss && this.boss.alive && this.boss.phase >= 1 && this.boss.phase <= 2) {
      const d = len(this.boss.x - x, this.boss.y - y) - 25;
      if (d < bd) { bd = d; best = this.boss; }
    }
    return best;
  }
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
  slowmo(scale, dur) { this.slowTarget = scale; this.slowT = dur; }

  onEnemyHit(e, dx, dy, ix, iy, heavy, boss) {
    this.hitstop(heavy ? 0.08 : 0.05);
    this.fx.shake(heavy ? 0.22 : 0.12, [dx, dy]);
    const a = Math.atan2(dy, dx);
    this.fx.sparks(ix, iy, heavy ? 12 : 7, a, 0.9, heavy ? 280 : 220, '#ffffff', { life: 0.22 });
    this.fx.sparks(ix, iy, heavy ? 6 : 3, a, 0.6, 180, '#ff8a75', { life: 0.3 });
    this.fx.glowPuff(ix, iy, heavy ? 26 : 18, '#ffd2c4', 0.16, 1, true);
    this.fx.ring(ix, iy, 2, heavy ? 22 : 14, '#ffffff', 0.18, 1.2);
    for (let i = 0; i < (heavy ? 4 : 2); i++) this.fx.tri(ix, iy, { ang: a + rand(-0.8, 0.8), speed: rand(80, 200), size: rand(1, 2.2), fill: '#e8eef3', life: 0.5 });
    this.hitAlt = !this.hitAlt;
    this.audio.play(this.hitAlt ? 'hit1' : 'hit2', { vol: boss ? 1 : 0.9 });
    if (heavy) this.audio.play('thud', { vol: 0.7 });
  }
  onDeflect(e, dx, dy, ix, iy) {
    this.hitstop(0.06);
    this.fx.shake(0.15, [-dx, 0]);
    this.fx.sparks(ix, iy, 12, Math.atan2(-dy, -dx), 1.1, 260, '#dff4ff', { life: 0.25 });
    this.fx.ring(ix, iy, 3, 16, '#bfe9ff', 0.2, 1.5);
    this.audio.play('deflect');
    e.flash = 0.4;
  }
  onEnemyKilled(e, dx, dy, ix, iy) {
    const poly = e.worldPoly();
    this.fx.shatter(poly, ix, iy, dx, dy, { cuts: e.r > 10 ? 8 : 6, fill: '#e3eaf0', edge: '#ffffff', glow: '#ff8a75', power: e.r > 10 ? 1.1 : 0.9, scale: e.r / 10, flashR: e.r * 3, sparks: 12, fadeFill: true });
    this.fx.ring(e.x, e.y, 4, e.r * 3.2, '#ffd2c4', 0.35, 2);
    this.hitstop(0.1);
    this.fx.shake(0.32, [dx, dy]);
    this.audio.play(choose(['shatter1', 'shatter2', 'shatter3']));
    this.audio.play('thud', { vol: 0.6 });
    this.spawnFrags(e.x, e.y, e.frags);
    if (Math.random() < 0.12 + this.stats.healChance) this.spawnFrags(e.x, e.y, 1, { heal: true });
    if (e.key) this.killed.add(e.key);
    if (e instanceof Fractal && e.size > 0) {
      for (const s of [-1, 1]) {
        const c = new Fractal(this, e.x + s * e.r * 0.5, e.y, { size: e.size - 1, keepY: true, child: true });
        c.vx = s * 120 + dx * 60; c.vy = -200; c.state = 'hop'; c.aggro = true;
        this.enemies.push(c);
      }
    }
    if (this.stats.chain) {
      const ex = e.x, ey = e.y;
      this.run((function* (g) {
        yield 0.08;
        for (const o of g.enemies) {
          if (!o.alive || o === e) continue;
          if (len(o.x - ex, o.y - ey) < 52) {
            g.fx.sparks(ex, ey, 4, Math.atan2(o.y - ey, o.x - ex), 0.2, 300, '#ff9b7a');
            o.takeHit(1, Math.sign(o.x - ex), 0, o.x, o.y, 'chain');
          }
        }
      })(this));
    }
  }

  spawnFrags(x, y, n, opt = {}) {
    for (let i = 0; i < n; i++) this.pickups.push(new Fragment(this, x + rand(-3, 3), y + rand(-3, 3), { ...opt, delay: rand(0.3, 0.55) + i * 0.012 }));
  }
  spawnBolt(x, y, vx, vy, opt) { this.hazards.push(new Bolt(this, x, y, vx, vy, opt)); }
  spawnHazard(h) { this.hazards.push(h); }
  spawnWave(x, y, dx, dy) { this.pwaves.push(new Wave(this, x + dx * 14, y + dy * 14, dx, dy)); }

  absorb(f) {
    const p = this.player;
    const now = this.time;
    this.pickCombo = now - this.pickLast < 0.45 ? Math.min(this.pickCombo + 1, 18) : 0;
    this.pickLast = now;
    if (f.heal) {
      if (p.energy < this.stats.maxEnergy) p.energy++;
      this.fx.ring(p.x, p.y, 3, 22, '#ffffff', 0.35, 1.5);
      this.fx.glowPuff(p.x, p.y, 26, '#ffffff', 0.3);
      this.audio.play('checkpoint', { vol: 0.6, rate: 1.4 });
      return;
    }
    if (f.key && !this.save.taken.includes(f.key)) this.save.taken.push(f.key);
    this.save.frags += f.value;
    this.save.gauge += f.value;
    p.glowK = Math.min(1, p.glowK + 0.25);
    this.fx.glowPuff(p.x, p.y, 12, '#46e0d0', 0.18);
    this.audio.play('pickup', { rate: 1 + this.pickCombo * 0.045, gap: 0.02, vary: 0 });
    if (this.stats.healChance && Math.random() < this.stats.healChance * 0.4 && p.energy < this.stats.maxEnergy) {
      p.energy++;
      this.fx.ring(p.x, p.y, 3, 18, '#ffd98a', 0.3, 1.2);
    }
    const need = needFor(this.stats.total);
    if (!this.growthReady && this.save.gauge >= need && this.stats.total < 15) {
      this.growthReady = true;
      this.hud.growthPulse = 1;
      this.audio.play('shrine', { vol: 0.5, rate: 1.3 });
      this.showToast(STORY.PROMPTS.growth[this.hud.deviceKey()] || STORY.PROMPTS.growth.kb, 4);
    }
  }

  applyGrowth(branchId) {
    const need = needFor(this.stats.total);
    if (this.save.gauge < need || this.levels[branchId] >= 5) return false;
    this.save.gauge -= need;
    this.levels[branchId]++;
    const prevMax = this.stats.maxEnergy;
    this.stats = computeStats(this.levels);
    const p = this.player;
    if (this.stats.maxEnergy > prevMax) p.energy += this.stats.maxEnergy - prevMax;
    p.energy = Math.min(this.stats.maxEnergy, p.energy + 1);
    p.syncShards();
    this.growthReady = this.save.gauge >= needFor(this.stats.total) && this.stats.total < 15;
    const b = BRANCHES.find((q) => q.id === branchId);
    this.fx.ring(p.x, p.y, 4, 70, b.color, 0.8, 2.5);
    this.fx.ring(p.x, p.y, 4, 40, '#ffffff', 0.5, 1.5);
    for (let i = 0; i < 24; i++) this.fx.spark(p.x, p.y, (i / 24) * TAU, 200, b.color, { life: 0.5 });
    this.fx.flashScreen(0.35, b.color);
    this.audio.play('levelup');
    this.writeSave();
    return true;
  }

  hitCrack(c, dir, x, y) {
    c.hp--; c.flash = 1;
    c.net.hit(x - (c.x + c.w / 2), y - (c.y + c.h / 2), 1.3 + (3 - c.hp) * 0.4, Math.atan2(dir[1], dir[0]));
    this.hitstop(0.05);
    this.fx.shake(0.15, dir);
    this.fx.sparks(x, y, 8, Math.atan2(-dir[1], -dir[0]), 1, 200, '#bff7f0');
    this.audio.play('hit1', { rate: 0.8 });
    if (c.hp <= 0) {
      this.world.breakCrack(c);
      for (const [tx, ty] of c.tiles) {
        const px = tx * TS, py = ty * TS;
        this.fx.shatter([[px, py], [px + TS, py], [px + TS, py + TS], [px, py + TS]], px + 8, py + 8, dir[0], dir[1], { cuts: 4, fill: '#1c4357', edge: '#74f4e2', power: 0.7 });
      }
      this.audio.play('rockbreak');
      this.fx.shake(0.35);
      this.hitstop(0.08);
      this.save.broken.push(c.id);
      this.writeSave();
    }
  }

  markTaken(key) { if (key && !this.save.taken.includes(key)) { this.save.taken.push(key); this.writeSave(); } }

  activateCheckpoint(cp) {
    const p = this.player;
    const first = this.save.checkpoint !== cp.cid;
    for (const e of this.entities) if (e instanceof Checkpoint) e.active = e === cp;
    this.save.checkpoint = cp.cid;
    p.energy = this.stats.maxEnergy;
    p.revived = false;
    this.killed = new Set();
    this.fx.ring(cp.x, cp.y - 26, 6, 60, '#bff7f0', 0.7, 2);
    this.fx.glowPuff(cp.x, cp.y - 26, 50, '#46e0d0', 0.6);
    this.audio.play('checkpoint');
    this.showToast(first ? '공명석이 너를 기억한다 · 에너지 회복' : '에너지 회복', 2.4);
    this.writeSave();
  }

  readMemory(m) {
    if (!this.save.memories.includes(m.idx)) this.save.memories.push(m.idx);
    this.writeSave();
    const M = STORY.MEMORIES[m.idx];
    this.audio.play('shrine', { vol: 0.7 });
    this.audio.duck(0.45, 4);
    this.fx.ring(m.x, m.y, 4, 40, '#ffd98a', 0.6, 1.5);
    this.say(M.lines, { style: 'memory', title: M.title, dur: 9 });
  }

  grantAbility(sh) {
    const g = this;
    this.run((function* () {
      const p = g.player;
      p.frozen = true; p.vx = 0;
      g.cinematic = 1;
      g.camFocus = { x: sh.x, y: sh.y - 30 };
      g.zoomTarget = 1.25;
      g.audio.play('shrine');
      g.audio.duck(0.3, 3);
      yield 0.6;
      for (let i = 0; i < 18; i++) {
        const a = rand(0, TAU);
        g.fx.mote(sh.x + Math.cos(a) * 50, sh.y - 22 + Math.sin(a) * 40, '#c3a4ff', { vx: -Math.cos(a) * 80, vy: -Math.sin(a) * 60, life: 0.8, drag: 0, r: 1.2, glow: 6 });
      }
      yield 0.9;
      g.fx.ring(p.x, p.y, 4, 50, '#c3a4ff', 0.7, 2);
      g.fx.flashScreen(0.5, '#c3a4ff');
      g.audio.play('levelup', { rate: 0.8 });
      g.save.abilities.push(sh.ability);
      g.writeSave();
      g.say(STORY.SHRINE, { dur: 4.5 });
      yield 1.6;
      g.camFocus = null; g.zoomTarget = 1;
      p.frozen = false; g.cinematic = 0;
      yield 0.6;
      g.showToast(STORY.SHRINE_HINT, 5);
    })());
  }

  // ---------- 죽음과 재시작 ----------
  onPlayerDeath() {
    this.save.deaths++;
    this.audio.music(null, 1.2);
    this.audio.setCombat(false);
    const g = this;
    this.run((function* () {
      g.slowmo(0.3, 0.8);
      yield 1.0;
      g.say(['형태가 흩어졌다.'], { dur: 2.2, style: 'center' });
      yield 1.0;
      g.fadeTarget = 1;
      yield 0.9;
      g.respawn();
      yield 0.3;
      g.fadeTarget = 0;
    })());
  }
  respawn() {
    const sp = this.spawnPoint();
    this.killed = new Set();
    this.boss = null;
    this.player = new Player(this, sp.x, sp.y);
    this.player.energy = this.stats.maxEnergy;
    this.pickups = [];
    this.transition = null; this.camFocus = null; this.zoomTarget = 1; this.cinematic = 0;
    this.world.setGate('gauntlet', false); this.world.setGate('boss', false);
    this.room = null;
    this.enterRoom(this.world.roomAt(sp.x, sp.y), true);
    this.snapCamera();
    this.audio.music('remnants', 2);
    this.writeSave();
  }
  hazardRespawn() {
    const p = this.player, g = this;
    if (this.hazardT) return;
    this.hazardT = true;
    this.run((function* () {
      p.frozen = true;
      g.fadeTarget = 0.85;
      yield 0.35;
      p.x = p.lastSafe.x; p.y = p.lastSafe.y; p.vx = 0; p.vy = 0;
      p.dashT = 0; p.atk = null; p.phase = false;
      const r = g.world.roomAt(p.x, p.y);
      if (r && r !== g.room) g.enterRoom(r, true);
      g.snapCamera();
      g.fadeTarget = 0;
      yield 0.15;
      p.frozen = false;
      p.iframes = 1.2;
      g.hazardT = false;
    })());
  }

  // ---------- 전투방, 보스 ----------
  updateArena(dt) {
    const A = this.arena;
    if (!A || A.cleared) return;
    const p = this.player, r = A.room;
    if (!A.locked) {
      if (p.x > r.px + 5 * TS && p.x < r.px + r.pw - 5 * TS && p.grounded) {
        A.locked = true;
        this.world.setGate(r.id, true);
        this.audio.play('gate');
        this.fx.shake(0.3);
        A.delay = 0.6;
        this.showToast('잔해가 길을 막는다', 2);
      }
      return;
    }
    if (A.delay > 0) { A.delay -= dt; if (A.delay <= 0) this.spawnWave2(A); return; }
    const left = this.enemies.filter((e) => e.alive && !e.minor).length;
    if (left === 0) {
      if (A.wave + 1 < r.meta.arena.waves.length) A.delay = 0.9;
      else {
        A.cleared = true;
        this.world.setGate(r.id, false);
        this.save.cleared.push(r.id);
        this.writeSave();
        this.audio.play('gate', { rate: 1.2 });
        this.slowmo(0.4, 0.5);
        this.showToast('회랑이 다시 열린다', 2.4);
      }
    }
  }
  spawnWave2(A) {
    A.wave++;
    const r = A.room;
    for (const s of r.meta.arena.waves[A.wave]) {
      const x = (r.gx + s.x) * TS + 8, y = (r.gy + s.y + 1) * TS;
      const yy = s.type === 'shard' || s.type === 'orbit' ? y - 8 : y;
      const e = makeEnemy(this, s.type, x, yy, { ...s, spawnIn: true });
      e.aggro = true;
      this.enemies.push(e);
      this.fx.ring(x, yy - 8, 4, 30, '#ff8a75', 0.5, 2);
    }
    this.audio.play('charge', { rate: 0.7 });
  }

  updateBossTrigger() {
    const b = this.boss;
    if (!b || this.bossTriggered || this.save.bossDefeated) return;
    const p = this.player, r = this.room;
    if (p.x > r.px + 7 * TS && p.grounded) {
      this.bossTriggered = true;
      this.run(this.bossIntro());
    }
  }
  *bossIntro() {
    const b = this.boss, p = this.player;
    p.frozen = true; p.vx = 0;
    this.cinematic = 1;
    this.world.setGate('boss', true);
    this.audio.play('gate');
    this.audio.music(null, 1);
    yield 0.6;
    this.camFocus = { x: b.x, y: b.y + 10 };
    this.zoomTarget = 0.92;
    yield 0.8;
    b.awaken();
    this.fx.shake(0.4);
    yield 1.2;
    this.audio.music('boss', 0.3);
    this.bossCard = { t: 0 };
    this.fx.flashScreen(0.3, '#ff8a75');
    yield 2.2;
    this.camFocus = null; this.zoomTarget = 1;
    p.frozen = false;
    this.cinematic = 0;
  }
  bossDying(b) {
    this.slowmo(0.25, 1.8);
    this.audio.music(null, 1.5);
    this.fx.flashScreen(0.5, '#ffffff');
    this.hitstop(0.2);
    this.camFocus = { x: b.x, y: b.y };
    this.zoomTarget = 1.15;
  }
  bossDefeated(b) {
    const g = this;
    this.save.bossDefeated = true;
    this.writeSave();
    this.fx.flashScreen(1, '#ffffff');
    this.fx.shake(1);
    this.hazards = [];
    this.run((function* () {
      yield 1.2;
      g.camFocus = null; g.zoomTarget = 1;
      g.say(STORY.BOSS_DEFEAT, { dur: 6 });
      yield 2.5;
      g.world.setGate('boss', false);
      g.audio.play('gate');
      yield 3;
      g.audio.music('awaken', 4);
    })());
  }

  enterRift() {
    const g = this;
    this.save.finished = true;
    this.writeSave();
    this.run((function* () {
      const p = g.player;
      p.frozen = true;
      g.fx.flashScreen(0.6, '#ffd98a');
      g.audio.play('shrine', { rate: 0.8 });
      g.fadeTarget = 1;
      yield 1.6;
      g.state = 'end';
      g.endCard = { t: 0 };
      g.audio.music('title', 3);
      g.fadeTarget = 0;
    })());
  }

  // ---------- 루프 ----------
  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.realTime += dt;
    this.input.poll();
    this.acc += dt;
    let n = 0;
    while (this.acc >= STEP && n < 12) {
      this.tick(STEP);
      this.input.consume();
      this.acc -= STEP; n++;
    }
    if (n >= 12) this.acc = 0;
    this.render();
    requestAnimationFrame((t) => this.frame(t));
  }

  tick(dt) {
    this.hud.update(dt);
    this.fade = damp(this.fade, this.fadeTarget, this.fadeTarget > this.fade ? 4 : 3, dt);
    if (this.state === 'boot' || this.state === 'title' || this.state === 'end') {
      this.time += dt;
      this.hud.menuInput();
      this.updateScripts(dt);
      return;
    }
    if (this.state === 'pause' || this.state === 'growth' || this.state === 'map') {
      this.hud.menuInput();
      return;
    }
    // play
    const inp = this.input;
    if (inp.pressed.pause && !this.cinematic) { this.state = 'pause'; this.hud.menuIndex = 0; this.audio.play('ui_click'); return; }
    if (inp.pressed.map && !this.cinematic) { this.state = 'map'; this.audio.play('ui_click'); return; }
    if (inp.pressed.growth && !this.cinematic && !this.player.dead) {
      this.state = 'growth'; this.hud.menuIndex = 0; this.audio.play('ui_click'); return;
    }
    if (inp.pressed.click || (inp.tapsThisFrame && inp.tapsThisFrame.length)) this.hud.handleTap();
    if (this.state !== 'play') return;

    // 느린 시간
    if (this.slowT > 0) { this.slowT -= dt; if (this.slowT <= 0) this.slowTarget = 1; }
    this.timeScale = damp(this.timeScale, this.slowTarget, this.slowTarget < this.timeScale ? 20 : 4, dt);
    const gdt = dt * this.timeScale;
    this.updateScripts(gdt);
    this.fx.update(dt, this.world);

    if (this.hitstopT > 0) {
      this.hitstopT -= dt;
      this.player.captureInput();
      this.updateCamera(dt);
      return;
    }
    this.time += gdt;
    this.save.time += gdt;

    if (this.transition) {
      const T = this.transition;
      T.t += dt;
      const k = ease.inOutCubic(clamp(T.t / T.dur, 0, 1));
      this.cam.x = lerp(T.from.x, T.to.x, k);
      this.cam.y = lerp(T.from.y, T.to.y, k);
      this.player.updateVisual(dt);
      this.player.captureInput();
      if (T.t >= T.dur) this.transition = null;
      return;
    }

    this.player.update(gdt);
    this.checkRoomChange();
    for (const e of this.enemies) if (e.alive) e.update(gdt);
    this.enemies = this.enemies.filter((e) => e.alive);
    if (this.boss) this.boss.update(gdt);
    for (const h of this.hazards) h.update(gdt);
    this.hazards = this.hazards.filter((h) => h.alive);
    for (const w of this.pwaves) w.update(gdt);
    this.pwaves = this.pwaves.filter((w) => w.alive);
    for (const e of this.entities) e.update(gdt);
    this.entities = this.entities.filter((e) => e.alive !== false);
    for (const f of this.pickups) {
      if (f.idle) {
        // 놓여 있는 파편: 가까이 가면 깨어난다
        f.t += gdt; f.rot += gdt * 2;
        f.y = f.baseY + Math.sin(f.t * 2 + f.x) * 2;
        if (len(f.x - this.player.x, f.y - this.player.y) < this.stats.magnet * 0.8) { f.idle = false; f.delay = 0; f.t = 0.3; }
      } else f.update(gdt);
    }
    this.pickups = this.pickups.filter((f) => f.alive);
    for (const c of this.world.cracks) { c.flash = Math.max(0, c.flash - dt * 6); c.net.update(dt); }
    this.updateArena(gdt);
    this.updateBossTrigger();
    this.updateSecrets();
    this.updateCamera(dt);
    this.updateCombatMusic(dt);
    this.hud.updatePrompts();
  }

  updateSecrets() {
    const p = this.player;
    for (const s of this.room.secrets) {
      s.alpha = s.alpha ?? (this.save.secrets.includes(s.id) ? 0 : 1);
      const inside = p.x > s.x * TS && p.x < (s.x + s.w) * TS && p.y > s.y * TS - 8 && p.y < (s.y + s.h) * TS + 8;
      if (inside && !this.save.secrets.includes(s.id)) {
        this.save.secrets.push(s.id);
        this.writeSave();
        this.audio.play('shrine', { vol: 0.5, rate: 1.5 });
        this.showToast('숨겨진 공간', 2);
      }
      const target = this.save.secrets.includes(s.id) ? 0 : 1;
      s.alpha = damp(s.alpha, target, 4, STEP);
    }
  }

  updateCombatMusic(dt) {
    if (this.audio.current !== 'remnants') return;
    const fighting = (this.arena && this.arena.locked && !this.arena.cleared) || this.enemies.some((e) => e.alive && e.aggro && !e.minor && len(e.x - this.player.x, e.y - this.player.y) < 260);
    if (fighting) { this.combatCalm = 0; this.audio.setCombat(true); }
    else { this.combatCalm += dt; if (this.combatCalm > 3.5) this.audio.setCombat(false); }
  }

  // ---------- 그리기 ----------
  render() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if (this.state === 'boot' || this.state === 'title') {
      this.hud.drawTitle(ctx);
      return;
    }
    if (this.state === 'end') { this.hud.drawEnd(ctx); return; }

    const s = this.scale, cam = this.cam;
    // 배경 (화면 공간)
    ctx.save();
    ctx.scale(s, s);
    this.bg.draw(ctx, cam, cam.w, cam.h, this.realTime);
    ctx.restore();

    // 월드
    ctx.save();
    ctx.translate(this.W / 2, this.H / 2);
    ctx.scale(s * cam.zoom, s * cam.zoom);
    ctx.translate(-cam.x + this.fx.shakeX, -cam.y + this.fx.shakeY);
    this.world.draw(ctx, cam, this);
    for (const e of this.entities) e.draw(ctx);
    if (this.boss) this.boss.draw(ctx);
    for (const e of this.enemies) e.draw(ctx);
    this.fx.draw(ctx, 'parts');
    for (const f of this.pickups) f.draw(ctx);
    this.player.draw(ctx);
    for (const w of this.pwaves) w.draw(ctx);
    for (const h of this.hazards) h.draw(ctx);
    this.drawSecretCovers(ctx);
    this.fx.draw(ctx, 'top');
    ctx.restore();

    this.drawScreenFx(ctx);
    this.hud.draw(ctx);
  }

  drawSecretCovers(ctx) {
    for (const r of this.world.rooms) {
      for (const s of r.secrets) {
        const a = s.alpha ?? (this.save.secrets.includes(s.id) ? 0 : 1);
        if (a <= 0.01) continue;
        const path = new Path2D();
        path.rect(s.x * TS - 1, s.y * TS - 1, s.w * TS + 2, s.h * TS + 2);
        this.world.fillRock(ctx, this.cam, path, a);
      }
    }
  }

  drawScreenFx(ctx) {
    const W = this.W, H = this.H;
    if (!this.vignette) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(128, 128, 60, 128, 128, 182);
      grd.addColorStop(0, 'rgba(2,6,14,0)');
      grd.addColorStop(1, 'rgba(2,6,14,0.6)');
      g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
      this.vignette = c;
    }
    ctx.drawImage(this.vignette, 0, 0, W, H);
    // 낮은 체력일 때 가장자리가 붉게 맥동
    const p = this.player;
    if (p && p.energy <= 1 && !p.dead) {
      const a = 0.18 + 0.1 * Math.sin(this.realTime * 5);
      const grd = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
      grd.addColorStop(0, 'rgba(255,90,70,0)');
      grd.addColorStop(1, `rgba(255,90,70,${a})`);
      ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    }
    if (this.fx.flash > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.fx.flash * 0.6;
      ctx.fillStyle = this.fx.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // 연출 중 위아래 띠
    this.cineBar = damp(this.cineBar || 0, this.cinematic ? 1 : 0, 5, 1 / 60);
    if (this.cineBar > 0.01) {
      const h = H * 0.08 * this.cineBar;
      ctx.fillStyle = '#02060e';
      ctx.fillRect(0, 0, W, h); ctx.fillRect(0, H - h, W, h);
    }
    if (this.fade > 0.003) {
      ctx.fillStyle = `rgba(2,6,14,${this.fade})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
}

// 글꼴을 기다린 뒤 시작
(async () => {
  try {
    const loads = ['400 16px Pretendard', '600 16px Pretendard', '300 16px Jost', '500 16px Jost'].map((f) => document.fonts.load(f, 'FRACTURE 가'));
    await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 3000))]);
  } catch (e) {}
  new Game();
})();
