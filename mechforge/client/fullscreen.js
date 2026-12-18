// Fullscreen: the first click or key press on the page switches to fullscreen,
// and a button next to the sound switches lets the player leave or come back.
// iPhone Safari has no fullscreen for pages; there the page can be added to the
// home screen instead, which opens without the browser bars (see index.html).
const doc = document, el = doc.documentElement;
const req = el.requestFullscreen || el.webkitRequestFullscreen;
const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
export const canFullscreen = !!req && (doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true);
export const isFull = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);

export function enterFull() {
  if (!canFullscreen || isFull()) return;
  try { const r = req.call(el, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } catch { /* refused */ }
}
export function toggleFull() {
  if (isFull()) { try { const r = exit.call(doc); if (r && r.catch) r.catch(() => {}); } catch { /* ignore */ } }
  else enterFull();
}
export function onFullChange(fn) {
  const h = () => fn(isFull());
  doc.addEventListener('fullscreenchange', h); doc.addEventListener('webkitfullscreenchange', h);
  return () => { doc.removeEventListener('fullscreenchange', h); doc.removeEventListener('webkitfullscreenchange', h); };
}

// first interaction: a mouse press, a finger lifting, or a key (not Escape)
const EVENTS = ['pointerdown', 'pointerup', 'keydown'];
function first(e) {
  if (e.type === 'keydown' && (e.key === 'Escape' || e.key === 'F11')) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return; // touch pointerdown: wait for pointerup
  if (e.target && e.target.closest && e.target.closest('.fs-btn')) return; // that button handles it itself
  for (const ev of EVENTS) window.removeEventListener(ev, first, true);
  enterFull();
}
if (canFullscreen) for (const ev of EVENTS) window.addEventListener(ev, first, true);
