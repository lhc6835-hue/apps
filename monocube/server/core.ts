// 전 세계에 하나뿐인 보스 상태 (Durable Object 1개).
// 보스 체력은 작은 큐브 13,824개에 나뉘어 있어요. 각 경기장이 1초마다 "어느 큐브에 얼마" 모은 피해를 보내면,
// 코어가 깎고, 그 경기장이 마지막으로 본 뒤로 바뀐 큐브들의 체력을 돌려줘요.

import { DurableObject } from 'cloudflare:workers';
import { MAX_PLAYERS_PER_ARENA } from '../shared/constants';
import type { GlobalState } from '../shared/protocol';
import { type IslandMove, VCOUNT, VN, VSTATE, moveValues, settleIslands, vIdx, vShift, voxelMaxHp } from '../shared/body';
import type { Env } from './env';

interface Season {
  season: number;
  maxHp: number;
  hp: number;
  startedAt: number; // ms
  defeatedAt: number | null;
  nextAt: number | null;
  /** 막타를 친 사람 */
  killer?: string | null;
  killerAcc?: string | null;
  /** 처치 보상을 나눠줬는지 */
  rewarded?: boolean;
}

/** 지난 시즌 기록 */
export interface SeasonRecord {
  season: number;
  maxHp: number;
  startedAt: number;
  defeatedAt: number;
  killer: string | null;
}

/** 격파 뒤 보상을 나눠주기까지 기다리는 시간 (모든 경기장이 남은 피해를 저장할 여유) */
const REWARD_DELAY_MS = 20_000;

/** 경기장이 받는 답 */
export interface CoreReply {
  g: GlobalState;
  /** 몸 상태 판 번호 (시즌마다 바뀜). 다르면 full 을 받아요 */
  epoch: number;
  seq: number;
  /** 격파됐으면 막타 친 사람과 다음 시즌까지 남은 초 */
  killer?: string | null;
  nextIn?: number;
  /** 전체 체력 (처음이거나 판이 바뀌었을 때) */
  full?: Float32Array;
  /** 바뀐 큐브: [번호, 체력] 반복 */
  upd?: number[];
  /** 떨어진 덩어리가 큰 덩어리 쪽으로 옮겨 붙은 기록 (upd 보다 먼저 반영) */
  moves?: IslandMove[];
}

interface ArenaInfo {
  players: number;
  seen: number;
}

export class BossCore extends DurableObject<Env> {
  private s: Season | null = null;
  private arenas = new Map<string, ArenaInfo>();
  private dps = 0;
  private lastDpsAt = Date.now();
  private dmgAcc = 0;
  private lastSave = 0;
  private dirty = false;
  /** 큐브별 남은 체력 */
  private vhp = new Float32Array(VCOUNT);
  /** 큐브가 마지막으로 바뀐 순번 */
  private changed = new Uint32Array(VCOUNT);
  private seq = 1;
  /** 아직 남아 있는 큐브 수 (0이 되면 격파) */
  private aliveCount = VCOUNT;
  /** 덩어리 이동 기록 (순번과 함께). 경기장이 놓친 만큼 돌려줘요 */
  private moveLog: { seq: number; mv: IslandMove }[] = [];
  /** 이 순번까지의 기록은 버렸어요 (그보다 오래된 경기장은 전체를 다시 받아요) */
  private moveFloor = 0;

  // 저장 키: 체력을 큐브마다 나누면서 새로 시작 (예전 'season' 키는 안 써요)
  private async load(): Promise<Season> {
    if (this.s) return this.s;
    const saved = await this.ctx.storage.get<Season>('season.v2');
    const vhp = await this.ctx.storage.get<Float32Array>('vhp.v2');
    if (saved && vhp && vhp.length === VCOUNT) {
      this.s = saved;
      this.vhp = new Float32Array(vhp);
      this.aliveCount = 0;
      for (let n = 0; n < VCOUNT; n++) if (this.vhp[n] > 0) this.aliveCount++;
      // 예전에 떨어진 채 남아 있던 덩어리도 붙여 둬요
      if (this.settle()) await this.save(true);
      return saved;
    }
    const maxHp = Number(this.env.SEASON1_HP || 100_000_000);
    this.s = { season: 1, maxHp, hp: maxHp, startedAt: Date.now(), defeatedAt: null, nextAt: null };
    this.fillVoxels(maxHp);
    await this.save(true);
    return this.s;
  }

  private fillVoxels(maxHp: number) {
    let sum = 0;
    for (let n = 0; n < VCOUNT; n++) {
      this.vhp[n] = voxelMaxHp(n, maxHp);
      sum += this.vhp[n];
    }
    this.changed.fill(0);
    this.seq = 1;
    this.moveLog = [];
    this.moveFloor = 0;
    this.aliveCount = VCOUNT;
    // 큐브마다 나누면 소수점 반올림 때문에 합이 1~2 어긋나요. 보스 체력은 정확히 maxHp 에서 시작
    void sum;
    if (this.s) this.s.hp = maxHp;
  }

  /** 떨어진 덩어리를 큰 덩어리 쪽으로 옮겨 붙여요. 옮긴 게 있으면 true */
  private settle(): boolean {
    if (this.aliveCount <= 1) return false;
    const st = new Uint8Array(VCOUNT);
    for (let n = 0; n < VCOUNT; n++) st[n] = this.vhp[n] > 0 ? VSTATE.SOLID : VSTATE.DEAD;
    const moves = settleIslands(st);
    if (!moves.length) return false;
    this.seq++;
    for (const mv of moves) {
      moveValues(this.vhp, mv);
      this.moveLog.push({ seq: this.seq, mv });
      // 옮기기 전 칸과 옮긴 뒤 칸 모두 바뀐 것으로 (경기장이 체력을 다시 맞춰요)
      for (const n of mv.cells) {
        this.changed[n] = this.seq;
        this.changed[vShift(n, mv.off)] = this.seq;
      }
    }
    while (this.moveLog.length > 400) this.moveFloor = this.moveLog.shift()!.seq;
    this.dirty = true;
    return true;
  }

  private async save(force = false) {
    const now = Date.now();
    if (!this.s || (!force && (!this.dirty || now - this.lastSave < 15000))) return;
    await this.ctx.storage.put({ 'season.v2': this.s, 'vhp.v2': this.vhp });
    this.lastSave = now;
    this.dirty = false;
  }

  /** 격파 보상: 순위대로 파편을 나눠주고, 시즌 기록을 남겨요 (한 번만) */
  private async finishSeason() {
    const s = this.s;
    if (!s || s.defeatedAt === null || s.rewarded) return;
    const vault = this.env.VAULT.get(this.env.VAULT.idFromName('global'));
    await vault.finishSeason(s.season, s.killerAcc ?? null);
    s.rewarded = true;
    const rec: SeasonRecord = { season: s.season, maxHp: s.maxHp, startedAt: s.startedAt, defeatedAt: s.defeatedAt, killer: s.killer ?? null };
    await this.ctx.storage.put(`hist.${s.season}`, rec);
    this.dirty = true;
    await this.save(true);
  }

  async alarm() {
    const s = await this.load();
    try {
      await this.finishSeason();
    } catch (e) {
      console.error('finishSeason failed', e);
      await this.ctx.storage.setAlarm(Date.now() + 30_000);
      return;
    }
    // 다음 시즌 시작 시각에 한 번 더 깨워서 넘어가게
    if (s.nextAt && Date.now() < s.nextAt) await this.ctx.storage.setAlarm(s.nextAt + 500);
    else await this.tickSeason(this.s!);
  }

  private async tickSeason(s: Season) {
    const now = Date.now();
    if (s.defeatedAt !== null && !s.rewarded && now - s.defeatedAt > REWARD_DELAY_MS) {
      try {
        await this.finishSeason();
      } catch (e) {
        console.error('finishSeason failed', e);
      }
    }
    if (s.defeatedAt !== null && s.nextAt !== null && now >= s.nextAt) {
      // 다음 시즌: 지난 시즌 처치 시간을 보고 체력을 자동 조정 (목표 기간에 맞추기)
      const tookSec = Math.max(60, (s.defeatedAt - s.startedAt) / 1000);
      const targetSec = Number(this.env.SEASON_TARGET_SEC || 10 * 86400);
      const ratio = Math.max(0.5, Math.min(10, targetSec / tookSec));
      const maxHp = Math.round((s.maxHp * ratio) / 1_000_000) * 1_000_000 || s.maxHp;
      this.s = { season: s.season + 1, maxHp, hp: maxHp, startedAt: now, defeatedAt: null, nextAt: null };
      this.fillVoxels(maxHp);
      this.dirty = true;
      await this.save(true);
    }
  }

  private globalState(): GlobalState {
    const s = this.s!;
    let online = 0;
    const now = Date.now();
    for (const [id, a] of this.arenas) {
      if (now - a.seen > 6000) this.arenas.delete(id);
      else online += a.players;
    }
    return { hp: s.hp, maxHp: s.maxHp, dps: this.dps, online, season: s.season, state: s.defeatedAt !== null ? 1 : 0 };
  }

  /**
   * 경기장 → 코어: 피해 보고 (RPC)
   * hits: [큐브 번호, 피해] 반복 / since·epoch: 그 경기장이 마지막으로 받은 순번과 판 번호
   */
  async report(arenaId: string, hits: number[], players: number, since: number, epoch: number, who: { acc: string; name: string } | null = null): Promise<CoreReply> {
    const s = await this.load();
    await this.tickSeason(s);
    const cur = this.s!;
    const now = Date.now();
    this.arenas.set(arenaId, { players, seen: now });

    if (cur.defeatedAt === null && hits.length) {
      this.seq++;
      let total = 0;
      const aliveBefore = this.aliveCount;
      for (let i = 0; i + 1 < hits.length; i += 2) {
        const idx = hits[i] | 0;
        const dmg = hits[i + 1];
        if (idx < 0 || idx >= VCOUNT || !(dmg > 0)) continue;
        const hp = this.vhp[idx];
        if (hp <= 0) continue; // 이미 부서진 큐브 (다른 경기장이 먼저)
        const d = Math.min(hp, dmg);
        this.vhp[idx] = hp - d <= 0.5 ? 0 : hp - d;
        if (this.vhp[idx] === 0) this.aliveCount--;
        this.changed[idx] = this.seq;
        total += hp - this.vhp[idx];
      }
      // 큐브가 하나라도 남아 있으면 체력은 0이 되지 않아요 (반올림 오차 보정)
      cur.hp = this.aliveCount > 0 ? Math.max(1, cur.hp - total) : 0;
      this.dmgAcc += total;
      this.dirty = true;
      // 큐브가 부서져 덩어리가 끊겼으면 큰 덩어리 쪽으로 옮겨 붙여요
      if (this.aliveCount < aliveBefore) this.settle();
      if (this.aliveCount <= 0) {
        cur.hp = 0;
        cur.defeatedAt = now;
        cur.nextAt = now + Number(this.env.INTERMISSION_SEC || 86400) * 1000;
        cur.killer = who?.name ?? null;
        cur.killerAcc = who?.acc || null;
        cur.rewarded = false;
        await this.save(true);
        await this.ctx.storage.setAlarm(now + REWARD_DELAY_MS);
      }
    }
    const el = (now - this.lastDpsAt) / 1000;
    if (el >= 1) {
      const inst = this.dmgAcc / el;
      this.dps = this.dps * 0.7 + inst * 0.3;
      this.dmgAcc = 0;
      this.lastDpsAt = now;
    }
    await this.save();

    const reply: CoreReply = { g: this.globalState(), epoch: cur.season, seq: this.seq };
    if (cur.defeatedAt !== null) {
      reply.killer = cur.killer ?? null;
      reply.nextIn = Math.max(0, ((cur.nextAt ?? now) - now) / 1000);
    }
    if (epoch !== cur.season || since <= 0 || since < this.moveFloor) {
      reply.full = this.vhp.slice();
    } else {
      const moves = this.moveLog.filter((m) => m.seq > since).map((m) => m.mv);
      if (moves.length) reply.moves = moves;
      const upd: number[] = [];
      for (let n = 0; n < VCOUNT; n++) if (this.changed[n] > since) upd.push(n, this.vhp[n]);
      reply.upd = upd;
    }
    return reply;
  }

  /** 새로 들어온 플레이어를 보낼 경기장 고르기 */
  async assign(): Promise<string> {
    await this.load();
    const now = Date.now();
    let best: string | null = null;
    let bestN = -1;
    for (const [id, a] of this.arenas) {
      if (now - a.seen > 6000) continue;
      if (a.players < MAX_PLAYERS_PER_ARENA && a.players > bestN) {
        best = id;
        bestN = a.players;
      }
    }
    if (!best) {
      let n = 0;
      while (this.arenas.has(`arena-${n}`)) n++;
      best = `arena-${n}`;
    }
    const info = this.arenas.get(best) ?? { players: 0, seen: now };
    info.players += 1; // 다음 보고 전까지 자리 예약
    info.seen = now;
    this.arenas.set(best, info);
    return best;
  }

  async status(): Promise<GlobalState & { arenas: number; startedAt: number; defeatedAt: number | null; nextAt: number | null; nextIn: number; killer: string | null }> {
    const s = await this.load();
    await this.tickSeason(s);
    const g = this.globalState();
    const c = this.s!;
    const now = Date.now();
    return {
      ...g,
      arenas: this.arenas.size,
      startedAt: c.startedAt,
      defeatedAt: c.defeatedAt,
      nextAt: c.nextAt,
      nextIn: c.nextAt ? Math.max(0, (c.nextAt - now) / 1000) : 0,
      killer: c.killer ?? null,
    };
  }

  private async devSettle() {
    if (this.settle()) await this.save(true);
  }

  /** 지난 시즌 기록 (없으면 null) */
  async record(season: number): Promise<SeasonRecord | null> {
    await this.load();
    return (await this.ctx.storage.get<SeasonRecord>(`hist.${season}`)) ?? null;
  }

  /**
   * 개발용(DEV_TOOLS가 있을 때만 worker가 불러요): 체력을 ratio 비율만 남기거나,
   * keep 개만 남기고 나머지 큐브를 전부 부숴요. 페이즈와 격파를 빨리 확인하려고 써요.
   */
  async devSet(opt: { ratio?: number; keep?: number; cut?: 'slab' | 'corner' | 'half' }): Promise<GlobalState> {
    const s = await this.load();
    if (s.defeatedAt !== null) return this.globalState();
    this.seq++;
    if (opt.cut) {
      // 덩어리를 일부러 떼어내요: slab = x 방향 한 겹을 통째로, corner = 위 모서리 3×3×3 둘레를 파내기
      for (let n = 0; n < VCOUNT; n++) {
        const i = n % VN, j = Math.floor(n / VN) % VN, k = Math.floor(n / (VN * VN));
        const cut = opt.cut === 'half' ? i === 12 : opt.cut === 'slab' ? i === VN - 6 : i >= VN - 5 && j >= VN - 5 && k >= VN - 5 && (i === VN - 5 || j === VN - 5 || k === VN - 5);
        if (cut && this.vhp[n] > 0) {
          this.vhp[n] = 0;
          this.aliveCount--;
          this.changed[n] = this.seq;
        }
      }
      // 화면에서 끊긴 모습을 먼저 보도록 2.5초 뒤에 붙여요
      setTimeout(() => void this.devSettle(), 2500);
    }
    if (opt.keep !== undefined) {
      const keep = new Set<number>();
      const mid = Math.floor(VN / 2);
      for (let i = 0; keep.size < opt.keep && i < VN; i++) {
        const ii = mid + (i % 2 ? -1 : 1) * Math.ceil(i / 2);
        for (let k = mid - 1; k <= mid && keep.size < opt.keep; k++) keep.add(vIdx(ii, VN - 1, k));
      }
      this.aliveCount = 0;
      for (let n = 0; n < VCOUNT; n++) {
        if (!keep.has(n)) this.vhp[n] = 0;
        else if (this.vhp[n] > 0) this.aliveCount++;
        this.changed[n] = this.seq;
      }
    } else if (opt.ratio !== undefined) {
      const r = Math.max(0.0001, Math.min(1, opt.ratio)) / Math.max(1e-9, s.hp / s.maxHp);
      for (let n = 0; n < VCOUNT; n++) {
        if (this.vhp[n] <= 0) continue;
        this.vhp[n] = Math.max(1, this.vhp[n] * r);
        this.changed[n] = this.seq;
      }
    }
    let sum = 0;
    for (let n = 0; n < VCOUNT; n++) sum += this.vhp[n];
    s.hp = Math.max(1, Math.round(sum));
    this.dirty = true;
    await this.save(true);
    return this.globalState();
  }
}
