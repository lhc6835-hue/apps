// Developer console: look through robots, hand out badges, hide robots, run test battles.
import { h, icon, modal, toast } from '../ui.js';
import { BADGES, localOfficial } from '../store.js';
import { api, auth, matchCache } from '../api.js';
import { robotThumbnail } from '../robot3d.js';
import { topbar, ratingChip } from '../components.js';
import { PARTS, MAPS } from '../../shared/parts.js';
import { simulate } from '../../shared/sim.js';
import { showBlocks } from './detail.js';

const SORTS = [['new', '최근 수정'], ['top', '레이팅'], ['popular', '인기'], ['badged', '뱃지 받은 로봇'], ['hidden', '숨긴 로봇']];
const VIS = { battle: '대전만', blocks: '블록 공개', remix: '리믹스' };

export async function renderAdmin(root, query, cl) {
  if (!auth.adminKey) return gate(root);
  let stats;
  try { stats = await api('/admin/stats', { admin: true }); } catch (e) {
    if (e.status === 403) { auth.setAdminKey(''); toast('개발자 키가 맞지 않아요.', 'bad'); return gate(root); }
    root.replaceChildren(topbar(), h('main', { class: 'page-msg' }, h('h2', {}, e.message)));
    return;
  }
  if (cl.dead) return;
  let sort = query.get('sort') || 'new', q = '', seq = 0;
  const list = h('div', { class: 'admin-list' });
  const sortsEl = h('div', { class: 'tabs' });
  const search = h('input', { class: 'search', placeholder: '이름이나 만든 사람으로 찾기', oninput: () => { clearTimeout(search.t); search.t = setTimeout(load, 250); } });
  const tile = (label, n) => h('div', { class: 'tile' }, h('b', {}, String(n)), h('span', {}, label));

  root.replaceChildren(topbar(), h('main', { class: 'admin' },
    h('div', { class: 'admin-head' },
      h('div', {}, h('h1', {}, '개발자 콘솔'), h('p', { class: 'muted' }, '로봇을 살펴보고 뱃지를 주거나, 문제가 있는 로봇을 숨길 수 있어요. 스태프 선정 뱃지를 받은 로봇은 갤러리 첫 탭에 올라가요.')),
      h('button', { class: 'btn ghost', onclick: () => { auth.setAdminKey(''); location.hash = '#/'; toast('개발자 콘솔에서 나왔어요.'); } }, '키 지우고 나가기')),
    h('div', { class: 'tiles' },
      tile('플레이어', stats.users), tile('공개 로봇', stats.robots), tile('만든 사람', stats.makers), tile('전체 경기', stats.matches), tile('오늘 경기', stats.today),
      ...Object.entries(BADGES).map(([k, b]) => h('div', { class: 'tile', style: { '--c': b.color } }, h('b', {}, String(stats.badges?.[k] || 0)), h('span', {}, b.label)))),
    h('div', { class: 'admin-tools' }, sortsEl, search),
    list));

  async function load() {
    const my = ++seq;
    sortsEl.replaceChildren(...SORTS.map(([k, label]) => h('button', { class: 'tab' + (k === sort ? ' on' : ''), onclick: () => { sort = k; load(); } }, label)));
    list.classList.add('loading');
    let d;
    try { d = await api(`/admin/robots?sort=${sort}&q=${encodeURIComponent(search.value.trim())}`, { admin: true }); } catch (e) { toast(e.message, 'bad'); return; }
    if (my !== seq || cl.dead) return;
    list.classList.remove('loading');
    list.replaceChildren(...d.robots.map(row));
    if (!d.robots.length) list.append(h('p', { class: 'muted empty' }, '해당하는 로봇이 없어요.'));
  }

  function row(r) {
    const el = h('div', { class: 'admin-row' + (r.hidden ? ' hidden-robot' : '') });
    const draw = () => {
      el.className = 'admin-row' + (r.hidden ? ' hidden-robot' : '');
      el.replaceChildren(
        h('img', { src: robotThumbnail(r.parts, r.colors, 120), alt: '' }),
        h('div', { class: 'ar-main' },
          h('div', { class: 'ar-title' }, h('a', { href: '#/robot/' + encodeURIComponent(r.id) }, r.name), r.official ? h('span', { class: 'badge official' }, '공식') : null, r.hidden ? h('span', { class: 'badge warn' }, '숨김') : null),
          h('div', { class: 'muted small' }, `${r.maker} · ${PARTS.weapon[r.parts.weapon]?.name} · ${PARTS.mobility[r.parts.mobility]?.name} · 블록 ${r.blocks ?? '-'}개 · ${VIS[r.visibility]} · ♥ ${r.likes} · 도전 ${r.plays}`),
          h('div', { class: 'ar-desc' }, r.desc || '')),
        h('div', { class: 'ar-rating' }, ratingChip(r), h('span', { class: 'muted small' }, r.official ? '' : `${r.wins}승 ${r.losses}패`)),
        h('div', { class: 'ar-badges' }, ...Object.entries(BADGES).map(([k, b]) => {
          const on = r.badges.includes(k);
          return h('button', { class: 'badge-toggle' + (on ? ' on' : ''), style: { '--c': b.color, '--ink': b.ink }, title: on ? '뱃지 회수' : '뱃지 주기', onclick: () => edit({ badges: on ? r.badges.filter((x) => x !== k) : [...r.badges, k] }) }, on ? icon('check', 12) : null, b.label);
        })),
        h('div', { class: 'ar-actions' },
          h('button', { class: 'btn small', onclick: () => inspect(r) }, icon('code', 14), '살펴보기'),
          h('button', { class: 'btn small ' + (r.hidden ? '' : 'ghost'), onclick: () => edit({ hidden: !r.hidden }) }, r.hidden ? '다시 보이기' : '숨기기')));
    };
    const edit = async (body) => {
      try { const d = await api('/admin/robot/' + encodeURIComponent(r.id), { method: 'POST', body, admin: true }); Object.assign(r, d.robot); draw(); toast('반영했어요.'); } catch (e) { toast(e.message, 'bad'); }
    };
    draw();
    return el;
  }

  load();
}

async function inspect(meta) {
  let r;
  try { r = await api('/admin/robot/' + encodeURIComponent(meta.id), { admin: true }); } catch (e) { return toast(e.message, 'bad'); }
  const opp = h('select', { class: 'select' }, ...localOfficial().map((o) => h('option', { value: o.id }, o.name)));
  const map = h('select', { class: 'select' }, ...Object.entries(MAPS).map(([k, m]) => h('option', { value: k }, m.name)));
  const m = modal(`${r.name} 살펴보기`, h('div', { class: 'inspect' },
    h('p', { class: 'muted' }, `${r.maker}가 만든 로봇이에요. 블록 공개 설정과 상관없이 개발자는 블록을 볼 수 있어요.`),
    h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: () => showBlocks(r) }, icon('code', 16), '블록 열기')),
    h('h3', {}, '테스트 대전'),
    h('p', { class: 'muted small' }, '공식 로봇과 붙여서 실제로 어떻게 움직이는지 봐요. 레이팅에는 영향이 없어요.'),
    h('div', { class: 'row' }, opp, map, h('button', { class: 'btn primary', onclick: () => {
      const B = localOfficial().find((o) => o.id === opp.value);
      const seed = Math.floor(Math.random() * 1e6);
      const result = simulate({ robots: [r, B], map: map.value, seed, trace: [false, false] });
      const id = 'test-' + seed;
      matchCache.set(id, { match: { id, kind: 'test', map: map.value, seed }, robots: [{ ...r, mine: false }, B], result, exit: '#/admin' });
      m.close();
      location.hash = '#/match/' + id;
    } }, icon('swords', 16), '대전 보기'))));
}

function gate(root) {
  const key = h('input', { class: 'search', type: 'password', placeholder: '개발자 키', autocomplete: 'off' });
  const go = async () => {
    if (!key.value.trim()) return;
    auth.setAdminKey(key.value.trim());
    try { await api('/admin/stats', { admin: true }); toast('개발자 콘솔에 들어왔어요.'); renderAdmin(root, new URLSearchParams(), []); }
    catch (e) { auth.setAdminKey(''); toast(e.status === 403 ? '개발자 키가 맞지 않아요.' : e.message, 'bad'); }
  };
  key.onkeydown = (e) => e.key === 'Enter' && go();
  root.replaceChildren(topbar(), h('main', { class: 'page-msg gate' },
    h('h2', {}, '개발자 콘솔'),
    h('p', { class: 'muted' }, '운영자만 쓸 수 있어요. 배포할 때 정한 개발자 키를 넣어 주세요.'),
    h('div', { class: 'row' }, key, h('button', { class: 'btn primary', onclick: go }, '들어가기'))));
  setTimeout(() => key.focus(), 50);
}
