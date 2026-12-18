// Robot detail: turntable, build, record, challenge, and ranked for my robots.
import { h, icon, modal, toast } from '../ui.js';
import { fetchRobot, myRobots, remix, records, localOfficial, publishRobot, hasUnpublished, getMine, tierOf } from '../store.js';
import { api, ensureSession, matchCache } from '../api.js';
import { RobotStage } from '../robot3d.js';
import { PARTS, SLOT_NAMES, MAPS, weightOf, GRADES } from '../../shared/parts.js';
import { countBlocks } from '../../shared/compile.js';
import { toMechScript } from '../../shared/mechscript.js';
import { topbar, badgeEl, ratingChip } from '../components.js';
import { Blockly, theme } from '../blocks.js';
import { dropdown } from '../widgets.js';

const VIS = { battle: '대전만 공개', blocks: '블록 공개', remix: '리믹스 허용' };
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? '방금' : s < 3600 ? `${Math.floor(s / 60)}분 전` : s < 86400 ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 86400)}일 전`; };

export async function renderDetail(root, id, cleanup) {
  root.replaceChildren(topbar(), h('main', { class: 'page-msg' }, h('div', { class: 'spinner' })));
  let r;
  try { r = await fetchRobot(id); } catch (e) {
    root.replaceChildren(topbar(), h('main', { class: 'page-msg' }, h('h2', {}, e.message || '로봇을 찾을 수 없어요.'), h('a', { href: '#/', class: 'btn' }, '갤러리로')));
    return;
  }
  if (cleanup.dead) return;
  const canvas = h('canvas', { class: 'stage-canvas' });
  const stageBox = h('div', { class: 'stage-box', style: { '--glow': r.colors?.main } }, canvas);
  const mine = myRobots();
  const pool = [...mine.filter((m) => m.id !== r.id).map((m) => ({ id: m.id, label: m.name })), ...localOfficial().filter((g) => g.id !== r.id && g.id !== 'off-dummy').sort((a, b) => b.rating - a.rating).map((g) => ({ id: g.id, label: `[빌려 쓰기] ${g.name}` }))];
  const pick = dropdown({ options: pool.map((p) => ({ value: p.id, label: p.label.replace('[빌려 쓰기] ', ''), group: p.label.startsWith('[빌려 쓰기]') ? '공식 로봇 빌려 쓰기' : '내 로봇' })) });
  const mapSel = dropdown({ options: [{ value: 'random', label: '무작위 맵' }, ...Object.entries(MAPS).map(([k, m]) => ({ value: k, label: m.name }))] });
  const recs = records().filter((x) => x.b === r.id);
  const wins = recs.filter((x) => x.result === 'win').length, losses = recs.filter((x) => x.result === 'lose').length;
  const weight = weightOf(r.parts), cap = PARTS.chassis[r.parts.chassis].cap;
  const likeBtn = h('button', { class: 'btn like' + (r.liked ? ' on' : ''), disabled: r.local }, '♥ ', h('span', {}, String(r.likes || 0)));
  likeBtn.onclick = async () => {
    try { await ensureSession(); const d = await api(`/robot/${r.id}/like`, { method: 'POST' }); likeBtn.classList.toggle('on', d.liked); likeBtn.lastChild.textContent = d.likes; } catch (e) { toast(e.message, 'bad'); }
  };

  const start = () => {
    const maps = Object.keys(MAPS);
    const map = mapSel.value === 'random' ? maps[Math.floor(Math.random() * maps.length)] : mapSel.value;
    location.hash = `#/battle?a=${encodeURIComponent(pick.value)}&b=${encodeURIComponent(r.id)}&map=${map}&seed=${Math.floor(Math.random() * 1e6)}`;
  };

  const rated = !r.local && !r.official;
  root.replaceChildren(
    topbar(),
    h('main', { class: 'detail' },
      h('a', { class: 'back-link', href: '#/' }, icon('back', 16), '갤러리'),
      h('div', { class: 'detail-cols' },
        h('section', { class: 'detail-left' }, stageBox,
          h('div', { class: 'part-strip' }, ...Object.keys(SLOT_NAMES).map((slot) => h('div', { class: 'part-chip' }, h('span', {}, SLOT_NAMES[slot]), h('b', { style: { color: PARTS[slot][r.parts[slot]].grade ? GRADES[PARTS[slot][r.parts[slot]].grade].color : null } }, PARTS[slot][r.parts[slot]].name)))),
          h('div', { class: 'weight' }, h('span', {}, '무게'), h('div', { class: 'bar' }, h('i', { style: { width: (weight / cap) * 100 + '%' } })), h('b', {}, `${weight} / ${cap}`)),
          r.recent?.length ? recentList(r) : null),
        h('section', { class: 'detail-right' },
          h('div', { class: 'badges' },
            r.official ? h('span', { class: 'badge official' }, '공식') : null,
            ...(r.badges || []).map((b) => badgeEl(b)),
            r.local ? h('span', { class: 'badge' }, '초안 · 나만 보여요') : ratingChip(r)),
          h('h1', {}, r.name),
          h('div', { class: 'maker' }, '만든 사람 ', h('b', {}, r.maker), r.remixOf ? h('span', { class: 'muted' }, ` · ${r.remixOf.maker}의 "${r.remixOf.name}" 리믹스`) : null),
          h('p', { class: 'desc' }, r.desc || '소개가 없어요.'),
          h('div', { class: 'tags' }, ...(r.tags || []).map((t) => h('span', { class: 'chip static' }, t))),
          h('dl', { class: 'facts' },
            rated ? [h('dt', {}, '랭크전'), h('dd', {}, r.games ? `${r.games}전 ${r.wins}승 ${r.losses}패${r.draws ? ` ${r.draws}무` : ''}${r.rank ? ` · 전체 ${r.rank}위` : ''}` : '아직 없음')] : null,
            h('dt', {}, '블록 수'), h('dd', {}, String(r.blocks ?? countBlocks(r.program))),
            h('dt', {}, '코드 공개'), h('dd', {}, VIS[r.visibility || 'battle']),
            h('dt', {}, '나와의 전적'), h('dd', {}, recs.length ? `${wins}승 ${losses}패` : '아직 없음')),
          r.mine ? rankedPanel(r) : null,
          h('div', { class: 'challenge' },
            h('h3', {}, icon('swords', 18), r.mine ? '연습 상대와 붙여 보기' : '이 로봇에게 도전'),
            h('label', {}, r.mine ? '상대' : '내 로봇', pick),
            h('label', {}, '경기장', mapSel),
            h('button', { class: 'btn primary big', onclick: r.mine ? () => { location.hash = `#/battle?a=${encodeURIComponent(r.id)}&b=${encodeURIComponent(pick.value)}&map=${mapSel.value === 'random' ? 'plain' : mapSel.value}&seed=${Math.floor(Math.random() * 1e6)}`; } : start, disabled: !pool.length }, '도전 시작'),
            !mine.length && !r.mine ? h('p', { class: 'muted small' }, '내 로봇이 없으면 공식 로봇을 빌려 쓸 수 있어요.') : null),
          h('div', { class: 'row-btns' },
            r.local ? null : likeBtn,
            r.mine ? h('a', { class: 'btn', href: '#/edit/' + r.id }, icon('edit', 16), '편집') : null,
            r.program ? h('button', { class: 'btn', onclick: () => showBlocks(r) }, icon('code', 16), '블록 보기') : null,
            r.visibility === 'remix' && !r.mine && r.program ? h('button', { class: 'btn', onclick: () => { const c = remix(r); toast('내 작업실에 복사했어요.'); location.hash = '#/edit/' + c.id; } }, icon('remix', 16), '리믹스') : null)))));

  const stage = new RobotStage(canvas);
  const fit = () => { const b = stageBox.getBoundingClientRect(); stage.resize(Math.max(10, b.width), Math.max(10, b.height)); };
  const ro = new ResizeObserver(fit); ro.observe(stageBox);
  fit();
  stage.setRobot(r.parts, r.colors);
  stage.start();
  cleanup.push(() => { ro.disconnect(); stage.dispose(); });
}

function recentList(r) {
  return h('div', { class: 'recent' },
    h('h3', {}, '최근 랭크전'),
    h('ul', {}, ...r.recent.map((m) => h('li', { onclick: () => (location.hash = '#/match/' + m.id) },
      h('span', { class: 'res ' + m.result }, { win: '승', lose: '패', draw: '무' }[m.result]),
      h('span', { class: 'opp' }, m.side === 0 ? '도전 ' : '방어 ', h('b', {}, m.opp.name)),
      h('span', { class: 'map muted' }, MAPS[m.map]?.name || ''),
      h('span', { class: 'delta ' + (m.delta >= 0 ? 'up' : 'down') }, (m.delta >= 0 ? '+' : '') + m.delta),
      h('span', { class: 'when muted' }, ago(m.created))))));
}

function rankedPanel(r) {
  const draft = getMine(r.id);
  const box = h('div', { class: 'ranked' });
  const draw = () => {
    if (!draft?.published) {
      box.replaceChildren(h('h3', {}, icon('trophy', 18), '랭크전'), h('p', { class: 'muted' }, '갤러리에 올린 로봇만 랭크전에 나갈 수 있어요. 랭크전은 비슷한 레이팅의 로봇과 자동으로 붙어요.'),
        h('button', { class: 'btn primary', onclick: async () => { try { await publishRobot(draft); toast('갤러리에 올렸어요.'); location.reload(); } catch (e) { toast(e.message, 'bad'); } } }, icon('upload', 16), '갤러리에 올리기'));
      return;
    }
    const stale = hasUnpublished(draft);
    const t = tierOf(r.rating || 0);
    box.replaceChildren(...[
      h('h3', {}, icon('trophy', 18), '랭크전'),
      h('div', { class: 'ranked-row' },
        r.placing ? h('div', { class: 'placing-bar' }, h('span', {}, `배치 경기 ${r.games} / 5`), h('div', { class: 'bar' }, h('i', { style: { width: (r.games / 5) * 100 + '%' } })))
          : h('div', { class: 'tier-big', style: { color: t.color } }, h('b', {}, t.name), h('span', {}, String(r.rating))),
        h('p', { class: 'muted small' }, '비슷한 레이팅의 로봇을 골라 서버가 전투를 계산해요. 이기면 오르고, 지면 내려가요.')),
      stale ? h('p', { class: 'stale-note' }, '에디터에서 고친 내용이 아직 서버에 없어요. 랭크전에는 올린 버전이 나가요.',
        h('button', { class: 'btn small', onclick: async () => { try { await publishRobot(draft); toast('고친 내용을 올렸어요.'); location.reload(); } catch (e) { toast(e.message, 'bad'); } } }, '지금 올리기')) : null,
      h('button', { class: 'btn primary big', onclick: go }, '랭크전 시작')].filter(Boolean));
  };
  const go = async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = '상대를 찾는 중…';
    try {
      await ensureSession();
      const d = await api('/ranked', { method: 'POST', body: { robot: r.id } });
      matchCache.set(d.match.id, d);
      location.hash = '#/match/' + d.match.id;
    } catch (err) { toast(err.message, 'bad'); btn.disabled = false; btn.textContent = '랭크전 시작'; }
  };
  draw();
  return box;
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
