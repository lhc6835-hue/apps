// 효과음을 코드로 합성한다(외부 음원 없음). 처음 클릭한 뒤에 만든다.
// 느린 재생일 때는 재생 속도를 같이 낮춰 소리도 늘어지게 한다.

const SR = 44100;
let seed = 1;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const noise = () => rand() * 2 - 1;
const TAU = Math.PI * 2;

function buf(dur, fn, peak = 0.9) {
  const n = Math.floor(dur * SR);
  const d = new Float32Array(n);
  const st = {};
  for (let i = 0; i < n; i++) d[i] = fn(i / SR, st);
  let m = 0;
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i]));
  const k = m > 0 ? peak / m : 1;
  const fade = Math.min(n, 400);
  for (let i = 0; i < n; i++) d[i] *= k * (i > n - fade ? (n - i) / fade : 1);
  return d;
}
// 한 극 저역 통과
const lp = (st, key, x, a) => (st[key] = (st[key] || 0) + (x - (st[key] || 0)) * a);
const env = (t, t0, dec) => (t < t0 ? 0 : Math.exp(-(t - t0) / dec));
const click = (st, t, t0, dec, key = 'c') => { const n = noise(); const h = n - lp(st, key, n, 0.35); return h * env(t, t0, dec); };
const ring = (t, t0, fs, decs, amp = 1) => { if (t < t0) return 0; let s = 0; for (let i = 0; i < fs.length; i++) s += Math.sin(TAU * fs[i] * (t - t0)) * Math.exp(-(t - t0) / decs[i]) / (i + 1); return s * amp; };
const thud = (t, t0, f0, f1, dec) => { if (t < t0) return 0; const u = t - t0; return Math.sin(TAU * (f1 * u + (f0 - f1) * 0.02 * (1 - Math.exp(-u / 0.02)))) * Math.exp(-u / dec); };

function makeAll() {
  const B = {};
  B.shot = [1, 2, 3].map((s) => {
    seed = 1000 + s * 77;
    return buf(1.5, (t, st) => {
      const n = noise();
      const crack = n * env(t, 0, 0.0055) * 1.1;
      const body = lp(st, 'b', n, 0.22) * env(t, 0, 0.045) * 2.0;
      const boom = thud(t, 0, 125, 46, 0.12) * 0.95;
      const tail = lp(st, 't', lp(st, 't0', n, 0.08), 0.06) * env(t, 0.004, 0.36) * 3.2 * Math.min(1, t / 0.02);
      const e1 = lp(st, 'e1', n, 0.12) * env(t, 0.105 + s * 0.006, 0.05) * 0.55;
      const e2 = lp(st, 'e2', n, 0.07) * env(t, 0.23 + s * 0.01, 0.08) * 0.45;
      const mech = click(st, t, 0.028, 0.003, 'm1') * 0.35 + click(st, t, 0.062, 0.004, 'm2') * 0.28;
      return Math.tanh((crack + body + boom + tail + e1 + e2 + mech) * 1.5);
    }, 0.95);
  });
  // 소총: 더 날카로운 초음속 파열음 + 짧은 저음 + 긴 메아리, 노리쇠가 오가는 금속음
  B.rshot = [1, 2, 3, 4].map((s) => {
    seed = 2000 + s * 53;
    return buf(1.3, (t, st) => {
      const n = noise();
      const crack = (n - lp(st, 'hc', n, 0.5)) * env(t, 0, 0.0035) * 1.6;
      const body = lp(st, 'b', n, 0.3) * env(t, 0, 0.03) * 1.8;
      const boom = thud(t, 0, 110, 38, 0.085);
      const tail = lp(st, 't', lp(st, 't0', n, 0.1), 0.07) * env(t, 0.003, 0.28) * 3.0 * Math.min(1, t / 0.015);
      const e1 = lp(st, 'e1', n, 0.14) * env(t, 0.09 + s * 0.008, 0.06) * 0.5;
      const e2 = lp(st, 'e2', n, 0.08) * env(t, 0.2 + s * 0.012, 0.1) * 0.4;
      const mech = click(st, t, 0.02, 0.0025, 'm1') * 0.45 + click(st, t, 0.05, 0.003, 'm2') * 0.35 + ring(t, 0.05, [2300, 3700], [0.02, 0.012], 0.15);
      return Math.tanh((crack + body + boom + tail + e1 + e2 + mech) * 1.6);
    }, 0.95);
  });
  seed = 7;
  B.dry = buf(0.14, (t, st) => click(st, t, 0, 0.0025) * 0.9 + ring(t, 0, [3200, 5100], [0.008, 0.005], 0.4) + click(st, t, 0.065, 0.002, 'r') * 0.4, 0.7);
  B.magOut = buf(0.3, (t, st) => click(st, t, 0, 0.004) * 0.9 + lp(st, 's', noise(), 0.3) * env(t, 0.02, 0.06) * Math.min(1, (t - 0.02) / 0.02 + 1e-3) * 0.9 * (t > 0.02 ? 1 : 0) + ring(t, 0, [2400, 3900], [0.03, 0.02], 0.25), 0.7);
  B.magIn = buf(0.18, (t, st) => { const n = noise(); const sc = (n - lp(st, 'h', n, 0.2)) * Math.min(1, t / 0.1) * env(t, 0.1, 0.03); return sc * 0.6; }, 0.4);
  B.magSeat = buf(0.32, (t, st) => click(st, t, 0, 0.004) * 1.0 + thud(t, 0, 190, 110, 0.05) * 0.8 + lp(st, 'p', noise(), 0.15) * env(t, 0.002, 0.025) * 1.4 + ring(t, 0.001, [1900, 3100, 4700], [0.05, 0.03, 0.02], 0.35), 0.85);
  B.slideBack = buf(0.24, (t, st) => { const n = noise(); const h = n - lp(st, 'h', n, 0.25); return h * (0.45 + 0.55 * Math.max(0, Math.sin(TAU * 170 * t))) * (t < 0.16 ? Math.min(1, t / 0.03) : env(t, 0.16, 0.01)) * 0.6 + click(st, t, 0.165, 0.004, 'k') * 0.7; }, 0.6);
  B.slideRelease = buf(0.4, (t, st) => click(st, t, 0, 0.003) + click(st, t, 0.011, 0.005, 'k2') * 0.9 + thud(t, 0.01, 170, 95, 0.06) * 0.9 + ring(t, 0.011, [1750, 2860, 4300, 6100], [0.09, 0.06, 0.04, 0.02], 0.5), 0.9);
  B.slideHome = buf(0.25, (t, st) => click(st, t, 0, 0.003) * 0.7 + ring(t, 0, [1900, 3000], [0.04, 0.025], 0.3) + thud(t, 0, 150, 100, 0.03) * 0.4, 0.5);
  B.boltHome = buf(0.45, (t, st) => click(st, t, 0, 0.003) + click(st, t, 0.009, 0.006, 'k2') * 0.9 + thud(t, 0.008, 140, 78, 0.07) + ring(t, 0.009, [1350, 2240, 3500, 5200], [0.1, 0.07, 0.04, 0.02], 0.5) + Math.sin(TAU * 620 * t) * env(t, 0.01, 0.05) * 0.12, 0.9);
  B.selector = buf(0.12, (t, st) => click(st, t, 0, 0.0018) * 0.7 + click(st, t, 0.014, 0.0022, 'k') * 0.9 + ring(t, 0.014, [4200, 6100], [0.012, 0.008], 0.3), 0.55);
  B.grab = buf(0.12, (t, st) => click(st, t, 0, 0.002) * 0.4 + lp(st, 'c', noise(), 0.25) * env(t, 0, 0.03) * 0.6, 0.35);
  B.casing = [0, 1, 2, 3].map((i) => {
    seed = 300 + i * 31;
    const f = 3000 + i * 260 + rand() * 200;
    return buf(0.35, (t, st) => ring(t, 0, [f, f * 2.71, f * 5.13, f * 1.53], [0.11, 0.05, 0.025, 0.07], 1) + click(st, t, 0, 0.0015) * 0.3, 0.5);
  });
  B.ding = [0, 1].map((i) => {
    seed = 500 + i;
    const f = 760 + i * 90;
    return buf(1.6, (t, st) => ring(t, 0, [f, f * 2.32, f * 4.25, f * 6.9, f * 1.47], [0.7, 0.4, 0.22, 0.12, 0.5], 1) + click(st, t, 0, 0.002) * 0.6, 0.85);
  });
  B.impact = [0, 1].map((i) => { seed = 600 + i; return buf(0.2, (t, st) => lp(st, 'a', noise(), 0.3) * env(t, 0, 0.03) + click(st, t, 0, 0.002) * 0.5, 0.5); });
  B.step = [0, 1, 2, 3].map((i) => {
    seed = 700 + i * 13;
    return buf(0.16, (t, st) => lp(st, 'a', lp(st, 'b', noise(), 0.08), 0.12) * Math.min(1, t / 0.006) * env(t, 0.006, 0.04) * 3 + (noise() - lp(st, 'g', noise(), 0.4)) * env(t, 0.004, 0.018) * 0.08, 0.5);
  });
  const cloth = (dur, amp) => (t, st) => { const n = noise(); const b = lp(st, 'l', n - lp(st, 'h', n, 0.05), 0.35); const e = Math.sin(Math.PI * Math.min(1, t / dur)) ** 2; return b * e * amp * (0.7 + 0.3 * Math.sin(TAU * 13 * t)); };
  seed = 900;
  B.cloth = buf(0.42, cloth(0.42, 1), 0.3);
  B.draw = buf(0.5, (t, st) => cloth(0.3, 1)(t, st) + click(st, t, 0.27, 0.003, 'k') * 0.6 + ring(t, 0.27, [2600, 4100], [0.03, 0.02], 0.25), 0.4);
  B.holster = buf(0.55, (t, st) => cloth(0.4, 1)(t, st) + thud(t, 0.36, 140, 90, 0.04) * 0.6 + click(st, t, 0.36, 0.003, 'k') * 0.4, 0.4);
  B.pouch = buf(0.3, (t, st) => { const n = noise(); const g = Math.sin(TAU * 60 * t + Math.sin(TAU * 7 * t) * 3) > 0.2 ? 1 : 0.2; return (n - lp(st, 'h', n, 0.2)) * g * env(t, 0, 0.09) * 0.5 + thud(t, 0.12, 120, 80, 0.04) * 0.4; }, 0.35);
  return B;
}

export class Sfx {
  constructor() {
    this.ctx = null;
    this.B = null;
    this.on = true;
    this.rate = 1;
    this.vol = 0.8;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ sampleRate: SR });
    this.master = this.ctx.createGain();
    this.master.gain.value = this.vol;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.002;
    comp.release.value = 0.15;
    this.master.connect(comp).connect(this.ctx.destination);
    const raw = makeAll();
    this.B = {};
    for (const [k, v] of Object.entries(raw)) {
      const arr = Array.isArray(v) ? v : [v];
      this.B[k] = arr.map((d) => { const b = this.ctx.createBuffer(1, d.length, SR); b.copyToChannel(d, 0); return b; });
    }
  }
  setOn(v) { this.on = v; if (this.master) this.master.gain.value = v ? this.vol : 0; }
  play(name, o = {}) {
    if (!this.ctx || !this.B || !this.on) return;
    const list = this.B[name];
    if (!list) return;
    const b = list[(Math.random() * list.length) | 0];
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    const r = (o.rate ?? 1) * (0.97 + Math.random() * 0.06) * this.rate;
    src.playbackRate.value = r;
    const g = this.ctx.createGain();
    g.gain.value = o.vol ?? 1;
    let node = src.connect(g);
    if (o.pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = o.pan;
      node = node.connect(p);
    }
    node.connect(this.master);
    src.start(this.ctx.currentTime + (o.delay || 0) / Math.max(0.2, this.rate));
  }
}
