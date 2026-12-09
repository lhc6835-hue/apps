// 낚시: 물속엔 정체를 알 수 없는 물고기 그림자들. 찌가 톡… 톡… 하다가 쑥! 끌어올리면 누군지 공개.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad, bayer } from "../engine/bg.js";

const WY = 96, DOCK = [70, 92], ROD = [92, 50];

export default {
  id: "fishing",
  name: "낚시왕",
  desc: "물고기 그림자 중 누가 걸릴까? 찌가 쑥 들어가면 끌어올려!",
  kind: "single",
  cats: ["win", "penalty", "order", "item", "team", "pair"],
  hot: false,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(0, 12, 24, 12, hex("#2a6ab8"));
    p.line(2, 2, 18, 8, hex("#8a5a2a"));
    p.line(18, 8, 18, 14, hex("#ffffff"));
    p.circle(18, 14, 2, hex("#ff4a4a"));
    p.ellipse(9, 19, 5, 2, hex("#143a6a"));
  },
  create(ctx) {
    const R = ctx.rng;
    const fish = ctx.people.map((per) => ({ per, x: R.range(150, 450), y: R.range(WY + 30, 250), vx: R.range(-20, 20), vy: 0, tx: 0, ty: 0, in: true, s: R.range(0.8, 1.2), t: R.range(0, 10) }));
    for (const f of fish) (f.tx = f.x), (f.ty = f.y);
    let bob = null, line = null, caught = null, hero = null, bend = 0, tensionBar = 0;
    const ripples = [];
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, WY, ["#ffb070", "#ffc890", "#ffe0b0", "#c8e8f0"]);
      p.circle(380, 40, 18, hex("#fff0c0"));
      p.glow(380, 40, 60, hex("#ffd890"), 0.3);
      // 먼 숲
      for (let x = 0; x < 480; x += 2) {
        const h = 10 + Math.abs(Math.sin(x * 0.07)) * 8 + Math.sin(x * 0.019) * 4;
        p.rect(x, WY - h, 2, h, hex("#3a6a4a"));
      }
      vgrad(p, 0, WY, 480, 270 - WY, ["#4a9ad0", "#3a86c0", "#2a70a8", "#1e5a90", "#164a7a"]);
      for (let i = 0; i < 80; i++) p.rect((i * 131) % 470, WY + 6 + ((i * 47) % 160), R.int(4, 10), 1, hex("#7ac0e8"), 0.5);
      // 부두
      p.rect(0, DOCK[1], DOCK[0] + 40, 8, hex("#8a5a32"));
      p.rect(0, DOCK[1], DOCK[0] + 40, 2, hex("#b8844a"));
      for (let x = 6; x < DOCK[0] + 40; x += 22) p.rect(x, DOCK[1] + 8, 4, 30, hex("#5a3a1a"));
    });

    return {
      bg,
      update(dt) {
        for (const f of fish) {
          if (!f.in) continue;
          f.t += dt;
          if (f.lure && bob) {
            f.tx = bob.x + (f.x < bob.x ? -10 : 10);
            f.ty = bob.y + 10;
          } else if (R.chance(dt * 0.6) || Math.hypot(f.tx - f.x, f.ty - f.y) < 3) {
            f.tx = R.range(140, 460);
            f.ty = R.range(WY + 26, 252);
          }
          const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy) || 1, sp = f.lure ? 30 : 22;
          f.x += (dx / d) * Math.min(d, sp * dt);
          f.y += (dy / d) * Math.min(d, sp * dt * 0.6);
          if (Math.abs(dx) > 1) f.flip = dx < 0;
        }
        if (bob) {
          bob.dip *= Math.exp(-6 * dt);
          bob.t += dt;
        }
        for (const r of ripples) r.t += dt;
        while (ripples.length && ripples[0].t > 1.2) ripples.shift();
        if (caught) {
          caught.vy += 400 * dt;
          caught.x += caught.vx * dt;
          caught.y += caught.vy * dt;
          caught.rot += dt * 10;
          if (caught.y > DOCK[1] - 4 && caught.vy > 0 && caught.x < DOCK[0] + 40) {
            caught.y = DOCK[1] - 4;
            caught.done = true;
            caught.vx = 0;
          }
        }
        hero?.update(dt);
      },
      draw(p, frame) {
        // 물고기 그림자
        for (const f of fish) {
          if (!f.in) continue;
          const w = Math.sin(f.t * 8) * 1.5;
          softEllipse(p, f.x, f.y, 10 * f.s, 4 * f.s, hex("#0a2a4a"), 0.45);
          const tx = f.x + (f.flip ? 10 : -10) * f.s;
          p.tri(tx, f.y, tx + (f.flip ? 6 : -6), f.y - 4 + w, tx + (f.flip ? 6 : -6), f.y + 4 + w, hex("#0a2a4a"), 0.45);
        }
        for (const r of ripples) {
          const u = r.t / 1.2;
          p.ring(r.x, r.y, 3 + u * 16 * r.k, 1, hex("#d8f4ff"), (1 - u) * 0.7);
        }
        ctx.fx.drawBack(frame);
        // 낚싯대
        const tipX = ROD[0] + 40 + bend * -6, tipY = ROD[1] - 20 + bend * 14;
        p.line(DOCK[0] - 2, DOCK[1] - 14, tipX, tipY, hex("#6a4a2a"));
        p.line(DOCK[0] - 1, DOCK[1] - 14, tipX + 1, tipY, hex("#8a6a3a"));
        // 낚시꾼 (그림자 실루엣 대신 귀여운 곰돌이 모자 캐릭터)
        const fx0 = DOCK[0] - 12, fy0 = DOCK[1];
        p.rect(fx0 - 6, fy0 - 18, 12, 14, hex("#3a5a8a"));
        p.circle(fx0, fy0 - 24, 6, hex("#ffd8b0"));
        p.rect(fx0 - 8, fy0 - 31, 16, 4, hex("#e8c040"));
        p.rect(fx0 - 5, fy0 - 35, 10, 4, hex("#e8c040"));
        p.px(fx0 + 2, fy0 - 25, INK);
        p.rect(fx0 - 5, fy0 - 4, 4, 4, hex("#2a2a3a"));
        p.rect(fx0 + 1, fy0 - 4, 4, 4, hex("#2a2a3a"));
        // 줄 + 찌
        if (bob) {
          const by = bob.y + bob.dip * 8;
          p.line(tipX, tipY, bob.x, by - 3, hex("#ffffff"), 0.7);
          p.rect(bob.x - 1, by - 4, 3, 3, hex("#ff3a3a"));
          p.rect(bob.x - 1, by - 1, 3, 2, WHITE);
          if (bob.dip > 0.5) p.glow(bob.x, by, 12, hex("#ffffff"), 0.3);
        }
        if (caught) {
          p.line(tipX, tipY, caught.x, caught.y - 6, hex("#ffffff"), 0.7);
          const c = hex(caught.per.color);
          const fl = Math.cos(caught.rot) > 0;
          p.ellipse(caught.x, caught.y, 11, 6, scale(c, 0.7));
          p.ellipse(caught.x, caught.y - 1, 10, 5, c);
          p.tri(caught.x + (fl ? -10 : 10), caught.y, caught.x + (fl ? -17 : 17), caught.y - 6, caught.x + (fl ? -17 : 17), caught.y + 6, scale(c, 0.8));
          p.rect(caught.x + (fl ? 5 : -7), caught.y - 3, 2, 2, INK);
          p.px(caught.x + (fl ? 5 : -7), caught.y - 3, WHITE);
          p.glow(caught.x, caught.y, 22, hex("#ffffff"), 0.25);
        }
        if (hero) hero.draw(p, { tagSize: 11, tagMax: 100 });
      },
      drawUI(u) {
        text(u, `물고기 ${fish.filter((f) => f.in).length}마리`, 430, 6, WHITE, { size: 9, align: "center", outline: INK });
        if (tensionBar > 0) {
          const w = 120, x = 240 - w / 2, y = 30;
          u.rect(x - 1, y - 1, w + 2, 8, INK);
          u.rect(x, y, w, 6, hex("#2a2a3a"));
          u.rect(x, y, Math.round(w * clamp(tensionBar)), 6, tensionBar > 0.8 ? hex("#ff4a4a") : hex("#ffc93c"));
          text(u, "릴 감는 중!", 240, 39, WHITE, { size: 7, align: "center", outline: INK });
        }
      },
      async script() {
        ctx.setStatus("물고기의 정체는 낚아 올려야 알 수 있어요");
        let round = 0;
        while (!ctx.decided) {
          await ctx.prompt(round === 0 ? "낚싯대 던지기!" : "다시 던지기!");
          const fast = round >= (ctx.session.full ? 2 : 3) && fish.filter((f) => f.in).length > 4;
          // 휙~ 퐁당
          bend = -0.6;
          sfx.play("whistle", { vol: 0.3, rate: 2.2 });
          await ctx.wait(0.25);
          bend = 0;
          bob = { x: R.range(200, 400), y: R.range(WY + 50, 200), dip: 0, t: 0 };
          sfx.play("land", { vol: 0.3, rate: 1.8 });
          ctx.fx.add("splash", { x: bob.x, y: bob.y, size: 0.4 });
          ripples.push({ x: bob.x, y: bob.y, t: 0, k: 1.5 });
          // 정체 모를 물고기가 다가옴 (가까운 2~3마리)
          const pool = fish.filter((f) => f.in);
          const pick = pool[R.int(0, pool.length - 1)];
          const decoys = pool.filter((f) => f !== pick).sort((a, b) => Math.hypot(a.x - bob.x, a.y - bob.y) - Math.hypot(b.x - bob.x, b.y - bob.y)).slice(0, 2);
          for (const f of [pick, ...decoys]) f.lure = true;
          await ctx.wait(fast ? 0.6 : 1.4);
          ctx.tension(1);
          // 톡… 톡…
          const nib = fast ? 1 : R.int(2, 4);
          for (let k = 0; k < nib; k++) {
            bob.dip = 0.5;
            ripples.push({ x: bob.x, y: bob.y, t: 0, k: 0.6 });
            sfx.play("tick2", { vol: 0.4, rate: 1.4 + R.range(0, 0.3) });
            await ctx.wait((fast ? 0.3 : R.range(0.5, 1.1)));
          }
          for (const f of decoys) f.lure = false;
          // 쑥!
          ctx.tension(2);
          bob.dip = 2;
          ripples.push({ x: bob.x, y: bob.y, t: 0, k: 2 });
          sfx.play("high2", { vol: 0.5 });
          ctx.pop(bob.x, bob.y - 20, "!", "#ff4a4a", { size: "b", scale: 3, life: 0.6 });
          ctx.shake(2, 0.2);
          await ctx.wait(fast ? 0.2 : 0.4);
          // 릴 감기: 줄다리기
          const reel = sfx.play("mech", { vol: 0.3, loop: true, rate: 1.6 });
          const steps = fast ? 8 : 22;
          for (let k = 0; k < steps; k++) {
            tensionBar = 0.5 + 0.45 * Math.sin(k * 0.9) * (k / steps);
            bend = 0.6 + 0.4 * Math.sin(k * 1.3);
            bob.dip = 1.5 + Math.sin(k) * 0.5;
            bob.x += Math.sin(k * 1.7) * 4 - (bob.x - 120) * 0.03;
            pick.x = bob.x;
            pick.y = bob.y + 8;
            if (k % 3 === 0) ripples.push({ x: bob.x, y: bob.y, t: 0, k: 1 });
            if (k % 5 === 0) ctx.shake(1, 0.1);
            await ctx.wait(fast ? 0.05 : 0.08);
          }
          reel.stop();
          tensionBar = 0;
          ctx.tension(0);
          // 촤악!
          pick.in = false;
          pick.lure = false;
          ctx.fx.add("splash", { x: bob.x, y: bob.y, size: 1 });
          sfx.play("expS2", { vol: 0.4, rate: 1.4 });
          sfx.play("whistle", { vol: 0.3, rate: 1.4 });
          caught = { per: pick.per, x: bob.x, y: bob.y, vx: (DOCK[0] - bob.x) / 0.9, vy: -330, rot: 0 };
          bob = null;
          bend = 1;
          ctx.slowmo(0.4, 0.5);
          await ctx.until(() => caught.done);
          bend = 0;
          sfx.play("land", { vol: 0.5 });
          ctx.fx.add("poof", { x: caught.x, y: caught.y });
          const pos = ctx.chosen(pick.per.id), tone = ctx.toneFor(pos);
          hero = new Actor(pick.per, DOCK[0] + 14, DOCK[1]);
          hero.scale = 2;
          hero.flip = true;
          hero.expr = tone === "bad" ? "shock" : "happy";
          hero.pose = tone === "bad" ? "idle" : "cheer";
          hero.hop(200);
          caught = null;
          ctx.focus(DOCK[0] + 30, DOCK[1] - 20, fast ? 1.5 : 2);
          ctx.flash(0.6);
          await reveal(ctx, pos, DOCK[0] + 14, DOCK[1] - 46);
          await ctx.wait(fast ? 0.6 : 1.3);
          ctx.resetCam();
          hero = null;
          if (!ctx.decided) await roundBanner(ctx, pick.per, pos);
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
