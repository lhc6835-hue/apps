// 플링코: 핀이 빼곡한 판 위에서 공을 떨어뜨린다. 통통 튀다가 아래 결과 칸 중 하나로 쏙.
// 한 번 들어간 칸은 닫히고 남은 칸들이 다시 펼쳐진다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal, roundBanner } from "./common.js";
import { bake, vgrad, stars } from "../engine/bg.js";
import { slotsFor, TEAM_COLORS } from "../engine/session.js";
import { lottoBall } from "./lotto.js";

const L = 60, RR = 420, TOP = 56, PEG0 = 74, ROWS = 9, SLOT_Y = 222, BR = 4;

export default {
  id: "plinko",
  name: "플링코",
  desc: "핀 사이로 통통! 공이 들어간 칸이 내 결과",
  kind: "hidden",
  cats: ["penalty", "win", "item", "seat", "team", "order", "pair"],
  hot: true,
  min: 2,
  max: 24,
  icon(p) {
    for (let j = 0; j < 4; j++) for (let i = 0; i <= j; i++) p.circle(12 - j * 3 + i * 6, 3 + j * 5, 1, hex("#c8d8ff"));
    p.circle(13, 9, 2, hex("#ffe066"));
    for (let i = 0; i < 4; i++) p.rect(2 + i * 6, 20, 5, 4, hex(["#ff5a5a", "#3ccf6e", "#ffc93c", "#3f8cff"][i]));
  },
  create(ctx) {
    const R = ctx.rng, S = ctx.session;
    let open = shuffle(slotsFor(S), R).map((s) => ({ s, x: 0, w: 0, tx: 0, tw: 0, owner: null }));
    const done = [];
    const pegs = [];
    for (let j = 0; j < ROWS; j++) {
      const n = j % 2 ? 13 : 14, gap = (RR - L) / 13.5;
      for (let i = 0; i < n; i++) pegs.push({ x: L + gap * 0.5 + (j % 2 ? gap * 0.5 : 0) + i * gap - gap * 0.25, y: PEG0 + j * 16, hit: 0 });
    }
    let ball = null, dropX = 240, dropper = { x: 240, on: false }, actor = null, flashSlot = null;
    const layoutSlots = (snap) => {
      const n = open.length, w = (RR - L) / n;
      open.forEach((o, i) => {
        o.tx = L + i * w;
        o.tw = w;
        if (snap) (o.x = o.tx), (o.w = o.tw);
      });
    };
    layoutSlots(true);
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#100a28", "#180e38", "#201448"]);
      stars(p, 7, 50);
      p.rect(L - 8, TOP - 10, RR - L + 16, SLOT_Y - TOP + 48, hex("#2a1a5a"));
      p.rect(L - 4, TOP - 6, RR - L + 8, SLOT_Y - TOP + 40, hex("#140c30"));
      p.rect(L - 8, TOP - 10, RR - L + 16, 2, hex("#7a5ad8"));
      for (let x = L; x < RR; x += 6) p.px(x, TOP - 8, hex("#ffe066"));
    });
    const slotCol = (o) => {
      const k = o.s.kind;
      if (S.cat.id === "team" && k === "rank") return hex(TEAM_COLORS[o.s.rank % (ctx.opts.teams ?? 2)]);
      return hex(k === "win" ? "#ffc93c" : k === "lose" ? "#e8343f" : k === "safe" ? "#3ccf6e" : k === "blank" ? "#5a5a78" : "#3f8cff");
    };

    return {
      bg,
      update(dt) {
        for (const o of open) {
          o.x += (o.tx - o.x) * Math.min(1, dt * 6);
          o.w += (o.tw - o.w) * Math.min(1, dt * 6);
        }
        for (const pg of pegs) pg.hit = Math.max(0, pg.hit - dt * 4);
        if (ball && !ball.done) {
          const sub = 4, h = dt / sub;
          for (let k = 0; k < sub; k++) {
            ball.vy += 420 * h;
            ball.x += ball.vx * h;
            ball.y += ball.vy * h;
            if (ball.x < L + BR) (ball.x = L + BR), (ball.vx = Math.abs(ball.vx) * 0.6);
            if (ball.x > RR - BR) (ball.x = RR - BR), (ball.vx = -Math.abs(ball.vx) * 0.6);
            for (const pg of pegs) {
              const dx = ball.x - pg.x, dy = ball.y - pg.y, d = Math.hypot(dx, dy), m = BR + 2;
              if (d < m && d > 0.01) {
                const nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
                ball.x = pg.x + nx * m;
                ball.y = pg.y + ny * m;
                if (vn < 0) {
                  ball.vx -= 1.5 * vn * nx;
                  ball.vy -= 1.5 * vn * ny;
                  ball.vx += R.range(-14, 14);
                  if (pg.hit < 0.5) sfx.play("tick", { vol: 0.18, rate: R.range(1.6, 2.4) });
                  pg.hit = 1;
                }
              }
            }
            // 칸막이
            if (ball.y > SLOT_Y - 4)
              for (const o of open) {
                for (const wx of [o.x, o.x + o.w]) {
                  if (Math.abs(ball.x - wx) < BR + 1) {
                    ball.x = wx + (ball.x < wx ? -BR - 1 : BR + 1);
                    ball.vx *= -0.5;
                  }
                }
              }
            if (ball.y > SLOT_Y + 22) {
              ball.y = SLOT_Y + 22;
              ball.vy *= -0.3;
              ball.vx *= 0.5;
              if (Math.abs(ball.vy) < 20) ball.done = true;
            }
          }
          ball.spin += ball.vx * dt * 0.1;
        }
        actor?.update(dt);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        for (const pg of pegs) {
          p.circle(pg.x, pg.y, 2, pg.hit > 0 ? mix(hex("#8aa0ff"), WHITE, pg.hit) : hex("#8aa0ff"));
          if (pg.hit > 0) p.glow(pg.x, pg.y, 8, hex("#c8d8ff"), pg.hit * 0.5);
        }
        // 칸
        for (const o of open) {
          const c = slotCol(o), hl = flashSlot === o;
          p.rect(o.x + 1, SLOT_Y, o.w - 2, 30, scale(c, hl ? 0.9 : 0.45));
          p.rect(o.x + 1, SLOT_Y + 24, o.w - 2, 6, c);
          p.rect(o.x, SLOT_Y - 6, 1, 36, hex("#c8d8ff"));
          p.rect(o.x + o.w - 1, SLOT_Y - 6, 1, 36, hex("#c8d8ff"));
          if (o.w > 12) text(p, clip(o.s.label, o.w - 2, 7), o.x + o.w / 2, SLOT_Y + 4, WHITE, { size: 7, align: "center", outline: INK });
          if (hl) p.glow(o.x + o.w / 2, SLOT_Y + 12, o.w, c, 0.5);
        }
        // 드로퍼
        if (dropper.on) {
          p.rect(dropper.x - 8, TOP - 4, 16, 6, hex("#a8a8c8"));
          p.tri(dropper.x - 4, TOP + 2, dropper.x + 4, TOP + 2, dropper.x, TOP + 6, hex("#a8a8c8"));
        }
        if (ball) {
          lottoBall(p, ball.x, ball.y, BR, ball.per.color);
          p.glow(ball.x, ball.y, 10, hex(ball.per.color), 0.4);
        }
        if (actor) actor.draw(p, { tagSize: 9, tagMax: 80 });
      },
      drawUI(u) {
        // 결정된 칸 목록 (오른쪽)
        text(u, "결과", 452, 52, hex("#8a7ad8"), { size: 7, align: "center" });
        done.slice(-9).forEach((d, i) => {
          text(u, clip(d.per.name, 50, 7), 452, 64 + i * 20, WHITE, { size: 7, align: "center", outline: INK });
          text(u, clip(d.s.label, 50, 7), 452, 73 + i * 20, d.col, { size: 7, align: "center", outline: INK });
        });
      },
      async script() {
        ctx.setStatus("공이 들어간 칸이 그 사람의 결과! 들어간 칸은 닫혀요");
        const order = shuffle(ctx.people, R);
        let qi = 0;
        while (!ctx.decided && qi < order.length) {
          const per = order[qi++];
          if (S.ranked(per.id)) continue;
          const fast = qi > 3 && order.length - qi > 3;
          actor = new Actor(per, 30, 250);
          actor.scale = 2;
          actor.hop(120);
          dropper.on = true;
          // 드로퍼가 좌우로 왔다갔다
          let t0 = ctx.t;
          const sweep = () => (dropper.x = 240 + Math.sin((ctx.t - t0) * 3.2) * 150);
          (async () => {
            while (dropper.on) {
              sweep();
              await ctx.wait(0.016);
            }
          })().catch(() => {});
          if (qi === 1) await ctx.prompt("공 떨어뜨리기!");
          else await ctx.wait(fast ? 0.3 : 0.6 + R.range(0, 0.6));
          dropper.on = false;
          ball = { per, x: dropper.x + R.range(-2, 2), y: TOP + 6, vx: R.range(-20, 20), vy: 0, spin: 0, done: false };
          sfx.play("select2", { vol: 0.4 });
          ctx.tension(1);
          await ctx.until(() => ball.y > PEG0 + ROWS * 16 - 10);
          if (!fast) {
            ctx.tension(2);
            ctx.slowmo(0.45, 1);
            ctx.focus(ball.x, SLOT_Y, 1.6);
          }
          await ctx.until(() => ball.done);
          ctx.tension(0);
          const slot = open.find((o) => ball.x >= o.x && ball.x < o.x + o.w) ?? open.reduce((a, b) => (Math.abs(a.x + a.w / 2 - ball.x) < Math.abs(b.x + b.w / 2 - ball.x) ? a : b));
          flashSlot = slot;
          sfx.play("land", { vol: 0.5 });
          const pos = ctx.slot(per.id, slot.s), tone = ctx.toneFor(pos);
          const big = slot.s.kind === "win" || slot.s.kind === "lose" || (S.full && slot.s.rank === 0);
          ctx.flash(big ? 0.7 : 0.3);
          if (big) ctx.shake(4, 0.3);
          actor.expr = tone === "bad" ? "shock" : tone === "good" ? "happy" : "normal";
          actor.pose = tone === "good" ? "cheer" : "idle";
          actor.hop(160);
          await reveal(ctx, pos, ball.x, SLOT_Y - 10);
          await ctx.wait(fast ? 0.4 : 1);
          ctx.resetCam();
          done.push({ per, s: slot.s, col: slotCol(slot) });
          open = open.filter((o) => o !== slot);
          flashSlot = null;
          ball = null;
          layoutSlots(false);
          sfx.play("mech2", { vol: 0.2, rate: 1.4 });
          await ctx.wait(0.3);
          if (!ctx.decided && big) await roundBanner(ctx, per, pos);
        }
        await ctx.wait(0.3);
      },
    };
  },
};
