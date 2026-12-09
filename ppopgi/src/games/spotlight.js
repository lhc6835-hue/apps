// 스포트라이트: 깜깜한 무대 위 사람들 사이를 조명이 훑고 지나간다. 점점 느려지다… 멈춘 척 또 움직이고… 딱!
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad, curtains } from "../engine/bg.js";

const DARK = hex("#05040c");

export default {
  id: "spotlight",
  name: "스포트라이트",
  desc: "깜깜한 무대, 조명이 멈추는 곳의 주인공은?",
  kind: "single",
  cats: ["win", "penalty", "order", "item", "team", "pair", "seat"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#0c0a18"));
    p.poly([[9, 0], [15, 0], [21, 20], [3, 20]], hex("#fff6c4"), 0.5);
    p.ellipse(12, 20, 9, 3, hex("#fff6c4"));
    p.circle(12, 14, 3, hex("#ffd8a8"));
    p.rect(9, 0, 6, 3, hex("#5a5a70"));
  },
  create(ctx) {
    const R = ctx.rng;
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, 240, 200)]));
    let lamp = { x: 240, y: 170, on: 0, r: 22, col: hex("#fff6c4") }, stage = [];
    let dim = 1, star = null;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#07060e", "#0c0a18", "#110e22"]);
      // 무대
      p.rect(0, 222, 480, 48, hex("#1a1020"));
      p.rect(0, 222, 480, 2, hex("#3a2030"));
      for (let x = 0; x < 480; x += 32) p.rect(x, 224, 1, 46, hex("#140c18"));
      curtains(p, 54);
      p.rect(0, 0, 480, 16, hex("#4a0a18"));
      for (let x = 0; x < 480; x += 20) p.tri(x, 16, x + 20, 16, x + 10, 24, hex("#6a1020"));
      // 조명 기구
      for (const x of [120, 240, 360]) {
        p.rect(x - 6, 24, 12, 8, hex("#2a2a38"));
        p.rect(x - 4, 32, 8, 3, hex("#4a4a5a"));
      }
    });
    const layout = () => {
      stage = ctx.remaining.map((per) => actors.get(per.id));
      const n = stage.length, cols = Math.min(n, n > 24 ? 10 : n > 12 ? 8 : 6);
      const rows = Math.ceil(n / cols);
      grid(n, 240, 150 + Math.max(0, 3 - rows) * 12, 330, Math.min(150, rows * 42), cols).forEach(([x, y], i) => {
        stage[i].tx = x;
        stage[i].ty = y + 14;
      });
    };

    return {
      bg,
      update(dt) {
        for (const a of actors.values()) {
          if (a.tx !== undefined) {
            a.x += (a.tx - a.x) * Math.min(1, dt * 5);
            a.y += (a.ty - a.y) * Math.min(1, dt * 5);
          }
          a.update(dt);
        }
        lamp.x += (lamp.tx - lamp.x) * Math.min(1, dt * (lamp.k ?? 14));
        lamp.y += (lamp.ty - lamp.y) * Math.min(1, dt * (lamp.k ?? 14));
        star?.update(dt);
      },
      draw(p, frame) {
        // 조명 아래 원
        const lx = lamp.x, ly = lamp.y;
        if (lamp.on > 0) {
          p.disc(lx, ly, lamp.r, lamp.col, (d) => lamp.on * (0.28 + 0.2 * (1 - d)));
          softEllipse(p, lx, ly, lamp.r, lamp.r * 0.35, lamp.col, 0.3 * lamp.on);
        }
        ctx.fx.drawBack(frame);
        const list = stage.slice().sort((a, b) => a.y - b.y);
        for (const a of list) {
          const lit = lamp.on > 0 && Math.hypot(a.x - lx, (a.y - ly) * 1.6) < lamp.r + 4;
          a.tint = lit ? undefined : "#05040c";
          a.tintK = lit ? 0 : 0.72 * dim;
          a.draw(p, { tag: lit || dim < 0.5, tagSize: 7 });
        }
        // 빛기둥
        if (lamp.on > 0) {
          const top = lamp.src ?? 240;
          p.poly([[top - 5, 34], [top + 5, 34], [lx + lamp.r, ly - 4], [lx - lamp.r, ly - 4]], lamp.col, 0.1 * lamp.on);
          p.poly([[top - 2, 34], [top + 2, 34], [lx + lamp.r * 0.5, ly - 4], [lx - lamp.r * 0.5, ly - 4]], lamp.col, 0.08 * lamp.on);
          p.glow(lx, ly - 10, lamp.r * 1.6, lamp.col, 0.3 * lamp.on);
          p.glow(top, 36, 14, lamp.col, 0.8 * lamp.on);
        }
        if (star) {
          p.disc(star.x, star.y, 34, hex("#fff6c4"), (d) => 0.35 * (1 - d));
          star.draw(p, { tagSize: 11, tagMax: 100 });
        }
      },
      drawUI(u) {
        text(u, `무대 위 ${stage.length}명`, 240, 40, hex("#8a7aa0"), { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("조명이 멈춘 곳의 사람이 뽑혀요");
        let round = 0;
        while (!ctx.decided) {
          layout();
          dim = 0.4;
          await ctx.wait(0.7);
          await ctx.prompt(round === 0 ? "불 꺼!" : "다시 조명!");
          // 암전
          sfx.play("shutdown", { vol: 0.45 });
          dim = 1;
          lamp.on = 0;
          await ctx.wait(0.5);
          const fast = round >= (ctx.session.full ? 2 : 3) && stage.length > 4;
          // 조명 켜짐
          lamp.src = R.pick([120, 240, 360]);
          let i = R.int(0, stage.length - 1);
          lamp.x = lamp.tx = stage[i].x;
          lamp.y = lamp.ty = stage[i].y - 2;
          lamp.on = 1;
          lamp.k = 18;
          sfx.play("door", { vol: 0.4, rate: 1.4 });
          ctx.tension(1);
          // 훑기: 점점 느려짐
          const hops = (fast ? 10 : 18) + R.int(0, stage.length);
          for (let h = 0; h < hops; h++) {
            const u = h / hops;
            let j;
            do j = R.int(0, stage.length - 1);
            while (stage.length > 1 && j === i);
            // 가까운 사람 쪽으로 자주
            if (u > 0.6 && stage.length > 3) {
              const near = stage.map((a, k) => [k, Math.hypot(a.x - stage[i].x, a.y - stage[i].y)]).filter(([k]) => k !== i).sort((a, b) => a[1] - b[1]);
              j = near[R.int(0, Math.min(2, near.length - 1))][0];
            }
            i = j;
            lamp.tx = stage[i].x;
            lamp.ty = stage[i].y - 2;
            lamp.k = 10 + (1 - u) * 14;
            sfx.play("tick3", { vol: 0.35, rate: 0.9 + (1 - u) * 0.6 });
            await ctx.wait((fast ? 0.05 : 0.07) + u * u * (fast ? 0.25 : 0.55));
          }
          // 멈춘 척… 한 칸 더?
          if (!fast && stage.length > 2 && R.chance(0.55)) {
            ctx.tension(2);
            await ctx.wait(0.9);
            let j = (i + (R.chance(0.5) ? 1 : -1) + stage.length) % stage.length;
            i = j;
            lamp.k = 5;
            lamp.tx = stage[i].x;
            lamp.ty = stage[i].y - 2;
            sfx.play("whistle", { vol: 0.3, rate: 1.8 });
            ctx.pop(240, 70, "앗, 움직였다!", "#ffe066", { ui: true, size: 9 });
            await ctx.wait(0.8);
          }
          const pick = stage[i];
          ctx.tension(2);
          ctx.focus(pick.x, pick.y - 20, fast ? 1.6 : 2.2);
          const roll = sfx.drumroll(fast ? 0.5 : 1.3, { vol: 0.32 });
          pick.expr = "shock";
          pick.shake = fast ? 0.5 : 1.3;
          await ctx.wait(fast ? 0.5 : 1.3);
          roll.stop();
          ctx.tension(0);
          // 딱!
          const pos = ctx.chosen(pick.person.id), tone = ctx.toneFor(pos);
          lamp.col = hex(tone === "bad" ? "#ff6a7a" : tone === "good" ? "#ffe066" : "#a8d8ff");
          lamp.r = 30;
          ctx.flash(0.6, tone === "bad" ? "#ffd0d8" : "#fff6c4");
          sfx.play("door2", { vol: 0.4, rate: 0.7 });
          pick.expr = tone === "bad" ? "sad" : "happy";
          pick.pose = tone === "bad" ? "idle" : "cheer";
          pick.hop(150);
          await reveal(ctx, pos, pick.x, pick.y - 30);
          await ctx.wait(fast ? 0.6 : 1.2);
          ctx.resetCam();
          lamp.on = 0;
          lamp.r = 22;
          lamp.col = hex("#fff6c4");
          pick.tx = undefined;
          pick.pose = "idle";
          pick.expr = "normal";
          stage = stage.filter((a) => a !== pick);
          if (!ctx.decided) await roundBanner(ctx, pick.person, pos);
          round++;
        }
        dim = 0.3;
        await ctx.wait(0.3);
      },
    };
  },
};
