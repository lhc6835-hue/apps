// 타이틀·메뉴 배경: 밤하늘, 쏟아지는 캡슐, 바닥에서 들썩이는 사람들, 출렁이는 로고, 가끔 불꽃놀이.
import { hex, mix, scale, clamp, ease, Rng, TAU, WHITE } from "../engine/core.js";
import { W, H } from "../engine/screen.js";
import { bake, vgrad, stars } from "../engine/bg.js";
import { text } from "../engine/text.js";
import { drawPerson, shadow, makePeople, SHIRTS } from "../engine/people.js";
import { FxLayer } from "../engine/fxlayer.js";

const INK = hex("#0b0a14");
const GOLD = ["#5a3a08", "#a86c10", "#f0b424", "#ffe066", "#fff6c4"].map(hex);
const NAMES = ["하늘", "별이", "도토리", "콩떡", "모찌", "구름", "보리", "젤리", "솜사탕", "호떡", "단추", "토리", "감자", "만두"];

export class TitleScene {
  constructor(screen) {
    this.screen = screen;
    this.t = 0;
    this.R = new Rng(42);
    this.fx = new FxLayer();
    this.people = makePeople(NAMES);
    this.caps = [];
    this.fw = 1.2;
    this.bg = bake((p) => {
      vgrad(p, 0, 0, W, H - 40, ["#0a0818", "#120e2a", "#1c1640", "#2a1e52", "#3a2460", "#4a2a64"]);
      stars(p, 3, 140, 0, 0, W, 150);
      // 멀리 도시 실루엣
      const R = new Rng(9);
      let x = 0;
      while (x < W) {
        const w = R.int(14, 34), h = R.int(18, 60);
        for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) p.px(x + i, H - 40 - j, hex("#1a1236"));
        for (let k = 0; k < (w * h) / 60; k++) if (R.chance(0.5)) p.px(x + R.int(2, w - 3), H - 40 - R.int(4, h - 3), hex(R.chance(0.7) ? "#ffd86a" : "#6ab8ff"));
        x += w + R.int(0, 6);
      }
      vgrad(p, 0, H - 40, W, 40, ["#2a2040", "#221a36", "#1a142a", "#120e1e"]);
      for (let i = 0; i < W; i += 2) p.px(i, H - 40, hex("#4a3a6a"));
    });
  }

  update(dt) {
    this.t += dt;
    const R = this.R;
    if (this.caps.length < 26 && R.chance(dt * 5)) {
      const c = hex(SHIRTS[R.int(0, SHIRTS.length - 1)]);
      this.caps.push({ x: R.range(20, W - 20), y: -10, vx: R.range(-30, 30), vy: R.range(0, 40), a: R.range(0, TAU), va: R.range(-6, 6), c, life: R.range(4, 7) });
    }
    for (let i = this.caps.length - 1; i >= 0; i--) {
      const c = this.caps[i];
      c.vy += 300 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.a += c.va * dt;
      if (c.y > H - 30 && c.vy > 0) {
        c.y = H - 30;
        c.vy *= -0.55;
        c.vx *= 0.8;
        c.va *= 0.7;
      }
      if (c.x < 6 || c.x > W - 6) c.vx *= -1;
      if ((c.life -= dt) <= 0) this.caps.splice(i, 1);
    }
    this.fw -= dt;
    if (this.fw <= 0) {
      this.fw = R.range(1.2, 2.6);
      const pals = [["#0a2a3a", "#1a6a9a", "#3cc8ff", "#a0e8ff", "#e0f8ff", "#ffffff"], ["#3a0a20", "#a0183c", "#ff4a5a", "#ff9a6a", "#ffe0a0", "#ffffff"], ["#2a0a3a", "#6a1a9a", "#c050ff", "#e8a0ff", "#f8e0ff", "#ffffff"], ["#3a2a08", "#9a6a10", "#ffd23c", "#ffe88a", "#fff8e0", "#ffffff"]];
      this.fx.add("firework", { x: R.range(40, W - 40), y: H - 40, height: R.range(120, 190), palette: R.pick(pals), radius: R.range(30, 50), count: 36 });
    }
    this.fx.update(dt);
  }

  draw() {
    const sc = this.screen, p = sc.begin(), t = this.t;
    this.fx.drawBack(sc.world);
    this.fx.drawFront(sc.world);
    // 사람들
    const n = this.people.length;
    for (let i = 0; i < n; i++) {
      const per = this.people[i], x = 20 + (i * (W - 40)) / (n - 1), ph = t * 3 + i * 1.7;
      const jump = Math.max(0, Math.sin(ph)) * 8 * (i % 3 === 0 ? 1 : 0.5);
      shadow(p, x, H - 16, 6);
      drawPerson(p, per, x, H - 16 - jump, { pose: jump > 4 ? "cheer" : "idle", expr: jump > 2 ? "happy" : "normal", flip: i % 2 === 1 });
    }
    // 캡슐
    for (const c of this.caps) capsule(p, c.x, c.y, 5, c.a, c.c);
    // 로고
    const title = "뽑기천국";
    const chars = [...title];
    const sc2 = 5, wTot = chars.length * 13 * sc2;
    let x = W / 2 - wTot / 2 + 4;
    chars.forEach((ch, i) => {
      const bob = Math.sin(t * 3 + i * 0.8) * 3, pop = ease.outBack(clamp((t - i * 0.12) / 0.4));
      const y = 42 + bob - (1 - pop) * 80;
      text(p, ch, x + 6 * sc2, y, (mx, my, m) => GOLD[Math.min(4, Math.max(1, 4 - Math.floor((my / m.h) * 4.5)))], { size: "b", scale: sc2, align: "center", outline: INK, shadow: hex("#2a0a3a"), thick: true });
      x += 13 * sc2;
    });
    text(p, "PIXEL GACHA PARTY", W / 2, 116, hex("#c8c0ff"), { size: 9, align: "center", outline: INK });
    p.glow(W / 2, 70, 120, hex("#ffb020"), 0.12);
    sc.present(this.bg);
  }
}

/** 캡슐 (위 색 + 아래 흰색, 기울기 a) — 여러 게임에서 같이 쓴다 */
export function capsule(p, x, y, r, a, c, bottom = hex("#f2f2f2")) {
  const ca = Math.cos(a), sa = Math.sin(a), hi = mix(c, WHITE, 0.45), sh = scale(c, 0.6), bs = hex("#b8b8c8");
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      const d = i * i + j * j;
      if (d > r * r) continue;
      const u = i * ca + j * sa, v = -i * sa + j * ca;
      const top = v < 0, edge = d > (r - 1) * (r - 1);
      let col = top ? c : bottom;
      if (edge) col = top ? sh : bs;
      else if (Math.abs(v) < 0.6) col = top ? sh : bs;
      else if (i < -r * 0.25 && j < -r * 0.25) col = top ? hi : WHITE;
      p.px(x + i, y + j, col);
    }
}
