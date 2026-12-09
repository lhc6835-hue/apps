// 큐피드의 화살: 하늘의 큐피드가 하트 조준점을 이리저리 옮기다 슝! 맞은 사람끼리 짝이 된다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";
import { TEAM_COLORS } from "../engine/session.js";

function heart(p, x, y, r, c, a = 1) {
  p.circle(x - r * 0.5, y - r * 0.2, r * 0.6, c, a);
  p.circle(x + r * 0.5, y - r * 0.2, r * 0.6, c, a);
  p.tri(x - r * 1.08, y, x + r * 1.08, y, x, y + r * 1.1, c, a);
}

export default {
  id: "cupid",
  name: "큐피드의 화살",
  desc: "하트 화살에 맞은 두 사람은 오늘의 짝꿍!",
  kind: "single",
  cats: ["pair", "team", "win", "order", "seat"],
  hot: true,
  min: 2,
  max: 30,
  icon(p) {
    heart(p, 12, 11, 8, hex("#ff4a7a"));
    p.line(2, 21, 21, 2, hex("#c8a060"));
    p.tri(21, 2, 16, 3, 20, 7, hex("#ffffff"));
  },
  create(ctx) {
    const R = ctx.rng, S = ctx.session;
    const isPair = S.cat.id === "pair", isTeam = S.cat.id === "team";
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, 240, 180)]));
    let field = [], aim = { x: 240, y: 160, tx: 240, ty: 160, on: 0 }, cupid = { x: 240, y: 46, t: 0 }, arrow = null, couples = [], hit = [];
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 140, ["#ff9ac0", "#ffb0cc", "#ffc8da", "#ffe0ea"]);
      for (const [x, y, r] of [[60, 40, 18], [90, 46, 14], [380, 30, 20], [410, 38, 15], [250, 60, 12]]) {
        p.circle(x, y, r, hex("#fff4f8"));
        p.circle(x + r * 0.7, y + 3, r * 0.7, hex("#fff4f8"));
      }
      vgrad(p, 0, 120, 480, 150, ["#8ad87a", "#7acc6a", "#6abe5a", "#5aae4a"]);
      for (let i = 0; i < 70; i++) {
        const x = (i * 137) % 480, y = 128 + ((i * 61) % 130);
        heart(p, x, y, 1.6, hex(i % 2 ? "#ff7aa0" : "#ffffff"));
      }
    });
    const layout = () => {
      field = ctx.remaining.map((per) => actors.get(per.id));
      const n = field.length, cols = Math.min(n, n > 18 ? 9 : n > 8 ? 6 : 4);
      grid(n, 240, 182, 380, Math.ceil(n / cols) * 34, cols).forEach(([x, y], i) => {
        field[i].tx = x + R.range(-6, 6);
        field[i].ty = y + 8;
      });
    };

    return {
      bg,
      update(dt) {
        cupid.t += dt;
        cupid.x += (aim.x - cupid.x) * Math.min(1, dt * 1.5);
        for (const a of actors.values()) {
          if (a.tx !== undefined) {
            const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
            a.running = d > 3;
            if (d > 0.5) {
              a.x += (dx / d) * Math.min(d, 110 * dt);
              a.y += (dy / d) * Math.min(d, 110 * dt);
              if (Math.abs(dx) > 1) a.flip = dx < 0;
            }
          }
          a.update(dt);
        }
        aim.x += (aim.tx - aim.x) * Math.min(1, dt * (aim.k ?? 14));
        aim.y += (aim.ty - aim.y) * Math.min(1, dt * (aim.k ?? 14));
        if (arrow) {
          arrow.t += dt / arrow.dur;
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        // 커플 하트 줄
        for (const c of couples) {
          if (c.length < 2) continue;
          const [a, b] = c;
          const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - 34 + Math.sin(ctx.t * 4) * 2;
          heart(p, mx, my, 5, hex("#ff4a7a"));
          p.px(mx - 2, my - 2, WHITE);
        }
        const list = [...actors.values()].filter((a) => a.tx !== undefined).sort((a, b) => a.y - b.y);
        for (const a of list) {
          a.draw(p, { tagSize: 7 });
          if (a.mark) heart(p, a.x, a.y - 26 + Math.sin(ctx.t * 5 + a.x) * 1.5, 3, hex(a.mark));
        }
        // 조준점
        if (aim.on > 0) {
          const r = 9 + Math.sin(ctx.t * 12) * 1;
          heart(p, aim.x, aim.y - 12, r * 0.55, hex("#ff2a6a"), 0.35);
          p.ring(aim.x, aim.y - 10, r + 4, 1, hex("#ff2a6a"));
          p.line(aim.x - r - 8, aim.y - 10, aim.x - r, aim.y - 10, hex("#ff2a6a"));
          p.line(aim.x + r, aim.y - 10, aim.x + r + 8, aim.y - 10, hex("#ff2a6a"));
        }
        // 큐피드
        const cx = cupid.x, cy = cupid.y + Math.sin(cupid.t * 3) * 4, fl = Math.sin(cupid.t * 18) > 0;
        for (const sd of [-1, 1]) {
          p.ellipse(cx + sd * 9, cy - 3 + (fl ? -2 : 1), 6, fl ? 4 : 3, WHITE);
          p.ellipse(cx + sd * 9, cy - 3 + (fl ? -2 : 1), 4, 2, hex("#ffe0ea"));
        }
        p.circle(cx, cy + 4, 5, hex("#ffd8b8"));
        p.circle(cx, cy - 4, 5, hex("#ffd8b8"));
        p.rect(cx - 4, cy - 10, 8, 3, hex("#ffe066"));
        p.px(cx - 2, cy - 4, INK);
        p.px(cx + 2, cy - 4, INK);
        p.px(cx - 3, cy - 2, hex("#ff8aa0"));
        p.px(cx + 3, cy - 2, hex("#ff8aa0"));
        p.rect(cx - 4, cy + 6, 8, 3, WHITE);
        // 활
        p.arc(cx + 8, cy + 4, 7, 1, -1.3, 1.3, hex("#c8a060"));
        p.line(cx + 10, cy - 2, cx + 10, cy + 10, WHITE);
        if (arrow) {
          const u = clamp(arrow.t), x = arrow.x0 + (arrow.x1 - arrow.x0) * u, y = arrow.y0 + (arrow.y1 - arrow.y0) * u - Math.sin(u * Math.PI) * 20;
          const ang = Math.atan2(arrow.y1 - arrow.y0 - Math.cos(u * Math.PI) * 20 * Math.PI, arrow.x1 - arrow.x0);
          const dx = Math.cos(ang), dy = Math.sin(ang);
          p.line(x - dx * 12, y - dy * 12, x, y, hex("#c8a060"));
          heart(p, x + dx * 2, y + dy * 2, 2.4, hex("#ff2a6a"));
          p.line(x - dx * 12 - 2, y - dy * 12 - 2, x - dx * 9, y - dy * 9, WHITE);
          p.glow(x, y, 10, hex("#ff4a7a"), 0.5);
        }
      },
      drawUI(u) {
        text(u, isPair ? `커플 ${couples.filter((c) => c.length === 2).length}쌍` : `남은 ${field.length}명`, 240, 6, hex("#7a1a3a"), { size: 9, align: "center", outline: hex("#ffffff") });
      },
      async script() {
        ctx.setStatus(isPair ? "화살에 연달아 맞은 두 사람이 짝꿍!" : "큐피드의 화살에 맞은 사람이 뽑혀요");
        let round = 0;
        while (!ctx.decided) {
          layout();
          await ctx.wait(0.5);
          await ctx.prompt(round === 0 ? "큐피드 출동!" : isPair && hit.length % 2 === 1 ? "짝을 찾아라!" : "다음 화살!");
          const fast = round >= 4 && field.length > 4;
          aim.on = 1;
          ctx.tension(1);
          let i = R.int(0, field.length - 1);
          const hops = (fast ? 8 : 14) + R.int(0, 6);
          for (let h = 0; h < hops; h++) {
            const u = h / hops;
            let j;
            do j = R.int(0, field.length - 1);
            while (field.length > 1 && j === i);
            i = j;
            aim.tx = field[i].x;
            aim.ty = field[i].y;
            aim.k = 8 + (1 - u) * 14;
            sfx.play("tick3", { vol: 0.3, rate: 1.2 + (1 - u) * 0.5 });
            await ctx.wait((fast ? 0.05 : 0.08) + u * u * (fast ? 0.2 : 0.45));
          }
          const tgt = field[i];
          tgt.expr = "shock";
          ctx.tension(2);
          await ctx.wait(fast ? 0.2 : 0.6);
          // 슝!
          arrow = { x0: cupid.x + 10, y0: cupid.y + 4, x1: tgt.x, y1: tgt.y - 12, t: 0, dur: fast ? 0.25 : 0.45 };
          sfx.play("laser2", { vol: 0.3, rate: 1.6 });
          ctx.slowmo(0.4, 0.4);
          await ctx.until(() => arrow.t >= 1);
          arrow = null;
          ctx.tension(0);
          aim.on = 0;
          ctx.fx.add("hearts", { x: tgt.x, y: tgt.y - 10, count: 9 });
          sfx.play("power2", { vol: 0.5, rate: 1.2 });
          ctx.flash(0.4, "#ffd0e0");
          tgt.white = 1;
          tgt.hop(160);
          tgt.expr = "happy";
          tgt.pose = "cheer";
          const pos = ctx.good(tgt.person.id), tone = ctx.toneFor(pos);
          tgt.mark = isTeam ? TEAM_COLORS[pos % (ctx.opts.teams ?? 2)] : "#ff4a7a";
          hit.push(tgt);
          await reveal(ctx, pos, tgt.x, tgt.y - 34);
          await ctx.wait(fast ? 0.4 : 0.9);
          tgt.pose = "idle";
          // 짝 완성: 둘이 손잡고 아래 벤치로
          if (isPair && hit.length % 2 === 0) {
            const a = hit[hit.length - 2], b = hit[hit.length - 1];
            const k = couples.length, x = 120 + (k % 6) * 56, y = 236 + Math.floor(k / 6) * 0;
            a.tx = x - 9;
            a.ty = y;
            b.tx = x + 9;
            b.ty = y;
            couples.push([a, b]);
            await ctx.until(() => Math.hypot(a.x - a.tx, a.y - a.ty) < 2 && Math.hypot(b.x - b.tx, b.y - b.ty) < 2);
            a.flip = false;
            b.flip = true;
            ctx.fx.add("hearts", { x, y: y - 20, count: 12 });
            sfx.play("fanfare1", { vol: 0.35 });
            if (!ctx.decided) await ctx.banner(`${a.person.name} ♥ ${b.person.name}`, `${couples.length}조 탄생!`, "#ff7aa0", { tone: "good", life: 1.2, wait: 1 });
          } else if (!isPair) {
            tgt.tx = undefined;
            ctx.fx.add("poof", { x: tgt.x, y: tgt.y });
            if (!ctx.decided) await roundBanner(ctx, tgt.person, pos);
          } else {
            // 짝 기다리는 중: 한쪽으로 비켜 서기
            tgt.tx = 240;
            tgt.ty = 118;
          }
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
