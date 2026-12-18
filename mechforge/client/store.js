// Drafts live in this browser; published robots, ratings and badges live on the server.
import { OFFICIAL_ROBOTS, TEMPLATES } from '../shared/bots.js';
import { DEFAULT_PARTS } from '../shared/parts.js';
import { emptyProgram } from '../shared/compile.js';
import { api, auth, ensureSession } from './api.js';

const KEY = 'mf.robots.v1', RECORDS = 'mf.records.v1';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export function profile() { return auth.me || { nick: '정비사' }; }
export async function setNick(nick) {
  await ensureSession();
  const d = await api('/me', { method: 'PUT', body: { nick } });
  auth.set(null, d.user);
  const all = read(KEY, []); for (const r of all) r.maker = d.user.nick; write(KEY, all);
  return d.user;
}

export function myRobots() { return read(KEY, []).sort((a, b) => b.updatedAt - a.updatedAt); }
export function getMine(id) { return read(KEY, []).find((r) => r.id === id) || null; }
export function saveRobot(robot, touch = true) {
  const all = read(KEY, []);
  if (touch) robot.updatedAt = Date.now();
  const i = all.findIndex((r) => r.id === robot.id);
  if (i >= 0) all[i] = robot; else all.push(robot);
  write(KEY, all);
  return robot;
}
export function deleteRobot(id) { write(KEY, read(KEY, []).filter((r) => r.id !== id)); }
export const hasUnpublished = (r) => r.published && (r.updatedAt || 0) > (r.publishedAt || 0);

export const PALETTES = [
  { main: '#3fc7a2', sub: '#1f2b38', glow: '#b6fff0' }, { main: '#e0643c', sub: '#2c1d1a', glow: '#ffcf7a' },
  { main: '#5b6fd6', sub: '#1d2452', glow: '#c9d3ff' }, { main: '#d9c36a', sub: '#2f2a1c', glow: '#fff0a8' },
  { main: '#c45b8f', sub: '#2a1b26', glow: '#ffc1e0' }, { main: '#8fa3b8', sub: '#232a33', glow: '#9fe8ff' },
];

const newId = () => 'my-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export function newRobot(templateId) {
  const tpl = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];
  const n = myRobots().length + 1;
  return saveRobot({
    id: newId(), name: tpl.id === 'blank' ? `새 로봇 ${n}` : `${tpl.name.replace(' 뼈대', '')} ${n}`,
    maker: profile().nick, mine: true, parts: { ...(tpl.parts || DEFAULT_PARTS) }, colors: { ...PALETTES[n % PALETTES.length] },
    program: JSON.parse(JSON.stringify(tpl.program || emptyProgram())),
    desc: '', tags: [], visibility: 'blocks', published: false, createdAt: Date.now(),
  });
}
export function remix(src) {
  return saveRobot({
    id: newId(), name: (src.name + ' 리믹스').slice(0, 24), maker: profile().nick, mine: true,
    parts: { ...src.parts }, colors: { ...src.colors }, program: JSON.parse(JSON.stringify(src.program)),
    desc: '', tags: [...(src.tags || [])].slice(0, 4), visibility: 'remix', published: false, createdAt: Date.now(),
    remixOf: { id: src.id, name: src.name, maker: src.maker },
  });
}

// ---- server ----
export async function publishRobot(robot) {
  await ensureSession();
  const d = await api('/robots', { method: 'POST', body: { robot } });
  robot.published = true; robot.server = d.robot; robot.maker = d.robot.maker;
  robot.publishedAt = Date.now(); robot.updatedAt = Math.min(robot.updatedAt || 0, robot.publishedAt);
  saveRobot(robot, false);
  return d.robot;
}
export async function unpublishRobot(robot) {
  await ensureSession();
  await api('/robot/' + robot.id, { method: 'DELETE' });
  robot.published = false; delete robot.server; saveRobot(robot, false);
}

// a robot to show or fight: my draft, a server robot, or an official one when offline
export async function fetchRobot(id) {
  const mine = getMine(id);
  if (mine && !mine.published) return { ...mine, mine: true, local: true };
  try {
    const r = await api('/robot/' + encodeURIComponent(id));
    if (mine) return { ...r, program: mine.program, parts: mine.parts, colors: mine.colors, name: mine.name, mine: true, draft: mine };
    return r;
  } catch (e) {
    if (mine) return { ...mine, mine: true, local: true };
    const off = localOfficial().find((r) => r.id === id);
    if (off) return off;
    throw e;
  }
}

export function localOfficial() {
  return OFFICIAL_ROBOTS.map((r) => ({ ...r, official: true, visibility: 'remix', badges: ['off-hunter', 'off-sniper'].includes(r.id) ? ['staff'] : [], created: 0, likes: 0, plays: 0, games: 0 }));
}

export function records() { return read(RECORDS, []); }
export function addRecord(rec) { const all = records(); all.unshift({ ...rec, at: Date.now() }); write(RECORDS, all.slice(0, 200)); }

export const TIERS = [
  { name: '오버클럭', min: 2200, color: '#ff5fa2' }, { name: '리액터', min: 2000, color: '#b88bff' },
  { name: '터빈', min: 1750, color: '#5fc8ff' }, { name: '피스톤', min: 1500, color: '#3fe0b5' },
  { name: '기어', min: 1250, color: '#e0c25a' }, { name: '리벳', min: 0, color: '#b08a6a' },
];
export function tierOf(rating) { return TIERS.find((t) => rating >= t.min) || TIERS[TIERS.length - 1]; }

export const BADGES = {
  staff: { label: '스태프 선정', color: '#f2c14e', ink: '#1c1404' },
  week: { label: '이 주의 로봇', color: '#ff8a4c', ink: '#2a1306' },
  creative: { label: '기발한 설계', color: '#b88bff', ink: '#1a0f2e' },
  clean: { label: '깔끔한 코드', color: '#5fc8ff', ink: '#06202e' },
  teach: { label: '배울 만한 로봇', color: '#3fe0b5', ink: '#08241c' },
  champion: { label: '대회 우승', color: '#ff5fa2', ink: '#2a0716' },
};

// ---- learning course progress (this browser) ----
const LEARN = 'mf.learn.v1';
export function lessons() { return read(LEARN, {}); }
export function lesson(id) { return lessons()[id] || {}; }
export function saveLesson(id, patch) { const all = lessons(); all[id] = { ...(all[id] || {}), ...patch }; write(LEARN, all); return all[id]; }
// keep the best result: more stars, then fewer blocks, then faster
export function recordLesson(id, j) {
  const cur = lesson(id);
  const better = !cur.stars || j.stars > cur.stars || (j.stars === cur.stars && (j.blocks < (cur.blocks ?? 1e9) || j.sec < (cur.sec ?? 1e9)));
  return saveLesson(id, { cleared: true, clearedAt: cur.clearedAt || Date.now(), ...(better ? { stars: j.stars, blocks: j.blocks, sec: j.sec } : {}) });
}

// lesson records also live on the account (the server re-judges them), so another device can continue
export async function pullLessons() {
  if (!auth.token) return false;
  const d = await api('/me/lessons');
  const all = lessons(); let changed = false;
  for (const [id, r] of Object.entries(d.lessons)) {
    const cur = all[id] || {};
    if (!cur.cleared || r.stars > (cur.stars || 0)) { all[id] = { ...cur, cleared: true, stars: r.stars, blocks: r.blocks, sec: r.sec }; changed = true; }
  }
  if (changed) write(LEARN, all);
  return changed;
}
export async function pushLesson(id, program, parts) {
  await ensureSession();
  return api('/me/lessons', { method: 'POST', body: { mission: id, program, parts } });
}
