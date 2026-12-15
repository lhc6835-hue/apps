// ALCHEMIA: a recipe found for the first time. Light opens behind the new item.
import { fit, hex, mix, clamp, ease, TAU, cycle, rand, sparkle } from "../../core/index.js";

export const meta = {
  name: "Discovery rays",
  desc: "A first discovery: a white blink, pale rays fan open and turn behind the item, a thin ring runs out, motes spiral in, a warm afterglow.",
  tags: ["alchemy", "discovery", "light", "reward", "one-shot"],
  size: [160, 160],
  origin: [80, 80],
  duration: 2.6,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#3a2a10", "#7a5a20", "#c89a3a", "#f0d080", "#fff6dc"], seed: 3 },
};
const D = meta.duration;

export function draw(p, t, o) {
  const C = fit(o.palette, 5), S = o.seed;
  const open = ease.outCubic(clamp(t / 0.5)), fade = 1 - ease.inQuad(clamp((t - 1.6) / (D - 1.65)));
  if (fade <= 0) return;
  if (t < 0.07) { p.circle(0, 0, 10, C[4]); p.glow(0, 0, 40, C[4], 0.8); }
  p.glow(0, 0, 46 * open, C[3], 0.35 * fade);
  // rays: 12 wedges of alternating length, turning slowly
  const rot = t * 0.35;
  for (let i = 0; i < 12; i++) {
    const a = rot + (i / 12) * TAU, L = (i % 2 ? 44 : 66) * open * (0.9 + 0.1 * Math.sin(t * 3 + i));
    for (let d = 10; d < L; d += 1) {
      const u = d / L, w = (1 - u) * (i % 2 ? 2 : 3.2);
      for (let s = -w; s <= w; s += 1) {
        const x = Math.cos(a) * d - Math.sin(a) * s, y = Math.sin(a) * d + Math.cos(a) * s;
        p.light(x, y, u < 0.3 ? C[3] : C[2], (1 - u) * (1 - Math.abs(s) / (w + 1)) * 0.55 * fade);
      }
      if (u < 0.5) p.px(Math.cos(a) * d, Math.sin(a) * d, C[3]);
    }
  }
  // the running ring
  const ru = clamp(t / 0.8);
  if (ru < 1) {
    const r = 12 + 60 * ease.outQuad(ru), n = Math.ceil(r * 6);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; p.dot(Math.cos(a) * r, Math.sin(a) * r, C[4], 1 - ru); }
  }
  // motes spiralling inward
  cycle(t, D, 22, S, 1.1, (age, L, r) => {
    const u = age / L, a0 = r.range(0, TAU), rr = (1 - ease.inQuad(u)) * r.range(40, 70), a = a0 + u * 2.5;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    p.px(x, y, u > 0.7 ? C[4] : C[3]);
    p.light(x, y, C[3], 0.3 * fade);
  });
  if (t > 0.3) sparkle(p, 0, 0, 3 + 2 * Math.sin(t * 6), C[4], C[3], 0.5 * fade);
}
