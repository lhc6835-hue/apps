// 동전 분수: 빙글빙글 도는 금화가 솟아올랐다가 바닥에서 통통 튀고, 가끔 반짝이며 사라진다.
import { Rng, Lights, sparkle, hex, clamp, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Coin fountain", desc: "Spinning gold coins fountain up, bounce on the floor and glint.",
  tags: ["pickups", "celebrate"], size: [200, 140], origin: [100, 120], duration: 3, loop: false, fps: 30, bg: "ground",
  options: { palette: PAL.gold, seed: 1, count: 26, power: 1 },
};

export function create(o) {
  const R = new Rng(o.seed), G = o.palette.map(hex), n = G.length, lights = new Lights();
  const coins = [];
  for (let i = 0; i < o.count; i++) {
    const a = -Math.PI / 2 + R.range(-0.75, 0.75), sp = R.range(150, 280) * o.power;
    coins.push({ x: 0, y: -4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, spin: R.range(9, 16), ph: R.range(0, TAU), delay: R.range(0, 0.5), life: R.range(2, 2.6), bounces: 0, glint: R.range(0.4, 1.6) });
  }
  lights.add(0, -8, 40, G[n - 3], 0.6, 0.5);
  let t = 0;
  return {
    update(dt) {
      t += dt;
      lights.update(dt);
      for (const c of coins) {
        if (t < c.delay) continue;
        c.vy += 700 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        if (c.y > 0 && c.vy > 0) {
          c.y = 0;
          c.vy = c.bounces < 2 ? -c.vy * 0.45 : 0;
          c.vx *= 0.6;
          c.bounces++;
          if (c.bounces > 2) c.vx *= 0.3;
        }
      }
    },
    draw(p) {
      lights.draw(p);
      for (const c of coins) {
        if (t < c.delay) continue;
        const age = t - c.delay, a = clamp((c.life - age) / 0.4);
        if (a <= 0) continue;
        const ph = (age * c.spin + c.ph) % TAU, w = Math.abs(Math.cos(ph)), hw = Math.round(w * 2.5);
        const X = Math.round(c.x), Y = Math.round(c.y) - 3;
        for (let dy = -3; dy <= 3; dy++) {
          const rw = Math.round(hw * Math.sqrt(1 - (dy / 3.6) ** 2));
          for (let dx = -rw; dx <= rw; dx++) {
            const edge = Math.abs(dx) === rw || Math.abs(dy) === 3;
            const col = hw === 0 ? G[n - 3] : edge ? G[2] : dx < 0 && dy < 0 ? G[n - 2] : dx > 0 && dy > 0 ? G[n - 4] : G[n - 3];
            p.dot(X + dx, Y + dy, col, a);
          }
        }
        if (hw >= 2) p.dot(X - 1, Y - 1, G[n - 1], a);
        p.light(X, Y, G[n - 3], 0.3 * a);
        const g = age - c.glint;
        if (g > 0 && g < 0.25) sparkle(p, X + 2, Y - 2, 3 * Math.sin((g / 0.25) * Math.PI), G[n - 2], WHITE, 0.4);
      }
    },
  };
}
