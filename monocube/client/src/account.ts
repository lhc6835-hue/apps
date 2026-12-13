// 계정: 처음 들어오면 게스트 계정을 만들고, 계정 코드를 브라우저에 저장해요.
// 다른 기기에서는 계정 코드를 입력하면 같은 계정(무기, 파편)을 불러와요.
import type { GachaResult, Pool } from '../../shared/weapons';

export interface Profile {
  id: string;
  nick: string;
  shards: number;
  totalDamage: number;
  loadout: { ranged: string; melee: string };
  weapons: Record<string, number>;
  pity: { ranged: number; melee: number };
  pulls: number;
}

const KEY = 'mc.token';

class Account {
  token: string | null = localStorage.getItem(KEY);
  profile: Profile | null = null;
  private listeners = new Set<(p: Profile) => void>();

  onChange(fn: (p: Profile) => void) {
    this.listeners.add(fn);
    if (this.profile) fn(this.profile);
  }

  private set(p: Profile) {
    this.profile = p;
    for (const fn of this.listeners) fn(p);
  }

  /** 경기장에서 받은 잔액으로만 갱신 */
  setShards(total: number) {
    if (!this.profile) return;
    this.set({ ...this.profile, shards: total });
  }
  addShards(n: number) {
    if (!this.profile) return;
    this.set({ ...this.profile, shards: this.profile.shards + n });
  }

  private async call<T>(path: string, body?: unknown): Promise<T> {
    const r = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(this.token ? { 'x-mc-token': this.token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) throw new Error(j.error || `요청 실패 (${r.status})`);
    return j;
  }

  /** 저장된 계정을 불러오거나, 없으면 새로 만들어요 */
  async ensure(nick: string): Promise<Profile> {
    if (this.token) {
      try {
        const p = await this.call<Profile>('/api/me');
        this.set(p);
        if (nick && nick !== p.nick) await this.setNick(nick);
        return this.profile!;
      } catch (e) {
        // 계정을 못 찾으면 새로 (네트워크 오류면 그대로 실패)
        if (!(e instanceof Error) || !e.message.includes('찾을 수 없')) throw e;
      }
    }
    const r = await this.call<{ token: string; profile: Profile }>('/api/account', { nick });
    this.token = r.token;
    localStorage.setItem(KEY, r.token);
    this.set(r.profile);
    return r.profile;
  }

  async refresh() {
    if (!this.token) return;
    this.set(await this.call<Profile>('/api/me'));
  }

  async setNick(nick: string) {
    this.set(await this.call<Profile>('/api/nick', { nick }));
  }

  async equip(weapon: string) {
    this.set(await this.call<Profile>('/api/equip', { weapon }));
  }

  async gacha(pool: Pool, count: 1 | 10): Promise<GachaResult[]> {
    const r = await this.call<{ results: GachaResult[]; shards: number; pity: number }>('/api/gacha', { pool, count });
    await this.refresh();
    return r.results;
  }

  /** 다른 기기의 계정 코드로 바꾸기 */
  async restore(code: string) {
    const prev = this.token;
    this.token = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try {
      const p = await this.call<Profile>('/api/me');
      localStorage.setItem(KEY, this.token);
      this.set(p);
    } catch (e) {
      this.token = prev;
      throw e;
    }
  }

  /** 보기 좋게: ABCD-EFGH-... */
  get prettyCode() {
    return (this.token ?? '').replace(/(.{4})(?=.)/g, '$1-');
  }
}

export const account = new Account();
