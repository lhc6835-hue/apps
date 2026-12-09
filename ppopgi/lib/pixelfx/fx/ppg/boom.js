// 폭발: 1~2프레임 흰 섬광, 불덩이가 솟아 연기로 식고, 불꽃은 튀어 바닥에서 튕기며,
// 파편이 구르고, 바닥에는 납작한 충격파 고리. 크기는 size 옵션.
import { Rng, Particles, Bits, Lights, P, PF, B, sparkle, flare, band, hex, clamp, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Boom", desc: "White flash, a fireball that cools into smoke, bouncing sparks, tumbling debris and a floor shockwave.",
  tags: ["explosions"], size: [200, 150], origin: [100, 120], duration: 2.6, loop: false, fps: 30, bg: "ground",
  options: { palette: PAL.fire, seed: 1, size: 1, debris: ["#1c1c24", "#2c2c38", "#42424f", "#5c5c6b", "#7d7d8c"] },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, S = o.size;
  const ps = new Particles({ rng: R, ground: () => 0 }), bits = new Bits({ ground: () => 0 }), lights = new Lights();
  lights.add(0, -10 * S, 70 * S, C[n - 3], 1.1, 0.7);
  lights.add(0, -8 * S, 26 * S, WHITE, 0.9, 0.18);
  for (let i = 0; i < 40 * S; i++) {
    const a = R.range(Math.PI, TAU), sp = R.range(25, 110) * S;
    ps.spawn(P.FIRE, R.range(-4, 4) * S, R.range(-6, 0) * S, Math.cos(a) * sp, Math.sin(a) * sp * 0.8, R.range(0.45, 1.0), 0, R.range(3, 5.5) * S, R.range(0, 0.1), PF.SMOKES | (S > 1.2 ? PF.BIG : 0));
  }
  for (let i = 0; i < 30 * S; i++) {
    const a = R.range(Math.PI * 1.05, Math.PI * 1.95), sp = R.range(120, 330) * Math.sqrt(S);
    ps.spawn(P.SPARK, 0, -6 * S, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.3, 0.9));
  }
  for (let i = 0; i < 8 * S; i++) {
    const a = R.range(Math.PI * 1.1, Math.PI * 1.9), sp = R.range(90, 200);
    bits.add({ kind: B.CHUNK, x: R.range(-3, 3), y: -4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, va: R.range(-14, 14), s: R.range(1.2, 2.4), ramp: o.debris, bounce: 0.35, life: R.range(1.2, 2.2) });
  }
  for (let i = 0; i < 6; i++) ps.spawn(P.DUST, R.range(-14, 14) * S, -1, R.sign() * R.range(40, 90) * S, R.range(-10, -2), R.range(0.6, 1.0), hex("#6e5a40"), R.range(4, 7) * S);
  let t = 0;
  return {
    update(dt) {
      t += dt;
      ps.update(dt);
      bits.update(dt);
      lights.update(dt);
    },
    drawBack(p) {
      ps.draw(p, "back");
      const u = clamp(t / 0.45);
      if (u < 1) band(p, 0, 0, (14 + 70 * Math.sqrt(u)) * S, 0.22, 3 * S, 1 - u, C, (g) => Math.sin(g) < 0, u < 0.2);
    },
    draw(p) {
      lights.draw(p);
      if (t < 0.06) {
        p.circle(0, -10 * S, 16 * S, WHITE);
        flare(p, 0, -10 * S, 30 * S, 0.8, C);
      } else if (t < 0.14) {
        p.circle(0, -10 * S, 13 * S * (1 - (t - 0.06) / 0.1) + 4, (d) => (d < 0.5 ? WHITE : d < 0.8 ? C[n - 2] : C[n - 3]));
      }
      bits.draw(p);
      ps.draw(p, "front");
      const u = clamp(t / 0.45);
      if (u < 1) band(p, 0, 0, (14 + 70 * Math.sqrt(u)) * S, 0.22, 3 * S, 1 - u, C, (g) => Math.sin(g) >= 0, u < 0.2);
      if (t > 0.1 && t < 0.4) sparkle(p, 6 * S, -20 * S, 4 * Math.sin(((t - 0.1) / 0.3) * Math.PI), C[n - 2], WHITE);
    },
  };
}
