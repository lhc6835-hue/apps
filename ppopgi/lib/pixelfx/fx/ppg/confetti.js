// 축하 꽃가루: 바닥에서 위로 터져 올라 팔랑팔랑 뒤집히며 떨어지는 종이 조각들, 반짝이, 첫 프레임의 흰 섬광.
import { Rng, Lights, sparkle, hex, mix, scale, clamp, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Confetti burst", desc: "Paper confetti bursts up, flips and flutters down, with glints.",
  tags: ["ui", "celebrate"], size: [200, 160], origin: [100, 140], duration: 3.6, loop: false, fps: 30, bg: "night",
  options: { palette: ["#ff4a5a", "#ffc93c", "#3cc8ff", "#5ad84a", "#b45cff", "#ff8ad8", "#ffffff"], seed: 1, count: 110, power: 1.15, spread: 0.85 },
};

export function create(o) {
  const R = new Rng(o.seed), cols = o.palette.map(hex), lights = new Lights();
  const bits = [], glints = [];
  const n = o.count | 0, pw = o.power;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + R.range(-1, 1) * o.spread * (R.chance(0.3) ? 1.3 : 1), sp = R.range(140, 330) * pw;
    const c = cols[R.int(0, cols.length - 1)];
    bits.push({ x: R.range(-3, 3), y: R.range(-2, 0), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c, d: scale(c, 0.62), l: mix(c, WHITE, 0.45),
      spin: R.range(5, 14) * R.sign(), ph: R.range(0, TAU), sway: R.range(0.8, 2.2), w: R.chance(0.4) ? 3 : 2, h: R.chance(0.5) ? 2 : 1, life: R.range(2.4, 3.4), delay: R.chance(0.25) ? R.range(0, 0.12) : 0 });
  }
  for (let i = 0; i < 16; i++) glints.push({ x: R.range(-50, 50) * pw, y: R.range(-110, -30) * pw, t0: R.range(0.15, 1.8), life: R.range(0.25, 0.5), arm: R.int(2, 4) });
  lights.add(0, -10, 50, cols[1], 0.7, 0.35);
  let t = 0;
  return {
    update(dt) {
      t += dt;
      lights.update(dt);
      for (const b of bits) {
        if (t < b.delay) continue;
        const flutter = clamp((t - b.delay - 0.35) / 0.4);
        b.vy += (420 - 300 * flutter) * dt;
        const drag = 2.2 + 2.6 * flutter;
        b.vx -= b.vx * drag * dt;
        b.vy -= b.vy * drag * dt * (b.vy > 0 ? 1 : 0.6);
        b.x += (b.vx + Math.sin(t * b.sway * 3 + b.ph) * 22 * flutter) * dt;
        b.y += b.vy * dt;
      }
    },
    draw(p) {
      if (t < 0.07) {
        p.circle(0, -6, 6 * (1 - t / 0.07) + 2, WHITE);
        p.glow(0, -6, 40, cols[1], 0.9);
      }
      lights.draw(p);
      for (const b of bits) {
        if (t < b.delay) continue;
        const age = t - b.delay, a = clamp((b.life - age) / 0.5);
        if (a <= 0) continue;
        const f = Math.cos(age * b.spin + b.ph); // 뒤집힘
        const face = f > 0.35 ? b.l : f > -0.35 ? b.c : b.d;
        const wide = Math.abs(f) > 0.4;
        const X = Math.round(b.x), Y = Math.round(b.y);
        if (wide) {
          for (let i = 0; i < b.w; i++) for (let j = 0; j < b.h; j++) p.dot(X + i, Y + j, j === b.h - 1 && b.h > 1 ? b.d : face, a);
        } else for (let j = 0; j <= b.h; j++) p.dot(X + (j & 1), Y + j, j === 0 ? face : b.d, a);
        if (f > 0.85) p.light(X, Y, b.c, 0.25 * a);
      }
      for (const g of glints) {
        const u = (t - g.t0) / g.life;
        if (u < 0 || u > 1) continue;
        sparkle(p, g.x, g.y, g.arm * Math.sin(u * Math.PI), cols[1], WHITE, 0.35);
      }
    },
  };
}
