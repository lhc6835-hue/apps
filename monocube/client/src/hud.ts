// 화면 UI 갱신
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
  };

  show(on: boolean) {
    this.el.hud.classList.toggle('hidden', !on);
  }

  setGlobal(hp: number, maxHp: number, dps: number, online: number, season: number, defeated: boolean) {
    this.targetHp = hp;
    this.maxHp = maxHp || 1;
    if (this.shownHp < 0) this.shownHp = hp;
    this.el.season.textContent = `SEASON ${season}`;
    this.el.dps.textContent = Math.round(dps).toLocaleString();
    this.el.online.textContent = online.toLocaleString();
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
      this.el.bossFill.style.width = `${(r * 100).toFixed(4)}%`;
      this.el.pct.textContent = `${(r * 100).toFixed(6)}%`;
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
    this.el.hpNum.textContent = String(Math.max(0, Math.round(hp)));
  }

  setCooldowns(dash: number, grap: number) {
    (this.el.cdDash.firstElementChild as HTMLElement).style.width = `${(1 - dash) * 100}%`;
    (this.el.cdGrap.firstElementChild as HTMLElement).style.width = `${(1 - grap) * 100}%`;
    this.el.cdDash.classList.toggle('ready', dash <= 0);
    this.el.cdGrap.classList.toggle('ready', grap <= 0);
  }

  setSlot(slot: number) {
    this.el.slot0.classList.toggle('on', slot === 0);
    this.el.slot1.classList.toggle('on', slot === 1);
    this.el.xhair.classList.toggle('blade', slot === 1);
  }

  setSpread(px: number) {
    this.el.xhair.style.setProperty('--gap', `${7 + px}px`);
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
