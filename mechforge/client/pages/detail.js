// Robot detail: a turntable view, its build, and the challenge panel.
import { h, icon, modal, toast } from '../ui.js';
import { findRobot, myRobots, tierOf, remix, records, gallery } from '../store.js';
import { RobotStage } from '../robot3d.js';
import { PARTS, SLOT_NAMES, MAPS, weightOf } from '../../shared/parts.js';
import { countBlocks } from '../../shared/compile.js';
import { toMechScript } from '../../shared/mechscript.js';
import { topbar } from './home.js';
import { Blockly, theme } from '../blocks.js';

const VIS = { battle: '대전만 공개', blocks: '블록 공개', remix: '리믹스 허용' };

export function renderDetail(root, id, cleanup) {
  const r = findRobot(id);
  if (!r) { root.replaceChildren(topbar(), h('main', { class: 'page-msg' }, h('h2', {}, '로봇을 찾을 수 없어요.'), h('a', { href: '#/', class: 'btn' }, '갤러리로'))); return; }
  const tier = tierOf(r.rating || 1000);
  const canvas = h('canvas', { class: 'stage-canvas' });
  const stageBox = h('div', { class: 'stage-box', style: { '--glow': r.colors?.main } }, canvas);
  const mine = myRobots();
  const pool = [...mine.map((m) => ({ id: m.id, label: m.name })), ...gallery().filter((g) => g.official && g.id !== r.id).map((g) => ({ id: g.id, label: `[빌려 쓰기] ${g.name}` }))];
  const pick = h('select', { class: 'select' }, ...pool.map((p) => h('option', { value: p.id }, p.label)));
  const mapSel = h('select', { class: 'select' }, h('option', { value: 'random' }, '무작위 맵'), ...Object.entries(MAPS).map(([k, m]) => h('option', { value: k }, m.name)));
  const recs = records().filter((x) => x.b === r.id);
  const wins = recs.filter((x) => x.result === 'win').length, losses = recs.filter((x) => x.result === 'lose').length;
  const weight = weightOf(r.parts), cap = PARTS.chassis[r.parts.chassis].cap;

  const start = () => {
    const maps = Object.keys(MAPS);
    const map = mapSel.value === 'random' ? maps[Math.floor(Math.random() * maps.length)] : mapSel.value;
    location.hash = `#/battle?a=${encodeURIComponent(pick.value)}&b=${encodeURIComponent(r.id)}&map=${map}&seed=${Math.floor(Math.random() * 1e6)}`;
  };

  root.replaceChildren(
    topbar(),
    h('main', { class: 'detail' },
      h('a', { class: 'back-link', href: '#/' }, icon('back', 16), '갤러리'),
      h('div', { class: 'detail-cols' },
        h('section', { class: 'detail-left' }, stageBox,
          h('div', { class: 'part-strip' }, ...Object.keys(SLOT_NAMES).map((slot) => h('div', { class: 'part-chip' }, h('span', {}, SLOT_NAMES[slot]), h('b', {}, PARTS[slot][r.parts[slot]].name)))),
          h('div', { class: 'weight' }, h('span', {}, '무게'), h('div', { class: 'bar' }, h('i', { style: { width: (weight / cap) * 100 + '%' } })), h('b', {}, `${weight} / ${cap}`))),
        h('section', { class: 'detail-right' },
          h('div', { class: 'badges' },
            r.official ? h('span', { class: 'badge official' }, '공식') : null,
            r.badges?.includes('staff') ? h('span', { class: 'badge staff' }, icon('star', 12), '스태프 선정') : null,
            h('span', { class: 'badge', style: { color: tier.color, borderColor: tier.color } }, `${tier.name} ${r.rating || 1000}`)),
          h('h1', {}, r.name),
          h('div', { class: 'maker' }, '만든 사람 ', h('b', {}, r.maker), r.remixOf ? h('span', { class: 'muted' }, ` · ${r.remixOf.name} 리믹스`) : null),
          h('p', { class: 'desc' }, r.desc || '설명이 없어요.'),
          h('div', { class: 'tags' }, ...(r.tags || []).map((t) => h('span', { class: 'chip static' }, t))),
          h('dl', { class: 'facts' },
            h('dt', {}, '블록 수'), h('dd', {}, String(countBlocks(r.program))),
            h('dt', {}, '코드 공개'), h('dd', {}, VIS[r.visibility || 'battle']),
            h('dt', {}, '나와의 전적'), h('dd', {}, recs.length ? `${wins}승 ${losses}패` : '아직 없음')),
          h('div', { class: 'challenge' },
            h('h3', {}, icon('swords', 18), '이 로봇에게 도전'),
            h('label', {}, '내 로봇', pick),
            h('label', {}, '경기장', mapSel),
            h('button', { class: 'btn primary big', onclick: start, disabled: !pool.length }, '도전 시작'),
            !mine.length ? h('p', { class: 'muted small' }, '내 로봇이 없으면 공식 로봇을 빌려 쓸 수 있어요.') : null),
          h('div', { class: 'row-btns' },
            r.mine ? h('a', { class: 'btn', href: '#/edit/' + r.id }, icon('edit', 16), '편집') : null,
            r.visibility !== 'battle' || r.mine ? h('button', { class: 'btn', onclick: () => showBlocks(r) }, icon('code', 16), '블록 보기') : null,
            r.visibility === 'remix' && !r.mine ? h('button', { class: 'btn', onclick: () => { const c = remix(r); toast('내 작업실에 복사했어요.'); location.hash = '#/edit/' + c.id; } }, icon('remix', 16), '리믹스') : null)))));

  const stage = new RobotStage(canvas);
  const fit = () => { const b = stageBox.getBoundingClientRect(); stage.resize(Math.max(10, b.width), Math.max(10, b.height)); };
  const ro = new ResizeObserver(fit); ro.observe(stageBox);
  fit();
  stage.setRobot(r.parts, r.colors);
  stage.start();
  cleanup.push(() => { ro.disconnect(); stage.dispose(); });
}

export function showBlocks(r) {
  const box = h('div', { class: 'blockview' });
  const code = h('pre', { class: 'mechscript' }, toMechScript(r.program));
  let mode = 'blocks';
  const toggle = h('button', { class: 'btn small', onclick: () => { mode = mode === 'blocks' ? 'text' : 'blocks'; box.style.display = mode === 'blocks' ? '' : 'none'; code.style.display = mode === 'text' ? '' : 'none'; toggle.textContent = mode === 'blocks' ? 'MechScript로 보기' : '블록으로 보기'; } }, 'MechScript로 보기');
  code.style.display = 'none';
  let ws = null;
  modal(`${r.name} · 블록`, h('div', {}, h('div', { class: 'row-btns' }, toggle), box, code), { wide: true, onClose: () => ws?.dispose() });
  ws = Blockly.inject(box, { readOnly: true, theme, renderer: 'mechforge', media: '/media/', zoom: { controls: true, wheel: true, startScale: 0.85 }, move: { scrollbars: true, drag: true, wheel: true } });
  Blockly.serialization.workspaces.load(r.program, ws);
  return ws;
}
