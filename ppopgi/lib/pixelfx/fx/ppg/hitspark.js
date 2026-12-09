// 타격 불꽃: 흰 십자 섬광, 방사형으로 튀는 불꽃 줄기, 퍼지는 얇은 고리. 짧고 단단하게.
import { Rng, Particles, Lights, P, sparkle, hex, clamp, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Hit spark", desc: "A white cross flash, radial streak sparks and a thin expanding ring.",
  tags: ["impacts"], size: [80, 80], origin: [40, 40], duration: 0.55, loop: false, fps: 30, bg: "night",
  options: { palette: PAL.volt, seed: 1, size: 1 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, S = o.size;
  const ps = new Particles({ rng: R, sparks: [WHITE, C[n - 2], C[n - 3], C[n - 4]] }), lights = new Lights();
  lights.add(0, 0, 22 * S, C[n - 3], 0.9, 0.25);
  for (let i = 0; i < 12; i++) {
    const a = R.range(0, TAU), sp = R.range(110, 240) * S;
    ps.spawn(P.SPARK, 0, 0, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.12, 0.3));
  }
  let t = 0;
  return {
    update(dt) { t += dt; ps.update(dt); lights.update(dt); },
    draw(p) {
      lights.draw(p);
      if (t < 0.12) {
        const u = t / 0.12, L = (9 - 6 * u) * S;
        for (let d = -L; d <= L; d++) { p.px(d, 0, Math.abs(d) < L * 0.5 ? WHITE : C[n - 2]); p.px(0, d * 0.8, Math.abs(d) < L * 0.5 ? WHITE : C[n - 2]); }
        p.circle(0, 0, 3 * S * (1 - u) + 1, WHITE);
      }
      const r = clamp(t / 0.25);
      if (r < 1) p.ring(0, 0, (4 + 12 * r) * S, 1, C[n - 2], 1 - r);
      ps.draw(p);
    },
  };
}
