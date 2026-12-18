// Credits and owned items. The server is the source of truth; this keeps a copy
// for the UI and tells listeners when it changes.
import { api, ensureSession } from './api.js';
import { isStarter, partItemId } from '../shared/parts.js';
import { h, icon, toast } from './ui.js';
import { sfx } from './audio.js';

const CACHE = 'mf.wallet.v1';
const cached = (() => { try { return JSON.parse(localStorage.getItem(CACHE)); } catch { return null; } })();
export const wallet = { credits: cached?.credits ?? null, owned: new Set(cached?.owned || []), daily: null, rewards: null, loaded: false };
const subs = new Set();
export function onWallet(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit() {
  localStorage.setItem(CACHE, JSON.stringify({ credits: wallet.credits, owned: [...wallet.owned] }));
  for (const f of [...subs]) try { f(wallet); } catch (e) { console.error(e); }
}

export function applyWallet(w) {
  if (!w) return;
  wallet.credits = w.credits; wallet.owned = new Set(w.owned || []);
  if (w.daily) wallet.daily = w.daily;
  if (w.rewards) wallet.rewards = w.rewards;
  wallet.loaded = true;
  emit();
}
// a reward from the server: { gained: [{label, n}], total, credits }
export function applyReward(r, { quiet = false } = {}) {
  if (!r) return;
  if (typeof r.credits === 'number') { wallet.credits = r.credits; emit(); }
  if (!quiet && r.total > 0) {
    toast(h('span', { class: 'reward-toast' }, icon('coin', 15), h('b', {}, `+${r.total}`), ' ', r.gained.filter((g) => g.n > 0).map((g) => g.label).join(' · ')), 'good');
    sfx('coin', { vol: 0.7 });
  }
}

let loading = null;
export function refreshWallet() {
  if (!loading) loading = ensureSession().then(() => api('/me/wallet')).then((w) => { applyWallet(w); applyReward(w.reward); return wallet; })
    .catch(() => wallet).finally(() => { loading = null; });
  return loading;
}

export const ownsItem = (id) => wallet.owned.has(id);
export const ownsPart = (slot, id) => isStarter(slot, id) || wallet.owned.has(partItemId(slot, id));

// the credit chip in the top bar
export function creditChip() {
  const n = h('b', {}, wallet.credits == null ? '…' : wallet.credits.toLocaleString());
  const el = h('a', { class: 'credit-chip', href: '#/shop', title: '크레딧 · 상점' }, icon('coin', 16), n);
  const off = onWallet(() => { if (!el.isConnected) return off(); n.textContent = wallet.credits == null ? '…' : wallet.credits.toLocaleString(); });
  if (!wallet.loaded) refreshWallet();
  return el;
}
