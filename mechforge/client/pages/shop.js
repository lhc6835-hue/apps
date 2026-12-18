// Shop: one stock for everyone, refreshed every 12 hours. Each item has a
// limited quantity and each player can buy one of it.
import { h, icon, toast } from '../ui.js';
import { topbar } from '../components.js';
import { api, ensureSession } from '../api.js';
import { robotThumbnail } from '../robot3d.js';
import { PARTS, GRADES, SLOT_NAMES, DEFAULT_PARTS, isStarter, partItemId } from '../../shared/parts.js';
import { ITEMS, GRADE_ODDS, REWARDS } from '../../shared/shop.js';
import { LOOKS, LOOK_CATS, lookItemId } from '../../shared/looks.js';
import { partBlockLabels } from '../blocks.js';
import { wallet, applyWallet, onWallet, refreshWallet } from '../wallet.js';
import { sfx } from '../audio.js';
import { ask } from '../widgets.js';

// each card shows the part on a plain robot painted in the grade's colour
const SHOW_MAIN = ['#7d8896', '#4f9e72', '#4f82c4', '#8a66cc', '#c9973a'];
const showColors = (g) => ({ main: SHOW_MAIN[g], sub: '#232a36', glow: GRADES[g].color });
const thumbOf = (it) => it.type === 'look'
  ? robotThumbnail(DEFAULT_PARTS, { ...showColors(it.grade), [it.look]: it.lookId }, 220, it.look === 'back' ? 2.5 : 0.35)
  : robotThumbnail({ ...DEFAULT_PARTS, [it.slot]: it.part }, showColors(it.grade), 220);
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function statLine(slot, p) {
  if (slot === 'chassis') return `HP ${p.hp} · 무게 한도 ${p.cap}`;
  if (slot === 'weapon') return `피해 ${p.dmg}${p.pellets > 1 ? '×' + p.pellets : ''} · 재장전 ${(p.cd / 20).toFixed(2)}초 · 열 ${p.heat} · 무게 ${p.w}`;
  if (slot === 'cpu') return `계산량 ${p.cycles} · 무게 ${p.w}`;
  if (slot === 'sensor') return `시야 ${p.fov}° · 거리 ${p.range} · 무게 ${p.w}`;
  if (slot === 'mobility') return `속도 ${p.speed} · 회전 ${p.turn ?? '-'} · 무게 ${p.w}`;
  return `에너지 ${p.energy ?? '-'} · 무게 ${p.w}`;
}

export function gradeChip(g, extra = '') {
  return h('span', { class: 'grade-chip ' + extra, style: { '--g': GRADES[g].color } }, GRADES[g].name);
}

export async function renderShop(root, cl) {
  const timer = h('b', { class: 'shop-timer' }, '--:--:--');
  const grid = h('div', { class: 'shop-grid loading' });
  const credits = h('b', {}, '…');
  const daily = h('div', { class: 'daily' });
  const coll = h('div', { class: 'collection' });
  let filter = 'all';
  const filterRow = h('div', { class: 'shop-filter' }, ...[['all', '전체'], ['part', '부품'], ['look', '꾸미기']].map(([k, label]) => h('button', { class: 'chip' + (k === filter ? ' on' : ''), 'data-k': k, onclick: () => {
    filter = k; filterRow.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); drawGrid();
  } }, label)));
  root.replaceChildren(topbar(), h('main', { class: 'shop' },
    h('div', { class: 'shop-head' },
      h('div', {},
        h('h1', {}, '상점'),
        h('p', { class: 'muted' }, '부품과 꾸미기 아이템을 팔아요. 재고는 모든 정비사가 함께 써요. 수량이 정해져 있어서 먼저 산 사람이 가져가고, 한 사람은 같은 물건을 하나만 살 수 있어요. 등급이 높을수록 재고로 들어올 확률이 낮아요.')),
      h('div', { class: 'shop-wallet' },
        h('div', { class: 'sw-credits' }, icon('coin', 22), credits, h('span', { class: 'muted small' }, '크레딧')),
        h('div', { class: 'sw-timer' }, h('span', { class: 'muted small' }, '다음 재고까지'), timer))),
    h('div', { class: 'odds' }, h('span', { class: 'muted small' }, '재고 등급 확률'), ...GRADES.map((g, i) => h('span', { class: 'odd', style: { '--g': g.color } }, h('i', {}), g.name, h('b', {}, GRADE_ODDS[i] + '%'))),
      h('span', { class: 'muted small odds-note' }, '부품 6칸, 꾸미기 6칸이 오전·오후 12시(한국 시간)마다 새로 들어와요. 부품에는 일반 등급이 없어요.')),
    filterRow,
    grid,
    h('div', { class: 'shop-lower' },
      h('section', { class: 'earn' }, h('h3', {}, icon('coin', 16), '크레딧 얻는 법'), daily),
      h('section', { class: 'coll-wrap' }, h('h3', {}, icon('wrench', 16), '내 도감'), coll))));

  let data = null, offset = 0, busy = false;
  const syncCredits = () => { credits.textContent = wallet.credits == null ? '…' : wallet.credits.toLocaleString(); };
  const offW = onWallet(() => { syncCredits(); drawGrid(); drawDaily(); drawColl(); });
  cl.push(offW);
  syncCredits();

  async function load() {
    try { await ensureSession(); } catch { /* shop still loads read-only */ }
    try { data = await api('/shop'); } catch (e) { grid.classList.remove('loading'); grid.replaceChildren(h('p', { class: 'net-note' }, e.message)); return; }
    if (cl.dead) return;
    offset = data.serverNow - Date.now();
    if (data.wallet) applyWallet(data.wallet); else drawGrid();
    grid.classList.remove('loading');
  }

  function drawGrid() {
    if (!data) return;
    const list = data.stock.filter((it) => filter === 'all' || (it.type || 'part') === filter);
    if (!list.length) { grid.replaceChildren(h('p', { class: 'muted shop-empty' }, filter === 'look' ? '이번 재고에는 꾸미기 아이템이 없어요.' : '이번 재고에는 부품이 없어요.')); return; }
    const head = (label, n) => h('h3', { class: 'shelf-head' }, label, h('span', { class: 'muted small' }, `${n}칸`));
    const parts = list.filter((it) => it.type !== 'look'), looks = list.filter((it) => it.type === 'look');
    grid.replaceChildren(
      ...(parts.length ? [head('부품', parts.length), ...parts.map((it) => card(it, PARTS[it.slot][it.part]))] : []),
      ...(looks.length ? [head('꾸미기', looks.length), ...looks.map((it) => card(it, null))] : []));
  }

  function card(it, p) {
      const owned = wallet.owned.has(it.id) || it.owned;
      const soldOut = it.left <= 0;
      const short = wallet.credits != null && wallet.credits < it.price;
      const blocks = p ? partBlockLabels(it.slot, it.part) : [];
      let label = `${it.price.toLocaleString()}`, cls = 'btn primary buy', dis = false;
      if (owned) { label = '보유 중'; cls = 'btn buy done'; dis = true; } else if (it.bought) { label = '구매함'; cls = 'btn buy done'; dis = true; } else if (soldOut) { label = '품절'; cls = 'btn buy'; dis = true; } else if (short) { cls = 'btn buy short'; }
      return h('article', { class: 'shop-card' + (soldOut && !owned ? ' sold' : '') + (owned ? ' owned' : ''), style: { '--g': GRADES[it.grade].color } },
        h('div', { class: 'sc-img' }, h('img', { src: thumbOf(it), alt: '', loading: 'lazy' }), gradeChip(it.grade), h('span', { class: 'sc-cat' + (p ? '' : ' look') }, p ? SLOT_NAMES[it.slot] : LOOK_CATS[it.look])),
        h('div', { class: 'sc-body' },
          h('h3', {}, it.name),
          h('p', { class: 'sc-desc' }, it.desc),
          h('p', { class: 'sc-stat' }, p ? statLine(it.slot, p) : '꾸미기 · 전투 능력에는 영향 없음'),
          blocks.length ? h('div', { class: 'sc-blocks' }, h('span', { class: 'muted small' }, '새 블록'), ...blocks.slice(0, 4).map((b) => h('span', { class: 'blk' }, b)), blocks.length > 4 ? h('span', { class: 'muted small' }, `외 ${blocks.length - 4}개`) : null) : null,
          h('div', { class: 'sc-stock' }, h('div', { class: 'bar' }, h('i', { style: { width: (it.left / it.qty) * 100 + '%' } })), h('span', {}, soldOut ? '품절' : `남은 수량 ${it.left} / ${it.qty}`))),
        h('button', { class: cls, disabled: dis, onclick: () => buy(it) }, !dis ? icon('coin', 15) : owned || it.bought ? icon('check', 15) : null, label));
  }

  async function buy(it) {
    if (busy) return;
    if (wallet.credits != null && wallet.credits < it.price) { toast(`크레딧이 ${it.price - wallet.credits} 모자라요. 랭크전이나 미션으로 모을 수 있어요.`, 'bad'); return; }
    busy = true;
    const yes = await ask(`${it.name} (${GRADES[it.grade].name})을(를) ${it.price.toLocaleString()} 크레딧에 살까요? 남은 크레딧은 ${((wallet.credits ?? 0) - it.price).toLocaleString()}이 돼요.`, { title: '구매', ok: `${it.price.toLocaleString()} 크레딧에 사기` });
    if (!yes) { busy = false; return; }
    try {
      const d = await api('/shop/buy', { method: 'POST', body: { item: it.id, window: data.window } });
      data = d; offset = d.serverNow - Date.now();
      applyWallet(d.wallet);
      sfx('coin');
      toast(it.type === 'look' ? `${it.name}을(를) 샀어요! 에디터의 하드웨어 → 꾸미기에서 달 수 있어요.` : `${it.name}을(를) 샀어요! 하드웨어에서 장착할 수 있어요.`, 'good');
    } catch (e) {
      toast(e.message, 'bad');
      load();
    } finally { busy = false; }
  }

  function drawDaily() {
    const d = wallet.daily, r = wallet.rewards || REWARDS;
    const row = (done, title, sub, n) => h('div', { class: 'earn-row' + (done ? ' done' : '') }, h('span', { class: 'er-check' }, done ? icon('check', 13) : null), h('div', {}, h('b', {}, title), h('span', { class: 'muted small' }, sub)), h('span', { class: 'er-n' }, n));
    daily.replaceChildren(
      row(d?.attendance, '오늘의 출석', '하루 한 번, 들어오기만 하면 돼요.', `+${r.attendance}`),
      row(d?.firstWin, '오늘의 첫 승', '랭크전에서 그날 처음 이기면 보너스.', `+${r.firstWin}`),
      row(d && d.ranked >= d.rankedCap, '랭크전', `승 ${r.ranked.win} · 무 ${r.ranked.draw} · 패 ${r.ranked.loss}. 하루 ${r.rankedDailyCap}까지 (오늘 ${d?.ranked ?? 0})`, `~${r.rankedDailyCap}`),
      row(false, '학습 미션', `처음 깨면 ${r.missionClear}, 새 별 하나마다 ${r.missionStar}`, `+${r.missionClear}`),
      row(false, '대회', `1위 ${r.tournament[0]} · 2위 ${r.tournament[1]} · 3위 ${r.tournament[2]} · 참가 ${r.tournamentEntry}`, `~${r.tournament[0]}`));
  }

  function drawColl() {
    const lookRows = Object.keys(LOOKS).map((cat) => {
      const list = Object.entries(LOOKS[cat]);
      const have = list.filter(([id]) => wallet.owned.has(lookItemId(cat, id))).length;
      return h('div', { class: 'coll-slot' },
        h('div', { class: 'cs-head' }, h('b', {}, LOOK_CATS[cat]), h('span', { class: 'muted small' }, `${have} / ${list.length}`)),
        h('div', { class: 'cs-items' }, ...list.map(([id, l]) => {
          const own = wallet.owned.has(lookItemId(cat, id));
          return h('span', { class: 'cs-item' + (own ? ' own' : ''), style: { '--g': GRADES[l.grade].color }, title: `${GRADES[l.grade].name} · ${l.desc}` }, own ? null : icon('lock', 11), l.name);
        })));
    });
    coll.replaceChildren(...Object.keys(PARTS).map((slot) => {
      const list = Object.entries(PARTS[slot]).filter(([id]) => !isStarter(slot, id));
      const have = list.filter(([id]) => wallet.owned.has(partItemId(slot, id))).length;
      return h('div', { class: 'coll-slot' },
        h('div', { class: 'cs-head' }, h('b', {}, SLOT_NAMES[slot]), h('span', { class: 'muted small' }, `${have} / ${list.length}`)),
        h('div', { class: 'cs-items' }, ...list.map(([id, p]) => {
          const own = wallet.owned.has(partItemId(slot, id));
          return h('span', { class: 'cs-item' + (own ? ' own' : ''), style: { '--g': GRADES[p.grade].color }, title: `${GRADES[p.grade].name} · ${p.desc}` }, own ? null : icon('lock', 11), p.name);
        })));
    }), ...lookRows);
  }

  // countdown, and refresh the shared stock now and then (others buy too)
  let lastPoll = Date.now();
  const tick = () => {
    if (cl.dead) return;
    if (data) {
      const left = data.endsAt - (Date.now() + offset);
      timer.textContent = clock(left);
      if (left <= 0 && Date.now() - lastPoll > 3000) { lastPoll = Date.now(); load(); }
      else if (Date.now() - lastPoll > 20000 && !document.hidden) { lastPoll = Date.now(); load(); }
    }
  };
  const iv = setInterval(tick, 1000);
  cl.push(() => clearInterval(iv));
  drawDaily(); drawColl();
  await load();
  tick();
  if (!wallet.loaded) refreshWallet();
}

export { ITEMS };
