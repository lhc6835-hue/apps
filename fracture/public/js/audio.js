// Web Audio: 효과음은 버퍼로, 음악은 <audio> 스트리밍으로 받아 교차 페이드한다.
const SFX = [
  'swing1', 'swing2', 'swing3', 'dash', 'hit1', 'hit2', 'thud', 'shatter1', 'shatter2', 'shatter3',
  'bigshatter', 'bossbreak', 'deflect', 'pickup', 'hurt', 'checkpoint', 'levelup', 'ui_click', 'ui_move',
  'charge', 'slam', 'rockbreak', 'debris', 'land', 'gate', 'rumble', 'shrine',
];
const MUSIC = {
  title: { src: 'music/title.mp3', vol: 0.9 },
  awaken: { src: 'music/awaken.mp3', vol: 0.8 },
  remnants: { src: 'music/remnants.mp3', vol: 0.55 },
  combat: { src: 'music/combat.mp3', vol: 0.42, start: 7.5 },
  boss: { src: 'music/boss.mp3', vol: 0.5 },
};
// 소리마다 기본 음량
const SFX_VOL = {
  swing1: 0.35, swing2: 0.35, swing3: 0.45, dash: 0.4, hit1: 0.55, hit2: 0.55, thud: 0.5,
  shatter1: 0.55, shatter2: 0.55, shatter3: 0.5, bigshatter: 0.7, bossbreak: 0.9, deflect: 0.45,
  pickup: 0.22, hurt: 0.6, checkpoint: 0.6, levelup: 0.55, ui_click: 0.35, ui_move: 0.25,
  charge: 0.35, slam: 0.7, rockbreak: 0.55, debris: 0.35, land: 0.25, gate: 0.5, rumble: 0.6, shrine: 0.6,
};

export class Audio {
  constructor() {
    this.ctx = null;
    this.buffers = {};
    this.settings = { music: 0.7, sfx: 0.85, musicOn: true, sfxOn: true };
    this.tracks = {}; // name -> {el, node, gain, target}
    this.current = null; // 지금 주 음악
    this.combat = false;
    this.lastPlay = {};
    this.ready = false;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    // 효과음 버스에 가벼운 컴프레서
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.15;
    this.comp.connect(this.master);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.connect(this.comp);
    this.musicBus = this.ctx.createGain();
    this.musicBus.connect(this.master);
    this.applySettings();
    this._loadSfx();
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) { this.ctx.suspend(); for (const t of Object.values(this.tracks)) t.el.pause(); }
      else { this.ctx.resume(); for (const t of Object.values(this.tracks)) if (t.target > 0) t.el.play().catch(() => {}); }
    });
  }

  async _loadSfx() {
    await Promise.all(SFX.map(async (name) => {
      try {
        const r = await fetch(`audio/${name}.mp3`);
        const ab = await r.arrayBuffer();
        this.buffers[name] = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
      } catch (e) { /* 소리 하나 실패해도 게임은 계속 */ }
    }));
    this.ready = true;
  }

  applySettings() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(this.settings.sfxOn ? this.settings.sfx : 0, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.settings.musicOn ? this.settings.music : 0, t, 0.2);
  }

  play(name, opt = {}) {
    if (!this.ctx || !this.buffers[name]) return;
    const now = this.ctx.currentTime;
    const gap = opt.gap ?? 0.03;
    if (this.lastPlay[name] && now - this.lastPlay[name] < gap) return;
    this.lastPlay[name] = now;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.playbackRate.value = (opt.rate ?? 1) * (1 + (opt.vary ?? 0.04) * (Math.random() * 2 - 1));
    const g = this.ctx.createGain();
    g.gain.value = (SFX_VOL[name] ?? 0.5) * (opt.vol ?? 1);
    let node = src;
    if (opt.lowpass) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = opt.lowpass;
      node.connect(f); node = f;
    }
    if (opt.pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opt.pan));
      node.connect(p); node = p;
    }
    node.connect(g);
    g.connect(this.sfxBus);
    src.start(now + (opt.delay ?? 0));
  }

  _track(name) {
    if (this.tracks[name]) return this.tracks[name];
    const def = MUSIC[name];
    const el = new window.Audio();
    el.src = def.src;
    el.loop = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    const node = this.ctx.createMediaElementSource(el);
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    node.connect(gain); gain.connect(this.musicBus);
    const t = { el, node, gain, target: 0, def, stopTimer: null };
    this.tracks[name] = t;
    return t;
  }

  _fade(t, target, time, restart) {
    if (!this.ctx) return;
    clearTimeout(t.stopTimer);
    t.target = target;
    const now = this.ctx.currentTime;
    t.gain.gain.cancelScheduledValues(now);
    t.gain.gain.setValueAtTime(t.gain.gain.value, now);
    t.gain.gain.linearRampToValueAtTime(target * t.def.vol, now + time);
    if (target > 0) {
      if (restart) { try { t.el.currentTime = t.def.start || 0; } catch (e) {} }
      t.el.play().catch(() => {});
    } else {
      t.stopTimer = setTimeout(() => { if (t.target === 0) t.el.pause(); }, time * 1000 + 100);
    }
  }

  // 주 음악 바꾸기 (null이면 모두 끄기)
  music(name, fade = 1.6) {
    if (!this.ctx) { this._pending = name; return; }
    if (this.current === name && !this.combat) return;
    for (const [n, t] of Object.entries(this.tracks)) if (n !== name) this._fade(t, 0, fade);
    this.combat = false;
    this.current = name;
    if (name) {
      const t = this._track(name);
      const wasSilent = t.target === 0 && t.el.paused;
      this._fade(t, 1, fade, wasSilent && name !== 'remnants');
    }
  }

  // 탐험곡 위에 전투곡을 겹쳐 올리거나 내린다
  setCombat(on) {
    if (!this.ctx || on === this.combat) return;
    if (this.current !== 'remnants') return;
    this.combat = on;
    const base = this._track('remnants');
    const cb = this._track('combat');
    if (on) { this._fade(cb, 1, 1.0, cb.el.paused); this._fade(base, 0.25, 1.2); }
    else { this._fade(cb, 0, 2.5); this._fade(base, 1, 2.5); }
  }

  duck(amount = 0.35, time = 0.4) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const v = this.settings.musicOn ? this.settings.music : 0;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, now);
    this.musicBus.gain.linearRampToValueAtTime(v * amount, now + 0.08);
    this.musicBus.gain.linearRampToValueAtTime(v, now + 0.08 + time);
  }

  flushPending() {
    if (this._pending !== undefined) { const n = this._pending; this._pending = undefined; this.music(n); }
  }
}
