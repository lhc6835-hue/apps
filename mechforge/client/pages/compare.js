// Version comparison: a saved version and the current blocks each play the
// same set of battles (same opponents, maps, seeds and sides) in a worker,
// then the page shows whether the change really helped.
import { h, icon, modal, toast } from '../ui.js';
import { versions, snapshot, sameAsVersion, renameVersion, deleteVersion, localOfficial, myRobots } from '../store.js';
import { countBlocks } from '../../shared/compile.js';
import { MAPS } from '../../shared/parts.js';
import { ask, askText } from '../widgets.js';

const ROUNDS = [20, 50, 100];
const pct = (x) => Math.round(x * 100) + '%';
const when = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

// same games for both versions: maps rotate, sides alternate, seeds are fixed
export function makeGames(oppCount, rounds) {
  const maps = Object.keys(MAPS), games = [];
  for (let o = 0; o < oppCount; o++) {
    for (let k = 0; k < rounds; k++) games.push({ opp: o, map: maps[(k >> 1) % maps.length], side: k % 2, seed: 1000 + k * 7919 + o * 131 });
  }
  return games;
}

// win rate, paired difference and a plain verdict
export function summarize(results, games, oppCount) {
  const per = (v) => {
    const rows = results.map((r) => r[v]);
    const sum = (f) => rows.reduce((a, x) => a + f(x), 0);
    const wins = rows.filter((x) => x.res === 1), n = rows.length;
    const shots = sum((x) => x.shots);
    return {
      w: wins.length, d: rows.filter((x) => x.res === 0.5).length, l: rows.filter((x) => x.res === 0).length,
      rate: sum((x) => x.res) / n,
      dmg: sum((x) => x.dmg) / n, taken: sum((x) => x.taken) / n,
      acc: shots ? sum((x) => x.hits) / shots : 0,
      winSec: wins.length ? wins.reduce((a, x) => a + x.sec, 0) / wins.length : null,
      over: sum((x) => x.overheats) / n, cpu: sum((x) => x.cpuOver) / n,
    };
  };
  const A = per(0), B = per(1);
  const diffs = results.map((r) => r[1].res - r[0].res), n = diffs.length;
  const mean = diffs.reduce((a, x) => a + x, 0) / n;
  const sd = Math.sqrt(diffs.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, n - 1));
  const z = sd > 0 ? mean / (sd / Math.sqrt(n)) : mean === 0 ? 0 : Math.sign(mean) * 99;
  const same = results.every((r) => JSON.stringify(r[0]) === JSON.stringify(r[1]));
  const byOpp = [];
  for (let o = 0; o < oppCount; o++) {
    const idx = games.map((g, i) => (g.opp === o ? i : -1)).filter((i) => i >= 0);
    const rate = (v) => idx.reduce((a, i) => a + results[i][v].res, 0) / idx.length;
    const wdl = (v) => [1, 0.5, 0].map((x) => idx.filter((i) => results[i][v].res === x).length);
    byOpp.push({ o, a: rate(0), b: rate(1), wa: wdl(0), wb: wdl(1) });
  }
  const changed = games.map((g, i) => ({ g, i, a: results[i][0].res, b: results[i][1].res })).filter((x) => x.a !== x.b);
  let verdict;
  const B_minus_A = B.rate - A.rate, changedCount = changed.length;
  if (same) verdict = { kind: 'same', title: '모든 판의 결과가 똑같아요', text: '바꾼 부분이 이 상대들과의 전투에는 영향을 주지 않았어요. 실행되지 않는 블록을 고쳤거나, 이 상황이 전투에서 나오지 않았을 수 있어요.' };
  else if (Math.abs(B_minus_A) < 0.03) verdict = { kind: 'even', title: '거의 차이가 없어요', text: `결과가 바뀐 판은 ${changedCount}판 있지만, 승률 차이가 3%p보다 작아서 거의 같다고 봐도 돼요.` };
  else if (z >= 2) verdict = { kind: 'good', title: '확실히 좋아졌어요', text: '같은 조건에서 꾸준히 더 이겼어요. 이 정도 차이면 우연일 가능성은 낮아요(약 95% 기준).' };
  else if (z >= 1) verdict = { kind: 'maybe-good', title: '좋아진 것 같아요', text: '더 이긴 판이 많지만 아직 우연일 수도 있어요. 판 수를 늘려서 한 번 더 확인해 보세요.' };
  else if (z <= -2) verdict = { kind: 'bad', title: '오히려 나빠졌어요', text: '같은 조건에서 꾸준히 더 졌어요. 아래 "결과가 바뀐 판"을 보고 어디서 달라졌는지 확인해 보세요.' };
  else if (z <= -1) verdict = { kind: 'maybe-bad', title: '나빠진 것 같아요', text: '진 판이 더 많지만 아직 우연일 수도 있어요. 판 수를 늘려서 한 번 더 확인해 보세요.' };
  else verdict = { kind: 'even', title: '뚜렷한 차이는 없어요', text: '이긴 판과 진 판이 비슷하게 바뀌었어요. 승률 차이는 우연일 수 있어요.' };
  return { A, B, mean, z, verdict, byOpp, changed, n };
}

export function openCompare(robot, { onRestore }) {
  let worker = null, job = 0;
  const stop = () => { if (worker) { worker.terminate(); worker = null; } };
  snapshot(robot); // the state before any new edits is always available

  const opponents = [...localOfficial(), ...myRobots().filter((r) => r.id !== robot.id)];
  const picked = new Set(opponents.filter((o) => o.official).slice(0, 3).map((o) => o.id));
  let rounds = 50;
  let baseId = null;

  const listEl = h('ul', { class: 'ver-list' });
  const labelIn = h('input', { class: 'search', placeholder: '버전 이름 (예: 회피 추가)', maxlength: 24 });
  const baseLbl = h('b', {});
  const startBtn = h('button', { class: 'btn primary' }, icon('play', 16), '비교 시작');
  const prog = h('div', { class: 'bar hidden' }, h('i', { style: { width: '0%' } }));
  const out = h('div', { class: 'cmp-out' });
  const hint = h('p', { class: 'muted small hidden' }, '기준 버전이 지금 블록과 같아요. 블록을 고친 뒤 다시 열면 바뀐 점을 비교할 수 있어요.');
  const roundBtns = ROUNDS.map((n) => h('button', { class: 'tab' + (n === rounds ? ' on' : ''), onclick: () => { rounds = n; roundBtns.forEach((b, i) => b.classList.toggle('on', ROUNDS[i] === n)); updateNote(); } }, n + '판'));
  const note = h('p', { class: 'muted small' });
  const updateNote = () => { note.textContent = `상대마다 ${rounds}판씩, 모두 ${picked.size * rounds}판을 두 버전이 똑같은 조건으로 싸워요. 판마다 맵, 진영, 출발 위치가 조금씩 달라요.`; };
  const oppChips = h('div', { class: 'chips' }, ...opponents.map((o) => {
    const b = h('button', { class: 'chip' + (picked.has(o.id) ? ' on' : ''), onclick: () => {
      if (picked.has(o.id)) { if (picked.size > 1) picked.delete(o.id); } else if (picked.size < 6) picked.add(o.id); else toast('상대는 6개까지 고를 수 있어요.');
      b.classList.toggle('on', picked.has(o.id)); updateNote();
    } }, (o.official ? '' : '내 로봇 · ') + o.name);
    return b;
  }));
  updateNote();

  function drawList() {
    const list = versions(robot.id);
    if (!list.find((v) => v.id === baseId)) baseId = (list.find((v) => !sameAsVersion(robot, v)) || list[0])?.id || null;
    const base = list.find((v) => v.id === baseId);
    baseLbl.textContent = base ? `${base.label} · ${when(base.at)}` : '없음';
    startBtn.disabled = !base || sameAsVersion(robot, base);
    hint.classList.toggle('hidden', !startBtn.disabled);
    listEl.replaceChildren(...list.map((v) => {
      const cur = sameAsVersion(robot, v);
      return h('li', { class: 'ver' + (v.id === baseId ? ' on' : ''), onclick: () => { baseId = v.id; drawList(); } },
        h('div', { class: 'ver-main' },
          h('b', {}, v.label), cur ? h('span', { class: 'ver-tag' }, '지금과 같음') : null,
          h('span', { class: 'muted small' }, `${when(v.at)} · 블록 ${countBlocks(v.program)}개`)),
        h('div', { class: 'ver-act' },
          cur ? null : h('button', { class: 'icon-btn', title: '이 버전으로 되돌리기 (지금 블록은 자동 저장돼요)', onclick: async (e) => { e.stopPropagation(); if (!(await ask(`"${v.label}" 버전으로 되돌릴까요? 지금 블록은 버전 목록에 남아요.`, { title: '버전 되돌리기', ok: '되돌리기' }))) return; snapshot(robot); onRestore(v); drawList(); out.replaceChildren(h('p', { class: 'muted small' }, '블록이 바뀌었어요. 다시 비교해 보세요.')); toast('되돌렸어요.'); } }, icon('replay', 15)),
          h('button', { class: 'icon-btn', title: '이름 바꾸기', onclick: async (e) => { e.stopPropagation(); const t = await askText('버전 이름', v.label, { maxlength: 24, ok: '바꾸기' }); if (t && t.trim()) { renameVersion(robot.id, v.id, t.trim().slice(0, 24)); drawList(); } } }, icon('edit', 15)),
          h('button', { class: 'icon-btn', title: '삭제', onclick: async (e) => { e.stopPropagation(); if (!(await ask(`"${v.label}" 버전을 지울까요?`, { title: '버전 삭제', ok: '지우기', danger: true }))) return; deleteVersion(robot.id, v.id); drawList(); } }, icon('trash', 15))));
    }));
    if (!list.length) listEl.append(h('li', { class: 'muted small' }, '저장된 버전이 없어요.'));
  }

  startBtn.onclick = () => {
    const base = versions(robot.id).find((v) => v.id === baseId);
    if (!base) return;
    const opps = opponents.filter((o) => picked.has(o.id));
    const games = makeGames(opps.length, rounds);
    const A = { name: robot.name, parts: base.parts, program: base.program };
    const B = { name: robot.name, parts: robot.parts, program: robot.program };
    stop();
    worker = new Worker('/bench.js');
    const my = ++job;
    startBtn.disabled = true; startBtn.lastChild.textContent = '싸우는 중…';
    prog.classList.remove('hidden'); prog.firstChild.style.width = '0%';
    out.replaceChildren();
    const t0 = performance.now();
    worker.onmessage = ({ data }) => {
      if (data.job !== my) return;
      if (data.progress != null) prog.firstChild.style.width = pct(data.progress);
      if (data.done) {
        stop(); prog.classList.add('hidden');
        startBtn.disabled = false; startBtn.lastChild.textContent = '다시 비교';
        drawResult(summarize(data.results, games, opps.length), opps, games, base, (performance.now() - t0) / 1000);
      }
    };
    worker.onerror = (e) => { stop(); prog.classList.add('hidden'); startBtn.disabled = false; startBtn.lastChild.textContent = '비교 시작'; toast('비교 중 오류가 났어요: ' + (e.message || ''), 'bad'); };
    worker.postMessage({ job: my, versions: [A, B], opponents: opps, games });
  };

  function drawResult(S, opps, games, base, secs) {
    const d = S.B.rate - S.A.rate;
    const sign = (x) => (x > 0 ? '+' : '') + Math.round(x * 100) + '%p';
    // metric rows: higher is better unless low
    const M = [
      ['평균 준 피해', (s) => s.dmg, (x) => x.toFixed(1), 1],
      ['평균 받은 피해', (s) => s.taken, (x) => x.toFixed(1), -1],
      ['명중률', (s) => s.acc, pct, 1],
      ['이긴 판 평균 시간', (s) => s.winSec, (x) => (x == null ? '-' : x.toFixed(1) + '초'), -1],
      ['판당 과열', (s) => s.over, (x) => x.toFixed(1) + '회', -1],
      ['판당 계산량 초과', (s) => s.cpu, (x) => x.toFixed(1) + '번', -1],
    ];
    const cls = (a, b, dir) => (a == null || b == null || Math.abs(a - b) < 1e-9 ? '' : (b - a) * dir > 0 ? 'up' : 'down');
    const rc = (x) => (x === 0.5 ? 'rd' : 'r' + x);
    const res = (x) => (x === 1 ? '승' : x === 0 ? '패' : '무');
    const link = (g) => {
      const o = opps[g.opp];
      const [a, b] = g.side === 0 ? [robot.id, o.id] : [o.id, robot.id];
      return `#/battle?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}&map=${g.map}&seed=${g.seed}&vary=1`;
    };
    out.replaceChildren(
      h('div', { class: 'verdict-card ' + S.verdict.kind },
        h('div', { class: 'vc-rates' },
          h('div', {}, h('span', {}, '기준'), h('b', {}, pct(S.A.rate))),
          h('span', { class: 'vc-arrow' }, '→'),
          h('div', {}, h('span', {}, '지금'), h('b', {}, pct(S.B.rate))),
          h('em', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, sign(d))),
        h('h4', {}, S.verdict.title),
        h('p', {}, S.verdict.text),
        h('p', { class: 'muted small' }, `기준: ${base.label} · ${S.n}판 · ${secs.toFixed(1)}초 걸림 · 승률은 무승부를 반 승으로 쳐요.`)),
      h('h4', { class: 'cmp-h' }, '상대별 결과'),
      h('table', { class: 'stats cmp-table' },
        h('thead', {}, h('tr', {}, h('th', {}, '상대'), h('th', {}, '기준 (승-무-패)'), h('th', {}, '지금 (승-무-패)'), h('th', {}, '변화'))),
        h('tbody', {}, ...S.byOpp.map((r) => h('tr', {},
          h('th', {}, opps[r.o].name),
          h('td', {}, `${pct(r.a)} (${r.wa.join('-')})`),
          h('td', {}, `${pct(r.b)} (${r.wb.join('-')})`),
          h('td', { class: r.b > r.a ? 'up' : r.b < r.a ? 'down' : '' }, sign(r.b - r.a)))))),
      h('h4', { class: 'cmp-h' }, '전투 내용'),
      h('table', { class: 'stats cmp-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '기준'), h('th', {}, '지금'))),
        h('tbody', {}, ...M.map(([label, f, fmt, dir]) => h('tr', {},
          h('th', {}, label), h('td', {}, fmt(f(S.A))), h('td', { class: cls(f(S.A), f(S.B), dir) }, fmt(f(S.B))))))),
      h('h4', { class: 'cmp-h' }, `결과가 바뀐 판 ${S.changed.length}개`),
      S.changed.length ? h('ul', { class: 'changed' }, ...S.changed.slice(0, 12).map((c) => h('li', {},
        h('span', {}, `${opps[c.g.opp].name} · ${MAPS[c.g.map].name} · ${c.g.side === 0 ? '왼쪽' : '오른쪽'} 진영`),
        h('span', { class: 'chg' }, h('i', { class: rc(c.a) }, res(c.a)), ' → ', h('i', { class: rc(c.b) }, res(c.b))),
        h('a', { class: 'btn ghost small', href: link(c.g), title: '지금 버전으로 이 판을 다시 봐요' }, icon('play', 13), '보기'))))
        : h('p', { class: 'muted small' }, '두 버전의 승패가 모든 판에서 같았어요.'),
      S.changed.length > 12 ? h('p', { class: 'muted small' }, `처음 12개만 보여요.`) : null);
  }

  const body = h('div', { class: 'cmp' },
    h('section', { class: 'cmp-side' },
      h('h4', {}, '저장된 버전'),
      h('p', { class: 'muted small' }, '에디터를 열 때, 갤러리에 올릴 때 자동으로 저장돼요. 눌러서 비교할 기준으로 골라요. 이 브라우저에만 저장돼요.'),
      h('div', { class: 'save-row' }, labelIn, h('button', { class: 'btn', onclick: () => {
        if (versions(robot.id)[0] && sameAsVersion(robot, versions(robot.id)[0]) && !labelIn.value.trim()) { toast('지금 블록은 이미 저장돼 있어요.'); return; }
        snapshot(robot, labelIn.value.trim() || '직접 저장'); labelIn.value = ''; drawList(); toast('지금 버전을 저장했어요.');
      } }, '지금 버전 저장')),
      listEl),
    h('section', { class: 'cmp-main' },
      h('div', { class: 'cmp-vs' }, h('span', {}, '기준'), baseLbl, h('span', { class: 'vs-x' }, 'vs'), h('b', {}, '지금 블록')),
      h('div', { class: 'field' }, '상대 (최대 6개)', oppChips),
      h('div', { class: 'field' }, '상대마다', h('div', { class: 'tabs' }, ...roundBtns)),
      note,
      h('div', { class: 'cmp-run' }, startBtn, prog),
      hint,
      out));
  drawList();
  modal('버전 비교', body, { wide: true, onClose: stop });
}
