// 병 돌리기: 둥글게 앉은 사람들 가운데서 병이 핑그르르. 느려지다… 아슬아슬하게 넘어가거나 멈춘다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, ring, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";

const CX = 240, CY = 148;
const wrap = (x) => ((x % TAU) + TAU) % TAU;

export default {
  id: "bottle",
  name: "병 돌리기",
  desc: "가운데 병이 가리키는 사람! 아슬아슬 한 칸 더?",
  kind: "single",
  cats: ["penalty", "win", "pair", "order", "item", "team"],
  hot: false,
  min: 2,
  max: 24,
  icon(p) {
    p.circle(12, 12, 10, hex("#3a6a3a"));
    p.rect(5, 10, 10, 5, hex("#3ccf6e"));
    p.rect(15, 11, 5, 3, hex("#3ccf6e"));
    p.rect(20, 11, 2, 3, hex("#c8a060"));
    p.rect(6, 11, 3, 1, hex("#a8ffc8"));
  },
  create(ctx) {
    const R = ctx.rng;
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, CX, CY)]));
    let seats = [], ang = -Math.PI / 2, vel = 0, glowA = 0, fric = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#1a1020", "#22142a", "#2a1834"]);
      // 러그
      p.ellipse(CX, CY + 4, 200, 100, hex("#5a1a2a"));
      p.ellipse(CX, CY + 4, 190, 94, hex("#7a2a3a"));
      p.ellipse(CX, CY + 4, 170, 82, hex("#8a3444"));
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * TAU;
        p.circle(CX + Math.cos(a) * 180, CY + 4 + Math.sin(a) * 88, 2, hex("#e8c070"));
      }
      p.glow(CX, CY, 140, hex("#ffb070"), 0.18);
      // 촛불들
      for (const [x, y] of [[40, 40], [440, 40], [30, 240], [450, 240]]) {
        p.rect(x - 2, y - 8, 4, 10, hex("#f0e0c0"));
        p.glow(x, y - 12, 30, hex("#ffb040"), 0.5);
        p.px(x, y - 11, hex("#ffe066"));
      }
    });
    const layout = () => {
      seats = ctx.remaining.map((per) => actors.get(per.id));
      const n = seats.length;
      ring(n, CX, CY, Math.min(170, 70 + n * 6), Math.min(86, 34 + n * 3), -Math.PI / 2).forEach(([x, y, a], i) => {
        const s = seats[i];
        s.tx = x;
        s.ty = y + 10;
        s.a0 = Math.atan2((y - CY) * 2, x - CX); // 병 기준 각도 (타원 보정)
        s.pose = "sit";
        s.flip = x > CX;
      });
    };
    const pointed = () => {
      let best = null, bd = 9;
      for (const s of seats) {
        let d = Math.abs(wrap(ang - s.a0 + Math.PI) - Math.PI);
        if (d < bd) (bd = d), (best = s);
      }
      return best;
    };

    return {
      bg,
      update(dt) {
        vel *= Math.exp(-fric * dt);
        ang += vel * dt;
        for (const a of actors.values()) {
          if (a.tx !== undefined) {
            a.x += (a.tx - a.x) * Math.min(1, dt * 5);
            a.y += (a.ty - a.y) * Math.min(1, dt * 5);
          }
          a.update(dt);
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = seats.slice().sort((a, b) => a.y - b.y);
        const back = list.filter((s) => s.y < CY + 8), front = list.filter((s) => s.y >= CY + 8);
        for (const s of back) s.draw(p, { tagSize: 7 });
        // 병 (위에서 본 모습, 타원 평면에 눕힘)
        const L = 24, cx = Math.cos(ang), sy = Math.sin(ang) * 0.5;
        softEllipse(p, CX + 2, CY + 3, 18, 7, hex("#000000"), 0.3);
        const pt = (u, w) => [CX + cx * u - (-sy) * w, CY + sy * u + cx * w * 0.5];
        // 몸통
        for (let u = -L; u <= L * 0.25; u += 1) {
          const [x, y] = pt(u, 0);
          p.circle(x, y, 4, hex("#2a8a4a"));
        }
        for (let u = L * 0.25; u <= L; u += 1) {
          const [x, y] = pt(u, 0);
          p.circle(x, y, 2, hex("#2a8a4a"));
        }
        for (let u = -L + 2; u <= L * 0.2; u += 2) {
          const [x, y] = pt(u, -1.5);
          p.px(x, y - 1, hex("#a8ffc8"));
        }
        const [hx, hy] = pt(L + 1, 0);
        p.circle(hx, hy, 2, hex("#c8a060"));
        const [lx, ly] = pt(-L * 0.4, 0);
        p.rect(lx - 3, ly - 2, 6, 4, hex("#f0e0c0"));
        if (glowA > 0) p.glow(hx, hy, 16, hex("#ffe066"), glowA);
        for (const s of front) s.draw(p, { tagSize: 7 });
      },
      drawUI(u) {
        text(u, `${seats.length}명`, 240, 6, WHITE, { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("병 입구가 가리키는 사람이 뽑혀요");
        let round = 0;
        while (!ctx.decided) {
          layout();
          await ctx.wait(0.6);
          await ctx.prompt(round === 0 ? "병 돌리기!" : "한 번 더 돌리기!");
          const fast = round >= (ctx.session.full ? 2 : 3) && seats.length > 4;
          vel = R.range(16, 22) * (R.chance(0.5) ? 1 : -1);
          sfx.play("whistle", { vol: 0.3, rate: 1.5 });
          ctx.tension(1);
          let last = null, ticks = 0;
          fric = fast ? 1.6 : R.range(0.75, 1);
          await ctx.until(() => {
            const pnt = pointed();
            if (pnt !== last) {
              last = pnt;
              ticks++;
              sfx.play("tick", { vol: 0.25, rate: 0.9 + Math.min(1, Math.abs(vel) / 20) });
              if (Math.abs(vel) < 3) pnt.shake = 0.3;
            }
            if (Math.abs(vel) < 2.2) ctx.tension(2);
            return Math.abs(vel) < 0.25;
          });
          vel = 0;
          fric = 0;
          const pick = pointed();
          ctx.tension(2);
          // 아슬아슬: 경계 근처면 잠깐 멈칫 후 한 칸 툭
          const d = Math.abs(wrap(ang - pick.a0 + Math.PI) - Math.PI);
          ang = pick.a0 + wrap(ang - pick.a0 + Math.PI) - Math.PI;
          ctx.focus(pick.x, pick.y - 20, fast ? 1.5 : 1.9);
          if (!fast) {
            pick.expr = "shock";
            const roll = sfx.drumroll(0.9, { vol: 0.3 });
            for (let k = 0; k < 9; k++) {
              ang += (pick.a0 - ang) * 0.12 * (d > 0.15 ? 0.3 : 1);
              await ctx.wait(0.1);
            }
            roll.stop();
          }
          const fin = pointed();
          ctx.tension(0);
          glowA = 0.8;
          const pos = ctx.chosen(fin.person.id), tone = ctx.toneFor(pos);
          ctx.flash(0.6);
          sfx.play("door2", { vol: 0.35, rate: 0.8 });
          fin.pose = tone === "good" ? "cheer" : "idle";
          fin.expr = tone === "bad" ? "sad" : tone === "good" ? "happy" : "normal";
          fin.hop(150);
          for (const s of seats) if (s !== fin) s.expr = tone === "bad" ? "happy" : "shock";
          if (ctx.cat.id === "pair" && pos % 2 === 1) ctx.fx.add("hearts", { x: fin.x, y: fin.y - 20 });
          await reveal(ctx, pos, fin.x, fin.y - 34);
          await ctx.wait(fast ? 0.5 : 1.2);
          glowA = 0;
          ctx.resetCam();
          fin.tx = undefined;
          fin.gone = true;
          ctx.fx.add("poof", { x: fin.x, y: fin.y });
          for (const s of seats) (s.expr = "normal"), (s.pose = "sit");
          if (!ctx.decided) await roundBanner(ctx, fin.person, pos);
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
