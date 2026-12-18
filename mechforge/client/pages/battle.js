// Battle viewer. Three sources, one viewer:
//   #/battle?a&b&map&seed  practice: computed here, or on the server when B's blocks are private
//   #/match/<id>           a ranked match (just played, or a stored one re-computed by the server)
import { h, icon, fmtTime, toast } from '../ui.js';
import { fetchRobot, addRecord, tierOf } from '../store.js';
import { api, matchCache } from '../api.js';
import { Arena3D, SIDE_COLORS } from '../arena3d.js';
import { simulate } from '../../shared/sim.js';
import { MAPS } from '../../shared/parts.js';
import { tipsFor, statRows } from '../tips.js';
import { audioToggles } from '../components.js';
import { jingle } from '../audio.js';
import { applyReward } from '../wallet.js';

const loading = (root, msg) => root.replaceChildren(h('main', { class: 'page-msg' }, h('div', { class: 'spinner' }), h('p', { class: 'muted' }, msg)));
const failed = (root, msg) => root.replaceChildren(h('main', { class: 'page-msg' }, h('h2', {}, msg), h('a', { class: 'btn', href: '#/' }, '갤러리로')));

export async function renderBattle(root, query, cleanup) {
  loading(root, '전투를 계산하는 중…');
  let A, B;
  try { [A, B] = await Promise.all([fetchRobot(query.get('a')), fetchRobot(query.get('b'))]); } catch (e) { return failed(root, e.message || '로봇을 찾을 수 없어요.'); }
  if (cleanup.dead) return;
  if (!A?.program) return failed(root, '내 로봇의 블록을 불러올 수 없어요.');
  const map = MAPS[query.get('map')] ? query.get('map') : 'plain';
  const seed = Number(query.get('seed')) || 1;
  let result;
  try {
    if (B.program) {
      result = simulate({ robots: [A, B], map, seed, trace: [false, false], jitter: query.get('vary') === '1' });
      if (!B.local && !B.mine && !query.get('replay')) api(`/robot/${encodeURIComponent(B.id)}/play`, { method: 'POST' }).catch(() => {});
    } else {
      const d = await api('/challenge', { method: 'POST', body: { mine: { name: A.name, parts: A.parts, program: A.program }, opponent: B.id, map, seed } });
      result = d.result;
    }
  } catch (e) { return failed(root, e.message || '전투를 계산하지 못했어요.'); }
  if (cleanup.dead) return;
  if (!query.get('replay')) addRecord({ a: A.id, b: B.id, map, seed, result: result.winner === 0 ? 'win' : result.winner === 1 ? 'lose' : 'draw', aName: A.name, bName: B.name });
  const again = () => { location.hash = `#/battle?a=${encodeURIComponent(A.id)}&b=${encodeURIComponent(B.id)}&map=${map}&seed=${Math.floor(Math.random() * 1e6)}`; };
  viewer(root, cleanup, {
    result, robots: [A, B], map, mySide: 0, exit: '#/robot/' + encodeURIComponent(B.id),
    actions: [
      A.mine ? h('a', { class: 'btn primary', href: '#/edit/' + encodeURIComponent(A.id) + '?vs=' + encodeURIComponent(B.id) + '&map=' + map + '&seed=' + seed }, icon('edit', 16), '에디터에서 고치기') : null,
      h('button', { class: 'btn', onclick: again }, icon('shuffle', 16), '다른 시드로 재대결'),
    ],
  });
}

export async function renderMatch(root, id, cleanup) {
  let d = matchCache.get(id);
  if (!d) {
    loading(root, '경기 기록을 다시 계산하는 중…');
    try { d = await api('/match/' + encodeURIComponent(id)); matchCache.set(id, d); } catch (e) { return failed(root, e.message || '경기 기록을 찾을 수 없어요.'); }
    if (cleanup.dead) return;
  }
  const { match: m, robots, result } = d;
  const mySide = m.kind === 'test' ? -1 : robots[0]?.mine ? 0 : robots[1]?.mine ? 1 : -1;
  const before = mySide === 1 ? m.beforeB : m.before, after = mySide === 1 ? m.afterB : m.after;
  const delta = after - before;
  const t0 = tierOf(before), t1 = tierOf(after);
  const rating = mySide >= 0 && before != null ? h('div', { class: 'rating-change' },
    m.placing || (robots[mySide].placing && mySide === 0) ? h('span', { class: 'muted' }, `배치 경기 ${Math.min(m.games ?? robots[mySide].games, 5)} / 5`) : null,
    h('span', { class: 'from' }, String(before)), h('span', { class: 'arrow' }, '→'), h('b', { class: 'to', style: { color: t1.color } }, String(after)),
    h('span', { class: 'delta ' + (delta >= 0 ? 'up' : 'down') }, (delta >= 0 ? '+' : '') + delta),
    t0.name !== t1.name ? h('span', { class: 'tier-up', style: { color: t1.color } }, delta > 0 ? `${t1.name} 티어 승급!` : `${t1.name} 티어로 내려갔어요`) : null) : null;
  const mine = mySide >= 0 ? robots[mySide] : null;
  // credits come with the result card, so the balance updates quietly now
  const rw = d.reward && !d.rewardShown ? d.reward : null;
  if (rw) { d.rewardShown = true; applyReward(rw, { quiet: true }); }
  const header = rw && rating ? h('div', { class: 'result-extra' }, rating,
    h('div', { class: 'reward-line' }, icon('coin', 15), h('b', {}, `+${rw.total} 크레딧`), h('span', { class: 'muted' }, rw.gained.filter((g) => g.n > 0).map((g) => `${g.label} ${g.n}`).join(' · ') + (rw.capped ? ' (오늘 랭크전 한도에 닿았어요)' : '')), h('span', { class: 'muted' }, `· 보유 ${rw.credits.toLocaleString()}`))) : rating;
  viewer(root, cleanup, {
    result, robots, map: m.map, mySide, ranked: m.kind === 'ranked', test: m.kind === 'test', tour: m.kind === 'tour', header,
    exit: d.exit || (m.tour ? '#/tournament/' + m.tour : mine ? '#/robot/' + encodeURIComponent(mine.id) : '#/ranking'),
    actions: [
      mine ? h('a', { class: 'btn primary', href: '#/edit/' + encodeURIComponent(mine.id) + (robots[1 - mySide].official ? '?vs=' + encodeURIComponent(robots[1 - mySide].id) + '&map=' + m.map + '&seed=' + m.seed : '') }, icon('edit', 16), '에디터에서 고치기') : null,
      mine && mySide === 0 && m.kind === 'ranked' ? h('button', { class: 'btn', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { const n = await api('/ranked', { method: 'POST', body: { robot: mine.id } }); matchCache.set(n.match.id, n); location.hash = '#/match/' + n.match.id; } catch (err) { toast(err.message, 'bad'); e.currentTarget.disabled = false; }
      } }, icon('trophy', 16), '랭크전 한 판 더') : null,
    ],
  });
}

function viewer(root, cleanup, { result, robots: [A, B], map, mySide, ranked, test, tour, header, actions, exit }) {
  const stageEl = h('div', { class: 'battle-stage' });
  const tagLayer = h('div', { class: 'tag-layer' });
  const side = (r, i) => {
    const hp = h('i'), heat = h('i');
    const el = h('div', { class: `side side-${i}`, style: { '--side': SIDE_COLORS[i] } },
      h('div', { class: 'side-name' }, h('b', {}, r.name), h('span', {}, r.maker || '')),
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

  const last = result.frames.length - 1;
  const playBtn = h('button', { class: 'ctl', title: '재생/일시정지 (Space)' }, icon('pause', 20));
  const slider = h('input', { type: 'range', class: 'timeline', min: 0, max: last, step: 0.1, value: 0 });
  const marks = h('div', { class: 'marks' });
  for (const e of result.events) {
    if (e.k === 'destroyed' || (e.k === 'hit' && e.dmg >= 10) || e.k === 'overheat' || e.k.startsWith('module')) {
      marks.append(h('i', { class: 'mark ' + e.k.split(':')[0], style: { left: (e.t / last) * 100 + '%', '--side': SIDE_COLORS[e.r ?? 0] } }));
    }
  }
  const speeds = [0.5, 1, 2, 4];
  const speedBtns = speeds.map((s) => h('button', { class: 'spd' + (s === 1 ? ' on' : ''), onclick: () => { arena.speed = s; speedBtns.forEach((b, i) => b.classList.toggle('on', speeds[i] === s)); } }, s + '×'));
  const skip = h('button', { class: 'ctl skip', title: '결과 바로 보기', onclick: () => { arena.pause(); arena.seek(last); showResult(); } }, icon('play', 14), icon('play', 14));
  const resultBox = h('div', { class: 'result hidden' });

  root.replaceChildren(h('div', { class: 'battle' },
    stageEl, tagLayer,
    h('div', { class: 'hud-top' },
      h('a', { class: 'icon-btn ghost', href: exit, title: '나가기' }, icon('back', 18)),
      S[0].el, h('div', { class: 'center' }, clock, h('span', { class: 'map-name' }, (ranked ? '랭크전 · ' : test ? '테스트 대전 · ' : tour ? '대회 · ' : '') + MAPS[map].name)), S[1].el),
    h('div', { class: 'hud-bottom' },
      playBtn,
      h('div', { class: 'tl-wrap' }, marks, slider),
      h('div', { class: 'speeds' }, ...speedBtns),
      skip,
      h('button', { class: 'ctl', title: '카메라 되돌리기', onclick: () => arena.resetCamera() }, icon('camera', 18)),
      audioToggles()),
    resultBox));

  const arena = new Arena3D(stageEl, { controls: true, margin: [0.96, 0.74], sound: true });
  arena.load(result, [A, B]);
  const startT = setTimeout(() => arena.play(), 400);

  playBtn.onclick = () => { if (arena.playing) arena.pause(); else arena.play(); };
  slider.oninput = () => { arena.pause(); arena.seek(Number(slider.value)); };
  const key = (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); playBtn.click(); } };
  document.addEventListener('keydown', key);

  arena.onFrame = (t) => {
    const f = result.frames[Math.min(last, Math.floor(t))];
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
    const me = mySide < 0 ? 0 : mySide;
    const outcome = w === -1 ? 'draw' : mySide < 0 ? 'neutral' : w === mySide ? 'win' : 'lose';
    const title = w === -1 ? '무승부' : mySide >= 0 ? (w === mySide ? '승리' : '패배') : `${result.robots[w].name} 승리`;
    const reason = result.reason === 'ko' ? '격파' : '시간 종료 · 남은 HP 비율로 판정';
    const rows = statRows(result);
    const tips = tipsFor(result, me);
    resultBox.replaceChildren(
      h('div', { class: 'result-card ' + outcome },
        h('div', { class: 'result-head' }, h('h2', {}, title), h('span', {}, `${reason} · ${fmtTime(result.ticks)}`)),
        header || null,
        h('table', { class: 'stats' },
          h('thead', {}, h('tr', {}, h('th', {}), h('th', { style: { color: SIDE_COLORS[0] } }, A.name), h('th', { style: { color: SIDE_COLORS[1] } }, B.name))),
          h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h(i ? 'td' : 'th', {}, String(c))))))),
        h('div', { class: 'tips' }, h('h3', {}, `${result.robots[me].name}에게 남기는 메모`), ...tips.map((t) => h('p', { class: 'tip ' + t.kind }, t.text))),
        h('div', { class: 'row-btns' },
          ...actions.filter(Boolean),
          h('button', { class: 'btn', onclick: () => { resultBox.classList.add('hidden'); arena.seek(0); arena.play(); } }, icon('replay', 16), '다시 보기'),
          h('a', { class: 'btn ghost', href: exit }, '나가기'))));
    resultBox.classList.remove('hidden');
    if (outcome === 'win') jingle('win'); else if (outcome === 'lose') jingle('lose');
  }

  cleanup.push(() => { clearTimeout(startT); arena.dispose(); document.removeEventListener('keydown', key); });
}
