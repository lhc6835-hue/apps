// 효과음: 외부 CC0/CC-BY 에셋(assets/sfx, 출처는 CREDITS.md)을 WebAudio로 재생.
// 피치·볼륨을 매번 조금씩 흔들어서 같은 소리가 반복돼도 덜 기계적으로 들리게 한다.

const NAMES = `move move2 select select2 back tick tick2 tick3 coin coin2 coins coins2 fanfare1 fanfare2 fanfare3
power1 power2 power3 power4 power5 power6 expS expS2 expM expM2 expL expC expD puff puff2 thud thud2 soft soft2
hit1 hit2 hit3 impact1 impact2 impact3 punch1 punch2 sword1 sword2 dagger laser1 laser2 laser3 shot cannon
neg1 neg2 err1 err2 dmg1 dmg2 fall1 fall2 fall3 jump1 jump2 land inter1 inter2 inter3 inter4 inter5 door door2
portal portal2 alarm alarm2 high1 high2 bling poweron shutdown whistle mech mech2 vapor depress noise whistleFall
missile steps ladder pauseIn pauseOut pause2 neutral1 neutral2 neutral3 robot alien noammo reload machinegun
cheer cheer_soft`.split(/\s+/).filter(Boolean);

class Audio {
  constructor() {
    this.ctx = null;
    this.buf = {};
    this.master = null;
    this.volume = +(localStorage.getItem("ppg.vol") ?? 0.8);
    this.muted = localStorage.getItem("ppg.mute") === "1";
    this.loading = null;
    this.speed = 1;
    this.loops = new Set();
  }
  stopLoops() {
    for (const h of this.loops) h.stop(0.1);
    this.loops.clear();
  }
  /** 첫 사용자 입력에서 호출. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(this.ctx.destination);
      this.load();
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }
  load(base = "assets/sfx/") {
    if (this.loading) return this.loading;
    this.loading = Promise.all(
      NAMES.map(async (n) => {
        try {
          const r = await fetch(base + n + ".mp3");
          const ab = await r.arrayBuffer();
          this.buf[n] = await this.ctx.decodeAudioData(ab);
        } catch (e) {
          console.warn("sfx", n, e);
        }
      }),
    );
    return this.loading;
  }
  setMuted(m) {
    this.muted = m;
    localStorage.setItem("ppg.mute", m ? "1" : "0");
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }
  /**
   * play(name, { vol, rate, jitter, pan, delay, loop }) → { stop(fade) } 핸들
   */
  play(name, o = {}) {
    if (!this.ctx || !this.buf[name]) return NOOP;
    const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
    src.buffer = this.buf[name];
    const j = o.jitter ?? 0.04;
    src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * j);
    g.gain.value = (o.vol ?? 0.7);
    let node = src.connect(g);
    if (o.pan && c.createStereoPanner) {
      const pn = c.createStereoPanner();
      pn.pan.value = Math.max(-1, Math.min(1, o.pan));
      node = node.connect(pn);
    }
    node.connect(this.master);
    src.loop = !!o.loop;
    const t0 = c.currentTime + (o.delay ?? 0);
    src.start(t0);
    const self = this;
    const h = {
      src,
      gain: g,
      stop(fade = 0.08) {
        self.loops.delete(h);
        try {
          g.gain.setTargetAtTime(0, c.currentTime, fade / 3);
          src.stop(c.currentTime + fade + 0.05);
        } catch (e) {}
      },
      rate(r) {
        src.playbackRate.setTargetAtTime(r, c.currentTime, 0.05);
      },
      vol(v) {
        g.gain.setTargetAtTime(v, c.currentTime, 0.05);
      },
    };
    if (src.loop) this.loops.add(h);
    return h;
  }
  /** 드럼롤: dur초 동안 점점 빨라지는 스네어. stop()으로 끊을 수 있다. */
  drumroll(dur = 2, o = {}) {
    if (!this.ctx) return NOOP;
    const c = this.ctx, t0 = c.currentTime, srcs = [];
    let t = 0, i = 0;
    const r0 = o.from ?? 9, r1 = o.to ?? 26;
    while (t < dur) {
      const u = t / dur, rate = r0 + (r1 - r0) * u * u;
      const h = this.play(i % 2 ? "puff" : "puff2", { vol: (o.vol ?? 0.32) * (0.55 + 0.45 * u) * (i % 2 ? 0.85 : 1), rate: 1.9 + u * 0.3, delay: t, jitter: 0.06 });
      srcs.push(h);
      t += 1 / rate;
      i++;
    }
    return {
      stop() {
        for (const s of srcs) {
          try {
            s.src.stop();
          } catch (e) {}
        }
      },
    };
  }
  /** 심장 박동 (두근). */
  heartbeat(vol = 0.6) {
    this.play("thud", { vol, rate: 0.55, jitter: 0 });
    this.play("thud", { vol: vol * 0.7, rate: 0.5, delay: 0.16, jitter: 0 });
  }
  /** 점점 올라가는 틱 (게이지 등). */
  blip(i = 0, vol = 0.4) {
    this.play("tick", { vol, rate: 0.8 + Math.min(1.6, i * 0.06), jitter: 0 });
  }
}

const NOOP = { stop() {}, rate() {}, vol() {}, src: null };
export const sfx = new Audio();
