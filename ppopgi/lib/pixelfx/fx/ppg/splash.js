// 물보라: 왕관 모양으로 솟는 물방울, 수면 위 동심원 파문, 흰 물거품.
import { Rng, Bits, Particles, P, B, band, hex, clamp, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Splash", desc: "A crown of droplets leaps up and falls back, foam, and ripples spreading on the surface.",
  tags: ["water"], size: [120, 100], origin: [60, 80], duration: 1.6, loop: false, fps: 30, bg: "night",
  options: { palette: PAL.water, seed: 1, size: 1 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, S = o.size;
  const bits = new Bits({ ground: () => 0 }), ps = new Particles({ rng: R });
  for (let i = 0; i < 26 * S; i++) {
    const a = R.range(Math.PI * 1.15, Math.PI * 1.85), sp = R.range(90, 220) * Math.sqrt(S);
    bits.add({ kind: B.DRIP, x: R.range(-4, 4) * S, y: -1, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c: C[R.int(n - 3, n - 1)], g: 0.8, life: 1.2 });
  }
  for (let i = 0; i < 8; i++) ps.spawn(P.VAPOUR, R.range(-6, 6) * S, -2, R.range(-30, 30), R.range(-30, -10), R.range(0.4, 0.7), C[n - 1], R.range(2, 3.5) * S);
  let t = 0;
  return {
    update(dt) { t += dt; bits.update(dt); ps.update(dt); },
    drawBack(p) {
      for (let k = 0; k < 3; k++) {
        const u = clamp((t - k * 0.18) / 1.1);
        if (u > 0 && u < 1) band(p, 0, 0, (6 + 40 * Math.sqrt(u)) * S, 0.25, 1.5, 1 - u, C, () => true, false);
      }
    },
    draw(p) {
      if (t < 0.25) {
        const u = t / 0.25;
        for (let x = -6 * S; x <= 6 * S; x++) {
          const h = (1 - Math.abs(x) / (6 * S)) * 10 * S * Math.sin(u * Math.PI);
          for (let y = 0; y < h; y++) p.dot(x, -y, y > h - 2 ? WHITE : C[n - 2], 1 - u * 0.5);
        }
      }
      ps.draw(p, "back");
      bits.draw(p);
    },
  };
}
