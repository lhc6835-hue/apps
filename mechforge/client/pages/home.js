// Home: the gallery of robots people made, and my workshop on the side.
import { h, icon, toast, logo } from '../ui.js';
import { gallery, myRobots, newRobot, deleteRobot, saveRobot, tierOf, profile, setNick, records } from '../store.js';
import { robotThumbnail } from '../robot3d.js';
import { TEMPLATES } from '../../shared/bots.js';
import { PARTS } from '../../shared/parts.js';
import { countBlocks } from '../../shared/compile.js';

const TABS = [
  { id: 'staff', label: '스태프 선정', filter: (r) => r.badges?.includes('staff') },
  { id: 'top', label: '강한 로봇', sort: (a, b) => b.rating - a.rating },
  { id: 'new', label: '최신', sort: (a, b) => (b.createdAt || 0) - (a.createdAt || 0) },
  { id: 'official', label: '공식 연습 상대', filter: (r) => r.official, sort: (a, b) => a.rating - b.rating },
];
const TAGS = ['돌격형', '회피형', '저격형', '방어형', '상태 머신', '연습'];

export function renderHome(root, query) {
  let tab = query.get('tab') || 'staff';
  let tag = null, q = '';
  const grid = h('div', { class: 'card-grid' });
  const tabsEl = h('div', { class: 'tabs' });
  const tagsEl = h('div', { class: 'chips' });

  function draw() {
    const T = TABS.find((t) => t.id === tab) || TABS[0];
    tabsEl.replaceChildren(...TABS.map((t) => h('button', { class: 'tab' + (t.id === tab ? ' on' : ''), onclick: () => { tab = t.id; draw(); } }, t.label)));
    tagsEl.replaceChildren(...TAGS.map((t) => h('button', { class: 'chip' + (t === tag ? ' on' : ''), onclick: () => { tag = tag === t ? null : t; draw(); } }, t)));
    let list = gallery();
    if (T.filter) list = list.filter(T.filter);
    if (tag) list = list.filter((r) => r.tags?.includes(tag));
    if (q) list = list.filter((r) => (r.name + r.maker + (r.desc || '')).toLowerCase().includes(q.toLowerCase()));
    list.sort(T.sort || ((a, b) => b.rating - a.rating));
    grid.replaceChildren(...(list.length ? list.map(card) : [h('div', { class: 'empty' }, tab === 'staff' && !tag && !q ? '아직 스태프 선정 로봇이 없어요.' : '조건에 맞는 로봇이 없어요.')]));
  }

  const search = h('input', { class: 'search', placeholder: '로봇 이름, 만든 사람 검색', oninput: (e) => { q = e.target.value.trim(); draw(); } });

  root.replaceChildren(
    topbar(),
    h('main', { class: 'home' },
      h('section', { class: 'hero' },
        h('div', { class: 'hero-text' },
          h('h1', {}, '로봇의 두뇌를 ', h('em', {}, '블록'), '으로 만들고,', h('br'), '다른 사람의 로봇과 붙어 보세요.'),
          h('p', {}, '조종은 하지 않아요. 내가 짠 알고리즘이 전투를 치러요. 로봇을 누르면 바로 도전할 수 있어요.')),
        h('div', { class: 'hero-stats' },
          stat('공개 로봇', gallery().length), stat('내 로봇', myRobots().length), stat('내 전투 기록', records().length))),
      h('div', { class: 'home-cols' },
        h('section', { class: 'gallery' },
          h('div', { class: 'gallery-head' }, h('h2', {}, '로봇 갤러리'), tabsEl, search),
          tagsEl, grid),
        workshop())));
  draw();
}

function stat(label, n) { return h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label)); }

export function topbar(extra) {
  const me = profile();
  const nick = h('button', { class: 'nick', title: '닉네임 바꾸기', onclick: () => {
    const v = prompt('닉네임 (16자까지)', me.nick);
    if (v && v.trim()) { setNick(v.trim()); location.reload(); }
  } }, h('span', { class: 'avatar' }, me.nick.slice(0, 1)), me.nick);
  return h('header', { class: 'topbar' },
    logo(),
    h('nav', {},
      h('a', { href: '#/' }, '갤러리'),
      h('a', { href: '#/ranking' }, '랭킹'),
      h('a', { href: '#/learn' }, '학습')),
    extra || h('div', { class: 'spacer' }),
    nick);
}

function card(r) {
  const tier = tierOf(r.rating || 1000);
  const go = () => (location.hash = '#/robot/' + encodeURIComponent(r.id));
  return h('article', { class: 'card', tabindex: 0, onclick: go, onkeydown: (e) => e.key === 'Enter' && go() },
    h('div', { class: 'card-img', style: { '--glow': r.colors?.main || '#3fe0b5' } },
      h('img', { src: robotThumbnail(r.parts, r.colors), alt: '', loading: 'lazy' }),
      r.badges?.includes('staff') ? h('span', { class: 'badge staff' }, icon('star', 12), '스태프 선정') : null,
      h('span', { class: 'rating', style: { color: tier.color } }, tier.name, ' ', h('b', {}, String(r.rating || 1000)))),
    h('div', { class: 'card-body' },
      h('h3', {}, r.name),
      h('div', { class: 'maker' }, r.official ? h('span', { class: 'official' }, '공식') : null, r.maker),
      h('p', { class: 'desc' }, r.desc || '설명이 없어요.'),
      h('div', { class: 'card-foot' },
        h('span', { class: 'parts' }, `${PARTS.weapon[r.parts.weapon].name} · ${PARTS.mobility[r.parts.mobility].name}`),
        h('span', { class: 'blocks' }, `블록 ${countBlocks(r.program)}`))),
    h('button', { class: 'card-cta', onclick: (e) => { e.stopPropagation(); go(); } }, icon('swords', 15), '도전'));
}

function workshop() {
  const mine = myRobots();
  const create = (id) => { const r = newRobot(id); location.hash = '#/edit/' + r.id; };
  return h('aside', { class: 'workshop' },
    h('h2', {}, '내 작업실'),
    h('div', { class: 'new-grid' },
      ...TEMPLATES.map((t) => h('button', { class: 'new-btn' + (t.id === 'blank' ? ' primary' : ''), onclick: () => create(t.id) },
        t.id === 'blank' ? icon('plus', 20) : h('img', { src: robotThumbnail(t.parts, null, 120), alt: '' }),
        h('b', {}, t.id === 'blank' ? '새 로봇' : t.name.replace(' 뼈대', '')),
        h('span', {}, t.id === 'blank' ? '빈 작업대에서 시작' : '뼈대에서 시작')))),
    h('h3', { class: 'sub' }, `내 로봇 ${mine.length}`),
    mine.length ? h('ul', { class: 'my-list' }, ...mine.map(myItem)) : h('p', { class: 'muted' }, '아직 만든 로봇이 없어요. 위에서 하나 골라 시작해 보세요.'));
}

function myItem(r) {
  return h('li', { class: 'my-item' },
    h('img', { src: robotThumbnail(r.parts, r.colors, 120), alt: '' }),
    h('div', { class: 'my-info' },
      h('b', {}, r.name),
      h('span', {}, r.published ? h('span', { class: 'pub' }, '공개 중') : '비공개', ` · 블록 ${countBlocks(r.program)}`)),
    h('div', { class: 'my-actions' },
      h('a', { class: 'icon-btn', href: '#/edit/' + r.id, title: '편집' }, icon('edit', 16)),
      h('a', { class: 'icon-btn', href: '#/robot/' + r.id, title: '도전·상세' }, icon('swords', 16)),
      h('button', { class: 'icon-btn', title: r.published ? '공개 취소' : '갤러리에 올리기', onclick: () => { r.published = !r.published; saveRobot(r); toast(r.published ? '갤러리에 올렸어요.' : '공개를 취소했어요.'); location.reload(); } }, icon('upload', 16)),
      h('button', { class: 'icon-btn danger', title: '삭제', onclick: () => { if (confirm(`"${r.name}"을(를) 삭제할까요?`)) { deleteRobot(r.id); location.reload(); } } }, icon('trash', 16))));
}
