// 펑! 사라짐: 하얀 증기 뭉치가 둥글게 부풀며 옅어지고, 작은 별이 반짝.
import { Rng, Particles, P, sparkle, hex, clamp, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Poof", desc: "A ring of soft vapour swells and thins, with a couple of star glints.",
  tags: ["spawn"], size: [90, 80], origin: [45, 60], duration: 1.1, loop: false, fps: 30, bg: "night",
  options: { palette: ["#3a3446", "#7a7090", "#c8c0d8", "#ffffff"], seed: 1, size: 1 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, S = o.size;
  const ps = new Particles({ rng: R, haze: C[n - 2] });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + R.range(-0.2, 0.2), sp = R.range(30, 70) * S;
    ps.spawn(P.VAPOUR, Math.cos(a) * 3, -9 * S + Math.sin(a) * 3, Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - 10, R.range(0.5, 0.9), C[R.int(n - 3, n - 1)], R.range(3, 5.5) * S);
  }
  for (let i = 0; i < 6; i++) ps.spawn(P.STAR, R.range(-12, 12) * S, R.range(-22, -2) * S, 0, -8, R.range(0.3, 0.6), C[n - 1], 1, R.range(0, 0.25));
  let t = 0;
  return {
    update(dt) { t += dt; ps.update(dt); },
    draw(p) {
      if (t < 0.08) p.circle(0, -9 * S, 7 * S, WHITE);
      ps.draw(p, "back");
      ps.draw(p, "front");
      if (t > 0.05 && t < 0.35) sparkle(p, 9 * S, -18 * S, 3 * Math.sin(((t - 0.05) / 0.3) * Math.PI), C[n - 2], WHITE, 0.3);
    },
  };
}
