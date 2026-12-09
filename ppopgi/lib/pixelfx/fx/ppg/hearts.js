// 하트 팡팡: 직접 그린 픽셀 하트들이 통통 튀어 오르며 떠오르고 반짝이다 사라진다. 짝꿍 공개용.
import { Rng, hex, mix, clamp, TAU, WHITE, ease } from "../../core/index.js";

export const meta = {
  name: "Heart pop", desc: "Pixel hearts pop out, bob upwards, wink and fade.",
  tags: ["ui", "celebrate"], size: [100, 100], origin: [50, 80], duration: 1.8, loop: false, fps: 30, bg: "night",
  options: { palette: ["#5a0f2a", "#c8204a", "#ff4a7a", "#ffa0c0", "#ffffff"], seed: 1, count: 9 },
};
const HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length;
  const hs = Array.from({ length: o.count }, () => ({ x: R.range(-8, 8), vx: R.range(-40, 40), vy: R.range(-120, -60), y: -6, d: R.range(0, 0.25), s: R.chance(0.3) ? 2 : 1, ph: R.range(0, TAU) }));
  let t = 0;
  return {
    update(dt) { t += dt; for (const h of hs) if (t > h.d) { h.vx -= h.vx * 2 * dt; h.vy -= h.vy * 1.8 * dt; h.vy -= 10 * dt; h.x += h.vx * dt + Math.sin(t * 5 + h.ph) * 10 * dt; h.y += h.vy * dt; } },
    draw(p) {
      for (const h of hs) {
        const age = t - h.d; if (age < 0) continue;
        const a = clamp((1.5 - age) / 0.4), pop = ease.outBack(clamp(age / 0.2));
        const k = h.s * pop;
        for (let r = 0; r < HEART.length; r++) for (let c = 0; c < 7; c++) if (HEART[r][c] === "#") {
          const col = r === 1 && c === 1 ? WHITE : r < 2 && c < 3 ? C[n - 2] : r > 3 || c > 4 ? C[n - 4] : C[n - 3];
          if (k >= 1.5) p.rect(h.x + (c - 3.5) * 2, h.y + (r - 3) * 2, 2, 2, col, a); else p.dot(h.x + (c - 3.5) * Math.max(0.5, k), h.y + (r - 3) * Math.max(0.5, k), col, a);
        }
        p.light(h.x, h.y - 1, C[n - 3], 0.3 * a);
      }
    },
  };
}
