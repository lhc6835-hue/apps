// 다트 대결: 한 명씩 나와 다트 한 발! 흔들리는 조준점, 휙— 탁! 중심에 가까울수록 높은 점수.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal } from "./common.js";
import { bake, vgrad, woodFloor } from "../engine/bg.js";

const BX = 300, BY = 118, BR = 78;
const RINGS = [
  [1, 50, "#e8343f"],
  [0.1, 40, "#3ccf6e"],
  [0.25, 30, "#f4ecd8"],
  [0.4, 25, "#1a1a24"],
  [0.55, 20, "#f4ecd8"],
  [0.7, 15, "#1a1a24"],
  [0.85, 10, "#e8343f"],
  [1.0, 5, "#1a1a24"],
];
const scoreAt = (d) => {
  const u = d / BR;
  if (u <= 0.06) return 50;
  for (const [r, s] of RINGS.slice(1)) if (u <= r) return s;
  return 0;
};

export default {
  id: "darts",
  name: "다트 대결",
  desc: "흔들리는 조준점! 한 발로 순위가 갈린다",
  kind: "sequence",
  cats: ["order", "win", "penalty", "seat", "team", "pair"],
  hot: false,
  min: 2,
  max: 30,
  icon(p) {
    p.circle(12, 12, 10, hex("#1a1a24"));
    p.circle(12, 12, 8, hex("#f4ecd8"));
    p.circle(12, 12, 5, hex("#3ccf6e"));
    p.circle(12, 12, 2, hex("#e8343f"));
    p.line(12, 12, 21, 3, hex("#c8c8d8"));
    p.rect(20, 1, 3, 3, hex("#ff4a6a"));
  },
  create(ctx) {
    const R = ctx.rng, S = ctx.session;
    const order = shuffle(ctx.people, R);
    const results = []; // {per, d, score, x, y}
    let thrower = null, aim = null, flying = null;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 200, ["#1a2a3a", "#1e3040", "#22364a"]);
      for (let x = 0; x < 480; x += 30) p.rect(x, 0, 1, 200, hex("#16242e"));
      woodFloor(p, 0, 200, 480, 70);
      // 보드
      p.circle(BX, BY + 3, BR + 10, hex("#000000"), 0.3);
      p.circle(BX, BY, BR + 9, hex("#3a2414"));
      p.circle(BX, BY, BR + 7, hex("#1a1a24"));
      for (let k = RINGS.length - 1; k >= 1; k--) {
        const [r, , c] = RINGS[k];
        p.circle(BX, BY, BR * r, hex(c));
        // 세그먼트 느낌
        if (k > 2)
          for (let a = 0; a < 20; a += 2) {
            const a0 = (a / 20) * TAU, a1 = ((a + 1) / 20) * TAU;
            p.arc(BX, BY, BR * r - 0.5, BR * (r - RINGS[k - 1][0]) - 1, a0, a1, mix(hex(c), hex(k % 2 ? "#3ccf6e" : "#e8343f"), 0.35));
          }
      }
      p.circle(BX, BY, BR * 0.06, hex("#e8343f"));
      p.ring(BX, BY, BR + 1, 1, hex("#c8c8d8"));
      // 점수판
      p.rect(8, 30, 120, 160, hex("#0a1418"));
      p.rect(8, 30, 120, 2, hex("#3a5a6a"));
    });
    const ranked = () => results.slice().sort((a, b) => b.score - a.score || a.d - b.d);

    return {
      bg,
      update(dt) {
        if (thrower) thrower.update(dt);
        if (aim) {
          aim.t += dt;
          const w = aim.wob;
          aim.x = aim.cx + Math.sin(aim.t * 2.3 + aim.ph) * w + Math.sin(aim.t * 5.1) * w * 0.4;
          aim.y = aim.cy + Math.cos(aim.t * 1.9 + aim.ph) * w * 0.8 + Math.sin(aim.t * 4.3) * w * 0.3;
        }
        if (flying) flying.t += dt / flying.dur;
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        for (const r of results) {
          // 꽂힌 다트
          p.line(r.x, r.y, r.x + 9, r.y - 9, hex("#5a5a6a"));
          p.line(r.x + 1, r.y, r.x + 9, r.y - 8, hex("#e8e8f0"));
          p.tri(r.x + 8, r.y - 14, r.x + 14, r.y - 8, r.x + 13, r.y - 13, hex(r.per.color));
          p.px(r.x, r.y, hex("#ffffff"));
          if (r.hl) p.glow(r.x, r.y, 12, hex("#ffe066"), 0.6);
        }
        if (aim) {
          const c = hex("#ff2a3a");
          p.ring(aim.x, aim.y, 6, 1, c);
          p.line(aim.x - 10, aim.y, aim.x - 4, aim.y, c);
          p.line(aim.x + 4, aim.y, aim.x + 10, aim.y, c);
          p.line(aim.x, aim.y - 10, aim.x, aim.y - 4, c);
          p.line(aim.x, aim.y + 4, aim.x, aim.y + 10, c);
        }
        if (thrower) thrower.draw(p, { tagSize: 9, tagMax: 80 });
        if (flying) {
          const u = clamp(flying.t), x = flying.x0 + (flying.x1 - flying.x0) * u, y = flying.y0 + (flying.y1 - flying.y0) * u - Math.sin(u * Math.PI) * 30;
          const sc = 1 + (1 - u) * 1.5;
          p.line(x, y, x + 6 * sc, y - 5 * sc, hex("#c8c8d8"));
          p.rect(x + 5 * sc, y - 7 * sc, 3, 3, hex(flying.per.color));
        }
      },
      drawUI(u) {
        text(u, "SCORE", 68, 34, hex("#7ad0ff"), { size: 9, align: "center" });
        const list = ranked().slice(0, 12);
        list.forEach((r, i) => {
          const y = 48 + i * 11;
          text(u, `${i + 1}`, 18, y, hex("#5a7a8a"), { size: 7, align: "center" });
          text(u, clip(r.per.name, 64, 7), 28, y, r.hl ? GOLD[3] : WHITE, { size: 7 });
          text(u, String(r.score), 120, y, r.score >= 40 ? GOLD[3] : hex("#a8d8ff"), { size: 7, align: "right" });
        });
        text(u, `${results.length} / ${order.length}`, 68, 182, hex("#5a7a8a"), { size: 7, align: "center" });
      },
      async script() {
        ctx.setStatus("가운데(불스아이)에 가까울수록 높은 점수!");
        for (let i = 0; i < order.length; i++) {
          const per = order[i];
          const fast = i >= 3 && order.length - i > 3;
          thrower = new Actor(per, 170, 250);
          thrower.scale = 2;
          thrower.hop(140);
          sfx.play("jump2", { vol: 0.3 });
          aim = { cx: BX + R.range(-10, 10), cy: BY + R.range(-10, 10), t: 0, ph: R.range(0, 9), wob: R.range(BR * 0.35, BR * 0.8) };
          if (i === 0) await ctx.prompt("다트 던지기!");
          else await ctx.wait(fast ? 0.2 : 0.5);
          // 조준: 흔들림이 점점 줄어든다
          const steps = fast ? 6 : 14;
          if (!fast && order.length - i <= 2) ctx.tension(2);
          else if (!fast) ctx.tension(1);
          for (let k = 0; k < steps; k++) {
            aim.wob *= 0.93;
            await ctx.wait(fast ? 0.05 : 0.09);
          }
          // 휙
          thrower.pose = "cheer";
          sfx.play("whistle", { vol: 0.25, rate: 2.4 });
          const x1 = aim.x + R.gauss() * 4, y1 = aim.y + R.gauss() * 4;
          const tx = aim.x;
          aim = null;
          flying = { x0: thrower.x + 10, y0: thrower.y - 40, x1, y1, t: 0, dur: fast ? 0.18 : 0.32, per };
          await ctx.until(() => flying.t >= 1);
          flying = null;
          const d = Math.hypot(x1 - BX, y1 - BY), score = scoreAt(d);
          const r = { per, d, score, x: x1, y: y1 };
          results.push(r);
          sfx.play(score === 0 ? "thud2" : "hit3", { vol: 0.5 });
          ctx.shake(score >= 40 ? 3 : 1, 0.15);
          ctx.fx.add("hitspark", { x: x1, y: y1, size: score >= 40 ? 1.2 : 0.6 });
          ctx.tension(0);
          r.hl = true;
          ctx.pop(x1, y1 - 12, score === 50 ? "BULL!" : score ? `${score}점` : "빗나감…", score >= 40 ? "#ffe066" : score ? "#ffffff" : "#ff8a9a", { size: "b", scale: score >= 40 ? 2 : 1 });
          if (score === 50) {
            sfx.play("power6", { vol: 0.5 });
            ctx.fx.add("confetti", { x: x1, y: y1, count: 30, power: 0.6 });
            ctx.flash(0.5);
          }
          thrower.expr = score >= 40 ? "happy" : score <= 10 ? "sad" : "normal";
          await ctx.wait(fast ? 0.35 : 0.8);
          r.hl = false;
          thrower = null;
        }
        // 공개: 반대편부터
        const order2 = ranked();
        const seq = S.cat.id === "penalty" ? order2.slice() : order2.slice().reverse();
        await ctx.banner("최종 결과 발표", "", "#7ad0ff", { tone: "neutral", life: 1, wait: 0.8 });
        for (let i = 0; i < seq.length && !ctx.decided; i++) {
          const r = seq[i], left = seq.length - i;
          r.hl = true;
          if (left <= 2) {
            ctx.tension(2);
            ctx.focus(r.x, r.y, 1.8);
            const roll = sfx.drumroll(0.8, { vol: 0.3 });
            await ctx.wait(0.8);
            roll.stop();
          }
          const pos = ctx.place(r.per.id, order2.indexOf(r));
          await reveal(ctx, pos, r.x, r.y - 14);
          await ctx.wait(left > 4 ? 0.2 : 0.7);
          r.hl = false;
          ctx.resetCam();
        }
        ctx.tension(0);
        await ctx.wait(0.3);
      },
    };
  },
};
