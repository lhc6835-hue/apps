// ALCHEMIA: a brew gone wrong. The pot belches, a sour cloud rolls up and soot rains back down.
import { Particles, Lights, P, PF, Rng, fit, hex, mix, scale, clamp, ease, TAU, rgb } from "../../core/index.js";

export const meta = {
  name: "Fail smoke",
  desc: "A ruined brew: dark blisters burst with a dull orange flash, a sour olive cloud rolls up and spreads, a little soot falls and the wisps thin away.",
  tags: ["alchemy", "smoke", "failure", "one-shot"],
  size: [120, 136],
  origin: [60, 104],
  duration: 3.8,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#141410", "#2a2a1e", "#45452e", "#6a6a46", "#8f8a60"], flash: "#d0702a", width: 18, seed: 6 },
};

export function create(o) {
  const C = fit(o.palette, 5), W = o.width, R = new Rng(o.seed), FL = hex(o.flash);
  const ps = new Particles({ rng: R, ground: () => 1 });
  const lights = new Lights();
  const blisters = [];
  for (let i = 0; i < 4; i++) blisters.push({ x: R.range(-W * 0.6, W * 0.6), y: R.range(-2, 2), r: R.range(2.5, 4.5), at: 0.08 + i * 0.12 + R.range(0, 0.05) });
  let t = 0, popped = 0;
  return {
    update(dt) {
      t += dt;
      for (const b of blisters) {
        if (!b.popped && t >= b.at + 0.22) {
          b.popped = true; popped++;
          lights.add(b.x, b.y - 2, 20, FL, 0.5, 0.25);
          for (let i = 0; i < 4; i++) ps.spawn(P.SMOKE, b.x + R.range(-2, 2), b.y - 3, R.range(-14, 14), -R.range(30, 60), R.range(1.6, 2.4), R.pick([C[1], C[2], C[3]]), R.range(5, 9), R.range(0, 0.15), PF.BIG);
          for (let i = 0; i < 6; i++) ps.spawn(P.GRIT, b.x, b.y - 2, R.range(-50, 50), -R.range(60, 130), R.range(0.8, 1.3), C[0], 1);
          ps.spawn(P.FIRE, b.x, b.y - 2, 0, -20, 0.22, 0, 3.5, 0, PF.SMOKES);
        }
      }
      if (t > 0.5 && t < 1.4 && R.chance(dt * 6)) ps.spawn(P.FLAKE, R.range(-W * 1.4, W * 1.4), -R.range(40, 60), R.range(-6, 6), R.range(8, 18), R.range(1.2, 1.8), C[0], 1);
      ps.update(dt); lights.update(dt);
    },
    draw(p) {
      for (const b of blisters) {
        if (b.popped || t < b.at) continue;
        const u = clamp((t - b.at) / 0.22), r = b.r * ease.outBack(u);
        p.circle(b.x, b.y - r * 0.5, r + 0.6, C[0]);
        p.circle(b.x, b.y - r * 0.55, r, C[2]);
        p.px(b.x - r * 0.4, b.y - r * 1.0, C[4]);
      }
      ps.draw(p); lights.draw(p);
    },
  };
}
