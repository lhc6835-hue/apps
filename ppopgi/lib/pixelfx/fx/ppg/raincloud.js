// 먹구름 (루프): 머리 위 작은 먹구름이 몽글몽글 흔들리며 비를 뿌리고, 가끔 안쪽에서 번쩍.
import { cycle, hex, clamp, TAU, WHITE, PAL } from "../../core/index.js";

export const meta = {
  name: "Gloom cloud", desc: "A small dark cloud wobbles over a head, drizzling, with an occasional flicker inside.",
  tags: ["weather", "penalty", "loop"], size: [60, 70], origin: [30, 60], duration: 2, loop: true, fps: 30, bg: "night",
  options: { palette: ["#151320", "#262236", "#3a3450", "#555070", "#7a7498"], rain: "#7cb8ff", seed: 1, height: 44 },
};

export function draw(p, t, o) {
  const C = o.palette.map(hex), n = C.length, rain = hex(o.rain), H = o.height, ph = (t / meta.duration) * TAU;
  // 비
  cycle(t, meta.duration, 14, o.seed, 0.35, (age, L, r) => {
    const x = r.range(-9, 9), y = -H + 4 + (age / L) * (H - 6);
    p.dot(x, y, rain, 0.9);
    p.dot(x, y - 1, rain, 0.5);
    if (age / L > 0.92) { p.px(x - 1, -1, rain); p.px(x + 1, -1, rain); }
  });
  // 구름 덩어리
  const puffs = [[-7, 0, 5], [0, -3, 6.5], [7, 0, 5], [-2, 2, 5], [4, 2, 5]];
  for (const [dx, dy, r] of puffs) {
    const yy = -H + dy + Math.sin(ph + dx) * 0.8;
    p.circle(dx, yy, r + 1, C[0]);
  }
  for (const [dx, dy, r] of puffs) {
    const yy = -H + dy + Math.sin(ph + dx) * 0.8;
    p.circle(dx, yy, r, (d, a) => (Math.sin(a) < -0.3 && d > 0.45 ? C[n - 2] : Math.sin(a) > 0.4 && d > 0.5 ? C[1] : C[2]));
  }
  const fl = (Math.floor(t * 30) % 60);
  if (fl === 20 || fl === 23) { p.glow(0, -H, 16, hex("#c8d8ff"), 0.6); p.line(-1, -H + 4, 1, -H + 8, WHITE); }
}
