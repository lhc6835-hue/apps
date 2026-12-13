// 전 세계에 하나뿐인 보스 상태 (Durable Object 1개).
// 보스 체력은 작은 큐브 13,824개에 나뉘어 있어요. 각 경기장이 1초마다 "어느 큐브에 얼마" 모은 피해를 보내면,
// 코어가 깎고, 그 경기장이 마지막으로 본 뒤로 바뀐 큐브들의 체력을 돌려줘요.

import { DurableObject } from 'cloudflare:workers';
import { MAX_PLAYERS_PER_ARENA } from '../shared/constants';
import type { GlobalState } from '../shared/protocol';
import { VCOUNT, voxelMaxHp } from '../shared/body';
import type { Env } from './env';

interface Season {
  season: number;
  maxHp: number;
  hp: number;
  startedAt: number; // ms
  defeatedAt: number | null;
  nextAt: number | null;
}

/** 경기장이 받는 답 */
export interface CoreReply {
  g: GlobalState;
  /** 몸 상태 판 번호 (시즌마다 바뀜). 다르면 full 을 받아요 */
  epoch: number;
  seq: number;
  /** 전체 체력 (처음이거나 판이 바뀌었을 때) */
  full?: Float32Array;
  /** 바뀐 큐브: [번호, 체력] 반복 */
  upd?: number[];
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
    this.aliveCount = VCOUNT;
    // 큐브마다 나누면 소수점 반올림 때문에 합이 1~2 어긋나요. 보스 체력은 정확히 maxHp 에서 시작
    void sum;
    if (this.s) this.s.hp = maxHp;
  }

  private async save(force = false) {
    const now = Date.now();
    if (!this.s || (!force && (!this.dirty || now - this.lastSave < 15000))) return;
    await this.ctx.storage.put({ 'season.v2': this.s, 'vhp.v2': this.vhp });
    this.lastSave = now;
    this.dirty = false;
  }

  private async tickSeason(s: Season) {
    const now = Date.now();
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
  async report(arenaId: string, hits: number[], players: number, since: number, epoch: number): Promise<CoreReply> {
    const s = await this.load();
    await this.tickSeason(s);
    const cur = this.s!;
    const now = Date.now();
    this.arenas.set(arenaId, { players, seen: now });

    if (cur.defeatedAt === null && hits.length) {
      this.seq++;
      let total = 0;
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
      if (this.aliveCount <= 0) {
        cur.hp = 0;
        cur.defeatedAt = now;
        cur.nextAt = now + Number(this.env.INTERMISSION_SEC || 86400) * 1000;
        await this.save(true);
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
    if (epoch !== cur.season || since <= 0) {
      reply.full = this.vhp.slice();
    } else {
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

  async status(): Promise<GlobalState & { arenas: number; startedAt: number; nextAt: number | null }> {
    const s = await this.load();
    await this.tickSeason(s);
    const g = this.globalState();
    return { ...g, arenas: this.arenas.size, startedAt: this.s!.startedAt, nextAt: this.s!.nextAt };
  }
}
