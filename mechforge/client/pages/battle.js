// Battle viewer page: computes the battle in the browser and plays it in 3D.
import { h, icon, fmtTime } from '../ui.js';
import { findRobot, addRecord } from '../store.js';
import { Arena3D, SIDE_COLORS } from '../arena3d.js';
import { simulate } from '../../shared/sim.js';
import { MAPS } from '../../shared/parts.js';
import { tipsFor, statRows } from '../tips.js';

export function renderBattle(root, query, cleanup) {
  const A = findRobot(query.get('a')), B = findRobot(query.get('b'));
  if (!A || !B) { root.replaceChildren(h('main', { class: 'page-msg' }, h('h2', {}, '로봇을 찾을 수 없어요.'), h('a', { class: 'btn', href: '#/' }, '갤러리로'))); return; }
  const map = MAPS[query.get('map')] ? query.get('map') : 'plain';
  const seed = Number(query.get('seed')) || 1;
  const result = simulate({ robots: [A, B], map, seed, trace: [false, false] });
  const mineA = !!A.mine;
  if (!query.get('replay')) addRecord({ a: A.id, b: B.id, map, seed, result: result.winner === 0 ? 'win' : result.winner === 1 ? 'lose' : 'draw', aName: A.name, bName: B.name });

  const stageEl = h('div', { class: 'battle-stage' });
  const tagLayer = h('div', { class: 'tag-layer' });
  const side = (r, i) => {
    const hp = h('i'), heat = h('i');
    const el = h('div', { class: `side side-${i}`, style: { '--side': SIDE_COLORS[i] } },
      h('div', { class: 'side-name' }, h('b', {}, r.name), h('span', {}, r.maker)),
      h('div', { class: 'hpbar' }, hp), h('div', { class: 'heatbar' }, heat));
    return { el, hp, heat };
  };
  const S = [side(A, 0), side(B, 1)];
  const clock = h('div', { class: 'clock' }, '1:30');
  const tags = [A, B].map((r, i) => {
    const hp = h('i'), say = h('div', { class: 'say' }), state = h('div', { class: 'state-tag' });
    const el = h('div', { class: 'ntag', style: { '--side': SIDE_COLORS[i] } }, say, h('div', { class: 'ntag-name' }, r.name), h('div', { class: 'ntag-hp' }, hp), state);
    tagLayer.append(el);
    return { el, hp, say, state };
  });

  const playBtn = h('button', { class: 'ctl', title: '재생/일시정지 (Space)' }, icon('pause', 20));
  const slider = h('input', { type: 'range', class: 'timeline', min: 0, max: result.frames.length - 1, step: 0.1, value: 0 });
  const marks = h('div', { class: 'marks' });
  for (const e of result.events) {
    if (e.k === 'destroyed' || (e.k === 'hit' && e.dmg >= 10) || e.k === 'overheat' || e.k.startsWith('module')) {
      const m = h('i', { class: 'mark ' + e.k.split(':')[0], style: { left: (e.t / (result.frames.length - 1)) * 100 + '%', '--side': SIDE_COLORS[e.r ?? 0] } });
      marks.append(m);
    }
  }
  const speeds = [0.5, 1, 2, 4];
  const speedBtns = speeds.map((s) => h('button', { class: 'spd' + (s === 1 ? ' on' : ''), onclick: () => { arena.speed = s; speedBtns.forEach((b, i) => b.classList.toggle('on', speeds[i] === s)); } }, s + '×'));
  const resultBox = h('div', { class: 'result hidden' });

  root.replaceChildren(h('div', { class: 'battle' },
    stageEl, tagLayer,
    h('div', { class: 'hud-top' },
      h('a', { class: 'icon-btn ghost', href: '#/robot/' + encodeURIComponent(B.id), title: '나가기' }, icon('back', 18)),
      S[0].el, h('div', { class: 'center' }, clock, h('span', { class: 'map-name' }, MAPS[map].name)), S[1].el),
    h('div', { class: 'hud-bottom' },
      playBtn,
      h('div', { class: 'tl-wrap' }, marks, slider),
      h('div', { class: 'speeds' }, ...speedBtns),
      h('button', { class: 'ctl', title: '카메라 되돌리기', onclick: () => arena.resetCamera() }, icon('camera', 18))),
    resultBox));

  const arena = new Arena3D(stageEl, { controls: true, margin: [0.96, 0.74] });
  arena.load(result, [A, B]);
  setTimeout(() => arena.play(), 400);

  playBtn.onclick = () => { if (arena.playing) arena.pause(); else arena.play(); };
  slider.oninput = () => { arena.pause(); arena.seek(Number(slider.value)); };
  const key = (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); playBtn.click(); } };
  document.addEventListener('keydown', key);

  arena.onFrame = (t) => {
    const f = result.frames[Math.min(result.frames.length - 1, Math.floor(t))];
    playBtn.replaceChildren(icon(arena.playing ? 'pause' : 'play', 20));
    if (document.activeElement !== slider) slider.value = t;
    clock.textContent = fmtTime(1800 - t);
    f.r.forEach((r, i) => {
      const max = result.robots[i].maxHp, k = Math.max(0, r[4]) / max;
      S[i].hp.style.width = k * 100 + '%';
      S[i].el.classList.toggle('low', k < 0.3);
      S[i].heat.style.width = Math.min(100, r[5]) + '%';
      S[i].heat.classList.toggle('over', !!r[6]);
      const tg = tags[i], p = arena.screenPos(i);
      if (p && p.visible) { tg.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`; tg.el.style.display = ''; } else tg.el.style.display = 'none';
      tg.hp.style.width = k * 100 + '%';
      tg.say.textContent = r[8] || ''; tg.say.style.display = r[8] ? '' : 'none';
      const st = r[9] >= 0 ? result.robots[i].states[r[9]] : '';
      tg.state.textContent = st || ''; tg.state.style.display = st ? '' : 'none';
    });
  };
  arena.onEnd = () => showResult();

  function showResult() {
    const w = result.winner;
    const title = w === -1 ? '무승부' : mineA ? (w === 0 ? '승리' : '패배') : `${result.robots[w].name} 승리`;
    const reason = result.reason === 'ko' ? '격파' : '시간 종료 · 남은 HP 비율로 판정';
    const rows = statRows(result);
    const tips = tipsFor(result, 0);
    const again = () => { location.hash = `#/battle?a=${encodeURIComponent(A.id)}&b=${encodeURIComponent(B.id)}&map=${map}&seed=${Math.floor(Math.random() * 1e6)}`; };
    resultBox.replaceChildren(
      h('div', { class: 'result-card ' + (w === -1 ? 'draw' : (mineA ? (w === 0 ? 'win' : 'lose') : 'neutral')) },
        h('div', { class: 'result-head' }, h('h2', {}, title), h('span', {}, `${reason} · ${fmtTime(result.ticks)}`)),
        h('table', { class: 'stats' },
          h('thead', {}, h('tr', {}, h('th', {}), h('th', { style: { color: SIDE_COLORS[0] } }, A.name), h('th', { style: { color: SIDE_COLORS[1] } }, B.name))),
          h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h(i ? 'td' : 'th', {}, String(c))))))),
        h('div', { class: 'tips' }, h('h3', {}, `${A.name}에게 남기는 메모`), ...tips.map((t) => h('p', { class: 'tip ' + t.kind }, t.text))),
        h('div', { class: 'row-btns' },
          A.mine ? h('a', { class: 'btn primary', href: '#/edit/' + encodeURIComponent(A.id) + '?vs=' + encodeURIComponent(B.id) + '&map=' + map + '&seed=' + seed }, icon('edit', 16), '에디터에서 고치기') : null,
          h('button', { class: 'btn', onclick: () => { resultBox.classList.add('hidden'); arena.seek(0); arena.play(); } }, icon('replay', 16), '다시 보기'),
          h('button', { class: 'btn', onclick: again }, icon('shuffle', 16), '다른 시드로 재대결'),
          h('a', { class: 'btn ghost', href: '#/robot/' + encodeURIComponent(B.id) }, '나가기'))));
    resultBox.classList.remove('hidden');
  }

  cleanup.push(() => { arena.dispose(); document.removeEventListener('keydown', key); });
}
