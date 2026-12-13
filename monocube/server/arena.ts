// 경기장 하나 = Durable Object 하나.
// 플레이어 입력을 받아 물리를 돌리고(서버가 최종 판정), 보스 패턴을 진행하고,
// 초당 20번 스냅샷을 보내요. 모은 데미지는 1초마다 코어(전 세계 체력)로 보내요.

import { DurableObject } from 'cloudflare:workers';
import {
  ACTION,
  ARENA_PATTERN,
  BEAM,
  CORE,
  CORE_TOTAL,
  MINION,
  RAGE,
  RAIN,
  SLAM,
  SURGE,
  SWARM,
  SWEEP,
  type BossAction,
  actionDuration,
  activeAction,
  bossPose,
  coreOpen,
  dirToWorld,
  rageAmount,
  rainImpacts,
  runningActions,
  slamImpactAt,
  surgeBands,
  sweepAngle,
  sweepPhase,
  toWorld,
} from '../shared/boss';
import {
  ARENA_RADIUS,
  BOSS_DMG,
  CUBE_HALF,
  FACE_N,
  FACE_TOP,
  PLAYER,
  SERVER_TICK_HZ,
  TILE_N,
  faceAxis,
  faceSign,
  serverClock,
} from '../shared/constants';
import { Minions, type Minion, type Target } from './minions';
import { type WeakTile, isWeak, rayBoxes, rayCube, tileIndex } from '../shared/combat';
import {
  EARN,
  type MeleeDef,
  type RangedDef,
  meleeDamage,
  meleeDef,
  rangedDamage,
  rangedDef,
  shotsPerSec,
} from '../shared/weapons';
import { type Credit, type Loadout, normalizeToken } from './vault';
import { spawnPoint } from '../shared/map';
import { type V3, dist3, dot3, len3, madd3, norm3, scale3, sub3 } from '../shared/math';
import { MODE, type InputCmd, type Phys, type StepEvents, eyeWorld, feetWorld, newPhys, step } from '../shared/physics';
import {
  type AttackMsg,
  type ClientEvent,
  type GlobalState,
  type HitRec,
  type LoadoutInfo,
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
  /** 계정 (없으면 파편이 저장되지 않음) */
  account: Loadout | null;
  token: string | null;
  ranged: RangedDef;
  rangedLv: number;
  melee: MeleeDef;
  meleeLv: number;
  /** 연사 검사: 남은 발사 수 */
  ammo: number;
  ammoAt: number;
  /** 아직 저장 안 한 파편(소수 포함)과 피해 */
  earn: number;
  earnSent: number;
  dmgUnsaved: number;
  /** 이미 보너스를 받은 코어 노출 */
  coreBonusId: number;
}

const TICK = 1 / SERVER_TICK_HZ;
const INPUT_BUDGET_PER_TICK = TICK * 60 * 1.08; // 약간의 여유
const INPUT_BUDGET_MAX = 14;

/** 각도 th가 a1→a2로 쓸고 지나간 호(여유 margin 포함) 안에 있는지 */
function arcHit(th: number, a1: number, a2: number, margin: number) {
  const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
  const sweep = a2 - a1;
  const d = wrap(th - a1);
  if (sweep >= 0) return d >= -margin && d <= sweep + margin;
  return d <= margin && d >= sweep - margin;
}

/** 탄 퍼짐: dir 주변 원뿔 안에서 무작위 방향 */
function jitterDir(d: V3, spread: number): V3 {
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * spread;
  const up: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const s1 = norm3([d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]);
  const s2: V3 = [d[1] * s1[2] - d[2] * s1[1], d[2] * s1[0] - d[0] * s1[2], d[0] * s1[1] - d[1] * s1[0]];
  return norm3([d[0] + (s1[0] * Math.cos(a) + s2[0] * Math.sin(a)) * r, d[1] + (s1[1] * Math.cos(a) + s2[1] * Math.sin(a)) * r, d[2] + (s1[2] * Math.cos(a) + s2[2] * Math.sin(a)) * r]);
}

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
  private lastHazardT = 0;
  private minions = new Minions();
  private nextRageAt = 0;
  private devSeq = 0;
  private coreAt = 0;
  private lastKind = -1;
  /** 같은 패턴에 연달아 맞지 않게 (키 → 마지막으로 맞은 시각) */
  private hazardHit = new Map<string, number>();
  private lastEarnNotice = 0;
  private lastSave = 0;
  private rageRewarded = new Set<number>();

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    this.arenaId = url.searchParams.get('arena') || this.arenaId || 'arena-x';
    const token = normalizeToken(url.searchParams.get('token'));
    let account: Loadout | null = null;
    if (token) {
      try {
        account = await this.vault().loadout(token);
      } catch (e) {
        console.error('loadout failed', e);
      }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.onConnect(server, account ? account.nick : url.searchParams.get('name'), account, account ? token : null);
    return new Response(null, { status: 101, webSocket: client });
  }

  private vault() {
    return this.env.VAULT.get(this.env.VAULT.idFromName('global'));
  }

  private loadoutInfo(p: SP): LoadoutInfo {
    return { ranged: p.ranged.id, rangedLv: p.rangedLv, melee: p.melee.id, meleeLv: p.meleeLv, saved: !!p.account };
  }

  private applyLoadout(p: SP, a: Loadout | null) {
    p.account = a;
    p.ranged = rangedDef(a?.ranged);
    p.rangedLv = a && p.ranged.id === a.ranged ? a.rangedLv : 0;
    p.melee = meleeDef(a?.melee);
    p.meleeLv = a && p.melee.id === a.melee ? a.meleeLv : 0;
    p.ammo = (p.ranged.burst ?? 1) + 1;
  }

  private onConnect(ws: WebSocket, rawName: string | null, account: Loadout | null, token: string | null) {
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
      account: null,
      token,
      ranged: rangedDef(null),
      rangedLv: 0,
      melee: meleeDef(null),
      meleeLv: 0,
      ammo: 2,
      ammoAt: 0,
      earn: 0,
      earnSent: 0,
      dmgUnsaved: 0,
      coreBonusId: 0,
    };
    this.applyLoadout(p, account);
    this.players.set(id, p);

    const names: Record<number, string> = {};
    for (const q of this.players.values()) names[q.id] = q.name;
    this.sendJson(p, { type: 'welcome', id, arena: this.arenaId, names, actions: this.actions, weak: this.weak, loadout: this.loadoutInfo(p) });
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
    void this.saveEarnings([p]);
    this.broadcast({ type: 'leave', id: p.id });
    if (this.players.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.actions = [];
      this.minions.clear();
      this.nextRageAt = 0;
      this.coreAt = 0;
      this.rageRewarded.clear();
      void this.report(true);
    }
  }

  private onMessage(p: SP, data: string | ArrayBuffer) {
    if (typeof data === 'string') {
      const m = JSON.parse(data) as ClientEvent;
      if (m.type === 'ping') this.sendJson(p, { type: 'pong', c: m.c, s: serverClock() });
      else if (m.type === 'slot') p.slot = m.slot ? 1 : 0;
      else if (m.type === 'loadout' && p.token) void this.reloadLoadout(p);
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
    if (a.weapon === WEAPON_ID.RIFLE) this.rangedAttack(p, origin, dir, t, now);
    else this.meleeAttack(p, a.combo, origin, dir, t, now);
  }

  /** 원거리: 연사 속도는 '남은 발사 수'로 검사 (버스트도 자연스럽게 허용) */
  private rangedAttack(p: SP, origin: V3, dir: V3, t: number, now: number) {
    const w = p.ranged;
    const rate = shotsPerSec(w) * 1.12;
    const cap = (w.burst ?? 1) + 0.6;
    p.ammo = Math.min(cap, p.ammo + (now - p.ammoAt) * rate);
    p.ammoAt = now;
    if (p.ammo < 1) return;
    p.ammo -= 1;
    p.lastFire = now;
    p.attacked = true;

    const pose = bossPose(t, activeAction(this.actions, t));
    let total = 0;
    let anyCrit = false;
    let first: { local: V3; face: number } | null = null;
    for (let k = 0; k < w.pellets; k++) {
      const d = w.spread > 0 ? jitterDir(dir, w.spread) : dir;
      const hit = rayCube(pose, origin, d, w.range);
      const cubeT = hit ? hit.t : w.range;
      // 큐블릿 (꿰뚫는 무기는 길 위의 전부, 아니면 첫 번째)
      const ms = w.pierce ? this.minions.rayHitAll(origin, d, cubeT, t) : [this.minions.rayHit(origin, d, cubeT, t)].filter((x) => !!x);
      let stopped = false;
      for (const mh of ms) {
        const block = rayBoxes(origin, d, mh.t);
        if (block && block.t < mh.t - 0.01) break;
        this.damageMinion(p, mh.m, rangedDamage(w, p.rangedLv, false), mh.p);
        if (w.splash) this.splash(p, mh.p, w.splash, rangedDamage(w, p.rangedLv, false), mh.m.id);
        if (!w.pierce) {
          stopped = true;
          break;
        }
      }
      if (stopped || !hit) continue;
      const block = rayBoxes(origin, d, hit.t);
      if (block && block.t < hit.t - 0.01) continue;
      const [i, j] = tileIndex(hit.face, hit.local);
      const crit = isWeak(this.weak, hit.face, i, j);
      anyCrit ||= crit;
      total += rangedDamage(w, p.rangedLv, crit) * this.coreMul(hit.face, t);
      if (!first) first = { local: hit.local, face: hit.face };
      if (w.splash) this.splash(p, toWorld(pose, hit.local), w.splash, rangedDamage(w, p.rangedLv, false));
    }
    // 산탄은 한 번에 묶어서 기록 (스냅샷이 커지지 않게)
    if (first && total > 0) this.dealBoss(p, first.local, first.face, total, anyCrit, false, t);
  }

  private meleeAttack(p: SP, rawCombo: number, origin: V3, dir: V3, t: number, now: number) {
    const w = p.melee;
    if (now - p.lastSwing < w.interval * 0.8) return;
    const inWindow = now - p.lastSwing < w.comboWindow + 0.3;
    const combo = rawCombo === 0 || (inWindow && rawCombo === (p.combo + 1) % 3) ? rawCombo % 3 : 0;
    p.combo = combo;
    p.lastSwing = now;
    p.attacked = true;
    // 앞에 있는 큐블릿을 한꺼번에 베어요
    for (const m of this.minions.meleeHits(origin, dir, w.range, t)) this.damageMinion(p, m, meleeDamage(w, p.meleeLv, combo, false), m.p);

    const pose = bossPose(t, activeAction(this.actions, t));
    let local: V3;
    let face: number;
    const hit = rayCube(pose, origin, dir, w.range + 0.6);
    if (hit) {
      local = hit.local;
      face = hit.face;
    } else if (p.phys.mode === MODE.CUBE) {
      // 큐브 위에서 발밑을 베기
      local = [p.phys.p[0], p.phys.p[1], p.phys.p[2]];
      face = p.phys.face;
    } else return;
    // 3타째 충격: 주변 큐블릿까지
    if (combo === 2 && w.quake) this.splash(p, toWorld(pose, local), w.quake, meleeDamage(w, p.meleeLv, 1, false));
    const [i, j] = tileIndex(face, local);
    const crit = isWeak(this.weak, face, i, j);
    this.dealBoss(p, local, face, meleeDamage(w, p.meleeLv, combo, crit) * this.coreMul(face, t), crit, true, t);
  }

  /** 코어 노출 중 열린 면은 피해 ×4 */
  private coreMul(face: number, t: number) {
    const pa = activeAction(this.actions, t);
    return pa && pa.kind === ACTION.CORE && pa.data?.[0] === face && coreOpen(pa, t) > 0.5 ? CORE.mul : 1;
  }

  private dealBoss(p: SP, local: V3, face: number, dmg: number, crit: boolean, melee: boolean, t: number) {
    this.pendingDamage += dmg;
    p.damageDealt += dmg;
    this.hits.push({ by: p.id, local, dmg, crit, melee });
    this.addEarn(p, dmg / EARN.perDamage, dmg);
    // 코어 노출 보너스: 열린 면을 한 번이라도 때리면
    const pa = activeAction(this.actions, t);
    if (pa && pa.kind === ACTION.CORE && pa.data?.[0] === face && p.coreBonusId !== pa.id) {
      p.coreBonusId = pa.id;
      this.addEarn(p, EARN.coreBonus, 0, '코어 공격 보너스');
    }
  }

  private splash(p: SP, c: V3, radius: number, dmg: number, skip = -1) {
    for (const m of this.minions.near(c, radius)) if (m.id !== skip) this.damageMinion(p, m, dmg, m.p);
  }

  // ─────────────────────────────────────────── 파편
  private addEarn(p: SP, shards: number, dmg: number, why?: string) {
    p.earn += shards;
    p.dmgUnsaved += dmg;
    if (why) {
      const n = Math.floor(p.earn - p.earnSent);
      if (n > 0) {
        p.earnSent += n;
        this.sendJson(p, { type: 'earn', n, why });
      }
    }
  }

  /** 2초마다 쌓인 파편을 알려줘요 */
  private flushEarnNotices() {
    for (const p of this.players.values()) {
      const n = Math.floor(p.earn - p.earnSent);
      if (n > 0) {
        p.earnSent += n;
        this.sendJson(p, { type: 'earn', n });
      }
    }
  }

  /** 계정에 저장 (15초마다, 나갈 때) */
  private async saveEarnings(list: SP[]) {
    const batch: Credit[] = [];
    const who: { p: SP; shards: number; dmg: number }[] = [];
    for (const p of list) {
      if (!p.account) continue;
      const shards = Math.floor(p.earn);
      const dmg = Math.floor(p.dmgUnsaved);
      if (!shards && !dmg) continue;
      p.earn -= shards;
      p.earnSent = Math.max(0, p.earnSent - shards);
      p.dmgUnsaved -= dmg;
      batch.push({ id: p.account.id, shards, damage: dmg });
      who.push({ p, shards, dmg });
    }
    if (!batch.length) return;
    try {
      const totals = await this.vault().credit(this.global.season, batch);
      for (const { p } of who) {
        const total = totals[p.account!.id];
        // 화면에는 이미 알려준 (아직 저장 전) 파편까지 더해서
        if (total !== undefined && this.players.has(p.id)) this.sendJson(p, { type: 'shards', total: total + Math.floor(p.earnSent) });
      }
    } catch (e) {
      // 실패하면 다음 저장 때 다시
      for (const { p, shards, dmg } of who) {
        p.earn += shards;
        p.earnSent += shards;
        p.dmgUnsaved += dmg;
      }
      console.error('credit failed', e);
    }
  }

  private async reloadLoadout(p: SP) {
    if (!p.token) return;
    try {
      const a = await this.vault().loadout(p.token);
      if (!a || !this.players.has(p.id)) return;
      this.applyLoadout(p, a);
      this.sendJson(p, { type: 'loadout', loadout: this.loadoutInfo(p) });
    } catch (e) {
      console.error('reload loadout failed', e);
    }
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
    const prev = this.lastHazardT || now - TICK;
    this.lastHazardT = now;
    this.updateWeak(now);
    this.scheduleAction(now);
    this.updateBeam(now);
    this.updateShockwave(now);
    this.updateHazards(now, prev);
    this.updateMinions(now, prev);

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
    const shared = encodeSnapshotShared(this.global, list, this.hits, this.minions.records());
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

    // 5) 파편: 2초마다 알림, 15초마다 계정에 저장, 폭주를 버텨내면 보너스
    if (now - this.lastEarnNotice >= 2) {
      this.lastEarnNotice = now;
      this.flushEarnNotices();
    }
    if (now - this.lastSave >= 15) {
      this.lastSave = now;
      void this.saveEarnings([...this.players.values()]);
    }
    for (const a of this.actions) {
      if (a.kind !== ACTION.RAGE || this.rageRewarded.has(a.id)) continue;
      if (now < a.start + RAGE.total) continue;
      this.rageRewarded.add(a.id);
      for (const p of this.players.values()) if (p.alive) this.addEarn(p, EARN.rageSurvive, 0, '폭주를 버텨냈어요');
    }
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

  // ─────────────────────────────────────────── 패턴 고르기
  private pushAction(kind: number, start: number, data?: number[], target = 0): BossAction {
    const a: BossAction = { id: ++this.actionSeq, kind, start, target, dir: null, data };
    this.actions.push(a);
    if (this.actions.length > 40) this.actions.shift();
    this.broadcast({ type: 'action', a });
    if (kind !== ACTION.RAGE && kind !== ACTION.CORE) this.lastKind = kind;
    return a;
  }

  private scheduleAction(now: number) {
    if (this.global.state !== 0) return;
    const alive = [...this.players.values()].filter((p) => p.alive);
    if (!alive.length) {
      this.nextActionAt = Math.max(this.nextActionAt, now + 2);
      return;
    }
    if (!this.nextRageAt) this.nextRageAt = now + (this.env.DEV_FIRST_RAGE ? Number(this.env.DEV_FIRST_RAGE) : ARENA_PATTERN.firstRage + Math.random() * 30);
    const poseBusy = (t: number) => !!activeAction(this.actions, t);
    const raging = runningActions(this.actions, now + 0.5, ACTION.RAGE).length > 0;

    // 폭주를 버텨내면 보상으로 코어가 열려요
    if (this.coreAt && now >= this.coreAt) {
      if (!poseBusy(now) && !poseBusy(now + 0.8)) {
        const face = this.pickCoreFace(alive, now);
        const a = this.pushAction(ACTION.CORE, now + 0.8, [face]);
        this.coreAt = 0;
        // 약점도 열린 면 한가운데로
        const c = Math.floor(TILE_N / 2);
        this.weak = { face, i: c, j: c };
        this.weakUntil = a.start + CORE_TOTAL;
        this.broadcast({ type: 'weak', w: this.weak });
        this.nextActionAt = a.start + CORE_TOTAL + 2;
      }
      return;
    }
    // 폭주 시작
    if (!raging && !this.coreAt && now >= this.nextRageAt && !poseBusy(now + 0.5)) {
      const a = this.pushAction(ACTION.RAGE, now + 0.5);
      this.coreAt = a.start + RAGE.total + 0.3;
      this.nextRageAt = this.coreAt + CORE_TOTAL + ARENA_PATTERN.rageEvery + Math.random() * 60;
      this.nextActionAt = a.start + 1.6;
      return;
    }
    if (now < this.nextActionAt) return;
    if (runningActions(this.actions, now, ACTION.CORE).length) return; // 코어 노출 중엔 쉬어요

    const riders = alive.filter((p) => p.phys.mode === MODE.CUBE);
    const ground = alive.filter((p) => p.phys.mode !== MODE.CUBE);
    const start = now + 0.6;
    // 자세 패턴(내려찍기/광선)은 하나씩만, 그리고 코어 노출과 겹치지 않게
    const poseFree = !poseBusy(start) && !poseBusy(start + 1) && (!this.coreAt || start + 9 < this.coreAt);
    const running = (k: number) => runningActions(this.actions, start, k).length > 0;
    const opts: [number, number][] = [];
    if (ground.length) {
      if (poseFree) opts.push([ACTION.SLAM, 1.4], [ACTION.BEAM, 1.5]);
      if (!running(ACTION.SWEEP)) opts.push([ACTION.SWEEP, 1.4]);
      if (!running(ACTION.RAIN) || raging) opts.push([ACTION.RAIN, 1.8]);
    }
    if (riders.length) {
      if (!running(ACTION.SURGE)) opts.push([ACTION.SURGE, 1.2 + (riders.length / alive.length) * 3]);
      if (poseFree && !ground.length) opts.push([ACTION.SLAM, 0.7]);
    }
    if (this.minions.count < 10 && !running(ACTION.SWARM)) opts.push([ACTION.SWARM, raging ? 1.6 : 1.1]);
    if (!opts.length) {
      this.nextActionAt = now + 1;
      return;
    }
    // 방금 한 패턴은 웬만하면 다시 안 나오게
    if (opts.length > 1) for (const o of opts) if (o[0] === this.lastKind) o[1] *= 0.12;
    let r = Math.random() * opts.reduce((s, o) => s + o[1], 0);
    let kind = opts[0][0];
    for (const o of opts) {
      r -= o[1];
      if (r <= 0) {
        kind = o[0];
        break;
      }
    }
    if (this.env.DEV_PATTERNS) {
      const seq = this.env.DEV_PATTERNS.split(',').map(Number);
      const want = seq[this.devSeq % seq.length];
      if (opts.some((o) => o[0] === want)) {
        kind = want;
        this.devSeq++;
      }
    }

    let a: BossAction;
    switch (kind) {
      case ACTION.BEAM:
        a = this.pushAction(kind, start, undefined, ground[Math.floor(Math.random() * ground.length)].id);
        break;
      case ACTION.RAIN:
        a = this.pushAction(kind, start, this.rainData(ground, raging));
        break;
      case ACTION.SWEEP:
        a = this.pushAction(kind, start, [Math.random() * Math.PI * 2, Math.random() < 0.5 ? 1 : -1]);
        break;
      case ACTION.SURGE: {
        const ax1 = Math.floor(Math.random() * 3);
        const ax2 = (ax1 + 1 + Math.floor(Math.random() * 2)) % 3;
        a = this.pushAction(kind, start, [ax1, Math.random() < 0.5 ? 1 : -1, ax2, Math.random() < 0.5 ? 1 : -1]);
        break;
      }
      case ACTION.SWARM:
        a = this.pushAction(kind, start, this.swarmData(alive.length, raging));
        break;
      default:
        a = this.pushAction(kind, start);
    }
    this.nextActionAt = raging ? now + 1.3 + Math.random() * 1.5 : a.start + actionDuration(a) + 2.2 + Math.random() * 2.8;
  }

  private rainData(ground: SP[], raging: boolean): number[] {
    const n = raging ? RAIN.count + 6 : RAIN.count;
    const out: number[] = [];
    const pose = bossPose(serverClock(), activeAction(this.actions, serverClock()));
    for (let i = 0; i < n; i++) {
      let x: number;
      let z: number;
      const aimed = Math.min(Math.floor(n * 0.6), ground.length * 3);
      if (ground.length && i < aimed) {
        // 한 사람당 3개까지: 발밑 근처, 그리고 피할 만한 방향 쪽으로 조금씩 멀리
        const g = ground[i % ground.length];
        const f = feetWorld(g.phys, pose);
        const rank = Math.floor(i / ground.length);
        const a = Math.random() * Math.PI * 2;
        const d = rank === 0 ? Math.random() * 4 : 10 + rank * 6 + Math.random() * 6;
        x = f[0] + Math.cos(a) * d;
        z = f[2] + Math.sin(a) * d;
      } else {
        const a = Math.random() * Math.PI * 2;
        const d = 20 + Math.random() * (ARENA_RADIUS - 35);
        x = Math.cos(a) * d;
        z = Math.sin(a) * d;
      }
      const delay = (i / n) * RAIN.spread * (raging ? 1.4 : 1) + Math.random() * 0.2;
      out.push(+x.toFixed(2), +z.toFixed(2), +delay.toFixed(3));
    }
    return out;
  }

  private swarmData(people: number, raging: boolean): number[] {
    const n = Math.min(MINION.max - this.minions.count, 4 + Math.min(6, people) + (raging ? 3 : 0));
    const out = [n];
    for (let i = 0; i < n; i++) {
      // 바닥면 빼고 아무 면에서나
      const faces = [0, 1, 2, 4, 5];
      const f = faces[Math.floor(Math.random() * faces.length)];
      const ax = faceAxis(f);
      const l: V3 = [0, 0, 0];
      l[ax] = faceSign(f) * CUBE_HALF;
      l[(ax + 1) % 3] = (Math.random() * 2 - 1) * CUBE_HALF * 0.75;
      l[(ax + 2) % 3] = (Math.random() * 2 - 1) * CUBE_HALF * 0.75;
      out.push(+l[0].toFixed(2), +l[1].toFixed(2), +l[2].toFixed(2));
    }
    return out;
  }

  /** 열 면: 올라탄 사람이 많으면 윗면, 아니면 땅에 있는 사람들이 가장 많이 바라보는 옆면 */
  private pickCoreFace(alive: SP[], now: number): number {
    const riders = alive.filter((p) => p.phys.mode === MODE.CUBE).length;
    if (riders * 2 >= alive.length) return FACE_TOP;
    const pose = bossPose(now, null);
    let best = 0;
    let bs = -Infinity;
    for (const f of [0, 1, 4, 5]) {
      const n = dirToWorld(pose, FACE_N[f]);
      let sc = Math.random() * 0.5;
      for (const p of alive) {
        const ft = feetWorld(p.phys, pose);
        sc += dot3(norm3([ft[0] - pose.pos[0], 0, ft[2] - pose.pos[2]]), n);
      }
      if (sc > bs) {
        bs = sc;
        best = f;
      }
    }
    return best;
  }

  // ─────────────────────────────────────────── 새 패턴 판정
  private hitOnce(key: string, now: number, cool: number) {
    const last = this.hazardHit.get(key);
    if (last !== undefined && now - last < cool) return false;
    this.hazardHit.set(key, now);
    if (this.hazardHit.size > 800) {
      for (const [k, t] of this.hazardHit) if (now - t > 10) this.hazardHit.delete(k);
    }
    return true;
  }

  private knock(p: SP, from: V3, h: number, up: number) {
    if (p.phys.mode !== MODE.WORLD) return;
    const d = norm3([p.phys.p[0] - from[0], 0, p.phys.p[2] - from[2]]);
    p.phys.v = [d[0] * h, up, d[2] * h];
    p.phys.ground = false;
  }

  private updateHazards(now: number, prev: number) {
    const pose = bossPose(now, activeAction(this.actions, now));
    for (const a of this.actions) {
      if (now < a.start || now > a.start + actionDuration(a) + 0.2) continue;
      if (a.kind === ACTION.RAIN) {
        const list = rainImpacts(a);
        for (let i = 0; i < list.length; i++) {
          const im = list[i];
          if (im.at <= prev || im.at > now) continue;
          for (const p of this.players.values()) {
            if (!p.alive || p.phys.mode === MODE.CUBE) continue;
            const f = feetWorld(p.phys, pose);
            if (f[1] > 5 || Math.hypot(f[0] - im.x, f[2] - im.z) > RAIN.radius) continue;
            // 한 번 맞으면 1.2초 동안은 다른 타일에 또 맞지 않아요 (튕겨 나가는 동안)
            if (!this.hitOnce(`rn${a.id}:${p.id}`, now, 1.2)) continue;
            this.knock(p, [im.x, 0, im.z], 12, 9);
            this.damagePlayer(p, BOSS_DMG.rain, '타일 폭격', [im.x, 2, im.z]);
          }
        }
      } else if (a.kind === ACTION.SWEEP) {
        if (sweepPhase(a, now) !== 1) continue;
        const a1 = sweepAngle(a, prev);
        const a2 = sweepAngle(a, now);
        for (const p of this.players.values()) {
          if (!p.alive || p.phys.mode === MODE.CUBE) continue;
          const f = feetWorld(p.phys, pose);
          if (f[1] > SWEEP.height) continue; // 점프하거나 높은 곳에 있으면 피해요
          const rx = f[0] - pose.pos[0];
          const rz = f[2] - pose.pos[2];
          const r = Math.hypot(rx, rz);
          if (r < 2 || r > SWEEP.length) continue;
          const th = Math.atan2(rz, rx);
          const margin = (SWEEP.halfWidth + PLAYER.radius) / r;
          for (let k = 0; k < SWEEP.arms; k++) {
            const off = (k * Math.PI * 2) / SWEEP.arms;
            if (!arcHit(th, a1 + off, a2 + off, margin)) continue;
            if (!this.hitOnce(`sw${a.id}:${p.id}`, now, 0.8)) break;
            p.phys.v = [p.phys.v[0] * 0.3, 7, p.phys.v[2] * 0.3];
            p.phys.ground = false;
            this.damagePlayer(p, BOSS_DMG.sweep, '회전 레이저', [f[0], 1, f[2]]);
            break;
          }
        }
      } else if (a.kind === ACTION.SURGE) {
        for (const b of surgeBands(a, now)) {
          for (const p of this.players.values()) {
            if (!p.alive || p.phys.mode !== MODE.CUBE) continue;
            const ax = faceAxis(p.phys.face);
            const hgt = p.phys.p[ax] * faceSign(p.phys.face) - CUBE_HALF;
            if (hgt > SURGE.height) continue; // 점프해서 넘어요
            if (Math.abs(p.phys.p[b.axis] - b.pos) > SURGE.halfWidth) continue;
            if (!this.hitOnce(`su${a.id}:${b.idx}:${p.id}`, now, 99)) continue;
            this.damagePlayer(p, BOSS_DMG.surge, '표면 전류', toWorld(pose, p.phys.p));
          }
        }
      } else if (a.kind === ACTION.SWARM) {
        const at = a.start + SWARM.tele;
        if (at <= prev || at > now) continue;
        const d = a.data ?? [0];
        for (let i = 1; i + 2 < d.length; i += 3) {
          const l: V3 = [d[i], d[i + 1], d[i + 2]];
          let ax = 0;
          for (let k = 1; k < 3; k++) if (Math.abs(l[k]) > Math.abs(l[ax])) ax = k;
          const nl: V3 = [0, 0, 0];
          nl[ax] = Math.sign(l[ax]);
          const n = dirToWorld(pose, nl);
          const w = madd3(toWorld(pose, l), n, 2.5);
          this.minions.spawn(w, scale3(n, 22), now);
        }
      }
    }
  }

  private updateMinions(now: number, _prev: number) {
    if (!this.minions.count) return;
    const pose = bossPose(now, activeAction(this.actions, now));
    const targets: Target[] = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const f = feetWorld(p.phys, pose);
      targets.push({ id: p.id, c: [f[0], f[1] + 0.9, f[2]] });
    }
    const { boom, expired } = this.minions.update(TICK, now, targets, pose);
    for (const { m } of boom) {
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const f = feetWorld(p.phys, pose);
        if (dist3([f[0], f[1] + 0.9, f[2]], m.p) > MINION.blast) continue;
        this.knock(p, m.p, 10, 6);
        this.damagePlayer(p, MINION.dmg, '큐블릿 자폭', m.p);
      }
      this.broadcast({ type: 'minionDie', id: m.id, p: m.p, by: 0, bonus: 0, boom: true });
    }
    for (const m of expired) this.broadcast({ type: 'minionDie', id: m.id, p: m.p, by: 0, bonus: 0, boom: false });
  }

  private damageMinion(p: SP, m: Minion, dmg: number, at: V3) {
    if (!this.minions.list.has(m.id)) return;
    m.hp -= dmg;
    this.sendJson(p, { type: 'minionHit', id: m.id, dmg, p: at });
    if (m.hp > 0) return;
    this.minions.list.delete(m.id);
    const bonus = MINION.killBonus;
    this.pendingDamage += bonus;
    p.damageDealt += bonus;
    this.addEarn(p, EARN.minionKill + bonus / EARN.perDamage, bonus);
    this.broadcast({ type: 'minionDie', id: m.id, p: m.p, by: p.id, bonus, boom: false });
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
    if (this.env.DEV_GOD) return; // 개발용 화면 확인 (배포엔 없음)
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

