// Tournaments: staff open a league with rules, players enter one published robot,
// the server plays every pair twice and the winner gets the champion badge.
import { h, icon, toast } from '../ui.js';
import { topbar, badgeEl } from '../components.js';
import { myRobots } from '../store.js';
import { api, ensureSession } from '../api.js';
import { robotThumbnail } from '../robot3d.js';
import { MAPS } from '../../shared/parts.js';
import { checkRules, describeRules } from '../../shared/rules.js';
import { dropdown } from '../widgets.js';

const STATUS = { open: ['참가 신청 중', 'open'], closed: ['신청 마감 · 경기 준비 중', 'closed'], done: ['종료', 'done'] };
const date = (t) => new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export async function renderTournaments(root, cl) {
  const list = h('div', { class: 'tour-list loading' });
  root.replaceChildren(topbar(), h('main', { class: 'tours' },
    h('h1', {}, '대회'),
    h('p', { class: 'muted' }, '운영진이 규칙을 정해 대회를 열어요. 내가 올린 로봇 하나로 참가하면, 마감 뒤 서버가 모든 참가 로봇끼리 두 판씩(진영을 바꿔서) 붙여 순위를 매겨요. 우승한 로봇은 "대회 우승" 뱃지를 받아요.'),
    list));
  let d;
  try { d = await api('/tournaments'); } catch (e) { list.classList.remove('loading'); list.replaceChildren(h('p', { class: 'net-note' }, e.message)); return; }
  if (cl.dead) return;
  list.classList.remove('loading');
  if (!d.tournaments.length) { list.replaceChildren(h('div', { class: 'empty-box' }, h('b', {}, '아직 열린 대회가 없어요.'), h('p', { class: 'muted' }, '대회가 열리면 여기에 올라와요. 그동안 랭크전으로 로봇을 다듬어 두세요.'))); return; }
  list.replaceChildren(...d.tournaments.map((t) => h('a', { class: 'tour-card ' + t.status, href: '#/tournament/' + t.id },
    h('div', { class: 'tc-head' }, h('span', { class: 'tour-status ' + STATUS[t.status][1] }, STATUS[t.status][0]), t.deadline && t.status === 'open' ? h('span', { class: 'muted small' }, `${date(t.deadline)} 마감`) : null),
    h('h2', {}, t.title),
    h('p', { class: 'muted' }, t.desc || ''),
    h('div', { class: 'rule-chips' }, ...describeRules(t.rules).map((r) => h('span', { class: 'chip static' }, r))),
    h('div', { class: 'tc-foot' },
      h('span', {}, `참가 ${t.entries}`),
      t.mine ? h('span', { class: 'mine-entry' }, icon('check', 12), `${t.mine.name} 참가 중`) : null,
      t.podium ? h('span', { class: 'champ' }, '🏆 ', h('b', {}, t.podium[0].name), ` · ${t.podium[0].maker}`) : null))));
}

export async function renderTournament(root, id, cl) {
  root.replaceChildren(topbar(), h('main', { class: 'page-msg' }, h('div', { class: 'spinner' })));
  let t;
  try { t = await api('/tournament/' + encodeURIComponent(id)); } catch (e) { root.replaceChildren(topbar(), h('main', { class: 'page-msg' }, h('h2', {}, e.message), h('a', { class: 'btn', href: '#/tournaments' }, '대회 목록'))); return; }
  if (cl.dead) return;
  draw(t);

  function draw(t) {
    root.replaceChildren(topbar(), h('main', { class: 'tour' },
      h('a', { class: 'back-link', href: '#/tournaments' }, icon('back', 16), '대회 목록'),
      h('div', { class: 'tour-head' },
        h('div', {},
          h('span', { class: 'tour-status ' + STATUS[t.status][1] }, STATUS[t.status][0]),
          h('h1', {}, t.title),
          h('p', { class: 'muted' }, t.desc || ''),
          h('div', { class: 'rule-chips' }, h('b', {}, '규칙'), ...describeRules(t.rules).map((r) => h('span', { class: 'chip static' }, r))),
          t.deadline ? h('p', { class: 'muted small' }, `신청 마감 ${date(t.deadline)}`) : null),
        t.status === 'open' ? entryBox(t) : null),
      t.standings ? standings(t) : null,
      t.standings ? null : h('section', { class: 'tour-entries' },
        h('h3', {}, `참가 로봇 ${t.entryList.length}`),
        t.entryList.length ? h('div', { class: 'entry-grid' }, ...t.entryList.map((e) => h('a', { class: 'entry', href: '#/robot/' + encodeURIComponent(e.id) },
          h('img', { src: robotThumbnail(e.parts, e.colors, 120), alt: '' }), h('b', {}, e.name), h('span', { class: 'muted' }, e.maker))))
          : h('p', { class: 'muted' }, '아직 참가한 로봇이 없어요. 첫 참가자가 되어 보세요.'))));
  }

  function entryBox(t) {
    const pub = myRobots().filter((r) => r.published);
    const box = h('div', { class: 'entry-box' });
    if (!pub.length) {
      box.append(h('h3', {}, '참가하기'), h('p', { class: 'muted small' }, '갤러리에 올린 로봇만 참가할 수 있어요. 작업실에서 로봇을 만들어 올려 주세요.'), h('a', { class: 'btn', href: '#/' }, '작업실로'));
      return box;
    }
    const fits = pub.filter((r) => !checkRules(t.rules, r.parts, r.program).length);
    if (!fits.length && !t.mine) {
      box.append(h('h3', {}, '참가하기'), h('p', { class: 'muted small' }, '내 로봇 중에 이 대회 규칙에 맞는 로봇이 없어요.'),
        h('ul', { class: 'why-list' }, ...pub.slice(0, 4).map((r) => h('li', {}, h('b', {}, r.name), ` : ${checkRules(t.rules, r.parts, r.program).join(', ')}`))),
        h('p', { class: 'muted small' }, '에디터의 하드웨어에서 부품을 바꾸고 새 버전을 올리면 참가할 수 있어요.'));
      return box;
    }
    const sel = dropdown({ value: t.mine?.robot, options: pub.map((r) => {
      const why = checkRules(t.rules, r.parts, r.program);
      return { value: r.id, label: r.name, disabled: why.length > 0, note: why.length ? `규칙 위반: ${why.join(', ')}` : null };
    }) });
    const act = async (method) => {
      try { await ensureSession(); const d = await api(`/tournament/${t.id}/enter`, { method, body: method === 'POST' ? { robot: sel.value } : undefined }); toast(method === 'POST' ? '참가 신청했어요. 마감 전까지는 언제든 바꿀 수 있어요.' : '참가를 취소했어요.'); draw(d); } catch (e) { toast(e.message, 'bad'); }
    };
    box.append(
      h('h3', {}, t.mine ? '참가 중' : '참가하기'),
      t.mine ? h('p', { class: 'small' }, h('b', {}, t.mine.name), ' 로 참가했어요. 참가할 때 올린 버전으로 경기해요.') : h('p', { class: 'muted small' }, '한 사람당 로봇 하나. 신청할 때 갤러리에 올라가 있던 버전으로 경기해요.'),
      sel,
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn primary', onclick: () => act('POST') }, t.mine ? '이 로봇으로 바꾸기' : '참가 신청'),
        t.mine ? h('button', { class: 'btn ghost', onclick: () => act('DELETE') }, '참가 취소') : null));
    return box;
  }

  function standings(t) {
    const me = new Set(myRobots().map((r) => r.id));
    const byRobot = (id) => t.standings.find((s) => s.id === id);
    return h('section', { class: 'standings' },
      t.standings.length >= 3 ? h('div', { class: 'podium' }, ...[1, 0, 2].map((k) => {
        const s = t.standings[k];
        return h('a', { class: 'pod p' + (k + 1), href: '#/robot/' + encodeURIComponent(s.id) },
          h('img', { src: robotThumbnail(s.parts, s.colors, 200), alt: '' }),
          h('div', { class: 'pod-base' }, h('span', { class: 'pod-rank' }, String(k + 1)), h('b', {}, s.name), h('span', {}, s.maker), k === 0 ? badgeEl('champion', true) : null));
      })) : null,
      h('h3', {}, '순위'),
      h('table', { class: 'stand-table' },
        h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, '로봇'), h('th', {}, '승'), h('th', {}, '무'), h('th', {}, '패'), h('th', {}, '준 피해'), h('th', {}, '승점'))),
        h('tbody', {}, ...t.standings.map((s) => h('tr', { class: me.has(s.id) ? 'mine' : '', onclick: () => (location.hash = '#/robot/' + encodeURIComponent(s.id)) },
          h('td', {}, String(s.rank)), h('td', {}, h('b', {}, s.name), h('span', { class: 'muted' }, ' ' + s.maker)),
          h('td', {}, String(s.w)), h('td', {}, String(s.d)), h('td', {}, String(s.l)), h('td', {}, String(s.dmg)), h('td', {}, h('b', {}, String(s.p))))))),
      t.matches?.length ? h('details', { class: 'tour-matches' },
        h('summary', {}, `경기 기록 ${t.matches.length}판 보기`),
        h('ul', {}, ...t.matches.map((m) => h('li', { onclick: () => (location.hash = '#/match/' + m.id) },
          h('span', { class: m.winner === 0 ? 'w' : '' }, m.an), h('span', { class: 'vs muted' }, m.winner === -1 ? '무' : m.winner === 0 ? '승 · 패' : '패 · 승'), h('span', { class: m.winner === 1 ? 'w' : '' }, m.bn),
          h('span', { class: 'muted small' }, MAPS[m.map]?.name || ''))))) : null,
      h('p', { class: 'muted small' }, `${byRobot(t.standings[0].id).name}이(가) 우승했어요. 승점이 같으면 준 피해가 많은 쪽이 앞서요.`));
  }
}
