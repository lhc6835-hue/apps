// 사다리 타기: 가로줄이 하나씩 생겨나고, 캐릭터가 직접 사다리를 따라 걸어 내려가며 자기 색 길을 남긴다.
// 도착하면 아래 카드가 뒤집혀 결과 공개. 위의 캐릭터를 눌러 누가 먼저 갈지 고를 수도 있다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal } from "./common.js";
import { bake, vgrad, panel } from "../engine/bg.js";
import { slotsFor } from "../engine/session.js";

const TOP = 66, BOT = 206, CARD_Y = 214;

export default {
  id: "ladder",
  name: "사다리 타기",
  desc: "가로줄을 따라 내려가면… 카드 뒤에 숨은 결과는?",
  kind: "hidden",
  cats: ["win", "penalty", "order", "seat", "team", "pair", "item"],
  hot: true,
  min: 2,
  max: 16,
  icon(p) {
    for (const x of [4, 12, 20]) p.rect(x, 2, 2, 18, hex("#e8e0d0"));
    p.rect(5, 6, 8, 2, hex("#e8e0d0"));
    p.rect(13, 11, 8, 2, hex("#e8e0d0"));
    p.rect(5, 15, 8, 2, hex("#e8e0d0"));
    p.rect(3, 20, 4, 3, hex("#ffc93c"));
    p.rect(11, 20, 4, 3, hex("#e8343f"));
    p.rect(19, 20, 4, 3, hex("#3f8cff"));
    p.line(5, 2, 5, 6, hex("#ff4a5a"));
    p.line(5, 7, 13, 7, hex("#ff4a5a"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const people = shuffle(ctx.people, R);
    const span = Math.min(400, (n - 1) * 64), x0 = 240 - span / 2;
    const xs = people.map((_, i) => (n === 1 ? 240 : x0 + (i * span) / (n - 1)));
    // 가로줄
    const levels = 13, rungs = [];
    const has = (g, l) => rungs.some((r) => r.g === g && r.l === l);
    for (let l = 0; l < levels; l++)
      for (let g = 0; g < n - 1; g++) if (!has(g - 1, l) && R.chance(n <= 3 ? 0.5 : 0.36)) rungs.push({ g, l, y: TOP + 10 + l * ((BOT - TOP - 20) / (levels - 1)), shown: 0 });
    for (let g = 0; g < n - 1; g++)
      if (!rungs.some((r) => r.g === g)) {
        const free = [...Array(levels).keys()].filter((l) => !has(g - 1, l) && !has(g + 1, l));
        const l = free.length ? R.pick(free) : 0;
        rungs.push({ g, l, y: TOP + 10 + l * ((BOT - TOP - 20) / (levels - 1)), shown: 0 });
      }
    rungs.sort((a, b) => a.y - b.y || a.g - b.g);
    const pathOf = (col) => {
      const pts = [[xs[col], TOP - 4]];
      let c = col;
      for (const r of rungs) {
        if (r.g === c) {
          pts.push([xs[c], r.y], [xs[c + 1], r.y]);
          c++;
        } else if (r.g === c - 1) {
          pts.push([xs[c], r.y], [xs[c - 1], r.y]);
          c--;
        }
      }
      pts.push([xs[c], BOT + 4]);
      return { pts, end: c };
    };
    const slots = shuffle(slotsFor(ctx.session), R);
    const cards = slots.map((s, i) => ({ slot: s, flip: 0, open: false, owner: null }));
    const actors = people.map((per, i) => {
      const a = new Actor(per, xs[i], TOP - 8);
      a.col = i;
      a.state = "wait";
      a.trail = [];
      return a;
    });
    let walking = null, chosenNext = null, building = true;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#16243a", "#1c2e48", "#223856", "#1c2e48"]);
      p.rect(20, TOP - 34, 440, 2, hex("#3a5070"));
      panel(p, 14, 42, 452, 222, { bg: "#14203a", hi: "#2e4466", lo: "#0c1628" });
    });
    const walk = (a) =>
      new Promise((res) => {
        const { pts, end } = pathOf(a.col);
        let seg = 0, d = 0;
        a.state = "walk";
        a.running = true;
        const lp = sfx.play("ladder", { vol: 0.18, loop: true, rate: 1.4 });
        walking = {
          a,
          update(dt) {
            let mv = 170 * dt;
            while (mv > 0 && seg < pts.length - 1) {
              const [x1, y1] = pts[seg], [x2, y2] = pts[seg + 1], L = Math.hypot(x2 - x1, y2 - y1) || 0.001;
              const left = L - d;
              if (mv < left) {
                d += mv;
                mv = 0;
              } else {
                mv -= left;
                seg++;
                d = 0;
                if (seg < pts.length - 1 && pts[seg][1] === pts[seg + 1][1]) sfx.play("tick3", { vol: 0.25, rate: 1.4 });
              }
              const [ax, ay] = pts[Math.min(seg, pts.length - 1)], [bx, by] = pts[Math.min(seg + 1, pts.length - 1)];
              const Lc = Math.hypot(bx - ax, by - ay) || 1, u = Math.min(1, d / Lc);
              a.x = ax + (bx - ax) * u;
              a.y = ay + (by - ay) * u + 8;
              a.flip = bx < ax;
            }
            a.trail.push([a.x, a.y - 8]);
            if (seg >= pts.length - 1) {
              lp.stop();
              a.running = false;
              walking = null;
              res(end);
            }
          },
        };
      });

    return {
      bg,
      update(dt) {
        walking?.update(dt);
        for (const a of actors) a.update(dt);
        for (const c of cards) c.flip += ((c.open ? 1 : 0) - c.flip) * Math.min(1, dt * 7);
      },
      onPointer(x, y) {
        if (walking || building) return false;
        const a = actors.find((a) => a.state === "wait" && Math.abs(a.x - x) < 14 && y > TOP - 40 && y < TOP + 6);
        if (a) {
          chosenNext = a;
          return false; // 버튼 대기도 함께 풀기
        }
        return false;
      },
      draw(p, frame) {
        // 세로줄
        for (const x of xs) {
          p.rect(x - 1, TOP - 4, 3, BOT - TOP + 8, hex("#3a4a66"));
          p.rect(x - 1, TOP - 4, 2, BOT - TOP + 8, hex("#e8e0d0"));
        }
        for (const r of rungs) {
          if (r.shown <= 0) continue;
          const xa = xs[r.g], xb = xa + (xs[r.g + 1] - xa) * r.shown;
          p.rect(xa, r.y - 1, xb - xa, 3, hex("#3a4a66"));
          p.rect(xa, r.y - 1, xb - xa, 2, hex("#e8e0d0"));
        }
        // 지나간 길
        for (const a of actors) {
          if (a.trail.length < 2) continue;
          const c = hex(a.person.color);
          for (let i = 1; i < a.trail.length; i++) {
            const [x1, y1] = a.trail[i - 1], [x2, y2] = a.trail[i];
            p.line(x1, y1, x2, y2, c);
            p.line(x1 + 1, y1, x2 + 1, y2, c);
          }
          if (a.state === "walk") p.glow(a.x, a.y - 8, 14, c, 0.5);
        }
        // 카드
        cards.forEach((c, i) => {
          const x = xs[i], w = Math.min(54, span / Math.max(1, n - 1) - 4 || 54), f = c.flip;
          const sx = Math.abs(Math.cos(f * Math.PI)) * (w / 2), faceUp = f > 0.5;
          const kind = c.slot.kind;
          const col = !faceUp ? hex("#3a3070") : kind === "win" ? GOLD[2] : kind === "lose" ? hex("#c8202a") : kind === "rank" ? hex("#3f8cff") : hex("#5a5a6a");
          p.rect(x - sx - 1, CARD_Y - 1, sx * 2 + 2, 26, INK);
          p.rect(x - sx, CARD_Y, sx * 2, 24, col);
          p.rect(x - sx, CARD_Y, sx * 2, 2, mix(col, WHITE, 0.4));
          if (sx > 6) {
            if (!faceUp) text(p, "?", x, CARD_Y + 5, hex("#c8c0ff"), { size: "b", align: "center" });
            else text(p, clip(c.slot.label, sx * 2 - 2, 9), x, CARD_Y + 6, WHITE, { size: 9, align: "center", outline: INK });
          }
          if (faceUp && c.owner) text(p, clip(c.owner.name, w + 6, 7), x, CARD_Y + 27, hex(c.owner.color), { size: 7, align: "center", outline: INK });
        });
        ctx.fx.drawBack(frame);
        for (const a of actors) a.draw(p, { tag: a.state === "wait", tagSize: 7, tagMax: Math.max(30, span / Math.max(1, n - 1) + 6) });
      },
      drawUI(u) {
        if (!walking && !building && !ctx.decided) text(u, "캐릭터를 눌러 출발 순서를 고를 수 있어요", 240, 28, hex("#a8c0e8"), { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("가로줄을 만나면 무조건 건너가요");
        // 가로줄 생성 연출
        await ctx.wait(0.3);
        for (const r of rungs) {
          r.shown = 0.01;
          sfx.play("tick2", { vol: 0.2, rate: 1.2 + R.range(0, 0.5) });
          const t0 = ctx.t;
          const anim = async () => {
            while (r.shown < 1) {
              await ctx.wait(0.016);
              r.shown = Math.min(1, (ctx.t - t0) / 0.12);
            }
          };
          anim().catch(() => {});
          await ctx.wait(Math.max(0.02, 1.2 / rungs.length));
        }
        await ctx.wait(0.3);
        building = false;
        let first = true;
        while (!ctx.decided) {
          await ctx.prompt(first ? "출발!" : "다음 사람!");
          first = false;
          let a = chosenNext && chosenNext.state === "wait" ? chosenNext : null;
          chosenNext = null;
          if (!a) {
            const waiting = actors.filter((x) => x.state === "wait");
            a = R.pick(waiting);
          }
          a.hop(120);
          sfx.play("jump2", { vol: 0.4 });
          await ctx.wait(0.25);
          const end = await walk(a);
          a.state = "done";
          const card = cards[end];
          card.owner = a.person;
          ctx.focus(xs[end], CARD_Y, 1.8);
          ctx.tension(1);
          sfx.play("pauseIn", { vol: 0.4 });
          await ctx.wait(0.55);
          ctx.tension(0);
          card.open = true;
          sfx.play("door2", { vol: 0.4, rate: 1.4 });
          await ctx.wait(0.2);
          const pos = ctx.slot(a.person.id, card.slot);
          a.expr = ctx.toneFor(pos) === "good" ? "happy" : ctx.toneFor(pos) === "bad" ? "shock" : "normal";
          await reveal(ctx, pos, xs[end], CARD_Y - 10);
          await ctx.wait(0.9);
          ctx.resetCam();
          await ctx.wait(0.2);
        }
        await ctx.wait(0.6);
      },
    };
  },
};
