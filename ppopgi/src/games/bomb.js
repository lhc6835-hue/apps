// 폭탄 돌리기: 원으로 둘러선 사람들 사이로 심지 타는 폭탄이 점점 빨리 날아다닌다.
// 언제 터질지는 아무도 모른다. 터지면 그을린 채 날아가고, 남은 사람끼리 다음 폭탄.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, ring, reveal, roundBanner } from "./common.js";
import { bake, vgrad, woodFloor } from "../engine/bg.js";
import { Particles, P } from "../engine/core.js";

const CX = 240, CY = 160;

export default {
  id: "bomb",
  name: "폭탄 돌리기",
  desc: "치익… 점점 빨라지는 폭탄! 누구 손에서 터질까",
  kind: "elim",
  cats: ["penalty", "win", "order", "item"],
  hot: true,
  min: 2,
  max: 30,
  icon(p) {
    p.circle(11, 14, 8, hex("#2a2a3a"));
    p.circle(9, 12, 3, hex("#5a5a6a"));
    p.px(8, 11, hex("#ffffff"));
    p.rect(14, 4, 4, 4, hex("#6a6a7a"));
    p.line(17, 4, 20, 1, hex("#c8a060"));
    p.px(21, 1, hex("#ffe066"));
    p.px(22, 0, hex("#ff8a2a"));
    p.px(20, 0, hex("#ffffff"));
  },
  create(ctx) {
    const R = ctx.rng;
    let players = [];
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, CX, CY)]));
    const sparks = new Particles({ rng: R, sparks: ["#ffffff", "#ffe066", "#ff8a2a", "#e8343f"] });
    let bomb = null, holder = null, fuse = 0, fuseMax = 1, alarm = null, flight = null;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 120, ["#1a0e0a", "#24140e", "#2e1a12"]);
      woodFloor(p, 0, 90, 480, 180);
      p.glow(CX, CY, 180, hex("#ffb060"), 0.2);
      // 전등
      p.line(CX, 0, CX, 30, hex("#2a2a2a"));
      p.rect(CX - 10, 30, 20, 6, hex("#4a4a3a"));
      p.glow(CX, 40, 120, hex("#ffd890"), 0.25);
      p.ellipse(CX, CY + 4, 150, 50, hex("#000000"), 0.18);
    });
    const layout = () => {
      const n = players.length, rx = Math.min(170, 60 + n * 9), ry = Math.min(70, 28 + n * 3.5);
      ring(n, CX, CY, rx, ry, -Math.PI / 2 + 0.3).forEach(([x, y], i) => {
        const a = actors.get(players[i].id);
        a.tx = x;
        a.ty = y;
      });
    };
    const handPos = (a) => [a.x + (a.x < CX ? 7 : -7), a.y - a.z - 9];

    async function throwTo(to, dur) {
      const from = holder;
      const [x0, y0] = handPos(from), [x1, y1] = handPos(to);
      flight = { x0, y0, x1, y1, t: 0, dur, h: 30 + Math.hypot(x1 - x0, y1 - y0) * 0.25 };
      from.pose = "cheer";
      sfx.play("jump1", { vol: 0.25, rate: 1.3 + R.range(0, 0.3) });
      holder = null;
      await ctx.until(() => flight.t >= flight.dur);
      from.pose = "idle";
      from.expr = "normal";
      holder = to;
      flight = null;
      to.expr = "shock";
      to.shake = 0.15;
      sfx.play("tick3", { vol: 0.4, rate: 0.8 + (1 - fuse / fuseMax) * 0.8 });
    }

    return {
      bg,
      update(dt) {
        for (const a of actors.values()) {
          if (a.tx !== undefined && !a.blown) {
            a.x += (a.tx - a.x) * Math.min(1, dt * 4);
            a.y += (a.ty - a.y) * Math.min(1, dt * 4);
            a.flip = a.x > CX;
          }
          if (a.blown) {
            a.x += a.vx * dt;
            a.vx *= Math.exp(-1.5 * dt);
          }
          a.update(dt);
        }
        if (flight) flight.t += dt;
        if (bomb && fuse > 0) {
          fuse -= dt;
          const [bx, by] = bomb.pos();
          if (R.chance(dt * 40)) sparks.spawn(P.SPARK, bx + 4, by - 9, R.range(-60, 60), R.range(-110, -30), R.range(0.1, 0.3));
        }
        sparks.update(dt);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = [...actors.values()].filter((a) => a.tx !== undefined || a.blown).sort((a, b) => a.y - b.y);
        for (const a of list) a.draw(p, { tagSize: 7 });
        if (bomb) {
          const [x, y] = bomb.pos();
          const danger = 1 - fuse / fuseMax, blink = danger > 0.7 && Math.floor(ctx.t * (6 + danger * 16)) % 2 === 0;
          p.circle(x, y, 6, blink ? hex("#c8202a") : hex("#22222e"));
          p.circle(x - 2, y - 2, 2, blink ? hex("#ff8a8a") : hex("#5a5a6a"));
          p.px(x - 3, y - 3, WHITE);
          p.rect(x + 2, y - 8, 4, 3, hex("#6a6a7a"));
          // 심지 (남은 길이)
          const L = Math.max(1, 7 * (fuse / fuseMax));
          p.line(x + 4, y - 8, x + 4 + L * 0.6, y - 8 - L, hex("#c8a060"));
          const fx = x + 4 + L * 0.6, fy = y - 8 - L;
          p.px(fx, fy, WHITE);
          p.glow(fx, fy, 10, hex("#ff8a2a"), 0.8);
          if (blink) p.glow(x, y, 26, hex("#ff2020"), 0.4);
        }
        sparks.draw(p);
      },
      drawUI(u) {
        text(u, `남은 사람 ${players.length}`, 240, 6, WHITE, { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "폭탄이 터진 사람이 벌칙!" : "끝까지 안 터진 사람이 승리!");
        let round = 0;
        while (!ctx.decided) {
          players = ctx.remaining.slice();
          layout();
          await ctx.wait(0.6);
          await ctx.prompt(round === 0 ? "심지에 불 붙이기!" : "다음 폭탄!");
          holder = actors.get(players[R.int(0, players.length - 1)].id);
          fuseMax = fuse = R.range(6, 13) / Math.max(1, ctx.speed > 1 ? 1 : 1);
          bomb = { pos: () => (flight ? [flight.x0 + (flight.x1 - flight.x0) * (flight.t / flight.dur), flight.y0 + (flight.y1 - flight.y0) * (flight.t / flight.dur) - Math.sin(Math.PI * clamp(flight.t / flight.dur)) * flight.h] : holder ? handPos(holder) : [CX, CY]) };
          holder.expr = "shock";
          sfx.play("poweron", { vol: 0.5 });
          const hiss = sfx.play("vapor", { vol: 0.15, loop: true });
          ctx.tension(1);
          let warned = false;
          while (fuse > 0) {
            const danger = 1 - fuse / fuseMax;
            if (!warned && danger > 0.7) {
              warned = true;
              alarm = sfx.play("alarm", { vol: 0.25, loop: true });
              ctx.tension(2);
            }
            const hold = Math.max(0.05, 0.5 - danger * 0.42) * R.range(0.6, 1.3);
            await ctx.wait(Math.min(hold, Math.max(0.01, fuse)));
            if (fuse <= 0) break;
            const others = players.filter((x) => actors.get(x.id) !== holder);
            const to = actors.get(R.pick(others).id);
            const dur = Math.max(0.16, 0.42 - danger * 0.24);
            if (fuse < dur) {
              // 던지려는 순간 터짐!
              await ctx.wait(fuse);
              break;
            }
            await throwTo(to, dur);
          }
          hiss.stop();
          alarm?.stop();
          alarm = null;
          ctx.tension(0);
          // 쾅!
          const victim = holder;
          const [bx, by] = handPos(victim);
          bomb = null;
          ctx.fx.add("boom", { x: victim.x, y: victim.y, size: 1.5 });
          sfx.play("expL", { vol: 0.8 });
          sfx.play("expC", { vol: 0.5, delay: 0.1 });
          ctx.flash(1, "#fff0c0");
          ctx.shake(9, 0.7);
          ctx.hitstop(0.2);
          victim.tint = "#1a1418";
          victim.tintK = 0.75;
          victim.expr = "dead";
          victim.blown = true;
          victim.vx = (victim.x - CX) * 1.2;
          victim.hop(300);
          for (const a of actors.values()) if (a !== victim && !a.blown) (a.expr = "shock"), a.hop(90);
          await ctx.wait(0.5);
          const pos = ctx.out(victim.person.id);
          await reveal(ctx, pos, victim.x, victim.y - 40);
          const dz = ctx.fx.add("dizzy", { follow: () => [victim.x, victim.y - victim.z - 22] });
          await ctx.wait(1.4);
          for (const a of actors.values()) if (a !== victim && !a.blown) (a.expr = "happy"), (a.pose = "cheer");
          await ctx.wait(0.6);
          for (const a of actors.values()) if (!a.blown) a.pose = "idle";
          victim.tx = undefined;
          victim.gone = true;
          dz.stop();
          ctx.fx.add("poof", { x: victim.x, y: victim.y });
          if (!ctx.decided) await roundBanner(ctx, victim.person, pos);
          round++;
        }
        await ctx.wait(0.4);
      },
    };
  },
};
