// ALCHEMIA: silver paid over the counter. A few coins hop out, spin and drop.
import { Rng, fit, hex, mix, clamp, ease, TAU, sparkle } from "../../core/index.js";

export const meta = {
  name: "Coin pop",
  desc: "Payment: a handful of silver coins hop up from the counter, spinning edge-on and face-on as they arc, glint at the top, clink down and fade.",
  tags: ["alchemy", "coin", "reward", "pickup", "one-shot"],
  size: [64, 64],
  origin: [32, 52],
  duration: 1.1,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#2a2a34", "#5a5e6e", "#9aa0b0", "#d8dce6", "#ffffff"], count: 5, seed: 2 },
};
const D = meta.duration;

export function create(o) {
  const C = fit(o.palette, 5), R = new Rng(o.seed);
  const coins = [];
  for (let i = 0; i < o.count; i++) coins.push({ x: R.range(-4, 4), y: 0, vx: R.range(-38, 38), vy: -R.range(110, 160), spin: R.range(10, 18), ph: R.range(0, TAU), delay: i * 0.04, bounced: false });
  let t = 0;
  return {
    update(dt) {
      t += dt;
      for (const c of coins) {
        if (t < c.delay) continue;
        c.vy += 520 * dt; c.x += c.vx * dt; c.y += c.vy * dt;
        if (c.y > 0 && c.vy > 0) { if (!c.bounced) { c.bounced = true; c.vy *= -0.35; c.vx *= 0.5; c.y = 0; } else { c.y = 0; c.vy = 0; c.vx *= 0.8; } }
      }
    },
    draw(p) {
      const fade = 1;
      for (const [i, c] of coins.entries()) {
        if (t < c.delay) continue;
        const gone = 0.72 + i * 0.06;
        if (t > gone + 0.08) continue;
        if (t > gone) { const v = (t - gone) / 0.08; p.px(c.x, c.y - 3, C[4]); p.light(c.x, c.y - 3, C[4], 0.5 * (1 - v)); continue; }
        const w = c.bounced && c.vy === 0 ? 3 : Math.abs(Math.cos(c.ph + t * c.spin)) * 2.4 + 0.7;
        p.shade(c.x - 4, c.y - 7, c.x + 4, c.y + 1, (x, y, out) => {
          const dx = (x - c.x) / w, dy = (y - (c.y - 3)) / 3;
          const d = dx * dx + dy * dy;
          if (d > 1) return;
          out.c = d > 0.6 ? C[1] : dx < -0.25 && dy < -0.1 ? C[4] : dx < 0.35 ? C[3] : C[2];
        });
        if (c.vy > -25 && c.vy < 25 && !c.bounced) { p.px(c.x - 1, c.y - 6, C[4]); p.light(c.x - 1, c.y - 6, C[4], 0.4); }
        p.light(c.x, c.y - 3, C[3], 0.15 * fade);
      }
    },
  };
}
