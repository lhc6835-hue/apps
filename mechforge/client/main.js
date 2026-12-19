// MECHFORGE client entry: hash router plus the ranking page.
import { renderHome, topbar } from './pages/home.js';
import { renderDetail } from './pages/detail.js';
import { renderBattle, renderMatch } from './pages/battle.js';
import { renderEditor } from './pages/editor.js';
import { renderAdmin } from './pages/admin.js';
import { renderLearn } from './pages/learn.js';
import { renderTournaments, renderTournament } from './pages/tournaments.js';
import { renderShop } from './pages/shop.js';
import { renderLive, renderLiveRoom } from './pages/live.js';
import { h, icon } from './ui.js';
import { tierOf, TIERS, localOfficial } from './store.js';
import { api, auth, ensureSession } from './api.js';
import { robotThumbnail } from './robot3d.js';
import { badgeEl } from './components.js';
import { music, sfx } from './audio.js';

const root = document.getElementById('app');
let cleanup = [];

function route() {
  cleanup.dead = true;
  for (const f of cleanup) try { f(); } catch (e) { console.error(e); }
  cleanup = [];
  document.querySelectorAll('.modal-wrap').forEach((m) => m.remove());
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  const query = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  document.body.dataset.page = parts[0] || 'home';
  const inBattle = parts[0] === 'battle' || parts[0] === 'match' || (parts[0] === 'live' && parts[1]);
  document.body.dataset.page = parts[0] === 'live' && parts[1] ? 'battle' : parts[0] || 'home';
  music(inBattle ? 'battle' : 'workshop');
  window.scrollTo(0, 0);
  const done = (p) => p?.catch?.((e) => console.error(e));
  if (!parts.length) return renderHome(root, query);
  if (parts[0] === 'robot') return done(renderDetail(root, parts[1], cleanup));
  if (parts[0] === 'battle') return done(renderBattle(root, query, cleanup));
  if (parts[0] === 'match') return done(renderMatch(root, parts[1], cleanup));
  if (parts[0] === 'edit') return renderEditor(root, parts[1], query, cleanup);
  if (parts[0] === 'ranking') return done(renderRanking(cleanup));
  if (parts[0] === 'learn') return renderLearn(root, parts[1], query, cleanup);
  if (parts[0] === 'admin') return done(renderAdmin(root, query, cleanup));
  if (parts[0] === 'tournaments') return done(renderTournaments(root, cleanup));
  if (parts[0] === 'tournament') return done(renderTournament(root, parts[1], cleanup));
  if (parts[0] === 'shop') return done(renderShop(root, cleanup));
  if (parts[0] === 'live' && parts[1]) return renderLiveRoom(root, parts[1], cleanup);
  if (parts[0] === 'live') return done(renderLive(root, cleanup));
  renderHome(root, query);
}

async function renderRanking(cl) {
  const list = h('ol', { class: 'rank-list loading' });
  const rising = h('div', { class: 'rising' });
  root.replaceChildren(topbar(), h('main', { class: 'ranking' },
    h('h1', {}, '강한 로봇 랭킹'),
    h('p', { class: 'muted' }, '로봇마다 레이팅이 따로 매겨져요. 랭크전 배치 경기 5판을 마친 로봇부터 여기에 올라와요. 공식 로봇은 기준점 역할이라 레이팅이 천천히 움직여요.'),
    h('div', { class: 'tier-legend' }, ...TIERS.map((t) => h('span', { style: { color: t.color, borderColor: t.color } }, `${t.name} ${t.min ? t.min + '+' : ''}`))),
    h('div', { class: 'rank-cols' }, list, rising)));
  let d;
  try { d = await api('/ranking'); } catch { d = { robots: localOfficial().sort((a, b) => b.rating - a.rating), rising: [], offline: true }; }
  if (cl.dead) return;
  list.classList.remove('loading');
  list.replaceChildren(...d.robots.map((r, i) => {
    const t = tierOf(r.rating);
    return h('li', { class: (r.mine ? 'mine ' : '') + (i < 3 ? 'top' + (i + 1) : ''), onclick: () => (location.hash = '#/robot/' + encodeURIComponent(r.id)) },
      h('span', { class: 'rank-no' }, String(i + 1)),
      h('img', { src: robotThumbnail(r.parts, r.colors, 120), alt: '' }),
      h('div', { class: 'rank-name' }, h('b', {}, r.name), h('span', {}, r.official ? '공식' : r.maker)),
      h('span', { class: 'rank-badges' }, ...(r.badges || []).slice(0, 2).map((b) => badgeEl(b, true))),
      h('span', { class: 'rank-wl muted' }, r.official ? '' : `${r.wins}승 ${r.losses}패`),
      h('span', { class: 'rank-tier', style: { color: t.color } }, t.name),
      h('b', { class: 'rank-rating' }, String(r.rating)));
  }));
  if (!d.robots.length) list.append(h('li', { class: 'empty' }, '아직 배치 경기를 마친 로봇이 없어요.'));
  rising.replaceChildren(...[
    h('h3', {}, icon('trophy', 16), '이번 주 급상승'),
    d.offline ? h('p', { class: 'muted small' }, '서버에 연결하지 못했어요.') : null,
    !d.offline && !d.rising.length ? h('p', { class: 'muted small' }, '이번 주 랭크전 기록이 아직 없어요.') : null,
    ...d.rising.map((r) => h('a', { class: 'rise', href: '#/robot/' + encodeURIComponent(r.id) },
      h('img', { src: robotThumbnail(r.parts, r.colors, 96), alt: '' }),
      h('div', {}, h('b', {}, r.name), h('span', { class: 'muted' }, r.maker)),
      h('span', { class: 'delta up' }, '+' + r.gain)))].filter(Boolean));
}

window.addEventListener('hashchange', route);
// the account may have changed on the server (developer rights, nickname): refresh once
{
  const before = JSON.stringify(auth.me || {});
  ensureSession().then(() => { if (JSON.stringify(auth.me || {}) !== before && !cleanup.dead) { const top = document.querySelector('.topbar'); if (top) top.replaceWith(topbar()); } }).catch(() => {});
}
// a friend's invite link: /?room=CODE
{
  const inv = new URLSearchParams(location.search).get('room');
  if (inv && /^[A-Za-z0-9]{6,12}$/.test(inv)) { history.replaceState(null, '', location.pathname + '#/live/' + inv); }
}
// a soft click for buttons and links that act like buttons
document.addEventListener('click', (e) => { if (e.target.closest?.('.btn, .tab, .chip, .card-cta, .mission-card, .new-btn, .hw-opt, .vis-opt')) sfx('click', { vol: 0.5, gap: 0.03 }); }, true);
route();
