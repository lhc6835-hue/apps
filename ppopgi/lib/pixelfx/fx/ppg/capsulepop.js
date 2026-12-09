// 캡슐 개봉: 위·아래 반쪽이 튕겨 나가고, 등급 색 빛기둥과 고리, 반짝이가 터진다.
import { Rng, Particles, Lights, P, sparkle, flare, hex, mix, scale, clamp, TAU, WHITE, ease } from "../../core/index.js";

export const meta = {
  name: "Capsule pop", desc: "A capsule's halves spring apart in a burst of rarity-colored light, a ring and glints.",
  tags: ["pickups", "celebrate"], size: [140, 140], origin: [70, 80], duration: 1.8, loop: false, fps: 30, bg: "night",
  options: { palette: ["#2a1c08", "#9a6c18", "#ffd84a", "#fff09a", "#ffffff"], top: "#ff4a5a", bottom: "#f2f2f2", seed: 1, r: 9 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, r = o.r;
  const top = hex(o.top), bot = hex(o.bottom);
  const ps = new Particles({ rng: R, sparks: [WHITE, C[n - 2], C[n - 3], C[n - 4]] }), lights = new Lights();
  lights.add(0, 0, 60, C[n - 3], 1, 0.9);
  for (let i = 0; i < 24; i++) {
    const a = R.range(0, TAU), sp = R.range(60, 200);
    ps.spawn(P.SPARK, 0, 0, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.3, 0.8));
  }
  for (let i = 0; i < 10; i++) ps.spawn(P.STAR, R.range(-30, 30), R.range(-30, 20), 0, -6, R.range(0.4, 0.9), C[n - 2], 1, R.range(0.1, 0.6));
  const halves = [
    { c: top, y: 0, vy: -170, vx: R.range(-40, 40), a: 0, va: R.range(-9, 9), up: true },
    { c: bot, y: 0, vy: 90, vx: R.range(-40, 40), a: 0, va: R.range(-9, 9), up: false },
  ];
  let t = 0;
  return {
    update(dt) {
      t += dt; ps.update(dt); lights.update(dt);
      for (const h of halves) { h.vy += 600 * dt; h.x = (h.x ?? 0) + h.vx * dt; h.y += h.vy * dt; h.a += h.va * dt; }
    },
    drawBack(p) {
      // 빛기둥
      const k = clamp(1 - t / 1.2);
      if (k > 0) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + t * 0.8, L = 40 + 20 * Math.sin(i * 2.3);
          for (let d = 8; d < L * (0.4 + 0.6 * ease.outCubic(clamp(t / 0.3))); d += 1) p.dot(Math.cos(a) * d, Math.sin(a) * d, d < L * 0.5 ? C[n - 2] : C[n - 3], k * (1 - d / L) * 1.4);
        }
      }
    },
    draw(p) {
      lights.draw(p);
      if (t < 0.1) { p.circle(0, 0, r + 6, WHITE); flare(p, 0, 0, 26, 0.8, C); }
      const u = clamp(t / 0.4);
      if (u < 1) { p.ring(0, 0, r + 30 * ease.outCubic(u), 2, C[n - 2], 1 - u); p.glowRing(0, 0, r + 30 * u, 4, C[n - 3], 0.4 * (1 - u)); }
      for (const h of halves) {
        const a = clamp((1.6 - t) / 0.4), ca = Math.cos(h.a), sa = Math.sin(h.a);
        for (let y = -r; y <= 0; y++)
          for (let x = -r; x <= r; x++) {
            if (x * x + y * y > r * r) continue;
            const ly = h.up ? y : -y, edge = x * x + y * y > (r - 1.2) ** 2;
            const c = edge ? scale(h.c, 0.55) : x < -r * 0.3 && ly < -r * 0.3 ? mix(h.c, WHITE, 0.5) : x > r * 0.4 ? scale(h.c, 0.8) : h.c;
            p.dot((h.x ?? 0) + x * ca - ly * sa, h.y + x * sa + ly * ca, c, a);
          }
      }
      ps.draw(p);
    },
  };
}
