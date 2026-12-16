// 소리: OpenGameArt의 CC0 음원(audio/*.mp3)을 Web Audio로 재생한다. 출처는 CREDITS.txt.
// - 효과음은 처음 입력 뒤에 받아 디코딩한다. 이름 하나에 여러 변형(shot0..3)을 두고 무작위로 고른다.
// - 위치가 있으면 듣는 사람(카메라) 기준으로 거리 감쇠와 좌우 패닝을 준다.
// - 음악은 <audio> 요소를 스트리밍으로 재생하고, 화면이 바뀔 때 두 트랙을 교차해서 바꾼다.
import * as THREE from 'three';

const BASE = 'audio/';
// 이름 → 파일(변형들)
const FILES = {
  shot: ['shot0', 'shot1', 'shot2', 'shot3'],
  rshot: ['rshot0', 'rshot1'],
  dry: ['dry'], magOutP: ['magOut0'], magOutR: ['magOut1'], magSeatP: ['magSeat0'], magSeatR: ['magSeat1'],
  magIn: ['magIn'], slideBack: ['slideBack'], slideHome: ['slideHome'], slideRelease: ['slideRelease'], boltHome: ['boltHome'],
  grab: ['grab'], selector: ['selector'], cloth: ['cloth'], pouch: ['pouch'], casing: ['casing0', 'casing1'],
  step0: ['step0'], step1: ['step1'], step2: ['step2'], pickup: ['pickup'],
  chip0: ['chip0'], chip1: ['chip1'], chip2: ['chip2'], crumble0: ['crumble0'], crumble1: ['crumble1'],
  pour0: ['pour0'], pour1: ['pour1'], pour2: ['pour2'], shatter: ['shatter'], coreHit: ['coreHit'],
  boom: ['boom'], boomBig: ['boomBig'], spawn: ['spawn'], spit: ['spit'], zap: ['zap'], beep: ['beep'], ui: ['ui'],
  slam: ['slam'], hurt: ['hurt'], thunder: ['thunder'],
  bug0: ['bug0'], bug1: ['bug1'], alien: ['alien'], charge: ['charge'], roar: ['roar'], growl: ['growl'],
};
// 뷰모델이 부르는 이름 → 위 이름(무기에 따라 다른 것)
const VM_ALIAS = { magOut: (w) => (w === 'kp9' ? 'magOutP' : 'magOutR'), magSeat: (w) => (w === 'kp9' ? 'magSeatP' : 'magSeatR'), step: () => 'step' + ((Math.random() * 3) | 0), draw: () => 'cloth', holster: () => 'cloth' };

export const MUSIC = { title: 'm_title', run: 'm_run', brute: 'm_brute', march: 'm_march', over: 'm_over' };

const _l = new THREE.Vector3(), _r = new THREE.Vector3();

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.B = {};
    this.sfxOn = localStorage.getItem('cf_sfx') !== '0';
    this.musicOn = localStorage.getItem('cf_music') !== '0';
    this.listener = new THREE.Object3D();
    this.rate = 1;
    this.recent = new Map();
    this.cur = null; // 지금 음악 {el, g, name}
    this.loaded = false;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.comp = c.createDynamicsCompressor();
    Object.assign(this.comp, {});
    this.comp.threshold.value = -12; this.comp.knee.value = 10; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
    this.comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = this.sfxOn ? 0.85 : 0; this.sfx.connect(this.comp);
    this.mus = c.createGain(); this.mus.gain.value = this.musicOn ? 0.42 : 0; this.mus.connect(c.destination);
    this.load();
  }
  async load() {
    const names = [...new Set(Object.values(FILES).flat())];
    await Promise.all(names.map(async (n) => {
      try {
        const r = await fetch(BASE + n + '.mp3');
        const ab = await r.arrayBuffer();
        this.B[n] = await this.ctx.decodeAudioData(ab);
      } catch (e) { console.warn('sound', n, e); }
    }));
    this.loaded = true;
  }
  setSfx(v) { this.sfxOn = v; localStorage.setItem('cf_sfx', v ? '1' : '0'); if (this.sfx) this.sfx.gain.value = v ? 0.85 : 0; }
  setMusic(v) {
    this.musicOn = v; localStorage.setItem('cf_music', v ? '1' : '0');
    if (this.mus) this.mus.gain.setTargetAtTime(v ? 0.42 : 0, this.ctx.currentTime, 0.1);
    if (v && this.cur && this.cur.el.paused) this.cur.el.play().catch(() => {});
  }

  // 뷰모델 소리(무기 id에 따라 이름을 고른다)
  vm(name, o, wid) {
    const a = VM_ALIAS[name];
    this.play(a ? a(wid) : name, { vol: (o?.vol ?? 1) * (name === 'step' ? 0.55 : 0.8), rate: name.startsWith('mag') ? 1 : o?.rate ?? 1, dry: true });
  }

  // o: { pos: Vector3(월드), vol, rate, delay }
  play(name, o = {}) {
    if (!this.ctx || !this.sfxOn) return;
    const list = FILES[name];
    if (!list) return;
    const key = list[(Math.random() * list.length) | 0];
    const b = this.B[key];
    if (!b) return;
    const now = this.ctx.currentTime;
    // 같은 소리가 한 프레임에 너무 많이 겹치지 않게
    const last = this.recent.get(name) || 0;
    if (now - last < 0.02 && !name.includes('shot')) return;
    this.recent.set(name, now);
    let vol = o.vol ?? 1, pan = 0;
    if (o.pos) {
      // 듣는 사람 기준 거리 감쇠와 좌우
      _l.copy(o.pos);
      this.listener.worldToLocal(_l);
      const d = _l.length();
      vol *= 1 / (1 + Math.max(0, d - 2) * 0.12);
      if (d > 0.1) pan = Math.max(-0.85, Math.min(0.85, _l.x / d));
      if (vol < 0.02) return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = (o.rate ?? 1) * (0.96 + Math.random() * 0.08) * this.rate;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    let node = src.connect(g);
    if (pan && this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    // 멀리서 난 소리는 고음을 깎는다
    if (o.pos && _r.copy(o.pos).distanceTo(this.listener.position) > 12) {
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400; node = node.connect(f);
    }
    node.connect(this.sfx);
    src.start(now + (o.delay || 0));
  }

  // 음악 바꾸기(교차)
  music(name, fade = 1.6) {
    if (!this.ctx) return;
    if (this.cur && this.cur.name === name) return;
    const old = this.cur;
    const t = this.ctx.currentTime;
    if (old) {
      old.g.gain.cancelScheduledValues(t);
      old.g.gain.setValueAtTime(old.g.gain.value, t);
      old.g.gain.linearRampToValueAtTime(0, t + fade);
      setTimeout(() => { old.el.pause(); old.src.disconnect(); }, fade * 1000 + 100);
    }
    if (!name) { this.cur = null; return; }
    // 일부 호스트는 <audio>의 직접 주소를 막으므로, 받아서 blob 주소로 튼다
    const el = new Audio();
    el.loop = true;
    this.blobs ??= {};
    const url = BASE + MUSIC[name] + '.mp3';
    (this.blobs[url] ??= fetch(url).then(r => r.blob()).then(b => URL.createObjectURL(b)))
      .then(u => { el.src = u; if (this.musicOn && this.cur?.el === el) el.play().catch(() => {}); })
      .catch(() => {});
    const src = this.ctx.createMediaElementSource(el);
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(1, t + fade);
    src.connect(g).connect(this.mus);
    this.cur = { el, g, src, name };
  }
}
