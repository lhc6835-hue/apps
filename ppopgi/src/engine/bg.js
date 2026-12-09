// 배경 그리기 도우미: 한 번 구워서(bake) 컴포지트 배경으로 쓴다.
import { createFrame, painterFor, composite, hex, mix, scale, Rng, clamp } from "./core.js";
import { W, H } from "./screen.js";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x, y) => BAYER[((y & 3) << 2) | (x & 3)];

/** fn(p)로 그린 걸 배경 버퍼(Uint32Array, 색+빛 합친 것)로. */
export function bake(fn, w = W, h = H, base = "#000000") {
  const f = createFrame(w, h), p = painterFor(f);
  fn(p, f);
  const out = new Uint8ClampedArray(w * h * 4);
  composite(f, out, hex(base));
  return new Uint32Array(out.buffer);
}

/** 세로 그라데이션 (단계 사이 4x4 디더) */
export function vgrad(p, x0, y0, w, h, ramp) {
  const R = ramp.map(hex), n = R.length;
  for (let y = 0; y < h; y++) {
    const u = (y / h) * (n - 1), i = Math.floor(u), f = u - i;
    for (let x = 0; x < w; x++) {
      const c = f > bayer(x0 + x, y0 + y) && i + 1 < n ? R[i + 1] : R[i];
      p.px(x0 + x, y0 + y, c);
    }
  }
}

export function stars(p, seed, n, x0 = 0, y0 = 0, w = W, h = H, cols = ["#3a3a5a", "#6a6a9a", "#c8c8ff", "#ffffff"]) {
  const R = new Rng(seed), C = cols.map(hex);
  for (let i = 0; i < n; i++) {
    const x = x0 + R.range(0, w), y = y0 + R.range(0, h), c = C[Math.min(C.length - 1, Math.floor(R.next() ** 2.5 * C.length))];
    p.px(x, y, c);
    if (c === C[C.length - 1] && R.chance(0.3)) {
      p.px(x - 1, y, C[1]); p.px(x + 1, y, C[1]); p.px(x, y - 1, C[1]); p.px(x, y + 1, C[1]);
    }
  }
}

/** 나무 마루 바닥 */
export function woodFloor(p, x0, y0, w, h, ramp = ["#3a2418", "#5a3824", "#6e4630", "#82563a"]) {
  const R = ramp.map(hex), rng = new Rng(7);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / 6), off = (row * 37) % 50;
    for (let x = 0; x < w; x++) {
      const seam = y % 6 === 5 || (x + off) % 50 === 0;
      const tone = (row * 7 + Math.floor((x + off) / 50) * 3) % 3;
      p.px(x0 + x, y0 + y, seam ? R[0] : R[1 + tone]);
    }
  }
  for (let i = 0; i < w * h * 0.01; i++) p.px(x0 + rng.range(0, w), y0 + rng.range(0, h), R[0]);
}

/** 체크 타일 바닥 */
export function tiles(p, x0, y0, w, h, a = "#2a2a44", b = "#323252", sz = 16) {
  const A = hex(a), B = hex(b), L = mix(B, hex("#ffffff"), 0.08);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = (Math.floor(x / sz) + Math.floor(y / sz)) % 2 ? A : B;
      p.px(x0 + x, y0 + y, (x % sz === 0 || y % sz === 0) && c === B ? L : c);
    }
}

/** 무대 커튼 (좌우) */
export function curtains(p, w = 60, col = ["#3a0a14", "#6a1020", "#9a1a2a", "#c82a3a"]) {
  const C = col.map(hex);
  for (const side of [0, 1]) {
    for (let x = 0; x < w; x++) {
      const fold = Math.sin(x * 0.55) * 0.5 + 0.5, X = side ? W - 1 - x : x;
      const c = fold > 0.85 ? C[3] : fold > 0.55 ? C[2] : fold > 0.2 ? C[1] : C[0];
      const bottom = H - 1 - (side ? x : x) * 0.0;
      for (let y = 0; y < bottom; y++) p.px(X, y, c);
    }
  }
  // 위 장막
  for (let x = 0; x < W; x++) {
    const h = 14 + Math.round(Math.sin((x / W) * Math.PI * 6) * 3);
    for (let y = 0; y < h; y++) p.px(x, y, y > h - 3 ? C[0] : Math.sin(x * 0.3) > 0.3 ? C[2] : C[1]);
  }
  for (let x = 0; x < W; x += 2) p.px(x, 16 + Math.round(Math.sin((x / W) * Math.PI * 6) * 3), hex("#ffd84a"));
}

/** 픽셀 패널 (테두리 있는 상자) */
export function panel(p, x, y, w, h, o = {}) {
  const bg = hex(o.bg ?? "#1a1830"), edge = hex(o.edge ?? "#0b0a14"), hi = hex(o.hi ?? "#3a3660"), lo = hex(o.lo ?? "#121022");
  p.rect(x + 1, y, w - 2, h, edge);
  p.rect(x, y + 1, w, h - 2, edge);
  p.rect(x + 1, y + 1, w - 2, h - 2, bg);
  p.rect(x + 1, y + 1, w - 2, 1, hi);
  p.rect(x + 1, y + 1, 1, h - 2, hi);
  p.rect(x + 1, y + h - 2, w - 2, 1, lo);
  p.rect(x + w - 2, y + 1, 1, h - 2, lo);
}

export { clamp, scale, mix };
