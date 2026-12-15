// The game's state, saving and the rules that sit between screens: what is available on which day,
// what customers ask for, the guild's debt.
import { ITEMS, ITEM_LIST, MORTAR, ALEMBIC, RECIPES, PLACES, DEBT, DEBT_STRIKES, RANKS, PEOPLE } from "./data.js";

const KEY = "alchemia.save", CKEY = "alchemia.checkpoint";

export function fresh() {
  return {
    v: 1, day: 1, silver: 20, inv: { herb: 2, honey: 1, moonflower: 1 }, known: ["water", "herb", "honey", "moonflower"],
    hinted: [], ups: [], journal: [0], places: [], served: 0, missed: 0, strikes: 0, carry: 0, paid: [],
    tut: 0, today: null, ending: false, stone: false, earned: 0,
  };
}
export let S = fresh();
export function setState(s) { S = s; }

// storage can be missing or refuse (private mode, sandboxed frames): the game still runs, it just forgets
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
export function save() { LS.set(KEY, JSON.stringify(S)); }
export function hasSave() { return !!LS.get(KEY); }
export function load() { const s = LS.get(KEY); if (s) S = { ...fresh(), ...JSON.parse(s) }; return S; }
export function checkpoint() { LS.set(CKEY, JSON.stringify(S)); }
export function loadCheckpoint() { const s = LS.get(CKEY); S = s ? { ...fresh(), ...JSON.parse(s) } : fresh(); save(); return S; }
export function wipe() { LS.del(KEY); LS.del(CKEY); S = fresh(); }

export const has = (u) => S.ups.includes(u);
export const count = (id) => (ITEMS[id]?.free ? Infinity : S.inv[id] ?? 0);
export function give(id, n = 1) {
  if (ITEMS[id]?.free) return;
  S.inv[id] = (S.inv[id] ?? 0) + n;
  if (S.inv[id] <= 0) delete S.inv[id];
}
export function take(id, n = 1) { if (ITEMS[id]?.free) return true; if (count(id) < n) return false; give(id, -n); return true; }
export function know(id) { if (S.known.includes(id)) return false; S.known.push(id); return true; }
export const known = (id) => S.known.includes(id);

// the day each item first becomes obtainable
export const AVAIL = (() => {
  const day = { water: 0, c_sludge: 1 };
  for (const pl of PLACES) for (const [id] of pl.items) day[id] = Math.min(day[id] ?? 99, pl.day);
  let changed = true;
  while (changed) {
    changed = false;
    const set = (id, d) => { if (d < (day[id] ?? 99)) { day[id] = d; changed = true; } };
    for (const [a, b] of [...Object.entries(MORTAR), ...Object.entries(ALEMBIC)]) if (day[a] != null) set(b, day[a]);
    for (const r of RECIPES) if (r.ins.every((i) => day[i] != null)) set(r.out, Math.max(...r.ins.map((i) => day[i])));
  }
  return day;
})();

export const placesOpen = () => PLACES.filter((p) => p.day <= S.day);
export function rank() { let r = RANKS[0]; for (const k of RANKS) if (S.served >= k.n) r = k; return r; }
export const basketSize = () => (has("basket2") ? 24 : has("basket1") ? 18 : 12);
export const gatherTime = () => 25 + (has("hourglass") ? 6 : 0);
export const workMul = () => (has("bellows") ? 0.5 : 1);
export const slots = () => (has("slot3") ? 3 : 2);

// customers: a day's line of people with what each wants
export function dayPlan(day) {
  const n = Math.min(12, 4 + day);
  const pool = ITEM_LIST.filter((x) => x.kind === "potion" && x.id !== "stone" && AVAIL[x.id] <= day && (x.ins.length < 3 || has("slot3")));
  const plan = [];
  let seed = day * 7919 + S.served * 31;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < n; i++) {
    // lean towards what's new for the day, and mix known and unknown recipes
    const fresh = pool.filter((p) => AVAIL[p.id] >= day - 1);
    const unknown = pool.filter((p) => !known(p.id));
    const src = rnd() < 0.3 && fresh.length ? fresh : rnd() < 0.4 && unknown.length ? unknown : pool;
    const want = src[Math.floor(rnd() * src.length)];
    const who = PEOPLE.filter((p) => p.id !== "inspector")[Math.floor(rnd() * (PEOPLE.length - 1))];
    plan.push({ want: want.id, who: want.id === "catalyst" && rnd() < 0.5 ? "inspector" : who.id, line: Math.floor(rnd() * want.req.length) });
  }
  return plan;
}

// the next payment the guild expects, if any
export function nextDue(from = S.day) {
  for (const d of DEBT) if (d.day >= from && !S.paid.includes(d.day)) return { day: d.day, amount: d.amount + S.carry };
  if (S.carry > 0) { const d = Math.ceil(from / 4) * 4; return { day: d < from ? d + 4 : d, amount: S.carry }; }
  return null;
}
// settle today's payment; returns { due, paid, strike, seized } or null
export function settle() {
  const due = nextDue(S.day);
  if (!due || due.day !== S.day) return null;
  if (S.silver >= due.amount) {
    S.silver -= due.amount; S.paid.push(S.day); S.carry = 0;
    return { due: due.amount, paid: true };
  }
  S.strikes++; S.carry = Math.round(due.amount * 1.2); S.paid.push(S.day);
  return { due: due.amount, paid: false, strike: S.strikes, seized: S.strikes >= DEBT_STRIKES };
}
export const debtLeft = () => DEBT.filter((d) => !S.paid.includes(d.day)).reduce((a, d) => a + d.amount, 0) + S.carry;

// a hint for a recipe nobody has made yet
export function hintFor(id) {
  const it = ITEMS[id];
  if (!it?.ins) return "";
  const [first, ...rest] = it.ins;
  const els = rest.map((r) => (ITEMS[r].el ?? []).map((e) => e).join("·") || "?");
  return { first, rest: rest.map((r) => ITEMS[r]), els };
}
