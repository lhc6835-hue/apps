// 로또 추첨기: 바람에 휘날리는 번호공들, 위쪽 흡입관으로 하나가 빨려 올라가 레일을 굴러온다.
// 받침대에서 빙글빙글 돌다 펑 하고 이름이 공개된다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner } from "./common.js";
import { bake, vgrad, stars } from "../engine/bg.js";

const CX = 150, CY = 142, RAD = 84;
const HOLE = [CX, CY - RAD];
const CUP = [362, 112];
const TUBE = [[CX, CY - RAD + 4], [CX, 26], [CX + 10, 16], [CUP[0] - 10, 16], [CUP[0], 26], [CUP[0], CUP[1] - 24]];

export function lottoBall(p, x, y, r, col, label, o = {}) {
  const c = hex(col);
  p.circle(x, y + 1, r, scale(c, 0.45));
  p.circle(x, y, r, c);
  p.circle(x - r * 0.15, y - r * 0.15, r * 0.82, mix(c, WHITE, 0.18));
  if (label !== undefined && r >= 5) {
    const rr = Math.max(3, r * 0.58);
    p.circle(x, y, rr, hex("#fbfbf4"));
    text(p, String(label), x, y - (r >= 14 ? 6 : 4), INK, { size: r >= 14 ? "b" : 7, align: "center" });
  }
  p.px(x - r * 0.5, y - r * 0.55, WHITE);
  if (r > 6) p.px(x - r * 0.5 + 1, y - r * 0.55, WHITE);
}

export default {
  id: "lotto",
  name: "로또 추첨기",
  desc: "바람 속 번호공이 흡입관으로 쏙! 진짜 추첨 방송처럼",
  kind: "single",
  cats: ["win", "order", "item", "penalty", "team", "seat", "pair"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.circle(11, 12, 9, hex("#bfe8ff"));
    p.ring(11, 12, 9, 1, hex("#ffffff"));
    p.circle(8, 14, 3, hex("#ff5a5a"));
    p.circle(13, 9, 3, hex("#3f8cff"));
    p.circle(14, 15, 3, hex("#ffc93c"));
    p.rect(10, 0, 3, 4, hex("#8a8aa0"));
    p.rect(6, 20, 11, 3, hex("#5a5a70"));
  },
  create(ctx) {
    const R = ctx.rng;
    const N = ctx.N, br = N > 28 ? 6 : N > 16 ? 7 : 8;
    const balls = ctx.people.map((per, i) => {
      const a = R.range(0, TAU), d = R.range(0, RAD - br - 4);
      return { per, num: i + 1, x: CX + Math.cos(a) * d, y: CY + RAD * 0.5 + R.range(-10, 20), vx: 0, vy: 0, in: true };
    });
    let air = 0.35, cap = null, show = null, hero = null, spin = 0;
    const drawn = [];
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#0a0a26", "#14123a", "#1e1650", "#2a1a5a"]);
      stars(p, 3, 60, 0, 0, 480, 140);
      // 무대 바닥
      p.rect(0, 222, 480, 48, hex("#1a1236"));
      for (let x = 0; x < 480; x += 24) p.rect(x, 222, 12, 2, hex("#3a2a6a"));
      // 기계 받침
      p.poly([[CX - 60, 222], [CX + 60, 222], [CX + 46, 236], [CX - 46, 236]], hex("#3a3a58"));
      p.rect(CX - 30, 210, 60, 14, hex("#4a4a6a"));
      p.rect(CX - 30, 210, 60, 2, hex("#7a7aa0"));
      // 받침대 (오른쪽)
      p.rect(CUP[0] - 26, CUP[1] + 16, 52, 6, hex("#c8a040"));
      p.rect(CUP[0] - 26, CUP[1] + 16, 52, 2, hex("#ffe08a"));
      p.rect(CUP[0] - 6, CUP[1] + 22, 12, 100, hex("#5a4a8a"));
      p.rect(CUP[0] - 22, 218, 44, 8, hex("#3a2a6a"));
      p.glow(CUP[0], CUP[1], 70, hex("#a080ff"), 0.15);
      // 뽑힌 공 선반
      p.rect(250, 236, 224, 26, hex("#120c28"));
      p.rect(250, 236, 224, 1, hex("#5a4a8a"));
    });
    const tubeLen = [];
    let L = 0;
    for (let i = 1; i < TUBE.length; i++) tubeLen.push((L += Math.hypot(TUBE[i][0] - TUBE[i - 1][0], TUBE[i][1] - TUBE[i - 1][1])));
    const along = (d) => {
      let i = tubeLen.findIndex((l) => l >= d);
      if (i < 0) return TUBE[TUBE.length - 1];
      const l0 = i ? tubeLen[i - 1] : 0, u = (d - l0) / (tubeLen[i] - l0), a = TUBE[i], b = TUBE[i + 1];
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    };

    function physics(dt) {
      const g = 260, list = balls.filter((b) => b.in);
      for (const b of list) {
        b.vy += g * dt;
        // 바닥 송풍구
        if (b.y > CY + 20 && R.chance(dt * 14 * air)) {
          b.vy -= R.range(140, 330) * (0.5 + air);
          b.vx += R.range(-90, 90) * (0.4 + air);
        }
        if (b.lure) {
          b.vx += (HOLE[0] - b.x) * dt * 12;
          b.vy += (HOLE[1] + 4 - b.y) * dt * 16;
        }
        b.vx *= Math.exp(-0.6 * dt);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        const dx = b.x - CX, dy = b.y - CY, d = Math.hypot(dx, dy), lim = RAD - br - 3;
        if (d > lim) {
          const nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
          b.x = CX + nx * lim;
          b.y = CY + ny * lim;
          if (vn > 0) {
            b.vx -= 1.7 * vn * nx;
            b.vy -= 1.7 * vn * ny;
            if (vn > 160 && R.chance(0.12)) sfx.play("tick2", { vol: 0.08, rate: R.range(1.4, 2) });
          }
        }
      }
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, m = br * 2;
          if (d2 < m * m && d2 > 0.01) {
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, o = (m - d) / 2;
            a.x -= nx * o;
            a.y -= ny * o;
            b.x += nx * o;
            b.y += ny * o;
            const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (rv < 0) {
              a.vx += rv * nx * 0.9;
              a.vy += rv * ny * 0.9;
              b.vx -= rv * nx * 0.9;
              b.vy -= rv * ny * 0.9;
            }
          }
        }
    }

    return {
      bg,
      update(dt) {
        physics(dt);
        if (cap && cap.d !== undefined) {
          cap.d += cap.v * dt;
          [cap.x, cap.y] = along(cap.d);
        }
        if (show) {
          show.t += dt;
          show.y += (CUP[1] - show.y) * Math.min(1, dt * 10);
        }
        spin += dt * (show?.spin ?? 0);
        hero?.update(dt);
      },
      draw(p, frame) {
        // 관
        for (let i = 1; i < TUBE.length; i++) {
          const a = TUBE[i - 1], b = TUBE[i];
          p.beam(a[0], a[1], b[0], b[1], br * 2 + 6, hex("#9ad8ff"), 0.18);
          p.line(a[0] - (a[1] === b[1] ? 0 : br + 3), a[1] - (a[1] === b[1] ? br + 3 : 0), b[0] - (a[1] === b[1] ? 0 : br + 3), b[1] - (a[1] === b[1] ? br + 3 : 0), hex("#d8f4ff"), 0.6);
        }
        // 유리구
        p.disc(CX, CY, RAD, hex("#7ac8ff"), 0.12);
        ctx.fx.drawBack(frame);
        for (const b of balls) if (b.in) lottoBall(p, b.x, b.y, br, b.per.color, b.num);
        p.ring(CX, CY, RAD, 2, hex("#d8f4ff"), 0.75);
        p.arc(CX, CY, RAD - 6, 3, -2.6, -1.9, WHITE, 0.5);
        p.arc(CX, CY, RAD - 6, 3, 0.4, 0.7, WHITE, 0.25);
        p.rect(HOLE[0] - br - 4, HOLE[1] - 4, br * 2 + 8, 6, hex("#8a8aa8"));
        // 바람 표시
        if (air > 0.5) for (let k = 0; k < 6; k++) {
          const x = CX - 40 + k * 16, y = CY + RAD - 8 - ((ctx.t * 140 * air + k * 23) % 40);
          p.line(x, y, x, y - 6, WHITE, 0.25 * air);
        }
        if (cap) lottoBall(p, cap.x, cap.y, br, cap.per.color, cap.num);
        if (show) {
          const r = 22 * ease.outBack(clamp(show.t * 2.5)), w = Math.cos(spin);
          p.glow(CUP[0], show.y, 40 + show.glow * 30, hex(show.glowCol ?? "#c8a0ff"), 0.3 + show.glow * 0.4);
          if (show.open) {
            lottoBall(p, CUP[0], show.y, r, show.per.color, show.num);
          } else {
            // 회전하는 공: 번호가 앞뒤로 돈다
            p.circle(CUP[0], show.y + 1, r, scale(hex(show.per.color), 0.45));
            p.circle(CUP[0], show.y, r, hex(show.per.color));
            p.circle(CUP[0] - r * 0.15, show.y - r * 0.15, r * 0.82, mix(hex(show.per.color), WHITE, 0.18));
            if (w > 0) {
              const ox = Math.sin(spin) * r * 0.5;
              p.ellipse(CUP[0] + ox, show.y, Math.max(1, r * 0.55 * w), r * 0.55, hex("#fbfbf4"));
              if (w > 0.6) text(p, String(show.num), CUP[0] + ox, show.y - 6, INK, { size: "b", align: "center" });
            }
            p.px(CUP[0] - 10, show.y - 12, WHITE);
          }
        }
        if (hero) hero.draw(p, { tagSize: 9, tagMax: 80 });
      },
      drawUI(u) {
        // 번호표 (공 번호 → 이름), 오른쪽 위
        const left = balls.filter((b) => b.in);
        text(u, `남은 공 ${left.length}`, CX, 4, WHITE, { size: 9, align: "center", outline: INK });
        // 뽑힌 공 선반
        const show5 = drawn.slice(-7);
        show5.forEach((d, i) => {
          const x = 268 + i * 31, tone = ctx.toneFor(d.pos);
          lottoBall(u, x, 248, 8, d.per.color, d.num);
          text(u, clip(d.per.name, 30, 7), x, 256, tone === "bad" ? hex("#ff8a9a") : tone === "good" ? GOLD[3] : hex("#c8d8ff"), { size: 7, align: "center", outline: INK });
        });
        if (drawn.length > 7) text(u, `+${drawn.length - 7}`, 256, 244, hex("#8a7ab8"), { size: 7, align: "center" });
      },
      async script() {
        ctx.setStatus("흡입관으로 빨려 올라온 공이 뽑혀요");
        let round = 0;
        while (!ctx.decided) {
          await ctx.prompt(round === 0 ? "송풍기 켜기!" : "다음 공 추첨!");
          const fast = round >= (ctx.session.full ? 2 : 3) && ctx.remaining.length > 4;
          // 바람 세게
          const wind = sfx.play("vapor", { vol: 0.25, loop: true, rate: 0.7 });
          for (let k = 0; k < 20; k++) {
            air = 0.35 + (k / 20) * 1.4;
            wind.rate?.(0.7 + k * 0.03);
            await ctx.wait(fast ? 0.03 : 0.06);
          }
          ctx.shake(1, 0.6);
          await ctx.wait(fast ? 0.6 : 1.4);
          // 하나가 흡입구로
          const pool = balls.filter((b) => b.in);
          const pick = pool[R.int(0, pool.length - 1)];
          pick.lure = true;
          ctx.tension(1);
          const t0 = ctx.t;
          await ctx.until(() => Math.hypot(pick.x - HOLE[0], pick.y - HOLE[1] - 4) < br + 6 || ctx.t - t0 > 2.5);
          pick.in = false;
          pick.lure = false;
          air = 0.6;
          wind.stop();
          sfx.play("whistle", { vol: 0.35, rate: 1.6 });
          sfx.play("puff", { vol: 0.4 });
          cap = { per: pick.per, num: pick.num, d: 0, v: fast ? 520 : 300, x: HOLE[0], y: HOLE[1] };
          await ctx.until(() => cap.d >= L);
          cap = null;
          sfx.play("land", { vol: 0.5, rate: 1.2 });
          show = { per: pick.per, num: pick.num, t: 0, y: CUP[1] - 20, spin: 14, glow: 0 };
          ctx.focus(CUP[0], CUP[1] + 10, fast ? 1.4 : 1.9);
          // 빙글빙글
          if (!fast) {
            ctx.tension(2);
            const roll = sfx.drumroll(1.6, { vol: 0.3 });
            for (let k = 0; k < 16; k++) {
              show.spin = 14 - k * 0.8;
              show.glow = k / 16;
              await ctx.wait(0.1);
            }
            roll.stop();
          } else await ctx.wait(0.5);
          ctx.tension(0);
          // 공개
          show.open = true;
          show.spin = 0;
          spin = 0;
          const pos = ctx.chosen(pick.per.id), tone = ctx.toneFor(pos);
          show.glowCol = tone === "bad" ? "#ff4060" : tone === "good" ? "#ffe066" : "#80c0ff";
          ctx.flash(0.8);
          ctx.hitstop(0.1);
          sfx.play("expS2", { vol: 0.5 });
          hero = new Actor(pick.per, CUP[0], CUP[1] + 98);
          hero.scale = 2;
          hero.expr = tone === "bad" ? "shock" : "happy";
          hero.pose = tone === "bad" ? "idle" : "cheer";
          hero.hop(200);
          const ray = ctx.isResult(pos) && !ctx.session.full ? ctx.fx.add("rays", { x: CUP[0], y: CUP[1], radius: 80, k: 0.6, palette: tone === "bad" ? ["#200814", "#601028", "#a01838", "#ff4060", "#ffd0d8"] : undefined }) : null;
          await reveal(ctx, pos, CUP[0], CUP[1] - 30);
          drawn.push({ per: pick.per, num: pick.num, pos });
          await ctx.wait(fast ? 0.7 : 1.4);
          ctx.resetCam();
          ray?.stop();
          show = null;
          hero = null;
          if (!ctx.decided) await roundBanner(ctx, pick.per, pos);
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
