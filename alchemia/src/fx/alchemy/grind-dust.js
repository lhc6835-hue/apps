// ALCHEMIA: a pestle strike. The powder puffs out of the mortar and settles on the bench.
import { Particles, Lights, P, Rng, fit, hex, mix, scale, clamp, ease } from "../../core/index.js";

export const meta = {
  name: "Grind dust",
  desc: "A pestle strike: a short puff of powder in the ingredient colour bursts over the rim, grains skip out onto the bench, the dust settles.",
  tags: ["alchemy", "dust", "powder", "impact", "one-shot"],
  size: [64, 56],
  origin: [32, 40],
  duration: 1.2,
  loop: false,
  fps: 30,
  bg: "ground",
  options: { palette: ["#3a3a20", "#6a6a3a", "#9aa05a", "#cad890"], width: 8, seed: 2 },
};

export function create(o) {
  const C = fit(o.palette, 4), W = o.width, R = new Rng(o.seed);
  const ps = new Particles({ rng: R, ground: () => 6 });
  for (let i = 0; i < 9; i++) {
    const s = R.sign();
    ps.spawn(P.DUST, R.range(-W * 0.6, W * 0.6), -R.range(0, 3), s * R.range(10, 40), -R.range(10, 34), R.range(0.5, 0.95), R.pick([C[2], C[3], C[1]]), R.range(2.5, 4.5), R.range(0, 0.08));
  }
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + R.range(-1.1, 1.1), sp = R.range(40, 95);
    ps.spawn(P.GRIT, R.range(-3, 3), -2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.6, 1.0), R.pick([C[1], C[2], C[3]]), 1);
  }
  let t = 0;
  return {
    update(dt) { t += dt; ps.update(dt); },
    draw(p) {
      if (t < 0.06) { p.ellipse(0, -1, W * 0.7, 1.5, C[3]); }
      ps.draw(p);
    },
  };
}
