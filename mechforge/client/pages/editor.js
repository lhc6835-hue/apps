// Block editor with a live 3D preview: every change re-runs the battle, and
// the blocks that ran at the viewed tick light up.
import { h, icon, modal, toast, fmtTime } from '../ui.js';
import { getMine, saveRobot, localOfficial, myRobots, PALETTES, publishRobot, unpublishRobot } from '../store.js';
import { Blockly, toolbox, theme, registerVariableCategory, live } from '../blocks.js';
import { Arena3D, SIDE_COLORS } from '../arena3d.js';
import { RobotStage } from '../robot3d.js';
import { simulate } from '../../shared/sim.js';
import { compileProgram, SENSORS, countBlocks } from '../../shared/compile.js';
import { toMechScript } from '../../shared/mechscript.js';
import { PARTS, SLOT_NAMES, MAPS, weightOf } from '../../shared/parts.js';
import { tipsFor, statRows } from '../tips.js';
import { logo } from '../ui.js';

const TAGS = ['돌격형', '회피형', '저격형', '방어형', '상태 머신', '실험작'];

export function renderEditor(root, id, query, cleanup) {
  const robot = getMine(id);
  if (!robot) { location.hash = '#/robot/' + encodeURIComponent(id); return; }
  const opponents = [...localOfficial(), ...myRobots().filter((m) => m.id !== robot.id)];
  let oppId = opponents.find((o) => o.id === query.get('vs')) ? query.get('vs') : 'off-rusher';
  let mapId = MAPS[query.get('map')] ? query.get('map') : 'plain';
  let seed = Number(query.get('seed')) || 7;
  let result = null, compiled = null, lastTick = -1, lit = new Set();

  // ---- header ----
  const pubBtn = h('button', { class: 'btn', onclick: () => openPublish() }, icon('upload', 16), h('span', {}, robot.published ? '공개 설정' : '갤러리에 올리기'));
  const nameIn = h('input', { class: 'name-input', value: robot.name, maxlength: 24, oninput: () => { robot.name = nameIn.value.trim() || '이름 없는 로봇'; persist(); } });
  const saved = h('span', { class: 'saved' }, '저장됨');
  const header = h('header', { class: 'topbar editor-bar' },
    logo(),
    h('a', { class: 'icon-btn ghost', href: '#/', title: '갤러리로' }, icon('back', 18)),
    nameIn, saved,
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn', onclick: () => openHardware() }, icon('wrench', 16), '하드웨어'),
    pubBtn,
    h('a', { class: 'btn primary', href: '#/robot/' + encodeURIComponent(robot.id) }, icon('swords', 16), '도전하러 가기'));

  // ---- side panel ----
  const stageEl = h('div', { class: 'preview-stage' });
  const miniHud = h('div', { class: 'mini-hud' });
  const verdict = h('div', { class: 'verdict' });
  const playBtn = h('button', { class: 'ctl small' }, icon('pause', 16));
  const slider = h('input', { type: 'range', class: 'timeline', min: 0, max: 1, step: 0.1, value: 0 });
  const timeLbl = h('span', { class: 'time' }, '0:00');
  const oppSel = h('select', { class: 'select', onchange: () => { oppId = oppSel.value; run(true); } }, ...opponents.map((o) => h('option', { value: o.id, selected: o.id === oppId }, (o.official ? '' : '[내 로봇] ') + o.name)));
  const mapSel = h('select', { class: 'select', onchange: () => { mapId = mapSel.value; run(true); } }, ...Object.entries(MAPS).map(([k, m]) => h('option', { value: k, selected: k === mapId }, m.name)));
  const seedBtn = h('button', { class: 'icon-btn', title: '다른 시드로 다시 (같은 시드는 항상 같은 결과)', onclick: () => { seed = Math.floor(Math.random() * 1e6); run(true); } }, icon('shuffle', 16));
  const tabBodies = { watch: h('div', { class: 'tab-body' }), notes: h('div', { class: 'tab-body' }), code: h('div', { class: 'tab-body' }) };
  const tabBtns = {};
  let curTab = 'watch';
  const setTab = (t) => { curTab = t; for (const k in tabBodies) { tabBodies[k].style.display = k === t ? '' : 'none'; tabBtns[k].classList.toggle('on', k === t); } if (t === 'code') drawCode(); };
  for (const [k, label] of [['watch', '관찰'], ['notes', '메모'], ['code', 'MechScript']]) tabBtns[k] = h('button', { class: 'tab', onclick: () => setTab(k) }, label);

  const blocklyBox = h('div', { class: 'blockly-box' });
  const footer = h('div', { class: 'ws-footer' });

  root.replaceChildren(h('div', { class: 'editor' },
    header,
    h('div', { class: 'editor-main' },
      h('div', { class: 'ws-col' }, blocklyBox, footer),
      h('aside', { class: 'side-panel' },
        h('div', { class: 'preview' }, stageEl, miniHud, verdict),
        h('div', { class: 'pb-row' }, playBtn, slider, timeLbl,
          h('button', { class: 'icon-btn', title: '처음부터', onclick: () => { arena.seek(0); arena.play(); } }, icon('replay', 16))),
        h('div', { class: 'match-row' }, h('label', {}, '상대', oppSel), h('label', {}, '맵', mapSel), seedBtn),
        h('div', { class: 'tabs small' }, ...Object.values(tabBtns)),
        ...Object.values(tabBodies)))));
  setTab('watch');

  // ---- blockly ----
  const ws = Blockly.inject(blocklyBox, {
    toolbox, theme, renderer: 'mechforge', trashcan: true, sounds: false, media: '/media/',
    grid: { spacing: 24, length: 2, colour: '#232c3d', snap: false },
    zoom: { controls: true, wheel: true, startScale: 0.9, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  registerVariableCategory(ws);
  Blockly.serialization.workspaces.load(robot.program, ws);
  let timer = null;
  ws.addChangeListener((e) => {
    if (e.isUiEvent || e.type === Blockly.Events.FINISHED_LOADING) return;
    saved.textContent = '변경됨'; saved.classList.add('dirty');
    clearTimeout(timer);
    timer = setTimeout(() => { robot.program = Blockly.serialization.workspaces.save(ws); persist(); run(false); }, 380);
  });

  // ---- arena ----
  const arena = new Arena3D(stageEl, { controls: true });
  playBtn.onclick = () => (arena.playing ? arena.pause() : arena.play());
  slider.oninput = () => { arena.pause(); arena.seek(Number(slider.value)); };
  arena.onFrame = (t) => onFrame(t);

  function persist() { saveRobot(robot); saved.textContent = '저장됨'; saved.classList.remove('dirty'); }

  function run(restartView) {
    const opp = opponents.find((o) => o.id === oppId) || opponents[0];
    compiled = compileProgram(robot.program);
    const t0 = performance.now();
    result = simulate({ robots: [robot, opp], map: mapId, seed, trace: [true, false] });
    const ms = performance.now() - t0;
    const keep = !restartView && arena.result ? Math.min(arena.t, result.frames.length - 1) : 0;
    arena.load(result, [robot, opp]);
    slider.max = result.frames.length - 1;
    lastTick = -1;
    if (keep > 0) arena.seek(keep);
    arena.play();
    const w = result.winner;
    verdict.className = 'verdict ' + (w === 0 ? 'win' : w === 1 ? 'lose' : 'draw');
    verdict.textContent = (w === 0 ? '승리' : w === 1 ? '패배' : '무승부') + ` · ${result.reason === 'ko' ? '격파' : '판정'} ${fmtTime(result.ticks)}`;
    miniHud.replaceChildren(...[robot, opp].map((r, i) => h('div', { class: 'mini-side', style: { '--side': SIDE_COLORS[i] } }, h('span', {}, r.name), h('div', { class: 'hpbar' }, h('i')))));
    const n = countBlocks(robot.program);
    footer.replaceChildren(
      h('span', {}, `블록 ${n}개`),
      h('span', {}, `코드 ${compiled.code.length}줄`),
      h('span', {}, `틱당 최대 ${PARTS.cpu[robot.parts.cpu].cycles} 사이클`),
      h('span', { class: 'muted' }, `계산 ${ms.toFixed(1)}ms · 시드 ${seed}`),
      compiled.warnings.length ? h('span', { class: 'warn' }, `경고 ${compiled.warnings.length}`) : h('span', { class: 'ok' }, icon('check', 13), '문제 없음'));
    drawNotes();
    if (curTab === 'code') drawCode();
  }

  function onFrame(t) {
    playBtn.replaceChildren(icon(arena.playing ? 'pause' : 'play', 16));
    if (document.activeElement !== slider) slider.value = t;
    timeLbl.textContent = fmtTime(t);
    const tick = Math.min(result.frames.length - 1, Math.floor(t));
    const f = result.frames[tick];
    [...miniHud.querySelectorAll('.hpbar i')].forEach((el, i) => (el.style.width = (Math.max(0, f.r[i][4]) / result.robots[i].maxHp) * 100 + '%'));
    if (tick === lastTick) return;
    lastTick = tick;
    const tr = result.traces[0][tick];
    if (!tr) return;
    // light up the blocks that ran this tick
    const ids = new Set(tr.ran.map((i) => result.robots[0].idList[i]));
    for (const bid of lit) if (!ids.has(bid)) ws.getBlockById(bid)?.getSvgRoot()?.classList.remove('mf-ran', 'mf-ran-c');
    for (const bid of ids) if (!lit.has(bid)) {
      const blk = ws.getBlockById(bid);
      if (!blk) continue;
      const container = blk.inputList.some((inp) => inp.type === Blockly.inputs.inputTypes.STATEMENT);
      blk.getSvgRoot()?.classList.add(container ? 'mf-ran-c' : 'mf-ran');
    }
    lit = ids;
    live.sensors = tr.sens; live.tick = tick;
    if (curTab === 'watch') drawWatch(tr, tick);
  }

  function drawWatch(tr, tick) {
    const R = result.robots[0];
    const vars = R.varNames.map((n, i) => [n, tr.vars[i]]).filter(([n]) => !n.startsWith('#'));
    const pct = Math.min(100, (tr.used / tr.cap) * 100);
    tabBodies.watch.replaceChildren(...[
      h('div', { class: 'watch-head' },
        h('span', {}, `${(tick / 20).toFixed(2)}초 · 틱 ${tick}`),
        h('span', { class: 'state-pill' }, tr.state >= 0 ? `상태: ${R.states[tr.state]}` : '상태 없음')),
      h('div', { class: 'cpu' }, h('span', {}, 'CPU'), h('div', { class: 'bar' + (tr.logs.includes('cpu') ? ' over' : '') }, h('i', { style: { width: pct + '%' } })), h('b', {}, `${tr.used} / ${tr.cap}`)),
      vars.length || Object.keys(tr.mem).length ? h('div', { class: 'kv-title' }, '변수와 기억') : null,
      h('div', { class: 'kv' }, ...vars.map(([n, v]) => kv(n, v)), ...Object.entries(tr.mem).map(([k, v]) => kv('기억 ' + k, v))),
      h('div', { class: 'kv-title' }, '센서'),
      h('div', { class: 'kv sensors' }, ...Object.entries(SENSORS).map(([k, s]) => kv(s.label, s.kind === 'bool' ? (tr.sens[k] ? '참' : '거짓') : tr.sens[k], s.kind === 'bool' && tr.sens[k] ? 'on' : '')))].filter(Boolean));
  }
  const kv = (k, v, cls = '') => h('div', { class: 'kv-row ' + cls }, h('span', {}, k), h('b', {}, typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v)));

  function drawNotes() {
    const tips = tipsFor(result, 0);
    const rows = statRows(result);
    tabBodies.notes.replaceChildren(
      ...tips.map((t) => h('p', { class: 'tip ' + t.kind }, t.text)),
      h('table', { class: 'stats small' },
        h('thead', {}, h('tr', {}, h('th'), h('th', { style: { color: SIDE_COLORS[0] } }, '나'), h('th', { style: { color: SIDE_COLORS[1] } }, '상대'))),
        h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h(i ? 'td' : 'th', {}, String(c))))))));
  }
  function drawCode() { tabBodies.code.replaceChildren(h('pre', { class: 'mechscript' }, toMechScript(robot.program))); }

  // ---- hardware ----
  function openHardware() {
    const draft = { parts: { ...robot.parts }, colors: { ...robot.colors } };
    const canvas = h('canvas', { class: 'hw-canvas', width: 360, height: 300 });
    const stage = new RobotStage(canvas);
    stage.resize(360, 300);
    const weightBar = h('div', { class: 'weight' });
    const slots = h('div', { class: 'hw-slots' });
    const draw = () => {
      const w = weightOf(draft.parts), cap = PARTS.chassis[draft.parts.chassis].cap;
      weightBar.replaceChildren(h('span', {}, '무게'), h('div', { class: 'bar' + (w > cap ? ' over' : '') }, h('i', { style: { width: Math.min(100, (w / cap) * 100) + '%' } })), h('b', {}, `${w} / ${cap}`));
      slots.replaceChildren(...Object.keys(SLOT_NAMES).map((slot) => h('div', { class: 'hw-slot' },
        h('h4', {}, SLOT_NAMES[slot]),
        h('div', { class: 'hw-opts' }, ...Object.entries(PARTS[slot]).map(([k, p]) => {
          const test = { ...draft.parts, [slot]: k };
          const ok = weightOf(test) <= PARTS.chassis[test.chassis].cap;
          return h('button', { class: 'hw-opt' + (draft.parts[slot] === k ? ' on' : '') + (ok ? '' : ' heavy'), onclick: () => { draft.parts[slot] = k; stage.setRobot(draft.parts, draft.colors); draw(); } },
            h('b', {}, p.name), h('span', {}, p.desc), slot !== 'chassis' ? h('em', {}, `무게 ${p.w}`) : h('em', {}, `HP ${p.hp}`));
        })))));
    };
    const colorRow = h('div', { class: 'colors' },
      ...['main', 'sub', 'glow'].map((k) => h('label', {}, { main: '주 색', sub: '보조 색', glow: '발광' }[k], h('input', { type: 'color', value: draft.colors[k], oninput: (e) => { draft.colors[k] = e.target.value; stage.setRobot(draft.parts, draft.colors); } }))),
      h('div', { class: 'swatches' }, ...PALETTES.map((p) => h('button', { class: 'swatch', style: { background: `linear-gradient(135deg, ${p.main} 60%, ${p.glow} 60%)` }, onclick: () => { Object.assign(draft.colors, p); stage.setRobot(draft.parts, draft.colors); colorRow.querySelectorAll('input').forEach((el, i) => (el.value = draft.colors[['main', 'sub', 'glow'][i]])); } }))));
    const apply = () => {
      if (weightOf(draft.parts) > PARTS.chassis[draft.parts.chassis].cap) { toast('무게 한도를 넘었어요. 부품을 가볍게 바꿔 주세요.', 'bad'); return; }
      robot.parts = draft.parts; robot.colors = draft.colors; persist(); m.close(); run(true); toast('하드웨어를 바꿨어요.');
    };
    const m = modal('하드웨어', h('div', { class: 'hw' },
      h('div', { class: 'hw-left' }, canvas, weightBar, colorRow, h('p', { class: 'muted small' }, '부품마다 쓸 수 있는 블록과 능력이 달라요. 무게 한도 안에서 골라 주세요.'), h('button', { class: 'btn primary big', onclick: apply }, '적용')),
      slots), { wide: true, onClose: () => stage.dispose() });
    stage.setRobot(draft.parts, draft.colors); stage.start();
    draw();
  }

  // ---- publish ----
  function openPublish() {
    const desc = h('textarea', { class: 'textarea', rows: 3, maxlength: 140, placeholder: '어떤 전략의 로봇인지 한두 문장으로 적어 주세요.' }, robot.desc || '');
    const tags = new Set(robot.tags || []);
    const tagRow = h('div', { class: 'chips' }, ...TAGS.map((t) => { const b = h('button', { class: 'chip' + (tags.has(t) ? ' on' : ''), onclick: () => { tags.has(t) ? tags.delete(t) : tags.add(t); b.classList.toggle('on'); } }, t); return b; }));
    let vis = robot.visibility || 'blocks';
    const visRow = h('div', { class: 'vis' }, ...[['battle', '대전만', '다른 사람은 싸워 볼 수만 있어요.'], ['blocks', '블록 공개', '블록을 볼 수 있어요.'], ['remix', '리믹스 허용', '블록을 복사해 고쳐 쓸 수 있어요.']].map(([k, label, d]) => {
      const b = h('button', { class: 'vis-opt' + (vis === k ? ' on' : ''), onclick: () => { vis = k; visRow.querySelectorAll('.vis-opt').forEach((x) => x.classList.remove('on')); b.classList.add('on'); } }, h('b', {}, label), h('span', {}, d));
      return b;
    }));
    const m = modal(robot.published ? '공개 설정' : '갤러리에 올리기', h('div', { class: 'publish' },
      h('label', { class: 'field' }, '소개', desc),
      h('div', { class: 'field' }, '태그', tagRow),
      h('div', { class: 'field' }, '코드 공개 범위', visRow),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn primary', onclick: async (e) => {
          const was = robot.published, btn = e.currentTarget;
          Object.assign(robot, { desc: desc.value.trim(), tags: [...tags], visibility: vis }); persist();
          btn.disabled = true; btn.textContent = '올리는 중…';
          try { await publishRobot(robot); m.close(); toast(was ? '새 버전을 올렸어요. 랭크전에는 이 버전이 나가요.' : '갤러리에 올렸어요. 이제 랭크전에 나갈 수 있어요.'); pubBtn.lastChild.textContent = '공개 설정'; }
          catch (err) { toast(err.message, 'bad'); btn.disabled = false; btn.textContent = was ? '새 버전 올리기' : '올리기'; }
        } }, robot.published ? '새 버전 올리기' : '올리기'),
        robot.published ? h('button', { class: 'btn ghost', onclick: async () => {
          if (!confirm('공개를 취소하면 레이팅과 전적이 사라져요. 계속할까요?')) return;
          try { await unpublishRobot(robot); m.close(); toast('공개를 취소했어요.'); pubBtn.lastChild.textContent = '갤러리에 올리기'; } catch (err) { toast(err.message, 'bad'); }
        } }, '공개 취소') : null),
      robot.published ? h('p', { class: 'muted small' }, '에디터에서 고친 내용은 "새 버전 올리기"를 눌러야 갤러리와 랭크전에 반영돼요. 레이팅은 그대로 이어져요.') : null));
  }

  run(true);
  cleanup.push(() => { clearTimeout(timer); arena.dispose(); ws.dispose(); live.sensors = null; });
}
