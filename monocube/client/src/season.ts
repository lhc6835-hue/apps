// 시즌 결과 화면, 실시간 순위, 다음 시즌까지 남은 시간
import { account } from './account';
import { commas } from './dom';

interface Row {
  rank: number;
  nick: string;
  damage: number;
  reward: number;
  killer: boolean;
}
interface SeasonReply {
  season: number;
  players: number;
  rewarded: boolean;
  top: Row[];
  me: { rank: number; damage: number; reward: number; killer: boolean } | null;
  record: { season: number; maxHp: number; startedAt: number; defeatedAt: number | null; killer: string | null } | null;
  current: number;
  state: number;
  nextIn: number;
}

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 초 → "1일 02:03:04" / "02:03:04" */
export function clock(sec: number): string {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const hms = [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
  return d ? `${d}일 ${hms}` : hms;
}

/** 걸린 시간을 사람 말로: "3일 4시간", "2시간 15분", "8분 30초" */
function took(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}일 ${h}시간`;
  if (h) return `${h}시간 ${m}분`;
  return `${m}분 ${sec % 60}초`;
}

export class SeasonBoard {
  /** 다음 시즌까지 남은 시간 (performance.now 기준 도착 시각) */
  private nextAtMs = 0;
  private timer = 0;
  private open: 'result' | 'rank' | null = null;
  private refetch = 0;
  /** 결과를 이미 자동으로 띄운 시즌 */
  private autoShown = 0;
  onClose: (() => void) | null = null;

  constructor() {
    $('board-close').addEventListener('click', () => this.close());
    $('board').addEventListener('click', (e) => {
      if (e.target === $('board')) this.close();
    });
    $('inter-chip').addEventListener('click', () => void this.showResult());
    for (const id of ['rank-btn', 'title-rank']) document.getElementById(id)?.addEventListener('click', () => void this.showRank());
    this.timer = window.setInterval(() => this.tick(), 500);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) this.close();
    });
  }

  get isOpen() {
    return this.open !== null;
  }

  /** 격파 상태와 다음 시즌까지 남은 초를 알려줘요 (서버 이벤트/상태 폴링에서) */
  setIntermission(on: boolean, nextIn = 0) {
    if (on) {
      if (nextIn > 0) this.nextAtMs = performance.now() + nextIn * 1000;
    } else this.nextAtMs = 0;
    $('inter-chip').classList.toggle('hidden', !on);
    document.getElementById('title-inter')?.classList.toggle('hidden', !on);
    this.tick();
  }

  private tick() {
    const left = this.nextAtMs ? (this.nextAtMs - performance.now()) / 1000 : 0;
    const txt = this.nextAtMs ? clock(left) : '--:--:--';
    $('inter-time').textContent = txt;
    const t = document.getElementById('title-inter-time');
    if (t) t.textContent = txt;
    if (this.open === 'result') {
      const c = document.getElementById('res-next');
      if (c) c.textContent = txt;
    }
  }

  close() {
    this.open = null;
    clearTimeout(this.refetch);
    $('board').classList.add('hidden');
    this.onClose?.();
  }

  private async get(season?: number): Promise<SeasonReply | null> {
    try {
      const r = await fetch(`/api/season${season ? `?s=${season}` : ''}`, { headers: account.token ? { 'x-mc-token': account.token } : {} });
      if (!r.ok) return null;
      return (await r.json()) as SeasonReply;
    } catch {
      return null;
    }
  }

  /** 격파되면 한 시즌에 한 번 자동으로 띄워요 */
  async autoResult(season: number) {
    if (this.autoShown === season) return;
    this.autoShown = season;
    await this.showResult();
  }

  async showResult() {
    this.open = 'result';
    $('board').classList.remove('hidden');
    $('board-body').innerHTML = '<p class="board-wait">결과를 불러오는 중…</p>';
    const d = await this.get();
    if (this.open !== 'result') return;
    if (!d) {
      $('board-body').innerHTML = '<p class="board-wait">아직 끝난 시즌이 없어요</p>';
      return;
    }
    if (d.state === 1 && d.nextIn > 0) this.nextAtMs = performance.now() + d.nextIn * 1000;
    const rec = d.record;
    const time = rec && rec.defeatedAt ? took(rec.defeatedAt - rec.startedAt) : '—';
    const me = d.me;
    const myLine = !account.token
      ? '<p class="me-none">계정이 없어서 기록이 없어요</p>'
      : !me || !me.damage
        ? '<p class="me-none">이번 시즌에는 피해 기록이 없어요</p>'
        : `<div class="me-grid">
            <div><span>내 순위</span><b>${commas(me.rank)}<small> / ${commas(d.players)}</small></b></div>
            <div><span>내 피해</span><b>${commas(me.damage)}</b></div>
            <div class="gold"><span>보상</span><b>${d.rewarded ? `+${commas(me.reward)}` : '정산 중…'}<small> 파편</small></b></div>
          </div>${me.killer ? '<p class="me-killer">막타를 친 사람이에요! 보너스 +1,000 파편</p>' : ''}`;
    $('board-body').innerHTML = `
      <div class="res-head">
        <small>SEASON ${d.season}</small>
        <h2>격파</h2>
        <p>${rec?.killer ? `막타 <b>${esc(rec.killer)}</b>` : '모두의 힘으로 쓰러뜨렸어요'}</p>
      </div>
      <div class="res-stats">
        <div><span>걸린 시간</span><b>${time}</b></div>
        <div><span>보스 체력</span><b>${rec ? commas(rec.maxHp) : '—'}</b></div>
        <div><span>참여</span><b>${commas(d.players)}명</b></div>
      </div>
      ${myLine}
      ${this.table(d.top)}
      ${d.state === 1 && d.current === d.season ? `<div class="res-next"><span>다음 시즌까지</span><b id="res-next">${clock(d.nextIn)}</b></div>` : ''}
      <p class="res-note">보상: 1위 3,000 · 2~3위 2,000 · 4~10위 1,200 · 11~50위 600 · 참여 300 · 막타 +1,000 파편</p>`;
    this.tick();
    // 정산 전이면 잠시 뒤 다시 (보상이 들어오면 파편도 새로)
    if (!d.rewarded) {
      this.refetch = window.setTimeout(() => {
        if (this.open === 'result') void this.showResult();
      }, 8000);
    } else void account.refresh().catch(() => {});
  }

  async showRank() {
    this.open = 'rank';
    $('board').classList.remove('hidden');
    $('board-body').innerHTML = '<p class="board-wait">순위를 불러오는 중…</p>';
    const st = await this.get();
    // 지금 진행 중인 시즌 순위
    const cur = st ? st.current : 0;
    const d = cur ? await this.get(cur) : null;
    if (this.open !== 'rank') return;
    if (!d) {
      $('board-body').innerHTML = '<p class="board-wait">순위를 불러오지 못했어요</p>';
      return;
    }
    const me = d.me;
    $('board-body').innerHTML = `
      <div class="res-head"><small>SEASON ${d.season}</small><h2>피해 순위</h2><p>참여 ${commas(d.players)}명 · 시즌이 끝나면 순위대로 보상</p></div>
      ${me && me.damage ? `<div class="me-grid"><div><span>내 순위</span><b>${commas(me.rank)}</b></div><div><span>내 피해</span><b>${commas(me.damage)}</b></div></div>` : '<p class="me-none">아직 이번 시즌 기록이 없어요. 몇 초마다 저장돼요</p>'}
      ${this.table(d.top)}`;
  }

  private table(rows: Row[]): string {
    if (!rows.length) return '<p class="board-wait">아직 기록이 없어요</p>';
    const medal = (r: number) => (r === 1 ? 'r1' : r === 2 ? 'r2' : r === 3 ? 'r3' : '');
    return `<ol class="rank-list">${rows
      .map(
        (r) =>
          `<li class="${medal(r.rank)}"><i>${r.rank}</i><span>${esc(r.nick)}${r.killer ? '<em>막타</em>' : ''}</span><b>${commas(r.damage)}</b>${r.reward ? `<small>+${commas(r.reward)}</small>` : ''}</li>`,
      )
      .join('')}</ol>`;
  }

  dispose() {
    clearInterval(this.timer);
  }
}
