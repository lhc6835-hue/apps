// 캡슐 뽑기: 유리 돔 안에서 캡슐이 출렁이고, 레버를 드르륵 돌리면 하나가 떨어져 나와
// 떨다가 빛을 뿜으며 열린다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner } from "./common.js";
import { bake, vgrad, tiles } from "../engine/bg.js";
import { capsule } from "../scenes/title.js";

const DX = 240, DY = 92, DR = 66; // 돔
const HOLE = [240, 160];
const TRAY = [198, 236];

export default {
  id: "capsule",
  name: "캡슐 뽑기",
  desc: "레버를 드르륵! 떨어진 캡슐이 떨다가 펑",
  kind: "single",
  cats: ["win", "penalty", "item", "order"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.circle(12, 9, 8, hex("#a8e0ff"));
    p.ring(12, 9, 8, 1, hex("#e8f8ff"));
    capsule(p, 9, 10, 3, 0.4, hex("#ff4a5a"));
    capsule(p, 15, 11, 3, 2, hex("#3f8cff"));
    capsule(p, 12, 6, 3, 1, hex("#ffc93c"));
    p.rect(4, 16, 16, 7, hex("#e8343f"));
    p.rect(4, 16, 16, 1, hex("#ff8a8a"));
    p.rect(7, 19, 4, 3, hex("#3a0810"));
    p.circle(16, 19, 2, GOLD[3]);
  },
  create(ctx) {
    const R = ctx.rng;
    const r = ctx.N > 28 ? 6 : 7;
    const caps = ctx.remaining.map((per) => {
      const a = R.range(0, TAU), d = R.range(0, DR - r - 4);
      return { per, x: DX + Math.cos(a) * d * 0.8, y: DY + 20 + Math.sin(a) * d * 0.5, vx: 0, vy: 0, a: R.range(0, TAU), va: 0, c: hex(per.color), in: true };
    });
    let crank = 0, shakeK = 0, out = null, hero = null, glow = 0, glowCol = GOLD[3], wob = 0, lid = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 200, ["#140c2a", "#1e1240", "#2a1850", "#341c5a"]);
      for (let i = 0; i < 12; i++) p.glow(40 + i * 40, 20, 30, hex(i % 2 ? "#ff5ab4" : "#5ab4ff"), 0.1);
      tiles(p, 0, 200, 480, 70, "#1a1430", "#221a3e", 18);
      p.glow(DX, 130, 160, hex("#ff9ad0"), 0.14);
    });

    const physics = (dt) => {
      const g = 520;
      for (const c of caps) {
        if (!c.in) continue;
        c.vy += g * dt;
        if (shakeK > 0 && R.chance(dt * 30 * shakeK)) {
          c.vx += R.range(-1, 1) * 260 * shakeK;
          c.vy -= R.range(80, 300) * shakeK;
          c.va += R.range(-12, 12);
        }
        c.vx *= Math.exp(-0.6 * dt);
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.a += c.va * dt;
        c.va *= Math.exp(-2 * dt);
        const dx = c.x - DX, dy = c.y - DY, d = Math.hypot(dx, dy), lim = DR - r - 2;
        if (d > lim) {
          const nx = dx / d, ny = dy / d;
          c.x = DX + nx * lim;
          c.y = DY + ny * lim;
          const vn = c.vx * nx + c.vy * ny;
          if (vn > 0) {
            c.vx -= 1.4 * vn * nx;
            c.vy -= 1.4 * vn * ny;
            c.va += (c.vx * ny - c.vy * nx) * 0.02;
          }
        }
      }
      for (let i = 0; i < caps.length; i++)
        for (let j = i + 1; j < caps.length; j++) {
          const A = caps[i], B = caps[j];
          if (!A.in || !B.in) continue;
          const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy), m = r * 2;
          if (d < m && d > 0.001) {
            const nx = dx / d, ny = dy / d, o = (m - d) / 2;
            A.x -= nx * o; A.y -= ny * o; B.x += nx * o; B.y += ny * o;
            const vn = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
            if (vn < 0) {
              const k = -vn * 0.6;
              A.vx -= nx * k; A.vy -= ny * k; B.vx += nx * k; B.vy += ny * k;
            }
          }
        }
    };

    return {
      bg,
      update(dt) {
        const n = 3;
        for (let i = 0; i < n; i++) physics(dt / n);
        shakeK *= Math.exp(-2 * dt);
        if (out) {
          if (out.phase === "fall") {
            out.vy += 600 * dt;
            out.y += out.vy * dt;
            out.a += 8 * dt;
            if (out.y > 214) {
              out.phase = "roll";
              out.x = TRAY[0] + 16;
              out.y = TRAY[1] - 8;
              sfx.play("thud", { vol: 0.5 });
            }
          } else if (out.phase === "roll") {
            out.x += (TRAY[0] - out.x) * Math.min(1, dt * 6);
            out.y += (TRAY[1] - 6 - out.y) * Math.min(1, dt * 6);
            out.a += (TRAY[0] - out.x) * -0.05;
          }
        }
        hero?.update(dt);
        wob *= Math.exp(-5 * dt);
      },
      draw(p, frame) {
        // 받침대 그림자
        p.ellipse(DX, 252, 92, 10, hex("#0a0816"), 0.7);
        // 돔 뒤쪽 유리
        p.circle(DX, DY, DR + 2, hex("#2a3a5a"));
        p.circle(DX, DY, DR, hex("#1a2440"));
        // 캡슐
        for (const c of caps) if (c.in) capsule(p, c.x, c.y, r, c.a, c.c);
        // 유리 반사
        p.ring(DX, DY, DR + 2, 2, hex("#8ab8e8"));
        p.arc(DX, DY, DR - 6, 3, Math.PI * 1.1, Math.PI * 1.45, hex("#e8f8ff"), 0.8);
        p.arc(DX, DY, DR - 12, 2, Math.PI * 1.15, Math.PI * 1.3, hex("#ffffff"), 0.6);
        p.glow(DX - 30, DY - 30, 30, hex("#a0d8ff"), 0.12);
        // 몸통
        const bx = DX - 76, by = DY + DR - 8, bw = 152, bh = 252 - by;
        p.rect(bx, by, bw, bh, hex("#c8202a"));
        p.rect(bx, by, bw, 3, hex("#ff6a6a"));
        p.rect(bx + bw - 6, by, 6, bh, hex("#8a1018"));
        p.rect(bx, by + bh - 4, bw, 4, hex("#6a0c14"));
        p.rect(bx - 4, by - 6, bw + 8, 8, GOLD[2]);
        p.rect(bx - 4, by - 6, bw + 8, 2, GOLD[3]);
        p.rect(bx - 4, by, bw + 8, 2, GOLD[1]);
        // 간판
        p.rect(DX - 46, by + 10, 92, 18, hex("#1a0a10"));
        p.rect(DX - 46, by + 10, 92, 1, GOLD[3]);
        text(p, "★ 운명 캡슐 ★", DX, by + 13, GOLD[3], { size: 9, align: "center" });
        // 배출구
        p.rect(TRAY[0] - 22, 222, 44, 24, hex("#1a0608"));
        p.rect(TRAY[0] - 24, 220, 48, 3, GOLD[2]);
        p.rect(TRAY[0] - 22, 244, 44, 3, hex("#3a0a10"));
        // 레버
        const kx = 282, ky = 222;
        p.circle(kx, ky, 15, GOLD[1]);
        p.circle(kx, ky, 13, GOLD[2]);
        p.circle(kx - 3, ky - 3, 6, GOLD[3]);
        const ca = Math.cos(crank), sa = Math.sin(crank);
        p.beam(kx - ca * 11, ky - sa * 11, kx + ca * 11, ky + sa * 11, 5, hex("#f2f2f2"));
        p.beam(kx - ca * 11, ky - sa * 11, kx + ca * 11, ky + sa * 11, 2, hex("#ffffff"));
        p.circle(kx + ca * 11, ky + sa * 11, 3, hex("#e8343f"));
        p.circle(kx, ky, 3, GOLD[0]);
        // 나온 캡슐
        if (out && !out.open && out.phase === "roll") {
          const w = wob > 0.01 ? Math.sin(ctx.t * 60) * wob * 0.5 : 0;
          if (glow > 0) {
            p.glow(out.x, out.y, 20 + glow * 40, glowCol, 0.5 * glow);
            for (let i = 0; i < 8; i++) {
              const a = (i / 8) * TAU + ctx.t * 2;
              p.line(out.x, out.y, out.x + Math.cos(a) * glow * 34, out.y + Math.sin(a) * glow * 34, glowCol, 0.5 * glow);
            }
          }
          capsule(p, out.x + w * 3, out.y, r + 2, out.a + w, out.c);
        }
        ctx.fx.drawBack(frame);
        hero?.draw(p, { tagSize: 9, tagMax: 120 });
      },
      async script() {
        let round = 0;
        while (!ctx.decided) {
          await ctx.prompt(round === 0 ? "레버 돌리기!" : "한 번 더!");
          // 드르륵 3번
          ctx.focus(DX, 150, 1.25);
          for (let k = 0; k < 3; k++) {
            const a0 = crank;
            sfx.play("reload", { vol: 0.5, rate: 0.9 + k * 0.1 });
            for (let i = 0; i < 12; i++) {
              crank = a0 + ((i + 1) / 12) * (Math.PI / 2) * 2;
              shakeK = 0.6 + k * 0.2;
              if (i % 4 === 0) sfx.play("tick2", { vol: 0.35, rate: 0.7 });
              await ctx.wait(0.025);
            }
            ctx.shake(1 + k, 0.15);
            await ctx.wait(0.25);
          }
          sfx.play("mech2", { vol: 0.4 });
          // 하나 고르기
          const pool = caps.filter((c) => c.in);
          const pick = pool[R.int(0, pool.length - 1)];
          await ctx.wait(0.5);
          pick.in = false;
          out = { ...pick, x: HOLE[0], y: HOLE[1], vy: 0, phase: "fall", src: pick };
          sfx.play("fall3", { vol: 0.4, rate: 1.4 });
          await ctx.until(() => out.phase === "roll");
          await ctx.wait(0.5);
          // 떨림 3단
          ctx.focus(TRAY[0], TRAY[1] - 20, 2.2);
          glowCol = ctx.cat.id === "penalty" ? hex("#c050ff") : R.chance(0.5) ? GOLD[3] : hex("#7af0ff");
          ctx.tension(1);
          for (let k = 0; k < 3; k++) {
            wob = 0.5 + k * 0.35;
            glow = 0.25 + k * 0.3;
            sfx.play("inter2", { vol: 0.5, rate: 0.8 + k * 0.2 });
            ctx.shake(1 + k, 0.2);
            await ctx.wait(0.75 - k * 0.12);
          }
          ctx.tension(2);
          const roll = sfx.drumroll(0.9, { vol: 0.3, from: 16, to: 34 });
          wob = 1.2;
          await ctx.wait(0.9);
          roll.stop();
          ctx.tension(0);
          // 펑!
          out.open = true;
          glow = 0;
          const pos = ctx.chosen(out.per.id);
          const tone = ctx.toneFor(pos);
          ctx.flash(0.9);
          ctx.hitstop(0.12);
          sfx.play("expS", { vol: 0.6 });
          ctx.fx.add("capsulepop", {
            x: out.x, y: out.y, top: out.per.color, r: r + 2,
            palette: tone === "bad" ? ["#140a26", "#481c88", "#9a48ec", "#ecc8ff", "#ffffff"] : ["#2a1c08", "#9a6c18", "#ffd84a", "#fff09a", "#ffffff"],
          });
          hero = new Actor(out.per, out.x, TRAY[1] + 6);
          hero.scale = 2;
          hero.expr = tone === "bad" ? "shock" : "happy";
          hero.pose = tone === "bad" ? "idle" : "cheer";
          hero.z = 0;
          hero.hop(260);
          await ctx.wait(0.4);
          await reveal(ctx, pos, out.x, TRAY[1] - 46);
          await ctx.wait(1.4);
          ctx.resetCam();
          if (!ctx.decided) {
            await roundBanner(ctx, out.per, pos);
            out = null;
            hero = null;
          }
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
