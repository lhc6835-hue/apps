// 어질어질 (루프): 머리 위를 도는 작은 별 세 개. 앞쪽은 밝게, 뒤쪽은 어둡게.
import { hex, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Dizzy stars", desc: "Three little stars circle over a knocked-out head, brighter in front.",
  tags: ["status", "loop"], size: [40, 30], origin: [20, 20], duration: 1, loop: true, fps: 30, bg: "night",
  options: { palette: PAL.volt, seed: 1, r: 7 },
};

export function draw(p, t, o) {
  const C = o.palette.map(hex), n = C.length;
  for (let i = 0; i < 3; i++) {
    const a = (t / meta.duration) * TAU + (i * TAU) / 3, x = Math.cos(a) * o.r, y = Math.sin(a) * o.r * 0.35, front = Math.sin(a) > 0;
    const c = front ? C[n - 2] : C[n - 4];
    p.px(x, y, front ? WHITE : c); p.px(x - 1, y, c); p.px(x + 1, y, c); p.px(x, y - 1, c); p.px(x, y + 1, c);
    if (front) p.light(x, y, C[n - 3], 0.4);
  }
}
