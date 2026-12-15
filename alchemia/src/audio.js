// Sound: effects are decoded buffers played through Web Audio; music tracks stream from <audio> elements through
// gain nodes so they can crossfade and duck. Nothing starts before the first click or key press.
const SFX = ["click", "tab", "pick", "plop", "stir", "grind", "distill", "fire", "water", "earth", "air", "light", "shadow", "life", "metal",
  "discover", "fail", "boom", "coin", "buy", "wrong", "door", "angry", "warn", "book", "next", "unlock", "pluck", "tap", "sting", "rare"];
const MUSIC = { title: 0.8, work: 0.7, market: 0.7, gather: 0.75, gather_dark: 0.8, evening: 0.8, ending: 0.8, clear_j: 0.9, fail_j: 0.9 };
const BASE = "audio/";

let pref = { music: true, sfx: true };
try { pref = { ...pref, ...JSON.parse(localStorage.getItem("alchemia.audio") || "{}") }; } catch {}
let ac = null, sfxGain, musicGain, buffers = {}, tracks = {}, current = null, ambient = null, duck = 1;

export const audio = {
  on(k) { return pref[k]; },
  toggle(k) {
    pref[k] = !pref[k];
    try { localStorage.setItem("alchemia.audio", JSON.stringify(pref)); } catch {}
    if (!ac) return;
    const now = ac.currentTime;
    if (k === "music") musicGain.gain.setTargetAtTime(pref.music ? 1 : 0, now, 0.1);
    else sfxGain.gain.setTargetAtTime(pref.sfx ? 1 : 0, now, 0.05);
  },
  unlock() {
    if (ac) { if (ac.state === "suspended") ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    sfxGain = ac.createGain(); sfxGain.gain.value = pref.sfx ? 1 : 0; sfxGain.connect(ac.destination);
    musicGain = ac.createGain(); musicGain.gain.value = pref.music ? 1 : 0; musicGain.connect(ac.destination);
    for (const id of SFX)
      fetch(BASE + id + ".mp3").then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).then((buf) => (buffers[id] = buf)).catch(() => {});
    if (pending) { const p = pending; pending = null; this.play(p); }
  },
  sfx(id, vol = 1, rate = 1) {
    if (!ac || !pref.sfx || !buffers[id]) return;
    const s = ac.createBufferSource(); s.buffer = buffers[id]; s.playbackRate.value = rate;
    const g = ac.createGain(); g.gain.value = vol;
    s.connect(g).connect(sfxGain); s.start();
  },
  // crossfade to a music track; jingles play once and then hand over to `then`
  play(id, { then = null, fade = 1.2 } = {}) {
    if (!ac) { pending = id; return; }
    if (current?.id === id) return;
    const now = ac.currentTime;
    if (current) { const old = current; old.g.gain.cancelScheduledValues(now); old.g.gain.setValueAtTime(old.g.gain.value, now); old.g.gain.linearRampToValueAtTime(0, now + fade); setTimeout(() => old.el.pause(), fade * 1000 + 100); }
    if (!id) { current = null; return; }
    let t = tracks[id];
    if (!t) {
      const el = new Audio(BASE + id + ".mp3"); el.crossOrigin = "anonymous"; el.preload = "auto";
      const src = ac.createMediaElementSource(el), g = ac.createGain(); g.gain.value = 0;
      src.connect(g).connect(musicGain);
      t = tracks[id] = { id, el, g };
    }
    const jingle = id.endsWith("_j");
    t.el.loop = !jingle; t.el.currentTime = 0;
    t.el.onended = jingle && then ? () => { if (current === t) { current = null; this.play(then, { fade: 0.6 }); } } : null;
    t.el.play().catch(() => {});
    t.g.gain.cancelScheduledValues(now); t.g.gain.setValueAtTime(0, now);
    t.g.gain.linearRampToValueAtTime((MUSIC[id] ?? 0.8) * duck, now + (jingle ? 0.05 : fade));
    current = t;
  },
  // turn the music down (result screens) or back up
  duck(on) {
    duck = on ? 0.35 : 1;
    if (ac && current) { const now = ac.currentTime; current.g.gain.cancelScheduledValues(now); current.g.gain.setValueAtTime(current.g.gain.value, now); current.g.gain.linearRampToValueAtTime((MUSIC[current.id] ?? 0.8) * duck, now + 0.6); }
  },
  // a quiet looping bed under the music (the cauldron bubbling)
  ambient(on) {
    if (!ac) return;
    if (!ambient) {
      const el = new Audio(BASE + "brew.mp3"); el.loop = true;
      const src = ac.createMediaElementSource(el), g = ac.createGain(); g.gain.value = 0;
      src.connect(g).connect(sfxGain); ambient = { el, g, on: false };
    }
    if (ambient.on === on) return;
    ambient.on = on;
    const now = ac.currentTime;
    if (on) ambient.el.play().catch(() => {});
    ambient.g.gain.cancelScheduledValues(now); ambient.g.gain.setValueAtTime(ambient.g.gain.value, now);
    ambient.g.gain.linearRampToValueAtTime(on ? 0.9 : 0, now + 0.5);
  },
};
let pending = null;
