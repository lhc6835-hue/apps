// Home: robots people published (from the server) and my workshop.
import { h, icon, toast } from '../ui.js';
import { myRobots, newRobot, deleteRobot, publishRobot, unpublishRobot, hasUnpublished, localOfficial, saveRobot } from '../store.js';
import { api, ensureSession } from '../api.js';
import { robotThumbnail } from '../robot3d.js';
import { TEMPLATES } from '../../shared/bots.js';
import { countBlocks } from '../../shared/compile.js';
import { robotCard, topbar, ratingChip } from '../components.js';
import { lessons } from '../store.js';
import { MISSIONS } from '../../shared/missions.js';
import { ask } from '../widgets.js';

function learnCta() {
  const done = lessons();
  const n = MISSIONS.filter((m) => done[m.id]?.cleared).length;
  const next = MISSIONS.find((m) => !done[m.id]?.cleared);
  if (!n) return h('a', { class: 'btn primary', href: '#/learn/m1' }, icon('play', 14), '처음이라면: 첫 미션 해 보기 (5분)');
  return h('a', { class: 'btn', href: next ? '#/learn' : '#/learn' }, icon('play', 14), next ? `학습 코스 이어 하기 · ${n}/${MISSIONS.length}` : `학습 코스 완료 · ★ ${MISSIONS.reduce((a, m) => a + (done[m.id]?.stars || 0), 0)}`);
}

export { topbar };

const TABS = [
  { id: 'staff', label: '스태프 선정' }, { id: 'popular', label: '인기' }, { id: 'top', label: '강한 로봇' },
  { id: 'new', label: '최신' }, { id: 'official', label: '공식 연습 상대' },
];
const TAGS = ['돌격형', '회피형', '저격형', '방어형', '상태 머신', '실험작'];

export function renderHome(root, query) {
  let tab = query.get('tab') || 'staff', tag = '', q = '', seq = 0;
  const grid = h('div', { class: 'card-grid' });
  const tabsEl = h('div', { class: 'tabs' }), tagsEl = h('div', { class: 'chips' });
  const statsEl = h('div', { class: 'hero-stats' });
  const note = h('div', { class: 'net-note hidden' });
  let timer = null;

  async function load() {
    const my = ++seq;
    tabsEl.replaceChildren(...TABS.map((t) => h('button', { class: 'tab' + (t.id === tab ? ' on' : ''), onclick: () => { tab = t.id; history.replaceState(null, '', '#/?tab=' + tab); load(); } }, t.label)));
    tagsEl.replaceChildren(...TAGS.map((t) => h('button', { class: 'chip' + (t === tag ? ' on' : ''), onclick: () => { tag = tag === t ? '' : t; load(); } }, t)));
    grid.classList.add('loading');
    let list, stats;
    try {
      const d = await api(`/gallery?tab=${tab}&tag=${encodeURIComponent(tag)}&q=${encodeURIComponent(q)}`);
      list = d.robots; stats = d.stats; note.classList.add('hidden');
    } catch (e) {
      list = localOfficial().filter((r) => (tab === 'staff' ? r.badges.includes('staff') : true));
      note.textContent = '서버에 연결하지 못해서 공식 로봇만 보여 드려요.'; note.classList.remove('hidden');
    }
    if (my !== seq) return;
    grid.classList.remove('loading');
    grid.replaceChildren(...(list.length ? list.map(robotCard) : [h('div', { class: 'empty' }, emptyText(tab, tag, q))]));
    if (stats) statsEl.replaceChildren(stat('공개 로봇', stats.robots), stat('만든 사람', stats.makers), stat('치른 랭크전', stats.matches));
  }

  const search = h('input', { class: 'search', placeholder: '로봇 이름, 만든 사람 검색', oninput: (e) => { q = e.target.value.trim(); clearTimeout(timer); timer = setTimeout(load, 250); } });
  const work = h('aside', { class: 'workshop' });

  root.replaceChildren(
    topbar(),
    h('main', { class: 'home' },
      h('section', { class: 'hero' },
        h('div', { class: 'hero-text' },
          h('h1', {}, '로봇의 두뇌를 ', h('em', {}, '블록'), '으로 만들고,', h('br'), '다른 사람의 로봇과 붙어 보세요.'),
          h('p', {}, '조종은 하지 않아요. 내가 짠 알고리즘이 전투를 치러요. 로봇을 누르면 바로 도전할 수 있어요.'),
          h('div', { class: 'hero-cta' }, learnCta())),
        statsEl),
      note,
      h('div', { class: 'home-cols' },
        h('section', { class: 'gallery' }, h('div', { class: 'gallery-head' }, h('h2', {}, '로봇 갤러리'), tabsEl, search), tagsEl, grid),
        work)));
  load();
  drawWorkshop(work);
}

function emptyText(tab, tag, q) {
  if (q || tag) return '조건에 맞는 로봇이 없어요.';
  if (tab === 'staff') return '아직 스태프 선정 로봇이 없어요.';
  if (tab === 'new') return '아직 올라온 로봇이 없어요. 첫 로봇을 올려 보세요.';
  return '로봇이 없어요.';
}
function stat(label, n) { return h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label)); }

async function drawWorkshop(el) {
  const draw = (server = new Map()) => {
    const mine = myRobots();
    el.replaceChildren(
      h('h2', {}, '내 작업실'),
      h('div', { class: 'new-grid' },
        ...TEMPLATES.map((t) => h('button', { class: 'new-btn' + (t.id === 'blank' ? ' primary' : ''), onclick: () => { const r = newRobot(t.id); location.hash = '#/edit/' + r.id; } },
          t.id === 'blank' ? icon('plus', 20) : h('img', { src: robotThumbnail(t.parts, null, 120), alt: '' }),
          h('b', {}, t.id === 'blank' ? '새 로봇' : t.name.replace(' 템플릿', '')),
          h('span', {}, t.id === 'blank' ? '빈 작업대에서 시작' : '템플릿에서 시작')))),
      h('h3', { class: 'sub' }, `내 로봇 ${mine.length}`),
      mine.length ? h('ul', { class: 'my-list' }, ...mine.map((r) => myItem(r, server.get(r.id), () => drawWorkshop(el)))) : h('p', { class: 'muted' }, '아직 만든 로봇이 없어요. 위에서 하나 골라 시작해 보세요.'));
  };
  draw();
  try {
    await ensureSession();
    const d = await api('/me/robots');
    const map = new Map(d.robots.map((r) => [r.id, r]));
    // keep local flags in step with the server
    for (const r of myRobots()) {
      if (r.published && !map.has(r.id)) { r.published = false; saveRobot(r, false); }
      if (map.has(r.id)) { r.server = map.get(r.id); if (!r.published) { r.published = true; r.publishedAt = r.updatedAt; } saveRobot(r, false); }
    }
    draw(map);
  } catch { /* offline: local list only */ }
}

function myItem(r, srv, refresh) {
  const status = !r.published ? '초안' : hasUnpublished(r) ? '고친 내용 미반영' : '공개 중';
  return h('li', { class: 'my-item' },
    h('img', { src: robotThumbnail(r.parts, r.colors, 120), alt: '' }),
    h('div', { class: 'my-info' },
      h('b', {}, r.name),
      h('span', {}, h('span', { class: r.published ? (hasUnpublished(r) ? 'stale' : 'pub') : '' }, status), ` · 블록 ${countBlocks(r.program)}`),
      srv ? h('span', { class: 'my-rating' }, ratingChip(srv), srv.games ? ` ${srv.wins}승 ${srv.losses}패` : ' 랭크전 전') : null),
    h('div', { class: 'my-actions' },
      h('a', { class: 'icon-btn', href: '#/edit/' + r.id, title: '편집' }, icon('edit', 16)),
      h('a', { class: 'icon-btn', href: '#/robot/' + r.id, title: '상세·랭크전' }, icon('trophy', 16)),
      h('button', { class: 'icon-btn', title: r.published ? (hasUnpublished(r) ? '고친 내용 올리기' : '공개 취소') : '갤러리에 올리기', onclick: async () => {
        try {
          if (r.published && !hasUnpublished(r)) { if (!(await ask('갤러리에서 내릴까요? 레이팅과 전적도 사라져요.', { title: '갤러리에서 내리기', ok: '내리기', danger: true }))) return; await unpublishRobot(r); toast('공개를 취소했어요.'); }
          else { await publishRobot(r); toast('갤러리에 올렸어요.'); }
          refresh();
        } catch (e) { toast(e.message, 'bad'); }
      } }, icon('upload', 16)),
      h('button', { class: 'icon-btn danger', title: '삭제', onclick: async () => {
        if (!(await ask(`"${r.name}"을(를) 삭제할까요?${r.published ? ' 갤러리에서도 내려가요.' : ''}`, { title: '로봇 삭제', ok: '삭제', danger: true }))) return;
        try { if (r.published) await unpublishRobot(r); } catch { /* ignore */ }
        deleteRobot(r.id); refresh();
      } }, icon('trash', 16))));
}
