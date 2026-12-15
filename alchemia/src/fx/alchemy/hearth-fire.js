// ALCHEMIA: the low fire under the cauldron, between split logs on an iron grate.
import { fit, hex, mix, scale, cycle, tileFbm, loopNoise, clamp, rand, TAU } from "../../core/index.js";

export const meta = {
  name: "Hearth fire",
  desc: "A low fire under a cauldron: crossed logs glowing at the cracks, three licking tongues over coals, drifting embers, a warm pool of light.",
  tags: ["alchemy", "fire", "hearth", "prop", "loop"],
  size: [80, 56],
  origin: [40, 46],
  duration: 2,
  loop: true,
  fps: 24,
  bg: "dark",
  options: { palette: ["#2a0c0a", "#6a1a10", "#b0381a", "#e0702a", "#f6b04a", "#ffe6a0"], wood: ["#140c0a", "#2e1a12", "#4e2e1c", "#73472a"], width: 16, seed: 5 },
};
const D = meta.duration;

function logs(p, Wd, F, W, fl) {
  // two logs crossing low, bark dark, ends glowing
  const L = [[-W - 2, -2, W + 1, -5], [-W + 1, -5, W + 3, -1]];
  for (const [x0, y0, x1, y1] of L) {
    p.beam(x0, y0, x1, y1, 3.2, Wd[1]);
    p.line(x0, y0 - 1.2, x1, y1 - 1.2, Wd[3]);
    p.line(x0 + 1, y0 + 1.2, x1 - 1, y1 + 1.2, Wd[0]);
    for (let i = 1; i < 5; i++) {
      const u = i / 5, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
      if (rand(i, x0 | 0, 3) < 0.55) { p.px(x, y, mix(F[2], F[4], fl)); p.light(x, y, F[3], 0.25 * fl); }
    }
  }
  // coals
  for (let i = -W; i <= W; i += 2) {
    const h = rand(i, 7);
    p.px(i, -1 - (h < 0.4 ? 1 : 0), h < 0.3 ? F[3] : h < 0.7 ? F[2] : F[1]);
  }
}

export function draw(p, t, o) {
  const F = fit(o.palette, 6), Wd = fit(o.wood, 4), W = o.width, S = o.seed, ph = t / D;
  const fl = 0.75 + 0.25 * loopNoise(ph, 1.5, S);
  p.glow(0, -4, W * 3.2, F[3], 0.22 * fl);
  p.glow(0, -6, W * 1.2, F[4], 0.25 * fl);
  // flames: a noise field scrolled upward exactly one tile per loop, shaped by a tapering envelope
  const top = -30;
  p.shade(-W - 2, top, W + 2, -1, (x, y, out) => {
    const v = clamp((-y - 1) / -top), ax = Math.abs(x) / (W + 2);
    // three tongues: tall in the middle, shorter at the sides
    const tongue = Math.max(1 - Math.abs(x) / 5, 0.7 - Math.abs(Math.abs(x) - 9) / 5, 0) ;
    const env = (1 - ax) * 1.1 + tongue * 0.55 - v * 1.35;
    if (env <= -0.2) return;
    const n = tileFbm(x / 6, (y + ph * 32) / 8, 8, 4, S, 3);
    const heat = env + (n - 0.5) * 1.1;
    if (heat < 0.12) return;
    const k = heat > 0.95 ? 5 : heat > 0.72 ? 4 : heat > 0.48 ? 3 : heat > 0.28 ? 2 : 1;
    out.c = F[k];
    if (k >= 3) out.l = F[k], out.k = 0.18;
  });
  logs(p, Wd, F, W, fl);
  // embers
  cycle(t, D, 6, S + 9, (g) => g.range(0.8, 1.6), (age, L, r) => {
    const u = age / L, x = r.range(-W * 0.6, W * 0.6) + Math.sin(age * 5 + r.range(0, TAU)) * 3, y = -6 - u * 26;
    const c = u < 0.4 ? F[5] : u < 0.75 ? F[4] : F[2];
    p.px(x, y, c);
    p.light(x, y, F[4], 0.35 * (1 - u));
  });
}
