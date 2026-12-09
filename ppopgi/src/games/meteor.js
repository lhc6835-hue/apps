// 운석 피하기: 다들 들판을 뛰어다니는데 하늘에서 운석이! 바닥에 빨간 경고 원이 깜빡이면 도망쳐라.
// 맞으면 탈락. 끝까지 살아남은 사람이 승리.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad, stars } from "../engine/bg.js";

const X0 = 30, X1 = 450, Y0 = 120, Y1 = 248;

export default {
  id: "meteor",
  name: "운석 피하기",
  desc: "하늘에서 떨어지는 운석! 경고 원을 피해 도망쳐",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#1a0e2a"));
    p.line(2, 2, 13, 13, hex("#ff8a2a"));
    p.line(3, 2, 14, 13, hex("#ffe066"));
    p.circle(15, 15, 4, hex("#8a4a2a"));
    p.circle(14, 14, 2, hex("#c87a4a"));
    p.ellipse(15, 21, 7, 2, hex("#ff2a3a"));
  },
  create(ctx) {
    const R = ctx.rng;
    const actors = ctx.people.map((per) => {
      const a = new Actor(per, R.range(X0 + 20, X1 - 20), R.range(Y0 + 10, Y1 - 10));
      a.wx = a.x;
      a.wy = a.y;
      a.alive = true;
      return a;
    });
    const rocks = [], craters = [];
    let panic = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 110, ["#0a0618", "#1a0a28", "#3a1030", "#6a2030", "#a04028"]);
      stars(p, 9, 40, 0, 0, 480, 70);
      // 먼 산
      for (let x = 0; x < 480; x++) {
        const h = 14 + Math.sin(x * 0.03) * 8 + Math.sin(x * 0.11) * 4;
        p.rect(x, 110 - h, 1, h, hex("#2a1028"));
      }
      vgrad(p, 0, 108, 480, 162, ["#3a4a20", "#34441c", "#2e3e18", "#283614"]);
      for (let i = 0; i < 300; i++) p.px((i * 97) % 480, 110 + ((i * 53) % 160), hex(i % 3 ? "#4a5a28" : "#222e10"));
    });
    const alive = () => actors.filter((a) => a.alive);

    return {
      bg,
      update(dt) {
        for (const a of actors) {
          if (a.still) {
            a.running = false;
            a.update(dt);
            continue;
          }
          if (a.alive) {
            // 배회 + 위험 회피
            let fx = 0, fy = 0;
            for (const r of rocks) {
              if (r.hit) continue;
              const dx = a.x - r.x, dy = (a.y - r.y) * 1.5, d = Math.hypot(dx, dy);
              if (d < r.rad + 26) {
                const k = (r.rad + 26 - d) / (r.rad + 26);
                fx += (dx / (d || 1)) * k * a.brave;
                fy += (dy / (d || 1)) * k * a.brave;
              }
            }
            if (R.chance(dt * 0.8) || Math.hypot(a.wx - a.x, a.wy - a.y) < 4) {
              a.wx = R.range(X0, X1);
              a.wy = R.range(Y0, Y1);
            }
            const sp = 40 + panic * 40;
            let vx = (a.wx - a.x), vy = (a.wy - a.y);
            const l = Math.hypot(vx, vy) || 1;
            vx = (vx / l) * sp + fx * 140;
            vy = (vy / l) * sp * 0.7 + fy * 100;
            a.x = clamp(a.x + vx * dt, X0, X1);
            a.y = clamp(a.y + vy * dt, Y0, Y1);
            a.running = Math.hypot(vx, vy) > 10;
            if (Math.abs(vx) > 5) a.flip = vx < 0;
            a.expr = fx || fy ? "shock" : panic > 0.5 ? "shock" : "normal";
          } else if (a.vx) {
            a.x += a.vx * dt;
            a.vx *= Math.exp(-2 * dt);
          }
          a.update(dt);
        }
        for (const r of rocks) {
          r.t += dt;
          if (!r.hit && r.t >= r.dur) r.hit = true;
        }
        panic = Math.max(0, panic - dt * 0.3);
      },
      draw(p, frame) {
        for (const c of craters) {
          p.ellipse(c.x, c.y, c.r, c.r * 0.4, hex("#1a1408"));
          p.ellipse(c.x, c.y - 1, c.r - 3, c.r * 0.3, hex("#2a1e0e"));
          if (c.heat > 0) p.glow(c.x, c.y, c.r, hex("#ff6a2a"), c.heat * 0.4);
        }
        // 경고 원
        for (const r of rocks) {
          if (r.hit) continue;
          const u = r.t / r.dur, blink = Math.floor(r.t * (4 + u * 18)) % 2;
          softEllipse(p, r.x, r.y, r.rad, r.rad * 0.4, hex("#ff2030"), 0.15 + u * 0.2);
          softEllipse(p, r.x, r.y, r.rad * u, r.rad * 0.4 * u, hex("#ff2030"), 0.35);
          if (blink) {
            softEllipse(p, r.x, r.y, r.rad, r.rad * 0.4, hex("#ff6a6a"), 0.2);
            p.glow(r.x, r.y, r.rad, hex("#ff2020"), 0.2);
          }
        }
        ctx.fx.drawBack(frame);
        const list = actors.filter((a) => a.alive || a.vx).sort((a, b) => a.y - b.y);
        for (const a of list) a.draw(p, { tagSize: 7 });
        // 떨어지는 운석
        for (const r of rocks) {
          if (r.hit) continue;
          const u = r.t / r.dur, h = (1 - u) * (1 - u) * 260;
          const x = r.x + (1 - u) * r.dx, y = r.y - h;
          for (let k = 1; k < 8; k++) {
            const tx = x - (r.dx / 260) * k * 6 * (1 - u * 0.3) * 1.0, ty = y - k * 6;
            p.circle(tx, ty, Math.max(1, r.size - k * 0.6), k < 3 ? hex("#ffe066") : k < 5 ? hex("#ff8a2a") : hex("#a02a1a"), 1 - k / 9);
          }
          p.circle(x, y, r.size, hex("#5a2a1a"));
          p.circle(x - 1, y - 1, r.size - 2, hex("#8a4a2a"));
          p.px(x - 2, y - 2, hex("#ffb060"));
          p.glow(x, y, r.size * 3, hex("#ff8a2a"), 0.6);
        }
      },
      drawUI(u) {
        text(u, `생존 ${alive().length} / ${actors.length}`, 240, 6, hex("#ffb0b0"), { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("운석에 맞으면 탈락! 끝까지 살아남아라");
        for (const a of actors) a.brave = R.range(0.6, 1.4);
        await ctx.prompt("운석 접근 중…");
        sfx.play("alarm2", { vol: 0.3 });
        ctx.flash(0.4, "#ff6060");
        await ctx.banner("METEOR SHOWER", "경고 원을 피하세요!", "#ff6a5a", { tone: "bad", life: 1.4, wait: 1.2 });
        let wave = 0;
        while (!ctx.decided) {
          const live = alive();
          const fast = wave > 3;
          // 한 번에 1~3개, 그중 하나만 정확히 노림
          const n = Math.min(live.length, 1 + R.int(0, Math.min(2, Math.floor(wave / 2))));
          const victim = R.pick(live);
          const batch = [];
          for (let k = 0; k < n; k++) {
            const aim = k === 0;
            const tgt = aim ? victim : null;
            const dur = R.range(1.6, 2.4) / (fast ? 1.4 : 1) + k * 0.35;
            const r = { t: 0, dur, rad: 22, size: 5, dx: R.range(-120, 120), x: 0, y: 0, tgt, hit: false };
            // 노린 쪽은 목표의 미래 위치를 대충 따라감
            if (tgt) (r.x = tgt.x), (r.y = tgt.y);
            else (r.x = R.range(X0 + 10, X1 - 10)), (r.y = R.range(Y0, Y1));
            batch.push(r);
            rocks.push(r);
          }
          sfx.play("whistleFall", { vol: 0.4, rate: R.range(0.9, 1.1) });
          panic = 1;
          ctx.tension(live.length <= 3 ? 2 : 1);
          // 낙하 중 목표 추적 (마지막 0.4초는 고정: 살짝 비켜 갈 수도 있지만 판정은 목표 기준)
          await ctx.until(() => {
            for (const r of batch) if (r.tgt && r.t < r.dur - 0.45) {
              r.x += (r.tgt.x - r.x) * 0.08;
              r.y += (r.tgt.y - r.y) * 0.08;
            }
            if (batch.some((r) => r.tgt && r.t > r.dur - 0.25)) {
              const v = batch.find((r) => r.tgt);
              v.tgt.brave = 0; // 얼어붙음
              v.tgt.running = false;
              v.tgt.wx = v.tgt.x;
              v.tgt.wy = v.tgt.y;
            }
            return batch.every((r) => r.hit) || batch.some((r) => r.hit && !r.done);
          });
          for (const r of batch) {
            await ctx.until(() => r.hit);
            r.done = true;
            const big = r.tgt;
            ctx.fx.add("boom", { x: r.x, y: r.y, size: big ? 1.3 : 0.9 });
            sfx.play(big ? "expL" : "expM", { vol: big ? 0.8 : 0.5 });
            ctx.shake(big ? 8 : 4, big ? 0.5 : 0.3);
            ctx.flash(big ? 0.8 : 0.3, "#fff0c0");
            craters.push({ x: r.x, y: r.y, r: 16, heat: 1 });
            // 근처 사람들 휘청
            for (const a of alive()) {
              const d = Math.hypot(a.x - r.x, (a.y - r.y) * 1.5);
              if (d < 40 && a !== r.tgt) {
                a.hop(120);
                a.expr = "shock";
              }
            }
            if (big) {
              const v = r.tgt;
              v.alive = false;
              v.expr = "dead";
              v.tint = "#1a1418";
              v.tintK = 0.7;
              v.vx = R.sign() * 160;
              v.hop(260);
              ctx.hitstop(0.15);
              ctx.slowmo(0.4, 0.6);
              const pos = ctx.out(v.person.id);
              await ctx.wait(0.4);
              await reveal(ctx, pos, v.x, v.y - 40);
              await ctx.wait(0.4);
              ctx.fx.add("poof", { x: v.x, y: v.y });
              v.vx = 0;
              v.gone = true;
            }
          }
          for (const c of craters) c.heat = Math.max(0, c.heat - 0.5);
          rocks.length = 0;
          ctx.tension(0);
          for (const a of alive()) a.brave = R.range(0.6, 1.4);
          if (!ctx.decided) {
            if (alive().length <= 3 && !fast) await ctx.banner(`남은 ${alive().length}명!`, "다음 운석이 온다…", "#ffb0b0", { tone: "bad", life: 1, wait: 0.7 });
            else await ctx.wait(fast ? 0.3 : 0.7);
          }
          wave++;
        }
        // 생존자 환호
        for (const a of alive()) (a.still = true), (a.pose = "cheer"), (a.expr = "happy"), a.hop(160);
        await ctx.wait(0.6);
      },
    };
  },
};
