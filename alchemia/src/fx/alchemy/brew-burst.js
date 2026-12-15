// ALCHEMIA: a brew comes right. The cauldron throws up a column of its colour, sparks and a ring of light.
import { Particles, Lights, P, PF, Rng, fit, hex, mix, scale, clamp, ease, TAU, WHITE, sparkle } from "../../core/index.js";

export const meta = {
  name: "Brew burst",
  desc: "A brew comes right: the surface flashes, a column of its colour leaps and falls back in drops, a ring of light runs over the rim, sparks and lit vapour rise.",
  tags: ["alchemy", "liquid", "success", "burst", "one-shot"],
  size: [124, 116],
  origin: [62, 84],
  duration: 2.2,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#2a1030", "#5a2a6a", "#9a4aa8", "#d088d0", "#f4c8ec", "#fff6fc"], width: 18, seed: 4 },
};

export function create(o) {
  const C = fit(o.palette, 6), W = o.width, R = new Rng(o.seed);
  const ps = new Particles({ rng: R, ground: () => 2, sparks: [C[5], C[4], C[3], C[2]], haze: C[3] });
  const lights = new Lights();
  lights.add(0, -6, W * 3, C[3], 0.9, 0.9);
  lights.add(0, -2, W * 1.2, WHITE, 0.8, 0.12);
  const drops = [];
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + R.range(-0.45, 0.45), sp = R.range(70, 170);
    drops.push({ x: R.range(-W * 0.4, W * 0.4), y: -1, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp, r: R.range(0.8, 2.2), c: R.int(2, 4), done: false });
  }
  for (let i = 0; i < 24; i++) {
    const a = -Math.PI / 2 + R.range(-1.1, 1.1), sp = R.range(80, 220);
    ps.spawn(P.SPARK, R.range(-W * 0.5, W * 0.5), -2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.25, 0.7));
  }
  for (let i = 0; i < 5; i++) ps.spawn(P.STAR, R.range(-W, W), -R.range(10, 40), R.range(-8, 8), -R.range(8, 22), R.range(0.8, 1.6), C[5], R.range(1, 2.5), R.range(0.15, 0.6));
  for (let i = 0; i < 8; i++) ps.spawn(P.VAPOUR, R.range(-W * 0.6, W * 0.6), -4, R.range(-10, 10), -R.range(18, 40), R.range(1.0, 1.7), C[3], R.range(4, 7), R.range(0.1, 0.4));
  let t = 0;
  return {
    update(dt) {
      t += dt;
      ps.update(dt); lights.update(dt);
      for (const d of drops) {
        if (d.done) continue;
        d.vy += 420 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.y > 0 && d.vy > 0) d.done = true;
      }
    },
    draw(p) {
      // surface flash and the flat ring running out over the rim
      if (t < 0.07) { p.ellipse(0, 0, W * 0.8, W * 0.2, C[5]); p.glow(0, -4, W * 1.2, C[5], 0.35); }
      const u = clamp(t / 0.55);
      if (u < 1) {
        const rx = W * (0.4 + 1.6 * ease.outCubic(u)), ry = rx * 0.24, n = Math.ceil(rx * 5);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
          p.dot(x, y, u < 0.4 ? C[5] : C[4], 1 - u);
          if (i % 3 === 0) p.light(x, y, C[4], 0.3 * (1 - u));
        }
      }
      // the column: a tapering body of liquid that rises and collapses
      const h = 40 * ease.outQuad(clamp(t / 0.22)) * (1 - ease.inQuad(clamp((t - 0.22) / 0.4)));
      if (h > 1) {
        p.shade(-W * 0.5, -h - 3, W * 0.5, 0, (x, y, out) => {
          const v = -y / h, half = (1 - v * 0.7) * W * 0.4 + Math.sin(y * 0.7 + t * 30) * 0.8;
          if (Math.abs(x) > half || v > 1) return;
          out.c = Math.abs(x) > half - 1 ? C[2] : x < -half * 0.3 ? C[4] : v > 0.8 ? C[5] : C[3];
          out.l = C[3]; out.k = 0.15;
        });
        sparkle(p, 0, -h - 2, 3, C[5], C[4], 0.5);
      }
      for (const d of drops) {
        if (d.done) continue;
        p.circle(d.x, d.y, d.r, C[d.c]);
        p.px(d.x - d.r * 0.4, d.y - d.r * 0.4, C[5]);
        p.light(d.x, d.y, C[3], 0.2);
      }
      ps.draw(p); lights.draw(p);
    },
  };
}
