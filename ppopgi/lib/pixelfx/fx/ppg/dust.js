// 착지 먼지: 양옆으로 낮게 퍼지는 흙먼지 덩어리와 작은 돌가루.
import { Rng, Particles, P, hex, PAL } from "../../core/index.js";

export const meta = {
  name: "Land dust", desc: "Low puffs of dust roll out to both sides with a little grit.",
  tags: ["impacts"], size: [90, 50], origin: [45, 40], duration: 0.9, loop: false, fps: 30, bg: "ground",
  options: { palette: PAL.dust, seed: 1, size: 1 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, S = o.size;
  const ps = new Particles({ rng: R, ground: () => 0 });
  for (let i = 0; i < 10; i++) {
    const d = i % 2 ? 1 : -1;
    ps.spawn(P.DUST, d * R.range(2, 6) * S, -1, d * R.range(30, 80) * S, R.range(-14, -3), R.range(0.4, 0.8), C[R.int(n - 3, n - 1)], R.range(2, 4) * S);
  }
  for (let i = 0; i < 6; i++) ps.spawn(P.GRIT, R.range(-4, 4), -2, R.range(-60, 60), R.range(-110, -50), R.range(0.4, 0.7), C[n - 2]);
  let t = 0;
  return { update(dt) { t += dt; ps.update(dt); }, draw(p) { ps.draw(p, "back"); ps.draw(p, "front"); } };
}
