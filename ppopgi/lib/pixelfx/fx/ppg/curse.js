// 벌칙의 저주: 발밑에서 보랏빛 독기가 소용돌이치며 오르고, 직접 그린 해골이 떠올라
// 눈에서 붉은 빛을 내다가 흩어진다.
import { Rng, Particles, Lights, P, band, hex, clamp, TAU, WHITE, PAL, ease } from "../../core/index.js";

export const meta = {
  name: "Doom curse", desc: "Purple miasma spirals up from the feet, a skull rises with glowing red eyes, then breaks up.",
  tags: ["shadow", "penalty"], size: [120, 140], origin: [60, 120], duration: 2.4, loop: false, fps: 30, bg: "night",
  options: { palette: PAL.shadow, seed: 1, eye: "#ff3040" },
};

const BONE = ["#3a2a4a", "#8a7aa8", "#d8d0e8", "#ffffff"].map(hex);
const SKULL = [
  "..#####..",
  ".#######.",
  "#########",
  "#oo###oo#",
  "#oo###oo#",
  "####.####",
  ".#######.",
  "..#.#.#..",
];

export function create(o) {
  const R = new Rng(o.seed), C = o.palette.map(hex), n = C.length, eye = hex(o.eye);
  const ps = new Particles({ rng: R, haze: C[n - 3] }), lights = new Lights();
  let t = 0, acc = 0;
  lights.add(0, -20, 50, C[n - 2], 0.8, 0.8);
  return {
    update(dt) {
      t += dt;
      ps.update(dt);
      lights.update(dt);
      if (t < 1.6) {
        for (acc += dt * 40; acc > 1; acc--) {
          const a = R.range(0, TAU), r = R.range(4, 16);
          ps.spawn(P.VAPOUR, Math.cos(a) * r, Math.sin(a) * r * 0.3 - 1, -Math.sin(a) * 25, R.range(-50, -25), R.range(0.6, 1.1), C[R.int(n - 4, n - 2)], R.range(2.5, 4.5));
          if (R.chance(0.15)) ps.spawn(P.MOTE, Math.cos(a) * r, -2, 0, R.range(-80, -40), R.range(0.3, 0.6), C[n - 1]);
        }
      }
    },
    drawBack(p) {
      const u = clamp(t / 0.4);
      band(p, 0, 0, 6 + 14 * ease.outQuart(u), 0.25, 2, clamp((2 - t) / 0.5), C, () => true, false);
      ps.draw(p, "back");
    },
    draw(p) {
      lights.draw(p);
      ps.draw(p, "front");
      const st = t - 0.35;
      if (st > 0 && st < 1.9) {
        const y = -34 - 22 * ease.outCubic(clamp(st / 0.8)) + Math.sin(st * 6) * 1.5, a = clamp((1.9 - st) / 0.5);
        const brk = clamp((st - 1.4) / 0.5);
        for (let r = 0; r < SKULL.length; r++)
          for (let c = 0; c < SKULL[r].length; c++) {
            const ch = SKULL[r][c];
            if (ch === ".") continue;
            const jx = brk > 0 ? Math.sin(r * 7 + c * 3) * brk * 8 : 0, jy = brk > 0 ? -brk * (4 + ((r * 5 + c) % 6)) : 0;
            const x = c - 4 + jx, yy = y + r - 4 + jy;
            const X = x * 2, Y = y + (yy - y) * 2;
            if (ch === "o") {
              p.rect(X, Y, 2, 2, (r + c) % 2 ? eye : WHITE, a);
              p.light(X, Y, eye, 0.6 * a);
            } else p.rect(X, Y, 2, 2, r < 2 && c < 4 ? BONE[3] : c > 6 || r > 5 ? BONE[1] : BONE[2], a * (st < 0.15 ? st / 0.15 : 1));
          }
        p.glow(-5, y - 1, 9, eye, 0.6 * a);
        p.glow(5, y - 1, 9, eye, 0.6 * a);
      }
    },
  };
}
