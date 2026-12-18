// Sound: Web Audio, started by the first click or key press (browsers block
// audio before that). Music crossfades between the workshop and battle tracks.
// Settings (music on/off, effects on/off) are kept in this browser.
const KEY = 'mf.audio.v1';
const SFX = ['gun', 'rail', 'shot', 'hit', 'boom', 'shield', 'boost', 'click', 'snap', 'flame', 'laser', 'missile', 'mortar', 'blast', 'tele', 'emp', 'mine', 'coin', 'dash'];
const TRACKS = { workshop: { vol: 0.55 }, battle: { vol: 0.5 } };

const prefs = (() => { try { return { music: true, sfx: true, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { music: true, sfx: true }; } })();
const save = () => localStorage.setItem(KEY, JSON.stringify(prefs));
const listeners = new Set();

let ctx = null, master, musicBus, sfxBus;
const buffers = new Map(), loading = new Map(), lastPlay = new Map();
let wantTrack = null, cur = null; // cur: { name, src, gain }

function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.connect(ctx.destination);
  musicBus = ctx.createGain(); musicBus.gain.value = prefs.music ? 1 : 0; musicBus.connect(master);
  sfxBus = ctx.createGain(); sfxBus.gain.value = prefs.sfx ? 0.8 : 0; sfxBus.connect(master);
  for (const n of SFX) load(n);
  if (wantTrack) music(wantTrack);
}
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!ctx) return; document.hidden ? ctx.suspend() : ctx.resume(); });

function load(name) {
  if (buffers.has(name)) return Promise.resolve(buffers.get(name));
  if (!loading.has(name)) {
    loading.set(name, fetch(`/sfx/${name}.mp3`).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a)).then((b) => { buffers.set(name, b); return b; }).catch(() => null));
  }
  return loading.get(name);
}

// the quiet padding an mp3 encoder adds would make a loop stutter: skip it
function loopPoints(buf) {
  const d = buf.getChannelData(0), th = 0.002;
  let a = 0, b = d.length - 1;
  while (a < d.length && Math.abs(d[a]) < th) a++;
  while (b > a && Math.abs(d[b]) < th) b--;
  return [a / buf.sampleRate, (b + 1) / buf.sampleRate];
}

export function music(name) {
  wantTrack = name;
  if (!ctx || cur?.name === name) return;
  const old = cur;
  cur = { name, src: null, gain: ctx.createGain() };
  const mine = cur;
  mine.gain.gain.value = 0; mine.gain.connect(musicBus);
  if (old) { old.gain.gain.cancelScheduledValues(ctx.currentTime); old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.35); setTimeout(() => { try { old.src?.stop(); } catch { /* already stopped */ } old.gain.disconnect(); }, 2500); }
  if (!name) return;
  load(name).then((buf) => {
    if (!buf || cur !== mine) return;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const [a, b] = loopPoints(buf); src.loopStart = a; src.loopEnd = b;
    src.connect(mine.gain); src.start(0, a);
    mine.src = src;
    mine.gain.gain.setTargetAtTime(TRACKS[name]?.vol ?? 0.5, ctx.currentTime, 0.6);
  });
}

// play an effect. pan: -1 (left) to 1 (right). Repeats of one sound are spaced out so rapid fire stays clean.
export function sfx(name, { vol = 1, pan = 0, rate = 1, gap = 0.045 } = {}) {
  if (!ctx || !prefs.sfx || ctx.state !== 'running') return;
  const buf = buffers.get(name);
  if (!buf) { load(name); return; }
  const now = ctx.currentTime;
  if (now - (lastPlay.get(name) || 0) < gap) return;
  lastPlay.set(name, now);
  const src = ctx.createBufferSource();
  src.buffer = buf; src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = ctx.createGain(); g.gain.value = vol;
  let node = src.connect(g);
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); node = node.connect(p); }
  node.connect(sfxBus);
  src.start(now);
}

// a short rising chime for clearing a mission, made on the spot
export function chime(stars = 3) {
  if (!ctx || !prefs.sfx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5].slice(0, 1 + stars);
  notes.forEach((f, i) => {
    const t = ctx.currentTime + i * 0.11;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.75);
  });
}

export const audioPrefs = () => ({ ...prefs });
export function setAudio(k, on) {
  prefs[k] = on; save();
  if (ctx) {
    if (k === 'music') musicBus.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.15);
    if (k === 'sfx') sfxBus.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.05);
  }
  for (const f of listeners) f();
}
export function onAudioChange(f) { listeners.add(f); return () => listeners.delete(f); }
