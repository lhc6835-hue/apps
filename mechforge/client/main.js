// MECHFORGE client entry: hash router.
import { renderHome, topbar } from './pages/home.js';
import { renderDetail } from './pages/detail.js';
import { renderBattle } from './pages/battle.js';
import { renderEditor } from './pages/editor.js';
import { h, icon } from './ui.js';
import { gallery, tierOf, TIERS } from './store.js';
import { robotThumbnail } from './robot3d.js';

const root = document.getElementById('app');
let cleanup = [];

function route() {
  for (const f of cleanup) try { f(); } catch (e) { console.error(e); }
  cleanup = [];
  document.querySelectorAll('.modal-wrap').forEach((m) => m.remove());
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  const query = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  document.body.dataset.page = parts[0] || 'home';
  window.scrollTo(0, 0);
  if (!parts.length) return renderHome(root, query);
  if (parts[0] === 'robot') return renderDetail(root, parts[1], cleanup);
  if (parts[0] === 'battle') return renderBattle(root, query, cleanup);
  if (parts[0] === 'edit') return renderEditor(root, parts[1], query, cleanup);
  if (parts[0] === 'ranking') return renderRanking();
  if (parts[0] === 'learn') return renderLearn();
  renderHome(root, query);
}

function renderRanking() {
  const list = gallery().sort((a, b) => b.rating - a.rating);
  root.replaceChildren(topbar(), h('main', { class: 'ranking' },
    h('h1', {}, '강한 로봇 랭킹'),
    h('p', { class: 'muted' }, '로봇마다 레이팅이 따로 매겨져요. 온라인 랭크전이 열리면 여기에 모든 공개 로봇이 올라와요. 지금은 공식 로봇과 내가 올린 로봇만 보여요.'),
    h('div', { class: 'tier-legend' }, ...TIERS.map((t) => h('span', { style: { color: t.color, borderColor: t.color } }, `${t.name} ${t.min ? t.min + '+' : ''}`))),
    h('ol', { class: 'rank-list' }, ...list.map((r, i) => {
      const t = tierOf(r.rating);
      return h('li', { onclick: () => (location.hash = '#/robot/' + encodeURIComponent(r.id)) },
        h('span', { class: 'rank-no' }, String(i + 1)),
        h('img', { src: robotThumbnail(r.parts, r.colors, 120), alt: '' }),
        h('div', { class: 'rank-name' }, h('b', {}, r.name), h('span', {}, r.maker)),
        r.badges?.includes('staff') ? h('span', { class: 'badge staff' }, icon('star', 12), '스태프 선정') : h('span'),
        h('span', { class: 'rank-tier', style: { color: t.color } }, t.name),
        h('b', { class: 'rank-rating' }, String(r.rating)));
    }))));
}

function renderLearn() {
  const course = [
    ['첫 발사', '"매 틱마다"와 "발사"로 허수아비를 맞혀요.'],
    ['조건 붙이기', '"만약"과 "적이 보이는가?"로 보일 때만 쏘아요.'],
    ['거리 재기', '"적 거리"와 비교 블록으로 거리를 유지해요.'],
    ['피하기', '"우선 처리"와 "탄환이 다가오는가?"로 탄을 피해요.'],
    ['상태 머신', '탐색, 추격, 후퇴 세 상태를 오가는 로봇을 만들어요.'],
    ['예측 사격', '움직이는 적의 앞날 위치를 계산해 레일건을 맞혀요.'],
  ];
  root.replaceChildren(topbar(), h('main', { class: 'learn' },
    h('h1', {}, '학습 코스'),
    h('p', { class: 'muted' }, '미션마다 목표 로봇을 이기면 다음 단계가 열려요. 미션 화면은 다음 업데이트에 열려요. 지금은 작업실의 뼈대 로봇으로 연습해 보세요.'),
    h('ol', { class: 'course' }, ...course.map(([t, d], i) => h('li', {}, h('span', { class: 'step' }, String(i + 1)), h('div', {}, h('b', {}, t), h('p', {}, d)), h('span', { class: 'soon' }, '준비 중'))))));
}

window.addEventListener('hashchange', route);
route();
