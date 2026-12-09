// 카드 뒤집기: 결과가 숨겨진 카드를 섞어서 깔고, 차례대로 한 장씩 고른다 (직접 터치 가능).
// 결과 카드는 들어 올려서 덜덜 떨다가 천천히 뒤집힌다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, shuffle, reveal, roundBanner } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";
import { slotsFor, TEAM_COLORS } from "../engine/session.js";

const KIND_COL = { win: ["#ffe066", "#a86c10"], lose: ["#ff5a6a", "#7a1020"], safe: ["#8affb0", "#1a6a3a"], blank: ["#c8c8d8", "#5a5a70"], rank: ["#a8d8ff", "#1a4a8a"] };

export default {
  id: "cards",
  name: "카드 뒤집기",
  desc: "섞인 카드 중 한 장! 직접 골라서 뒤집어요",
  kind: "hidden",
  cats: ["penalty", "win", "seat", "team", "order", "pair", "item"],
  hot: false,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(3, 5, 12, 16, hex("#2a3a8a"));
    p.rect(4, 6, 10, 14, hex("#3f5ad8"));
    p.rect(9, 2, 12, 16, hex("#ffffff"));
    p.rect(9, 2, 12, 1, hex("#c8c8d8"));
    p.circle(15, 10, 3, hex("#ff5a5a"));
  },
  create(ctx) {
    const R = ctx.rng, N = ctx.N, S = ctx.session;
    const slots = shuffle(slotsFor(S), R);
    const cw = N > 20 ? 22 : N > 12 ? 26 : 32, ch = Math.round(cw * 1.4);
    const cols = Math.min(N, N > 20 ? 10 : N > 12 ? 8 : 6);
    const spots = grid(N, 240, 112, Math.min(440, cols * (cw + 10)), Math.ceil(N / cols) * (ch + 8), cols);
    const cards = slots.map((slot, i) => ({ slot, x: 240, y: 120, tx: spots[i][0], ty: spots[i][1], face: 0, flip: 0, owner: null, lift: 0, shake: 0, z: 0, hover: 0 }));
    const order = shuffle(ctx.people, R);
    let turn = null, choosing = false, picked = null, dealt = false;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#062414", "#0a3a1e", "#0e4a26"]);
      for (let y = 0; y < 270; y += 2) for (let x = (y / 2) % 4; x < 480; x += 4) p.blend(x, y, hex("#000000"), 0.05);
      p.ellipse(240, 120, 230, 110, hex("#1a6a3a"), 0.25);
      p.rect(0, 222, 480, 48, hex("#1a0e08"));
      p.rect(0, 222, 480, 3, hex("#5a3418"));
    });
    const hit = (x, y) => cards.find((c) => !c.owner && Math.abs(c.x - x) < cw / 2 + 1 && Math.abs(c.y - y) < ch / 2 + 1);

    function drawCard(p, c) {
      const w = cw * (c.big ?? 1), h = ch * (c.big ?? 1), sx = Math.max(0.06, Math.abs(Math.cos(c.flip * Math.PI)));
      const showFace = c.flip > 0.5;
      const x = c.x + (c.shake > 0 ? Math.sin(ctx.t * 70) * 1.5 : 0), y = c.y - c.lift;
      const ww = Math.max(2, Math.round(w * sx)), x0 = Math.round(x - ww / 2), y0 = Math.round(y - h / 2);
            p.rect(x0, y0 + 1, ww, h, hex("#000000"), 0.35);
      if (!showFace) {
        p.rect(x0, y0, ww, h, hex("#f4f0e8"));
        p.rect(x0 + 2, y0 + 2, ww - 4, h - 4, hex(c.hover ? "#5a7aff" : "#3f5ad8"));
        for (let yy = y0 + 4; yy < y0 + h - 4; yy += 4) for (let xx = x0 + 4 + ((yy - y0) % 8 ? 2 : 0); xx < x0 + ww - 4; xx += 4) p.px(xx, yy, hex("#2a3a9a"));
        if (ww > 10) p.circle(x, y, Math.min(5, ww / 4), hex("#ffe066"));
      } else {
        const [fc, dc] = KIND_COL[c.slot.kind] ?? KIND_COL.rank;
        let face = hex(fc);
        if (S.cat.id === "team" && c.slot.kind === "rank") face = hex(TEAM_COLORS[c.slot.rank % (ctx.opts.teams ?? 2)]);
        p.rect(x0, y0, ww, h, hex("#fbfaf4"));
        p.rect(x0 + 2, y0 + 2, ww - 4, h - 4, mix(face, WHITE, 0.55));
        p.rect(x0 + 2, y0 + 2, ww - 4, 3, face);
        if (sx > 0.6) {
          const big = (c.big ?? 1) > 1.5;
          text(p, clip(c.slot.label, ww - 2, big ? "b" : 7), x, y - (big ? 10 : 6), hex(dc), { size: big ? "b" : 7, align: "center", scale: big ? 1 : 1 });
          if (c.owner) text(p, clip(c.owner.name, ww - 2, 7), x, y + (big ? 6 : 4), INK, { size: 7, align: "center" });
        }
      }
      if (c.glow) p.glow(x, y, w, hex(c.glow), 0.35);
    }

    return {
      bg,
      onPointer(x, y) {
        if (!choosing) return false;
        const c = hit(x, y);
        if (c) {
          picked = c;
          return false; // 버튼 대기 풀기
        }
        return true;
      },
      update(dt) {
        for (const c of cards) {
          c.x += (c.tx - c.x) * Math.min(1, dt * (c.k ?? 10));
          c.y += (c.ty - c.y) * Math.min(1, dt * (c.k ?? 10));
          c.shake = Math.max(0, c.shake - dt);
        }
        turn?.update(dt);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = cards.slice().sort((a, b) => (a.top ?? 0) - (b.top ?? 0));
        for (const c of list) drawCard(p, c);
        if (turn) turn.draw(p, { tagSize: 9, tagMax: 80 });
      },
      drawUI(u) {
        if (turn && choosing) text(u, `${turn.person.name}의 차례 — 카드를 골라요`, 240, 6, GOLD[3], { size: 9, align: "center", outline: INK });
        // 아직 안 고른 사람들
        const wait = order.filter((p) => !S.ranked(p.id) && p !== turn?.person);
        text(u, wait.length ? `대기: ${clip(wait.map((p) => p.name).join(" · "), 300, 7)}` : "", 240, 18, hex("#8ac8a0"), { size: 7, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("카드에 결과가 숨어 있어요. 화면의 카드를 직접 눌러도 돼요!");
        // 섞기: 가운데로 모았다가 이리저리
        for (const c of cards) (c.tx = 240), (c.ty = 120), (c.k = 8);
        sfx.play("whistle", { vol: 0.2, rate: 2 });
        await ctx.wait(0.4);
        for (let k = 0; k < 6; k++) {
          for (const c of cards) {
            c.tx = 240 + R.range(-60, 60) * (k % 2 ? 1 : 0.4);
            c.ty = 120 + R.range(-20, 20);
            c.k = 14;
            c.top = R.next();
          }
          sfx.play(k % 2 ? "soft" : "soft2", { vol: 0.35, rate: 1.6 + R.range(0, 0.4) });
          await ctx.wait(0.16);
        }
        for (const c of cards) (c.tx = 240), (c.ty = 120);
        await ctx.wait(0.3);
        // 나눠주기
        for (let i = 0; i < cards.length; i++) {
          const c = cards[i];
          c.tx = spots[i][0];
          c.ty = spots[i][1];
          c.k = 12;
          c.top = i;
          sfx.play("soft", { vol: 0.3, rate: 1.8 + R.range(0, 0.4) });
          await ctx.wait(Math.max(0.03, 0.7 / N));
        }
        dealt = true;
        await ctx.wait(0.4);
        let qi = 0;
        while (!ctx.decided && qi < order.length) {
          const per = order[qi++];
          if (S.ranked(per.id)) continue;
          const fast = qi > 4 && order.length - qi > 4;
          turn = new Actor(per, 50, 236);
          turn.scale = 2;
          turn.tag = true;
          turn.hop(120);
          sfx.play("jump2", { vol: 0.35 });
          choosing = true;
          picked = null;
          // 마우스 없이 기다리는 동안 카드가 살짝살짝 들썩
          await ctx.prompt("아무 카드나 뽑기");
          choosing = false;
          if (!picked) picked = R.pick(cards.filter((c) => !c.owner));
          const c = picked;
          c.owner = per;
          c.top = 999;
          sfx.play("select2", { vol: 0.4 });
          // 들어 올리기
          const home = [c.tx, c.ty];
          const isBig = c.slot.kind === "win" || c.slot.kind === "lose" || (S.full && c.slot.rank === 0);
          c.tx = 240;
          c.ty = 116;
          c.k = 9;
          await ctx.wait(0.25);
          c.big = 1;
          for (let k = 0; k < 10; k++) {
            c.big = 1 + (k + 1) * 0.15;
            await ctx.wait(0.02);
          }
          ctx.tension(1);
          if (!fast) {
            c.shake = 0.8;
            sfx.play("inter2", { vol: 0.4 });
            await ctx.wait(0.8);
          }
          // 천천히 뒤집기 (반쯤에서 멈칫)
          ctx.tension(2);
          const roll = !fast ? sfx.drumroll(0.9, { vol: 0.28 }) : null;
          for (let k = 0; k <= 10; k++) {
            c.flip = (k / 10) * 0.42;
            await ctx.wait(fast ? 0.015 : 0.06);
          }
          if (!fast) {
            c.shake = 0.5;
            await ctx.wait(0.5);
          }
          roll?.stop();
          for (let k = 0; k <= 6; k++) {
            c.flip = 0.42 + (k / 6) * 0.58;
            await ctx.wait(0.015);
          }
          ctx.tension(0);
          sfx.play("door2", { vol: 0.3, rate: 1.6 });
          const pos = ctx.slot(per.id, c.slot), tone = ctx.toneFor(pos);
          c.glow = tone === "bad" ? "#ff4060" : tone === "good" ? "#ffe066" : null;
          ctx.flash(isBig ? 0.7 : 0.3);
          if (isBig) ctx.shake(3, 0.3);
          turn.expr = tone === "bad" ? "shock" : tone === "good" ? "happy" : "normal";
          turn.pose = tone === "good" ? "cheer" : "idle";
          turn.hop(tone === "good" ? 180 : 80);
          await reveal(ctx, pos, 240, 116 - ch);
          await ctx.wait(fast ? 0.4 : 1.1);
          // 제자리로
          c.tx = home[0];
          c.ty = home[1];
          c.big = 1;
          c.glow = c.glow ? c.glow : null;
          c.top = 500 + qi;
          turn = null;
          await ctx.wait(0.25);
          if (!ctx.decided && isBig) await roundBanner(ctx, per, pos);
        }
        await ctx.wait(0.3);
      },
    };
  },
};
