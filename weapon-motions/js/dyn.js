// 움직임을 부드럽게 만드는 수학 도구 모음.
//
// SO: 2차 동역학(second-order dynamics). f(진동수, Hz), z(감쇠), r(초기 반응)
//     세 값으로 "따라가는 느낌"을 정한다. z<1이면 살짝 튕기고, z>=1이면 튕기지 않는다.
//     r>1이면 목표를 앞질렀다가 돌아오고, r<0이면 반대로 살짝 물러났다가 따라간다.
//     프레임 속도와 무관하게 같은 움직임이 나오도록 작은 단계로 나누어 적분한다.
// Track: 키프레임 곡선. 3차 에르미트 보간에 Fritsch-Carlson 기울기 제한을 써서
//     키 사이를 매끈하게 지나가되, 꼭짓점에서는 넘치지 않고 부드럽게 멈춘다.
//     키마다 들어오고 나가는 속도 모양(hit, snap, whip...)을 정할 수 있다.

const TAU = Math.PI * 2;
const MAX_H = 1 / 360; // 적분 한 단계의 최대 길이(초)

export class SO {
  constructor(n, f, z, r = 0, x0) {
    this.n = n;
    this.y = new Float64Array(n);
    this.yd = new Float64Array(n);
    this.xp = new Float64Array(n);
    this.set(f, z, r);
    if (x0) this.reset(x0);
  }
  set(f, z, r = 0) {
    const w = TAU * f;
    this.k1 = z / (Math.PI * f);
    this.k2 = 1 / (w * w);
    this.k3 = (r * z) / w;
    return this;
  }
  reset(x) {
    for (let i = 0; i < this.n; i++) {
      const v = Array.isArray(x) || ArrayBuffer.isView(x) ? x[i] : x;
      this.y[i] = this.xp[i] = v;
      this.yd[i] = 0;
    }
    return this;
  }
  // x: 목표값(배열 또는 숫자). dt: 초.
  step(dt, x) {
    if (dt <= 0) return this.y;
    const n = this.n;
    const steps = Math.max(1, Math.ceil(dt / MAX_H));
    const h = dt / steps;
    const k1 = this.k1, k3 = this.k3;
    const k2 = Math.max(this.k2, (h * h) / 2 + (h * k1) / 2, h * k1);
    const arr = typeof x === 'number' ? null : x;
    for (let i = 0; i < n; i++) {
      const xi = arr ? arr[i] : x;
      const xd = (xi - this.xp[i]) / dt;
      this.xp[i] = xi;
      let y = this.y[i], yd = this.yd[i];
      for (let s = 0; s < steps; s++) {
        y += h * yd;
        yd += (h * (xi + k3 * xd - y - k1 * yd)) / k2;
      }
      this.y[i] = y;
      this.yd[i] = yd;
    }
    return this.y;
  }
  // 속도에 충격을 더한다(반동, 착지, 탄창 끼우는 손바닥 등).
  kick(v) {
    for (let i = 0; i < this.n; i++) this.yd[i] += Array.isArray(v) ? v[i] || 0 : v;
    return this;
  }
  get v() { return this.y[0]; }
}

// ───────────── 키프레임 트랙 ─────────────
// keys: [[t, 값 또는 [값...], 모양?], ...]
// 기본은 Fritsch-Carlson 기울기(넘치지 않는 매끈한 곡선). 모양으로 키에 들어오고 나가는 속도를 바꾼다.
//   'flat' : 들어올 때도 나갈 때도 멈춘다(정렬, 잠깐 멈춤)
//   'hit'  : 빠르게 들어와 부딪히듯 멈춘다(밀어 넣기, 잡기). 들어오는 구간이 가속 곡선이 된다
//   'snap' : 멈춰 있다가 확 튀어 나간다(뽑기, 당기기). 나가는 구간이 감속 곡선이 된다
//   'whip' : 빠르게 들어와서 방향을 꺾어 바로 빠르게 나간다(탄창을 던지는 손 등)
//   'ease' : 기본 기울기의 절반(느슨하게 지나간다)
//   'go' / 'land' : snap / hit의 순한 판(먼 거리를 옮길 때). 출발이나 도착만 조금 빠르다
// 들어오는 기울기와 나가는 기울기를 따로 두어서, 부딪히는 순간처럼 속도가 끊기는 곳도 표현한다.
const HIT = 2.7; // 3이면 순수한 3차 가속(s³). 조금 낮춰 끝이 덜 날카롭게.
const SOFT = 1.6;
export class Track {
  constructor(keys) {
    const ks = keys.slice().sort((a, b) => a[0] - b[0]);
    this.t = ks.map((k) => k[0]);
    this.v = ks.map((k) => (Array.isArray(k[1]) ? k[1].slice() : [k[1]]));
    const mode = ks.map((k) => k[2] || '');
    this.n = this.v[0].length;
    const N = this.t.length;
    this.mi = this.v.map(() => new Array(this.n).fill(0)); // 키로 들어오는 기울기
    this.mo = this.v.map(() => new Array(this.n).fill(0)); // 키에서 나가는 기울기
    const slope = (i, c) => (this.v[i + 1][c] - this.v[i][c]) / (this.t[i + 1] - this.t[i]);
    for (let i = 0; i < N; i++) {
      for (let c = 0; c < this.n; c++) {
        const d0 = i > 0 ? slope(i - 1, c) : 0;
        const d1 = i < N - 1 ? slope(i, c) : 0;
        let m = 0;
        if (i > 0 && i < N - 1 && d0 * d1 > 0) {
          const t0 = this.t[i - 1], t1 = this.t[i], t2 = this.t[i + 1];
          m = (d0 * (t2 - t1) + d1 * (t1 - t0)) / (t2 - t0);
          const lim = 3 * Math.min(Math.abs(d0), Math.abs(d1));
          if (Math.abs(m) > lim) m = Math.sign(m) * lim;
        }
        let mi = m, mo = m;
        switch (mode[i]) {
          case 'flat': mi = mo = 0; break;
          case 'hit': mi = HIT * d0; mo = 0; break;
          case 'snap': mi = 0; mo = HIT * d1; break;
          case 'whip': mi = HIT * d0; mo = HIT * d1; break;
          case 'ease': mi = mo = m * 0.5; break;
          case 'go': mi = 0; mo = SOFT * d1; break;
          case 'land': mi = SOFT * d0; mo = 0; break;
        }
        this.mi[i][c] = mi;
        this.mo[i][c] = mo;
      }
    }
    this.start = this.t[0];
    this.end = this.t[N - 1];
  }
  sample(t, out = new Array(this.n)) {
    const T = this.t, N = T.length;
    if (t <= T[0]) { for (let c = 0; c < this.n; c++) out[c] = this.v[0][c]; return out; }
    if (t >= T[N - 1]) { for (let c = 0; c < this.n; c++) out[c] = this.v[N - 1][c]; return out; }
    let i = 0;
    while (i < N - 2 && t > T[i + 1]) i++;
    const h = T[i + 1] - T[i];
    const s = (t - T[i]) / h, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const a = this.v[i], b = this.v[i + 1], ma = this.mo[i], mb = this.mi[i + 1];
    for (let c = 0; c < this.n; c++) out[c] = h00 * a[c] + h10 * h * ma[c] + h01 * b[c] + h11 * h * mb[c];
    return out;
  }
}

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const easeOutCubic = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
export const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2; };
export const add3 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// 겹쳐 더한 사인파로 만든 부드러운 잡음(-1..1)
export function wobble(t, seed = 0) {
  return (
    Math.sin(t * 1.13 + seed * 1.7) * 0.5 +
    Math.sin(t * 2.31 + seed * 3.1) * 0.3 +
    Math.sin(t * 4.07 + seed * 5.3) * 0.2
  );
}
