// 풍선 펌프: 한 명씩 돌아가며 펌프질. 풍선이 점점 커지고 삐걱거리다… 펑! 터뜨린 사람이 탈락.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad, woodFloor } from "../engine/bg.js";

const BX = 240, BASE = 196;
const COLS = ["#ff4a6a", "#3f8cff", "#ffc93c", "#3ccf6e", "#b45cff", "#ff8a2a"];

export default {
  id: "balloon",
  name: "풍선 펌프",
  desc: "돌아가며 펌프질! 풍선을 터뜨린 사람이 걸려요",
  kind: "elim",
  cats: ["penalty", "win", "order", "item"],
  hot: true,
  min: 2,
  max: 24,
  icon(p) {
    p.circle(12, 9, 8, hex("#ff4a6a"));
    p.circle(9, 6, 2, hex("#ffa0b0"));
    p.tri(10, 17, 14, 17, 12, 19, hex("#c8304a"));
    p.line(12, 19, 12, 23, hex("#ffffff"));
  },
  create(ctx) {
    const R = ctx.rng;
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, BX, 230)]));
    let line = [], size = 0, target = 0, wob = 0, col = hex(COLS[0]), pumpY = 0, cur = null, popped = false, shreds = [];
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 200, ["#2a3a6a", "#3a4a7a", "#4a5a8a"]);
      // 파티 가랜드
      for (let x = 0; x < 480; x += 16) {
        p.line(x, 14 + Math.sin(x * 0.04) * 6, x + 16, 14 + Math.sin((x + 16) * 0.04) * 6, hex("#e8e0d0"));
        p.tri(x + 2, 14 + Math.sin(x * 0.04) * 6, x + 12, 14 + Math.sin(x * 0.04) * 6, x + 7, 24 + Math.sin(x * 0.04) * 6, hex(COLS[(x / 16) % COLS.length]));
      }
      woodFloor(p, 0, 200, 480, 70);
      // 탁자
      p.rect(BX - 50, BASE + 4, 100, 6, hex("#c8a070"));
      p.rect(BX - 50, BASE + 4, 100, 2, hex("#e8c890"));
      p.rect(BX - 44, BASE + 10, 4, 20, hex("#8a6a40"));
      p.rect(BX + 40, BASE + 10, 4, 20, hex("#8a6a40"));
    });
    const layout = () => {
      // 아래쪽 반원 + 현재 차례는 펌프 옆
      const n = line.length;
      line.forEach((a, i) => {
        const u = n === 1 ? 0.5 : i / (n - 1);
        const ang = Math.PI * (0.05 + 0.9 * u);
        a.tx = BX - Math.cos(ang) * Math.min(220, 90 + n * 8);
        a.ty = 236 + Math.sin(ang) * 14 - 8;
      });
    };
    const R0 = () => 6 + size * 54;

    return {
      bg,
      update(dt) {
        size += (target - size) * Math.min(1, dt * 8);
        wob = Math.max(0, wob - dt * 2);
        pumpY *= Math.exp(-10 * dt);
        for (const a of actors.values()) {
          if (a.tx !== undefined) {
            a.x += (a.tx - a.x) * Math.min(1, dt * 6);
            a.y += (a.ty - a.y) * Math.min(1, dt * 6);
          }
          a.update(dt);
        }
        for (const s of shreds) {
          s.vy += 300 * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.r += s.vr * dt;
          s.life -= dt;
        }
        shreds = shreds.filter((s) => s.life > 0);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        // 펌프
        const px = BX + 34;
        p.rect(px - 5, BASE - 26, 10, 30, hex("#5a6a8a"));
        p.rect(px - 5, BASE - 26, 3, 30, hex("#8a9aba"));
        const hy = BASE - 34 - (1 - pumpY) * 0 + pumpY * 12;
        p.rect(px - 1, hy, 2, BASE - 26 - hy, hex("#c8c8d8"));
        p.rect(px - 9, hy - 3, 18, 4, hex("#2a2a3a"));
        // 호스
        p.line(px, BASE + 2, BX, BASE + 2, hex("#2a2a3a"));
        // 풍선
        if (!popped) {
          const r = R0(), w = Math.sin(ctx.t * 40) * wob * 2, cy = BASE - 6 - r;
          const danger = clamp(size - 0.55) / 0.45;
          p.line(BX, BASE + 2, BX, cy + r + 2, hex("#c8304a"));
          p.tri(BX - 3, cy + r + 3, BX + 3, cy + r + 3, BX, cy + r - 1, scale(col, 0.7));
          p.ellipse(BX + w, cy, r + w * 0.5, r * 1.08 - w * 0.3, scale(col, 0.7));
          p.ellipse(BX + w - 1, cy - 1, r - 1 + w * 0.5, r * 1.08 - 2, col);
          // 늘어나서 얇아지는 느낌: 크면 밝아짐
          if (danger > 0) softEllipse(p, BX + w - 1, cy - 1, (r - 2) * 0.9, r * 0.95, WHITE, 0.15 * danger);
          p.ellipse(BX - r * 0.35, cy - r * 0.45, r * 0.18, r * 0.28, mix(col, WHITE, 0.7));
          if (danger > 0.5) for (let k = 0; k < 3; k++) {
            const a = ctx.t * 2 + k * 2.1;
            p.line(BX + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.6, BX + Math.cos(a + 0.3) * r * 0.8, cy + Math.sin(a + 0.3) * r * 0.8, mix(col, WHITE, 0.5), 0.5);
          }
        }
        for (const s of shreds) {
          p.rect(s.x, s.y, s.w, 2, s.c);
        }
        const list = [...actors.values()].filter((a) => a.tx !== undefined).sort((a, b) => a.y - b.y);
        for (const a of list) a.draw(p, { tagSize: 7 });
      },
      drawUI(u) {
        text(u, `남은 사람 ${line.length}`, 240, 34, WHITE, { size: 9, align: "center", outline: INK });
        if (cur) text(u, `${cur.person.name} 차례`, 240, 46, GOLD[3], { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(ctx.cat.id === "penalty" ? "풍선을 터뜨린 사람이 벌칙!" : "풍선을 터뜨리면 탈락!");
        let round = 0;
        while (!ctx.decided) {
          line = ctx.remaining.map((per) => actors.get(per.id));
          layout();
          popped = false;
          size = target = 0;
          col = hex(COLS[round % COLS.length]);
          // 몇 번째 펌프에서 터질지 (사람 수에 비례, 매번 랜덤)
          const limit = R.int(Math.max(3, line.length), line.length * 4 + 3);
          let pumps = 0, ti = R.int(0, line.length - 1);
          await ctx.wait(0.5);
          await ctx.prompt(round === 0 ? "펌프질 시작!" : "새 풍선!");
          ctx.tension(1);
          while (true) {
            cur = line[ti % line.length];
            const fast = line.length > 5 && size < 0.45;
            // 펌프 앞으로
            const home = [cur.tx, cur.ty];
            cur.tx = BX + 50;
            cur.ty = BASE + 30;
            cur.flip = true;
            await ctx.wait(fast ? 0.18 : 0.35);
            // 1~3번 펌프
            const n = R.int(1, 3);
            let pop = false;
            for (let k = 0; k < n; k++) {
              pumpY = 1;
              cur.pose = "cheer";
              pumps++;
              target = Math.min(1, pumps / limit);
              wob = 0.3 + size;
              sfx.play("puff2", { vol: 0.35, rate: 0.7 + size * 0.8 });
              sfx.play("vapor", { vol: 0.12, rate: 1 + size });
              if (size > 0.6) {
                sfx.play("inter3", { vol: 0.15 + size * 0.2, rate: 0.6 + R.range(0, 0.4) }); // 삐걱
                ctx.shake(size * 2, 0.1);
              }
              if (pumps >= limit) {
                pop = true;
                break;
              }
              await ctx.wait(fast ? 0.22 : 0.3 + size * 0.5);
              cur.pose = "idle";
              await ctx.wait(fast ? 0.05 : 0.1 + size * 0.3);
            }
            if (size > 0.65) ctx.tension(2);
            if (pop) break;
            cur.pose = "idle";
            cur.expr = size > 0.6 ? "happy" : "normal";
            cur.tx = home[0];
            cur.ty = home[1];
            cur.flip = false;
            ti++;
            await ctx.wait(fast ? 0.1 : 0.25);
            cur.expr = "normal";
          }
          // 터짐 직전 정적
          ctx.slowmo(0.25, 0.5);
          wob = 1.5;
          await ctx.wait(0.25);
          popped = true;
          const r = R0();
          for (let k = 0; k < 18; k++) {
            const a = R.range(0, TAU), v = R.range(80, 220);
            shreds.push({ x: BX + Math.cos(a) * r * 0.6, y: BASE - 6 - r + Math.sin(a) * r * 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, r: 0, vr: R.range(-10, 10), w: R.int(2, 4), c: R.chance(0.5) ? col : scale(col, 0.7), life: R.range(0.8, 1.4) });
          }
          ctx.fx.add("hitspark", { x: BX, y: BASE - 6 - r, size: 2 });
          sfx.play("expM2", { vol: 0.8 });
          sfx.play("expS", { vol: 0.6 });
          ctx.flash(0.9);
          ctx.shake(8, 0.5);
          ctx.hitstop(0.18);
          ctx.tension(0);
          cur.expr = "dead";
          cur.pose = "down";
          for (const a of line) if (a !== cur) (a.expr = "shock"), a.hop(100);
          await ctx.wait(0.5);
          const pos = ctx.out(cur.person.id);
          await reveal(ctx, pos, cur.x, cur.y - 34);
          await ctx.wait(1);
          for (const a of line) if (a !== cur) (a.expr = "happy"), (a.pose = "idle");
          ctx.fx.add("poof", { x: cur.x, y: cur.y });
          cur.tx = undefined;
          cur.gone = true;
          const loser = cur;
          cur = null;
          if (!ctx.decided) await roundBanner(ctx, loser.person, pos);
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
