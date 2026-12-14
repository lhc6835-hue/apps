// 경기장 하나 = Durable Object 하나.
// 플레이어 입력을 받아 물리를 돌리고(서버가 최종 판정), 보스 패턴을 진행하고,
// 초당 20번 스냅샷을 보내요. 모은 데미지는 1초마다 코어(전 세계 체력)로 보내요.
// 보스 몸은 작은 큐브 13,824개. 큐브마다 체력이 있고, 다 닳으면 떨어져 나가요.

import { DurableObject } from 'cloudflare:workers';
import {
  ACTION,
  ARENA_PATTERN,
  BEAM,
  CORE,
  CORE_TOTAL,
  GRID,
  MINION,
  PHASE_FX,
  PULSE,
  RAGE,
  RAIN,
  SLAM,
  SURGE,
  SWARM,
  SWEEP,
  type BossAction,
  type Pose,
  actionDuration,
  activeAction,
  bossPose,
  coreOpen,
  dirToWorld,
  gridLit,
  gridWave,
  pulseRingAt,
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
  faceAxis,
  serverClock,
} from '../shared/constants';
import { Minions, type Minion, type Target } from './minions';
import { isWeak, rayBoxes, rayCube } from '../shared/combat';
import { Body, type IslandMove, VCOUNT, VN, VS, VSTATE, cellOf, moveValues, toB64, vCenter, vIdx, vShift, voxelMaxHp } from '../shared/body';
import type { CoreReply } from './core';
import { phaseDef, phaseOf, patternUnlocked } from '../shared/phase';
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
import { MOB_HOOK, MODE, type InputCmd, type Phys, type StepEvents, eyeWorld, feetWorld, gapBelow, hookTarget, newPhys, ropeAnchor, step } from '../shared/physics';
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
  /** 갈고리를 건 큐블릿 id (0 = 없음) */
  hookMob: number;
  /** 연사 검사: 남은 발사 수 */
  ammo: number;
  ammoAt: number;
  /** 아직 저장 안 한 파편(소수 포함)과 피해 */
  earn: number;
  earnSent: number;
  dmgUnsaved: number;
  /** 계정에 저장된 누적 피해 (들어올 때 읽고, 저장할 때마다 새 값으로) */
  dmgDb: number;
  /** 저장 요청을 보냈지만 아직 답이 안 온 피해 */
  dmgInFlight: number;
  /** 마지막으로 알려준 내 누적 */
  mineSent: number;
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
  private weak = -1;
  private weakUntil = 0;
  private hits: HitRec[] = [];
  /** 보스 몸: 이 경기장이 아는 큐브 상태와 남은 체력 */
  private body = new Body();
  private vhp = new Float32Array(VCOUNT);
  /** 아직 코어에 안 보낸 큐브별 피해 */
  private pend = new Map<number, number>();
  private coreSeq = 0;
  private coreEpoch = 0;
  /** 체력이 바뀌어 다음 알림에 실어 보낼 큐브 */
  private vDirty = new Set<number>();
  private lastVoxNotice = 0;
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
  /** 지금 페이즈 (1~4). 체력 비율로 정해져요 */
  private phase = 0;
  /** 아직 연출을 못 보여준 새 페이즈 */
  private pendingPhase = 0;
  /** 이번 보고 사이에 마지막으로 보스를 때린 사람 (막타 기록용) */
  private lastHitter: { acc: string; name: string } | null = null;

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
      hookMob: 0,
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
      dmgDb: account?.totalDamage ?? 0,
      dmgInFlight: 0,
      mineSent: -1,
      coreBonusId: 0,
    };
    this.applyLoadout(p, account);
    this.players.set(id, p);
    // 같은 계정이 다시 들어오면 (휴대폰이 잠들었다 깨서 다시 연결 등) 남아 있던 옛 연결은 내보내요
    if (token) {
      for (const q of this.players.values()) {
        if (q === p || q.token !== token) continue;
        this.onClose(q);
        try {
          q.ws.close(4000, 'replaced');
        } catch {
          /* 이미 닫힘 */
        }
      }
    }

    const names: Record<number, string> = {};
    for (const q of this.players.values()) names[q.id] = q.name;
    this.sendJson(p, {
      type: 'welcome',
      id,
      arena: this.arenaId,
      names,
      actions: this.actions,
      weak: this.weak,
      loadout: this.loadoutInfo(p),
      vox: this.packVox(),
    });
    this.sendMine(p);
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
    // 산탄은 큐브마다 모아서 한 번에
    const per = new Map<number, number>();
    let anyCrit = false;
    let first: { local: V3; face: number } | null = null;
    for (let k = 0; k < w.pellets; k++) {
      const d = w.spread > 0 ? jitterDir(dir, w.spread) : dir;
      const hit = rayCube(pose, this.body, origin, d, w.range, this.openFace(t));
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
      const crit = isWeak(this.weak, hit.idx);
      anyCrit ||= crit;
      per.set(hit.idx, (per.get(hit.idx) ?? 0) + rangedDamage(w, p.rangedLv, crit) * this.coreMul(hit.face, t));
      if (!first) first = { local: hit.local, face: hit.face };
      if (w.splash) this.splash(p, toWorld(pose, hit.local), w.splash, rangedDamage(w, p.rangedLv, false));
    }
    if (first && per.size) this.dealBoss(p, per, first.local, first.face, anyCrit, false, t);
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
    let idx: number;
    const hit = rayCube(pose, this.body, origin, dir, w.range + 0.6, this.openFace(t));
    if (hit) {
      local = hit.local;
      face = hit.face;
      idx = hit.idx;
    } else if (p.phys.mode === MODE.CUBE) {
      // 큐브 위에서 발밑을 베기
      const n = FACE_N[p.phys.face];
      const q = madd3(p.phys.p, n, -0.5);
      const c = [cellOf(q[0]), cellOf(q[1]), cellOf(q[2])];
      if (!this.body.solid(c[0], c[1], c[2])) return;
      local = [p.phys.p[0], p.phys.p[1], p.phys.p[2]];
      face = p.phys.face;
      idx = vIdx(c[0], c[1], c[2]);
    } else return;
    // 3타째 충격: 주변 큐블릿까지
    if (combo === 2 && w.quake) this.splash(p, toWorld(pose, local), w.quake, meleeDamage(w, p.meleeLv, 1, false));
    const crit = isWeak(this.weak, idx);
    const per = new Map([[idx, meleeDamage(w, p.meleeLv, combo, crit) * this.coreMul(face, t)]]);
    this.dealBoss(p, per, local, face, crit, true, t);
  }

  /** 코어 노출 중 열린 면은 피해 ×4 */
  private coreMul(face: number, t: number) {
    return face >= 0 && face === this.openFace(t) ? CORE.mul : 1;
  }

  /** 지금 활짝 열려 있는 면 (-1 = 없음) */
  private openFace(t: number) {
    const pa = activeAction(this.actions, t);
    return pa && pa.kind === ACTION.CORE && coreOpen(pa, t) > 0.5 ? (pa.data?.[0] ?? -1) : -1;
  }

  /** 큐브별 피해 넣기. 체력보다 많이 넣은 만큼은 버려져요 */
  private dealBoss(p: SP, per: Map<number, number>, local: V3, face: number, crit: boolean, melee: boolean, t: number) {
    let dmg = 0;
    for (const [idx, raw] of per) dmg += this.hurtVoxel(p, idx, raw);
    if (dmg <= 0) return;
    p.damageDealt += dmg;
    this.lastHitter = { acc: p.account?.id ?? '', name: p.name };
    this.hits.push({ by: p.id, local, dmg: Math.round(dmg), crit, melee });
    this.addEarn(p, dmg / EARN.perDamage, dmg);
    // 코어 노출 보너스: 열린 면을 한 번이라도 때리면
    const pa = activeAction(this.actions, t);
    if (pa && pa.kind === ACTION.CORE && pa.data?.[0] === face && p.coreBonusId !== pa.id) {
      p.coreBonusId = pa.id;
      this.addEarn(p, EARN.coreBonus, 0, '코어 공격 보너스');
    }
  }

  /** 큐브 하나 깎기 → 실제로 깎인 양 */
  private hurtVoxel(p: SP | null, idx: number, raw: number): number {
    if (!this.body.isSolid(idx)) return 0;
    const hp = this.vhp[idx];
    const d = Math.min(hp, raw);
    if (!(d > 0)) return 0;
    this.vhp[idx] = hp - d;
    this.pend.set(idx, (this.pend.get(idx) ?? 0) + d);
    this.vDirty.add(idx);
    if (this.vhp[idx] <= 0.5) this.breakVoxel(idx, p);
    return d;
  }

  /** 큐브가 부서져 떨어져 나가요 */
  private breakVoxel(idx: number, p: SP | null) {
    this.vhp[idx] = 0;
    this.body.set(idx, VSTATE.DEAD);
    this.vDirty.delete(idx);
    this.broadcast({ type: 'vbreak', i: idx, by: p ? p.id : 0 });
    // 화면에 "큐브 격파!"가 따로 떠서, 파편은 조용히 쌓아요
    if (p) this.addEarn(p, EARN.voxelBreak, 0);
    if (idx === this.weak) {
      this.weak = -1;
      this.weakUntil = 0;
      this.broadcast({ type: 'weak', w: -1 });
    }
  }

  private hpFrac(idx: number) {
    if (this.coreEpoch === 0) return 1; // 아직 코어에서 못 받음
    return this.vhp[idx] / Math.max(1e-6, voxelMaxHp(idx, this.global.maxHp));
  }

  private packVox(): string {
    return toB64(Body.packHp(this.body.st, (n) => this.hpFrac(n)));
  }

  /** 체력이 바뀐 큐브를 0.25초마다 알려줘요 */
  private flushVox(now: number) {
    if (now - this.lastVoxNotice < 0.25 || !this.vDirty.size) return;
    this.lastVoxNotice = now;
    const u: number[] = [];
    for (const idx of this.vDirty) u.push(idx, Math.max(1, Math.min(255, Math.ceil(this.hpFrac(idx) * 255))));
    this.vDirty.clear();
    this.broadcast({ type: 'vox', u });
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

  /** 내 누적 피해 = 계정에 저장된 것 + 저장 중 + 아직 저장 전 (다시 들어와도 이어져요) */
  private mineTotal(p: SP) {
    return Math.floor(p.dmgDb + p.dmgInFlight + p.dmgUnsaved);
  }

  private sendMine(p: SP) {
    const total = this.mineTotal(p);
    if (total === p.mineSent) return;
    p.mineSent = total;
    this.sendJson(p, { type: 'mine', total });
  }

  /** 2초마다 쌓인 파편과 내 누적 피해를 알려줘요 */
  private flushEarnNotices() {
    for (const p of this.players.values()) {
      this.sendMine(p);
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
      p.dmgInFlight += dmg;
      batch.push({ id: p.account.id, shards, damage: dmg });
      who.push({ p, shards, dmg });
    }
    if (!batch.length) return;
    try {
      const totals = await this.vault().credit(this.global.season, batch);
      for (const { p, dmg } of who) {
        p.dmgInFlight -= dmg;
        const saved = totals[p.account!.id];
        if (!saved) continue;
        p.dmgDb = saved.damage;
        // 화면에는 이미 알려준 (아직 저장 전) 파편까지 더해서
        if (this.players.has(p.id)) this.sendJson(p, { type: 'shards', total: saved.shards + Math.floor(p.earnSent) });
      }
    } catch (e) {
      // 실패하면 다음 저장 때 다시
      for (const { p, shards, dmg } of who) {
        p.earn += shards;
        p.earnSent += shards;
        p.dmgInFlight -= dmg;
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
  /** 날아가는 갈고리가 목표까지 얼마나 갔는지 (0~1) */
  private hookProg(ph: Phys, pose: Pose) {
    const d = dist3(hookTarget(ph, pose), ropeAnchor(ph, pose));
    return d > 0 ? Math.max(0, Math.min(1, 1 - ph.gd / d)) : 1;
  }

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
        if (inp.mob) {
          // 화면에 늦게 보이는 만큼은 봐주되, 엉뚱한 자리면 큐블릿 갈고리는 무시해요
          const m = this.minions.list.get(inp.mob.id);
          if (!m || m.reel || !this.minions.sawNear(m, inp.mob.p, 9)) inp.mob = undefined;
        }
        const ev: StepEvents = {};
        step(p.phys, inp, activeAction(this.actions, inp.t), this.body, ev);
        this.afterHookStep(p, inp, ev);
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
    this.flushVox(now);

    // 3) 스냅샷 전송
    const pose = bossPose(now, activeAction(this.actions, now));
    const list: RemotePlayer[] = [];
    for (const p of this.players.values()) {
      list.push({
        id: p.id,
        mode: p.phys.mode,
        face: p.phys.face,
        pos: p.phys.p,
        look: p.look,
        hp: p.hp,
        flags: (p.alive ? PF.ALIVE : 0) | (p.slot ? PF.MELEE : 0) | (p.attacked ? PF.ATTACKED : 0) | (p.phys.gs ? PF.HOOK : 0),
        hook: p.phys.gs ? { gk: p.phys.gk, gs: p.phys.gs, gp: p.phys.gp, prog: p.phys.gs === 2 ? 1 : this.hookProg(p.phys, pose) } : undefined,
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
    const sent = this.pend;
    this.pend = new Map();
    const hits: number[] = [];
    for (const [idx, d] of sent) hits.push(idx, d);
    const who = this.lastHitter;
    this.lastHitter = null;
    try {
      const core = this.env.CORE.get(this.env.CORE.idFromName('global'));
      const prevSeason = this.global.season;
      const prevState = this.global.state;
      const rep = (await core.report(this.arenaId, hits, this.players.size, this.coreSeq, this.coreEpoch, who)) as CoreReply;
      this.global = rep.g;
      this.applyCore(rep);
      this.trackPhase(prevSeason);
      if (this.global.season !== prevSeason || this.global.state !== prevState) {
        if (this.global.state === 1) {
          // 격파! 이 경기장에서 쌓인 피해·파편을 바로 저장해서 순위에 빠짐없이 들어가게
          void this.saveEarnings([...this.players.values()]);
          this.minions.clear();
          this.broadcast({ type: 'minionClear' });
        }
        this.broadcast({ type: 'season', season: this.global.season, maxHp: this.global.maxHp, state: this.global.state, killer: rep.killer ?? null, nextIn: rep.nextIn ?? 0 });
      }
    } catch (e) {
      for (const [idx, d] of sent) this.pend.set(idx, (this.pend.get(idx) ?? 0) + d);
      console.error('report failed', e);
    } finally {
      this.reporting = false;
    }
  }

  /** 체력이 페이즈 경계를 넘으면 전환 연출을 예약해요 */
  private trackPhase(prevSeason: number) {
    const n = this.global.state === 0 ? phaseOf(this.global.hp, this.global.maxHp) : this.phase || 1;
    if (!this.phase || this.global.season !== prevSeason) {
      // 처음 받았거나 새 시즌: 연출 없이 바로 맞춰요
      this.phase = n;
      this.pendingPhase = 0;
      return;
    }
    if (n > this.phase) {
      this.phase = n;
      this.pendingPhase = n;
    }
  }

  /** 코어가 알려준 체력을 이 경기장의 몸에 반영 (아직 안 보낸 내 피해는 빼고) */
  private applyCore(rep: CoreReply) {
    this.coreSeq = rep.seq;
    if (rep.full) {
      const newEpoch = rep.epoch !== this.coreEpoch;
      if (newEpoch && this.coreEpoch !== 0) {
        // 새 시즌: 큐블릿도 정리
        this.minions.clear();
      }
      this.coreEpoch = rep.epoch;
      for (let n = 0; n < VCOUNT; n++) {
        const hp = rep.full[n] - (this.pend.get(n) ?? 0);
        this.vhp[n] = Math.max(0, hp);
        this.body.set(n, hp <= 0.5 ? VSTATE.DEAD : VSTATE.SOLID);
      }
      this.vDirty.clear();
      this.broadcast({ type: 'vreset', vox: this.packVox() });
      return;
    }
    for (const mv of rep.moves ?? []) this.applyMove(mv);
    const u = rep.upd ?? [];
    for (let i = 0; i + 1 < u.length; i += 2) {
      const idx = u[i];
      const hp = u[i + 1] - (this.pend.get(idx) ?? 0);
      this.vhp[idx] = Math.max(0, hp);
      if (hp <= 0.5) {
        if (this.body.st[idx] !== VSTATE.DEAD) this.breakVoxel(idx, null);
      } else this.vDirty.add(idx);
    }
  }

  /** 떨어진 덩어리가 큰 덩어리 쪽으로 옮겨 붙어요. 그 위에 서 있던 사람도 같이 옮겨요 */
  private applyMove(mv: IslandMove) {
    const moved = new Set(mv.cells);
    // 덩어리 위에 올라타 있던 사람 (발밑 큐브가 이 덩어리)
    const riders: SP[] = [];
    for (const p of this.players.values()) {
      if (!p.alive || p.phys.mode !== MODE.CUBE) continue;
      const n = FACE_N[p.phys.face];
      for (const d of [0.3, 1.5, 3, 4.5]) {
        const q = [p.phys.p[0] - n[0] * d, p.phys.p[1] - n[1] * d, p.phys.p[2] - n[2] * d];
        const i = cellOf(q[0]), j = cellOf(q[1]), k = cellOf(q[2]);
        if (i < 0 || j < 0 || k < 0 || i >= VN || j >= VN || k >= VN) continue;
        const idx = vIdx(i, j, k);
        if (!this.body.isSolid(idx)) continue;
        if (moved.has(idx)) riders.push(p);
        break;
      }
    }
    const st = new Uint8Array(mv.cells.length);
    mv.cells.forEach((n, i) => (st[i] = this.body.st[n]));
    for (const n of mv.cells) this.body.set(n, VSTATE.DEAD);
    mv.cells.forEach((n, i) => this.body.set(vShift(n, mv.off), st[i] || VSTATE.SOLID));
    moveValues(this.vhp, mv);
    // 아직 코어에 안 보낸 피해도 새 자리로
    const pend = mv.cells.map((n) => this.pend.get(n) ?? 0);
    for (const n of mv.cells) this.pend.delete(n);
    mv.cells.forEach((n, i) => {
      if (pend[i]) this.pend.set(vShift(n, mv.off), pend[i]);
      this.vDirty.delete(n);
      this.vDirty.add(vShift(n, mv.off));
    });
    if (mv.cells.includes(this.weak)) {
      this.weak = vShift(this.weak, mv.off);
      this.broadcast({ type: 'weak', w: this.weak });
    }
    for (const p of riders) {
      for (let a = 0; a < 3; a++) p.phys.p[a] += mv.off[a] * VS;
    }
    this.broadcast({ type: 'vmove', cells: mv.cells, off: mv.off });
  }

  /** 겉으로 드러난 아무 큐브 (아랫면 쪽 제외). 없으면 -1 */
  private randomSurfaceVoxel(margin = 1, skip?: Set<number>): number {
    const faces = [0, 1, 2, 4, 5];
    for (let tries = 0; tries < 30; tries++) {
      const f = faces[Math.floor(Math.random() * faces.length)];
      const u = margin + Math.floor(Math.random() * (VN - margin * 2));
      const v = margin + Math.floor(Math.random() * (VN - margin * 2));
      const idx = this.body.outermost(f, u, v);
      if (idx >= 0 && idx !== this.weak && !skip?.has(idx)) return idx;
    }
    return -1;
  }

  private updateWeak(now: number) {
    if (now < this.weakUntil) return;
    this.weak = this.randomSurfaceVoxel(2);
    this.weakUntil = now + 9 + Math.random() * 4;
    this.broadcast({ type: 'weak', w: this.weak });
  }

  // ─────────────────────────────────────────── 패턴 고르기
  private pushAction(kind: number, start: number, data?: number[], target = 0): BossAction {
    const a: BossAction = { id: ++this.actionSeq, kind, start, target, dir: null, data };
    this.actions.push(a);
    if (this.actions.length > 40) this.actions.shift();
    this.broadcast({ type: 'action', a });
    if (kind !== ACTION.RAGE && kind !== ACTION.CORE && kind !== ACTION.PHASE) this.lastKind = kind;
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
        const c = Math.floor(VN / 2);
        const w = this.body.outermost(face, c, c);
        if (w >= 0) this.weak = w;
        this.weakUntil = a.start + CORE_TOTAL;
        this.broadcast({ type: 'weak', w: this.weak });
        this.nextActionAt = a.start + CORE_TOTAL + 2;
      }
      return;
    }
    const ph = phaseDef(this.phase);
    // 페이즈 전환: 떠올라 돌며 색이 바뀌어요. 폭주·코어 노출 중이 아닐 때
    if (this.pendingPhase && !raging && !this.coreAt && !poseBusy(now + 0.5) && !poseBusy(now + 0.5 + PHASE_FX.total)) {
      const n = this.pendingPhase;
      this.pendingPhase = 0;
      const a = this.pushAction(ACTION.PHASE, now + 0.5, [n]);
      for (const p of this.players.values()) this.addEarn(p, EARN.phase, 0, `페이즈 ${n} 돌파`);
      this.nextActionAt = a.start + PHASE_FX.total + 1.5;
      this.nextRageAt = Math.max(this.nextRageAt, this.nextActionAt + 20);
      return;
    }
    // 폭주 시작
    if (!raging && !this.coreAt && now >= this.nextRageAt && !poseBusy(now + 0.5)) {
      const a = this.pushAction(ACTION.RAGE, now + 0.5);
      this.coreAt = a.start + RAGE.total + 0.3;
      this.nextRageAt = this.coreAt + CORE_TOTAL + (ARENA_PATTERN.rageEvery + Math.random() * 60) * ph.rageMul;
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
      if (patternUnlocked(ACTION.GRID, this.phase) && !running(ACTION.GRID)) opts.push([ACTION.GRID, 1.5]);
      if (patternUnlocked(ACTION.PULSE, this.phase) && !running(ACTION.PULSE)) opts.push([ACTION.PULSE, 1.4]);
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

    const a = this.startPattern(kind, start, ground, alive, raging);
    // 페이즈가 깊어지면 다른 패턴이 하나 더 겹쳐서 나와요 (자세 패턴은 빼고)
    if (ph.double > 0 && Math.random() < ph.double) {
      const extra = opts.filter((o) => o[0] !== kind && o[0] !== ACTION.SLAM && o[0] !== ACTION.BEAM);
      if (extra.length) {
        const k2 = extra[Math.floor(Math.random() * extra.length)][0];
        this.startPattern(k2, start + 0.9, ground, alive, raging);
      }
    }
    const gap = (2.2 + Math.random() * 2.8) * ph.gapMul;
    this.nextActionAt = raging ? now + (1.3 + Math.random() * 1.5) * ph.gapMul : a.start + actionDuration(a) + gap;
  }

  private startPattern(kind: number, start: number, ground: SP[], alive: SP[], raging: boolean): BossAction {
    switch (kind) {
      case ACTION.BEAM:
        return this.pushAction(kind, start, undefined, ground[Math.floor(Math.random() * ground.length)].id);
      case ACTION.RAIN:
        return this.pushAction(kind, start, this.rainData(ground, raging));
      case ACTION.SWEEP:
        return this.pushAction(kind, start, [Math.random() * Math.PI * 2, Math.random() < 0.5 ? 1 : -1]);
      case ACTION.SURGE: {
        const ax1 = Math.floor(Math.random() * 3);
        const ax2 = (ax1 + 1 + Math.floor(Math.random() * 2)) % 3;
        return this.pushAction(kind, start, [ax1, Math.random() < 0.5 ? 1 : -1, ax2, Math.random() < 0.5 ? 1 : -1]);
      }
      case ACTION.SWARM:
        return this.pushAction(kind, start, this.swarmData(alive.length, raging));
      case ACTION.SLAM:
        // 아래쪽이 부서져 나갔으면 그만큼 더 내려와서 땅에 닿게
        return this.pushAction(kind, start, [+(-this.body.lowestY()).toFixed(3)]);
      case ACTION.GRID:
        return this.pushAction(kind, start, [+(Math.random() * GRID.cell).toFixed(2), +(Math.random() * GRID.cell).toFixed(2), Math.random() < 0.5 ? 0 : 1]);
      default:
        return this.pushAction(kind, start);
    }
  }

  private rainData(ground: SP[], raging: boolean): number[] {
    const n = (raging ? RAIN.count + 6 : RAIN.count) + phaseDef(this.phase).rainExtra;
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

  /** 큐블릿이 만들어져 나올 자리: 겉으로 드러난 큐브들 (아랫면 쪽 제외). 몸은 그대로예요 */
  private swarmData(people: number, raging: boolean): number[] {
    const n = Math.min(MINION.max - this.minions.count, 4 + Math.min(6, people) + (raging ? 3 : 0) + phaseDef(this.phase).swarmExtra);
    const pick = new Set<number>();
    for (let i = 0; i < n * 2 && pick.size < n; i++) {
      const idx = this.randomSurfaceVoxel(1, pick);
      if (idx >= 0) pick.add(idx);
    }
    return [...pick];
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
            if (gapBelow(this.body, p.phys.p, p.phys.face) > SURGE.height) continue; // 점프해서 넘어요
            if (Math.abs(p.phys.p[b.axis] - b.pos) > SURGE.halfWidth) continue;
            if (!this.hitOnce(`su${a.id}:${b.idx}:${p.id}`, now, 99)) continue;
            this.damagePlayer(p, BOSS_DMG.surge, '표면 전류', toWorld(pose, p.phys.p));
          }
        }
      } else if (a.kind === ACTION.GRID) {
        for (let n = 0; n < 2; n++) {
          const at = gridWave(a, n).at;
          if (at <= prev || at > now) continue;
          for (const p of this.players.values()) {
            if (!p.alive || p.phys.mode === MODE.CUBE) continue;
            const f = feetWorld(p.phys, pose);
            if (f[1] > GRID.height || Math.hypot(f[0], f[2]) > ARENA_RADIUS) continue;
            if (!gridLit(a, n, f[0], f[2])) continue;
            p.phys.v = [p.phys.v[0] * 0.4, 11, p.phys.v[2] * 0.4];
            p.phys.ground = false;
            this.damagePlayer(p, BOSS_DMG.grid, '격자 폭발', [f[0], 0.5, f[2]]);
          }
        }
      } else if (a.kind === ACTION.PULSE) {
        for (let i = 0; i < PULSE.rings; i++) {
          const el = now - pulseRingAt(a, i);
          if (el < 0 || el > PULSE.life) continue;
          const r = el * PULSE.speed + CUBE_HALF;
          const pr = Math.max(0, el - (now - prev) - TICK * 0.5) * PULSE.speed + CUBE_HALF;
          for (const p of this.players.values()) {
            if (!p.alive || p.phys.mode !== MODE.WORLD) continue;
            if (p.phys.p[1] > 1.1) continue; // 점프하면 넘어요
            const d = Math.hypot(p.phys.p[0] - pose.pos[0], p.phys.p[2] - pose.pos[2]);
            if (d < pr - PULSE.width || d > r + PULSE.width) continue;
            if (!this.hitOnce(`pu${a.id}:${i}:${p.id}`, now, 99)) continue;
            this.knock(p, [pose.pos[0], 0, pose.pos[2]], 11, 7);
            this.damagePlayer(p, BOSS_DMG.pulse, '삼중 파동', [pose.pos[0], 0, pose.pos[2]]);
          }
        }
      } else if (a.kind === ACTION.SWARM) {
        const at = a.start + SWARM.tele;
        if (at <= prev || at > now) continue;
        // 보스가 표면에서 큐블릿을 만들어 내보내요 (몸은 그대로)
        const list: number[] = [];
        for (const idx of a.data ?? []) {
          if (!this.body.isSolid(idx)) continue;
          const mask = this.body.openMask(idx);
          if (!mask) continue;
          const c = vCenter(idx);
          let bf = -1;
          let bs = -Infinity;
          for (let f = 0; f < 6; f++) {
            if (!(mask & (1 << f))) continue;
            const sc = dot3(FACE_N[f], c);
            if (sc > bs) {
              bs = sc;
              bf = f;
            }
          }
          const n = dirToWorld(pose, FACE_N[bf]);
          // 표면 바로 바깥에서 태어나 튀어나가요
          const at = toWorld(pose, madd3(c, FACE_N[bf], VS * 0.5 + MINION.radius + 0.4));
          if (this.minions.spawn(at, scale3(n, 22), now) < 0) break;
          list.push(idx);
        }
        if (list.length) this.broadcast({ type: 'swarm', list });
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
      targets.push({ id: p.id, c: [f[0], f[1] + 0.9, f[2]], speed: len3(p.phys.v) });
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
      this.broadcast({ type: 'minionDie', id: m.id, p: m.p, by: 0, boom: true });
    }
    for (const m of expired) this.broadcast({ type: 'minionDie', id: m.id, p: m.p, by: 0, boom: false });
  }

  /** 큐블릿 갈고리: 걸기 → 끌어오기 → 만나는 순간 일격 */
  private afterHookStep(p: SP, inp: InputCmd, ev: StepEvents) {
    const ph = p.phys;
    if (ev.grappleFired) p.hookMob = ph.gk === 2 && inp.mob ? inp.mob.id : 0;
    const m = p.hookMob ? this.minions.list.get(p.hookMob) : undefined;
    if (ev.latched && ph.gk === 2 && m && !m.reel) m.reel = { by: p.id, meet: [...ph.gp] as V3 };
    if (ev.struck) {
      const at: V3 = m ? [...m.p] as V3 : [ph.p[0], ph.p[1] + 1, ph.p[2]];
      const w = p.melee;
      if (m) this.damageMinion(p, m, m.hp + 1, m.p);
      // 일격의 여파: 주변 큐블릿도 베여요
      for (const o of this.minions.near(at, MOB_HOOK.splash)) this.damageMinion(p, o, meleeDamage(w, p.meleeLv, 2, false) * 2, o.p);
      this.broadcast({ type: 'strike', id: p.id, mob: p.hookMob, p: at, model: w.model, kill: !!m });
      p.attacked = true;
      p.hookMob = 0;
      return;
    }
    if (p.hookMob && ph.gs === 0) {
      // 줄을 끊었거나 놓쳤어요: 큐블릿이 다시 자유롭게 움직여요
      if (m && m.reel?.by === p.id) m.reel = undefined;
      p.hookMob = 0;
    }
  }

  private damageMinion(p: SP, m: Minion, dmg: number, at: V3) {
    if (!this.minions.list.has(m.id)) return;
    m.hp -= dmg;
    this.sendJson(p, { type: 'minionHit', id: m.id, dmg, p: at });
    if (m.hp > 0) return;
    this.minions.list.delete(m.id);
    // 큐블릿은 보스가 만든 잡몹이라, 잡아도 보스 체력은 안 깎여요 (파편만)
    this.addEarn(p, EARN.minionKill, 0);
    this.broadcast({ type: 'minionDie', id: m.id, p: m.p, by: p.id, boom: false });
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
    amount = Math.round(amount * phaseDef(this.phase).dmgMul);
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

