// 낙뢰: 하늘에서 지그재그 번개가 꽂혀 몇 프레임 번쩍이고, 가지가 갈라지며, 바닥엔 그을음과 불꽃.
import { Rng, Particles, Lights, P, bolt, forks, sparkle, band, hex, clamp, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Lightning strike", desc: "A jagged bolt slams down, flickers for a few frames with forks, scorches the floor and throws sparks.",
  tags: ["lightning", "penalty"], size: [120, 240], origin: [60, 220], duration: 1.3, loop: false, fps: 30, bg: "night",
  options: { palette: PAL.electric, seed: 1, height: 200 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length;
  const ps = new Particles({ rng: R, ground: () => 0, sparks: [WHITE, C[n - 2], C[n - 3], C[n - 4]] }), lights = new Lights();
  const paths = [0, 1, 2].map((k) => {
    const r = new Rng(o.seed * 13 + k);
    const path = bolt(r, R.range(-20, 20), -o.height, 0, 0, { jag: 0.18, depth: 6 });
    return { path, fk: forks(r, path, { count: 3, len: 26, jag: 0.35 }) };
  });
  lights.add(0, -o.height / 2, o.height * 0.8, C[n - 3], 1, 0.35);
  lights.add(0, 0, 40, C[n - 2], 1, 0.6);
  for (let i = 0; i < 26; i++) {
    const a = R.range(Math.PI * 1.05, Math.PI * 1.95), sp = R.range(80, 260);
    ps.spawn(P.SPARK, 0, -1, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.7));
  }
  for (let i = 0; i < 6; i++) ps.spawn(P.SMOKE, R.range(-6, 6), -2, R.range(-15, 15), R.range(-20, -8), R.range(0.6, 1.1), 0, R.range(2.5, 4));
  let t = 0;
  return {
    update(dt) { t += dt; ps.update(dt); lights.update(dt); },
    drawBack(p) {
      const k = clamp((1.3 - t) / 0.8);
      p.ellipse(0, 0, 12, 3, hex("#141018"), k);
      p.ellipse(0, 0, 6, 1.5, C[2], k * (t < 0.4 ? 1 : 0.5));
      ps.draw(p, "back");
    },
    draw(p) {
      lights.draw(p);
      const fr = Math.floor(t * 30);
      if (t < 0.3 && fr !== 3 && fr !== 6) {
        const { path, fk } = paths[fr % 3 === 2 ? 1 : 0];
        const thick = t < 0.1;
        for (const f of fk) p.polyline(f, C[n - 3]);
        for (let i = 1; i < path.length; i++) {
          const [x0, y0] = path[i - 1], [x1, y1] = path[i];
          if (thick) { p.line(x0 - 1, y0, x1 - 1, y1, C[n - 2]); p.line(x0 + 1, y0, x1 + 1, y1, C[n - 3]); }
          p.line(x0, y0, x1, y1, WHITE);
          p.glowLine(x0, y0, x1, y1, thick ? 10 : 6, C[n - 3], 0.25);
        }
      }
      if (t < 0.08) { p.circle(0, -3, 8, WHITE); sparkle(p, 0, -3, 10, C[n - 2], WHITE, 0.8); }
      const u = clamp(t / 0.35);
      if (u < 1) band(p, 0, 0, 6 + 30 * Math.sqrt(u), 0.25, 2, 1 - u, C, () => true, u < 0.3);
      ps.draw(p, "front");
    },
  };
}
