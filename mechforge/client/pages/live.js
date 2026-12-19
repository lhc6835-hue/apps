// Live battles.
//   #/live         pick a robot, then quick match (signed-in, rated) or a friend room
//   #/live/<room>  the room: lobby → round (watched together) → 60 s edit → … → result
// The server computes every round; this page only plays the replay at the
// server's start time, so both players see the same moment.
import { h, icon, toast, fmtTime } from '../ui.js';
import { topbar, accountMenu, audioToggles } from '../components.js';
import { api, auth, ensureSession, isMember } from '../api.js';
import { myRobots, getMine, saveRobot, tierOf, snapshot } from '../store.js';
import { robotThumbnail } from '../robot3d.js';
import { Arena3D, SIDE_COLORS } from '../arena3d.js';
import { MAPS, PARTS } from '../../shared/parts.js';
import { statRows, tipsFor } from '../tips.js';
import { dropdown, ask } from '../widgets.js';
import { Blockly, toolboxFor, theme, registerVariableCategory } from '../blocks.js';
import { jingle, sfx } from '../audio.js';
import { applyReward } from '../wallet.js';

const PICK = 'mf.live.robot.v1';
const wsUrl = (path) => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path;
const pickedId = () => localStorage.getItem(PICK) || '';
const robotPayload = (r) => ({ id: r.id, name: r.name, parts: r.parts, colors: r.colors, program: r.program });

// a socket that reassembles big messages sent in pieces
function openSocket(path, onMsg, onClose) {
  const ws = new WebSocket(wsUrl(path));
  const parts = {};
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'chunk') {
      const p = (parts[m.id] ||= []); p[m.i] = m.data;
      if (p.filter((x) => x != null).length < m.n) return;
      delete parts[m.id];
      try { m = JSON.parse(p.join('')); } catch { return; }
    }
    onMsg(m);
  };
  ws.onclose = (e) => onClose?.(e);
  return ws;
}

// ---------------------------------------------------------------------------
export async function renderLive(root, cleanup) {
  const robots = myRobots();
  let pick = robots.find((r) => r.id === pickedId())?.id || robots[0]?.id || '';
  const grid = h('div', { class: 'live-robots' });
  const drawRobots = () => grid.replaceChildren(...(robots.length ? robots.map((r) => h('button', {
    class: 'live-robot' + (r.id === pick ? ' on' : ''),
    onclick: () => { pick = r.id; localStorage.setItem(PICK, pick); drawRobots(); },
  }, h('img', { src: robotThumbnail(r.parts, r.colors, 120), alt: '' }), h('b', {}, r.name), h('span', { class: 'muted small' }, `${PARTS.weapon[r.parts.weapon]?.name} · ${PARTS.mobility[r.parts.mobility]?.name}`))) : [
    h('div', { class: 'empty-note' }, h('p', {}, '아직 내 로봇이 없어요. 로봇을 하나 만들면 실시간 대전에 나갈 수 있어요.'), h('a', { class: 'btn primary', href: '#/' }, '작업실로 가기')),
  ]));
  drawRobots();
  if (pick) localStorage.setItem(PICK, pick);

  const quick = h('section', { class: 'live-card quick' });
  const friend = h('section', { class: 'live-card friend' });
  const recent = h('section', { class: 'live-card recent' }, h('h3', {}, '최근 실시간 대전'), h('p', { class: 'muted small' }, '불러오는 중…'));
  root.replaceChildren(topbar(), h('main', { class: 'live-page' },
    h('header', { class: 'live-hero' },
      h('h1', {}, '실시간 대전'),
      h('p', { class: 'muted' }, '지금 접속한 사람과 3판 2선승으로 겨뤄요. 두 사람이 같은 전투를 동시에 보고, 판 사이 60초 동안 블록을 고쳐 다시 붙어요. 상대의 블록은 보이지 않아요.')),
    h('div', { class: 'live-cols' },
      h('section', { class: 'live-card pick' }, h('h3', {}, '출전할 로봇'), grid),
      h('div', { class: 'live-side' }, quick, friend, recent))));

  // quick match ----------------------------------------------------------------
  let q = null, me = null;
  const need = () => { if (!pick) { toast('먼저 출전할 로봇을 골라 주세요.', 'bad'); return false; } return true; };
  const drawQuick = (status) => {
    if (!isMember()) {
      quick.replaceChildren(h('h3', {}, icon('swords', 16), '빠른 대전'),
        h('p', { class: 'muted' }, '비슷한 실력의 상대를 찾아 레이팅을 걸고 겨뤄요. 레이팅이 계정에 쌓이기 때문에 로그인한 뒤에 할 수 있어요.'),
        h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: () => accountMenu('login') }, '로그인'), h('button', { class: 'btn', onclick: () => accountMenu('register') }, '가입하기')));
      return;
    }
    const t = me ? tierOf(me.rating) : null;
    quick.replaceChildren(
      h('h3', {}, icon('swords', 16), '빠른 대전'),
      me ? h('div', { class: 'live-rating' },
        h('span', { class: 'tier', style: { color: t.color } }, me.placing ? `배치 ${me.games}/5` : t.name),
        h('b', { style: { color: t.color } }, String(me.rating)),
        h('span', { class: 'muted small' }, `${me.wins}승 ${me.losses}패${me.draws ? ` ${me.draws}무` : ''}`)) : null,
      status ? h('div', { class: 'queue-box' }, h('div', { class: 'spinner small' }), h('div', {}, h('b', {}, status.title), h('span', { class: 'muted small' }, status.sub || ''))) : h('p', { class: 'muted small' }, '레이팅이 가까운 사람부터 짝지어요. 오래 기다릴수록 범위가 넓어져요.'),
      status ? h('button', { class: 'btn ghost', onclick: stopQueue }, '취소') : h('button', { class: 'btn primary wide', onclick: startQueue }, '매칭 시작'));
  };
  function startQueue() {
    if (!need()) return;
    const robot = getMine(pick);
    if (!robot?.program) return toast('이 로봇의 블록을 불러오지 못했어요.', 'bad');
    drawQuick({ title: '상대를 찾는 중', sub: '0:00' });
    q = openSocket('/api/live/queue', (m) => {
      if (m.type === 'queued' || m.type === 'wait') drawQuick({ title: '상대를 찾는 중', sub: `${fmtTime((m.sec || 0) * 20)} · ${m.window ? `레이팅 ±${m.window} 안에서` : '범위 제한 없이'} 찾는 중 · 대기 ${m.waiting}명` });
      if (m.type === 'matched') {
        q.onclose = null; q = null;
        sfx('click');
        toast(`상대를 찾았어요: ${m.opponent.nick} (${m.opponent.rating})`);
        location.hash = '#/live/' + m.room;
      }
      if (m.type === 'error') { toast(m.msg, 'bad'); if (m.login) accountMenu('login'); }
    }, () => { if (q) { q = null; drawQuick(); } });
    q.onopen = () => q.send(JSON.stringify({ type: 'hello', token: auth.token }));
  }
  function stopQueue() { const s = q; q = null; try { s?.close(); } catch { /* gone */ } drawQuick(); }
  cleanup.push(() => { if (q) { q.onclose = null; q.close(); } });

  // friend room ---------------------------------------------------------------
  const codeIn = h('input', { class: 'search code-in', placeholder: '방 코드 6자리', maxlength: 6, autocapitalize: 'characters', spellcheck: false });
  codeIn.addEventListener('input', () => { codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  const join = () => { if (codeIn.value.length !== 6) return toast('방 코드 6자리를 입력해 주세요.', 'bad'); if (need()) location.hash = '#/live/' + codeIn.value; };
  codeIn.addEventListener('keydown', (e) => e.key === 'Enter' && join());
  friend.append(
    h('h3', {}, icon('users', 16), '친구와 대전'),
    h('p', { class: 'muted small' }, '방을 만들고 코드나 초대 링크를 보내 주세요. 친구 대전은 레이팅과 크레딧이 걸리지 않아요. 방 코드를 아는 다른 사람은 관전할 수 있어요.'),
    h('button', { class: 'btn primary wide', onclick: async (e) => {
      if (!need()) return;
      e.currentTarget.disabled = true;
      try { await ensureSession(); const d = await api('/live/room', { method: 'POST' }); location.hash = '#/live/' + d.room; } catch (err) { toast(err.message, 'bad'); e.currentTarget.disabled = false; }
    } }, '방 만들기'),
    h('div', { class: 'row' }, codeIn, h('button', { class: 'btn', onclick: join }, '참가')));

  // my live record ----------------------------------------------------------------
  drawQuick();
  try {
    await ensureSession();
    me = await api('/live/me');
    if (cleanup.dead) return;
    drawQuick();
    recent.replaceChildren(h('h3', {}, '최근 실시간 대전'),
      me.recent.length ? h('ul', { class: 'live-recent' }, ...me.recent.map((m) => h('li', { class: m.result },
        h('span', { class: 'res' }, m.result === 'win' ? '승' : m.result === 'lose' ? '패' : '무'),
        h('div', {}, h('b', {}, `vs ${m.opp}`), h('span', { class: 'muted small' }, `${m.robot} · ${m.ranked ? '빠른 대전' : '친구 대전'}`)),
        h('span', { class: 'score' }, `${m.score[0]} : ${m.score[1]}`),
        m.delta != null ? h('span', { class: 'delta ' + (m.delta >= 0 ? 'up' : 'down') }, (m.delta >= 0 ? '+' : '') + m.delta) : h('span', {})))) : h('p', { class: 'muted small' }, '아직 기록이 없어요.'));
  } catch (e) {
    recent.replaceChildren(h('h3', {}, '최근 실시간 대전'), h('p', { class: 'muted small' }, e.message || '서버에 연결하지 못했어요.'));
  }
}

// ---------------------------------------------------------------------------
export function renderLiveRoom(root, room, cleanup) {
  room = String(room || '');
  let ws = null, you = -1, st = null, cur = null, finished = null, gone = false, tries = 0;
  let offset = 0, bestRtt = Infinity, rtt = 0, colo = '';
  let shownPhase = '', roundBanner = false, editProg = null, startProgram = null;
  const now = () => Date.now() + offset;

  const stageEl = h('div', { class: 'battle-stage' });
  const tagLayer = h('div', { class: 'tag-layer' });
  const sideEls = [0, 1].map((i) => {
    const hp = h('i'), heat = h('i'), name = h('b'), sub = h('span'), pips = h('span', { class: 'pips' });
    const el = h('div', { class: `side side-${i}`, style: { '--side': SIDE_COLORS[i] } },
      h('div', { class: 'side-name' }, name, sub, pips), h('div', { class: 'hpbar' }, hp), h('div', { class: 'heatbar' }, heat));
    return { el, hp, heat, name, sub, pips };
  });
  const tags = [0, 1].map((i) => {
    const hp = h('i'), say = h('div', { class: 'say' }), nm = h('div', { class: 'ntag-name' });
    const el = h('div', { class: 'ntag', style: { '--side': SIDE_COLORS[i], display: 'none' } }, say, nm, h('div', { class: 'ntag-hp' }, hp));
    tagLayer.append(el);
    return { el, hp, say, nm };
  });
  const clock = h('div', { class: 'clock' }, '–:––');
  const roundLabel = h('span', { class: 'map-name' }, '실시간 대전');
  const pingEl = h('span', { class: 'ping', title: '서버까지 왕복 시간 · 접속한 Cloudflare 데이터센터' }, '연결 중…');
  const skipBtn = h('button', { class: 'btn small', onclick: () => { send({ type: 'skip' }); skipBtn.disabled = true; skipBtn.textContent = '상대를 기다리는 중'; } }, '결과로 넘기기');
  const notice = h('div', { class: 'live-notice hidden' });
  const ov = h('div', { class: 'live-ov' });
  const exitBtn = h('button', { class: 'icon-btn ghost', title: '나가기', onclick: () => exit() }, icon('back', 18));

  root.replaceChildren(h('div', { class: 'battle live-room' },
    stageEl, tagLayer,
    h('div', { class: 'hud-top' }, exitBtn, sideEls[0].el, h('div', { class: 'center' }, clock, roundLabel), sideEls[1].el),
    notice,
    h('div', { class: 'hud-bottom live-bottom' }, pingEl, h('div', { class: 'spacer' }), skipBtn, audioToggles()),
    ov));

  const arena = new Arena3D(stageEl, { controls: true, margin: [0.96, 0.74], sound: true });
  arena.setMap('plain');
  const drawOverlay = (...kids) => { ov.replaceChildren(...kids.filter(Boolean)); ov.classList.toggle('hidden', !kids.filter(Boolean).length); };
  drawOverlay(h('div', { class: 'live-panel center' }, h('div', { class: 'spinner' }), h('p', { class: 'muted' }, '대전 방에 들어가는 중…')));

  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }

  function connect() {
    ws = openSocket(`/api/live/room/${encodeURIComponent(room)}/ws`, onMsg, () => {
      ws = null;
      if (gone || cleanup.dead) return;
      tries++;
      pingEl.textContent = '다시 연결하는 중…';
      pingEl.classList.add('bad');
      if (tries > 12) return drawOverlay(h('div', { class: 'live-panel center' }, h('h2', {}, '연결이 끊겼어요'), h('p', { class: 'muted' }, '서버에 다시 연결하지 못했어요.'), h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: () => { tries = 0; connect(); } }, '다시 연결'), h('a', { class: 'btn ghost', href: '#/live' }, '나가기'))));
      setTimeout(() => !cleanup.dead && connect(), Math.min(8000, 600 * 2 ** Math.min(tries, 4)));
    });
    ws.onopen = async () => {
      await ensureSession().catch(() => {});
      send({ type: 'hello', token: auth.token });
      ping();
    };
  }
  function ping() { send({ type: 'ping', t: Date.now() }); }
  const pinger = setInterval(ping, 3000);

  function onMsg(m) {
    if (m.type === 'pong') {
      rtt = Date.now() - m.t;
      if (rtt <= bestRtt * 1.2 || Math.abs(m.now + rtt / 2 - now()) > 400) { bestRtt = Math.min(bestRtt, rtt); offset = m.now + rtt / 2 - Date.now(); }
      colo = m.colo || colo;
      tries = 0;
      pingEl.classList.toggle('bad', rtt > 250);
      pingEl.replaceChildren(h('i', { class: 'dot' }), `핑 ${rtt}ms`, colo ? h('span', { class: 'muted' }, ` · 접속 ${colo}`) : null);
      return;
    }
    if (m.type === 'welcome') { you = m.you; setState(m.state); autoPick(); return; }
    if (m.type === 'state') return setState(m.state);
    if (m.type === 'round') return onRound(m);
    if (m.type === 'over') { finished = m; return showOver(); }
    if (m.type === 'cancelled') { gone = true; toast(m.msg); return drawOverlay(h('div', { class: 'live-panel center' }, h('h2', {}, '매칭이 취소됐어요'), h('p', { class: 'muted' }, m.msg), h('a', { class: 'btn primary', href: '#/live' }, '실시간 대전으로'))); }
    if (m.type === 'error') {
      if (m.gone || m.replaced) {
        gone = true;
        return drawOverlay(h('div', { class: 'live-panel center' }, h('h2', {}, m.gone ? '방을 찾을 수 없어요' : '다른 창에서 들어왔어요'), h('p', { class: 'muted' }, m.msg), h('a', { class: 'btn primary', href: '#/live' }, '실시간 대전으로')));
      }
      toast(m.msg, 'bad');
    }
  }

  // my robot for this room: the one picked on #/live (a friend link can land here directly)
  function autoPick() {
    if (you < 0 || st.phase !== 'lobby' || st.seats[you]?.robot) return;
    const r = getMine(pickedId()) || myRobots()[0];
    if (r) { startProgram = JSON.stringify(r.program); send({ type: 'pick', robot: robotPayload(r) }); }
  }

  function setState(s) {
    st = s;
    if (you >= 0 && s.mine && startProgram == null) startProgram = JSON.stringify(s.mine.program);
    drawSides();
    // notices: the other player dropped out
    const opp = you >= 0 ? s.seats[1 - you] : null;
    if (opp && opp.dc && !opp.online && (s.phase === 'battle' || s.phase === 'edit')) { notice.dataset.deadline = opp.dc; notice.classList.remove('hidden'); }
    else notice.classList.add('hidden');
    skipBtn.style.display = you >= 0 && s.phase === 'battle' ? '' : 'none';
    if (s.phase !== 'battle') { skipBtn.disabled = false; skipBtn.textContent = '결과로 넘기기'; }
    roundLabel.textContent = s.phase === 'lobby' ? (s.ranked ? '빠른 대전 · 준비 중' : `친구 대전 · 방 ${s.room}`) : cur ? `${s.ranked ? '빠른 대전' : '친구 대전'} · ${cur.round}/${s.rounds}라운드 · ${MAPS[cur.map].name}` : '';
    if (s.phase === 'lobby') drawLobby();
    else if (s.phase === 'edit') drawEdit();
    else if (s.phase === 'over') { if (finished) showOver(); else if (shownPhase !== 'over') drawOverlay(h('div', { class: 'live-panel center' }, h('div', { class: 'spinner' }), h('p', { class: 'muted' }, '결과를 정리하는 중…'))); }
    else if (s.phase === 'battle' && shownPhase !== 'battle' && cur) { shownPhase = 'battle'; drawOverlay(); }
    if (s.phase === 'over' && shownPhase === 'over') updateOver();
    if (s.phase === 'edit') updateEdit();
  }

  function drawSides() {
    const order = cur ? cur.order : [0, 1];
    order.forEach((seat, side) => {
      const s = st.seats[seat], E = sideEls[side];
      E.name.textContent = s?.robot?.name || (s ? '로봇 고르는 중' : '빈 자리');
      E.sub.textContent = s ? s.nick + (seat === you ? ' (나)' : '') : '';
      E.pips.replaceChildren(...[0, 1].map((k) => h('i', { class: (s?.wins || 0) > k ? 'on' : '' })));
      E.el.classList.toggle('dc', !!s && !s.online);
    });
  }

  // ---- lobby ---------------------------------------------------------------------
  function drawLobby() {
    shownPhase = 'lobby';
    const seatCard = (s, i) => h('div', { class: 'seat' + (i === you ? ' me' : '') + (s?.ready ? ' ready' : '') },
      s?.robot ? h('img', { src: robotThumbnail(s.robot.parts, s.robot.colors, 120), alt: '' }) : h('div', { class: 'seat-empty' }, s ? '…' : '?'),
      h('div', {}, h('b', {}, s ? s.nick + (i === you ? ' (나)' : '') : '친구를 기다리는 중'), h('span', { class: 'muted small' }, s?.robot ? s.robot.name : s ? '로봇 고르는 중' : '초대 링크나 방 코드를 보내 주세요')),
      s ? h('span', { class: 'ready-tag' }, !s.online ? '연결 끊김' : s.ready ? '준비 완료' : '준비 중') : null);
    const mine = you >= 0 ? st.seats[you] : null;
    let controls = null;
    if (mine && !st.ranked) {
      const robots = myRobots();
      const dd = dropdown({
        options: robots.map((r) => ({ value: r.id, label: r.name, note: `${PARTS.weapon[r.parts.weapon]?.name} · ${PARTS.mobility[r.parts.mobility]?.name}` })),
        value: mine.robot?.id || pickedId(),
        onchange: (v) => { const r = getMine(v); if (!r) return; localStorage.setItem(PICK, v); startProgram = JSON.stringify(r.program); send({ type: 'pick', robot: robotPayload(r) }); },
      });
      controls = h('div', { class: 'lobby-controls' },
        robots.length ? h('label', { class: 'field' }, '내 로봇', dd) : h('p', { class: 'muted' }, '내 로봇이 없어요. 작업실에서 먼저 만들어 주세요.'),
        h('button', { class: 'btn ' + (mine.ready ? '' : 'primary'), disabled: !mine.robot, onclick: () => send({ type: 'ready', on: !mine.ready }) }, mine.ready ? '준비 취소' : '준비 완료'));
    }
    const invite = `${location.origin}/?room=${st.room}`;
    drawOverlay(h('div', { class: 'live-panel lobby' },
      st.ranked ? h('div', { class: 'lobby-head' }, h('h2', {}, '빠른 대전'), h('p', { class: 'muted' }, '두 사람이 들어오면 바로 1라운드가 시작돼요.'), h('span', { class: 'muted small countdown', 'data-deadline': st.deadline, 'data-label': '남은 시간 ' }))
        : h('div', { class: 'lobby-head' },
          h('h2', {}, '친구 대전'),
          h('div', { class: 'room-code' }, h('span', { class: 'muted small' }, '방 코드'), h('b', {}, st.room),
            h('button', { class: 'btn small', onclick: async () => { await navigator.clipboard?.writeText(invite).catch(() => {}); toast('초대 링크를 복사했어요.'); } }, icon('link', 14), '초대 링크 복사')),
          h('p', { class: 'muted small' }, '둘 다 준비하면 3판 2선승이 시작돼요. 레이팅과 크레딧은 걸리지 않아요.')),
      h('div', { class: 'seats' }, seatCard(st.seats[0], 0), h('span', { class: 'vs' }, 'VS'), seatCard(st.seats[1], 1)),
      you < 0 ? h('p', { class: 'muted center-text' }, st.seats.every(Boolean) ? '관전 중이에요. 두 사람이 준비하면 시작돼요.' : '관전 중이에요.') : controls,
      st.watchers ? h('p', { class: 'muted small center-text' }, `관전 ${st.watchers}명`) : null));
  }

  // ---- a round ------------------------------------------------------------------
  function onRound(m) {
    // a new match after both voted for a rematch: back to the battle view
    if (finished && m.round === 1) { finished = null; editProg = null; overBtns = null; }
    cur = m;
    shownPhase = 'battle'; roundBanner = false;
    const metas = m.robots.map((r) => ({ name: r.robot.name, maker: r.nick, parts: r.robot.parts, colors: r.robot.colors }));
    arena.load(m.result, metas);
    arena.pause();
    tags.forEach((t, i) => { t.nm.textContent = metas[i].name; });
    if (st) { drawSides(); roundLabel.textContent = `${st.ranked ? '빠른 대전' : '친구 대전'} · ${m.round}/${st.rounds}라운드 · ${MAPS[m.map].name}`; }
    drawOverlay();
    sync();
  }

  function sync() {
    if (!cur || shownPhase !== 'battle') return;
    const t = (now() - cur.startAt) / 50;
    if (t < 0) {
      const n = Math.ceil(-t / 20);
      if (ov.dataset.count !== String(n)) {
        ov.dataset.count = String(n);
        drawOverlay(h('div', { class: 'live-count' }, h('span', { class: 'muted' }, `${cur.round}라운드 · ${MAPS[cur.map].name}`), h('b', {}, String(n)), h('span', { class: 'muted small' }, sideText())));
        sfx('click', { vol: 0.5 });
      }
      return;
    }
    if (ov.dataset.count) { delete ov.dataset.count; drawOverlay(); }
    if (t < arena.duration) {
      if (!arena.playing) { arena.seek(t); arena.play(); }
      else if (Math.abs(arena.t - t) > 8) arena.seek(t);
    } else if (!roundBanner) {
      roundBanner = true;
      if (!arena.ended) arena.seek(arena.duration);
      const w = cur.winner;
      const title = w === -1 ? '무승부' : you < 0 ? `${st.seats[w].nick} 승리` : w === you ? '라운드 승리' : '라운드 패배';
      drawOverlay(h('div', { class: 'live-banner ' + (w === -1 ? 'draw' : you < 0 ? '' : w === you ? 'win' : 'lose') }, h('span', { class: 'muted' }, `${cur.round}라운드`), h('b', {}, title), h('span', { class: 'muted small' }, cur.result.reason === 'ko' ? '격파' : '시간 종료 · 남은 HP 비율로 판정')));
      sfx(w === you ? 'shield' : 'click', { vol: 0.6 });
    }
  }
  const sideText = () => {
    if (you < 0) return '';
    const side = cur.order.indexOf(you);
    return side === 0 ? '내 로봇은 왼쪽(초록)에서 출발해요' : '내 로봇은 오른쪽(주황)에서 출발해요';
  };

  arena.onFrame = (t) => {
    const r = cur?.result;
    if (!r) return;
    const last = r.frames.length - 1;
    const f = r.frames[Math.min(last, Math.floor(t))];
    clock.textContent = fmtTime(1800 - t);
    f.r.forEach((x, i) => {
      const k = Math.max(0, x[4]) / r.robots[i].maxHp;
      sideEls[i].hp.style.width = k * 100 + '%';
      sideEls[i].el.classList.toggle('low', k < 0.3);
      sideEls[i].heat.style.width = Math.min(100, x[5]) + '%';
      sideEls[i].heat.classList.toggle('over', !!x[6]);
      const tg = tags[i], p = arena.screenPos(i);
      if (p && p.visible) { tg.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`; tg.el.style.display = ''; } else tg.el.style.display = 'none';
      tg.hp.style.width = k * 100 + '%';
      tg.say.textContent = x[8] || ''; tg.say.style.display = x[8] ? '' : 'none';
    });
  };

  // ---- between rounds: edit the blocks ------------------------------------------------
  let editWs = null, editTimer = null, submitBtn = null, oppStatus = null, editRound = 0;
  function drawEdit() {
    if (shownPhase === 'edit' && editRound === st.round) return;
    shownPhase = 'edit'; editRound = st.round;
    disposeEdit();
    const r = cur?.result, w = cur?.winner;
    const mySide = you >= 0 && cur ? cur.order.indexOf(you) : 0;
    const head = h('div', { class: 'le-head' },
      h('div', {}, h('span', { class: 'muted small' }, `${st.round}라운드 결과`), h('h2', { class: w === -1 ? 'draw' : w === you ? 'win' : you < 0 ? '' : 'lose' }, w === -1 ? '무승부' : you < 0 ? `${st.seats[w]?.nick} 승리` : w === you ? '승리' : '패배')),
      h('div', { class: 'score-big' }, h('b', {}, String(st.seats[you < 0 ? 0 : you]?.wins || 0)), h('span', {}, ':'), h('b', {}, String(st.seats[you < 0 ? 1 : 1 - you]?.wins || 0))),
      h('div', { class: 'le-timer' }, h('span', { class: 'muted small' }, '다음 라운드까지'), h('b', { class: 'countdown', 'data-deadline': st.deadline })));
    const aside = h('aside', { class: 'le-aside' },
      r ? h('table', { class: 'stats' },
        h('thead', {}, h('tr', {}, h('th', {}), h('th', { style: { color: SIDE_COLORS[0] } }, r.robots[0].name), h('th', { style: { color: SIDE_COLORS[1] } }, r.robots[1].name))),
        h('tbody', {}, ...statRows(r).map((row) => h('tr', {}, ...row.map((c, i) => h(i ? 'td' : 'th', {}, String(c))))))) : null,
      r && you >= 0 ? h('div', { class: 'tips' }, h('h3', {}, '고칠 점'), ...tipsFor(r, mySide).map((t) => h('p', { class: 'tip ' + t.kind }, t.text))) : null);
    if (you < 0) {
      drawOverlay(h('div', { class: 'live-panel edit watch' }, head, h('p', { class: 'muted' }, '두 사람이 블록을 고치는 중이에요.'), aside));
      return;
    }
    const box = h('div', { class: 'le-blocks' });
    oppStatus = h('span', { class: 'opp-status muted small' });
    submitBtn = h('button', { class: 'btn primary', onclick: () => { saveEdit(true); } }, '이대로 다음 라운드');
    drawOverlay(h('div', { class: 'live-panel edit' }, head,
      h('div', { class: 'le-body' }, box, aside),
      h('div', { class: 'le-foot' }, h('span', { class: 'muted small' }, '시간이 끝나면 지금 블록으로 다음 라운드가 시작돼요. 부품은 바꿀 수 없어요.'), oppStatus, submitBtn)));
    const parts = st.seats[you].robot.parts;
    editWs = Blockly.inject(box, {
      toolbox: toolboxFor(null, parts), theme, renderer: 'mechforge', trashcan: true, sounds: false, media: '/media/',
      grid: { spacing: 24, length: 2, colour: '#232c3d', snap: false },
      zoom: { controls: true, wheel: true, startScale: 0.8, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
    });
    registerVariableCategory(editWs);
    const prog = editProg || st.mine?.program;
    if (prog) Blockly.serialization.workspaces.load(prog, editWs);
    editWs.addChangeListener((e) => {
      if (e.isUiEvent || e.type === Blockly.Events.FINISHED_LOADING) return;
      if (e.type === Blockly.Events.BLOCK_MOVE && e.newParentId && e.newParentId !== e.oldParentId) sfx('snap', { vol: 0.6 });
      clearTimeout(editTimer);
      editTimer = setTimeout(() => saveEdit(false), 700);
    });
    updateEdit();
  }
  function saveEdit(final) {
    if (!editWs) return;
    clearTimeout(editTimer);
    editProg = Blockly.serialization.workspaces.save(editWs);
    send({ type: 'program', program: editProg, final });
  }
  function updateEdit() {
    if (!oppStatus || you < 0) return;
    const me = st.seats[you], opp = st.seats[1 - you];
    oppStatus.textContent = !opp?.online ? '상대 연결이 끊겼어요' : opp.submitted ? '상대는 준비를 마쳤어요' : '상대가 블록을 고치는 중';
    if (me.submitted) { submitBtn.disabled = true; submitBtn.textContent = '준비 완료 · 상대를 기다리는 중'; }
  }
  function disposeEdit() {
    clearTimeout(editTimer);
    if (editWs) { try { editWs.dispose(); } catch { /* gone */ } editWs = null; }
    oppStatus = submitBtn = null;
  }

  // ---- result ---------------------------------------------------------------------
  let overBtns = null;
  function showOver() {
    if (!finished || shownPhase === 'over') return updateOver();
    shownPhase = 'over';
    disposeEdit();
    const f = finished, w = f.winner;
    const outcome = w === -1 ? 'draw' : you < 0 ? 'neutral' : w === you ? 'win' : 'lose';
    const title = w === -1 ? '무승부' : you < 0 ? `${st?.seats[w]?.nick || ''} 승리` : w === you ? '승리' : '패배';
    const reason = f.reason === 'forfeit' ? (w === you ? '상대가 나가서 이겼어요' : you < 0 ? '한 사람이 나갔어요' : '기권패로 처리됐어요') : f.reason === 'error' ? '전투를 계산하지 못해 경기가 끝났어요' : '3판 2선승';
    const mine = you >= 0 ? f.rating?.[you] : null;
    if (mine?.reward) applyReward(mine.reward, { quiet: true });
    const a = you < 0 ? 0 : you;
    const rating = mine ? (() => {
      const t0 = tierOf(mine.before), t1 = tierOf(mine.after), d = mine.after - mine.before;
      return h('div', { class: 'rating-change' },
        mine.placing ? h('span', { class: 'muted' }, '배치 경기 중') : null,
        h('span', { class: 'from' }, String(mine.before)), h('span', { class: 'arrow' }, '→'), h('b', { class: 'to', style: { color: t1.color } }, String(mine.after)),
        h('span', { class: 'delta ' + (d >= 0 ? 'up' : 'down') }, (d >= 0 ? '+' : '') + d),
        t0.name !== t1.name ? h('span', { class: 'tier-up', style: { color: t1.color } }, d > 0 ? `${t1.name} 티어 승급!` : `${t1.name} 티어로 내려갔어요`) : null);
    })() : null;
    const rw = mine?.reward;
    overBtns = h('div', { class: 'row-btns' });
    drawOverlay(h('div', { class: 'live-panel over result-card ' + outcome },
      h('div', { class: 'result-head' }, h('h2', {}, title), h('span', {}, reason)),
      h('div', { class: 'score-big' }, h('b', {}, String(f.wins[a])), h('span', {}, ':'), h('b', {}, String(f.wins[1 - a]))),
      h('ol', { class: 'round-list' }, ...f.rounds.map((r, i) => h('li', { class: r.winner === -1 ? 'draw' : r.winner === a ? 'win' : 'lose' },
        h('span', {}, `${i + 1}라운드`), h('span', { class: 'muted' }, MAPS[r.map]?.name || ''), h('b', {}, r.winner === -1 ? '무승부' : r.winner === a ? (you < 0 ? st?.seats[0]?.nick : '승리') : (you < 0 ? st?.seats[1]?.nick : '패배')), h('span', { class: 'muted small' }, `${r.reason === 'ko' ? '격파' : '판정'} · ${fmtTime(r.ticks)}`)))),
      f.ranked ? rating : h('p', { class: 'muted small' }, '친구 대전은 레이팅과 크레딧이 걸리지 않아요.'),
      rw ? h('div', { class: 'reward-line' }, icon('coin', 15), h('b', {}, `+${rw.total} 크레딧`), h('span', { class: 'muted' }, rw.gained.filter((g) => g.n > 0).map((g) => `${g.label} ${g.n}`).join(' · ') + (rw.capped ? ' (오늘 대전 보상 한도에 닿았어요)' : ''))) : null,
      overBtns));
    updateOver();
    if (outcome === 'win') jingle('win'); else if (outcome === 'lose') jingle('lose');
  }
  function updateOver() {
    if (!overBtns || !st) return;
    const opp = you >= 0 ? st.seats[1 - you] : null;
    const voted = st.rematch.includes(you), oppVoted = opp && st.rematch.includes(1 - you);
    const changed = you >= 0 && editProg && JSON.stringify(editProg) !== startProgram;
    const local = you >= 0 ? getMine(st.seats[you]?.robot?.id) : null;
    overBtns.replaceChildren(...[
      you >= 0 && opp?.online ? h('button', { class: 'btn primary', disabled: voted, onclick: () => send({ type: 'rematch' }) }, icon('replay', 16), voted ? '상대를 기다리는 중' : oppVoted ? '상대가 다시 하자고 해요 · 수락' : '다시 하기') : null,
      you >= 0 && !opp?.online ? h('span', { class: 'muted small' }, '상대가 방을 나갔어요.') : null,
      changed && local ? h('button', { class: 'btn', onclick: (e) => {
        snapshot(local, '실시간 대전 전');
        local.program = editProg; saveRobot(local);
        snapshot(local, '실시간 대전에서 고침');
        startProgram = JSON.stringify(editProg);
        e.currentTarget.remove();
        toast('고친 블록을 내 로봇에 저장했어요. 버전 비교에서 전후를 볼 수 있어요.');
      } }, icon('save', 16), '고친 블록을 내 로봇에 저장') : null,
      h('a', { class: 'btn ghost', href: '#/live' }, '나가기')].filter(Boolean));
  }

  // ---- countdowns and sync ------------------------------------------------------------
  const ticker = setInterval(() => {
    sync();
    for (const el of root.querySelectorAll('[data-deadline]')) {
      const left = Math.max(0, Math.ceil((Number(el.dataset.deadline) - now()) / 1000));
      if (el === notice) el.textContent = `상대 연결이 끊겼어요 · ${left}초 안에 돌아오지 않으면 승리로 처리돼요`;
      else el.textContent = (el.dataset.label || '') + `${left}초`;
      el.classList.toggle('urgent', left <= 10);
    }
  }, 200);

  async function exit() {
    const active = you >= 0 && st && (st.phase === 'battle' || st.phase === 'edit');
    if (active && !(await ask('지금 나가면 기권패로 처리돼요. 나갈까요?', { title: '경기 나가기', ok: '나가기', danger: true }))) return;
    if (you >= 0 && st && st.phase !== 'over') send({ type: 'leave' });
    gone = true;
    location.hash = '#/live';
  }

  connect();
  cleanup.push(() => {
    gone = true;
    clearInterval(pinger); clearInterval(ticker);
    disposeEdit();
    if (ws) { ws.onclose = null; try { ws.close(); } catch { /* gone */ } }
    arena.dispose();
  });
}
