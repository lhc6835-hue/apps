// 상점: 무기 뽑기(확률 공개, 천장 표시), 내 무기 장착, 계정 코드.
// 뽑기 결과는 서버가 정해요. 화면은 큐브 상자가 열리는 연출만 해요.
import { type Profile, account } from './account';
import { sfx } from './audio';
import {
  EARN,
  GACHA,
  MELEE,
  type MeleeDef,
  type Pool,
  RANGED,
  RARITY_COLOR,
  RARITY_NAME,
  RARITY_RATE,
  type RangedDef,
  type WeaponDef,
  type GachaResult,
  levelMul,
  poolWeapons,
  weaponById,
} from '../../shared/weapons';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function stats(w: WeaponDef, lv: number): string {
  const k = levelMul(lv);
  if (w.pool === 'ranged') {
    const r = w as RangedDef;
    const per = r.pellets > 1 ? `${Math.round(r.dmg * k)}×${r.pellets}` : `${Math.round(r.dmg * k)}`;
    const rate = ((r.burst ?? 1) / r.interval).toFixed(1);
    return `피해 ${per} · 초당 ${rate}발 · 사거리 ${r.range}m · 약점 ×${r.critMul}`;
  }
  const m = w as MeleeDef;
  return `피해 ${m.dmg.map((d) => Math.round(d * k)).join(' / ')} · 간격 ${m.interval}s · 사거리 ${m.range}m`;
}

export class Shop {
  open = false;
  private tab = 'gacha';
  private busy = false;
  private season = 1;
  /** 장착이 바뀌면 (게임 중이면 경기장에 알려요) */
  onEquip: (() => void) | null = null;
  onClose: (() => void) | null = null;

  constructor() {
    for (const b of document.querySelectorAll<HTMLButtonElement>('#shop nav button')) {
      b.onclick = () => {
        sfx.play('ui_click', { vol: 0.5 });
        this.show(b.dataset.tab!);
      };
    }
    $('shop-close').onclick = () => this.close();
    $('shop').addEventListener('pointerdown', (e) => {
      if (e.target === $('shop')) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') this.close();
    });
    account.onChange((p) => this.render(p));
  }

  setSeason(s: number) {
    this.season = s;
  }

  toggle() {
    if (this.open) this.close();
    else this.show();
  }

  show(tab = this.tab) {
    this.open = true;
    this.tab = tab;
    $('shop').classList.remove('hidden');
    for (const b of document.querySelectorAll<HTMLButtonElement>('#shop nav button')) b.classList.toggle('on', b.dataset.tab === tab);
    for (const t of ['gacha', 'inv', 'acct']) $(`tab-${t}`).classList.toggle('hidden', t !== tab);
    this.msg('');
    if (account.profile) this.render(account.profile);
    void account.refresh().catch(() => {});
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('shop').classList.add('hidden');
    this.onClose?.();
  }

  private msg(t: string, bad = false) {
    const m = $('shop-msg');
    m.textContent = t;
    m.classList.toggle('bad', bad);
  }

  private render(p: Profile) {
    $('shop-shards').textContent = p.shards.toLocaleString();
    if (!this.open) return;
    if (this.tab === 'gacha') this.renderGacha(p);
    else if (this.tab === 'inv') this.renderInv(p);
    else this.renderAcct(p);
  }

  // ─────────────────────────────────────────── 뽑기
  private renderGacha(p: Profile) {
    const box = (pool: Pool, title: string, sub: string) => {
      const left = GACHA.pity - p.pity[pool];
      const list = poolWeapons(pool, this.season);
      const odds = [0, 1, 2, 3]
        .map((r) => {
          const ws = list.filter((w) => w.rarity === r);
          if (!ws.length) return '';
          const each = ((RARITY_RATE[r] / ws.length) * 100).toFixed(r >= 2 ? 3 : 2);
          return `<tr><td style="color:${RARITY_COLOR[r]}">${RARITY_NAME[r]} ${(RARITY_RATE[r] * 100).toFixed(1)}%</td><td>${ws
            .map((w) => `${esc(w.name)} <small>${each}%</small>`)
            .join('<br>')}</td></tr>`;
        })
        .join('');
      return `
        <div class="gbox" data-pool="${pool}">
          <div class="gcube"><i></i><i></i><i></i><i></i><i></i><i></i></div>
          <h3>${title}</h3>
          <p class="gsub">${sub}</p>
          <p class="pity">전설까지 최대 <b>${left}</b>회</p>
          <div class="gbtns">
            <button data-n="1" ${p.shards < GACHA.cost1 ? 'disabled' : ''}>1회<span><i class="gem"></i>${GACHA.cost1}</span></button>
            <button data-n="10" class="ten" ${p.shards < GACHA.cost10 ? 'disabled' : ''}>10회<span><i class="gem"></i>${GACHA.cost10}</span><em>희귀 이상 1개 보장</em></button>
          </div>
          <details><summary>확률 보기</summary><table>${odds}</table>
            <p class="note">같은 무기가 또 나오면 강화돼요(최대 +${GACHA.maxLevel}, 단계마다 피해 +${Math.round(GACHA.levelBonus * 100)}%). 최대 강화 뒤에는 파편으로 돌려받아요.</p></details>
        </div>`;
    };
    $('tab-gacha').innerHTML = `
      <div class="gacha-row">
        ${box('ranged', '원거리 무기 뽑기', '멀리서 쏘는 총과 발사기')}
        ${box('melee', '근접 무기 뽑기', '큐브에 올라타서 쓰는 무기')}
      </div>
      <p class="earn-help">파편은 보스에게 피해를 주거나(${EARN.perDamage}마다 1), 큐블릿을 잡거나, 폭주를 버티고 코어를 때리면 모여요.</p>`;
    for (const g of document.querySelectorAll<HTMLElement>('#tab-gacha .gbox')) {
      for (const b of g.querySelectorAll<HTMLButtonElement>('.gbtns button')) {
        b.onclick = () => void this.pull(g.dataset.pool as Pool, Number(b.dataset.n) as 1 | 10);
      }
    }
  }

  private async pull(pool: Pool, n: 1 | 10) {
    if (this.busy) return;
    this.busy = true;
    sfx.uiConfirm();
    this.msg('');
    try {
      const res = await account.gacha(pool, n);
      await reveal(res);
    } catch (e) {
      this.msg(e instanceof Error ? e.message : '뽑기에 실패했어요', true);
    } finally {
      this.busy = false;
      if (account.profile) this.render(account.profile);
    }
  }

  // ─────────────────────────────────────────── 내 무기
  private renderInv(p: Profile) {
    const col = (title: string, list: WeaponDef[], equipped: string) => `
      <div class="inv-col"><h3>${title}</h3>
        ${list
          .map((w) => {
            const lv = p.weapons[w.id];
            const own = lv !== undefined;
            const on = w.id === equipped;
            return `<div class="witem ${own ? '' : 'locked'} ${on ? 'on' : ''}" data-id="${w.id}" style="--rar:${RARITY_COLOR[w.rarity]}">
              <div class="wtop"><b>${esc(w.name)}${own && lv ? ` <span class="lv">+${lv}</span>` : ''}</b><span class="rar">${RARITY_NAME[w.rarity]}</span></div>
              <p>${esc(w.desc)}</p>
              <small>${stats(w, lv ?? 0)}</small>
              ${on ? '<em class="tag">장착 중</em>' : own ? '<button class="eq">장착</button>' : '<em class="tag dim">미보유</em>'}
            </div>`;
          })
          .join('')}
      </div>`;
    $('tab-inv').innerHTML = `<div class="inv-row">${col('원거리', RANGED, p.loadout.ranged)}${col('근접', MELEE, p.loadout.melee)}</div>`;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#tab-inv .eq')) {
      b.onclick = async () => {
        const id = (b.closest('.witem') as HTMLElement).dataset.id!;
        b.disabled = true;
        try {
          await account.equip(id);
          sfx.uiConfirm();
          this.msg(`${weaponById(id)?.name}을(를) 장착했어요`);
          this.onEquip?.();
        } catch (e) {
          this.msg(e instanceof Error ? e.message : '장착하지 못했어요', true);
        }
      };
    }
  }

  // ─────────────────────────────────────────── 계정
  private renderAcct(p: Profile) {
    $('tab-acct').innerHTML = `
      <div class="acct">
        <label>닉네임 <span class="row"><input id="acct-nick" maxlength="12" value="${esc(p.nick)}" /><button id="acct-nick-save">바꾸기</button></span></label>
        <div class="acct-stat"><span>누적 피해 <b>${p.totalDamage.toLocaleString()}</b></span><span>뽑기 <b>${p.pulls}</b>회</span><span>보유 무기 <b>${Object.keys(p.weapons).length}</b>/${RANGED.length + MELEE.length}</span></div>
        <label>계정 코드 <small>다른 기기에서 이 계정을 불러올 때 써요. 다른 사람에게 알려주지 마세요.</small>
          <span class="row"><code id="acct-code" class="blur">${esc(account.prettyCode)}</code><button id="acct-show">보기</button><button id="acct-copy">복사</button></span></label>
        <label>다른 기기의 계정 불러오기 <span class="row"><input id="acct-restore" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" /><button id="acct-restore-go">불러오기</button></span></label>
      </div>`;
    $('acct-nick-save').onclick = async () => {
      try {
        await account.setNick($<HTMLInputElement>('acct-nick').value);
        localStorage.setItem('mc.nick', account.profile!.nick);
        this.msg('닉네임을 바꿨어요. 다음 입장부터 보여요.');
      } catch (e) {
        this.msg(e instanceof Error ? e.message : '실패했어요', true);
      }
    };
    $('acct-show').onclick = () => $('acct-code').classList.toggle('blur');
    $('acct-copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(account.prettyCode);
        this.msg('계정 코드를 복사했어요');
      } catch {
        this.msg('복사하지 못했어요. 직접 적어 두세요.', true);
      }
    };
    $('acct-restore-go').onclick = async () => {
      const code = $<HTMLInputElement>('acct-restore').value;
      if (!confirm('지금 계정 대신 입력한 코드의 계정을 불러올까요? 지금 계정 코드를 적어 두지 않았다면 다시 돌아올 수 없어요.')) return;
      try {
        await account.restore(code);
        this.msg('계정을 불러왔어요');
        this.onEquip?.();
      } catch (e) {
        this.msg(e instanceof Error ? e.message : '불러오지 못했어요', true);
      }
    };
  }
}

// ─────────────────────────────────────────── 뽑기 연출
// 큐브 상자가 떨리다가 타일이 풀리듯 열리고, 가장 높은 등급의 빛이 새어 나와요.
export function reveal(res: GachaResult[]): Promise<void> {
  const el = $('reveal');
  const cube = el.querySelector('.lootcube') as HTMLElement;
  const cards = el.querySelector('.cards') as HTMLElement;
  const best = Math.max(...res.map((r) => r.rarity));
  el.style.setProperty('--glow', RARITY_COLOR[best]);
  el.className = `phase-spin best-${best}`;
  cards.innerHTML = '';
  cube.style.animation = 'none';
  void cube.offsetWidth;
  cube.style.animation = '';
  sfx.play('slam_charge', { vol: 0.5, rate: 1.6, vary: 0 });

  return new Promise((resolve) => {
    let stage = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    const open = () => {
      if (stage > 0) return;
      stage = 1;
      el.className = `phase-open best-${best}`;
      sfx.play(best >= 2 ? 'crit' : 'hit_heavy', { vol: 0.9, rate: best >= 3 ? 0.7 : 1, vary: 0 });
      if (best >= 3) sfx.play('weak', { vol: 0.8, rate: 0.8, vary: 0, delay: 0.1 });
      cards.innerHTML = res
        .map((r, i) => {
          const w = weaponById(r.id)!;
          const note = r.refund ? `최대 강화 · 파편 +${r.refund}` : r.isNew ? 'NEW' : `강화 +${r.level}`;
          return `<div class="card r${r.rarity}" style="--rar:${RARITY_COLOR[r.rarity]};--i:${i}">
            <div class="card-in"><span class="rar">${RARITY_NAME[r.rarity]}${r.byPity ? ' · 천장' : ''}</span><b>${esc(w.name)}</b><small>${w.pool === 'ranged' ? '원거리' : '근접'}</small><em>${note}</em></div></div>`;
        })
        .join('');
      res.forEach((r, i) => later(380 + i * 120, () => sfx.play('ui_click', { vol: 0.4 + r.rarity * 0.15, rate: 1 + r.rarity * 0.15, vary: 0 })));
      later(400 + res.length * 120, () => (stage = 2));
    };
    later(best >= 2 ? 1500 : 1000, open);
    el.onclick = () => {
      if (stage === 0) open();
      else if (stage === 1) {
        // 카드 넘기기 연출 건너뛰기
        cards.classList.add('instant');
        stage = 2;
      } else {
        for (const t of timers) clearTimeout(t);
        cards.classList.remove('instant');
        el.className = 'hidden';
        el.onclick = null;
        resolve();
      }
    };
  });
}
