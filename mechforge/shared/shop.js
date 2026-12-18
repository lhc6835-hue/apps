// Shop: what can be bought, and the stock for each 12-hour window.
// The stock is the same for every player: the server builds it once per window
// from the window number, and keeps how many are left.
import { PARTS, GRADES, SLOT_NAMES, isStarter, partItemId } from './parts.js';

export const WINDOW_MS = 12 * 3600e3;
const KST = 9 * 3600e3;
// windows turn over at 00:00 and 12:00 Korean time
export const windowOf = (t) => Math.floor((t + KST) / WINDOW_MS);
export const windowEnds = (w) => (w + 1) * WINDOW_MS - KST;
export const dayKey = (t) => new Date(t + KST).toISOString().slice(0, 10);

// grade chances per stock slot (%), and how many of each come in
export const GRADE_ODDS = [40, 30, 18, 9, 3];
export const GRADE_QTY = [[40, 60], [20, 30], [8, 12], [3, 5], [1, 2]];
export const SLOTS_PER_WINDOW = 8;

// every item that can be bought. Phase 2 adds skins and decorations here.
export const ITEMS = {};
for (const slot of Object.keys(PARTS)) for (const [id, p] of Object.entries(PARTS[slot])) {
  if (isStarter(slot, id)) continue;
  ITEMS[partItemId(slot, id)] = { id: partItemId(slot, id), type: 'part', slot, part: id, grade: p.grade, name: p.name, desc: p.desc, cat: SLOT_NAMES[slot], price: GRADES[p.grade].price };
}
export const itemOf = (id) => ITEMS[id] || null;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// the stock of window w: [{ item, qty }]
export function rollStock(w, salt = 0) {
  const rand = rng(Math.imul(w + 1, 2654435761) ^ Math.imul(salt + 7, 40503));
  const byGrade = GRADES.map((_, g) => Object.values(ITEMS).filter((it) => it.grade === g).map((it) => it.id));
  const taken = new Set();
  const out = [];
  for (let k = 0; k < SLOTS_PER_WINDOW * 4 && out.length < SLOTS_PER_WINDOW; k++) {
    let roll = rand() * 100, g = 0;
    while (g < GRADE_ODDS.length - 1 && roll >= GRADE_ODDS[g]) { roll -= GRADE_ODDS[g]; g++; }
    // no item of that grade left: take the next grade down, then up
    let pool = [];
    for (const gg of [g, g - 1, g - 2, g + 1, g - 3, g + 2]) {
      if (gg < 0 || gg >= byGrade.length) continue;
      pool = byGrade[gg].filter((id) => !taken.has(id));
      if (pool.length) { g = gg; break; }
    }
    if (!pool.length) break;
    const id = pool[Math.floor(rand() * pool.length)];
    taken.add(id);
    const [lo, hi] = GRADE_QTY[g];
    out.push({ item: id, qty: lo + Math.floor(rand() * (hi - lo + 1)) });
  }
  return out.sort((a, b) => ITEMS[b.item].grade - ITEMS[a.item].grade);
}

// a part can be used if it is a starter part or the player owns it
export function partsOwned(parts, owned) {
  const missing = [];
  for (const slot of Object.keys(PARTS)) {
    const id = parts?.[slot];
    if (!id || isStarter(slot, id)) continue;
    if (!owned.has(partItemId(slot, id))) missing.push(PARTS[slot][id]?.name || id);
  }
  return missing;
}

// credits
export const REWARDS = {
  start: 600,
  attendance: 50,
  firstWin: 100,
  ranked: { win: 30, draw: 15, loss: 10 },
  rankedDailyCap: 300,
  missionClear: 60,
  missionStar: 20,
  tournament: [600, 350, 200],
  tournamentEntry: 60,
};
