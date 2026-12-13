// 전 세계에 하나뿐인 보스 상태 (Durable Object 1개).
// 각 경기장이 1초마다 모은 데미지를 보내고, 최신 체력을 돌려받아요.

import { DurableObject } from 'cloudflare:workers';
import { MAX_PLAYERS_PER_ARENA } from '../shared/constants';
import type { GlobalState } from '../shared/protocol';
import type { Env } from './env';

interface Season {
  season: number;
  maxHp: number;
  hp: number;
  startedAt: number; // ms
  defeatedAt: number | null;
  nextAt: number | null;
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

  private async load(): Promise<Season> {
    if (this.s) return this.s;
    const saved = await this.ctx.storage.get<Season>('season');
    if (saved) {
      this.s = saved;
      return saved;
    }
    this.s = {
      season: 1,
      maxHp: Number(this.env.SEASON1_HP || 1_000_000_000),
      hp: Number(this.env.SEASON1_HP || 1_000_000_000),
      startedAt: Date.now(),
      defeatedAt: null,
      nextAt: null,
    };
    await this.ctx.storage.put('season', this.s);
    return this.s;
  }

  private async save(force = false) {
    const now = Date.now();
    if (!this.s || (!force && (!this.dirty || now - this.lastSave < 5000))) return;
    await this.ctx.storage.put('season', this.s);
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

  /** 경기장 → 코어: 데미지 보고 (RPC) */
  async report(arenaId: string, damage: number, players: number): Promise<GlobalState> {
    const s = await this.load();
    await this.tickSeason(s);
    const cur = this.s!;
    const now = Date.now();
    this.arenas.set(arenaId, { players, seen: now });

    if (cur.defeatedAt === null && damage > 0) {
      cur.hp = Math.max(0, cur.hp - damage);
      this.dmgAcc += damage;
      this.dirty = true;
      if (cur.hp <= 0) {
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
    return this.globalState();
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
