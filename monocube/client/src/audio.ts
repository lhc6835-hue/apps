// 효과음/배경음악: OpenGameArt의 CC0 에셋을 써요 (출처: client/public/audio/CREDITS.md).
// 같은 소리가 반복돼도 덜 질리게 재생할 때마다 음높이를 살짝씩 바꾸고,
// 큐브 쪽 소리는 3D 위치에 따라 들리게 해요.

type V3 = [number, number, number];

const SFX = [
  'rifle1', 'rifle2', 'swing1', 'swing2', 'swing3', 'hit_rifle1', 'hit_rifle2', 'hit_melee1', 'hit_melee2',
  'hit_heavy', 'crit', 'dash', 'land', 'grapple', 'attach', 'hurt', 'death', 'weak', 'lock_beep',
  'slam_charge', 'slam_impact', 'slam_rubble', 'beam_charge', 'beam_fire', 'beam_zap', 'debris',
  'ui_click', 'ui_confirm', 'cube_hum',
] as const;
type SfxKey = (typeof SFX)[number];
type Track = 'title' | 'battle';

interface PlayOpts {
  pos?: V3;
  /** 이 거리(m)까지는 줄지 않고 들려요. 거대한 큐브 소리는 크게 */
  ref?: number;
  vol?: number;
  rate?: number;
  /** 음높이 무작위 폭 (0.06 = ±6%) */
  vary?: number;
  delay?: number;
}

/** 동시에 울릴 수 있는 최대 수 (나머지는 조용히 건너뛰어요) */
const VOICE_CAP: Record<string, number> = { hit_rifle1: 3, hit_rifle2: 3, hit_melee1: 3, hit_melee2: 3, crit: 2, debris: 3 };

export class Sfx {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private hum: { src: AudioBufferSourceNode; gain: GainNode; panner: PannerNode; filter: BiquadFilterNode } | null = null;
  private music: { track: Track; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wantTrack: Track | null = null;
  musicVolume = 0.45;
  sfxVolume = 0.9;

  /** 사용자 클릭 이후에만 소리를 낼 수 있어서, 첫 클릭 때 호출해요 */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3.5;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVolume;
    this.sfxBus.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVolume;
    this.musicBus.connect(this.master);
    this.loading = this.loadAll();
  }

  private async loadAll() {
    const ctx = this.ctx!;
    const load = async (key: string, url: string) => {
      try {
        const res = await fetch(url);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(key, buf);
      } catch (e) {
        console.warn('audio load failed', url, e);
      }
    };
    await Promise.all(SFX.map((k) => load(k, `/audio/sfx/${k}.mp3`)));
    this.startHum();
    if (this.wantTrack) this.playMusic(this.wantTrack);
    // 음악은 용량이 커서 효과음 다음에 받아요
    await Promise.all([load('music:title', '/audio/music/title.mp3'), load('music:battle', '/audio/music/battle.mp3')]);
    if (this.wantTrack) this.playMusic(this.wantTrack);
  }

  get ready() {
    return this.loading;
  }

  /** 마지막으로 받은 듣는 위치 (가까운 소리는 입체 처리를 건너뛰어요) */
  private ear: V3 = [0, 0, 0];
  /** 소리별로 동시에 울리는 수 (빠른 연사·연타에 소리가 수십 개씩 겹치지 않게) */
  private voices = new Map<string, number>();
  private allVoices = 0;

  private dest(pos?: V3, ref = 14): AudioNode {
    if (!pos) return this.sfxBus;
    // 발밑·손끝처럼 아주 가까운 소리는 어차피 정면에서 들리니 입체 처리 없이 바로
    const dx = pos[0] - this.ear[0];
    const dy = pos[1] - this.ear[1];
    const dz = pos[2] - this.ear[2];
    if (dx * dx + dy * dy + dz * dz < 64) return this.sfxBus;
    const p = this.ctx!.createPanner();
    // HRTF는 소리마다 무거운 계산을 해서 휴대폰에서 끊겨요. 좌우 음량만 나누는 방식으로
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = 0.8;
    p.positionX.value = pos[0];
    p.positionY.value = pos[1];
    p.positionZ.value = pos[2];
    p.connect(this.sfxBus);
    return p;
  }

  play(key: SfxKey, o: PlayOpts = {}) {
    const ctx = this.ctx;
    const buf = this.buffers.get(key);
    if (!ctx || !buf) return;
    const n = this.voices.get(key) ?? 0;
    if (n >= (VOICE_CAP[key] ?? 6) || this.allVoices >= 28) return;
    this.voices.set(key, n + 1);
    this.allVoices++;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.onended = () => {
      this.voices.set(key, (this.voices.get(key) ?? 1) - 1);
      this.allVoices--;
    };
    const vary = o.vary ?? 0.05;
    src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vary);
    const g = ctx.createGain();
    g.gain.value = o.vol ?? 1;
    src.connect(g).connect(this.dest(o.pos, o.ref));
    src.start(ctx.currentTime + (o.delay ?? 0));
  }

  // ───────── 배경음악 (두 곡 사이를 부드럽게 전환)
  playMusic(track: Track) {
    this.wantTrack = track;
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.music?.track === track) return;
    const buf = this.buffers.get(`music:${track}`);
    if (!buf) return; // 다 받으면 loadAll에서 다시 불러요
    const now = ctx.currentTime;
    if (this.music) {
      const old = this.music;
      old.gain.gain.setTargetAtTime(0, now, 0.6);
      old.src.stop(now + 3);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, now, 0.8);
    src.connect(gain).connect(this.musicBus);
    src.start();
    this.music = { track, src, gain };
  }

  setMusicVolume(v: number) {
    this.musicVolume = v;
    if (this.musicBus) this.musicBus.gain.value = v;
  }

  /** 맞을 때나 내려찍기 때 음악을 살짝 눌러서 효과음이 잘 들리게 */
  duck(amount = 0.5, time = 0.6) {
    if (!this.ctx) return;
    const g = this.musicBus.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(this.musicVolume * amount, t, 0.03);
    g.setTargetAtTime(this.musicVolume, t + time, 0.4);
  }

  // ───────── 큐브 웅웅거림 (계속 재생, 큐브 위치에서 들림)
  private startHum() {
    const ctx = this.ctx!;
    const buf = this.buffers.get('cube_hum');
    if (!buf || this.hum) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'linear';
    panner.refDistance = 90;
    panner.maxDistance = 700;
    panner.rolloffFactor = 0.8;
    src.connect(filter).connect(gain).connect(panner).connect(this.sfxBus);
    src.start();
    this.hum = { src, gain, panner, filter };
  }

  /** 매 프레임: 청취자(카메라), 큐브 위치, 긴장도(0~1), 숨쉬기 맥박(0~1) */
  update(cam: { pos: V3; fwd: V3; up: V3 }, cubePos: V3, tension: number, pulse: number) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    this.ear = cam.pos;
    // 매 프레임 자동화 예약을 쌓지 않고 값만 바로 바꿔요
    if (l.positionX) {
      l.positionX.value = cam.pos[0];
      l.positionY.value = cam.pos[1];
      l.positionZ.value = cam.pos[2];
      l.forwardX.value = cam.fwd[0];
      l.forwardY.value = cam.fwd[1];
      l.forwardZ.value = cam.fwd[2];
      l.upX.value = cam.up[0];
      l.upY.value = cam.up[1];
      l.upZ.value = cam.up[2];
    }
    const h = this.hum;
    if (h) {
      h.panner.positionX.setTargetAtTime(cubePos[0], t, 0.05);
      h.panner.positionY.setTargetAtTime(cubePos[1], t, 0.05);
      h.panner.positionZ.setTargetAtTime(cubePos[2], t, 0.05);
      h.gain.gain.setTargetAtTime(0.55 + pulse * 0.25 + tension * 0.4, t, 0.1);
      h.filter.frequency.setTargetAtTime(700 + pulse * 300 + tension * 2500, t, 0.08);
      h.src.playbackRate.setTargetAtTime(1 + tension * 0.35, t, 0.2);
    }
  }

  // ───────── 게임에서 부르는 이름들
  rifle() {
    this.play(Math.random() < 0.5 ? 'rifle1' : 'rifle2', { vol: 0.55, vary: 0.07 });
  }
  /** 무기별 발사음 (같은 에셋을 음높이·겹치기로 다르게) */
  weaponFire(kind: string) {
    switch (kind) {
      case 'heavy':
        this.play('rifle1', { vol: 0.7, rate: 0.55, vary: 0.05 });
        this.play('hit_heavy', { vol: 0.45, rate: 1.5, vary: 0.05 });
        break;
      case 'rail':
        this.play('beam_fire', { vol: 0.55, rate: 1.9, vary: 0.03 });
        this.play('rifle2', { vol: 0.6, rate: 0.5, vary: 0.03 });
        break;
      case 'beam':
        this.play('beam_zap', { vol: 0.22, rate: 1.7, vary: 0.12 });
        break;
      case 'nova':
        this.play('slam_impact', { vol: 0.4, rate: 2.2, vary: 0.05 });
        this.play('rifle1', { vol: 0.6, rate: 0.45, vary: 0.04 });
        break;
      case 'star':
        this.play(Math.random() < 0.5 ? 'rifle1' : 'rifle2', { vol: 0.5, rate: 1.35, vary: 0.06 });
        this.play('weak', { vol: 0.12, rate: 2.2, vary: 0.1 });
        break;
      default:
        this.rifle();
    }
  }
  swingWith(kind: string, combo: number) {
    if (kind === 'heavy') {
      this.play((['swing1', 'swing2', 'swing3'] as const)[combo % 3], { vol: 1, rate: combo === 2 ? 0.6 : 0.7 });
    } else if (kind === 'fast') {
      this.play((['swing1', 'swing2', 'swing3'] as const)[combo % 3], { vol: 0.8, rate: combo === 2 ? 1.15 : 1.4 });
    } else this.swing(combo);
  }
  swing(combo: number) {
    this.play((['swing1', 'swing2', 'swing3'] as const)[combo % 3], { vol: 0.9, rate: combo === 2 ? 0.85 : 1.05 });
  }
  hitCube(crit: boolean, melee: boolean, combo = 0, pos?: V3) {
    if (melee) {
      this.play(Math.random() < 0.5 ? 'hit_melee1' : 'hit_melee2', { pos, vol: 1, rate: 0.8 });
      if (combo === 2) {
        this.play('hit_heavy', { pos, vol: 1.1, rate: 0.85 });
        this.play('debris', { pos, vol: 0.6, delay: 0.12 });
      }
      this.duck(0.6, 0.3);
    } else {
      this.play(Math.random() < 0.5 ? 'hit_rifle1' : 'hit_rifle2', { pos, vol: 0.35, vary: 0.12 });
    }
    if (crit) this.play('crit', { vol: 0.45, vary: 0.02 });
  }
  /** 무기 교체: 집어넣는 바람 소리 → 꺼내는 소리 (칼은 스릉 하고 날에 빛이 붙는 소리, 총은 철컥) */
  weaponSwap(kind: 'gun' | 'blade' | 'heavy' | 'fast') {
    this.play('swing2', { vol: 0.28, rate: 1.6, vary: 0.05 });
    if (kind === 'gun') {
      this.play('ui_click', { vol: 0.5, rate: 0.75, delay: 0.16 });
      this.play('attach', { vol: 0.45, rate: 1.7, delay: 0.34 });
    } else if (kind === 'heavy') {
      this.play('swing3', { vol: 0.75, rate: 0.6, delay: 0.14 });
      this.play('attach', { vol: 0.55, rate: 0.85, delay: 0.32 });
      this.play('beam_zap', { vol: 0.12, rate: 1.1, delay: 0.2 });
    } else {
      this.play('swing1', { vol: 0.6, rate: kind === 'fast' ? 1.7 : 1.45, delay: 0.14 });
      this.play('weak', { vol: 0.16, rate: 2.6, delay: 0.17 });
      this.play('beam_zap', { vol: 0.12, rate: 1.9, delay: 0.19 });
    }
  }
  /** 갈고리 일격 준비: 날에 힘이 모이는 소리 */
  strikeCharge() {
    this.play('beam_charge', { vol: 0.35, rate: 2.2 });
    this.play('swing2', { vol: 0.3, rate: 0.7, delay: 0.05 });
  }
  /** 갈고리 일격: 바람을 가르고 → 묵직하게 베이고 → 금속성 울림 (kind가 비면 멀리서 들리는 소리) */
  strike(kind: string, pos: V3) {
    if (!kind) {
      this.play('hit_heavy', { pos, ref: 30, vol: 0.8, rate: 1.2 });
      this.play('swing3', { pos, ref: 30, vol: 0.5, rate: 1.3 });
      return;
    }
    const heavy = kind === 'heavy';
    this.play('swing3', { vol: 0.9, rate: heavy ? 0.75 : kind === 'fast' ? 1.5 : 1.15 });
    this.play('hit_melee2', { vol: 1, rate: heavy ? 0.7 : 1.05, delay: 0.02 });
    this.play('hit_heavy', { vol: 0.9, rate: heavy ? 0.6 : 0.9, delay: 0.03 });
    this.play('crit', { vol: 0.7, rate: 0.8, delay: 0.05 });
    this.play('slam_impact', { vol: heavy ? 0.6 : 0.3, rate: heavy ? 1.1 : 1.6, delay: 0.04 });
  }
  dash() {
    this.play('dash', { vol: 0.6 });
  }
  jump() {
    /* 점프는 조용히 (착지 소리만) */
  }
  land(speed: number) {
    this.play('land', { vol: Math.min(1, 0.3 + speed / 30), rate: 1.1 });
  }
  grapple() {
    this.play('grapple', { vol: 0.7, rate: 1.1 });
  }
  /** 갈고리가 꽂힘: 금속이 박히는 소리(갈고리 쪽) + 줄이 팽팽해지는 소리와 바람(내 쪽) */
  hookLatch(pos: V3, mine: boolean) {
    this.play('attach', { pos, ref: mine ? 60 : 25, vol: mine ? 0.85 : 0.5, rate: 1.35 });
    this.play('hit_melee2', { pos, ref: mine ? 60 : 25, vol: mine ? 0.4 : 0.25, rate: 1.7 });
    if (mine) {
      this.play('grapple', { vol: 0.32, rate: 1.9, delay: 0.02 });
      this.play('dash', { vol: 0.5, rate: 0.75, delay: 0.05 });
    }
  }
  hookMiss() {
    this.play('grapple', { vol: 0.45, rate: 0.85 });
  }
  /** 줄을 감아 들임 */
  hookReel() {
    this.play('grapple', { vol: 0.25, rate: 2.3 });
  }
  /** 손에 철컥 돌아옴 */
  hookHome() {
    this.play('ui_click', { vol: 0.4, rate: 0.7, vary: 0.04 });
  }
  attach() {
    this.play('attach', { vol: 0.8, rate: 0.8 });
  }
  hurt() {
    this.play('hurt', { vol: 0.9 });
    this.duck(0.5, 0.4);
  }
  death() {
    this.play('death', { vol: 0.9, vary: 0 });
  }
  weakAppear(pos?: V3) {
    this.play('weak', { pos, ref: 80, vol: 0.7, vary: 0 });
  }
  beep() {
    this.play('lock_beep', { vol: 0.5, vary: 0 });
  }
  uiClick() {
    this.play('ui_click', { vol: 0.6 });
  }
  uiConfirm() {
    this.play('ui_confirm', { vol: 0.7 });
  }

  // ───────── 보스
  slamCharge(pos: V3) {
    this.play('slam_charge', { pos, ref: 140, vol: 1, rate: 0.6, vary: 0 });
  }
  slamImpact(dist: number) {
    const k = Math.max(0.35, 1 - dist / 500);
    this.play('slam_impact', { vol: 1.2 * k, rate: 0.75, vary: 0 });
    this.play('slam_rubble', { vol: 0.9 * k, rate: 0.7, delay: 0.05 });
    this.play('debris', { vol: 0.5 * k, delay: 0.35 });
    this.duck(0.35, 1.2);
  }
  beamCharge(onMe: boolean, pos: V3) {
    this.play('beam_charge', { pos: onMe ? undefined : pos, ref: 140, vol: onMe ? 0.8 : 0.6, rate: 0.9, vary: 0 });
    if (onMe) for (let i = 0; i < 6; i++) this.play('lock_beep', { vol: 0.45, vary: 0, rate: 1 + i * 0.06, delay: i * 0.26 });
  }
  beamFire(pos: V3) {
    this.play('beam_fire', { pos, ref: 140, vol: 1.1, rate: 0.8, vary: 0 });
    this.play('beam_zap', { pos, ref: 140, vol: 0.8, rate: 0.9, vary: 0 });
    this.duck(0.5, 0.6);
  }
}

export const sfx = new Sfx();
