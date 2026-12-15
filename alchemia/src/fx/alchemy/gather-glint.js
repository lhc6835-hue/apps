// ALCHEMIA: the glint that marks something worth picking up on a gathering ground.
import { fit, mix, cycle, clamp, TAU, sparkle } from "../../core/index.js";

export const meta = {
  name: "Gather glint",
  desc: "A marker for something to pick: a four-pointed glint that blooms and shrinks, a soft halo, two motes circling and drifting up.",
  tags: ["alchemy", "pickup", "glint", "ui", "loop"],
  size: [40, 40],
  origin: [20, 20],
  duration: 1.6,
  loop: true,
  fps: 24,
  bg: "dark",
  options: { palette: ["#3a3020", "#8a7a50", "#d8cfa0", "#fffbe8"], seed: 1 },
};
const D = meta.duration;

export function draw(p, t, o) {
  const C = fit(o.palette, 4), ph = t / D, S = o.seed;
  const b = Math.pow(Math.sin(Math.PI * ph), 2);
  p.glow(0, 0, 9, C[2], 0.18 + 0.25 * b);
  sparkle(p, 0, 0, 1 + 4 * b, C[2], C[1], 0.5 * b);
  p.px(0, 0, C[3]);
  if (b > 0.5) { p.px(-1, -1, C[2]); p.px(1, 1, C[2]); p.px(1, -1, C[2]); p.px(-1, 1, C[2]); }
  for (let i = 0; i < 2; i++) {
    const a = ph * TAU + i * Math.PI, r = 7;
    const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.5 - 2;
    p.px(x, y, i ? C[2] : C[3]);
    p.light(x, y, C[2], 0.25);
  }
  cycle(t, D, 3, S, 1.2, (age, L, r) => {
    const u = age / L, x = r.range(-6, 6), y = -u * 12;
    p.dot(x, y, C[2], 1 - u);
  });
}
