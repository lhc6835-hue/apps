// Block editor with a live 3D preview: every change re-runs the battle, and
// the blocks that ran at the viewed tick light up.
import { openCompare } from './compare.js';
import { h, icon, modal, toast, fmtTime } from '../ui.js';
import { getMine, saveRobot, localOfficial, myRobots, PALETTES, publishRobot, unpublishRobot, lesson, saveLesson, recordLesson, pushLesson, snapshot } from '../store.js';
import { MISSIONS, CHAPTERS, missionRuns, judge, borrowedParts } from '../../shared/missions.js';
import { Blockly, toolboxFor, theme, registerVariableCategory, live, partBlockLabels } from '../blocks.js';
import { Arena3D, SIDE_COLORS } from '../arena3d.js';
import { RobotStage } from '../robot3d.js';
import { simulate } from '../../shared/sim.js';
import { compileProgram, SENSORS, countBlocks } from '../../shared/compile.js';
import { toMechScript } from '../../shared/mechscript.js';
import { PARTS, SLOT_NAMES, MAPS, weightOf, GRADES, isStarter, features } from '../../shared/parts.js';
import { ownsPart, ownsItem, refreshWallet } from '../wallet.js';
import { LOOKS, LOOK_CATS, lookItemId } from '../../shared/looks.js';
import { tipsFor, statRows } from '../tips.js';
import { logo } from '../ui.js';
import { audioToggles } from '../components.js';
import { sfx, jingle } from '../audio.js';
import { dropdown, ask, colorPick } from '../widgets.js';

const TAGS = ['돌격형', '회피형', '저격형', '방어형', '상태 머신', '실험작'];

export function renderEditor(root, id, query, cleanup, { mission } = {}) {
  let robot;
  if (mission) {
    const saved = lesson(mission.id);
    robot = { id: 'lesson-' + mission.id, name: mission.title, parts: { ...(saved.parts || mission.parts) }, colors: { ...(saved.colors || PALETTES[0]) }, program: saved.program || JSON.parse(JSON.stringify(mission.start)) };
  } else robot = getMine(id);
  if (!robot) { location.hash = '#/robot/' + encodeURIComponent(id); return; }
  const runs = mission ? missionRuns(mission) : null;
  let runIdx = 0;
  const opponents = mission ? [mission.target] : [...localOfficial(), ...myRobots().filter((m) => m.id !== robot.id)];
  let oppId = mission ? mission.target.id : opponents.find((o) => o.id === query.get('vs')) ? query.get('vs') : 'off-rusher';
  let mapId = mission ? runs[0].map : MAPS[query.get('map')] ? query.get('map') : 'plain';
  let seed = mission ? runs[0].seed : Number(query.get('seed')) || 7;
  let result = null, compiled = null, lastTick = -1, lit = new Set();
  let pushTimer = null, pushedSig = '';
  let verdictJ = null, wasClear = !!(mission && lesson(mission.id).cleared), hintsShown = 0, celebrated = false;

  // ---- header ----
  const pubBtn = h('button', { class: 'btn', onclick: () => openPublish() }, icon('upload', 16), h('span', {}, robot.published ? '공개 설정' : '갤러리에 올리기'));
  const nameIn = h('input', { class: 'name-input', value: robot.name, maxlength: 24, oninput: () => { robot.name = nameIn.value.trim() || '이름 없는 로봇'; persist(); } });
  const saved = h('span', { class: 'saved' }, '저장됨');
  const mIdx = mission ? MISSIONS.indexOf(mission) : -1;
  const header = mission ? h('header', { class: 'topbar editor-bar' },
    logo(),
    h('a', { class: 'icon-btn ghost', href: '#/learn', title: '학습 코스로' }, icon('back', 18)),
    h('div', { class: 'mission-title' }, h('span', {}, `${CHAPTERS.find((c) => c.id === mission.chapter).title} · 미션 ${mIdx + 1}`), h('b', {}, mission.title)), saved,
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn ghost', onclick: async () => { if (!(await ask('블록을 미션 처음 상태로 되돌릴까요? 지금 짠 블록은 사라져요.', { title: '처음 상태로', ok: '되돌리기', danger: true }))) return; robot.program = JSON.parse(JSON.stringify(mission.start)); robot.parts = { ...mission.parts }; Blockly.serialization.workspaces.load(robot.program, ws); refreshToolbox(); persist(); markStale(); } }, icon('replay', 16), '처음 상태로'),
    mission.hardware ? h('button', { class: 'btn', onclick: () => openHardware() }, icon('wrench', 16), '하드웨어') : null,
    audioToggles(),
    h('button', { class: 'btn primary', onclick: () => { if (stale) run({ play: true }); showJudge(true); } }, icon('check', 16), '채점하기'))
  : h('header', { class: 'topbar editor-bar' },
    logo(),
    h('a', { class: 'icon-btn ghost', href: '#/', title: '갤러리로' }, icon('back', 18)),
    nameIn, saved,
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn', onclick: () => openHardware() }, icon('wrench', 16), h('span', {}, '하드웨어')),
    h('button', { class: 'btn', title: '예전 버전과 지금 블록을 같은 조건으로 여러 판 싸워 비교해요', onclick: () => openCompare(robot, { onRestore: restoreVersion }) }, icon('chart', 16), h('span', {}, '버전 비교')),
    pubBtn,
    audioToggles(),
    h('a', { class: 'btn primary', href: '#/robot/' + encodeURIComponent(robot.id) }, icon('swords', 16), '도전하러 가기'));

  // ---- side panel ----
  const stageEl = h('div', { class: 'preview-stage' });
  const miniHud = h('div', { class: 'mini-hud' });
  const verdict = h('div', { class: 'verdict' });
  const playBtn = h('button', { class: 'ctl small' }, icon('play', 16));
  const startBtn = h('button', { class: 'btn primary small start-btn', title: '지금 블록으로 전투를 시작해요 (Ctrl+Enter)', onclick: () => run({ play: true }) }, icon('play', 14), h('span', {}, '시작'));
  const startNote = h('span', {}, '');
  const startOverlay = h('button', { class: 'start-overlay', onclick: () => run({ play: true }) }, h('i', {}, icon('play', 30)), h('b', {}, '전투 시작'), startNote);
  const resizer = h('div', { class: 'side-resizer', title: '끌어서 미리보기 크기 조절 · 두 번 누르면 기본 크기' });
  const slider = h('input', { type: 'range', class: 'timeline', min: 0, max: 1, step: 0.1, value: 0 });
  const timeLbl = h('span', { class: 'time' }, '0:00');
  const oppSel = dropdown({ value: oppId, onchange: (v) => { oppId = v; markStale('상대를 바꿨어요'); }, options: opponents.map((o) => ({ value: o.id, label: o.name, group: o.official ? '공식 로봇' : '내 로봇' })) });
  const mapSel = dropdown({ value: mapId, onchange: (v) => { mapId = v; markStale('맵을 바꿨어요'); }, options: Object.entries(MAPS).map(([k, m]) => ({ value: k, label: m.name })) });
  const seedBtn = h('button', { class: 'icon-btn', title: '다른 시드로 다시 (시드가 같으면 결과도 항상 같아요)', onclick: () => { seed = Math.floor(Math.random() * 1e6); run({ play: true }); } }, icon('shuffle', 16));
  const runSel = mission ? dropdown({ value: 0, onchange: (v) => { runIdx = Number(v); mapId = runs[runIdx].map; seed = runs[runIdx].seed; markStale('경기를 바꿨어요'); }, options: runs.map((r, i) => ({ value: i, label: `${i + 1}판 · ${MAPS[r.map].name}` })) }) : null;
  const tabBodies = { ...(mission ? { mission: h('div', { class: 'tab-body' }) } : {}), watch: h('div', { class: 'tab-body' }), notes: h('div', { class: 'tab-body' }), code: h('div', { class: 'tab-body' }) };
  const tabBtns = {};
  let curTab = mission ? 'mission' : 'watch';
  const setTab = (t) => { curTab = t; for (const k in tabBodies) { tabBodies[k].style.display = k === t ? '' : 'none'; tabBtns[k].classList.toggle('on', k === t); } if (t === 'code') drawCode(); };
  for (const [k, label] of [...(mission ? [['mission', '미션']] : []), ['watch', '관찰'], ['notes', '메모'], ['code', 'MechScript']]) tabBtns[k] = h('button', { class: 'tab', onclick: () => setTab(k) }, label);

  const blocklyBox = h('div', { class: 'blockly-box' });
  const footer = h('div', { class: 'ws-footer' });

  // phones show either the blocks or the battle preview, switched from a bar at the bottom
  const mBtns = {};
  const editorEl = h('div', { class: 'editor m-blocks' });
  let mainEl = null, stale = true;
  const setView = (v) => {
    editorEl.classList.toggle('m-blocks', v === 'blocks'); editorEl.classList.toggle('m-side', v === 'side');
    for (const k in mBtns) mBtns[k].classList.toggle('on', k === v);
    if (v === 'blocks') requestAnimationFrame(() => ws && Blockly.svgResize(ws));
  };
  mBtns.blocks = h('button', { class: 'tab on', onclick: () => setView('blocks') }, icon('code', 16), '블록');
  mBtns.side = h('button', { class: 'tab', onclick: () => setView('side') }, icon('swords', 16), mission ? '미리보기 · 미션' : '미리보기 · 관찰');
  editorEl.append(header,
    mainEl = h('div', { class: 'editor-main' },
      h('div', { class: 'ws-col' }, blocklyBox, footer),
      h('aside', { class: 'side-panel' },
        resizer,
        h('div', { class: 'preview' }, stageEl, miniHud, verdict, startOverlay),
        h('div', { class: 'pb-row' }, startBtn, playBtn, slider, timeLbl,
          h('button', { class: 'icon-btn', title: '처음부터 다시 보기', onclick: () => { if (stale) return run({ play: true }); arena.seek(0); arena.play(); } }, icon('replay', 16)),
          h('button', { class: 'icon-btn size-btn', title: '미리보기 넓게 / 좁게', onclick: () => toggleWide() }, icon('expand', 16))),
        mission ? h('div', { class: 'match-row' }, h('span', { class: 'vs' }, '상대 ', h('b', {}, mission.target.name)), h('label', {}, '경기', runSel))
          : h('div', { class: 'match-row' }, h('label', {}, '상대', oppSel), h('label', {}, '맵', mapSel), seedBtn),
        h('div', { class: 'tabs small' }, ...Object.values(tabBtns)),
        ...Object.values(tabBodies))));
  editorEl.append(h('div', { class: 'm-switch tabs' }, mBtns.blocks, mBtns.side));
  setupResize();
  root.replaceChildren(editorEl);
  setTab(curTab);

  // ---- blockly ----
  const ws = Blockly.inject(blocklyBox, {
    toolbox: toolboxFor(mission ? mission.allow : null, robot.parts), theme, renderer: 'mechforge', trashcan: true, sounds: false, media: '/media/',
    grid: { spacing: 24, length: 2, colour: '#232c3d', snap: false },
    zoom: { controls: true, wheel: true, startScale: 0.9, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  registerVariableCategory(ws);
  Blockly.serialization.workspaces.load(robot.program, ws);
  let timer = null;
  let gone = false;
  ws.addChangeListener((e) => {
    if (gone || e.isUiEvent || e.type === Blockly.Events.FINISHED_LOADING) return;
    if (e.type === Blockly.Events.BLOCK_MOVE && e.newParentId && e.newParentId !== e.oldParentId) sfx('snap', { vol: 0.6 });
    saved.textContent = '변경됨'; saved.classList.add('dirty');
    clearTimeout(timer);
    timer = setTimeout(() => { robot.program = Blockly.serialization.workspaces.save(ws); persist(); updateFooter(); if (codeSig() !== lastRunSig) markStale('블록이 바뀌었어요'); }, 380);
  });
  const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run({ play: true }); } };
  window.addEventListener('keydown', onKey);

  // ---- arena ----
  const arena = new Arena3D(stageEl, { controls: true });
  playBtn.onclick = () => (arena.playing ? arena.pause() : arena.play());
  slider.oninput = () => { arena.pause(); arena.seek(Number(slider.value)); };
  arena.onFrame = (t) => onFrame(t);
  arena.onEnd = () => { verdict.style.visibility = ''; };

  function restoreVersion(v) {
    robot.program = JSON.parse(JSON.stringify(v.program)); robot.parts = { ...v.parts };
    Blockly.serialization.workspaces.load(robot.program, ws);
    refreshToolbox(); persist(); updateFooter(); markStale('예전 버전으로 되돌렸어요');
  }
  // part blocks appear only with their part
  let toolboxSig = JSON.stringify(robot.parts);
  function refreshToolbox() {
    const sig = JSON.stringify(robot.parts);
    if (sig === toolboxSig) return;
    toolboxSig = sig;
    ws.updateToolbox(toolboxFor(mission ? mission.allow : null, robot.parts));
  }

  function persist() {
    if (mission) saveLesson(mission.id, { program: robot.program, parts: robot.parts, colors: robot.colors });
    else saveRobot(robot);
    saved.textContent = '저장됨'; saved.classList.remove('dirty');
  }

  // edits do not re-run the battle: the start button does
  function markStale(why) {
    stale = true;
    arena.pause();
    startNote.textContent = why ? why + ' · 눌러서 확인' : '';
    startOverlay.classList.add('show');
    startBtn.classList.add('pulse');
    verdict.classList.add('old');
  }
  let simMs = 0, lastRunSig = '';
  // what the robot will actually do: moving blocks around without changing it needs no rerun
  const codeSig = () => JSON.stringify([compiled?.code, robot.parts]);
  function updateFooter() {
    compiled = compileProgram(robot.program, robot.parts);
    const n = countBlocks(robot.program);
    footer.replaceChildren(
      h('span', {}, `블록 ${n}개`),
      h('span', {}, `코드 ${compiled.code.length}줄`),
      h('span', { title: '로봇은 1초에 20번 생각해요. 한 번 생각할 때 쓸 수 있는 계산량이에요. 블록이 많으면 모자랄 수 있어요.' }, `계산량 한도 ${PARTS.cpu[robot.parts.cpu].cycles}`),
      h('span', { class: 'muted', title: `랜덤 요소를 정하는 값이에요. 시드가 같으면 결과도 항상 같아요. (전투 계산 ${simMs.toFixed(1)}ms)` }, `시드 ${seed}`),
      compiled.warnings.length ? h('span', { class: 'warn', title: compiled.warnings.join('\n') }, `경고 ${compiled.warnings.length}`) : h('span', { class: 'ok' }, icon('check', 13), '문제 없음'));
    return n;
  }

  function run({ play = true } = {}) {
    clearTimeout(timer);
    robot.program = Blockly.serialization.workspaces.save(ws);
    const opp = opponents.find((o) => o.id === oppId) || opponents[0];
    const t0 = performance.now();
    result = simulate({ robots: [robot, opp], map: mapId, seed, trace: [true, false] });
    simMs = performance.now() - t0;
    arena.load(result, [robot, opp]);
    slider.max = result.frames.length - 1;
    lastTick = -1;
    stale = false;
    updateFooter(); lastRunSig = codeSig();
    startOverlay.classList.toggle('show', !play);
    startNote.textContent = '';
    startBtn.classList.remove('pulse');
    verdict.classList.remove('old');
    verdict.style.visibility = 'hidden';
    if (play) { arena.play(); sfx('click', { vol: 0.5 }); }
    const w = result.winner;
    verdict.className = 'verdict ' + (w === 0 ? 'win' : w === 1 ? 'lose' : 'draw');
    verdict.textContent = (w === 0 ? '승리' : w === 1 ? '패배' : '무승부') + ` · ${result.reason === 'ko' ? '격파' : '판정'} ${fmtTime(result.ticks)}`;
    miniHud.replaceChildren(...[robot, opp].map((r, i) => h('div', { class: 'mini-side', style: { '--side': SIDE_COLORS[i] } }, h('span', {}, r.name), h('div', { class: 'hpbar' }, h('i')))));
    const n = countBlocks(robot.program);
    drawNotes();
    if (curTab === 'code') drawCode();
    if (mission) {
      // judge every battle of the mission on each change: they are cheap without traces
      const all = runs.map((r, i) => (i === runIdx ? result : simulate({ robots: [robot, opp], map: r.map, seed: r.seed, trace: [false, false] })));
      verdictJ = judge(mission, robot.program, all, n);
      drawMission();
      if (verdictJ.clear && play && !celebrated && !wasClear) { celebrated = true; setTimeout(() => showJudge(false), 700); }
      if (verdictJ.clear) {
        recordLesson(mission.id, verdictJ); wasClear = true;
        // the account copy: sent a moment after the last change, only when the result changed
        const sig = `${verdictJ.stars}|${verdictJ.blocks}|${verdictJ.sec}`;
        if (sig !== pushedSig) { clearTimeout(pushTimer); pushTimer = setTimeout(() => { pushedSig = sig; pushLesson(mission.id, robot.program, robot.parts).catch(() => { pushedSig = ''; }); }, 1500); }
      }
    }
  }

  function drawMission() {
    const j = verdictJ, m = mission;
    const best = lesson(m.id);
    const next = MISSIONS[mIdx + 1];
    tabBodies.mission.replaceChildren(...[
      h('p', { class: 'm-brief' }, m.brief),
      borrowedParts(m).length ? h('div', { class: 'm-borrow' }, h('span', {}, '빌려 쓰는 상점 부품'), ...borrowedParts(m).map((p) => h('b', { style: { '--g': GRADES[p.grade].color } }, p.name, h('small', {}, GRADES[p.grade].name)))) : null,
      h('div', { class: 'kv-title' }, '목표'),
      h('ul', { class: 'm-checks' }, ...j.checks.map((c) => h('li', { class: c.ok ? 'ok' : '' }, h('i', {}, c.ok ? icon('check', 12) : null), c.label))),
      h('div', { class: 'kv-title' }, '추가 별'),
      h('ul', { class: 'm-checks stars' },
        h('li', { class: j.clear && j.blocks <= m.par.blocks ? 'ok' : '' }, h('i', {}, '★'), `블록 ${m.par.blocks}개 이하 (지금 ${j.blocks}개)`),
        h('li', { class: j.clear && j.sec <= m.par.sec ? 'ok' : '' }, h('i', {}, '★'), `모든 판을 ${m.par.sec}초 안에 승리 (지금 ${j.clear ? Math.ceil(j.sec) + '초' : '-'})`)),
      best.cleared ? h('p', { class: 'muted small' }, `최고 기록 ${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)} · 블록 ${best.blocks}개 · ${Math.ceil(best.sec)}초`) : null,
      h('div', { class: 'kv-title' }, '할 일'),
      h('ul', { class: 'm-goals' }, ...m.goals.map((g) => h('li', {}, g))),
      h('div', { class: 'm-hints' },
        ...m.hints.slice(0, hintsShown).map((t, i) => h('p', { class: 'tip note' }, h('b', {}, `힌트 ${i + 1} `), t)),
        hintsShown < m.hints.length ? h('button', { class: 'btn small ghost', onclick: () => { hintsShown++; drawMission(); } }, `힌트 보기 (${hintsShown + 1}/${m.hints.length})`) : null),
      j.clear ? h('div', { class: 'm-clear' }, h('b', {}, '미션 완료!'), h('p', {}, m.learn),
        next ? h('a', { class: 'btn primary small', href: '#/learn/' + next.id }, `다음 미션: ${next.title}`) : h('a', { class: 'btn primary small', href: '#/' }, '갤러리로 가서 내 로봇 만들기')) : null,
    ].filter(Boolean));
  }

  function showJudge(manual) {
    const j = verdictJ, m = mission;
    const next = MISSIONS[mIdx + 1];
    if (j.clear) jingle('clear');
    const md = modal(j.clear ? '미션 완료' : '아직이에요', h('div', { class: 'judge' + (j.clear ? ' clear' : '') },
      j.clear ? h('div', { class: 'big-stars' }, ...[0, 1, 2].map((i) => h('span', { class: i < j.stars ? 'on' : '' }, '★'))) : null,
      h('ul', { class: 'm-checks' }, ...j.checks.map((c) => h('li', { class: c.ok ? 'ok' : '' }, h('i', {}, c.ok ? icon('check', 12) : null), c.label)),
        h('li', { class: j.clear && j.blocks <= m.par.blocks ? 'ok' : '' }, h('i', {}, '★'), `블록 ${m.par.blocks}개 이하 (${j.blocks}개)`),
        h('li', { class: j.clear && j.sec <= m.par.sec ? 'ok' : '' }, h('i', {}, '★'), `${m.par.sec}초 안에 승리 (${j.clear ? Math.ceil(j.sec) + '초' : '-'})`)),
      j.clear ? h('p', { class: 'm-learn' }, m.learn) : h('p', { class: 'muted' }, manual ? '체크되지 않은 목표를 확인해 보세요. 오른쪽 미리보기에서 경기를 바꿔 가며 어디서 지는지 볼 수 있어요.' : ''),
      h('div', { class: 'row-btns' },
        j.clear && next ? h('a', { class: 'btn primary', href: '#/learn/' + next.id, onclick: () => md.close() }, `다음 미션: ${next.title}`) : null,
        j.clear && !next ? h('a', { class: 'btn primary', href: '#/', onclick: () => md.close() }, '갤러리로') : null,
        h('button', { class: 'btn', onclick: () => md.close() }, j.clear ? '계속 다듬기' : '닫기'))));
  }

  function onFrame(t) {
    playBtn.replaceChildren(icon(arena.playing ? 'pause' : 'play', 16));
    if (document.activeElement !== slider) slider.value = t;
    if (t >= result.frames.length - 1) verdict.style.visibility = '';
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
    const featNow = features(robot.parts);
    const vars = R.varNames.map((n, i) => [n, tr.vars[i]]).filter(([n]) => !n.startsWith('#'));
    const pct = Math.min(100, (tr.used / tr.cap) * 100);
    tabBodies.watch.replaceChildren(...[
      h('div', { class: 'watch-head' },
        h('span', {}, `${(tick / 20).toFixed(2)}초`),
        h('span', { class: 'state-pill' }, tr.wait ? h('span', { class: 'wait-pill' }, `⏸ 기다리는 중 ${tr.wait}`) : null, tr.state >= 0 ? `상태: ${R.states[tr.state]}` : '상태 없음')),
      h('div', { class: 'cpu', title: '이번 차례에 쓴 계산량 / 한도. 한도를 넘으면 남은 블록은 다음 차례로 밀려요.' }, h('span', {}, '계산량'), h('div', { class: 'bar' + (tr.logs.includes('cpu') ? ' over' : '') }, h('i', { style: { width: pct + '%' } })), h('b', {}, `${tr.used} / ${tr.cap}`)),
      vars.length || Object.keys(tr.mem).length ? h('div', { class: 'kv-title' }, '변수와 기억') : null,
      h('div', { class: 'kv' }, ...vars.map(([n, v]) => kv(n, v)), ...Object.entries(tr.mem).map(([k, v]) => kv('기억 ' + k, v))),
      h('div', { class: 'kv-title' }, '센서'),
      h('div', { class: 'kv sensors' }, ...Object.entries(SENSORS).filter(([, s]) => !s.need || featNow.has(s.need)).map(([k, s]) => kv(s.label, s.kind === 'bool' ? (tr.sens[k] ? '참' : '거짓') : tr.sens[k], s.kind === 'bool' && tr.sens[k] ? 'on' : '')))].filter(Boolean));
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

  // ---- preview size: drag the divider; the width is remembered ----
  function defaultSide() { return Math.round(Math.min(Math.max(window.innerWidth * 0.46, 420), window.innerWidth - 460)); }
  function clampSide(w) { const total = mainEl.getBoundingClientRect().width || window.innerWidth; return Math.round(Math.max(340, Math.min(w, total - 380))); }
  function setSide(w, save) {
    mainEl.style.setProperty('--side-w', clampSide(w) + 'px');
    if (save) localStorage.setItem('mf.sideW', String(clampSide(w)));
    requestAnimationFrame(() => ws && Blockly.svgResize(ws));
  }
  function setupResize() {
    const saved = Number(localStorage.getItem('mf.sideW'));
    setSide(saved > 0 ? saved : defaultSide(), false);
    resizer.addEventListener('pointerdown', (e) => {
      e.preventDefault(); resizer.setPointerCapture(e.pointerId); editorEl.classList.add('resizing');
      const right = mainEl.getBoundingClientRect().right;
      const move = (ev) => setSide(right - ev.clientX, false);
      const up = (ev) => { resizer.removeEventListener('pointermove', move); resizer.removeEventListener('pointerup', up); editorEl.classList.remove('resizing'); setSide(right - ev.clientX, true); };
      resizer.addEventListener('pointermove', move); resizer.addEventListener('pointerup', up);
    });
    resizer.addEventListener('dblclick', () => { localStorage.removeItem('mf.sideW'); setSide(defaultSide(), false); });
  }
  function toggleWide() {
    const cur = parseInt(mainEl.style.getPropertyValue('--side-w')) || defaultSide();
    const total = mainEl.getBoundingClientRect().width;
    setSide(cur < total * 0.58 ? total * 0.68 : defaultSide(), true);
  }

  // ---- hardware ----
  function openHardware() {
    const draft = { parts: { ...robot.parts }, colors: { ...robot.colors } };
    const canvas = h('canvas', { class: 'hw-canvas', width: 360, height: 300 });
    const stage = new RobotStage(canvas);
    stage.resize(360, 300);
    const weightBar = h('div', { class: 'weight' });
    const slots = h('div', { class: 'hw-slots' });
    let tab = 'parts';
    const tabBtns = h('div', { class: 'hw-tabs' }, ...[['parts', '부품'], ['looks', '꾸미기']].map(([k, label]) => h('button', { class: 'hw-tab' + (tab === k ? ' on' : ''), 'data-k': k, onclick: () => { tab = k; tabBtns.querySelectorAll('.hw-tab').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); draw(); } }, label)));
    const restage = () => stage.setRobot(draft.parts, draft.colors);
    const draw = () => {
      const w = weightOf(draft.parts), cap = PARTS.chassis[draft.parts.chassis].cap;
      weightBar.replaceChildren(h('span', {}, '무게'), h('div', { class: 'bar' + (w > cap ? ' over' : '') }, h('i', { style: { width: Math.min(100, (w / cap) * 100) + '%' } })), h('b', {}, `${w} / ${cap}`));
      if (tab === 'looks') {
        slots.replaceChildren(h('p', { class: 'muted small' }, '꾸미기는 모습만 바꿔요. 전투 능력에는 영향이 없어요.'), ...Object.keys(LOOKS).map((cat) => h('div', { class: 'hw-slot' },
          h('h4', {}, LOOK_CATS[cat]),
          h('div', { class: 'hw-opts looks' }, ...lookOptions(cat)))));
        return;
      }
      slots.replaceChildren(...Object.keys(SLOT_NAMES).map((slot) => h('div', { class: 'hw-slot' },
        h('h4', {}, SLOT_NAMES[slot]),
        h('div', { class: 'hw-opts' }, ...partOptions(slot)))));
    };
    // cosmetics: "none" plus what the player owns; the rest are listed locked
    const lookOptions = (cat) => {
      const all = Object.entries(LOOKS[cat]);
      const own = all.filter(([id]) => ownsItem(lookItemId(cat, id)));
      const pick = (id) => { if (id) draft.colors[cat] = id; else delete draft.colors[cat]; restage(); draw(); };
      const opts = [h('button', { class: 'hw-opt look' + (!draft.colors[cat] ? ' on' : ''), onclick: () => pick(null) }, h('b', {}, '없음'))];
      for (const [id, l] of own) opts.push(h('button', { class: 'hw-opt look graded' + (draft.colors[cat] === id ? ' on' : ''), style: { '--g': GRADES[l.grade].color }, title: l.desc, onclick: () => pick(id) }, h('b', {}, h('i', { class: 'gdot' }), l.name), h('span', {}, l.desc)));
      const locked = all.filter(([id]) => !ownsItem(lookItemId(cat, id)));
      if (locked.length) {
        opts.push(h('details', { class: 'hw-locked' }, h('summary', {}, icon('lock', 12), own.length ? `상점 ${LOOK_CATS[cat]} ${locked.length}개 더` : `상점에서 살 수 있는 ${LOOK_CATS[cat]} ${locked.length}개`),
          ...locked.map(([id, l]) => h('div', { class: 'hw-lock-row', style: { '--g': GRADES[l.grade].color }, title: l.desc }, h('i', { class: 'gdot' }), h('b', {}, l.name), h('span', { class: 'muted small' }, GRADES[l.grade].name))),
          h('a', { class: 'hw-shop-link', href: '#/shop' }, '상점에서 보기 →')));
      }
      return opts;
    };
    // owned parts first; the rest are shown locked (missions use starter parts only)
    const partOptions = (slot) => {
      const all = Object.entries(PARTS[slot]);
      const usable = ([k]) => (mission ? isStarter(slot, k) : ownsPart(slot, k));
      const opts = all.filter(usable).map(([k, p]) => {
        const test = { ...draft.parts, [slot]: k };
        const ok = weightOf(test) <= PARTS.chassis[test.chassis].cap;
        const extra = partBlockLabels(slot, k);
        return h('button', { class: 'hw-opt' + (draft.parts[slot] === k ? ' on' : '') + (ok ? '' : ' heavy') + (p.grade ? ' graded' : ''), style: { '--g': GRADES[p.grade].color }, onclick: () => { draft.parts[slot] = k; stage.setRobot(draft.parts, draft.colors); draw(); } },
          h('b', {}, p.grade ? h('i', { class: 'gdot' }) : null, p.name), h('span', {}, p.desc), slot !== 'chassis' ? h('em', {}, `무게 ${p.w}`) : h('em', {}, `HP ${p.hp}`),
          extra.length ? h('small', { class: 'hw-new' }, '전용 블록 ' + extra.length + '개') : null);
      });
      const locked = mission ? [] : all.filter((x) => !usable(x));
      if (locked.length) {
        opts.push(h('details', { class: 'hw-locked' }, h('summary', {}, icon('lock', 12), `상점 부품 ${locked.length}개`),
          ...locked.map(([k, p]) => h('div', { class: 'hw-lock-row', style: { '--g': GRADES[p.grade].color }, title: p.desc },
            h('i', { class: 'gdot' }), h('b', {}, p.name), h('span', { class: 'muted small' }, GRADES[p.grade].name))),
          h('a', { class: 'hw-shop-link', href: '#/shop' }, '상점에서 보기 →')));
      }
      return opts;
    };
    const colorRow = h('div', { class: 'colors' },
      ...['main', 'sub', 'glow'].map((k) => h('div', { class: 'color-field' }, h('span', {}, { main: '주 색', sub: '보조 색', glow: '발광' }[k]), colorPick(draft.colors[k], (v) => { draft.colors[k] = v; stage.setRobot(draft.parts, draft.colors); }))),
      h('div', { class: 'swatches' }, ...PALETTES.map((p) => h('button', { class: 'swatch', style: { background: `linear-gradient(135deg, ${p.main} 60%, ${p.glow} 60%)` }, onclick: () => { Object.assign(draft.colors, p); stage.setRobot(draft.parts, draft.colors); colorRow.querySelectorAll('.cp').forEach((el, i) => (el.value = draft.colors[['main', 'sub', 'glow'][i]])); } }))));
    const apply = () => {
      if (weightOf(draft.parts) > PARTS.chassis[draft.parts.chassis].cap) { toast('무게 한도를 넘었어요. 부품을 가볍게 바꿔 주세요.', 'bad'); return; }
      for (const cat of Object.keys(LOOKS)) if (draft.colors[cat] && !ownsItem(lookItemId(cat, draft.colors[cat]))) delete draft.colors[cat];
      robot.parts = draft.parts; robot.colors = draft.colors; refreshToolbox(); persist(); m.close(); updateFooter(); markStale('하드웨어를 바꿨어요'); toast('하드웨어를 바꿨어요. 시작을 눌러 확인해 보세요.');
    };
    const m = modal('하드웨어', h('div', { class: 'hw' },
      h('div', { class: 'hw-left' }, canvas, weightBar, colorRow, h('p', { class: 'muted small' }, '부품마다 쓸 수 있는 블록과 능력이 달라요. 무게 한도 안에서 골라 주세요.'), h('button', { class: 'btn primary big', onclick: apply }, '적용')),
      h('div', { class: 'hw-right' }, tabBtns, slots)), { wide: true, onClose: () => stage.dispose() });
    stage.setRobot(draft.parts, draft.colors); stage.start();
    draw();
    if (!mission) refreshWallet().then(() => { if (slots.isConnected) draw(); });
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
          try { await publishRobot(robot); snapshot(robot, '갤러리에 올린 버전'); m.close(); toast(was ? '새 버전을 올렸어요. 랭크전에는 이 버전이 나가요.' : '갤러리에 올렸어요. 이제 랭크전에 나갈 수 있어요.'); pubBtn.lastChild.textContent = '공개 설정'; }
          catch (err) { toast(err.message, 'bad'); btn.disabled = false; btn.textContent = was ? '새 버전 올리기' : '올리기'; }
        } }, robot.published ? '새 버전 올리기' : '올리기'),
        robot.published ? h('button', { class: 'btn ghost', onclick: async () => {
          if (!(await ask('공개를 취소하면 레이팅과 전적이 사라져요. 계속할까요?', { title: '공개 취소', ok: '공개 취소', cancel: '그대로 두기', danger: true }))) return;
          try { await unpublishRobot(robot); m.close(); toast('공개를 취소했어요.'); pubBtn.lastChild.textContent = '갤러리에 올리기'; } catch (err) { toast(err.message, 'bad'); }
        } }, '공개 취소') : null),
      robot.published ? h('p', { class: 'muted small' }, '에디터에서 고친 내용은 "새 버전 올리기"를 눌러야 갤러리와 랭크전에 반영돼요. 레이팅은 그대로 이어져요.') : null));
  }

  if (!mission) snapshot(robot);
  run({ play: false });
  startNote.textContent = '블록을 짠 다음 눌러 보세요';
  cleanup.push(() => window.removeEventListener('keydown', onKey));
  cleanup.push(() => { gone = true; clearTimeout(timer); arena.dispose(); ws.dispose(); live.sensors = null; });
}
