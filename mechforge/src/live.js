// Live battles.
//   Matchmaker (one object): pairs signed-in players of similar live rating and
//     hands both the id of a new room.
//   Duel (one object per room): best of 3. The server computes each round with
//     the shared battle VM and sends both players the same replay with a start
//     time, so they watch it together. Between rounds each player has 60 s to edit
//     their blocks. The other player's blocks never leave the server.
import { DurableObject } from 'cloudflare:workers';
import { simulate } from '../shared/sim.js';
import { compileProgram } from '../shared/compile.js';
import { MAPS } from '../shared/parts.js';
import { slim } from './hub.js';

const now = () => Date.now();
const rid = (n) => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; for (const b of crypto.getRandomValues(new Uint8Array(n))) s += a[b % a.length]; return s; };
const hub = (env) => env.HUB.get(env.HUB.idFromName('main'));
const send = (ws, msg) => { try { ws?.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch { /* closed */ } };

// a message bigger than the WebSocket limit (1 MiB) goes out in pieces
const CHUNK = 400_000;
function sendBig(ws, msg) {
  const text = JSON.stringify(msg);
  if (text.length <= CHUNK) return send(ws, text);
  const id = rid(6), n = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < n; i++) send(ws, { type: 'chunk', id, i, n, data: text.slice(i * CHUNK, (i + 1) * CHUNK) });
}

function upgrade(req, onSocket) {
  if (req.headers.get('upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  onSocket(server);
  return new Response(null, { status: 101, webSocket: client });
}

// ---------------------------------------------------------------------------
export class Matchmaker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.queue = [];
    this.timer = null;
  }

  async fetch(req) {
    const colo = req.headers.get('x-colo') || '';
    return upgrade(req, (ws) => {
      const entry = { ws, user: null, at: 0 };
      ws.addEventListener('message', async (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.type === 'ping') return send(ws, { type: 'pong', t: m.t, now: now(), colo });
        if (m.type !== 'hello' || entry.user) return;
        const who = await hub(this.env).liveWho(m.token);
        if (!who) { send(ws, { type: 'error', msg: '계정을 확인하지 못했어요. 새로고침해 주세요.' }); return ws.close(1000); }
        if (!who.username) { send(ws, { type: 'error', msg: '빠른 대전은 로그인한 뒤에 할 수 있어요.', login: true }); return ws.close(1000); }
        // the same account in another tab gives way
        for (const e of this.queue.filter((e) => e.user?.id === who.id)) { send(e.ws, { type: 'error', msg: '다른 창에서 매칭을 시작했어요.' }); this.drop(e); try { e.ws.close(1000); } catch { /* gone */ } }
        entry.user = who; entry.at = now();
        this.queue.push(entry);
        send(ws, { type: 'queued', rating: who.rating, waiting: this.queue.length });
        this.tick();
        if (!this.timer) this.timer = setInterval(() => this.tick(), 2000);
      });
      const bye = () => this.drop(entry);
      ws.addEventListener('close', bye);
      ws.addEventListener('error', bye);
    });
  }

  drop(e) {
    this.queue = this.queue.filter((x) => x !== e);
    if (!this.queue.length && this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  // the rating gap allowed grows the longer someone waits
  window(e) {
    const sec = (now() - e.at) / 1000;
    return sec > 45 ? Infinity : Math.min(400, 100 + Math.floor(sec / 5) * 50);
  }

  async tick() {
    const q = [...this.queue].sort((a, b) => a.at - b.at);
    const used = new Set();
    for (const a of q) {
      if (used.has(a)) continue;
      let best = null, gap = Infinity;
      for (const b of q) {
        if (b === a || used.has(b) || b.user.id === a.user.id) continue;
        const d = Math.abs(a.user.rating - b.user.rating);
        if (d <= Math.max(this.window(a), this.window(b)) && d < gap) { best = b; gap = d; }
      }
      if (!best) continue;
      used.add(a); used.add(best);
      this.drop(a); this.drop(best);
      const room = 'r' + rid(9);
      const duel = this.env.DUEL.get(this.env.DUEL.idFromName('room:' + room));
      try {
        await duel.setup({ room, ranked: true, seats: [a.user, best.user].map((u) => ({ uid: u.id, nick: u.nick, rating: u.rating })) });
        for (const [me, opp] of [[a, best], [best, a]]) send(me.ws, { type: 'matched', room, opponent: { nick: opp.user.nick, rating: opp.user.rating } });
      } catch (e) {
        console.error(e);
        for (const x of [a, best]) send(x.ws, { type: 'error', msg: '대전 방을 만들지 못했어요. 다시 시도해 주세요.' });
      }
      for (const x of [a, best]) setTimeout(() => { try { x.ws.close(1000); } catch { /* gone */ } }, 500);
    }
    for (const e of this.queue) send(e.ws, { type: 'wait', sec: Math.floor((now() - e.at) / 1000), window: this.window(e) === Infinity ? null : this.window(e), waiting: this.queue.length });
  }
}

// ---------------------------------------------------------------------------
const ROUNDS = 3, WIN_ROUNDS = 2;
const EDIT_MS = 60_000, LOBBY_MS = 40_000, COUNTDOWN_MS = 3500, AFTER_MS = 4000, DC_MS = 45_000;
const MAP_POOL = Object.keys(MAPS);

export class Duel extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.reset();
    this.ready = ctx.blockConcurrencyWhile(async () => {
      const s = await ctx.storage.get('setup');
      if (s && now() - s.at < 6 * 3600_000) this.applySetup(s);
    });
  }

  reset() {
    clearTimeout(this.timer);
    for (const s of this.seats || []) clearTimeout(s?.dcTimer);
    this.cfg = null;           // { room, ranked, host }
    this.seats = [null, null]; // { uid, nick, rating, ws, robot, ready, submitted, skip, wins, dc, dcTimer }
    this.watchers = new Set();
    this.phase = 'empty';      // lobby | battle | edit | over
    this.round = 0;
    this.rounds = [];
    this.deadline = 0;
    this.rematch = new Set();
    this.lastRound = null;
    this.finished = null;
    this.timer = null;
  }

  applySetup(s) {
    this.cfg = { room: s.room, ranked: !!s.ranked, host: s.host || null, at: s.at };
    this.phase = 'lobby';
    this.seats = [0, 1].map((i) => (s.seats?.[i] ? this.seat(s.seats[i]) : null));
    if (this.cfg.ranked) this.deadline = s.at + LOBBY_MS;
    if (this.cfg.ranked) { clearTimeout(this.timer); this.timer = setTimeout(() => this.lobbyTimeout(), Math.max(0, this.deadline - now())); }
  }
  seat(x) { return { uid: x.uid, nick: x.nick, rating: x.rating ?? null, ws: null, robot: null, ready: false, submitted: false, skip: false, wins: 0, dc: 0, dcTimer: null }; }

  // RPC from the Matchmaker (ranked) or the Worker (friend room)
  async setup(s) {
    await this.ready;
    if (this.cfg && this.phase !== 'empty' && (this.seats.some((x) => x?.ws) || now() - this.cfg.at < 600_000)) return { busy: true };
    this.reset();
    const at = now();
    const data = { ...s, at };
    await this.ctx.storage.put('setup', data);
    this.applySetup(data);
    return { ok: true };
  }

  async fetch(req) {
    await this.ready;
    const colo = req.headers.get('x-colo') || '';
    return upgrade(req, (ws) => {
      const conn = { ws, uid: null, seat: -1 };
      ws.addEventListener('message', (ev) => this.onMessage(conn, ev.data, colo).catch((e) => { console.error(e); send(ws, { type: 'error', msg: '서버에서 문제가 생겼어요.' }); }));
      const bye = () => this.onClose(conn);
      ws.addEventListener('close', bye);
      ws.addEventListener('error', bye);
    });
  }

  async onMessage(conn, raw, colo) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const ws = conn.ws;
    if (m.type === 'ping') return send(ws, { type: 'pong', t: m.t, now: now(), colo });
    if (m.type === 'hello') return this.hello(conn, m);
    if (conn.seat < 0) return;
    const me = this.seats[conn.seat];
    if (!me || me.ws !== ws) return;
    if (m.type === 'pick') return this.pick(conn.seat, m.robot);
    if (m.type === 'ready') {
      if (this.phase !== 'lobby' || !me.robot) return;
      me.ready = !!m.on;
      this.broadcast();
      return this.maybeStart();
    }
    if (m.type === 'program') return this.submit(conn.seat, m.program, m.final !== false);
    if (m.type === 'skip') {
      if (this.phase !== 'battle') return;
      me.skip = true; this.broadcast();
      if (this.seats.every((s) => s?.skip || (s && !s.ws))) { clearTimeout(this.timer); this.endRound(); }
      return;
    }
    if (m.type === 'rematch') {
      if (this.phase !== 'over') return;
      this.rematch.add(conn.seat);
      this.broadcast();
      // a rematch is a friendly game, so two people can't trade rating back and forth
      if (this.rematch.size === 2 && this.seats.every((s) => s?.ws)) { this.cfg.ranked = false; this.startMatch(); }
      return;
    }
    if (m.type === 'leave') return this.leave(conn.seat);
  }

  async hello(conn, m) {
    const ws = conn.ws;
    if (!this.cfg) { send(ws, { type: 'error', msg: '방을 찾을 수 없어요. 코드를 확인해 주세요.', gone: true }); return ws.close(1000); }
    const who = await hub(this.env).liveWho(m.token);
    if (!who) { send(ws, { type: 'error', msg: '계정을 확인하지 못했어요. 새로고침해 주세요.' }); return ws.close(1000); }
    conn.uid = who.id;
    let i = this.seats.findIndex((s) => s?.uid === who.id);
    if (i < 0 && !this.cfg.ranked && this.phase === 'lobby' && !m.watch) {
      i = this.seats.findIndex((s) => !s);
      if (i >= 0) this.seats[i] = this.seat({ uid: who.id, nick: who.nick, rating: who.rating });
    }
    if (i < 0) {
      conn.seat = -1;
      this.watchers.add(ws);
      send(ws, { type: 'welcome', you: -1, state: this.view(-1) });
      if (this.lastRound && this.phase === 'battle') sendBig(ws, this.lastRound);
      return;
    }
    const s = this.seats[i];
    if (s.ws && s.ws !== ws) { send(s.ws, { type: 'error', msg: '다른 창에서 이 방에 들어왔어요.', replaced: true }); try { s.ws.close(1000); } catch { /* gone */ } }
    s.ws = ws; s.nick = who.nick;
    if (s.dc) { s.dc = 0; clearTimeout(s.dcTimer); s.dcTimer = null; }
    conn.seat = i;
    send(ws, { type: 'welcome', you: i, state: this.view(i) });
    if (this.lastRound && this.phase === 'battle') sendBig(ws, this.lastRound);
    if (this.finished && this.phase === 'over') send(ws, this.finished);
    this.broadcast();
  }

  async pick(i, robot) {
    if (this.phase !== 'lobby' || !robot) return;
    const s = this.seats[i];
    const err = await this.checkRobot(s.uid, robot);
    if (err) return send(s.ws, { type: 'error', msg: err });
    s.robot = { id: String(robot.id || '').slice(0, 40), name: String(robot.name || '이름 없는 로봇').slice(0, 24), parts: robot.parts, colors: robot.colors || {}, program: robot.program };
    s.ready = this.cfg.ranked ? true : !!robot.ready;
    this.broadcast();
    this.maybeStart();
  }

  async checkRobot(uid, robot) {
    if (JSON.stringify(robot.program || {}).length > 200_000) return '프로그램이 너무 커요.';
    const err = await hub(this.env).liveCheck(uid, robot.parts);
    if (err) return err;
    try { compileProgram(robot.program, robot.parts); } catch { return '블록을 읽지 못했어요.'; }
    return null;
  }

  async submit(i, program, final) {
    if (this.phase !== 'edit') return;
    const s = this.seats[i];
    if (JSON.stringify(program || {}).length > 200_000) return send(s.ws, { type: 'error', msg: '프로그램이 너무 커요.' });
    try { compileProgram(program, s.robot.parts); } catch { return send(s.ws, { type: 'error', msg: '블록을 읽지 못했어요.' }); }
    s.robot.program = program;
    if (!final) return;
    s.submitted = true;
    this.broadcast();
    if (this.seats.every((x) => x.submitted || !x.ws)) { clearTimeout(this.timer); this.startRound(); }
  }

  maybeStart() {
    if (this.phase === 'lobby' && this.seats.every((s) => s?.robot && s.ready && s.ws)) this.startMatch();
  }

  lobbyTimeout() {
    if (this.phase !== 'lobby') return;
    // a ranked pair where someone never showed up: no rating change, room closes
    this.all({ type: 'cancelled', msg: '상대가 들어오지 않아 매칭이 취소됐어요. 레이팅은 바뀌지 않아요.' });
    this.close();
  }

  startMatch() {
    clearTimeout(this.timer);
    this.round = 0; this.rounds = []; this.rematch = new Set(); this.finished = null;
    this.matchId = 'L' + rid(10);
    for (const s of this.seats) { s.wins = 0; s.skip = false; s.submitted = false; }
    this.startRound();
  }

  startRound() {
    this.round++;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
    // sides swap every round; the map changes too
    const order = this.round % 2 === 1 ? [0, 1] : [1, 0];
    const used = this.rounds.map((r) => r.map);
    const pool = MAP_POOL.filter((m) => !used.includes(m));
    const map = (pool.length ? pool : MAP_POOL)[seed % (pool.length || MAP_POOL.length)];
    const defs = order.map((i) => ({ name: this.seats[i].robot.name, parts: this.seats[i].robot.parts, program: this.seats[i].robot.program }));
    let result;
    try { result = slim(simulate({ robots: defs, map, seed, trace: [false, false] })); } catch (e) {
      console.error(e);
      this.all({ type: 'error', msg: '전투를 계산하지 못했어요.' });
      return this.finish(-1, 'error');
    }
    const winnerSeat = result.winner === -1 || result.winner == null ? -1 : order[result.winner];
    const startAt = now() + COUNTDOWN_MS;
    const endAt = startAt + result.ticks * 50 + AFTER_MS;
    this.rounds.push({ map, seed, order, winner: winnerSeat, ticks: result.ticks, reason: result.reason });
    for (const s of this.seats) { s.skip = false; s.submitted = false; }
    this.phase = 'battle';
    this.deadline = endAt;
    this.lastRound = {
      type: 'round', round: this.round, map, seed, order, startAt, endAt, winner: winnerSeat,
      robots: order.map((i) => this.public(i)), result,
    };
    for (const s of this.seats) if (s.ws) sendBig(s.ws, this.lastRound);
    for (const w of this.watchers) sendBig(w, this.lastRound);
    this.broadcast();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.endRound(), endAt - now());
  }

  endRound() {
    if (this.phase !== 'battle') return;
    const r = this.rounds[this.rounds.length - 1];
    if (r.winner >= 0) this.seats[r.winner].wins++;
    const [a, b] = this.seats.map((s) => s.wins);
    if (a >= WIN_ROUNDS || b >= WIN_ROUNDS || this.round >= ROUNDS) return this.finish(a > b ? 0 : b > a ? 1 : -1, 'rounds');
    this.phase = 'edit';
    this.deadline = now() + EDIT_MS;
    this.broadcast();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.startRound(), EDIT_MS);
  }

  async finish(winner, reason) {
    clearTimeout(this.timer);
    this.phase = 'over';
    this.deadline = 0;
    const wins = this.seats.map((s) => s?.wins || 0);
    let rating = [null, null];
    if (this.seats.every(Boolean) && reason !== 'error') {
      try {
        rating = await hub(this.env).liveFinish({
          id: this.matchId || 'L' + rid(10), ranked: this.cfg.ranked && this.rounds.length > 0, winner, wins,
          seats: this.seats.map((s) => ({ uid: s.uid, nick: s.nick, robot: s.robot?.name || '' })),
        });
      } catch (e) { console.error(e); }
    }
    this.finished = { type: 'over', winner, reason, wins, rating, ranked: this.cfg.ranked, rounds: this.rounds.map((r) => ({ map: r.map, winner: r.winner, ticks: r.ticks, reason: r.reason })) };
    this.all(this.finished);
    this.broadcast();
  }

  leave(i) {
    const s = this.seats[i];
    if (!s) return;
    if (this.phase === 'battle' || this.phase === 'edit') { this.finish(1 - i, 'forfeit'); }
    else if (this.phase === 'lobby' && this.cfg.ranked) { this.all({ type: 'cancelled', msg: '상대가 매칭을 취소했어요. 레이팅은 바뀌지 않아요.' }); return this.close(); }
    else if (this.phase === 'lobby') { this.seats[i] = null; }
    const ws = s.ws; s.ws = null;
    if (this.phase === 'over') this.rematch.delete(i);
    try { ws?.close(1000); } catch { /* gone */ }
    this.broadcast();
    this.maybeEmpty();
  }

  onClose(conn) {
    this.watchers.delete(conn.ws);
    if (conn.seat < 0) return;
    const s = this.seats[conn.seat];
    if (!s || s.ws !== conn.ws) return;
    s.ws = null;
    if (this.phase === 'battle' || this.phase === 'edit') {
      // 45 s to come back, then the match goes to the other player
      s.dc = now() + DC_MS;
      const i = conn.seat;
      s.dcTimer = setTimeout(() => { if (this.seats[i] === s && !s.ws && (this.phase === 'battle' || this.phase === 'edit')) this.finish(1 - i, 'forfeit'); }, DC_MS);
    } else if (this.phase === 'lobby' && !this.cfg.ranked) {
      s.ready = false;
    }
    if (this.phase === 'over') this.rematch.delete(conn.seat);
    this.broadcast();
    this.maybeEmpty();
  }

  // once both players have gone, the room starts over (a friend code stops working)
  maybeEmpty() {
    const anyone = this.seats.some((s) => s?.ws) || this.watchers.size;
    if (anyone) return;
    if (this.phase === 'battle' || this.phase === 'edit') return; // the disconnect timers decide
    if (this.phase === 'lobby' && this.cfg?.ranked) return;     // the lobby timer decides
    if (this.phase === 'lobby' && this.seats.some(Boolean) && now() - (this.cfg?.at || 0) < 120_000) {
      // a friend room that was just made: keep the code alive a little while
      clearTimeout(this.emptyTimer);
      this.emptyTimer = setTimeout(() => this.maybeEmpty(), 120_000);
      return;
    }
    this.close();
  }

  close() {
    for (const s of this.seats) if (s?.ws) try { s.ws.close(1000); } catch { /* gone */ }
    for (const w of this.watchers) try { w.close(1000); } catch { /* gone */ }
    this.reset();
    this.ctx.storage.delete('setup');
  }

  public(i) {
    const s = this.seats[i];
    if (!s) return null;
    return { seat: i, nick: s.nick, rating: s.rating, online: !!s.ws, dc: s.dc || 0, ready: s.ready, submitted: s.submitted, skip: s.skip, wins: s.wins,
      robot: s.robot ? { id: s.robot.id, name: s.robot.name, parts: s.robot.parts, colors: s.robot.colors } : null };
  }

  view(you) {
    return {
      room: this.cfg?.room, ranked: !!this.cfg?.ranked, phase: this.phase, round: this.round, rounds: ROUNDS, deadline: this.deadline, now: now(),
      seats: [0, 1].map((i) => this.public(i)), watchers: this.watchers.size, rematch: [...this.rematch],
      mine: you >= 0 && this.seats[you]?.robot ? { program: this.seats[you].robot.program } : null,
    };
  }

  broadcast() {
    this.seats.forEach((s, i) => { if (s?.ws) send(s.ws, { type: 'state', state: this.view(i) }); });
    const v = JSON.stringify({ type: 'state', state: this.view(-1) });
    for (const w of this.watchers) send(w, v);
  }

  all(msg) {
    const text = JSON.stringify(msg);
    for (const s of this.seats) if (s?.ws) send(s.ws, text);
    for (const w of this.watchers) send(w, text);
  }
}
