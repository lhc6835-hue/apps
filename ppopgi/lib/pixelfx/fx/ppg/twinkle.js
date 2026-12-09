// 반짝이 (루프): 주인공 주위를 천천히 도는 별 반짝임. 선택된 사람 강조용.
import { cycle, sparkle, hex, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Twinkle aura", desc: "Star glints that wink in and out around a figure.",
  tags: ["ui", "loop"], size: [70, 70], origin: [35, 55], duration: 2, loop: true, fps: 30, bg: "night",
  options: { palette: PAL.gold, seed: 1, r: 16, count: 6 },
};

export function draw(p, t, o) {
  const C = o.palette.map(hex), n = C.length;
  cycle(t, meta.duration, o.count, o.seed, 0.6, (age, L, r) => {
    const a = r.range(0, TAU), d = r.range(0.6, 1.1) * o.r;
    sparkle(p, Math.cos(a) * d, -o.r * 0.9 + Math.sin(a) * d * 0.9, r.int(2, 3) * Math.sin((age / L) * Math.PI), C[n - 2], WHITE, 0.3);
  });
}
