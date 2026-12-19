// Developer console: look through robots, hand out badges, hide robots, run test battles.
import { h, icon, modal, toast } from '../ui.js';
import { BADGES, localOfficial } from '../store.js';
import { api, auth, matchCache } from '../api.js';
import { robotThumbnail } from '../robot3d.js';
import { topbar, ratingChip } from '../components.js';
import { PARTS, MAPS } from '../../shared/parts.js';
import { describeRules } from '../../shared/rules.js';
import { simulate } from '../../shared/sim.js';
import { showBlocks } from './detail.js';
import { dropdown, ask, dateTimePick, toggle } from '../widgets.js';

const SORTS = [['new', '최근 수정'], ['top', '레이팅'], ['popular', '인기'], ['badged', '뱃지 받은 로봇'], ['hidden', '숨긴 로봇']];
const VIS = { battle: '대전만', blocks: '블록 공개', remix: '리믹스' };

export async function renderAdmin(root, query, cl) {
  if (!auth.adminKey && !auth.me?.admin) return gate(root);
  let stats;
  try { stats = await api('/admin/stats', { admin: true }); } catch (e) {
    if (e.status === 403) { auth.setAdminKey(''); toast(auth.me?.admin ? '이 계정의 개발자 권한이 없어졌어요.' : '개발자 키가 맞지 않아요.', 'bad'); return gate(root); }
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
      auth.adminKey ? h('button', { class: 'btn ghost', onclick: () => { auth.setAdminKey(''); location.hash = '#/'; toast('개발자 콘솔에서 나왔어요.'); } }, '키 지우고 나가기') : h('span', { class: 'muted small' }, `${auth.me?.username} 계정의 개발자 권한으로 들어왔어요`)),
    h('div', { class: 'tiles' },
      tile('플레이어', stats.users), tile('공개 로봇', stats.robots), tile('만든 사람', stats.makers), tile('전체 경기', stats.matches), tile('오늘 경기', stats.today),
      ...Object.entries(BADGES).map(([k, b]) => h('div', { class: 'tile', style: { '--c': b.color } }, h('b', {}, String(stats.badges?.[k] || 0)), h('span', {}, b.label)))),
    tourPanel(cl),
    shopPanel(),
    devPanel(),
    h('h2', { class: 'admin-sub' }, '로봇 살펴보기'),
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
          r.official ? null : h('button', { class: 'btn small ghost', title: '이 로봇을 만든 사람에게 크레딧 주기', onclick: () => grantCredits(r) }, icon('coin', 14), '크레딧'),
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

// developer accounts: these accounts open this console without the key
function devPanel() {
  const list = h('div', { class: 'dev-list' });
  const name = h('input', { class: 'search', placeholder: '아이디', maxlength: 16, autocapitalize: 'off', spellcheck: false });
  const draw = (devs) => list.replaceChildren(...(devs.length ? devs.map((u) => h('span', { class: 'dev-chip' }, h('b', {}, u.username), h('span', { class: 'muted' }, u.nick),
    u.id === auth.me?.id ? h('span', { class: 'muted small' }, '(나)') : h('button', { class: 'icon-btn', title: '권한 빼기', onclick: async () => {
      if (!(await ask(`${u.username} 계정의 개발자 권한을 뺄까요?`, { title: '개발자 권한', ok: '빼기', danger: true }))) return;
      try { draw((await api('/admin/devs', { method: 'POST', body: { username: u.username, on: false }, admin: true })).devs); toast('권한을 뺐어요.'); } catch (e) { toast(e.message, 'bad'); }
    } }, '✕'))) : [h('span', { class: 'muted small' }, '아직 없어요.')]));
  api('/admin/devs', { admin: true }).then((d) => draw(d.devs)).catch(() => {});
  return h('section', { class: 'tour-admin' },
    h('div', { class: 'ta-head' }, h('h2', { class: 'admin-sub' }, '개발자 계정')),
    h('p', { class: 'muted small' }, '여기 있는 계정은 로그인만 하면 개발자 키 없이 이 콘솔을 쓸 수 있어요.'),
    list,
    h('div', { class: 'row' }, name, h('button', { class: 'btn', onclick: async () => {
      if (!name.value.trim()) return;
      try { draw((await api('/admin/devs', { method: 'POST', body: { username: name.value.trim() }, admin: true })).devs); toast(`${name.value.trim()} 계정에 개발자 권한을 줬어요.`); name.value = ''; } catch (e) { toast(e.message, 'bad'); }
    } }, '권한 주기')));
}

// shop tools: reroll the shared stock now
function shopPanel() {
  return h('section', { class: 'tour-admin' },
    h('div', { class: 'ta-head' }, h('h2', { class: 'admin-sub' }, '상점 · 크레딧'),
      h('div', { class: 'row-btns' },
        h('a', { class: 'btn small ghost', href: '#/shop' }, icon('shop', 14), '상점 보기'),
        h('button', { class: 'btn small', onclick: async (e) => {
          if (!(await ask('지금 재고를 버리고 새로 뽑을까요? 이번 12시간 동안 이미 산 사람은 같은 물건을 다시 살 수 없어요.', { title: '재고 다시 뽑기', ok: '다시 뽑기', danger: true }))) return;
          const b = e.currentTarget; b.disabled = true;
          try { const d = await api('/admin/shop/reroll', { method: 'POST', body: {}, admin: true }); toast(`새 재고 ${d.stock.length}칸을 뽑았어요.`, 'good'); } catch (err) { toast(err.message, 'bad'); }
          b.disabled = false;
        } }, '재고 다시 뽑기'))),
    h('p', { class: 'muted small' }, '크레딧은 아래 로봇 목록의 "크레딧" 버튼으로 그 로봇을 만든 사람에게 줄 수 있어요. 음수를 적으면 회수해요.'));
}

function grantCredits(r) {
  const amount = h('input', { class: 'search', type: 'number', value: '500', step: '50' });
  const reason = h('input', { class: 'search', maxlength: 40, value: '운영자 지급', placeholder: '이유 (받는 사람에게 보여요)' });
  const m = modal(`${r.maker}에게 크레딧 주기`, h('div', { class: 'publish' },
    h('p', { class: 'muted small' }, `"${r.name}"을(를) 만든 사람에게 줘요.`),
    h('label', { class: 'field' }, '크레딧', amount),
    h('label', { class: 'field' }, '이유', reason),
    h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: async () => {
      try {
        const d = await api('/admin/credits', { method: 'POST', body: { robot: r.id, amount: Number(amount.value), reason: reason.value.trim() }, admin: true });
        m.close(); toast(`${d.reward.total > 0 ? '+' : ''}${d.reward.total} 크레딧을 줬어요. (지금 ${d.reward.credits.toLocaleString()})`, 'good');
      } catch (e) { toast(e.message, 'bad'); }
    } }, '주기'))));
  amount.focus();
}

async function inspect(meta) {
  let r;
  try { r = await api('/admin/robot/' + encodeURIComponent(meta.id), { admin: true }); } catch (e) { return toast(e.message, 'bad'); }
  const opp = dropdown({ options: localOfficial().map((o) => ({ value: o.id, label: o.name })) });
  const map = dropdown({ options: Object.entries(MAPS).map(([k, m]) => ({ value: k, label: m.name })) });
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

// ---- tournaments ----
const TS = { open: '신청 중', closed: '마감', done: '종료' };
function tourPanel(cl) {
  const box = h('section', { class: 'tour-admin' });
  const load = async () => {
    let d;
    try { d = await api('/tournaments'); } catch (e) { box.replaceChildren(h('p', { class: 'net-note' }, e.message)); return; }
    if (cl.dead) return;
    box.replaceChildren(
      h('div', { class: 'ta-head' }, h('h2', { class: 'admin-sub' }, '대회 관리'), h('button', { class: 'btn primary small', onclick: () => createForm(load) }, icon('plus', 14), '새 대회')),
      d.tournaments.length ? h('div', { class: 'ta-list' }, ...d.tournaments.map((t) => h('div', { class: 'ta-row' },
        h('div', {}, h('a', { href: '#/tournament/' + t.id }, h('b', {}, t.title)), h('div', { class: 'muted small' }, `${TS[t.status]} · 참가 ${t.entries} · ${describeRules(t.rules).join(', ')}`)),
        h('div', { class: 'row-btns' },
          t.status === 'open' ? h('button', { class: 'btn small', onclick: () => act(t, { status: 'closed' }) }, '신청 마감') : null,
          t.status === 'closed' ? h('button', { class: 'btn small ghost', onclick: () => act(t, { status: 'open' }) }, '다시 열기') : null,
          t.status !== 'done' ? h('button', { class: 'btn small primary', onclick: () => run(t) }, icon('play', 12), '경기 진행') : null,
          h('button', { class: 'btn small ghost', onclick: async () => { if (await ask(`"${t.title}" 대회를 지울까요? 경기 기록도 사라져요.`, { title: '대회 삭제', ok: '지우기', danger: true })) act(t, { status: 'delete' }); } }, icon('trash', 14)))))) : h('p', { class: 'muted small' }, '아직 만든 대회가 없어요.'));
  };
  const act = async (t, body) => { try { await api('/admin/tournament/' + t.id, { method: 'POST', body, admin: true }); toast('반영했어요.'); load(); } catch (e) { toast(e.message, 'bad'); } };
  const run = async (t) => {
    if (!(await ask(`"${t.title}" 경기를 진행할까요? 참가 ${t.entries}개 로봇이 서로 두 판씩 붙어요. 끝나면 되돌릴 수 없어요.`, { title: '경기 진행', ok: '진행' }))) return;
    try { toast('경기를 계산하는 중…'); await api('/admin/tournament/' + t.id + '/run', { method: 'POST', admin: true }); toast('대회가 끝났어요. 우승 로봇에 뱃지를 줬어요.'); location.hash = '#/tournament/' + t.id; } catch (e) { toast(e.message, 'bad'); }
  };
  load();
  return box;
}

function createForm(done) {
  const title = h('input', { class: 'search', maxlength: 40, placeholder: '예: 기본 칩 리그 1회' });
  const desc = h('textarea', { class: 'textarea', rows: 2, maxlength: 300, placeholder: '대회 소개 (선택)' });
  const maxBlocks = h('input', { class: 'search', type: 'number', min: 0, max: 600, placeholder: '없음' });
  const deadline = dateTimePick();
  const pick = (slot) => {
    const set = new Set();
    return { set, el: h('div', { class: 'chips' }, ...Object.entries(PARTS[slot]).map(([k, p]) => { const b = h('button', { class: 'chip', onclick: () => { set.has(k) ? set.delete(k) : set.add(k); b.classList.toggle('on'); } }, p.name); return b; })) };
  };
  const P = { weapon: pick('weapon'), cpu: pick('cpu'), chassis: pick('chassis'), mobility: pick('mobility') };
  const noModule = toggle('모듈 금지');
  const m = modal('새 대회', h('div', { class: 'publish' },
    h('label', { class: 'field' }, '이름', title),
    h('label', { class: 'field' }, '소개', desc),
    h('div', { class: 'field' }, '신청 마감 (선택)', deadline),
    h('label', { class: 'field' }, '최대 블록 수 (선택)', maxBlocks),
    h('div', { class: 'field' }, '허용 무기 (안 고르면 전부)', P.weapon.el),
    h('div', { class: 'field' }, '허용 프로세서', P.cpu.el),
    h('div', { class: 'field' }, '허용 섀시', P.chassis.el),
    h('div', { class: 'field' }, '허용 이동부', P.mobility.el),
    noModule,
    h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: async () => {
      const rules = { maxBlocks: Number(maxBlocks.value) || 0, noModule: noModule.checked };
      for (const k in P) if (P[k].set.size) rules[k] = [...P[k].set];
      try {
        await api('/admin/tournaments', { method: 'POST', admin: true, body: { title: title.value, desc: desc.value, rules, deadline: deadline.value ? new Date(deadline.value).getTime() : null } });
        m.close(); toast('대회를 열었어요.'); done();
      } catch (e) { toast(e.message, 'bad'); }
    } }, '대회 열기'))), { wide: false });
}
