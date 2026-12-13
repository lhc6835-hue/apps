// 화면 UI 갱신
import { type MeleeDef, RARITY_COLOR, RARITY_NAME, type RangedDef } from '../../shared/weapons';
import { put } from './dom';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Hud {
  private shownHp = -1;
  private targetHp = 0;
  private maxHp = 1;
  private lastTickText = '';
  private hitTimer = 0;
  private hurtTimer = 0;
  private warnUntil = 0;
  private el = {
    hud: $('hud'),
    season: $('season'),
    pct: $('pct'),
    bossHp: $('boss-hp'),
    bossFill: $('boss-fill'),
    dps: $('dps'),
    online: $('online'),
    mine: $('mine'),
    hpFill: $('hp-fill'),
    hpNum: $('hp-num'),
    cdDash: $('cd-dash'),
    cdGrap: $('cd-grap'),
    xhair: $('xhair'),
    hitmark: $('hitmark'),
    hurtdir: $('hurtdir'),
    warn: $('warn'),
    feed: $('feed'),
    riding: $('riding'),
    dead: $('dead'),
    respawn: $('respawn-sec'),
    paused: $('paused'),
    net: $('net'),
    defeated: $('defeated'),
    slot0: $('slot-0'),
    slot1: $('slot-1'),
    titleHp: $('title-hp-num'),
    shards: $('shards-num'),
    earnPop: $('earn-pop'),
    voxHp: $('vox-hp'),
    voxBreak: $('vox-break'),
  };
  private voxFill = this.el.voxHp.querySelector('i') as HTMLElement;
  private voxText = this.el.voxHp.querySelector('span') as HTMLElement;
  private lastVoxText = '';
  private shownShards = -1;
  private targetShards = 0;

  setShards(total: number) {
    this.targetShards = total;
    if (this.shownShards < 0) {
      this.shownShards = total;
      this.el.shards.textContent = total.toLocaleString();
    }
  }

  /** 파편을 벌면: 숫자 옆에 +N이 떠오르고, 특별 보너스는 알림에도 */
  earn(n: number, why?: string) {
    const d = document.createElement('span');
    d.textContent = `+${n}`;
    if (why) d.className = 'big';
    this.el.earnPop.append(d);
    setTimeout(() => d.remove(), 1400);
    this.targetShards += n;
    if (why) this.feed(`${why} · 파편 +${n}`, 'gold');
  }

  setWeapons(r: RangedDef, rLv: number, m: MeleeDef, mLv: number) {
    const fill = (el: HTMLElement, name: string, lv: number, rarity: number, sub: string) => {
      el.querySelector('b')!.textContent = lv ? `${name} +${lv}` : name;
      el.querySelector('small')!.textContent = `${RARITY_NAME[rarity]} · ${sub}`;
      el.style.setProperty('--rar', RARITY_COLOR[rarity]);
    };
    fill(this.el.slot0, r.name, rLv, r.rarity, r.pellets > 1 ? '산탄' : r.burst ? `${r.burst}점사` : r.pierce ? '관통' : r.splash ? '폭발' : `약점 ×${r.critMul}`);
    fill(this.el.slot1, m.name, mLv, m.rarity, m.quake ? '3타 충격' : '3단 콤보');
  }

  show(on: boolean) {
    this.el.hud.classList.toggle('hidden', !on);
  }

  setGlobal(hp: number, maxHp: number, dps: number, online: number, season: number, defeated: boolean) {
    this.targetHp = hp;
    this.maxHp = maxHp || 1;
    if (this.shownHp < 0) this.shownHp = hp;
    put(this.el.season, 'text', `SEASON ${season}`);
    put(this.el.dps, 'text', Math.round(dps).toLocaleString());
    put(this.el.online, 'text', online.toLocaleString());
    this.el.defeated.classList.toggle('hidden', !defeated);
  }

  setTitleHp(hp: number) {
    this.el.titleHp.textContent = Math.round(hp).toLocaleString();
  }

  setMine(total: number) {
    this.el.mine.textContent = total.toLocaleString();
  }

  /** 보스 체력 숫자: 목표값까지 부드럽게 굴러가요 */
  tick(dt: number) {
    if (this.shownHp >= 0) {
      const diff = this.shownHp - this.targetHp;
      this.shownHp = Math.abs(diff) < 1 ? this.targetHp : this.shownHp - diff * Math.min(1, dt * 5);
      const txt = Math.max(0, Math.round(this.shownHp)).toLocaleString();
      if (txt !== this.lastTickText) {
        this.el.bossHp.textContent = txt;
        this.lastTickText = txt;
      }
      const r = Math.max(0, this.shownHp / this.maxHp);
      put(this.el.bossFill, 'width', `${(r * 100).toFixed(3)}%`);
      put(this.el.pct, 'text', `${(r * 100).toFixed(6)}%`);
    }
    if (this.shownShards >= 0 && this.shownShards !== this.targetShards) {
      const d = this.targetShards - this.shownShards;
      this.shownShards = Math.abs(d) < 1 ? this.targetShards : this.shownShards + d * Math.min(1, dt * 6);
      this.el.shards.textContent = Math.round(this.shownShards).toLocaleString();
    }
    if (this.hitTimer > 0) this.hitTimer -= dt;
    if (this.hurtTimer > 0) {
      this.hurtTimer -= dt;
      this.el.hurtdir.style.opacity = String(Math.max(0, this.hurtTimer / 0.8));
    }
    if (this.warnUntil && performance.now() > this.warnUntil) {
      this.el.warn.classList.remove('on');
      this.warnUntil = 0;
    }
  }

  bump() {
    this.el.bossHp.classList.remove('tick');
    void this.el.bossHp.offsetWidth;
    this.el.bossHp.classList.add('tick');
  }

  setHp(hp: number) {
    this.el.hpFill.style.width = `${Math.max(0, hp)}%`;
    this.el.hpFill.classList.toggle('low', hp <= 30);
    put(this.el.hpNum, 'text', String(Math.max(0, Math.round(hp))));
  }

  setCooldowns(dash: number, grap: number) {
    put(this.el.cdDash.firstElementChild as HTMLElement, 'width', `${((1 - dash) * 100).toFixed(1)}%`);
    put(this.el.cdGrap.firstElementChild as HTMLElement, 'width', `${((1 - grap) * 100).toFixed(1)}%`);
    this.el.cdDash.classList.toggle('ready', dash <= 0);
    this.el.cdGrap.classList.toggle('ready', grap <= 0);
  }

  setSlot(slot: number) {
    this.el.slot0.classList.toggle('on', slot === 0);
    this.el.slot1.classList.toggle('on', slot === 1);
    this.el.xhair.classList.toggle('blade', slot === 1);
  }

  setSpread(px: number) {
    put(this.el.xhair, '--gap', `${(7 + px).toFixed(1)}px`);
  }

  /** 조준한 작은 큐브의 남은 체력 (null = 안 보임) */
  setTarget(frac: number | null, hp: number, weak = false) {
    const el = this.el.voxHp;
    if (frac === null) {
      if (el.classList.contains('on')) el.classList.remove('on');
      return;
    }
    if (!el.classList.contains('on')) el.classList.add('on');
    el.classList.toggle('weak', weak);
    el.classList.toggle('low', frac < 0.25);
    this.voxFill.style.transform = `scaleX(${Math.max(0, Math.min(1, frac)).toFixed(3)})`;
    const txt = `${weak ? '약점 · ' : ''}${Math.ceil(hp).toLocaleString()}`;
    if (txt !== this.lastVoxText) {
      this.lastVoxText = txt;
      this.voxText.textContent = txt;
    }
  }

  /** 내 일격으로 큐브가 떨어져 나감 */
  voxelBreak() {
    const b = this.el.voxBreak;
    b.className = '';
    void b.offsetWidth;
    b.className = 'on';
  }

  hitMarker(crit: boolean) {
    const h = this.el.hitmark;
    h.className = '';
    void h.offsetWidth;
    h.className = crit ? 'on crit' : 'on';
  }

  /** 피격 방향 표시 (화면 기준 각도, 라디안. 0 = 정면) */
  hurt(angle: number | null) {
    if (angle === null) return;
    this.el.hurtdir.style.transform = `rotate(${angle}rad)`;
    this.hurtTimer = 0.8;
  }

  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  /** 패턴 이름을 화면 위쪽에 크게 (kind: danger 붉은색, gold 보상, info 파란색) */
  banner(title: string, sub: string, kind: 'danger' | 'gold' | 'info' = 'danger', ms = 2400) {
    const el = document.getElementById('banner')!;
    el.querySelector('h3')!.textContent = title;
    el.querySelector('p')!.textContent = sub;
    el.className = `on ${kind}`;
    void el.offsetWidth;
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => (el.className = kind), ms);
  }

  private rageOn = false;
  setRage(k: number) {
    const on = k > 0.02;
    if (on === this.rageOn) return;
    this.rageOn = on;
    document.getElementById('boss')!.classList.toggle('rage', on);
    document.querySelector('#boss .name')!.textContent = on ? 'MONOCUBE · 폭주' : 'MONOCUBE';
  }

  warn(text: string, ms = 1500) {
    this.el.warn.textContent = text;
    this.el.warn.classList.add('on');
    this.warnUntil = performance.now() + ms;
  }

  feed(text: string, kind = '') {
    const d = document.createElement('div');
    d.textContent = text;
    if (kind) d.className = kind;
    this.el.feed.prepend(d);
    while (this.el.feed.children.length > 6) this.el.feed.lastElementChild!.remove();
    setTimeout(() => d.remove(), 7000);
  }

  setRiding(on: boolean) {
    this.el.riding.classList.toggle('hidden', !on);
  }

  setDead(on: boolean, sec = 0) {
    this.el.dead.classList.toggle('hidden', !on);
    if (on) this.el.respawn.textContent = String(Math.max(0, Math.ceil(sec)));
  }

  setPaused(on: boolean) {
    this.el.paused.classList.toggle('hidden', !on);
  }

  setNet(text: string | null) {
    this.el.net.classList.toggle('hidden', text === null);
    if (text !== null) this.el.net.textContent = text;
  }
}
