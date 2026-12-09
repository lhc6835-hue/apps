// 불꽃놀이: 꼬리를 끌며 올라가는 로켓, 정점에서 흰 섬광과 함께 둥글게 퍼지는 별똥, 반짝이며 떨어지는 잔불.
import { Rng, Particles, Lights, P, sparkle, flare, hex, mix, scale, clamp, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Firework", desc: "A rocket climbs, bursts into a sphere of colored stars that crackle and fall.",
  tags: ["ui", "celebrate"], size: [220, 200], origin: [110, 190], duration: 3.2, loop: false, fps: 30, bg: "night",
  options: { palette: ["#3a0a20", "#a0183c", "#ff4a5a", "#ff9a6a", "#ffe0a0", "#ffffff"], seed: 1, height: 120, count: 46, radius: 60, rise: 0.55 },
};

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length;
  const ps = new Particles({ rng: R, sparks: [C[n - 1], C[n - 2], C[n - 3], C[n - 4]] });
  const lights = new Lights();
  const H = o.height, stars = [];
  let t = 0, burst = false;
  const drift = R.range(-12, 12);
  return {
    update(dt) {
      t += dt;
      ps.update(dt);
      lights.update(dt);
      if (t < o.rise) {
        const u = t / o.rise, y = -H * (1 - (1 - u) * (1 - u)), x = drift * u;
        if (R.chance(0.7)) ps.spawn(P.SPARK, x + R.range(-0.5, 0.5), y, R.range(-12, 12), R.range(20, 60), R.range(0.15, 0.35), C[n - 2]);
      } else if (!burst) {
        burst = true;
        const bx = drift, by = -H;
        lights.add(bx, by, o.radius * 1.4, C[n - 3], 1, 0.6);
        lights.add(bx, by, o.radius * 0.6, WHITE, 0.8, 0.2);
        for (let i = 0; i < o.count; i++) {
          const a = (i / o.count) * TAU + R.range(-0.08, 0.08), sp = o.radius * R.range(2.1, 2.6) * (R.chance(0.2) ? 0.6 : 1);
          stars.push({ x: bx, y: by, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.92, life: R.range(1.3, 2.1), age: 0, ph: R.range(0, TAU), tw: R.chance(0.5), trail: [] });
        }
        for (let i = 0; i < 18; i++) {
          const a = R.range(0, TAU), sp = R.range(40, 120);
          ps.spawn(P.SPARK, bx, by, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.5), WHITE);
        }
      }
      for (const s of stars) {
        s.age += dt;
        s.vx -= s.vx * 2.6 * dt;
        s.vy -= s.vy * 2.6 * dt;
        s.vy += 70 * dt;
        s.trail.push([s.x, s.y]);
        if (s.trail.length > 6) s.trail.shift();
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.age > s.life * 0.55 && s.tw && R.chance(dt * 6)) ps.spawn(P.STAR, s.x, s.y, 0, 10, 0.25, C[n - 2]);
      }
    },
    draw(p) {
      if (t < o.rise) {
        const u = t / o.rise, y = -H * (1 - (1 - u) * (1 - u)), x = drift * u;
        p.px(x, y, WHITE);
        p.px(x, y + 1, C[n - 2]);
        p.glow(x, y, 8, C[n - 2], 0.5);
      }
      const tb = t - o.rise;
      if (burst && tb < 0.1) {
        p.circle(drift, -H, 6 + tb * 60, (d) => (d < 0.5 ? WHITE : C[n - 2]), 1 - tb / 0.1);
        flare(p, drift, -H, 14 * (1 - tb / 0.1), 0.6, C);
      }
      lights.draw(p);
      for (const s of stars) {
        const u = s.age / s.life;
        if (u >= 1) continue;
        const a = clamp((1 - u) / 0.35);
        for (let i = 0; i < s.trail.length; i++) {
          const k = i / s.trail.length;
          p.dot(s.trail[i][0], s.trail[i][1], k > 0.6 ? C[n - 3] : C[n - 4], a * k * 0.9);
        }
        const blink = s.tw && u > 0.5 ? Math.sin(s.age * 40 + s.ph) > 0 : true;
        if (blink) {
          p.dot(s.x, s.y, u < 0.3 ? WHITE : C[n - 2], a);
          p.light(s.x, s.y, C[n - 3], 0.5 * a);
        }
      }
      ps.draw(p);
    },
  };
}
