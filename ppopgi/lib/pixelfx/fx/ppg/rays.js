// 후광 빛줄기 (루프): 천천히 도는 햇살 쐐기와 은은한 빛. 당첨자 뒤에 깐다.
import { hex, clamp, TAU, PAL } from "../../core/index.js";

export const meta = {
  name: "Jackpot rays", desc: "Slowly turning sunburst wedges and a soft pool of light behind a winner.",
  tags: ["ui", "celebrate", "loop"], size: [240, 240], origin: [120, 120], duration: 4, loop: true, fps: 30, bg: "night",
  options: { palette: PAL.gold, seed: 1, radius: 110, count: 14, k: 1 },
};

export function draw(p, t, o) {
  const G = o.palette.map(hex), n = G.length, N = o.count, rot = (t / meta.duration) * (TAU / N) * 2, Rr = o.radius;
  p.shade(-Rr, -Rr, Rr, Rr, (x, y, out) => {
    const d = Math.hypot(x, y);
    if (d > Rr || d < 6) return;
    let a = Math.atan2(y, x) - rot;
    a = ((a % TAU) + TAU) % TAU;
    const w = (a * N) / TAU, f = w - Math.floor(w);
    if (f > 0.5) return;
    const u = d / Rr, edge = f < 0.06 || f > 0.44;
    const c = edge ? G[n - 2] : u < 0.35 ? G[n - 2] : u < 0.7 ? G[n - 3] : G[n - 4];
    p.blend(x, y, c, clamp((1 - u) * 1.4) * (edge ? 0.55 : 0.38) * o.k);
    out.l = c;
    out.k = 0.025 * (1 - u) * o.k;
  });
  p.glow(0, 0, Rr * 0.7, G[n - 3], 0.16 * o.k);
}
