// 경기장 하나 = Durable Object 하나.
// 플레이어 입력을 받아 물리를 돌리고(서버가 최종 판정), 보스 패턴을 진행하고,
// 초당 20번 스냅샷을 보내요. 모은 데미지는 1초마다 코어(전 세계 체력)로 보내요.

import { DurableObject } from 'cloudflare:workers';
import {
  ACTION,
  BEAM,
  SLAM,
  type BossAction,
  actionDuration,
  activeAction,
  bossPose,
  slamImpactAt,
} from '../shared/boss';
import {
  BOSS_DMG,
  CUBE_HALF,
  PLAYER,
  SERVER_TICK_HZ,
  TILE_N,
  WEAPONS,
  serverClock,
} from '../shared/constants';
import {
  type WeakTile,
  bladeDamage,
  isWeak,
  rayBoxes,
  rayCube,
  rifleDamage,
  tileIndex,
} from '../shared/combat';
import { spawnPoint } from '../shared/map';
import { type V3, dist3, dot3, len3, madd3, norm3, sub3 } from '../shared/math';
import { MODE, type InputCmd, type Phys, type StepEvents, eyeWorld, feetWorld, newPhys, step } from '../shared/physics';
import {
  type AttackMsg,
  type ClientEvent,
  type GlobalState,
  type HitRec,
  MSG,
  PF,
  type RemotePlayer,
  type ServerEvent,
  WEAPON_ID,
  decodeAttack,
  decodeInputs,
  encodeSnapshot,
  encodeSnapshotShared,
  readMessage,
} from '../shared/protocol';
import type { Env } from './env';

interface SP {
  id: number;
  name: string;
  ws: WebSocket;
  phys: Phys;
  queue: InputCmd[];
  ack: number;
  budget: number;
  look: V3;
  hp: number;
  alive: boolean;
  respawnAt: number;
  lastFire: number;
  lastSwing: number;
  combo: number;
  slot: number;
  attacked: boolean;
  damageDealt: number;
}

const TICK = 1 / SERVER_TICK_HZ;
const INPUT_BUDGET_PER_TICK = TICK * 60 * 1.08; // 약간의 여유
const INPUT_BUDGET_MAX = 14;

function cleanName(raw: string | null, id: number) {
  const n = (raw ?? '').replace(/[\u0000-\u001f<>&"'`]/g, '').trim().slice(0, 12);
  return n || `큐브헌터${String(id).padStart(3, '0')}`;
}

export class Arena extends DurableObject<Env> {
  private players = new Map<number, SP>();
  private nextId = 1;
  private arenaId = '';
  private actions: BossAction[] = [];
  private actionSeq = 0;
  private nextActionAt = 0;
  private beamHit = new Set<string>();
  private waveHit = new Set<string>();
  private weak: WeakTile | null = null;
  private weakUntil = 0;
  private hits: HitRec[] = [];
  private pendingDamage = 0;
  private lastReport = 0;
  private reporting = false;
  private global: GlobalState = { hp: 0, maxHp: 1, dps: 0, online: 0, season: 1, state: 0 };
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    this.arenaId = url.searchParams.get('arena') || this.arenaId || 'arena-x';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.onConnect(server, url.searchParams.get('name'));
    return new Response(null, { status: 101, webSocket: client });
  }

  private onConnect(ws: WebSocket, rawName: string | null) {
    const id = this.nextId++;
    if (this.nextId > 60000) this.nextId = 1;
    const p: SP = {
      id,
      name: cleanName(rawName, id),
      ws,
      phys: newPhys(spawnPoint(id + Math.random() * 10)),
      queue: [],
      ack: 0,
      budget: 6,
      look: [0, 0, -1],
      hp: PLAYER.maxHp,
      alive: true,
      respawnAt: 0,
      lastFire: 0,
      lastSwing: 0,
      combo: 0,
      slot: 0,
      attacked: false,
      damageDealt: 0,
    };
    this.players.set(id, p);

    const names: Record<number, string> = {};
    for (const q of this.players.values()) names[q.id] = q.name;
    this.sendJson(p, { type: 'welcome', id, arena: this.arenaId, names, actions: this.actions, weak: this.weak });
    this.broadcast({ type: 'join', id, name: p.name }, id);
    this.broadcast({ type: 'feed', text: `${p.name} 님이 들어왔어요`, kind: 'join' }, id);

    ws.addEventListener('message', (ev) => {
      try {
        this.onMessage(p, ev.data);
      } catch (e) {
        console.error('bad message', e);
      }
    });
    const bye = () => this.onClose(p);
    ws.addEventListener('close', bye);
    ws.addEventListener('error', bye);

    if (this.global.maxHp <= 1) void this.report(true);
    if (!this.timer) {
      this.lastTick = serverClock();
      this.timer = setInterval(() => this.tick(), 1000 / SERVER_TICK_HZ);
    }
  }

  private onClose(p: SP) {
    if (!this.players.has(p.id)) return;
    this.players.delete(p.id);
    this.broadcast({ type: 'leave', id: p.id });
    if (this.players.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.actions = [];
      void this.report(true);
    }
  }

  private onMessage(p: SP, data: string | ArrayBuffer) {
    if (typeof data === 'string') {
      const m = JSON.parse(data) as ClientEvent;
      if (m.type === 'ping') this.sendJson(p, { type: 'pong', c: m.c, s: serverClock() });
      else if (m.type === 'slot') p.slot = m.slot ? 1 : 0;
      return;
    }
    const { type, r } = readMessage(data);
    if (type === MSG.INPUT) {
      const list = decodeInputs(r);
      for (const c of list) {
        if (c.seq <= p.ack) continue;
        p.queue.push(c);
      }
      // 너무 밀리면 오래된 입력은 버림 (보정으로 맞춰짐)
      if (p.queue.length > 90) {
        const drop = p.queue.splice(0, p.queue.length - 30);
        p.ack = drop[drop.length - 1].seq;
      }
    } else if (type === MSG.ATTACK) {
      this.onAttack(p, decodeAttack(r));
    }
  }

  // ─────────────────────────────────────────── 공격 판정 (서버 권위)
  private onAttack(p: SP, a: AttackMsg) {
    if (!p.alive || this.global.state !== 0) return;
    const now = serverClock();
    const t = Math.min(now, Math.max(now - 0.4, a.t));
    const pose = bossPose(t, activeAction(this.actions, t));
    const serverEye = eyeWorld(p.phys, pose);
    // 클라이언트가 보낸 발사 위치가 서버가 아는 위치와 너무 다르면 서버 위치를 씀
    const origin = dist3(a.origin, serverEye) < 4.5 ? a.origin : serverEye;
    const dir = norm3(a.dir);
    if (len3(dir) < 0.5) return;

    let local: V3 | null = null;
    let face = 0;
    let melee = false;
    let combo = 0;

    if (a.weapon === WEAPON_ID.RIFLE) {
      if (now - p.lastFire < WEAPONS.rifle.serverMinInterval) return;
      p.lastFire = now;
      p.attacked = true;
      const hit = rayCube(pose, origin, dir, WEAPONS.rifle.range);
      if (!hit) return;
      const block = rayBoxes(origin, dir, hit.t);
      if (block && block.t < hit.t - 0.01) return;
      local = hit.local;
      face = hit.face;
    } else {
      if (now - p.lastSwing < WEAPONS.blade.serverMinInterval) return;
      const inWindow = now - p.lastSwing < WEAPONS.blade.comboWindow + 0.3;
      combo = a.combo === 0 || (inWindow && a.combo === (p.combo + 1) % 3) ? a.combo : 0;
      p.combo = combo;
      p.lastSwing = now;
      p.attacked = true;
      melee = true;
      const hit = rayCube(pose, origin, dir, WEAPONS.blade.range + 0.6);
      if (hit) {
        local = hit.local;
        face = hit.face;
      } else if (p.phys.mode === MODE.CUBE) {
        // 큐브 위에서 발밑을 베기
        local = [p.phys.p[0], p.phys.p[1], p.phys.p[2]];
        face = p.phys.face;
      } else return;
    }

    const [i, j] = tileIndex(face, local);
    const crit = isWeak(this.weak, face, i, j);
    const dmg = melee ? bladeDamage(combo, crit) : rifleDamage(crit);
    this.pendingDamage += dmg;
    p.damageDealt += dmg;
    this.hits.push({ by: p.id, local, dmg, crit, melee });
  }

  // ─────────────────────────────────────────── 메인 루프
  private tick() {
    const now = serverClock();
    this.lastTick = now;

    // 1) 플레이어 입력 처리 (입력 개수 예산으로 스피드핵 방지)
    for (const p of this.players.values()) {
      p.budget = Math.min(INPUT_BUDGET_MAX, p.budget + INPUT_BUDGET_PER_TICK);
      if (!p.alive) {
        if (p.queue.length) p.ack = p.queue[p.queue.length - 1].seq;
        p.queue.length = 0;
        if (now >= p.respawnAt) this.respawn(p);
        continue;
      }
      while (p.queue.length && p.budget >= 1) {
        const inp = p.queue.shift()!;
        p.budget -= 1;
        inp.t = Math.min(now + 0.05, Math.max(now - 0.5, inp.t));
        const ev: StepEvents = {};
        step(p.phys, inp, activeAction(this.actions, inp.t), ev);
        p.ack = inp.seq;
        p.look = inp.look;
        if (ev.crushed) this.damagePlayer(p, BOSS_DMG.crush, '짓눌림', null);
        if (!p.alive) break;
      }
    }

    // 2) 보스
    this.updateWeak(now);
    this.scheduleAction(now);
    this.updateBeam(now);
    this.updateShockwave(now);

    // 3) 스냅샷 전송
    const list: RemotePlayer[] = [];
    for (const p of this.players.values()) {
      list.push({
        id: p.id,
        mode: p.phys.mode,
        face: p.phys.face,
        pos: p.phys.p,
        look: p.look,
        hp: p.hp,
        flags: (p.alive ? PF.ALIVE : 0) | (p.slot ? PF.MELEE : 0) | (p.attacked ? PF.ATTACKED : 0),
      });
      p.attacked = false;
    }
    const shared = encodeSnapshotShared(this.global, list, this.hits);
    this.hits = [];
    for (const p of this.players.values()) {
      try {
        p.ws.send(encodeSnapshot(now, p.ack, p.phys, p.hp, p.alive, shared));
      } catch {
        this.onClose(p);
      }
    }

    // 4) 전 세계 체력에 데미지 보고 (1초마다)
    if (now - this.lastReport >= 1) void this.report(false);
  }

  private async report(force: boolean) {
    if (this.reporting && !force) return;
    this.reporting = true;
    this.lastReport = serverClock();
    const dmg = this.pendingDamage;
    this.pendingDamage = 0;
    try {
      const core = this.env.CORE.get(this.env.CORE.idFromName('global'));
      const prevSeason = this.global.season;
      const prevState = this.global.state;
      this.global = await core.report(this.arenaId, dmg, this.players.size);
      if (this.global.season !== prevSeason || this.global.state !== prevState) {
        this.broadcast({ type: 'season', season: this.global.season, maxHp: this.global.maxHp, state: this.global.state });
      }
    } catch (e) {
      this.pendingDamage += dmg;
      console.error('report failed', e);
    } finally {
      this.reporting = false;
    }
  }

  private updateWeak(now: number) {
    if (now < this.weakUntil) return;
    const face = Math.floor(Math.random() * 6);
    this.weak = { face, i: 1 + Math.floor(Math.random() * (TILE_N - 2)), j: 1 + Math.floor(Math.random() * (TILE_N - 2)) };
    this.weakUntil = now + 9 + Math.random() * 4;
    this.broadcast({ type: 'weak', w: this.weak });
  }

  private scheduleAction(now: number) {
    if (now < this.nextActionAt || this.global.state !== 0) return;
    const alive = [...this.players.values()].filter((p) => p.alive);
    if (!alive.length) {
      this.nextActionAt = now + 2;
      return;
    }
    // 레이저는 큐브에 올라타지 않은 사람만 노려요 (올라탄 사람은 내려찍기로 흔들어요)
    const pool = alive.filter((p) => p.phys.mode !== MODE.CUBE);
    const kind = !pool.length || Math.random() < 0.42 ? ACTION.SLAM : ACTION.BEAM;
    let target = 0;
    if (kind === ACTION.BEAM) target = pool[Math.floor(Math.random() * pool.length)].id;
    const a: BossAction = { id: ++this.actionSeq, kind, start: now + 0.6, target, dir: null };
    this.actions.push(a);
    if (this.actions.length > 6) this.actions.shift();
    this.broadcast({ type: 'action', a });
    this.nextActionAt = a.start + actionDuration(a) + 3.5 + Math.random() * 4;
  }

  private updateBeam(now: number) {
    const a = activeAction(this.actions, now);
    if (!a || a.kind !== ACTION.BEAM) return;
    const lockAt = a.start + BEAM.track;
    if (!a.dir && now >= lockAt) {
      const pose = bossPose(now, a);
      const tgt = this.players.get(a.target);
      let aim: V3;
      if (tgt && tgt.alive) {
        const f = feetWorld(tgt.phys, pose);
        aim = [f[0], f[1] + 1.0, f[2]];
      } else aim = [0, 0, 60];
      a.dir = norm3(sub3(aim, pose.pos));
      this.broadcast({ type: 'beamLock', id: a.id, dir: a.dir });
    }
    const fireAt = lockAt + BEAM.lock;
    if (a.dir && now >= fireAt && now < fireAt + BEAM.fire) {
      const pose = bossPose(now, a);
      for (const p of this.players.values()) {
        const key = `${a.id}:${p.id}`;
        if (!p.alive || this.beamHit.has(key)) continue;
        // 큐브에 올라탄 사람은 광선이 안 닿아요 (광선은 표면에서 바깥으로 나가요)
        if (p.phys.mode === MODE.CUBE) continue;
        const f = feetWorld(p.phys, pose);
        const c: V3 = [f[0], f[1] + 0.9, f[2]];
        const rel = sub3(c, pose.pos);
        const tt = dot3(rel, a.dir);
        if (tt < CUBE_HALF) continue;
        const off = len3(madd3(rel, a.dir, -tt));
        if (off < BEAM.radius + 0.55) {
          this.beamHit.add(key);
          this.damagePlayer(p, BOSS_DMG.beam, '큐브 레이저', pose.pos);
        }
      }
    }
    if (this.beamHit.size > 500) this.beamHit.clear();
  }

  private updateShockwave(now: number) {
    for (const a of this.actions) {
      if (a.kind !== ACTION.SLAM) continue;
      const el = now - slamImpactAt(a);
      if (el < 0 || el > SLAM.waveLife) continue;
      const pose = bossPose(now, activeAction(this.actions, now));
      const r = el * SLAM.waveSpeed + CUBE_HALF;
      const pr = Math.max(0, el - TICK * 1.5) * SLAM.waveSpeed + CUBE_HALF;
      for (const p of this.players.values()) {
        const key = `${a.id}:${p.id}`;
        if (!p.alive || this.waveHit.has(key) || p.phys.mode !== MODE.WORLD) continue;
        if (p.phys.p[1] > 1.1) continue; // 점프하면 피함
        const dx = p.phys.p[0] - pose.pos[0];
        const dz = p.phys.p[2] - pose.pos[2];
        const d = Math.hypot(dx, dz);
        if (d >= pr - SLAM.waveWidth && d <= r + SLAM.waveWidth) {
          this.waveHit.add(key);
          const k = 1 / Math.max(d, 0.001);
          p.phys.v = [dx * k * 14, 8, dz * k * 14];
          p.phys.ground = false;
          this.damagePlayer(p, BOSS_DMG.shockwave, '충격파', [pose.pos[0], 0, pose.pos[2]]);
        }
      }
    }
    if (this.waveHit.size > 500) this.waveHit.clear();
  }

  private damagePlayer(p: SP, amount: number, src: string, from: V3 | null) {
    if (!p.alive) return;
    p.hp = Math.max(0, p.hp - amount);
    this.sendJson(p, { type: 'hurt', amount, src, from });
    if (p.hp <= 0) {
      p.alive = false;
      p.respawnAt = serverClock() + PLAYER.respawnSec;
      this.broadcast({ type: 'feed', text: `${p.name} 님이 ${src}에 쓰러졌어요`, kind: 'death' });
    }
  }

  private respawn(p: SP) {
    p.phys = newPhys(spawnPoint(p.id * 7 + Math.random() * 100));
    p.hp = PLAYER.maxHp;
    p.alive = true;
    p.queue.length = 0;
    this.sendJson(p, { type: 'respawn' });
  }

  private sendJson(p: SP, m: ServerEvent) {
    try {
      p.ws.send(JSON.stringify(m));
    } catch {
      /* 끊긴 연결은 close 이벤트에서 정리 */
    }
  }

  private broadcast(m: ServerEvent, except = -1) {
    const s = JSON.stringify(m);
    for (const p of this.players.values()) {
      if (p.id === except) continue;
      try {
        p.ws.send(s);
      } catch {
        /* noop */
      }
    }
  }
}

