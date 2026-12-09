// 슬롯머신: 세 릴에 같은 이름이 나란히 서야 잭팟. 두 개가 맞으면 "리치!", 마지막 릴은
// 한 칸씩 기어가듯 멈춘다. 한 칸 차이로 꽝이 나면 다시 레버를.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal, roundBanner } from "./common.js";
import { bake, vgrad, tiles } from "../engine/bg.js";

const RX = [162, 240, 318], RW = 72, WY = 92, WH = 96, PAY = WY + WH / 2, SH = 30;

export default {
  id: "slot",
  name: "슬롯머신",
  desc: "세 칸이 같은 이름이면 잭팟! 리치의 쫄깃함",
  kind: "single",
  cats: ["win", "penalty", "item", "order"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(2, 4, 18, 17, hex("#c8202a"));
    p.rect(2, 4, 18, 2, GOLD[3]);
    for (let i = 0; i < 3; i++) {
      p.rect(4 + i * 5, 9, 4, 7, hex("#f4f0e8"));
      p.text("7", 5 + i * 5, 10, hex("#e8343f"), { font: "mini" });
    }
    p.line(21, 6, 21, 14, hex("#c0c0d0"));
    p.circle(21, 5, 2, hex("#e8343f"));
  },
  create(ctx) {
    const R = ctx.rng;
    let pool = ctx.remaining.slice();
    const mkReel = () => ({ strip: shuffle(pool, R), off: R.range(0, 10), speed: 0, anim: null, blur: 0 });
    let reels = [mkReel(), mkReel(), mkReel()];
    let lever = 0, lights = 0, mode = "idle", jackT = 0, reach = false, hero = null, missT = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#0a0618", "#140a28", "#1c0e36", "#140a28"]);
      for (let i = 0; i < 40; i++) p.glow((i * 53) % 480, (i * 97) % 270, 24, hex(i % 3 ? "#ff3ab0" : "#3ab0ff"), 0.06);
      tiles(p, 0, 244, 480, 26, "#1a1028", "#24163a", 13);
    });
    const at = (r, i) => r.strip[((Math.round(i) % r.strip.length) + r.strip.length) % r.strip.length];

    const stopReel = (r, k, dur, crawl = false) =>
      new Promise((res) => {
        const len = r.strip.length;
        let of = Math.ceil(r.off) + (crawl ? 6 : 3);
        while (((of % len) + len) % len !== k) of++;
        r.anim = { o0: r.off, of, t: 0, dur, res, crawl, last: Math.floor(r.off) };
      });

    return {
      bg,
      update(dt) {
        lights += dt * (mode === "jackpot" ? 22 : mode === "spin" ? 10 : 3);
        lever *= Math.exp(-5 * dt);
        jackT += dt;
        missT = Math.max(0, missT - dt);
        for (const r of reels) {
          if (r.anim) {
            const a = r.anim;
            a.t += dt;
            const u = clamp(a.t / a.dur);
            const f = a.crawl ? 1 - Math.pow(1 - u, 4) : ease.outBack(u, 1.2);
            const prev = r.off;
            r.off = a.o0 + (a.of - a.o0) * f;
            r.blur = Math.abs(r.off - prev) / Math.max(dt, 1e-4);
            if (Math.floor(r.off) !== a.last) {
              a.last = Math.floor(r.off);
              if (a.crawl && u > 0.4) {
                sfx.play("tick", { vol: 0.5, rate: 0.7, jitter: 0 });
                ctx.shake(1, 0.05);
              }
            }
            if (u >= 1) {
              r.off = a.of;
              r.anim = null;
              r.blur = 0;
              sfx.play("thud2", { vol: 0.5 });
              a.res();
            }
          } else if (r.speed > 0) {
            r.off += r.speed * dt;
            r.blur = r.speed;
          }
        }
        hero?.update(dt);
      },
      draw(p, frame) {
        // 릴 (뒤)
        reels.forEach((r, ri) => {
          const x0 = RX[ri] - RW / 2;
          p.rect(x0, WY, RW, WH, hex("#f4f0e8"));
          const base = Math.floor(r.off), fr = r.off - base;
          for (let k = -3; k <= 3; k++) {
            const per = at(r, base + k), y = PAY + (k - fr) * SH;
            if (y < WY - SH / 2 || y > WY + WH + SH / 2) continue;
            const c = hex(per.color);
            if (r.blur > 9) {
              p.rect(x0 + 6, y - 8, RW - 12, 16, mix(c, hex("#f4f0e8"), 0.55));
              continue;
            }
            p.rect(x0 + 3, y - 10, 4, 20, c);
            text(p, clip(per.name, RW - 14, 9), x0 + RW / 2 + 2, y - 6, INK, { size: 9, align: "center" });
            if (r.blur > 4) text(p, clip(per.name, RW - 14, 9), x0 + RW / 2 + 2, y - 10, scale(INK, 1), { size: 9, align: "center", a: 0.35 });
          }
          // 원통 그늘
          for (let y = 0; y < WH; y++) {
            const u = Math.abs(y - WH / 2) / (WH / 2);
            if (u < 0.45) continue;
            const k = (u - 0.45) / 0.55;
            for (let x = 0; x < RW; x++) p.blend(x0 + x, WY + y, hex("#1a1020"), k * k * 0.85);
          }
        });
        // 캐비닛 앞판
        const CX0 = 104, CX1 = 376, CY0 = 22, CY1 = 244;
        const face = hex("#c8202a"), faceD = hex("#8a1018"), faceL = hex("#ff5a5a");
        const holes = RX.map((x) => [x - RW / 2, WY, RW, WH]);
        p.shade(CX0, CY0, CX1, CY1, (x, y) => {
          for (const [hx, hy, hw, hh] of holes) if (x >= hx && x < hx + hw && y >= hy && y < hy + hh) return;
          for (const [hx, hy, hw, hh] of holes) if (x >= hx - 3 && x < hx + hw + 3 && y >= hy - 3 && y < hy + hh + 3) return x < hx || y < hy ? GOLD[1] : GOLD[3];
          if (y < CY0 + 3) return faceL;
          if (x > CX1 - 6 || y > CY1 - 5) return faceD;
          return face;
        });
        // 간판
        p.rect(CX0 + 8, CY0 + 10, CX1 - CX0 - 16, 44, hex("#1a0610"));
        const jp = mode === "jackpot" && Math.floor(jackT * 8) % 2 === 0;
        text(p, mode === "jackpot" ? "JACKPOT!!" : reach ? "리치!!" : "LUCKY SLOT", 240, CY0 + 18, (mx, my, m) => (jp ? WHITE : GOLD[Math.min(4, 4 - Math.floor((my / m.h) * 3))]), { size: "b", scale: 2, align: "center", outline: INK });
        if (reach || mode === "jackpot") p.glow(240, CY0 + 32, 90, hex(mode === "jackpot" ? "#ffe066" : "#ff4a5a"), 0.35 + 0.2 * Math.sin(jackT * 20));
        // 전구
        const bulbs = [];
        for (let x = CX0 + 4; x <= CX1 - 4; x += 12) bulbs.push([x, CY0 + 4], [x, CY1 - 3]);
        for (let y = CY0 + 16; y <= CY1 - 12; y += 12) bulbs.push([CX0 + 3, y], [CX1 - 3, y]);
        bulbs.forEach(([x, y], i) => {
          const on = (Math.floor(lights) + i) % (mode === "jackpot" ? 2 : 4) === 0;
          p.rect(x - 1, y - 1, 3, 3, on ? hex("#fff6c4") : hex("#6a3a10"));
          if (on) p.glow(x, y, 7, hex("#ffd86a"), 0.4);
        });
        // 페이라인 화살표
        for (const [x, s] of [[CX0 + 18, 1], [CX1 - 18, -1]]) {
          p.tri(x - s * 6, PAY - 6, x - s * 6, PAY + 6, x + s * 2, PAY, hex("#ffe066"));
        }
        if (missT > 0) text(p, "꽝!", 240, PAY + 54, hex("#8ab8ff"), { size: "b", scale: 2, align: "center", outline: INK, a: clamp(missT * 2) });
        // 레버
        const ly = 120 + lever * 50;
        p.rect(CX1 + 2, 112, 10, 24, hex("#4a4a5a"));
        p.beam(CX1 + 16, 128, CX1 + 16, ly - 20 + (1 - lever) * -20, 4, hex("#c0c0d0"));
        p.circle(CX1 + 16, ly - 22 + (1 - lever) * -20, 6, hex("#e8343f"));
        p.px(CX1 + 14, ly - 25 + (1 - lever) * -20, WHITE);
        // 받침
        p.rect(CX0 + 30, CY1, CX1 - CX0 - 60, 8, hex("#3a3a4a"));
        p.rect(CX0 + 30, CY1, CX1 - CX0 - 60, 2, hex("#6a6a7a"));
        ctx.fx.drawBack(frame);
        hero?.draw(p, { tagSize: 9, tagMax: 140 });
      },
      async script() {
        let round = 0;
        while (!ctx.decided) {
          pool = ctx.remaining.slice();
          reels = [mkReel(), mkReel(), mkReel()];
          const target = pool[R.int(0, pool.length - 1)];
          let spin = 0, won = false;
          while (!won) {
            await ctx.prompt(spin === 0 ? (round === 0 ? "레버 당기기!" : "다음 판!") : "다시 당기기!");
            mode = "spin";
            reach = false;
            lever = 1;
            sfx.play("reload", { vol: 0.5 });
            sfx.play("mech", { vol: 0.3, delay: 0.1 });
            reels.forEach((r, i) => (r.speed = 16 + i * 2));
            const spinSnd = sfx.play("ladder", { vol: 0.12, loop: true, rate: 1.6 });
            await ctx.wait(1.1);
            const chance = [0.3, 0.5, 0.75, 1][Math.min(spin, 3)] * (pool.length === 2 ? 1.3 : 1);
            const jackpot = R.chance(chance);
            const len = pool.length;
            const idx = (ri, per) => reels[ri].strip.indexOf(per);
            let res;
            if (jackpot) res = [target, target, target];
            else if (R.chance(0.6)) {
              const X = R.chance(0.6) ? target : pool[R.int(0, len - 1)];
              const k3 = (idx(2, X) + (R.chance(0.5) ? 1 : -1) + len) % len;
              res = [X, X, reels[2].strip[k3]];
            } else {
              res = [pool[R.int(0, len - 1)], pool[R.int(0, len - 1)], pool[R.int(0, len - 1)]];
              if (res[0] === res[1]) res[1] = reels[1].strip[(idx(1, res[0]) + 1) % len];
            }
            reels[0].speed = reels[0].speed;
            await stopReel(reels[0], idx(0, res[0]), 0.5);
            reels[0].speed = 0;
            await ctx.wait(0.35);
            await stopReel(reels[1], idx(1, res[1]), 0.5);
            reels[1].speed = 0;
            if (res[0] === res[1]) {
              reach = true;
              sfx.play("alarm2", { vol: 0.35 });
              ctx.banner("리치!!", "마지막 한 칸…", "#ff6a7a", { life: 1.1, tone: "bad" });
              ctx.tension(2);
              ctx.focus(RX[2], PAY, 1.8);
              const roll = sfx.drumroll(3.0, { vol: 0.3 });
              await ctx.wait(0.4);
              await stopReel(reels[2], idx(2, res[2]), 3.2, true);
              roll.stop();
            } else {
              await ctx.wait(0.3);
              await stopReel(reels[2], idx(2, res[2]), 0.6);
            }
            reels[2].speed = 0;
            spinSnd.stop();
            ctx.tension(0);
            ctx.resetCam();
            if (res[0] === res[1] && res[1] === res[2]) {
              won = true;
              mode = "jackpot";
              jackT = 0;
              ctx.flash(1);
              ctx.hitstop(0.25);
              ctx.shake(6, 0.5);
              sfx.play("fanfare3", { vol: 0.6 });
              sfx.play("coins2", { vol: 0.6, delay: 0.3 });
              ctx.fx.add("coins", { x: 240, y: 250, count: 34, power: 1.2 });
              await ctx.wait(0.8);
              const pos = ctx.chosen(target.id);
              hero = new Actor(target, 240, 262);
              hero.scale = 2;
              hero.expr = ctx.toneFor(pos) === "bad" ? "shock" : "happy";
              hero.pose = ctx.toneFor(pos) === "bad" ? "idle" : "cheer";
              hero.hop(200);
              await reveal(ctx, pos, 240, 196);
              await ctx.wait(1.4);
              if (!ctx.decided) await roundBanner(ctx, target, pos);
              hero = null;
              mode = "idle";
            } else {
              mode = "idle";
              reach = false;
              missT = 1.3;
              sfx.play(res[0] === res[1] ? "fall2" : "err2", { vol: 0.5 });
              if (res[0] === res[1]) ctx.pop(240, 66, "아깝다!!", "#8ab8ff", { size: "b", scale: 1, life: 1.2 });
              await ctx.wait(0.8);
            }
            spin++;
          }
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
