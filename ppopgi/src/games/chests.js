// 보물상자: 줄지어 놓인 상자들. 한 명씩 걸어가 상자를 연다. 끼이익… 황금빛? 아니면 미믹이 덥석!
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, shuffle, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";
import { slotsFor, TEAM_COLORS } from "../engine/session.js";

function chest(p, x, y, s, lid, o = {}) {
  // s: 배율, lid: 0 닫힘 .. 1 열림, o.mimic: 이빨/눈
  const W2 = Math.round(10 * s), H = Math.round(9 * s), L = Math.round(6 * s);
  const wood = hex(o.wood ?? "#8a4a1a"), dark = scale(wood, 0.6), band = hex(o.band ?? "#e8b030");
  // 몸통
  p.rect(x - W2, y - H, W2 * 2, H, wood);
  p.rect(x - W2, y - 2, W2 * 2, 2, dark);
  p.rect(x - W2, y - H, 2, H, band);
  p.rect(x + W2 - 2, y - H, 2, H, band);
  if (lid > 0.05) {
    // 안쪽 (빛)
    p.rect(x - W2 + 2, y - H, W2 * 2 - 4, Math.max(1, Math.round(3 * s)), o.inside ?? hex("#1a0a04"));
    if (o.mimic) for (let i = x - W2 + 3; i < x + W2 - 3; i += Math.max(2, Math.round(3 * s))) p.tri(i, y - H, i + 2 * s, y - H, i + s, y - H + 3 * s, WHITE);
  }
  // 뚜껑 (열리면 위로 젖혀져서 짧아 보임)
  const lh = Math.max(1, Math.round(L * (1 - lid * 0.75))), ly = y - H - lh - Math.round(lid * 4 * s);
  p.rect(x - W2, ly, W2 * 2, lh, mix(wood, WHITE, 0.08));
  p.rect(x - W2, ly, W2 * 2, Math.max(1, Math.round(s)), mix(wood, WHITE, 0.25));
  p.rect(x - W2, ly, 2, lh, band);
  p.rect(x + W2 - 2, ly, 2, lh, band);
  if (o.mimic && lid > 0.05) {
    for (let i = x - W2 + 3; i < x + W2 - 3; i += Math.max(2, Math.round(3 * s))) p.tri(i, ly + lh, i + 2 * s, ly + lh, i + s, ly + lh - 3 * s + 6 * s * 0.5, WHITE);
    p.rect(x - 4 * s, ly + 1, 2 * s, 2 * s, hex("#ff2a2a"));
    p.rect(x + 2 * s, ly + 1, 2 * s, 2 * s, hex("#ff2a2a"));
  }
  if (lid <= 0.05) {
    // 자물쇠
    p.rect(x - Math.round(2 * s), y - H - Math.round(2 * s), Math.round(4 * s), Math.round(4 * s), band);
    p.px(x, y - H, INK);
  }
}

export default {
  id: "chests",
  name: "보물상자",
  desc: "열어 봐야 안다! 보물일까 미믹일까",
  kind: "hidden",
  cats: ["penalty", "win", "item", "seat", "team", "order", "pair"],
  hot: true,
  min: 2,
  max: 24,
  icon(p) {
    chest(p, 12, 21, 1, 0);
    p.glow(12, 8, 8, hex("#ffe066"), 0.6);
  },
  create(ctx) {
    const R = ctx.rng, N = ctx.N, S = ctx.session;
    const slots = shuffle(slotsFor(S), R);
    const s = N > 16 ? 1 : N > 8 ? 1.4 : 1.8;
    const cols = Math.min(N, N > 16 ? 8 : N > 8 ? 6 : 4);
    const spots = grid(N, 240, 118, 420, Math.ceil(N / cols) * (s * 26 + 14), cols);
    const boxes = slots.map((slot, i) => ({ slot, x: spots[i][0], y: spots[i][1] + 10, lid: 0, owner: null, shake: 0, light: 0 }));
    const order = shuffle(ctx.people, R);
    let walker = null, choosing = false, picked = null;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#1a1028", "#221432", "#2a183a"]);
      // 동굴 벽돌
      for (let y = 0; y < 230; y += 10)
        for (let x = (y / 10) % 2 ? -10 : 0; x < 480; x += 20) {
          p.rect(x + 1, y + 1, 18, 8, hex("#2a2040"));
          p.rect(x + 1, y + 1, 18, 1, hex("#3a2c54"));
        }
      vgrad(p, 0, 224, 480, 46, ["#3a2a1a", "#2a1e12"]);
      for (const x of [24, 456]) {
        p.rect(x - 2, 60, 4, 16, hex("#5a3a1a"));
        p.glow(x, 54, 50, hex("#ff9a3a"), 0.5);
        p.circle(x, 56, 3, hex("#ffd060"));
      }
    });
    const hit = (x, y) => boxes.find((b) => !b.owner && Math.abs(b.x - x) < 10 * s + 2 && y < b.y + 2 && y > b.y - 18 * s);

    return {
      bg,
      onPointer(x, y) {
        if (!choosing) return false;
        const b = hit(x, y);
        if (b) {
          picked = b;
          return false;
        }
        return true;
      },
      update(dt) {
        for (const b of boxes) b.shake = Math.max(0, b.shake - dt);
        if (walker) {
          if (walker.tx !== undefined) {
            const dx = walker.tx - walker.x, dy = walker.ty - walker.y, d = Math.hypot(dx, dy);
            walker.running = d > 2;
            if (d > 1) {
              walker.x += (dx / d) * Math.min(d, 150 * dt);
              walker.y += (dy / d) * Math.min(d, 150 * dt);
              walker.flip = dx < 0;
            }
          }
          walker.update(dt);
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const things = boxes.map((b) => ({ y: b.y, d: () => {
          const sx = b.shake > 0 ? Math.round(Math.sin(ctx.t * 60) * 1.5) : 0;
          softEllipse(p, b.x, b.y, 11 * s, 3 * s, hex("#000000"), 0.3);
          const kind = b.slot.kind, open = b.lid > 0.05;
          const inside = kind === "win" ? GOLD[3] : kind === "lose" ? hex("#3a0a1a") : kind === "safe" ? hex("#8affb0") : kind === "rank" ? hex("#a8d8ff") : hex("#4a4a5a");
          chest(p, b.x + sx, b.y, s, b.lid, { mimic: open && kind === "lose", inside, wood: open && kind === "lose" ? "#6a1a3a" : undefined });
          if (b.light > 0) {
            p.glow(b.x, b.y - 10 * s, 30 * s * b.light, kind === "lose" ? hex("#ff2a4a") : kind === "win" ? hex("#ffe066") : hex("#a8d8ff"), 0.5 * b.light);
            if (kind === "win") for (let k = -2; k <= 2; k++) p.line(b.x, b.y - 10 * s, b.x + k * 8 * s, b.y - 10 * s - 26 * s * b.light, GOLD[3], 0.4 * b.light);
          }
          if (open && b.owner) {
            let lab = b.slot.label, col = kind === "win" ? GOLD[3] : kind === "lose" ? hex("#ff6a7a") : kind === "safe" ? hex("#8affb0") : hex("#a8d8ff");
            if (S.cat.id === "team" && kind === "rank") col = hex(TEAM_COLORS[b.slot.rank % (ctx.opts.teams ?? 2)]);
            text(p, lab, b.x, b.y - 26 * s - 4, col, { size: s > 1.2 ? 9 : 7, align: "center", outline: INK });
            text(p, clip(b.owner.name, 22 * s, 7), b.x, b.y + 2, WHITE, { size: 7, align: "center", outline: INK });
          }
        } }));
        if (walker) things.push({ y: walker.y + 0.5, d: () => walker.draw(p, { tagSize: 9 }) });
        things.sort((a, b) => a.y - b.y);
        for (const t of things) t.d();
      },
      drawUI(u) {
        if (walker && choosing) text(u, `${walker.person.name}의 차례 — 상자를 골라요`, 240, 6, GOLD[3], { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("상자 속 결과는 열어 봐야 알아요. 상자를 직접 눌러도 돼요!");
        let qi = 0;
        await ctx.wait(0.3);
        while (!ctx.decided && qi < order.length) {
          const per = order[qi++];
          if (S.ranked(per.id)) continue;
          const fast = qi > 4 && order.length - qi > 3;
          walker = new Actor(per, 240, 262);
          walker.scale = 1.5;
          walker.tx = 240;
          walker.ty = 250;
          sfx.play("steps", { vol: 0.3 });
          await ctx.wait(0.3);
          choosing = true;
          picked = null;
          await ctx.prompt("상자 고르기");
          choosing = false;
          const b = picked ?? R.pick(boxes.filter((x) => !x.owner));
          b.owner = per;
          // 상자 앞으로 걸어감
          walker.scale = 1;
          walker.tx = b.x;
          walker.ty = b.y + 14;
          await ctx.until(() => Math.hypot(walker.x - walker.tx, walker.y - walker.ty) < 1.5);
          walker.running = false;
          walker.flip = false;
          const big = b.slot.kind === "win" || b.slot.kind === "lose" || (S.full && b.slot.rank === 0);
          ctx.focus(b.x, b.y - 10, fast ? 1.4 : 2);
          // 열쇠 철컥
          sfx.play("reload", { vol: 0.4, rate: 1.4 });
          await ctx.wait(fast ? 0.2 : 0.4);
          ctx.tension(1);
          if (!fast) {
            // 덜컹덜컹
            for (let k = 0; k < 3; k++) {
              b.shake = 0.25;
              b.lid = 0.08;
              sfx.play("door", { vol: 0.3, rate: 1.6 + k * 0.1 });
              await ctx.wait(0.2);
              b.lid = 0;
              await ctx.wait(0.25 + k * 0.05);
            }
          }
          ctx.tension(2);
          // 끼이익 (반쯤에서 멈칫)
          sfx.play("door2", { vol: 0.4, rate: 0.6 });
          for (let k = 0; k <= 8; k++) {
            b.lid = (k / 8) * 0.3;
            b.light = b.lid;
            await ctx.wait(fast ? 0.01 : 0.05);
          }
          if (!fast) {
            const roll = sfx.drumroll(0.7, { vol: 0.28 });
            await ctx.wait(0.7);
            roll.stop();
          }
          for (let k = 0; k <= 5; k++) {
            b.lid = 0.3 + (k / 5) * 0.7;
            b.light = b.lid;
            await ctx.wait(0.015);
          }
          ctx.tension(0);
          const pos = ctx.slot(per.id, b.slot), tone = ctx.toneFor(pos);
          if (b.slot.kind === "lose") {
            // 덥석!
            sfx.play("dmg2", { vol: 0.6 });
            sfx.play("punch1", { vol: 0.5 });
            b.shake = 0.6;
            walker.hop(220);
            walker.white = 1;
            walker.expr = "dead";
            ctx.fx.add("hitspark", { x: walker.x, y: walker.y - 14, size: 1.4 });
          } else {
            walker.expr = tone === "good" ? "happy" : "normal";
            walker.pose = tone === "good" ? "cheer" : "idle";
            walker.hop(tone === "good" ? 180 : 70);
          }
          ctx.flash(big ? 0.7 : 0.25);
          if (big) ctx.shake(3, 0.3);
          await reveal(ctx, pos, b.x, b.y - 30 * s);
          await ctx.wait(fast ? 0.4 : 1.1);
          ctx.resetCam();
          b.light = big ? 0.3 : 0;
          ctx.fx.add("poof", { x: walker.x, y: walker.y });
          walker = null;
          if (!ctx.decided && big) await roundBanner(ctx, per, pos);
        }
        await ctx.wait(0.3);
      },
    };
  },
};
