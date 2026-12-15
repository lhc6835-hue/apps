// ALCHEMIA: the transmutation circle that turns slowly behind the title.
import { fit, hex, mix, scale, clamp, TAU, star, ngon, cycle } from "../../core/index.js";

export const meta = {
  name: "Title sigil",
  desc: "A brass transmutation circle turning slowly: ticks and glyph dots, the four element signs, a counter-rotating square and triangle, a running light.",
  tags: ["alchemy", "arcane", "circle", "title", "loop"],
  size: [200, 200],
  origin: [100, 100],
  duration: 12,
  loop: true,
  fps: 24,
  bg: "dark",
  options: { palette: ["#1a120c", "#3a2614", "#6a4a22", "#a07a3a", "#d8b060", "#fff0c0"], radius: 80, seed: 2 },
};
const D = meta.duration;

function poly(p, pts, c, a) {
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    p.line(x0, y0, x1, y1, c, a);
  }
}

export function draw(p, t, o) {
  const C = fit(o.palette, 6), R = o.radius, ph = t / D, rot = ph * TAU, S = o.seed;
  const pulse = (ang) => Math.pow(0.5 + 0.5 * Math.cos(ang - rot * 3), 6);
  p.glow(0, 0, R * 1.3, C[2], 0.12);
  // outer double ring with a running light
  for (const [r, c] of [[R, C[3]], [R - 3, C[2]], [R * 0.62, C[3]], [R * 0.58, C[2]]]) {
    const m = Math.ceil(r * TAU * 1.1);
    for (let j = 0; j < m; j++) {
      const a = (j / m) * TAU, x = Math.cos(a) * r, y = Math.sin(a) * r, k = pulse(a);
      p.px(x, y, k > 0.6 ? C[5] : k > 0.25 ? C[4] : c);
      if (k > 0.2) p.light(x, y, C[4], 0.12 * k);
    }
  }
  // ticks and glyph dots between the outer rings, turning one way
  for (let i = 0; i < 48; i++) {
    const a = rot + (i / 48) * TAU, long = i % 4 === 0;
    const r0 = R - 3, r1 = R - (long ? 9 : 6);
    p.line(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1, long ? C[3] : C[2]);
    if (i % 6 === 3) {
      const gx = Math.cos(a) * (R - 13), gy = Math.sin(a) * (R - 13);
      p.circle(gx, gy, 1.6, C[4]);
      p.px(gx, gy, C[1]);
    }
  }
  // the four elements on the middle ring: triangles up/down, with and without bar, turning the other way
  for (let i = 0; i < 4; i++) {
    const a = -rot * 0.5 + (i / 4) * TAU + Math.PI / 4, cx = Math.cos(a) * R * 0.8, cy = Math.sin(a) * R * 0.8, s = 5;
    const up = i % 2 === 0, d = up ? -1 : 1;
    const tri = [[cx, cy + d * s], [cx - s, cy - d * s * 0.7], [cx + s, cy - d * s * 0.7]];
    p.circle(cx, cy, s + 2.5, C[1]);
    poly(p, tri, C[4]);
    if (i >= 2) p.line(cx - s * 0.6, cy, cx + s * 0.6, cy, C[4]);
    p.light(cx, cy, C[4], 0.2 + 0.4 * pulse(a));
  }
  // inscribed square and triangle, counter-rotating
  poly(p, ngon(0, 0, R * 0.58, 4, -rot * 0.5 + Math.PI / 4), C[3]);
  poly(p, ngon(0, 0, R * 0.58, 3, rot * 0.75 - Math.PI / 2), C[4]);
  poly(p, ngon(0, 0, R * 0.29, 3, rot * 0.75 + Math.PI / 2), C[3]);
  // the centre: a small circle with a point, the sign of gold
  for (let j = 0; j < 40; j++) { const a = (j / 40) * TAU; p.px(Math.cos(a) * 8, Math.sin(a) * 8, C[4]); }
  p.circle(0, 0, 1.5, C[5]);
  p.glow(0, 0, 14, C[4], 0.3 + 0.15 * Math.sin(rot * 4));
  // motes rising off the rim
  cycle(t, D, 18, S + 4, (g) => g.range(2, 4), (age, L, r) => {
    const a = r.range(0, TAU), u = age / L, x = Math.cos(a) * R * r.range(0.6, 1) + Math.sin(age * 2) * 2, y = Math.sin(a) * R * 0.9 - u * 26;
    const k = Math.sin(Math.PI * u);
    p.dot(x, y, k > 0.6 ? C[5] : C[4], k);
    p.light(x, y, C[4], 0.3 * k);
  });
}
