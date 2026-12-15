// ALCHEMIA: the liquid surface of a cauldron on the boil. Drawn over the game's own cauldron sprite.
import { fit, hex, mix, scale, cycle, loopNoise, clamp, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Cauldron simmer",
  desc: "A brew on the boil: a heaving lit surface, bubbles that swell, wobble and pop with a ring and droplets, faint lit steam curling up.",
  tags: ["alchemy", "liquid", "boil", "steam", "loop"],
  size: [72, 72],
  origin: [36, 52],
  duration: 3,
  loop: true,
  fps: 24,
  bg: "dark",
  options: { palette: ["#14241c", "#1f4a33", "#2f7a48", "#55b061", "#a6e08a", "#eaffd0"], steam: "#e8e2d8", width: 18, heat: 1, seed: 3 },
};
const D = meta.duration;

export function draw(p, t, o) {
  const C = fit(o.palette, 6), W = o.width, ST = hex(o.steam), ph = t / D, S = o.seed, H = o.heat;
  // the surface: an ellipse, darker to the back, a lit band near the front lip, slow heave
  const ry = Math.max(2.5, W * 0.22);
  p.shade(-W - 1, -ry - 2, W + 1, ry + 1, (x, y, out) => {
    const nx = x / W, ny = y / ry, d = nx * nx + ny * ny;
    if (d > 1) return;
    const swell = loopNoise(ph, 1.2, S + Math.floor(x / 4)) * 0.5 + 0.5;
    const band = ny + 0.25 * Math.sin(ph * TAU * 2 + x * 0.35);
    let k = band < -0.45 ? 1 : band < 0.1 ? 2 : band < 0.6 ? 3 : 2;
    if (d > 0.82) k = ny < 0 ? 0 : 1;
    if (k === 3 && swell > 0.72) k = 4;
    out.c = C[k];
  });
  p.glow(0, 0, W * 1.6, C[3], 0.18 * H);
  // bubbles: swell, wobble, pop into a ring and a spit of droplets
  cycle(t, D, Math.round(9 * H), S + 11, (g) => g.range(0.5, 1.1), (age, L, r) => {
    const bx = r.range(-W * 0.7, W * 0.7), by = r.range(-ry * 0.45, ry * 0.4), big = r.range(1.6, 3.4) * (0.8 + 0.2 * H);
    const u = age / L;
    if (u < 0.78) {
      const rr = big * Math.min(1, u / 0.6) * (1 + 0.1 * Math.sin(age * 40));
      p.circle(bx, by - rr * 0.5, rr + 0.7, C[0]);
      p.circle(bx, by - rr * 0.5, rr, C[2]);
      p.circle(bx - rr * 0.2, by - rr * 0.7, rr * 0.55, C[3]);
      p.px(bx - rr * 0.45, by - rr * 1.05, C[5]);
      p.light(bx, by - rr, C[4], 0.25);
    } else {
      const v = (u - 0.78) / 0.22, rr = big + v * 2.5;
      if (v < 0.6) { const n = Math.ceil(rr * 6); for (let i = 0; i < n; i++) { const q = (i / n) * TAU; p.px(bx + Math.cos(q) * rr, by + Math.sin(q) * rr * 0.4, C[4]); } }
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i - 1) * 0.7 + r.range(-0.2, 0.2), sp = r.range(4, 8);
        const dx = Math.cos(a) * sp * v, dy = Math.sin(a) * sp * v + 14 * v * v;
        p.px(bx + dx, by + dy - 1, v < 0.5 ? C[5] : C[4]);
      }
      p.light(bx, by, C[5], 0.5 * (1 - v));
    }
  });
  // steam: thin wisps that rise, curl and thin out
  cycle(t, D, Math.round(7 * H), S + 23, (g) => g.range(1.4, 2.4), (age, L, r) => {
    const u = age / L, x0 = r.range(-W * 0.7, W * 0.7), rise = 34 * u + 4;
    const x = x0 + Math.sin(u * 5 + r.range(0, TAU)) * (2 + u * 5) + u * 4;
    const a = Math.sin(Math.PI * clamp(u * 1.3)) * 0.16 * (1 - u * 0.6);
    p.glow(x, -rise, 4 + u * 7, mix(ST, C[4], 0.25), a * 1.5);
  });
}
