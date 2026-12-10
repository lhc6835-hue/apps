// 눈싸움 대전: 모두 하트 3개로 시작. 아무나 골라 눈덩이를 포물선으로 던진다.
// 맞으면 하트가 줄고, 다 잃으면 꽁꽁 얼어 눈사람이 되어 탈락. 가끔 왕눈덩이(2칸)!
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal } from "./common.js";
import { bake, vgrad, bayer } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const SNOW = ["#3a4a6a", "#8aa0c8", "#d8e8ff", "#ffffff"];

function heart(p, x, y, on) {
  const c = on ? hex("#ff4a6a") : hex("#3a3450");
  p.rect(x, y, 2, 2, c);
  p.rect(x + 3, y, 2, 2, c);
  p.rect(x - 0, y + 1, 5, 2, c);
  p.rect(x + 1, y + 3, 3, 1, c);
  p.px(x + 2, y + 4, c);
}

export default {
  id: "snowball",
  name: "눈싸움 대전",
  desc: "하트 3개 걸고 눈덩이 난사! 다 맞으면 눈사람",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: false,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#5a8ac8"));
    p.rect(0, 16, 24, 8, hex("#e8f0ff"));
    p.circle(8, 14, 4, hex("#ffffff"));
    p.circle(8, 8, 3, hex("#ffffff"));
    p.px(7, 7, INK);
    p.px(9, 7, INK);
    p.px(8, 9, hex("#ff8a2a"));
    p.circle(18, 6, 2, hex("#ffffff"));
    p.line(16, 8, 12, 12, hex("#d8e8ff"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const HP = n > 20 ? 2 : 3;
    const actors = ctx.people.map((per) => new Actor(per, 240, 160));
    // 눈밭 위에 흩어 배치 (너무 붙지 않게)
    const spots = [];
    for (const a of actors) {
      let best = null, bd = -1;
      for (let k = 0; k < 30; k++) {
        const x = R.range(40, 440), y = R.range(100, 248);
        const d = Math.min(999, ...spots.map(([sx, sy]) => Math.hypot(sx - x, (sy - y) * 1.6)));
        if (d > bd) (bd = d), (best = [x, y]);
      }
      spots.push(best);
      a.x = best[0];
      a.y = best[1];
      a.hx = a.x;
      a.hy = a.y;
      a.hp = HP;
      a.on = true;
      a.cd = R.range(0.3, 2.2);
      a.aim = R.range(0.55, 0.8);
      a.expr = "fight";
    }
    const balls = [], piles = [];
    let fight = false, frenzy = 1;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 90, ["#1a2a5a", "#2a4080", "#4a68a8", "#7a98c8"]);
      const RR = new Rng(21);
      // 산
      for (let x = 0; x < 480; x++) {
        const h = 60 + Math.abs(((x * 0.9) % 140) - 70) * 0.4 + Math.sin(x * 0.03) * 6;
        for (let y = Math.floor(h); y < 92; y++) p.px(x, y, y < h + 6 ? hex("#e8f0ff") : hex("#8aa0c8"));
      }
      // 소나무
      for (let i = 0; i < 26; i++) {
        const x = RR.range(0, 480), y = RR.range(84, 96), s = RR.range(5, 9);
        for (let k = 0; k < 3; k++) p.tri(x - s + k, y - k * s * 0.7, x + s - k, y - k * s * 0.7, x, y - (k + 1.6) * s * 0.7, hex("#1e4a3a"));
        p.tri(x - s * 0.4, y - 2.2 * s * 0.7, x + s * 0.4, y - 2.2 * s * 0.7, x, y - 2.6 * s * 0.7, hex("#ffffff"));
      }
      // 눈밭
      for (let y = 92; y < 270; y++) for (let x = 0; x < 480; x++) p.px(x, y, bayer(x, y) < 0.06 ? hex("#c8d8f0") : y < 96 ? hex("#d8e8ff") : hex("#eef4ff"));
      for (let i = 0; i < 40; i++) p.ellipse(RR.range(0, 480), RR.range(110, 260), RR.range(6, 16), RR.range(1, 3), hex("#d8e4f8"));
    });

    function throwAt(a) {
      const live = actors.filter((b) => b.on && b !== a);
      if (!live.length) return;
      // 가까운 사람을 더 자주 노림
      live.sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
      const t = R.chance(0.6) ? R.pick(live.slice(0, 3)) : R.pick(live);
      const big = R.chance(0.08);
      const hit = R.chance(a.aim);
      const tx = hit ? t.x : t.x + R.range(14, 26) * R.sign(), ty = hit ? t.y : t.y + R.range(6, 14) * R.sign();
      const d = Math.hypot(tx - a.x, ty - a.y);
      balls.push({ x0: a.x, y0: a.y - 16, x1: tx, y1: ty - 12, t: 0, dur: 0.45 + d / 420, h: 20 + d * 0.25, from: a, to: hit ? t : null, big });
      a.flip = tx < a.x;
      a.pose = "cheer";
      a.poseT = 0.25;
      sfx.play("puff", { vol: 0.18, rate: R.range(1.2, 1.6) });
    }

    function land(b) {
      ctx.fx.add("poof", { x: b.x1, y: b.y1 + 12, size: b.big ? 1.1 : 0.5, palette: SNOW });
      if (!b.to) {
        piles.push([b.x1, b.y1 + 12, b.big ? 4 : 2]);
        if (piles.length > 60) piles.shift();
        return;
      }
      const t = b.to;
      if (!t.on) return;
      // 전원 탈락 방지
      const dmg = b.big ? 2 : 1;
      if (t.hp - dmg <= 0 && actors.filter((x) => x.on && !x.freezing).length <= 1) {
        ctx.pop(t.x, t.y - 30, "피했다!", "#8affb0", { size: 9, life: 0.7 });
        return;
      }
      if (t.freezing) return;
      t.hp = Math.max(0, t.hp - dmg);
      t.white = 1;
      t.shake = 0.3;
      t.expr = "shock";
      t.exprT = 0.5;
      sfx.play(b.big ? "impact1" : "soft2", { vol: b.big ? 0.5 : 0.35, rate: R.range(0.9, 1.2) });
      ctx.pop(t.x, t.y - 30, b.big ? "-2" : "-1", "#ff8aa0", { size: b.big ? "b" : 9, life: 0.6 });
      if (b.big) ctx.shake(2, 0.15);
      if (t.hp <= 0) t.freezing = true;
    }

    return {
      bg,
      update(dt) {
        for (const a of actors) {
          if (fight && a.on && !a.freezing) {
            a.cd -= dt * frenzy;
            if (a.cd <= 0) {
              a.cd = R.range(1.2, 2.8) * (1 + actors.filter((b) => b.on).length / 14);
              throwAt(a);
            }
            // 살짝 옆걸음
            a.wx = (a.wx ?? 0) + dt;
            a.x = a.hx + Math.sin(a.wx * 1.3 + a.t) * 6;
            a.running = false;
          }
          if (a.poseT > 0 && (a.poseT -= dt) <= 0) a.pose = "idle";
          if (a.exprT > 0 && (a.exprT -= dt) <= 0 && a.on) a.expr = "fight";
          if (a.snowman) a.snowT += dt;
          a.update(dt);
        }
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.t += dt / b.dur;
          if (b.t >= 1) {
            balls.splice(i, 1);
            land(b);
          }
        }
      },
      draw(p, frame) {
        for (const [x, y, r] of piles) p.ellipse(x, y, r + 1, r * 0.5, hex("#ffffff"));
        ctx.fx.drawBack(frame);
        const list = actors.filter((a) => !a.gone).sort((a, b) => a.y - b.y);
        for (const a of list) {
          if (a.snowman) {
            const u = clamp(a.snowT / 0.4);
            p.ellipse(a.x, a.y + 1, 8, 3, hex("#a8b8d8"), 0.6);
            p.circle(a.x, a.y - 6, 7 * u, hex("#ffffff"));
            p.circle(a.x, a.y - 16, 5 * u, hex("#ffffff"));
            if (u >= 1) {
              p.ring(a.x, a.y - 6, 7, 1, hex("#c8d8f0"));
              p.px(a.x - 2, a.y - 17, INK);
              p.px(a.x + 2, a.y - 17, INK);
              p.rect(a.x, a.y - 15, 3, 1, hex("#ff8a2a"));
              p.rect(a.x - 5, a.y - 21, 10, 2, hex(a.person.color));
              p.rect(a.x - 3, a.y - 25, 6, 4, hex(a.person.color));
              p.px(a.x, a.y - 8, INK);
              p.px(a.x, a.y - 5, INK);
            }
            text(p, clip(a.person.name, 44, 7), a.x, a.y + 2, hex("#c8d0e8"), { size: 7, align: "center", outline: INK });
            continue;
          }
          a.draw(p, { tagSize: 7 });
          if (a.on) for (let k = 0; k < HP; k++) heart(p, a.x - (HP * 6) / 2 + k * 6, a.y - 30 - a.z, k < a.hp);
        }
        for (const b of balls) {
          const x = b.x0 + (b.x1 - b.x0) * b.t, y = b.y0 + (b.y1 - b.y0) * b.t - Math.sin(b.t * Math.PI) * b.h;
          const gy = b.y0 + (b.y1 - b.y0) * b.t + 14;
          p.ellipse(x, gy, 2, 1, hex("#8aa0c8"), 0.5);
          p.circle(x, y, b.big ? 4 : 2, hex("#ffffff"));
          p.px(x - 1, y - 1, hex("#ffffff"));
          if (b.big) p.ring(x, y, 4, 1, hex("#c8d8f0"));
        }
      },
      drawUI(u) {
        text(u, `남은 사람 ${actors.filter((a) => a.on).length}`, 240, 6, WHITE, { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(`하트 ${HP}개를 다 잃으면 눈사람이 되어 탈락!`);
        await ctx.prompt("눈싸움 시작!");
        sfx.play("whistle", { vol: 0.5 });
        fight = true;
        ctx.tension(1);
        const t0 = ctx.t;
        while (!ctx.decided) {
          await ctx.until(() => actors.some((a) => a.on && a.freezing));
          const down = actors.filter((a) => a.on && a.freezing);
          for (const a of down) {
            if (ctx.decided) break;
            a.on = false;
            a.expr = "dead";
            sfx.play("vapor", { vol: 0.35, rate: 1.4 });
            ctx.fx.add("twinkle", { x: a.x, y: a.y - 12, r: 14, count: 6, palette: SNOW });
            a.snowman = true;
            a.snowT = 0;
            const pos = ctx.out(a.person.id);
            const left = actors.filter((x) => x.on).length;
            if (left <= 2) ctx.tension(2);
            frenzy = 1 + Math.max(0, (n - left) / n) * 1.6 + (left <= 3 ? 0.8 : 0);
            await reveal(ctx, pos, a.x, a.y - 30);
            await ctx.wait(0.2);
          }
          // 오래 끌면 더 격렬하게
          frenzy = Math.max(frenzy, 1 + (ctx.t - t0) / 25);
        }
        fight = false;
        ctx.tension(0);
        for (const a of actors) if (a.on) (a.pose = "cheer"), (a.expr = "happy");
        await ctx.wait(0.6);
      },
    };
  },
};
