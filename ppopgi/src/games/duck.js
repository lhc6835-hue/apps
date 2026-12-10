// 오리 경주: 고무 오리들이 강물 따라 둥실둥실. 가운데 물살이 빠르고, 소용돌이에 걸리면 빙글빙글,
// 바위에 부딪히면 통! 튕겨 나간다. 결승 그물에 먼저 걸린 순서대로 순위.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, shuffle, reveal } from "./common.js";
import { bake, vgrad, bayer, panel } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const START = 70, FIN = 1700, WIDE = 1960, TOPB = 96, BOTB = 250;
const MID = (TOPB + BOTB) / 2, HALF = (BOTB - TOPB) / 2;

function duck(p, x, y, col, o = {}) {
  const c = hex(col), dk = mix(c, INK, 0.35), lt = mix(c, WHITE, 0.45);
  const f = o.flip ? -1 : 1, bob = o.bob ?? 0;
  y = Math.round(y + bob);
  x = Math.round(x);
  p.ellipse(x, y + 3, 8, 2, hex("#2a6aa8"), 0.5);
  // 몸통
  p.ellipse(x, y, 7, 4, c);
  p.rect(x - 6 * f - (f < 0 ? 2 : 0), y - 3, 3, 2, c);
  p.ellipse(x - 1, y + 1, 5, 2, dk);
  p.ellipse(x - 1 * f, y - 2, 4, 1, lt);
  // 머리
  p.circle(x + 4 * f, y - 5, 3, c);
  p.px(x + 4 * f, y - 7, lt);
  p.px(x + 5 * f, y - 6, INK);
  p.rect(x + (f > 0 ? 7 : -9), y - 5, 3, 2, hex("#ff8a2a"));
}

export default {
  id: "duck",
  name: "오리 경주",
  desc: "강물 따라 둥실둥실! 소용돌이 조심 고무 오리 레이스",
  kind: "sequence",
  cats: ["win", "penalty", "order", "seat", "team", "pair", "item"],
  hot: false,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#2a7ac8"));
    for (let x = 0; x < 24; x += 4) p.rect(x, 18 + (x % 8 ? 1 : 0), 3, 1, hex("#8ac8ff"));
    duck(p, 12, 14, "#ffd84a");
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const rocks = [], whirls = [], rapids = [];
    for (let x = 260; x < FIN - 100; x += R.range(110, 180)) rocks.push([x, R.range(TOPB + 18, BOTB - 18), R.range(7, 12)]);
    for (let x = 400; x < FIN - 150; x += R.range(260, 380)) whirls.push({ x, y: R.range(TOPB + 30, BOTB - 30), r: R.range(20, 28), a: 0 });
    for (let x = 340; x < FIN - 120; x += R.range(300, 420)) rapids.push([x, R.range(TOPB + 26, BOTB - 26), 60]);
    const order = shuffle(ctx.people, R);
    const ducks = order.map((per, i) => ({
      person: per,
      x: START - R.range(0, 30),
      y: TOPB + 14 + ((i + 0.5) / n) * (HALF * 2 - 28),
      vx: 0,
      vy: 0,
      t: R.range(0, 10),
      spin: 0,
      trap: null,
      done: false,
      luck: R.range(0.9, 1.1),
    }));
    let go = false, finished = [], view = { x: 0, y: 0 }, flowT = 0, count = -1;
    // 물살 세기 (가운데가 빠름 + 시간에 따라 흔들림)
    const flow = (x, y, t) => {
      const u = (y - MID) / HALF;
      return 48 + 34 * (1 - u * u) + Math.sin(x * 0.01 + t * 0.7 + y * 0.05) * 10;
    };
    const tall = bake((p) => {
      vgrad(p, 0, 0, WIDE, 60, ["#6ab8ff", "#8ac8ff", "#aad8ff"]);
      // 숲
      const RR = new Rng(9);
      for (let x = 0; x < WIDE; x++) {
        const h = 40 + Math.sin(x * 0.07) * 4 + Math.sin(x * 0.23) * 3;
        for (let y = Math.floor(h); y < TOPB - 6; y++) p.px(x, y, (x * 3 + y) % 11 === 0 ? hex("#2a6a3a") : hex("#3a8a4a"));
      }
      for (let i = 0; i < 120; i++) {
        const x = RR.range(0, WIDE), y = RR.range(36, 70), r = RR.range(6, 12);
        p.circle(x, y, r, hex(RR.chance(0.5) ? "#2e7a3e" : "#3f9a4e"));
      }
      // 강둑
      p.rect(0, TOPB - 8, WIDE, 8, hex("#b89458"));
      p.rect(0, BOTB, WIDE, 270 - BOTB, hex("#b89458"));
      for (let x = 0; x < WIDE; x++) for (let y = BOTB + 6; y < 270; y++) if (bayer(x, y) < 0.15) p.px(x, y, hex("#a07c44"));
      // 물
      for (let y = TOPB; y < BOTB; y++) {
        const u = Math.abs((y - MID) / HALF);
        for (let x = 0; x < WIDE; x++) p.px(x, y, u > 0.85 ? hex("#3a8ad8") : (u < 0.35 && bayer(x, y) < 0.2) ? hex("#4aa0ea") : hex("#2a7ac8"));
      }
      // 거리
      for (let d = 300; d < FIN; d += 300) text(p, `${Math.round(((d - START) / (FIN - START)) * 100)}%`, d, BOTB + 6, hex("#5a3a20"), { size: 7, align: "center" });
      // 결승 그물
      p.rect(FIN - 2, TOPB - 30, 3, BOTB - TOPB + 34, hex("#d0d0e0"));
      for (let y = TOPB; y < BOTB; y += 4) p.line(FIN, y, FIN + 12, y + 4, hex("#f0f0f0"));
      p.rect(FIN - 24, TOPB - 36, 50, 10, hex("#e8343f"));
      text(p, "GOAL", FIN + 1, TOPB - 35, WHITE, { size: 7, align: "center" });
    }, WIDE, 270);
    const bgView = new Uint32Array(480 * 270);

    function finish(d) {
      d.done = true;
      finished.push(d);
      if (ctx.decided) return;
      const pos = ctx.good(d.person.id);
      if (pos < 0) return;
      reveal(ctx, pos, d.x, d.y - 24);
      if (pos === 0 || (ctx.isResult(pos) && !ctx.session.full)) ctx.hitstop(0.1);
    }

    return {
      view,
      get bg() {
        const ox = Math.round(clamp(view.x, 0, WIDE - 480));
        for (let y = 0; y < 270; y++) bgView.set(tall.subarray(y * WIDE + ox, y * WIDE + ox + 480), y * 480);
        return bgView;
      },
      update(dt) {
        flowT += dt;
        for (const w of whirls) w.a += dt * 3;
        for (const d of ducks) {
          d.t += dt;
          if (!go) continue;
          if (d.done) {
            d.vx *= Math.exp(-4 * dt);
            d.x += d.vx * dt;
            continue;
          }
          if (d.trap) {
            const w = d.trap;
            d.ta += dt * 4;
            d.tr = Math.max(6, d.tr - dt * 4);
            d.x = w.x + Math.cos(d.ta) * d.tr;
            d.y = w.y + Math.sin(d.ta) * d.tr * 0.6;
            d.spin += dt * 10;
            if ((d.trapT -= dt) <= 0) {
              d.trap = null;
              d.cool = 1.5;
              d.vx = 60;
              d.vy = Math.sin(d.ta) * 30;
              ctx.fx.add("splash", { x: d.x, y: d.y + 2, size: 0.5 });
            }
            continue;
          }
          d.cool = Math.max(0, (d.cool ?? 0) - dt);
          const want = flow(d.x, d.y, flowT) * d.luck;
          d.vx += (want - d.vx) * Math.min(1, dt * 1.6);
          d.vy += (Math.sin(d.t * 0.9 + d.x * 0.02) * 16 - d.vy) * Math.min(1, dt * 1.2);
          // 급류
          for (const [rx, ry, rw] of rapids) if (d.x > rx && d.x < rx + rw && Math.abs(d.y - ry) < 20) d.vx += 120 * dt;
          // 소용돌이
          if (!d.cool)
            for (const w of whirls) {
              const dx = d.x - w.x, dy = (d.y - w.y) / 0.6, dd = Math.hypot(dx, dy);
              if (dd < w.r) {
                if (R.chance(0.55)) {
                  d.trap = w;
                  d.ta = Math.atan2(dy, dx);
                  d.tr = dd;
                  d.trapT = R.range(1.2, 2.6);
                  sfx.play("portal2", { vol: 0.2, rate: R.range(1.3, 1.6) });
                  ctx.pop(d.x, d.y - 18, "빙글빙글~", "#a8e8ff", { size: 7, life: 0.8 });
                } else d.cool = 1;
                break;
              } else if (dd < w.r * 2) {
                d.vx -= (dx / dd) * 20 * dt;
                d.vy -= (dy / dd) * 20 * dt;
              }
            }
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          // 바위
          for (const [rx, ry, rr] of rocks) {
            const dx = d.x - rx, dy = (d.y - ry) * 1.6, dd = Math.hypot(dx, dy);
            if (dd < rr + 6 && dd > 0.01) {
              const nx = dx / dd, ny = dy / dd;
              d.x = rx + nx * (rr + 6);
              d.y = ry + (ny * (rr + 6)) / 1.6;
              const vn = d.vx * nx + d.vy * ny;
              if (vn < 0) {
                d.vx -= 1.6 * vn * nx;
                d.vy -= 1.6 * vn * ny;
                d.spin += 3;
                if (vn < -30) sfx.play("thud2", { vol: 0.2, rate: R.range(1.2, 1.6) });
              }
            }
          }
          d.y = clamp(d.y, TOPB + 6, BOTB - 6);
          d.spin *= Math.exp(-3 * dt);
          if (d.x >= FIN) finish(d);
        }
        // 오리끼리 살짝 밀기
        for (let i = 0; i < ducks.length; i++)
          for (let j = i + 1; j < ducks.length; j++) {
            const a = ducks[i], b = ducks[j];
            if (a.trap || b.trap) continue;
            const dx = b.x - a.x, dy = (b.y - a.y) * 1.4, d = Math.hypot(dx, dy);
            if (d < 12 && d > 0.01) {
              const o = (12 - d) / 2, nx = dx / d, ny = dy / d;
              a.x -= nx * o;
              a.y -= (ny * o) / 1.4;
              b.x += nx * o;
              b.y += (ny * o) / 1.4;
            }
          }
        const al = ducks.filter((d) => !d.done);
        if (al.length) {
          const xs = al.map((d) => d.x);
          const chaseLast = ctx.session.cat.id === "penalty" || (ctx.session.full && al.length <= 2) || (!ctx.session.full && ctx.need === 0);
          const cx = chaseLast ? Math.min(...xs) : Math.max(...xs);
          view.x += (clamp(cx - 300, 0, WIDE - 480) - view.x) * Math.min(1, dt * 3);
        }
      },
      draw(p, frame) {
        // 물결 반짝이
        const x0 = Math.floor(view.x);
        for (let i = 0; i < 70; i++) {
          const x = x0 + ((i * 53 + flowT * 50) % 520) - 20, y = TOPB + ((i * 37) % (BOTB - TOPB));
          p.rect(x, y, 4, 1, hex("#8ac8ff"), 0.7);
        }
        for (const [rx, ry, rw] of rapids) for (let k = 0; k < 6; k++) {
          const x = rx + ((k * 13 + flowT * 120) % rw);
          p.line(x, ry - 12 + k * 4, x + 8, ry - 12 + k * 4, hex("#ffffff"), 0.7);
        }
        for (const w of whirls)
          for (let k = 0; k < 3; k++) p.arc(w.x, w.y, w.r - k * 7, 1, w.a + k, w.a + k + 3.5, hex(k ? "#8ac8ff" : "#ffffff"));
        for (const [rx, ry, rr] of rocks) {
          p.ellipse(rx, ry + 2, rr + 2, rr * 0.55, hex("#8ac8ff"));
          p.ellipse(rx, ry, rr, rr * 0.6, hex("#6a6a7a"));
          p.ellipse(rx - 2, ry - 2, rr * 0.5, rr * 0.3, hex("#9a9aaa"));
        }
        ctx.fx.drawBack(frame);
        for (const d of ducks.slice().sort((a, b) => a.y - b.y)) {
          const flip = d.trap ? Math.floor(d.spin) % 2 === 1 : Math.cos(d.spin) < 0;
          duck(p, d.x, d.y, d.person.color, { flip, bob: Math.sin(d.t * 4) * 1 });
          text(p, clip(d.person.name, 44, 7), d.x, d.y - 18, WHITE, { size: 7, align: "center", outline: INK });
        }
      },
      drawUI(u) {
        u.rect(90, 8, 300, 6, hex("#1a1830"));
        for (const d of ducks) u.rect(90 + clamp((d.x - START) / (FIN - START)) * 296, 6, 3, 10, hex(d.person.color));
        u.rect(388, 4, 2, 14, GOLD[3]);
        if (finished.length) {
          const show = finished.slice(-8);
          panel(u, 392, 22, 84, 14 + show.length * 12, { bg: "#100e20" });
          show.forEach((d, i) => {
            const k = finished.length - show.length + i + 1;
            text(u, `${k}`, 404, 28 + i * 12, GOLD[3], { size: 7, align: "center" });
            u.rect(410, 30 + i * 12, 5, 5, hex(d.person.color));
            text(u, clip(d.person.name, 54, 7), 418, 28 + i * 12, WHITE, { size: 7 });
          });
        }
        if (count > 0) text(u, String(count), 240, 120, GOLD[3], { size: "b", scale: 5, align: "center", outline: INK, thick: true });
        else if (count === 0) text(u, "풍덩!", 240, 120, hex("#7af08a"), { size: "b", scale: 4, align: "center", outline: INK, thick: true });
      },
      async script() {
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "꼴찌 오리의 주인이 벌칙!" : "먼저 그물에 닿는 오리가 승리!");
        await ctx.prompt("오리 풀기!");
        for (let k = 3; k >= 1; k--) {
          count = k;
          sfx.play("tick2", { vol: 0.6, rate: 0.8 });
          await ctx.wait(0.5);
        }
        count = 0;
        go = true;
        sfx.play("expS2", { vol: 0.35, rate: 0.7 });
        for (const d of ducks) if (R.chance(0.3)) ctx.fx.add("splash", { x: d.x, y: d.y, size: 0.5 });
        await ctx.wait(0.7);
        count = -1;
        await ctx.until(() => ctx.decided);
        await ctx.wait(1.2);
      },
    };
  },
};
