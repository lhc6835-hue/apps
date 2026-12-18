// Local storage for phase 1 (before accounts and the server gallery).
import { OFFICIAL_ROBOTS, TEMPLATES } from '../shared/bots.js';
import { DEFAULT_PARTS } from '../shared/parts.js';
import { emptyProgram } from '../shared/compile.js';

const KEY = 'mf.robots.v1', PROFILE = 'mf.profile.v1', RECORDS = 'mf.records.v1';

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export function profile() {
  let p = read(PROFILE, null);
  if (!p) { p = { nick: '정비사' + Math.floor(1000 + Math.random() * 9000) }; write(PROFILE, p); }
  return p;
}
export function setNick(nick) { const p = profile(); p.nick = nick.slice(0, 16) || p.nick; write(PROFILE, p); }

export function myRobots() { return read(KEY, []).sort((a, b) => b.updatedAt - a.updatedAt); }
export function getMine(id) { return read(KEY, []).find((r) => r.id === id) || null; }

export function saveRobot(robot) {
  const all = read(KEY, []);
  robot.updatedAt = Date.now();
  const i = all.findIndex((r) => r.id === robot.id);
  if (i >= 0) all[i] = robot; else all.push(robot);
  write(KEY, all);
  return robot;
}
export function deleteRobot(id) { write(KEY, read(KEY, []).filter((r) => r.id !== id)); }

const PALETTES = [
  { main: '#3fc7a2', sub: '#1f2b38', glow: '#b6fff0' }, { main: '#e0643c', sub: '#2c1d1a', glow: '#ffcf7a' },
  { main: '#5b6fd6', sub: '#1d2452', glow: '#c9d3ff' }, { main: '#d9c36a', sub: '#2f2a1c', glow: '#fff0a8' },
  { main: '#c45b8f', sub: '#2a1b26', glow: '#ffc1e0' }, { main: '#8fa3b8', sub: '#232a33', glow: '#9fe8ff' },
];
export { PALETTES };

export function newRobot(templateId) {
  const tpl = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];
  const n = myRobots().length + 1;
  return saveRobot({
    id: 'my-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: tpl.id === 'blank' ? `새 로봇 ${n}` : `${tpl.name} ${n}`,
    maker: profile().nick, mine: true,
    parts: { ...(tpl.parts || DEFAULT_PARTS) },
    colors: { ...PALETTES[n % PALETTES.length] },
    program: JSON.parse(JSON.stringify(tpl.program || emptyProgram())),
    desc: '', tags: [], visibility: 'blocks', published: false, rating: 1000, createdAt: Date.now(),
  });
}

export function remix(src) {
  return saveRobot({
    ...JSON.parse(JSON.stringify(src)), id: 'my-' + Date.now().toString(36), mine: true,
    name: src.name + ' 리믹스', maker: profile().nick, remixOf: { id: src.id, name: src.name, maker: src.maker },
    published: false, official: false, badges: [], createdAt: Date.now(),
  });
}

export function findRobot(id) {
  return gallery().find((r) => r.id === id) || getMine(id);
}

// gallery: official robots plus my published robots (the server gallery comes in phase 2)
export function gallery() {
  return [
    ...OFFICIAL_ROBOTS.map((r) => ({ ...r, official: true, visibility: 'remix', badges: STAFF_PICKS.includes(r.id) ? ['staff'] : [], createdAt: 0 })),
    ...myRobots().filter((r) => r.published),
  ];
}

export const STAFF_PICKS = ['off-hunter', 'off-sniper'];

export function records() { return read(RECORDS, []); }
export function addRecord(rec) { const all = records(); all.unshift({ ...rec, at: Date.now() }); write(RECORDS, all.slice(0, 200)); }

export const TIERS = [
  { name: '오버클럭', min: 2200, color: '#ff5fa2' }, { name: '리액터', min: 2000, color: '#b88bff' },
  { name: '터빈', min: 1750, color: '#5fc8ff' }, { name: '피스톤', min: 1500, color: '#3fe0b5' },
  { name: '기어', min: 1250, color: '#e0c25a' }, { name: '리벳', min: 0, color: '#b08a6a' },
];
export function tierOf(rating) { return TIERS.find((t) => rating >= t.min) || TIERS[TIERS.length - 1]; }
