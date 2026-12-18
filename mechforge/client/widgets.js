// In-game replacements for the browser's own pickers and dialogs:
// dropdown (for <select>), ask / askText (for confirm / prompt),
// colorPick (for <input type=color>), dateTimePick (for datetime-local)
// and toggle (for a checkbox). They all match the game's panels.
import { h, icon, modal } from './ui.js';
import { sfx } from './audio.js';

let openPop = null; // only one popover at a time
function closePop() { if (openPop) { const p = openPop; openPop = null; p.close(); } }

// Floating panel under (or above) an anchor element, kept inside the window.
function popover(anchor, panel, { onClose, minWidth = true } = {}) {
  closePop();
  const layer = h('div', { class: 'pop-layer' }, panel);
  document.body.append(layer);
  const place = () => {
    const r = anchor.getBoundingClientRect();
    if (minWidth) panel.style.minWidth = r.width + 'px';
    const pw = panel.offsetWidth, ph = panel.offsetHeight;
    const below = innerHeight - r.bottom - 8, above = r.top - 8;
    const up = ph > below && above > below;
    const maxH = Math.max(120, (up ? above : below) - 6);
    panel.style.maxHeight = maxH + 'px';
    const top = up ? r.top - Math.min(ph, maxH) - 6 : r.bottom + 6;
    const left = Math.min(Math.max(8, r.left), innerWidth - pw - 8);
    panel.style.top = top + 'px'; panel.style.left = left + 'px';
    panel.classList.toggle('up', up);
  };
  const outside = (e) => { if (!panel.contains(e.target) && !anchor.contains(e.target)) closePop(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); closePop(); anchor.focus?.(); } };
  const onScroll = (e) => { if (!panel.contains(e.target)) closePop(); };
  const me = {
    close() {
      layer.remove();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key, true);
      removeEventListener('resize', closePop);
      document.removeEventListener('scroll', onScroll, true);
      anchor.classList.remove('open');
      onClose?.();
    },
  };
  openPop = me;
  anchor.classList.add('open');
  place();
  requestAnimationFrame(place);
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', onScroll, true);
  });
  document.addEventListener('keydown', key, true);
  addEventListener('resize', closePop);
  return me;
}

// dropdown({ options: [{ value, label, note?, disabled?, group? }], value, onchange, class })
// Returns a button that behaves like a <select>: read and set `.value`.
export function dropdown({ options, value, onchange, class: cls = '', title } = {}) {
  let cur = options.find((o) => o.value === value && !o.disabled) ? value : (options.find((o) => !o.disabled) || options[0])?.value;
  const labelEl = h('span', { class: 'dd-label' });
  const btn = h('button', { type: 'button', class: 'dd ' + cls, title, 'aria-haspopup': 'listbox' }, labelEl, h('i', { class: 'dd-caret' }));
  const draw = () => { const o = options.find((x) => x.value === cur); labelEl.textContent = o ? o.label : '선택'; };
  const choose = (v) => {
    if (v === cur) return;
    cur = v; draw(); sfx('click', { vol: 0.5 });
    onchange?.(v);
    btn.dispatchEvent(new Event('change'));
  };
  const open = () => {
    if (btn.classList.contains('open')) { closePop(); return; }
    let hi = Math.max(0, options.findIndex((o) => o.value === cur));
    const rows = [];
    let lastGroup;
    const list = h('div', { class: 'dd-list', role: 'listbox' });
    options.forEach((o, i) => {
      if (o.group && o.group !== lastGroup) { list.append(h('div', { class: 'dd-group' }, o.group)); lastGroup = o.group; }
      const row = h('button', { type: 'button', class: 'dd-opt' + (o.value === cur ? ' on' : '') + (o.disabled ? ' off' : ''), role: 'option', disabled: o.disabled,
        onclick: () => { if (o.disabled) return; closePop(); choose(o.value); btn.focus(); },
        onpointerenter: () => setHi(i) },
      h('span', { class: 'dd-check' }, o.value === cur ? icon('check', 13) : null),
      h('span', { class: 'dd-text' }, h('b', {}, o.label), o.note ? h('small', {}, o.note) : null));
      rows[i] = row; list.append(row);
    });
    const setHi = (i) => { rows[hi]?.classList.remove('hi'); hi = i; rows[hi]?.classList.add('hi'); };
    const move = (d) => { let i = hi; for (let n = 0; n < options.length; n++) { i = (i + d + options.length) % options.length; if (!options[i].disabled) break; } setHi(i); rows[i].scrollIntoView({ block: 'nearest' }); };
    const panel = h('div', { class: 'pop dd-pop' }, list);
    const keys = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const o = options[hi]; if (o && !o.disabled) { closePop(); choose(o.value); btn.focus(); } }
      else if (e.key === 'Tab') closePop();
    };
    document.addEventListener('keydown', keys, true);
    popover(btn, panel, { onClose: () => document.removeEventListener('keydown', keys, true) });
    setHi(hi); rows[hi]?.scrollIntoView({ block: 'nearest' });
  };
  btn.addEventListener('click', open);
  btn.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !btn.classList.contains('open')) { e.preventDefault(); open(); } });
  Object.defineProperty(btn, 'value', { get: () => cur, set: (v) => { cur = v; draw(); } });
  btn.setOptions = (next, v = cur) => { options = next; cur = options.find((o) => o.value === v && !o.disabled) ? v : (options.find((o) => !o.disabled) || options[0])?.value; draw(); };
  draw();
  return btn;
}

// ask('질문', { title, ok, cancel, danger }) -> Promise<boolean>
export function ask(message, { title = '확인', ok = '확인', cancel = '취소', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const okBtn = h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => finish(true) }, ok);
    const m = modal(title, h('div', { class: 'ask' },
      h('p', {}, message),
      h('div', { class: 'row-btns end' }, cancel ? h('button', { class: 'btn ghost', onclick: () => finish(false) }, cancel) : null, okBtn)),
    { onClose: () => { if (!done) { done = true; resolve(false); } } });
    m.el.classList.add('ask-wrap');
    okBtn.focus();
  });
}

// askText('제목', '처음 값', { placeholder, maxlength, ok }) -> Promise<string | null>
export function askText(title, value = '', { placeholder = '', maxlength = 40, ok = '확인', label, numeric = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'search' + (numeric ? ' num' : ''), value, placeholder, maxlength, inputmode: numeric ? 'decimal' : null, enterkeyhint: 'done', autocomplete: 'off' });
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(input.value); } });
    const m = modal(title, h('div', { class: 'ask' },
      label ? h('p', { class: 'muted small' }, label) : null,
      input,
      h('div', { class: 'row-btns end' }, h('button', { class: 'btn ghost', onclick: () => finish(null) }, '취소'), h('button', { class: 'btn primary', onclick: () => finish(input.value) }, ok))),
    { onClose: () => { if (!done) { done = true; resolve(null); } } });
    m.el.classList.add('ask-wrap');
    input.focus(); input.select();
  });
}

// ---------------------------------------------------------------------------
// colour picker: a swatch that opens a panel with a palette, hue and
// lightness strips and a hex field.
const PALETTE = [
  '#ffffff', '#c9d1dc', '#8d99ad', '#55607a', '#2c3346', '#151a26',
  '#ff5f6d', '#ff8a4c', '#f2c14e', '#ffe680', '#b9f27c', '#3fe0b5',
  '#36c9e8', '#4f8cff', '#7a6bff', '#b46bff', '#ff6bd5', '#ff9fb4',
  '#8a2b35', '#8a4a22', '#7a6220', '#3f6b2a', '#1d6b58', '#1f4a8a',
];
const hexOk = (s) => /^#[0-9a-f]{6}$/i.test(s);
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hh * 60 + 360) % 360, s * 100, l * 100];
}
function hslToHex(hh, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return '#' + [f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function colorPick(value, onInput) {
  let cur = hexOk(value) ? value.toLowerCase() : '#3fe0b5';
  const chip = h('i', { class: 'cp-chip' });
  const btn = h('button', { type: 'button', class: 'cp' }, chip, h('span', { class: 'cp-hex' }));
  const draw = () => { chip.style.background = cur; btn.lastChild.textContent = cur.toUpperCase(); };
  const set = (v, from) => { if (!hexOk(v)) return; cur = v.toLowerCase(); draw(); onInput?.(cur); panelSync?.(from); };
  let panelSync = null;
  btn.addEventListener('click', () => {
    if (btn.classList.contains('open')) { closePop(); return; }
    let [hh, ss, ll] = hexToHsl(cur);
    const grid = h('div', { class: 'cp-grid' }, ...PALETTE.map((c) => h('button', { type: 'button', class: 'cp-sw', style: { background: c }, title: c, onclick: () => set(c, 'grid') })));
    const strip = (cls, max, get, put) => {
      const knob = h('i', { class: 'cp-knob' });
      const el = h('div', { class: 'cp-strip ' + cls }, knob);
      const fromEvent = (e) => { const r = el.getBoundingClientRect(); put(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * max); set(hslToHex(hh, ss, ll), cls); };
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); fromEvent(e); el.onpointermove = fromEvent; });
      el.addEventListener('pointerup', () => (el.onpointermove = null));
      return { el, sync: () => { knob.style.left = (get() / max) * 100 + '%'; } };
    };
    const hue = strip('hue', 360, () => hh, (v) => { hh = v; if (ss < 8) ss = 70; });
    const sat = strip('sat', 100, () => ss, (v) => (ss = v));
    const lit = strip('lit', 100, () => ll, (v) => (ll = v));
    const hex = h('input', { class: 'search cp-input', maxlength: 7, spellcheck: false });
    hex.addEventListener('input', () => { const v = hex.value.startsWith('#') ? hex.value : '#' + hex.value; if (hexOk(v)) set(v, 'hex'); });
    const panel = h('div', { class: 'pop cp-pop' }, grid,
      h('div', { class: 'cp-row' }, h('span', {}, '색상'), hue.el),
      h('div', { class: 'cp-row' }, h('span', {}, '채도'), sat.el),
      h('div', { class: 'cp-row' }, h('span', {}, '밝기'), lit.el),
      h('div', { class: 'cp-row' }, h('span', {}, '코드'), hex));
    panelSync = (from) => {
      if (from !== 'hue' && from !== 'sat' && from !== 'lit') [hh, ss, ll] = hexToHsl(cur);
      panel.style.setProperty('--h', hh); panel.style.setProperty('--s', ss + '%'); panel.style.setProperty('--l', ll + '%');
      hue.sync(); sat.sync(); lit.sync();
      if (from !== 'hex') hex.value = cur.toUpperCase();
      grid.querySelectorAll('.cp-sw').forEach((b) => b.classList.toggle('on', b.title === cur));
    };
    popover(btn, panel, { minWidth: false, onClose: () => (panelSync = null) });
    panelSync();
  });
  Object.defineProperty(btn, 'value', { get: () => cur, set: (v) => { if (hexOk(v)) { cur = v.toLowerCase(); draw(); panelSync?.(); } } });
  draw();
  return btn;
}

// Date + time picker for deadlines: two dropdowns, next 30 days and every 30
// minutes. `.value` is an ISO string, or '' when "없음" is chosen.
export function dateTimePick({ days = 30, none = '마감 없음' } = {}) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const W = ['일', '월', '화', '수', '목', '금', '토'];
  const dayOpts = [{ value: '', label: none }];
  for (let i = 0; i < days; i++) {
    const d = new Date(today); d.setDate(d.getDate() + i);
    dayOpts.push({ value: String(d.getTime()), label: `${d.getMonth() + 1}월 ${d.getDate()}일 (${W[d.getDay()]})`, note: i === 0 ? '오늘' : i === 1 ? '내일' : null });
  }
  const timeOpts = [];
  for (let m = 0; m < 24 * 60; m += 30) timeOpts.push({ value: String(m), label: `${m < 720 ? '오전' : '오후'} ${String(((Math.floor(m / 60) + 11) % 12) + 1)}:${String(m % 60).padStart(2, '0')}` });
  const time = dropdown({ options: timeOpts, value: String(21 * 60), class: 'dt-time' });
  const day = dropdown({ options: dayOpts, value: '', class: 'dt-day', onchange: () => { time.disabled = !day.value; } });
  time.disabled = true;
  const el = h('div', { class: 'dt' }, day, time);
  Object.defineProperty(el, 'value', { get: () => (day.value ? new Date(Number(day.value) + Number(time.value) * 60000).toISOString() : '') });
  return el;
}

// toggle('라벨') -> a switch; read `.checked`
export function toggle(label, checked = false) {
  const el = h('button', { type: 'button', class: 'tgl' + (checked ? ' on' : ''), role: 'switch', 'aria-checked': String(checked) }, h('i', {}), h('span', {}, label));
  el.addEventListener('click', () => { el.classList.toggle('on'); el.setAttribute('aria-checked', String(el.classList.contains('on'))); sfx('click', { vol: 0.5 }); });
  Object.defineProperty(el, 'checked', { get: () => el.classList.contains('on') });
  return el;
}

// Blockly normally falls back to window.prompt / confirm / alert (on phones
// every number or text field is edited through prompt). Route them here.
export function useInGameDialogs(Blockly) {
  const title = (m) => String(m || '').replace(/[:：]\s*$/, '').trim() || '입력';
  Blockly.dialog.setPrompt((msg, def, cb) => {
    const numeric = def !== '' && def != null && !isNaN(Number(def));
    askText(title(msg), def ?? '', { numeric, maxlength: 200 }).then((v) => cb(v));
  });
  Blockly.dialog.setConfirm((msg, cb) => { ask(msg, { title: '확인' }).then(cb); });
  Blockly.dialog.setAlert((msg, cb) => { ask(msg, { title: '알림', cancel: null }).then(() => cb?.()); });
}
