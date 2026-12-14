// 계정 금고 (Durable Object 1개, 내장 SQLite).
// 계정, 파편, 무기, 뽑기 천장, 시즌별 피해 기록을 보관해요.
// 뽑기 확률 계산과 파편 차감은 전부 여기서만 해요 (화면은 결과만 받아요).

import { DurableObject } from 'cloudflare:workers';
import {
  DEFAULT_LOADOUT,
  GACHA,
  type GachaResult,
  type Pool,
  rollGacha,
  weaponById,
} from '../shared/weapons';
import type { Env } from './env';

/** 처음 만든 계정에 주는 파편 (뽑기 3번) */
const START_SHARDS = 300;
const NICK_MAX = 12;

export interface Profile {
  id: string;
  nick: string;
  shards: number;
  totalDamage: number;
  loadout: { ranged: string; melee: string };
  /** 무기 id → 강화 단계 */
  weapons: Record<string, number>;
  pity: { ranged: number; melee: number };
  pulls: number;
}

/** 경기장이 쓰는 최소 정보 */
export interface Loadout {
  id: string;
  nick: string;
  ranged: string;
  rangedLv: number;
  melee: string;
  meleeLv: number;
  /** 계정에 저장된 누적 피해 */
  totalDamage: number;
}

export interface Credit {
  id: string;
  shards: number;
  damage: number;
}

export type GachaReply =
  | { ok: true; results: GachaResult[]; shards: number; pity: number }
  | { ok: false; error: string };

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0/O/1/I 빼고 32글자

/** 계정 코드: 20글자(100비트). 다른 기기에서 계정을 불러올 때 써요 */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(20));
  let s = '';
  for (let i = 0; i < 20; i++) s += ALPHABET[b[i] & 31];
  return s;
}
export function normalizeToken(t: string | null | undefined): string | null {
  if (!t) return null;
  const s = t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 20) return null;
  for (const c of s) if (!ALPHABET.includes(c)) return null;
  return s;
}
export async function hashToken(t: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`monocube:${t}`));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export function cleanNick(n: unknown): string {
  const s = String(n ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, NICK_MAX);
  return s || `큐브헌터${Math.floor(Math.random() * 900 + 100)}`;
}

/** [0,1) 암호학적 난수 */
function cryptoRng(): () => number {
  const buf = new Uint32Array(64);
  let i = buf.length;
  return () => {
    if (i >= buf.length) {
      crypto.getRandomValues(buf);
      i = 0;
    }
    return buf[i++] / 4294967296;
  };
}

type Row = Record<string, SqlStorageValue>;

/** 시즌 처치 보상 (파편) */
export const SEASON_REWARD = { first: 3000, top3: 2000, top10: 1200, top50: 600, joined: 300, killer: 1000 };
export function seasonReward(rank: number): number {
  if (rank <= 0) return 0;
  if (rank === 1) return SEASON_REWARD.first;
  if (rank <= 3) return SEASON_REWARD.top3;
  if (rank <= 10) return SEASON_REWARD.top10;
  if (rank <= 50) return SEASON_REWARD.top50;
  return SEASON_REWARD.joined;
}

export interface SeasonResult {
  season: number;
  players: number;
  /** 보상을 이미 나눠줬는지 */
  rewarded: boolean;
  top: { rank: number; nick: string; damage: number; reward: number; killer: boolean }[];
  me: { rank: number; damage: number; reward: number; killer: boolean } | null;
}

export class Vault extends DurableObject<Env> {
  private sql: SqlStorage;
  private createdBy = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        nick TEXT NOT NULL,
        shards INTEGER NOT NULL DEFAULT 0,
        total_damage INTEGER NOT NULL DEFAULT 0,
        ranged TEXT NOT NULL,
        melee TEXT NOT NULL,
        pity_ranged INTEGER NOT NULL DEFAULT 0,
        pity_melee INTEGER NOT NULL DEFAULT 0,
        pulls INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL,
        seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS weapons (
        account_id TEXT NOT NULL,
        weapon_id TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (account_id, weapon_id)
      );
      CREATE TABLE IF NOT EXISTS season_damage (
        season INTEGER NOT NULL,
        account_id TEXT NOT NULL,
        damage INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (season, account_id)
      );
      CREATE INDEX IF NOT EXISTS season_rank ON season_damage (season, damage DESC);
      CREATE TABLE IF NOT EXISTS season_rewards (
        season INTEGER NOT NULL,
        account_id TEXT NOT NULL,
        rank INTEGER NOT NULL,
        damage INTEGER NOT NULL,
        reward INTEGER NOT NULL,
        killer INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (season, account_id)
      );
      CREATE TABLE IF NOT EXISTS seasons_done (
        season INTEGER PRIMARY KEY,
        ts INTEGER NOT NULL,
        players INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pulls (
        n INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT NOT NULL,
        ts INTEGER NOT NULL,
        pool TEXT NOT NULL,
        weapon_id TEXT NOT NULL,
        rarity INTEGER NOT NULL
      );
    `);
  }

  private row(tokenHash: string): Row | null {
    const r = this.sql.exec('SELECT * FROM accounts WHERE token_hash = ?', tokenHash).toArray();
    return r[0] ?? null;
  }

  private owned(id: string): Map<string, number> {
    const m = new Map<string, number>();
    for (const r of this.sql.exec('SELECT weapon_id, level FROM weapons WHERE account_id = ?', id)) m.set(String(r.weapon_id), Number(r.level));
    return m;
  }

  private profile(r: Row): Profile {
    const id = String(r.id);
    return {
      id,
      nick: String(r.nick),
      shards: Number(r.shards),
      totalDamage: Number(r.total_damage),
      loadout: { ranged: String(r.ranged), melee: String(r.melee) },
      weapons: Object.fromEntries(this.owned(id)),
      pity: { ranged: Number(r.pity_ranged), melee: Number(r.pity_melee) },
      pulls: Number(r.pulls),
    };
  }

  /** 게스트 계정 만들기. 같은 곳에서 1분에 5개까지 */
  async create(nick: string, ip: string): Promise<{ token: string; profile: Profile } | { error: string }> {
    const now = Date.now();
    const recent = (this.createdBy.get(ip) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 5) return { error: '잠시 뒤에 다시 시도해 주세요' };
    recent.push(now);
    this.createdBy.set(ip, recent);
    if (this.createdBy.size > 5000) this.createdBy.clear();

    const token = newToken();
    const th = await hashToken(token);
    const id = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        'INSERT INTO accounts (id, token_hash, nick, shards, ranged, melee, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, th, cleanNick(nick), START_SHARDS, DEFAULT_LOADOUT.ranged, DEFAULT_LOADOUT.melee, now, now,
      );
      this.sql.exec('INSERT INTO weapons (account_id, weapon_id, level) VALUES (?, ?, 0), (?, ?, 0)', id, DEFAULT_LOADOUT.ranged, id, DEFAULT_LOADOUT.melee);
    });
    return { token, profile: this.profile(this.row(th)!) };
  }

  async me(token: string): Promise<Profile | null> {
    const th = await hashToken(token);
    const r = this.row(th);
    if (!r) return null;
    this.sql.exec('UPDATE accounts SET seen = ? WHERE id = ?', Date.now(), r.id);
    return this.profile(r);
  }

  async setNick(token: string, nick: string): Promise<Profile | null> {
    const th = await hashToken(token);
    const r = this.row(th);
    if (!r) return null;
    this.sql.exec('UPDATE accounts SET nick = ? WHERE id = ?', cleanNick(nick), r.id);
    return this.profile(this.row(th)!);
  }

  async equip(token: string, weaponId: string): Promise<Profile | { error: string } | null> {
    const th = await hashToken(token);
    const r = this.row(th);
    if (!r) return null;
    const w = weaponById(weaponId);
    if (!w) return { error: '없는 무기예요' };
    if (!this.owned(String(r.id)).has(w.id)) return { error: '아직 없는 무기예요' };
    this.sql.exec(`UPDATE accounts SET ${w.pool === 'ranged' ? 'ranged' : 'melee'} = ? WHERE id = ?`, w.id, r.id);
    return this.profile(this.row(th)!);
  }

  async gacha(token: string, pool: Pool, count: 1 | 10, season: number): Promise<GachaReply> {
    if (pool !== 'ranged' && pool !== 'melee') return { ok: false, error: '잘못된 뽑기예요' };
    if (count !== 1 && count !== 10) return { ok: false, error: '잘못된 횟수예요' };
    const th = await hashToken(token);
    // 여기부터는 await 없이 한 번에 처리돼요 (Durable Object는 한 번에 하나씩)
    const r = this.row(th);
    if (!r) return { ok: false, error: '계정을 찾을 수 없어요' };
    const cost = count === 10 ? GACHA.cost10 : GACHA.cost1;
    if (Number(r.shards) < cost) return { ok: false, error: '파편이 모자라요' };
    const id = String(r.id);
    const pityCol = pool === 'ranged' ? 'pity_ranged' : 'pity_melee';
    const state = { pity: Number(r[pityCol]), owned: this.owned(id) };
    const results = rollGacha(pool, count, season, state, cryptoRng());
    const refund = results.reduce((s, x) => s + x.refund, 0);
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(`UPDATE accounts SET shards = shards - ? + ?, ${pityCol} = ?, pulls = pulls + ? WHERE id = ?`, cost, refund, state.pity, count, id);
      for (const x of results) {
        this.sql.exec(
          'INSERT INTO weapons (account_id, weapon_id, level) VALUES (?, ?, ?) ON CONFLICT (account_id, weapon_id) DO UPDATE SET level = excluded.level',
          id, x.id, x.level,
        );
        this.sql.exec('INSERT INTO pulls (account_id, ts, pool, weapon_id, rarity) VALUES (?, ?, ?, ?, ?)', id, now, pool, x.id, x.rarity);
      }
    });
    const after = this.row(th)!;
    return { ok: true, results, shards: Number(after.shards), pity: Number(after[pityCol]) };
  }

  /** 경기장 입장: 장착 무기와 강화 단계 */
  async loadout(token: string): Promise<Loadout | null> {
    const th = await hashToken(token);
    const r = this.row(th);
    if (!r) return null;
    const own = this.owned(String(r.id));
    const ranged = String(r.ranged);
    const melee = String(r.melee);
    return { id: String(r.id), nick: String(r.nick), ranged, rangedLv: own.get(ranged) ?? 0, melee, meleeLv: own.get(melee) ?? 0, totalDamage: Number(r.total_damage) };
  }

  /** 경기장이 몇 초마다 모아서 보내는 적립 */
  async credit(season: number, list: Credit[]): Promise<Record<string, { shards: number; damage: number }>> {
    const out: Record<string, { shards: number; damage: number }> = {};
    this.ctx.storage.transactionSync(() => {
      for (const c of list) {
        const shards = Math.max(0, Math.min(5000, Math.floor(c.shards)));
        const dmg = Math.max(0, Math.floor(c.damage));
        if (!shards && !dmg) continue;
        this.sql.exec('UPDATE accounts SET shards = shards + ?, total_damage = total_damage + ? WHERE id = ?', shards, dmg, c.id);
        if (dmg)
          this.sql.exec(
            'INSERT INTO season_damage (season, account_id, damage) VALUES (?, ?, ?) ON CONFLICT (season, account_id) DO UPDATE SET damage = damage + excluded.damage',
            season, c.id, dmg,
          );
        const r = this.sql.exec('SELECT shards, total_damage FROM accounts WHERE id = ?', c.id).toArray()[0];
        if (r) out[c.id] = { shards: Number(r.shards), damage: Number(r.total_damage) };
      }
    });
    return out;
  }

  /** 시즌 처치 보상: 기여도 순위대로 파편을 나눠줘요. 같은 시즌은 한 번만 */
  async finishSeason(season: number, killerAcc: string | null): Promise<{ players: number }> {
    const done = this.sql.exec('SELECT players FROM seasons_done WHERE season = ?', season).toArray()[0];
    if (done) return { players: Number(done.players) };
    const rows = this.sql.exec('SELECT account_id, damage FROM season_damage WHERE season = ? AND damage > 0 ORDER BY damage DESC', season).toArray();
    this.ctx.storage.transactionSync(() => {
      rows.forEach((r, i) => {
        const id = String(r.account_id);
        const killer = id === killerAcc ? 1 : 0;
        const reward = seasonReward(i + 1) + (killer ? SEASON_REWARD.killer : 0);
        this.sql.exec('INSERT INTO season_rewards (season, account_id, rank, damage, reward, killer) VALUES (?, ?, ?, ?, ?, ?)', season, id, i + 1, Number(r.damage), reward, killer);
        this.sql.exec('UPDATE accounts SET shards = shards + ? WHERE id = ?', reward, id);
      });
      this.sql.exec('INSERT INTO seasons_done (season, ts, players) VALUES (?, ?, ?)', season, Date.now(), rows.length);
    });
    return { players: rows.length };
  }

  /** 시즌 결과: 상위 10명과 (계정 코드가 있으면) 내 기록 */
  async seasonResult(season: number, token: string | null): Promise<SeasonResult> {
    const done = this.sql.exec('SELECT players FROM seasons_done WHERE season = ?', season).toArray()[0];
    const players = done ? Number(done.players) : Number(this.sql.exec('SELECT COUNT(*) AS n FROM season_damage WHERE season = ? AND damage > 0', season).toArray()[0]?.n ?? 0);
    const top = this.sql
      .exec(
        `SELECT a.nick AS nick, s.damage AS damage, COALESCE(r.reward, 0) AS reward, COALESCE(r.killer, 0) AS killer
         FROM season_damage s JOIN accounts a ON a.id = s.account_id
         LEFT JOIN season_rewards r ON r.season = s.season AND r.account_id = s.account_id
         WHERE s.season = ? AND s.damage > 0 ORDER BY s.damage DESC LIMIT 10`,
        season,
      )
      .toArray()
      .map((r, i) => ({ rank: i + 1, nick: String(r.nick), damage: Number(r.damage), reward: Number(r.reward), killer: !!Number(r.killer) }));
    let me: SeasonResult['me'] = null;
    if (token) {
      const acc = this.row(await hashToken(token));
      if (acc) {
        const id = String(acc.id);
        const rw = this.sql.exec('SELECT rank, damage, reward, killer FROM season_rewards WHERE season = ? AND account_id = ?', season, id).toArray()[0];
        if (rw) me = { rank: Number(rw.rank), damage: Number(rw.damage), reward: Number(rw.reward), killer: !!Number(rw.killer) };
        else {
          const d = Number(this.sql.exec('SELECT damage FROM season_damage WHERE season = ? AND account_id = ?', season, id).toArray()[0]?.damage ?? 0);
          const ahead = d > 0 ? Number(this.sql.exec('SELECT COUNT(*) AS n FROM season_damage WHERE season = ? AND damage > ?', season, d).toArray()[0]?.n ?? 0) : 0;
          me = { rank: d > 0 ? ahead + 1 : 0, damage: d, reward: 0, killer: false };
        }
      }
    }
    return { season, players, rewarded: !!done, top, me };
  }

  /** 시즌 피해 순위 */
  async top(season: number, n = 20): Promise<{ nick: string; damage: number }[]> {
    return this.sql
      .exec(
        'SELECT a.nick AS nick, s.damage AS damage FROM season_damage s JOIN accounts a ON a.id = s.account_id WHERE s.season = ? ORDER BY s.damage DESC LIMIT ?',
        season, Math.min(100, n),
      )
      .toArray()
      .map((r) => ({ nick: String(r.nick), damage: Number(r.damage) }));
  }
}
