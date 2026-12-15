// ALCHEMIA: the alembic's spout dripping its distillate into a phial.
import { fit, hex, mix, clamp, ease, TAU, cycle } from "../../core/index.js";

export const meta = {
  name: "Distill drip",
  desc: "At the alembic's spout a bead of distillate gathers, swells, stretches and lets go; it falls into the phial below with a small crown and rings; the spout's lip keeps a glint.",
  tags: ["alchemy", "liquid", "drip", "loop"],
  size: [32, 48],
  origin: [16, 12],
  duration: 1.2,
  loop: true,
  fps: 24,
  bg: "dark",
  options: { palette: ["#1a2a3a", "#2f5a7a", "#5a9ac0", "#a8dcf0", "#f0fcff"], fall: 22, seed: 1 },
};
const D = meta.duration;

export function draw(p, t, o) {
  const C = fit(o.palette, 5), F = o.fall, u = t / D;
  // the bead: swells on the lip until 0.55, stretches, lets go
  if (u < 0.62) {
    const g = ease.inQuad(clamp(u / 0.55)), r = 0.6 + 1.3 * g, st = u > 0.55 ? (u - 0.55) / 0.07 * 2 : 0;
    p.circle(0, r + st * 0.5, r + 0.3, C[1]);
    p.circle(0, r + st * 0.5, r, C[2]);
    p.px(-0.6, r * 0.6, C[4]);
    p.light(0, r, C[3], 0.25 * g);
  } else if (u < 0.82) {
    const v = (u - 0.62) / 0.2, y = 2 + F * ease.inQuad(v);
    p.line(0, y - 2.5 * v - 1, 0, y, C[2]);
    p.px(0, y, C[4]);
    p.light(0, y, C[3], 0.3);
  } else {
    const v = (u - 0.82) / 0.18;
    // crown and rings on the surface
    const rx = 1.5 + v * 5, n = Math.ceil(rx * 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      p.dot(Math.cos(a) * rx, F + Math.sin(a) * rx * 0.3, Math.sin(a) > 0 ? C[3] : C[2], 1 - v);
    }
    for (const s of [-1, 1]) p.px(s * (1 + v * 2), F - Math.sin(Math.PI * v) * 4, C[4]);
    p.light(0, F + 1, C[3], 0.4 * (1 - v));
  }
  // the lip glint
  p.px(1, -1, C[3]);
}
