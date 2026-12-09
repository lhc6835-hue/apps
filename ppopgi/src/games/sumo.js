// 얼음판 밀어내기: 둥근 얼음판 위에서 다 같이 쭈욱 미끄러지며 부딪힌다. 판이 점점 줄어든다.
// 떨어지면 풍덩! 탈락. 마지막까지 버틴 사람이 승리.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, ring, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";

const CX = 240, CY = 158, SQ = 0.5;

export default {
  id: "sumo",
  name: "얼음판 밀어내기",
  desc: "미끌미끌 얼음판! 밀려 떨어지면 풍덩",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: false,
  min: 2,
  max: 20,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#2a6ab8"));
    p.ellipse(12, 14, 11, 6, hex("#d8f4ff"));
    p.ellipse(12, 13, 9, 4, hex("#ffffff"));
    p.circle(8, 10, 2, hex("#ff5a5a"));
    p.circle(15, 11, 2, hex("#3f8cff"));
  },
  create(ctx) {
    const R = ctx.rng;
    let rad = Math.min(170, 70 + ctx.N * 7), trad = rad, cracks = [];
    const actors = ctx.people.map((per) => new Actor(per, CX, CY));
    ring(actors.length, CX, CY, rad * 0.6, rad * 0.6 * SQ).forEach(([x, y], i) => {
      const a = actors[i];
      a.x = x;
      a.y = y;
      a.vx = a.vy = 0;
      a.on = true;
      a.mass = R.range(0.85, 1.2);
    });
    let shoving = false, splashes = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#0a2a5a", "#0e3470", "#123e80", "#16488c"]);
      for (let i = 0; i < 120; i++) p.rect((i * 89) % 480, (i * 37) % 270, R.int(3, 8), 1, hex("#3a7ac0"), 0.6);
    });
    const inside = (a) => Math.hypot(a.x - CX, (a.y - CY) / SQ) < rad - 4;

    return {
      bg,
      update(dt) {
        rad += (trad - rad) * Math.min(1, dt * 2);
        const live = actors.filter((a) => a.on);
        for (const a of live) {
          if (shoving && R.chance(dt * 2.2)) {
            // 아무 쪽으로나 돌진
            const t = R.pick(live.filter((b) => b !== a)) ?? a;
            const dx = t.x - a.x, dy = (t.y - a.y) / SQ, d = Math.hypot(dx, dy) || 1;
            const f = R.range(70, 150);
            a.vx += (dx / d) * f;
            a.vy += (dy / d) * f * SQ;
            a.running = true;
          }
          a.x += a.vx * dt;
          a.y += a.vy * dt;
          a.vx *= Math.exp(-1.2 * dt);
          a.vy *= Math.exp(-1.2 * dt);
          if (Math.abs(a.vx) > 4) a.flip = a.vx < 0;
          a.running = Math.hypot(a.vx, a.vy) > 30;
          if (!inside(a) && !a.falling) {
            a.falling = true;
          }
        }
        // 충돌 (튕겨나가기)
        for (let i = 0; i < live.length; i++)
          for (let j = i + 1; j < live.length; j++) {
            const a = live[i], b = live[j];
            const dx = b.x - a.x, dy = (b.y - a.y) / SQ, d = Math.hypot(dx, dy), m = 14;
            if (d < m && d > 0.01) {
              const nx = dx / d, ny = dy / d, o = (m - d) / 2;
              a.x -= nx * o;
              a.y -= ny * o * SQ;
              b.x += nx * o;
              b.y += ny * o * SQ;
              const rv = (b.vx - a.vx) * nx + (b.vy / SQ - a.vy / SQ) * ny;
              if (rv < 0) {
                const imp = (-1.8 * rv) / (1 / a.mass + 1 / b.mass);
                a.vx -= (imp / a.mass) * nx;
                a.vy -= (imp / a.mass) * ny * SQ;
                b.vx += (imp / b.mass) * nx;
                b.vy += (imp / b.mass) * ny * SQ;
                if (-rv > 60) {
                  sfx.play(R.chance(0.5) ? "hit1" : "hit2", { vol: Math.min(0.4, -rv / 400), rate: R.range(1, 1.4) });
                  a.expr = b.expr = "shock";
                  if (-rv > 140) ctx.fx.add("hitspark", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 10, size: 0.6 });
                }
              }
            }
          }
        for (const a of actors) a.update(dt);
        for (const c of cracks) c.t += dt;
      },
      draw(p, frame) {
        // 얼음판
        softEllipse(p, CX, CY + 8, rad + 2, (rad + 2) * SQ, hex("#000000"), 0.25);
        p.ellipse(CX, CY + 4, rad, rad * SQ, hex("#8ac8e8"));
        p.ellipse(CX, CY, rad, rad * SQ, hex("#d8f4ff"));
        p.ellipse(CX - rad * 0.2, CY - rad * 0.1, rad * 0.5, rad * SQ * 0.4, hex("#ecfaff"));
        for (const c of cracks) p.line(c.x0, c.y0, c.x1, c.y1, hex("#6aa8d0"));
        p.ring(CX, CY, rad, 1, WHITE);
        ctx.fx.drawBack(frame);
        const list = actors.filter((a) => !a.gone).sort((a, b) => a.y - b.y);
        for (const a of list) a.draw(p, { tagSize: 7 });
      },
      drawUI(u) {
        text(u, `남은 사람 ${actors.filter((a) => a.on).length}`, 240, 6, WHITE, { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("밀려나면 탈락! 판은 점점 작아져요");
        await ctx.prompt("밀어내기 시작!");
        sfx.play("whistle", { vol: 0.5 });
        shoving = true;
        ctx.tension(1);
        let shrinkT = 0;
        const t0 = ctx.t;
        while (!ctx.decided) {
          await ctx.until(() => actors.some((a) => a.on && a.falling) || ctx.t - t0 > shrinkT + 3);
          const fallen = actors.filter((a) => a.on && a.falling);
          if (!fallen.length) {
            // 판 줄이기
            shrinkT = ctx.t - t0;
            const live = actors.filter((a) => a.on).length;
            trad = Math.max(30 + live * 6, trad * 0.88);
            sfx.play("expD", { vol: 0.25, rate: 1.6 });
            ctx.shake(2, 0.3);
            for (let k = 0; k < 3; k++) {
              const a = R.range(0, TAU);
              cracks.push({ x0: CX + Math.cos(a) * trad * 0.9, y0: CY + Math.sin(a) * trad * 0.9 * SQ, x1: CX + Math.cos(a + 0.3) * trad * 0.7, y1: CY + Math.sin(a + 0.3) * trad * 0.7 * SQ, t: 0 });
            }
            if (cracks.length > 12) cracks.splice(0, 3);
            continue;
          }
          // 풍덩!
          for (const v of fallen) {
            if (ctx.decided) break;
            v.on = false;
            v.vx *= 0.3;
            v.vy *= 0.3;
            v.expr = "dead";
            sfx.play("fall2", { vol: 0.4 });
            ctx.slowmo(0.35, 0.6);
            await ctx.wait(0.15);
            ctx.fx.add("splash", { x: v.x, y: v.y + 6, size: 0.9 });
            sfx.play("expS2", { vol: 0.35, rate: 0.8 });
            v.gone = true;
            ctx.shake(3, 0.2);
            const pos = ctx.out(v.person.id);
            if (actors.filter((a) => a.on).length <= 2) ctx.tension(2);
            await reveal(ctx, pos, v.x, v.y - 26);
            await ctx.wait(0.3);
          }
        }
        shoving = false;
        ctx.tension(0);
        for (const a of actors) if (a.on) (a.pose = "cheer"), (a.expr = "happy"), (a.vx = a.vy = 0);
        await ctx.wait(0.4);
      },
    };
  },
};
