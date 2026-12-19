// Hub: one Durable Object (SQLite) that holds accounts, published robots,
// robot versions, matches and likes. Ranked matches are computed here with
// the same battle VM the browser uses.
import { DurableObject } from 'cloudflare:workers';
import { simulate } from '../shared/sim.js';
import { compileProgram, countBlocks } from '../shared/compile.js';
import { validParts, MAPS } from '../shared/parts.js';
import { OFFICIAL_ROBOTS } from '../shared/bots.js';
import { update as glicko, PLACEMENT_GAMES } from '../shared/rating.js';
import { findMission, missionRuns, judge } from '../shared/missions.js';
import { checkRules } from '../shared/rules.js';
import { cleanLooks } from '../shared/looks.js';
import { ITEMS, itemOf, rollStock, windowOf, windowEnds, dayKey, partsOwned, REWARDS } from '../shared/shop.js';

export const BADGES = ['staff', 'week', 'creative', 'clean', 'teach', 'champion'];
const START_RATING = 1200;
const DEV_ACCOUNTS = ['dev_'];
// battle engine version stored with each match: before 2, predictive aim used
// the old rule, and those replays are computed the same way they were played
const ENGINE = 2;
const OFFICIAL_RATING = { 'off-dummy': 800, 'off-rusher': 1000, 'off-sniper': 1160, 'off-turret': 1250, 'off-dodger': 1410, 'off-hunter': 1480, 'off-pyro': 1300, 'off-lancer': 1280, 'off-artillery': 1250 };
const OFFICIAL_BADGES = { 'off-hunter': ['staff'], 'off-sniper': ['staff'] };
const VIS = ['battle', 'blocks', 'remix'];
const TAGS = ['돌격형', '회피형', '저격형', '방어형', '상태 머신', '실험작', '연습'];

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };
const now = () => Date.now();
const rid = (n = 10) => { const b = crypto.getRandomValues(new Uint8Array(n)); return [...b].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, n * 1.5); };
async function sha(text) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
// passwords: PBKDF2-SHA256 with a per-user salt, stored as pbkdf2$iterations$salt$hash
const PASS_ITER = 20000;
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function derive(password, salt, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: iter }, key, 256));
}
async function hashPass(password) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return `pbkdf2$${PASS_ITER}$${salt}$${await derive(password, salt, PASS_ITER)}`; }
async function checkPass(password, stored) {
  const [kind, iter, salt, want] = String(stored || '').split('$');
  if (kind !== 'pbkdf2' || !want) { await derive(password, 'x', PASS_ITER); return false; }
  const got = await derive(password, salt, Number(iter));
  let diff = got.length ^ want.length;
  for (let i = 0; i < Math.min(got.length, want.length); i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.lastRanked = new Map();
    this.loginFails = new Map();
    ctx.blockConcurrencyWhile(async () => { this.migrate(); await this.seedOfficial(); });
  }

  q(query, ...args) { return this.sql.exec(query, ...args).toArray(); }
  one(query, ...args) { return this.q(query, ...args)[0] || null; }

  migrate() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, nick TEXT, token TEXT UNIQUE, created INTEGER);
      CREATE TABLE IF NOT EXISTS robots (
        id TEXT PRIMARY KEY, owner TEXT, maker TEXT, name TEXT, descr TEXT, tags TEXT, parts TEXT, colors TEXT,
        version TEXT, visibility TEXT, created INTEGER, updated INTEGER,
        rating REAL, rd REAL, vol REAL, games INTEGER DEFAULT 0, wins INTEGER DEFAULT 0, losses INTEGER DEFAULT 0, draws INTEGER DEFAULT 0,
        likes INTEGER DEFAULT 0, plays INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, badges TEXT DEFAULT '[]', official INTEGER DEFAULT 0,
        remix_of TEXT, blocks INTEGER DEFAULT 0, peak REAL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS robots_rating ON robots(rating);
      CREATE INDEX IF NOT EXISTS robots_owner ON robots(owner);
      CREATE TABLE IF NOT EXISTS versions (hash TEXT PRIMARY KEY, program TEXT, parts TEXT, created INTEGER);
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY, kind TEXT, a TEXT, b TEXT, va TEXT, vb TEXT, map TEXT, seed INTEGER, winner INTEGER, reason TEXT,
        ticks INTEGER, created INTEGER, ra0 REAL, rb0 REAL, ra1 REAL, rb1 REAL, an TEXT, bn TEXT);
      CREATE INDEX IF NOT EXISTS matches_a ON matches(a, created);
      CREATE INDEX IF NOT EXISTS matches_b ON matches(b, created);
      CREATE TABLE IF NOT EXISTS likes (user TEXT, robot TEXT, PRIMARY KEY (user, robot));
      CREATE TABLE IF NOT EXISTS lessons (user TEXT, mission TEXT, stars INTEGER, blocks INTEGER, sec REAL, program TEXT, parts TEXT, updated INTEGER, PRIMARY KEY (user, mission));
      CREATE TABLE IF NOT EXISTS tournaments (id TEXT PRIMARY KEY, title TEXT, descr TEXT, rules TEXT, status TEXT, created INTEGER, deadline INTEGER, ran INTEGER, standings TEXT);
      CREATE TABLE IF NOT EXISTS entries (tour TEXT, owner TEXT, robot TEXT, version TEXT, name TEXT, maker TEXT, parts TEXT, colors TEXT, created INTEGER, PRIMARY KEY (tour, owner));
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS wallet (user TEXT PRIMARY KEY, credits INTEGER, day TEXT, att INTEGER DEFAULT 0, firstwin INTEGER DEFAULT 0, ranked INTEGER DEFAULT 0, earned INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS owned (user TEXT, item TEXT, at INTEGER, PRIMARY KEY (user, item));
      CREATE TABLE IF NOT EXISTS shop (win INTEGER PRIMARY KEY, stock TEXT);
      CREATE TABLE IF NOT EXISTS buys (win INTEGER, item TEXT, user TEXT, at INTEGER, PRIMARY KEY (win, item, user));
    `);
    try { this.sql.exec('ALTER TABLE matches ADD COLUMN tour TEXT'); } catch { /* already there */ }
    try { this.sql.exec('ALTER TABLE matches ADD COLUMN eng INTEGER'); } catch { /* already there */ }
    // ID + password login, several signed-in devices, and a player rating for live battles
    for (const col of ['admin INTEGER DEFAULT 0', 'username TEXT', 'pass TEXT', 'lr REAL', 'lrd REAL', 'lvol REAL', 'lgames INTEGER DEFAULT 0', 'lw INTEGER DEFAULT 0', 'll INTEGER DEFAULT 0', 'ld INTEGER DEFAULT 0']) {
      try { this.sql.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch { /* already there */ }
    }
    this.sql.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT, created INTEGER, seen INTEGER);
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user);
      CREATE TABLE IF NOT EXISTS live (id TEXT PRIMARY KEY, ranked INTEGER, a TEXT, b TEXT, an TEXT, bn TEXT, ra TEXT, rb TEXT, sa INTEGER, sb INTEGER, winner INTEGER, ra0 REAL, ra1 REAL, rb0 REAL, rb1 REAL, created INTEGER);
      CREATE INDEX IF NOT EXISTS live_a ON live(a, created);
      CREATE INDEX IF NOT EXISTS live_b ON live(b, created);
    `);
    // developer accounts named by the owner; more can be added from the dev console
    for (const name of DEV_ACCOUNTS) {
      const u = this.one('SELECT id, admin FROM users WHERE username = ?', name);
      console.log(`dev account ${name}: ${u ? (u.admin ? 'already developer' : 'granted') : 'not registered yet'}`);
      if (u && !u.admin) this.sql.exec('UPDATE users SET admin = 1 WHERE id = ?', u.id);
    }
    // developers own every part and cosmetic, including ones added later
    for (const d of this.q('SELECT id FROM users WHERE admin = 1')) {
      const n = this.giveAll(d.id);
      if (n) console.log(`developer ${d.id}: ${n} items added`);
    }
    this.sql.exec('CREATE INDEX IF NOT EXISTS matches_tour ON matches(tour)');
  }

  async seedOfficial() {
    for (const r of OFFICIAL_ROBOTS) {
      const hash = await this.putVersion(r.program, r.parts);
      const ex = this.one('SELECT id FROM robots WHERE id = ?', r.id);
      if (ex) {
        this.sql.exec('UPDATE robots SET name=?, descr=?, tags=?, parts=?, colors=?, version=?, blocks=? WHERE id=?', r.name, r.desc, JSON.stringify(r.tags), JSON.stringify(r.parts), JSON.stringify(r.colors), hash, countBlocks(r.program), r.id);
      } else {
        const rt = OFFICIAL_RATING[r.id] ?? 1000;
        this.sql.exec(`INSERT INTO robots (id, owner, maker, name, descr, tags, parts, colors, version, visibility, created, updated, rating, rd, vol, badges, official, blocks, peak)
          VALUES (?, 'official', ?, ?, ?, ?, ?, ?, ?, 'remix', 0, 0, ?, 90, 0.06, ?, 1, ?, ?)`,
        r.id, r.maker, r.name, r.desc, JSON.stringify(r.tags), JSON.stringify(r.parts), JSON.stringify(r.colors), hash, rt, JSON.stringify(OFFICIAL_BADGES[r.id] || []), countBlocks(r.program), rt);
      }
    }
  }

  async putVersion(program, parts) {
    const text = JSON.stringify(program);
    const hash = (await sha(JSON.stringify(parts) + '|' + text)).slice(0, 20);
    if (!this.one('SELECT hash FROM versions WHERE hash = ?', hash)) this.sql.exec('INSERT INTO versions (hash, program, parts, created) VALUES (?, ?, ?, ?)', hash, text, JSON.stringify(parts), now());
    return hash;
  }

  // ---------------------------------------------------------------------------
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, '');
    const method = req.method;
    const body = method === 'POST' || method === 'PUT' ? await req.json().catch(() => ({})) : {};
    const token = req.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    const user = token ? this.userByToken(await sha(token)) : null;
    // the developer key, or an account the owner made a developer
    const admin = (!!this.env.ADMIN_KEY && req.headers.get('x-admin-key') === this.env.ADMIN_KEY) || !!user?.admin;
    const ctx = { url, body, user, admin, token };
    try {
      const out = await this.route(method, path, ctx);
      return Response.json(out);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: '서버에서 문제가 생겼어요.' }, { status: 500 });
    }
  }

  userByToken(hash) {
    const s = this.one('SELECT u.id, u.nick, u.username, u.admin FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ?', hash);
    if (s) return s;
    return this.one('SELECT id, nick, username, admin FROM users WHERE token = ?', hash);
  }
  need(ctx) { if (!ctx.user) bad('로그인이 필요해요.', 401); return ctx.user; }

  async route(m, p, ctx) {
    let r;
    if (m === 'POST' && p === '/session') return this.session(ctx);
    if (m === 'POST' && p === '/auth/register') return this.register(ctx);
    if (m === 'POST' && p === '/auth/login') return this.login(ctx);
    if (m === 'POST' && p === '/auth/logout') return this.logout(ctx);
    if (m === 'POST' && p === '/auth/password') return this.changePassword(ctx);
    if (m === 'GET' && p === '/live/me') return this.liveMe(ctx);
    if (m === 'PUT' && p === '/me') return this.setNick(ctx);
    if (m === 'GET' && p === '/me/robots') return this.myRobots(ctx);
    if (m === 'GET' && p === '/gallery') return this.gallery(ctx);
    if (m === 'GET' && p === '/ranking') return this.ranking(ctx);
    if (m === 'POST' && p === '/robots') return this.publish(ctx);
    if (m === 'POST' && p === '/ranked') return this.ranked(ctx);
    if (m === 'POST' && p === '/challenge') return this.challenge(ctx);
    if ((r = p.match(/^\/robot\/([\w-]+)$/))) {
      if (m === 'GET') return this.robot(r[1], ctx);
      if (m === 'DELETE') return this.unpublish(r[1], ctx);
    }
    if (m === 'POST' && (r = p.match(/^\/robot\/([\w-]+)\/like$/))) return this.like(r[1], ctx);
    if (m === 'POST' && (r = p.match(/^\/robot\/([\w-]+)\/play$/))) { this.sql.exec('UPDATE robots SET plays = plays + 1 WHERE id = ?', r[1]); return { ok: true }; }
    if (m === 'GET' && (r = p.match(/^\/match\/([\w-]+)$/))) return this.match(r[1], ctx);
    if (m === 'GET' && p === '/me/lessons') return this.myLessons(ctx);
    if (m === 'POST' && p === '/me/lessons') return this.submitLesson(ctx);
    if (m === 'GET' && p === '/tournaments') return this.tournaments(ctx);
    if ((r = p.match(/^\/tournament\/([\w-]+)$/)) && m === 'GET') return this.tournament(r[1], ctx);
    if ((r = p.match(/^\/tournament\/([\w-]+)\/enter$/))) {
      if (m === 'POST') return this.enter(r[1], ctx);
      if (m === 'DELETE') return this.withdraw(r[1], ctx);
    }
    if (m === 'GET' && p === '/me/wallet') return this.myWallet(ctx);
    if (m === 'GET' && p === '/shop') return this.shopView(ctx);
    if (m === 'POST' && p === '/shop/buy') return this.buy(ctx);
    if (p.startsWith('/admin/')) {
      if (!ctx.admin) bad('개발자 키가 맞지 않아요.', 403);
      if (m === 'GET' && p === '/admin/stats') return this.adminStats();
      if (m === 'GET' && p === '/admin/robots') return this.adminRobots(ctx);
      if (m === 'POST' && p === '/admin/tournaments') return this.createTournament(ctx);
      if (m === 'POST' && p === '/admin/credits') return this.adminCredits(ctx);
      if (m === 'POST' && p === '/admin/shop/reroll') return this.adminReroll(ctx);
      if (m === 'GET' && p === '/admin/devs') return this.devList();
      if (m === 'POST' && p === '/admin/devs') return this.devSet(ctx);
      if ((r = p.match(/^\/admin\/tournament\/([\w-]+)$/)) && m === 'POST') return this.editTournament(r[1], ctx);
      if ((r = p.match(/^\/admin\/tournament\/([\w-]+)\/run$/)) && m === 'POST') return this.runTournament(r[1], ctx);
      if ((r = p.match(/^\/admin\/robot\/([\w-]+)$/))) {
        if (m === 'GET') return this.robot(r[1], ctx);
        if (m === 'POST') return this.adminEdit(r[1], ctx);
      }
    }
    bad('없는 주소예요.', 404);
  }

  // ---- accounts ----------------------------------------------------------------
  pub(u) { return { id: u.id, nick: u.nick, username: u.username || null, ...(u.admin ? { admin: true } : {}) }; }
  async session(ctx) {
    if (ctx.user) return { user: this.pub(ctx.user) };
    const token = rid(24) + rid(24);
    const id = 'u' + rid(10);
    const nick = String(ctx.body.nick || '').trim().slice(0, 16) || '정비사' + Math.floor(1000 + Math.random() * 9000);
    this.sql.exec('INSERT INTO users (id, nick, token, created) VALUES (?, ?, ?, ?)', id, nick, await sha(token), now());
    return { user: { id, nick, username: null }, token };
  }

  // Signing up turns the guest account in this browser into a named one, so its
  // robots, credits and lessons stay. Logging in opens a new session for an
  // existing account on this device.
  async register(ctx) {
    const username = String(ctx.body.username || '').trim().toLowerCase();
    const password = String(ctx.body.password || '');
    if (!/^[a-z0-9_]{4,16}$/.test(username)) bad('아이디는 영문 소문자, 숫자, 밑줄(_)로 4~16자예요.');
    if (password.length < 6 || password.length > 64) bad('비밀번호는 6~64자로 정해 주세요.');
    if (this.one('SELECT id FROM users WHERE username = ?', username)) bad('이미 쓰고 있는 아이디예요.', 409);
    let u = ctx.user, token = null;
    if (u && u.username) bad('이미 가입한 계정이에요. 로그아웃한 뒤 새로 가입해 주세요.');
    if (!u) { const s = await this.session({ ...ctx, user: null }); u = s.user; token = s.token; }
    this.sql.exec('UPDATE users SET username = ?, pass = ? WHERE id = ?', username, await hashPass(password), u.id);
    const nick = String(ctx.body.nick || '').trim().slice(0, 16);
    if (nick) { this.sql.exec('UPDATE users SET nick = ? WHERE id = ?', nick, u.id); this.sql.exec('UPDATE robots SET maker = ? WHERE owner = ?', nick, u.id); }
    const row = this.one('SELECT id, nick, username, admin FROM users WHERE id = ?', u.id);
    return { user: this.pub(row), ...(token ? { token } : {}) };
  }

  async login(ctx) {
    const username = String(ctx.body.username || '').trim().toLowerCase();
    const password = String(ctx.body.password || '');
    const fail = this.loginFails.get(username);
    if (fail && fail.n >= 5 && now() - fail.at < 60_000) bad(`로그인을 여러 번 실패했어요. ${Math.ceil((60_000 - (now() - fail.at)) / 1000)}초 뒤에 다시 해 주세요.`, 429);
    const row = username ? this.one('SELECT id, nick, username, pass, admin FROM users WHERE username = ?', username) : null;
    if (!row || !(await checkPass(password, row.pass))) {
      const f = fail && now() - fail.at < 60_000 ? fail : { n: 0 };
      this.loginFails.set(username, { n: f.n + 1, at: now() });
      bad('아이디나 비밀번호가 맞지 않아요.', 401);
    }
    this.loginFails.delete(username);
    const token = rid(24) + rid(24);
    this.sql.exec('INSERT INTO sessions (hash, user, created, seen) VALUES (?, ?, ?, ?)', await sha(token), row.id, now(), now());
    // what the guest in this browser leaves behind (it stays reachable by its account code)
    let left = null;
    const g = ctx.user && !ctx.user.username && ctx.user.id !== row.id ? ctx.user : null;
    if (g) {
      const robots = this.one('SELECT COUNT(*) AS n FROM robots WHERE owner = ?', g.id).n;
      const lessons = this.one('SELECT COUNT(*) AS n FROM lessons WHERE user = ?', g.id).n;
      const items = this.one('SELECT COUNT(*) AS n FROM owned WHERE user = ?', g.id).n;
      if (robots || lessons || items) left = { robots, lessons, items };
    }
    return { user: this.pub(row), token, left };
  }

  async logout(ctx) {
    if (ctx.token) this.sql.exec('DELETE FROM sessions WHERE hash = ?', await sha(ctx.token));
    return { ok: true };
  }

  async changePassword(ctx) {
    const u = this.need(ctx);
    const row = this.one('SELECT pass FROM users WHERE id = ?', u.id);
    if (!row.pass) bad('아직 가입하지 않은 계정이에요.');
    if (!(await checkPass(String(ctx.body.old || ''), row.pass))) bad('지금 비밀번호가 맞지 않아요.', 401);
    const next = String(ctx.body.password || '');
    if (next.length < 6 || next.length > 64) bad('비밀번호는 6~64자로 정해 주세요.');
    this.sql.exec('UPDATE users SET pass = ? WHERE id = ?', await hashPass(next), u.id);
    // every other device has to sign in again
    const keep = ctx.token ? await sha(ctx.token) : '';
    this.sql.exec('DELETE FROM sessions WHERE user = ? AND hash != ?', u.id, keep);
    return { ok: true };
  }
  setNick(ctx) {
    const u = this.need(ctx);
    const nick = String(ctx.body.nick || '').trim().slice(0, 16);
    if (!nick) bad('닉네임을 입력해 주세요.');
    this.sql.exec('UPDATE users SET nick = ? WHERE id = ?', nick, u.id);
    this.sql.exec('UPDATE robots SET maker = ? WHERE owner = ?', nick, u.id);
    return { user: { id: u.id, nick } };
  }

  // ---- robots ------------------------------------------------------------------
  meta(row, ctx) {
    return {
      id: row.id, name: row.name, maker: row.maker, desc: row.descr, tags: J(row.tags, []), parts: J(row.parts, {}), colors: J(row.colors, {}),
      visibility: row.visibility, rating: Math.round(row.rating), rd: Math.round(row.rd), games: row.games, wins: row.wins, losses: row.losses, draws: row.draws,
      likes: row.likes, plays: row.plays, badges: J(row.badges, []), official: !!row.official, created: row.created, updated: row.updated,
      blocks: row.blocks, placing: !row.official && row.games < PLACEMENT_GAMES, mine: !!ctx?.user && row.owner === ctx.user.id,
      remixOf: row.remix_of ? J(row.remix_of, null) : null, version: row.version, hidden: !!row.hidden, peak: Math.round(row.peak || row.rating),
    };
  }

  gallery(ctx) {
    const s = ctx.url.searchParams;
    const tab = s.get('tab') || 'staff', q = (s.get('q') || '').trim(), tag = s.get('tag') || '';
    const limit = Math.min(60, Number(s.get('limit')) || 36), offset = Math.max(0, Number(s.get('offset')) || 0);
    const where = ['hidden = 0'], args = [];
    if (tab === 'staff') where.push(`badges LIKE '%"staff"%'`);
    if (tab === 'official') where.push('official = 1');
    if (tab === 'new') where.push('official = 0');
    if (tab === 'badge') where.push(`badges != '[]'`);
    if (q) { where.push('(name LIKE ? OR maker LIKE ? OR descr LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (tag) { where.push('tags LIKE ?'); args.push(`%"${tag}"%`); }
    const order = { staff: 'updated DESC', top: 'rating DESC', new: 'created DESC', popular: '(likes * 3 + plays) DESC, rating DESC', official: 'rating ASC', badge: 'updated DESC' }[tab] || 'rating DESC';
    const rows = this.q(`SELECT * FROM robots WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, limit, offset);
    const liked = ctx.user ? new Set(this.q('SELECT robot FROM likes WHERE user = ?', ctx.user.id).map((x) => x.robot)) : new Set();
    const total = this.one(`SELECT COUNT(*) AS n FROM robots WHERE ${where.join(' AND ')}`, ...args).n;
    return { robots: rows.map((r) => ({ ...this.meta(r, ctx), liked: liked.has(r.id) })), total, stats: this.stats() };
  }

  stats() {
    return {
      robots: this.one('SELECT COUNT(*) AS n FROM robots WHERE hidden = 0').n,
      makers: this.one(`SELECT COUNT(DISTINCT owner) AS n FROM robots WHERE official = 0`).n,
      matches: this.one('SELECT COUNT(*) AS n FROM matches').n,
    };
  }

  robot(id, ctx) {
    const row = this.one('SELECT * FROM robots WHERE id = ?', id);
    if (!row || (row.hidden && !ctx.admin && row.owner !== ctx.user?.id)) bad('로봇을 찾을 수 없어요.', 404);
    const m = this.meta(row, ctx);
    const canSee = row.visibility !== 'battle' || ctx.admin || m.mine;
    if (canSee) m.program = J(this.one('SELECT program FROM versions WHERE hash = ?', row.version)?.program, null);
    m.liked = !!(ctx.user && this.one('SELECT 1 AS x FROM likes WHERE user = ? AND robot = ?', ctx.user.id, id));
    m.recent = this.q('SELECT id, kind, a, b, an, bn, winner, reason, created, ra0, ra1, rb0, rb1, map FROM matches WHERE (a = ? OR b = ?) AND kind = \'ranked\' ORDER BY created DESC LIMIT 12', id, id)
      .map((x) => ({ id: x.id, side: x.a === id ? 0 : 1, opp: x.a === id ? { id: x.b, name: x.bn } : { id: x.a, name: x.an }, result: x.winner === -1 ? 'draw' : (x.winner === (x.a === id ? 0 : 1) ? 'win' : 'lose'), delta: Math.round(x.a === id ? x.ra1 - x.ra0 : x.rb1 - x.rb0), created: x.created, map: x.map }));
    m.rank = row.official || row.games < PLACEMENT_GAMES ? null : this.one('SELECT COUNT(*) AS n FROM robots WHERE hidden = 0 AND official = 0 AND games >= ? AND rating > ?', PLACEMENT_GAMES, row.rating).n + 1;
    return m;
  }

  validate(b) {
    const r = b.robot || {};
    if (!/^my-[a-z0-9]{4,32}$/.test(r.id || '')) bad('로봇 id가 올바르지 않아요.');
    const name = String(r.name || '').trim().slice(0, 24);
    if (!name) bad('로봇 이름을 입력해 주세요.');
    if (!r.parts || !validParts(r.parts)) bad('부품 구성이 올바르지 않거나 무게 한도를 넘었어요.');
    const text = JSON.stringify(r.program || {});
    if (text.length > 200000) bad('프로그램이 너무 커요.');
    let compiled;
    try { compiled = compileProgram(r.program); } catch { bad('블록 프로그램을 읽을 수 없어요.'); }
    if (compiled.blockCount > 600) bad('블록은 600개까지 올릴 수 있어요.');
    const colors = {};
    for (const k of ['main', 'sub', 'glow']) colors[k] = /^#[0-9a-f]{6}$/i.test(r.colors?.[k] || '') ? r.colors[k] : '#888888';
    Object.assign(colors, cleanLooks(r.colors));
    return {
      id: r.id, name, desc: String(r.desc || '').trim().slice(0, 140), tags: (Array.isArray(r.tags) ? r.tags : []).filter((t) => TAGS.includes(t)).slice(0, 4),
      parts: r.parts, colors, program: r.program, visibility: VIS.includes(r.visibility) ? r.visibility : 'blocks', blocks: compiled.blockCount,
      remixOf: r.remixOf && typeof r.remixOf === 'object' ? { id: String(r.remixOf.id || '').slice(0, 40), name: String(r.remixOf.name || '').slice(0, 24), maker: String(r.remixOf.maker || '').slice(0, 16) } : null,
    };
  }

  async publish(ctx) {
    const u = this.need(ctx);
    const r = this.validate(ctx.body);
    const missing = partsOwned(r.parts, this.ownedSet(u.id));
    if (missing.length) bad(`아직 갖고 있지 않은 부품이 있어요: ${missing.join(', ')}`, 403);
    // cosmetics the player does not own are simply left off
    const owned = this.ownedSet(u.id);
    r.colors = { main: r.colors.main, sub: r.colors.sub, glow: r.colors.glow, ...cleanLooks(r.colors, owned) };
    const ex = this.one('SELECT owner, version FROM robots WHERE id = ?', r.id);
    if (ex && ex.owner !== u.id) bad('다른 사람의 로봇이에요.', 403);
    if (!ex && this.one('SELECT COUNT(*) AS n FROM robots WHERE owner = ?', u.id).n >= 30) bad('한 사람이 올릴 수 있는 로봇은 30개까지예요.');
    const hash = await this.putVersion(r.program, r.parts);
    const t = now();
    if (ex) {
      this.sql.exec('UPDATE robots SET name=?, descr=?, tags=?, parts=?, colors=?, version=?, visibility=?, updated=?, maker=?, blocks=? WHERE id=?',
        r.name, r.desc, JSON.stringify(r.tags), JSON.stringify(r.parts), JSON.stringify(r.colors), hash, r.visibility, t, u.nick, r.blocks, r.id);
    } else {
      this.sql.exec(`INSERT INTO robots (id, owner, maker, name, descr, tags, parts, colors, version, visibility, created, updated, rating, rd, vol, remix_of, blocks, peak)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 350, 0.06, ?, ?, ?)`,
      r.id, u.id, u.nick, r.name, r.desc, JSON.stringify(r.tags), JSON.stringify(r.parts), JSON.stringify(r.colors), hash, r.visibility, t, t, START_RATING, r.remixOf ? JSON.stringify(r.remixOf) : null, r.blocks, START_RATING);
    }
    return { robot: this.meta(this.one('SELECT * FROM robots WHERE id = ?', r.id), ctx) };
  }

  unpublish(id, ctx) {
    const u = this.need(ctx);
    const row = this.one('SELECT owner FROM robots WHERE id = ?', id);
    if (!row) return { ok: true };
    if (row.owner !== u.id) bad('다른 사람의 로봇이에요.', 403);
    this.sql.exec('DELETE FROM robots WHERE id = ?', id);
    this.sql.exec('DELETE FROM likes WHERE robot = ?', id);
    return { ok: true };
  }

  myRobots(ctx) {
    const u = this.need(ctx);
    return { robots: this.q('SELECT * FROM robots WHERE owner = ? ORDER BY updated DESC', u.id).map((r) => this.meta(r, ctx)) };
  }

  like(id, ctx) {
    const u = this.need(ctx);
    if (!this.one('SELECT id FROM robots WHERE id = ?', id)) bad('로봇을 찾을 수 없어요.', 404);
    const has = this.one('SELECT 1 AS x FROM likes WHERE user = ? AND robot = ?', u.id, id);
    if (has) this.sql.exec('DELETE FROM likes WHERE user = ? AND robot = ?', u.id, id);
    else this.sql.exec('INSERT INTO likes (user, robot) VALUES (?, ?)', u.id, id);
    this.sql.exec('UPDATE robots SET likes = (SELECT COUNT(*) FROM likes WHERE robot = ?) WHERE id = ?', id, id);
    return { liked: !has, likes: this.one('SELECT likes FROM robots WHERE id = ?', id).likes };
  }

  ranking(ctx) {
    const s = ctx.url.searchParams;
    const limit = Math.min(200, Number(s.get('limit')) || 100);
    const rows = this.q('SELECT * FROM robots WHERE hidden = 0 AND (official = 1 OR games >= ?) ORDER BY rating DESC LIMIT ?', PLACEMENT_GAMES, limit);
    const rising = this.q(`SELECT r.*, SUM(CASE WHEN m.a = r.id THEN m.ra1 - m.ra0 ELSE m.rb1 - m.rb0 END) AS gain FROM matches m JOIN robots r ON (r.id = m.a OR r.id = m.b)
      WHERE m.kind = 'ranked' AND m.created > ? AND r.hidden = 0 AND r.official = 0 GROUP BY r.id HAVING gain > 0 ORDER BY gain DESC LIMIT 10`, now() - 7 * 864e5);
    return { robots: rows.map((r) => this.meta(r, ctx)), rising: rising.map((r) => ({ ...this.meta(r, ctx), gain: Math.round(r.gain) })) };
  }

  // ---- battles -----------------------------------------------------------------
  loadDef(row) {
    const v = this.one('SELECT program, parts FROM versions WHERE hash = ?', row.version);
    return { name: row.name, parts: J(v.parts, J(row.parts, {})), program: J(v.program, null) };
  }

  async ranked(ctx) {
    const u = this.need(ctx);
    const id = String(ctx.body.robot || '');
    const me = this.one('SELECT * FROM robots WHERE id = ?', id);
    if (!me || me.owner !== u.id) bad('내가 올린 로봇만 랭크전에 나갈 수 있어요.', 403);
    if (me.hidden) bad('운영 정책으로 숨겨진 로봇이에요.', 403);
    const last = this.lastRanked.get(u.id) || 0;
    if (now() - last < 4000) bad('조금만 기다렸다가 다시 시도해 주세요.', 429);
    this.lastRanked.set(u.id, now());
    // similar rating first: the window widens until someone fits
    const recent = new Set(this.q("SELECT CASE WHEN a = ? THEN b ELSE a END AS o FROM matches WHERE (a = ? OR b = ?) AND kind = 'ranked' ORDER BY created DESC LIMIT 3", id, id, id).map((x) => x.o));
    const pool = this.q('SELECT * FROM robots WHERE hidden = 0 AND id != ? AND owner != ? ORDER BY ABS(rating - ?) LIMIT 40', id, u.id, me.rating);
    if (!pool.length) bad('아직 맞붙을 상대가 없어요.', 409);
    let opp = null, window = 50;
    for (; window <= 300 && !opp; window += 50) {
      const fit = pool.filter((p) => Math.abs(p.rating - me.rating) <= window);
      const fresh = fit.filter((p) => !recent.has(p.id));
      const list = fresh.length ? fresh : fit;
      if (list.length) opp = list[Math.floor(Math.random() * list.length)];
    }
    if (!opp) opp = pool[0];
    const maps = Object.keys(MAPS);
    const map = maps[Math.floor(Math.random() * maps.length)], seed = Math.floor(Math.random() * 1e9);
    const result = simulate({ robots: [this.loadDef(me), this.loadDef(opp)], map, seed, trace: [false, false] });
    const score = result.winner === -1 ? 0.5 : result.winner === 0 ? 1 : 0;
    const A = { rating: me.rating, rd: me.rd, vol: me.vol }, B = { rating: opp.rating, rd: opp.rd, vol: opp.vol };
    const A1 = glicko(A, B, score), B1 = opp.official ? { ...B, rating: B.rating + (glicko(B, A, 1 - score).rating - B.rating) * 0.35 } : glicko(B, A, 1 - score);
    const ca = score === 1 ? 'wins' : score === 0 ? 'losses' : 'draws', cb = score === 1 ? 'losses' : score === 0 ? 'wins' : 'draws';
    this.sql.exec(`UPDATE robots SET rating=?, rd=?, vol=?, games=games+1, ${ca}=${ca}+1, peak=MAX(peak, ?) WHERE id=?`, A1.rating, A1.rd, A1.vol, A1.rating, me.id);
    this.sql.exec(`UPDATE robots SET rating=?, rd=?, vol=?, games=games+1, ${cb}=${cb}+1, peak=MAX(peak, ?) WHERE id=?`, B1.rating, B1.rd, B1.vol, B1.rating, opp.id);
    const mid = 'm' + rid(10);
    this.sql.exec(`INSERT INTO matches (eng, id, kind, a, b, va, vb, map, seed, winner, reason, ticks, created, ra0, rb0, ra1, rb1, an, bn) VALUES (${ENGINE}, ?, 'ranked', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      mid, me.id, opp.id, me.version, opp.version, map, seed, result.winner, result.reason, result.ticks, now(), A.rating, B.rating, A1.rating, B1.rating, me.name, opp.name);
    const after = this.one('SELECT * FROM robots WHERE id = ?', me.id);
    const reward = this.rankedReward(u.id, score);
    return {
      reward,
      match: { id: mid, kind: 'ranked', map, seed, window, before: Math.round(A.rating), after: Math.round(A1.rating), placing: after.games < PLACEMENT_GAMES, games: after.games },
      robots: [this.meta(after, ctx), this.meta(this.one('SELECT * FROM robots WHERE id = ?', opp.id), ctx)],
      result: slim(result),
    };
  }

  // practice battle against a robot whose blocks are not public: the server
  // computes it so the code never leaves the server
  challenge(ctx) {
    const b = ctx.body;
    const opp = this.one('SELECT * FROM robots WHERE id = ? AND hidden = 0', String(b.opponent || ''));
    if (!opp) bad('상대 로봇을 찾을 수 없어요.', 404);
    const mine = b.mine || {};
    if (!mine.parts || !validParts(mine.parts)) bad('내 로봇 부품 구성이 올바르지 않아요.');
    if (JSON.stringify(mine.program || {}).length > 200000) bad('프로그램이 너무 커요.');
    const missing = partsOwned(mine.parts, ctx.user ? this.ownedSet(ctx.user.id) : new Set());
    if (missing.length) bad(`아직 갖고 있지 않은 부품이 있어요: ${missing.join(', ')}`, 403);
    const map = MAPS[b.map] ? b.map : 'plain', seed = Number(b.seed) >>> 0;
    this.sql.exec('UPDATE robots SET plays = plays + 1 WHERE id = ?', opp.id);
    const result = simulate({ robots: [{ name: String(mine.name || '내 로봇').slice(0, 24), parts: mine.parts, program: mine.program }, this.loadDef(opp)], map, seed, trace: [false, false] });
    return { result: slim(result), robots: [null, this.meta(opp, ctx)] };
  }

  match(id, ctx) {
    const m = this.one('SELECT * FROM matches WHERE id = ?', id);
    if (!m) bad('경기 기록을 찾을 수 없어요.', 404);
    const ver = (h) => this.one('SELECT program, parts FROM versions WHERE hash = ?', h);
    const va = ver(m.va), vb = ver(m.vb);
    const ra = this.one('SELECT * FROM robots WHERE id = ?', m.a), rb = this.one('SELECT * FROM robots WHERE id = ?', m.b);
    const result = simulate({ robots: [{ name: m.an, parts: J(va.parts), program: J(va.program) }, { name: m.bn, parts: J(vb.parts), program: J(vb.program) }], map: m.map, seed: m.seed, trace: [false, false], aimV1: (m.eng || 1) < 2 });
    const fallback = (name, parts) => ({ name, maker: '알 수 없음', parts, colors: {}, rating: 0 });
    return {
      match: { id: m.id, kind: m.kind, map: m.map, seed: m.seed, tour: m.tour || null, created: m.created, ...(m.kind === 'ranked' ? { before: Math.round(m.ra0), after: Math.round(m.ra1), beforeB: Math.round(m.rb0), afterB: Math.round(m.rb1) } : {}) },
      robots: [ra ? { ...this.meta(ra, ctx), parts: J(va.parts) } : fallback(m.an, J(va.parts)), rb ? { ...this.meta(rb, ctx), parts: J(vb.parts) } : fallback(m.bn, J(vb.parts))],
      result: slim(result),
    };
  }

  // ---- learning course: the server re-judges every submission --------------------
  myLessons(ctx) {
    const u = this.need(ctx);
    const out = {};
    for (const r of this.q('SELECT mission, stars, blocks, sec FROM lessons WHERE user = ?', u.id)) out[r.mission] = { cleared: true, stars: r.stars, blocks: r.blocks, sec: r.sec };
    return { lessons: out };
  }
  submitLesson(ctx) {
    const u = this.need(ctx);
    const b = ctx.body;
    const m = findMission(String(b.mission || ''));
    if (!m) bad('없는 미션이에요.', 404);
    const parts = m.hardware ? b.parts : m.parts;
    if (!parts || !validParts(parts)) bad('부품 구성이 올바르지 않아요.');
    if (m.hardware && partsOwned(parts, this.ownedSet(u.id)).length) bad('아직 갖고 있지 않은 부품이 있어요.', 403);
    if (JSON.stringify(b.program || {}).length > 200000) bad('프로그램이 너무 커요.');
    let results;
    try { results = missionRuns(m).map(({ map, seed }) => simulate({ robots: [{ name: 'me', parts, program: b.program }, m.target], map, seed, trace: [false, false] })); } catch { bad('블록 프로그램을 읽을 수 없어요.'); }
    const j = judge(m, b.program, results, countBlocks(b.program));
    if (!j.clear) return { judge: { clear: false, checks: j.checks } };
    const cur = this.one('SELECT stars, blocks, sec FROM lessons WHERE user = ? AND mission = ?', u.id, m.id);
    const better = !cur || j.stars > cur.stars || (j.stars === cur.stars && (j.blocks < cur.blocks || (j.blocks === cur.blocks && j.sec < cur.sec)));
    if (better) this.sql.exec('INSERT OR REPLACE INTO lessons (user, mission, stars, blocks, sec, program, parts, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', u.id, m.id, j.stars, j.blocks, j.sec, JSON.stringify(b.program), JSON.stringify(parts), now());
    const gained = [];
    if (!cur) gained.push(['미션 첫 클리어', REWARDS.missionClear]);
    const newStars = j.stars - (cur ? cur.stars : 0);
    if (newStars > 0) gained.push([`새 별 ${newStars}개`, REWARDS.missionStar * newStars]);
    const reward = gained.length ? this.give(u.id, gained) : null;
    return { judge: { clear: true, stars: j.stars, blocks: j.blocks, sec: j.sec }, saved: better, reward };
  }

  // ---- tournaments: staff open a league, players enter one robot each ------------
  tourMeta(t, ctx) {
    const n = this.one('SELECT COUNT(*) AS n FROM entries WHERE tour = ?', t.id).n;
    const mine = ctx?.user ? this.one('SELECT robot, name FROM entries WHERE tour = ? AND owner = ?', t.id, ctx.user.id) : null;
    const st = J(t.standings, null);
    return { id: t.id, title: t.title, desc: t.descr, rules: J(t.rules, {}), status: t.status, created: t.created, deadline: t.deadline, ran: t.ran, entries: n, mine, podium: st ? st.slice(0, 3) : null };
  }
  tournaments(ctx) {
    return { tournaments: this.q("SELECT * FROM tournaments ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'closed' THEN 1 ELSE 2 END, created DESC LIMIT 50").map((t) => this.tourMeta(t, ctx)) };
  }
  tournament(id, ctx) {
    const t = this.one('SELECT * FROM tournaments WHERE id = ?', id);
    if (!t) bad('대회를 찾을 수 없어요.', 404);
    const out = this.tourMeta(t, ctx);
    out.entryList = this.q('SELECT robot, name, maker, parts, colors, created FROM entries WHERE tour = ? ORDER BY created', id).map((e) => ({ id: e.robot, name: e.name, maker: e.maker, parts: J(e.parts, {}), colors: J(e.colors, {}), created: e.created }));
    out.standings = J(t.standings, null);
    if (t.status === 'done') out.matches = this.q('SELECT id, a, b, an, bn, winner, reason, ticks, map FROM matches WHERE tour = ? ORDER BY rowid', id);
    return out;
  }
  enter(id, ctx) {
    const u = this.need(ctx);
    const t = this.one('SELECT * FROM tournaments WHERE id = ?', id);
    if (!t) bad('대회를 찾을 수 없어요.', 404);
    if (t.status !== 'open' || (t.deadline && now() > t.deadline)) bad('참가 신청이 마감됐어요.', 409);
    const r = this.one('SELECT * FROM robots WHERE id = ?', String(ctx.body.robot || ''));
    if (!r || r.owner !== u.id) bad('내가 갤러리에 올린 로봇만 참가할 수 있어요.', 403);
    if (r.hidden) bad('운영 정책으로 숨겨진 로봇이에요.', 403);
    const def = this.loadDef(r);
    const why = checkRules(J(t.rules, {}), def.parts, def.program);
    if (why.length) bad('대회 규칙에 맞지 않아요: ' + why.join(', '));
    if (this.one('SELECT COUNT(*) AS n FROM entries WHERE tour = ? AND owner != ?', id, u.id).n >= 32) bad('참가 자리가 다 찼어요.', 409);
    this.sql.exec('INSERT OR REPLACE INTO entries (tour, owner, robot, version, name, maker, parts, colors, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, u.id, r.id, r.version, r.name, r.maker, JSON.stringify(def.parts), r.colors, now());
    return this.tournament(id, ctx);
  }
  withdraw(id, ctx) {
    const u = this.need(ctx);
    const t = this.one('SELECT status FROM tournaments WHERE id = ?', id);
    if (!t) bad('대회를 찾을 수 없어요.', 404);
    if (t.status !== 'open') bad('이미 마감된 대회예요.', 409);
    this.sql.exec('DELETE FROM entries WHERE tour = ? AND owner = ?', id, u.id);
    return this.tournament(id, ctx);
  }
  createTournament(ctx) {
    const b = ctx.body;
    const title = String(b.title || '').trim().slice(0, 40);
    if (!title) bad('대회 이름을 입력해 주세요.');
    const id = 't' + rid(8);
    const rules = {};
    if (Number(b.rules?.maxBlocks) > 0) rules.maxBlocks = Math.min(600, Math.floor(Number(b.rules.maxBlocks)));
    for (const k of ['weapon', 'cpu', 'chassis', 'mobility']) if (Array.isArray(b.rules?.[k]) && b.rules[k].length) rules[k] = b.rules[k].map(String).slice(0, 6);
    if (b.rules?.noModule) rules.noModule = true;
    const deadline = Number(b.deadline) > now() ? Number(b.deadline) : null;
    this.sql.exec('INSERT INTO tournaments (id, title, descr, rules, status, created, deadline) VALUES (?, ?, ?, ?, ?, ?, ?)', id, title, String(b.desc || '').trim().slice(0, 300), JSON.stringify(rules), 'open', now(), deadline);
    return this.tournament(id, ctx);
  }
  editTournament(id, ctx) {
    const t = this.one('SELECT * FROM tournaments WHERE id = ?', id);
    if (!t) bad('대회를 찾을 수 없어요.', 404);
    const st = ctx.body.status;
    if (st === 'delete') { this.sql.exec('DELETE FROM entries WHERE tour = ?', id); this.sql.exec('DELETE FROM matches WHERE tour = ?', id); this.sql.exec('DELETE FROM tournaments WHERE id = ?', id); return { ok: true }; }
    if (['open', 'closed'].includes(st) && t.status !== 'done') this.sql.exec('UPDATE tournaments SET status = ? WHERE id = ?', st, id);
    return this.tournament(id, ctx);
  }
  // a league: every pair plays twice with sides swapped. win 3, draw 1; ties broken by damage dealt
  runTournament(id, ctx) {
    const t = this.one('SELECT * FROM tournaments WHERE id = ?', id);
    if (!t) bad('대회를 찾을 수 없어요.', 404);
    if (t.status === 'done') bad('이미 끝난 대회예요.', 409);
    const es = this.q('SELECT * FROM entries WHERE tour = ? ORDER BY created', id);
    if (es.length < 2) bad('참가 로봇이 2개 이상이어야 해요.', 409);
    const defs = es.map((e) => { const v = this.one('SELECT program, parts FROM versions WHERE hash = ?', e.version); return { name: e.name, parts: J(v.parts, {}), program: J(v.program, null) }; });
    const table = es.map((e) => ({ id: e.robot, name: e.name, maker: e.maker, owner: e.owner, parts: J(e.parts, {}), colors: J(e.colors, {}), p: 0, w: 0, d: 0, l: 0, dmg: 0 }));
    const maps = Object.keys(MAPS);
    let g = 0;
    this.sql.exec('DELETE FROM matches WHERE tour = ?', id);
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) for (const [a, b] of [[i, j], [j, i]]) {
      const map = maps[g % maps.length], seed = (g * 7919 + 17) >>> 0; g++;
      const r = simulate({ robots: [defs[a], defs[b]], map, seed, trace: [false, false] });
      const A = table[a], B = table[b];
      A.dmg += r.robots[0].stats.dmg; B.dmg += r.robots[1].stats.dmg;
      if (r.winner === 0) { A.w++; A.p += 3; B.l++; } else if (r.winner === 1) { B.w++; B.p += 3; A.l++; } else { A.d++; B.d++; A.p++; B.p++; }
      this.sql.exec(`INSERT INTO matches (eng, id, kind, a, b, va, vb, map, seed, winner, reason, ticks, created, an, bn, tour) VALUES (${ENGINE}, ?, 'tour', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        'm' + rid(10), es[a].robot, es[b].robot, es[a].version, es[b].version, map, seed, r.winner, r.reason, r.ticks, now(), es[a].name, es[b].name, id);
    }
    table.sort((x, y) => y.p - x.p || y.dmg - x.dmg);
    table.forEach((x, k) => { x.rank = k + 1; x.dmg = Math.round(x.dmg); });
    this.sql.exec("UPDATE tournaments SET status = 'done', ran = ?, standings = ? WHERE id = ?", now(), JSON.stringify(table), id);
    // credits for every entrant, more for the podium
    table.forEach((x, k) => {
      const n = REWARDS.tournament[k] ?? REWARDS.tournamentEntry;
      x.prize = n;
      this.give(x.owner, [[`대회 「${t.title}」 ${k + 1}위`, n]]);
    });
    this.sql.exec('UPDATE tournaments SET standings = ? WHERE id = ?', JSON.stringify(table), id);
    // the winner's robot gets the champion badge
    const champ = this.one('SELECT badges FROM robots WHERE id = ?', table[0].id);
    if (champ) { const bs = J(champ.badges, []); if (!bs.includes('champion')) this.sql.exec('UPDATE robots SET badges = ? WHERE id = ?', JSON.stringify([...bs, 'champion']), table[0].id); }
    return this.tournament(id, ctx);
  }

  // ---- live battles: called by the Matchmaker and Duel objects over RPC ------------------
  liveRating(uid) {
    const r = this.one('SELECT lr, lrd, lvol, lgames, lw, ll, ld FROM users WHERE id = ?', uid) || {};
    return { rating: r.lr ?? START_RATING, rd: r.lrd ?? 350, vol: r.lvol ?? 0.06, games: r.lgames || 0, wins: r.lw || 0, losses: r.ll || 0, draws: r.ld || 0 };
  }
  async liveWho(token) {
    if (!token) return null;
    const u = this.userByToken(await sha(String(token)));
    if (!u) return null;
    const r = this.liveRating(u.id);
    return { id: u.id, nick: u.nick, username: u.username || null, rating: Math.round(r.rating), games: r.games };
  }
  // null when this player may bring these parts, else the reason
  liveCheck(uid, parts) {
    if (!parts || !validParts(parts)) return '부품 구성이 올바르지 않아요.';
    const missing = partsOwned(parts, this.ownedSet(uid));
    return missing.length ? `아직 갖고 있지 않은 부품이 있어요: ${missing.join(', ')}` : null;
  }
  liveFinish({ id, ranked, seats, wins, winner }) {
    const out = [null, null];
    let r0 = [null, null], r1 = [null, null];
    if (ranked) {
      const P = seats.map((x) => this.liveRating(x.uid));
      const score0 = winner === 0 ? 1 : winner === 1 ? 0 : 0.5;
      const N = [glicko(P[0], P[1], score0), glicko(P[1], P[0], 1 - score0)];
      seats.forEach((x, i) => {
        const sc = i === 0 ? score0 : 1 - score0;
        const col = sc === 1 ? 'lw' : sc === 0 ? 'll' : 'ld';
        this.sql.exec(`UPDATE users SET lr = ?, lrd = ?, lvol = ?, lgames = COALESCE(lgames, 0) + 1, ${col} = COALESCE(${col}, 0) + 1 WHERE id = ?`, N[i].rating, N[i].rd, N[i].vol, x.uid);
        out[i] = { before: Math.round(P[i].rating), after: Math.round(N[i].rating), placing: P[i].games + 1 < PLACEMENT_GAMES, reward: this.rankedReward(x.uid, sc, '실시간 대전') };
      });
      r0 = P.map((x) => x.rating); r1 = N.map((x) => x.rating);
    }
    this.sql.exec('INSERT OR REPLACE INTO live (id, ranked, a, b, an, bn, ra, rb, sa, sb, winner, ra0, ra1, rb0, rb1, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, ranked ? 1 : 0, seats[0].uid, seats[1].uid, seats[0].nick, seats[1].nick, seats[0].robot, seats[1].robot, wins[0], wins[1], winner, r0[0], r1[0], r0[1], r1[1], now());
    return out;
  }
  liveMe(ctx) {
    const u = this.need(ctx);
    const r = this.liveRating(u.id);
    const recent = this.q('SELECT * FROM live WHERE a = ? OR b = ? ORDER BY created DESC LIMIT 12', u.id, u.id).map((m) => {
      const side = m.a === u.id ? 0 : 1;
      return { id: m.id, ranked: !!m.ranked, created: m.created, opp: side ? m.an : m.bn, robot: side ? m.rb : m.ra, oppRobot: side ? m.ra : m.rb,
        score: side ? [m.sb, m.sa] : [m.sa, m.sb], result: m.winner === -1 ? 'draw' : m.winner === side ? 'win' : 'lose',
        delta: m.ranked ? Math.round(side ? m.rb1 - m.rb0 : m.ra1 - m.ra0) : null };
    });
    return { user: this.pub(u), rating: Math.round(r.rating), games: r.games, wins: r.wins, losses: r.losses, draws: r.draws, placing: r.games < PLACEMENT_GAMES, recent };
  }

  // ---- credits and shop ---------------------------------------------------------------
  wallet(uid) {
    let w = this.one('SELECT * FROM wallet WHERE user = ?', uid);
    if (!w) {
      this.sql.exec('INSERT INTO wallet (user, credits, day, earned) VALUES (?, ?, ?, ?)', uid, REWARDS.start, '', REWARDS.start);
      w = this.one('SELECT * FROM wallet WHERE user = ?', uid);
    }
    const today = dayKey(now());
    if (w.day !== today) {
      this.sql.exec('UPDATE wallet SET day = ?, att = 0, firstwin = 0, ranked = 0 WHERE user = ?', today, uid);
      w = { ...w, day: today, att: 0, firstwin: 0, ranked: 0 };
    }
    return w;
  }
  // gained: [[label, credits], ...]
  give(uid, gained) {
    this.wallet(uid);
    const total = gained.reduce((a, [, n]) => a + n, 0);
    if (total) this.sql.exec('UPDATE wallet SET credits = credits + ?, earned = earned + ? WHERE user = ?', total, total, uid);
    return { gained: gained.map(([label, n]) => ({ label, n })), total, credits: this.one('SELECT credits FROM wallet WHERE user = ?', uid).credits };
  }
  rankedReward(uid, score, label = '랭크전') {
    const w = this.wallet(uid);
    const gained = [];
    const base = score === 1 ? REWARDS.ranked.win : score === 0 ? REWARDS.ranked.loss : REWARDS.ranked.draw;
    const n = Math.max(0, Math.min(base, REWARDS.rankedDailyCap - w.ranked));
    gained.push([score === 1 ? `${label} 승리` : score === 0 ? `${label} 참가` : `${label} 무승부`, n]);
    this.sql.exec('UPDATE wallet SET ranked = ranked + ? WHERE user = ?', n, uid);
    if (score === 1 && !w.firstwin) { gained.push(['오늘의 첫 승', REWARDS.firstWin]); this.sql.exec('UPDATE wallet SET firstwin = 1 WHERE user = ?', uid); }
    const out = this.give(uid, gained);
    out.capped = n < base;
    return out;
  }
  ownedSet(uid) { return new Set(this.q('SELECT item FROM owned WHERE user = ?', uid).map((x) => x.item)); }
  walletView(uid, reward = null) {
    const w = this.wallet(uid);
    return {
      credits: w.credits, owned: [...this.ownedSet(uid)],
      daily: { attendance: !!w.att, firstWin: !!w.firstwin, ranked: w.ranked, rankedCap: REWARDS.rankedDailyCap },
      rewards: REWARDS, reward,
    };
  }
  myWallet(ctx) {
    const u = this.need(ctx);
    const w = this.wallet(u.id);
    let reward = null;
    if (!w.att) { this.sql.exec('UPDATE wallet SET att = 1 WHERE user = ?', u.id); reward = this.give(u.id, [['오늘의 출석', REWARDS.attendance]]); }
    return this.walletView(u.id, reward);
  }
  stock(win) {
    let row = this.one('SELECT stock FROM shop WHERE win = ?', win);
    if (!row) {
      const stock = rollStock(win).map((x) => ({ ...x, left: x.qty }));
      this.sql.exec('INSERT OR IGNORE INTO shop (win, stock) VALUES (?, ?)', win, JSON.stringify(stock));
      this.sql.exec('DELETE FROM shop WHERE win < ?', win - 6);
      this.sql.exec('DELETE FROM buys WHERE win < ?', win - 6);
      row = this.one('SELECT stock FROM shop WHERE win = ?', win);
    }
    return J(row.stock, []);
  }
  shopView(ctx) {
    const win = windowOf(now());
    const stock = this.stock(win);
    const mine = ctx.user ? new Set(this.q('SELECT item FROM buys WHERE win = ? AND user = ?', win, ctx.user.id).map((x) => x.item)) : new Set();
    const owned = ctx.user ? this.ownedSet(ctx.user.id) : new Set();
    return {
      window: win, endsAt: windowEnds(win), serverNow: now(),
      stock: stock.map((x) => ({ ...itemOf(x.item), qty: x.qty, left: x.left, bought: mine.has(x.item), owned: owned.has(x.item) })),
      wallet: ctx.user ? this.walletView(ctx.user.id) : null,
    };
  }
  buy(ctx) {
    const u = this.need(ctx);
    const win = windowOf(now());
    const id = String(ctx.body.item || '');
    if (ctx.body.window != null && Number(ctx.body.window) !== win) bad('상점 재고가 새로 바뀌었어요. 목록을 다시 확인해 주세요.', 409);
    const it = itemOf(id);
    if (!it) bad('없는 물건이에요.', 404);
    const stock = this.stock(win);
    const slot = stock.find((x) => x.item === id);
    if (!slot) bad('이번 재고에 없는 물건이에요.', 409);
    if (this.one('SELECT 1 AS x FROM owned WHERE user = ? AND item = ?', u.id, id)) bad('이미 갖고 있어요.', 409);
    if (this.one('SELECT 1 AS x FROM buys WHERE win = ? AND item = ? AND user = ?', win, id, u.id)) bad('이번 재고에서는 한 사람당 하나만 살 수 있어요.', 409);
    if (slot.left <= 0) bad('아쉽지만 다 팔렸어요.', 409);
    const w = this.wallet(u.id);
    if (w.credits < it.price) bad(`크레딧이 ${it.price - w.credits} 모자라요.`, 402);
    // a Durable Object runs one request at a time, so this check-and-take is safe
    slot.left -= 1;
    this.sql.exec('UPDATE shop SET stock = ? WHERE win = ?', JSON.stringify(stock), win);
    this.sql.exec('INSERT INTO buys (win, item, user, at) VALUES (?, ?, ?, ?)', win, id, u.id, now());
    this.sql.exec('INSERT INTO owned (user, item, at) VALUES (?, ?, ?)', u.id, id, now());
    this.sql.exec('UPDATE wallet SET credits = credits - ? WHERE user = ?', it.price, u.id);
    return { ok: true, item: it, ...this.shopView(ctx) };
  }
  adminCredits(ctx) {
    const b = ctx.body;
    let uid = String(b.user || '');
    if (b.robot) { const r = this.one('SELECT owner FROM robots WHERE id = ?', String(b.robot)); if (!r || r.owner === 'official') bad('로봇 주인을 찾을 수 없어요.', 404); uid = r.owner; }
    if (!this.one('SELECT id FROM users WHERE id = ?', uid)) bad('사용자를 찾을 수 없어요.', 404);
    const n = Math.round(Number(b.amount) || 0);
    if (!n || Math.abs(n) > 100000) bad('지급할 크레딧은 1~100000 사이로 적어 주세요.');
    const have = this.wallet(uid).credits;
    if (n < 0 && have + n < 0) bad(`이 사람은 ${have} 크레딧만 갖고 있어요.`);
    return { reward: this.give(uid, [[String(b.reason || '운영자 지급').slice(0, 40), n]]) };
  }
  devList() {
    return { devs: this.q('SELECT id, nick, username FROM users WHERE admin = 1 ORDER BY username').map((u) => this.pub({ ...u, admin: 1 })) };
  }
  devSet(ctx) {
    const username = String(ctx.body.username || '').trim().toLowerCase();
    const u = username ? this.one('SELECT id FROM users WHERE username = ?', username) : null;
    if (!u) bad('그 아이디로 가입한 계정이 없어요.', 404);
    const on = ctx.body.on !== false;
    if (!on && ctx.user?.id === u.id) bad('지금 쓰고 있는 계정의 권한은 뺄 수 없어요.');
    this.sql.exec('UPDATE users SET admin = ? WHERE id = ?', on ? 1 : 0, u.id);
    if (on) this.giveAll(u.id);
    return this.devList();
  }
  giveAll(uid) {
    const have = this.ownedSet(uid);
    let n = 0;
    for (const id of Object.keys(ITEMS)) if (!have.has(id)) { this.sql.exec('INSERT OR IGNORE INTO owned (user, item, at) VALUES (?, ?, ?)', uid, id, now()); n++; }
    return n;
  }
  adminReroll() {
    const win = windowOf(now());
    const salt = (Number(this.one('SELECT COUNT(*) AS n FROM buys WHERE win = ?', win).n) + now()) % 100000;
    const stock = rollStock(win, salt).map((x) => ({ ...x, left: x.qty }));
    this.sql.exec('INSERT OR REPLACE INTO shop (win, stock) VALUES (?, ?)', win, JSON.stringify(stock));
    return { stock };
  }

  // ---- developer console ----------------------------------------------------------
  adminStats() {
    return {
      ...this.stats(),
      users: this.one('SELECT COUNT(*) AS n FROM users').n,
      today: this.one('SELECT COUNT(*) AS n FROM matches WHERE created > ?', now() - 864e5).n,
      badges: Object.fromEntries(BADGES.map((b) => [b, this.one(`SELECT COUNT(*) AS n FROM robots WHERE badges LIKE ?`, `%"${b}"%`).n])),
    };
  }
  adminRobots(ctx) {
    const s = ctx.url.searchParams;
    const sort = s.get('sort') || 'new', q = (s.get('q') || '').trim();
    const order = { new: 'updated DESC', top: 'rating DESC', popular: '(likes * 3 + plays) DESC', hidden: 'updated DESC', badged: 'updated DESC' }[sort] || 'updated DESC';
    const where = ['1 = 1'], args = [];
    if (sort === 'hidden') where.push('hidden = 1');
    if (sort === 'badged') where.push(`badges != '[]'`);
    if (q) { where.push('(name LIKE ? OR maker LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
    return { robots: this.q(`SELECT * FROM robots WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 100`, ...args).map((r) => this.meta(r, ctx)) };
  }
  adminEdit(id, ctx) {
    const row = this.one('SELECT * FROM robots WHERE id = ?', id);
    if (!row) bad('로봇을 찾을 수 없어요.', 404);
    const b = ctx.body;
    if (Array.isArray(b.badges)) this.sql.exec('UPDATE robots SET badges = ?, updated = MAX(updated, ?) WHERE id = ?', JSON.stringify(b.badges.filter((x) => BADGES.includes(x))), b.badges.includes('staff') ? now() : 0, id);
    if (typeof b.hidden === 'boolean') this.sql.exec('UPDATE robots SET hidden = ? WHERE id = ?', b.hidden ? 1 : 0, id);
    return { robot: this.meta(this.one('SELECT * FROM robots WHERE id = ?', id), ctx) };
  }
}

// frames and events are all the viewer needs
export function slim(r) {
  return { winner: r.winner, reason: r.reason, ticks: r.ticks, map: r.map, seed: r.seed, frames: r.frames, events: r.events, traces: [null, null], robots: r.robots.map((x) => ({ name: x.name, maxHp: x.maxHp, hp: x.hp, stats: { ...x.stats, blockRuns: undefined }, states: x.states, warnings: [], parts: x.parts })) };
}
