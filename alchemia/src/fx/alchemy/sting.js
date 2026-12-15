// ALCHEMIA: something on the gathering ground bites back: a sting, a burn, a gust of miasma.
import { Rng, fit, hex, mix, clamp, ease, TAU, cycle } from "../../core/index.js";

export const meta = {
  name: "Sting",
  desc: "A hurt on the gathering ground: a hard red blink, jagged pain lines snapping outward, a swelling welt-coloured ring and a few sharp flecks that fall away.",
  tags: ["alchemy", "hurt", "status", "impact", "one-shot"],
  size: [72, 76],
  origin: [36, 34],
  duration: 0.7,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#3a0a10", "#7a1a20", "#c03a2a", "#f08050", "#ffe0c0"], seed: 1 },
};
const D = meta.duration;

export function draw(p, t, o) {
  const C = fit(o.palette, 5), R = new Rng(o.seed);
  if (t >= D - 0.02) return;
  if (t < 0.06) { p.circle(0, 0, 5, C[4]); p.glow(0, 0, 18, C[3], 0.7); }
  const u = clamp(t / 0.35), fade = 1 - clamp((t - 0.3) / 0.38);
  // jagged pain lines
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + R.range(-0.3, 0.3), L0 = 4 + 10 * ease.outQuart(u), L1 = L0 + 6 * (1 - u) + 2;
    const mx = Math.cos(a + 0.25) * (L0 + L1) / 2, my = Math.sin(a + 0.25) * (L0 + L1) / 2;
    const c = u < 0.3 ? C[4] : C[3];
    p.line(Math.cos(a) * L0, Math.sin(a) * L0, mx, my, c, fade);
    p.line(mx, my, Math.cos(a) * L1, Math.sin(a) * L1, c, fade);
  }
  // swelling ring
  const r = 3 + 9 * ease.outCubic(u), n = Math.ceil(r * 6);
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; p.dot(Math.cos(a) * r, Math.sin(a) * r, C[2], fade * 0.9); }
  p.glow(0, 0, 14, C[2], 0.3 * fade);
  // flecks
  for (let i = 0; i < 6; i++) {
    const a = R.range(0, TAU), sp = R.range(18, 34), x = Math.cos(a) * sp * t * 1.6, y = Math.sin(a) * sp * t * 1.6 + 40 * t * t;
    p.dot(x, y, C[3], fade);
  }
}
