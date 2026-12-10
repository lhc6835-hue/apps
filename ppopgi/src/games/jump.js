// 회전 막대 점프: 가운데 기둥에서 긴 막대가 빙글빙글. 막대가 지나갈 때 타이밍 맞춰 폴짝!
// 한 바퀴 돌 때마다 점점 빨라지고, 나중엔 막대가 두 개가 된다. 걸리면 저 멀리 날아가 탈락.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, ring, reveal, softEllipse } from "./common.js";
import { bake, vgrad, bayer } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const CX = 240, CY = 160, SQ = 0.5, HOP = 190, GRAV = 760;

const norm = (a) => ((a % TAU) + TAU) % TAU;

export default {
  id: "jump",
  name: "회전 막대 점프",
  desc: "빙글빙글 다가오는 막대를 폴짝! 점점 빨라져요",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#2a5a3a"));
    p.ellipse(12, 15, 11, 6, hex("#3c8a4a"));
    p.rect(11, 8, 3, 8, hex("#8a8aa0"));
    p.line(12, 15, 22, 19, hex("#ff5a3a"));
    p.line(12, 16, 22, 20, hex("#c83a2a"));
    p.circle(5, 8, 2, hex("#ffd8b8"));
    p.rect(4, 10, 3, 3, hex("#3f8cff"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const rad = Math.min(170, 70 + n * 5);
    const actors = ctx.people.map((per) => new Actor(per, CX, CY));
    ring(n, CX, CY, rad * 0.78, rad * 0.78 * SQ, R.range(0, TAU)).forEach(([x, y, a], i) => {
      const f = actors[i];
      f.x = x;
      f.y = y;
      f.ang = norm(Math.atan2((y - CY) / SQ, x - CX));
      f.r = rad * 0.78;
      f.grav = GRAV;
      f.on = true;
      f.armed = true;
      f.skill = R.range(0.85, 1.15);
      f.flip = x > CX;
    });
    let arm = R.range(0, TAU), w = 0, arms = 1, spinning = false, laps = 0, lapAcc = 0, level = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#4aa0e0", "#6ab8ec", "#8ccaf0", "#b0dcf4"]);
      const RR = new Rng(11);
      for (let i = 0; i < 8; i++) {
        const x = RR.range(0, 480), y = RR.range(10, 50), s = RR.range(16, 30);
        p.ellipse(x, y, s, s * 0.35, hex("#ffffff"));
        p.ellipse(x + s * 0.4, y - 4, s * 0.5, s * 0.3, hex("#ffffff"));
      }
      for (let x = 0; x < 480; x++) {
        const h = 70 + Math.sin(x * 0.02) * 8 + Math.sin(x * 0.051) * 5;
        for (let y = Math.floor(h); y < 270; y++) p.px(x, y, (x + y) % 9 === 0 ? hex("#3a8a3e") : y < h + 3 ? hex("#5ab85a") : hex("#46a24a"));
      }
      for (let i = 0; i < 260; i++) {
        const x = RR.range(0, 480), y = RR.range(80, 270);
        p.px(x, y, hex(RR.chance(0.5) ? "#6ac86a" : "#3a8a3e"));
      }
      // 모래 원판
      p.ellipse(CX, CY + 4, rad + 14, (rad + 14) * SQ, hex("#b89458"));
      p.ellipse(CX, CY, rad + 14, (rad + 14) * SQ, hex("#e8cc8a"));
      for (let y = Math.floor(CY - (rad + 14) * SQ); y < CY + (rad + 14) * SQ; y++)
        for (let x = CX - rad - 14; x < CX + rad + 14; x++) {
          const dx = (x - CX) / (rad + 14), dy = (y - CY) / ((rad + 14) * SQ);
          if (dx * dx + dy * dy < 1 && bayer(x, y) < 0.12) p.px(x, y, hex("#d8b874"));
        }
    });

    const armTip = (a, len = rad + 6) => [CX + Math.cos(a) * len, CY + Math.sin(a) * len * SQ];

    function hit(f) {
      f.on = false;
      f.expr = "dead";
      f.pose = "down";
      const out = 1;
      f.vx = Math.cos(f.ang + (w > 0 ? 1 : -1) * 0.9) * 220 * out;
      f.vy = Math.sin(f.ang + (w > 0 ? 1 : -1) * 0.9) * 220 * SQ;
      f.vz = 260;
      f.z = Math.max(f.z, 1);
      f.flying = true;
      sfx.play("punch2", { vol: 0.55 });
      sfx.play("fall3", { vol: 0.35, delay: 0.1 });
      ctx.fx.add("hitspark", { x: f.x, y: f.y - 8, size: 1 });
      ctx.hitstop(0.08);
      ctx.shake(3, 0.2);
      ctx.pop(f.x, f.y - 24, "딱!", "#ff8a6a", { size: "b", life: 0.7 });
    }

    const queue = [];

    return {
      bg,
      update(dt) {
        if (spinning) {
          const prev = arm;
          arm += w * dt;
          lapAcc += Math.abs(w * dt);
          // 막대가 사람 각도를 지나가는지 검사, 그리고 미리 점프 결정
          for (const f of actors) {
            if (!f.on) continue;
            for (let k = 0; k < arms; k++) {
              const off = (k * TAU) / arms;
              // 막대가 사람에게 도달할 때까지 남은 시간
              const d = w > 0 ? norm(f.ang - (arm + off)) : norm(arm + off - f.ang);
              const tLeft = d / Math.abs(w);
              if (f.armed && f.z <= 0.01 && tLeft < f.lead) {
                f.hop(HOP);
                f.armed = false;
                if (R.chance(0.35)) sfx.play(R.chance(0.5) ? "jump1" : "jump2", { vol: 0.18, rate: R.range(1, 1.3) });
              }
              // 지나감: 이전 프레임엔 아직, 이번엔 지나침
              const dPrev = w > 0 ? norm(f.ang - (prev + off)) : norm(prev + off - f.ang);
              if (dPrev < 1 && d > TAU - 1) {
                if (f.z < 7 && actors.filter((a) => a.on).length > 1) hit(f), queue.push(f);
                else {
                  f.armed = true;
                  f.lead = this.pickLead(f);
                }
              }
            }
          }
          if (lapAcc >= TAU) {
            lapAcc -= TAU;
            laps++;
          }
        }
        for (const f of actors) {
          if (f.flying) {
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.spin += dt * 14;
          } else if (f.on && f.z <= 0.01 && !f.armed && spinning) {
            // 착지했으면 다음 막대를 준비
            f.armed = true;
            f.lead = this.pickLead(f);
          }
          f.update(dt);
          if (f.on) {
            f.expr = f.z > 0 ? "happy" : level >= 3 ? "shock" : "fight";
            f.pose = f.z > 0 ? "cheer" : "idle";
          }
        }
      },
      /** 막대가 닿기 몇 초 전에 뛸지. 공중에 있는 시간 ≈ 0.5초. 맞게 뛰면 0.05~0.45초 */
      pickLead(f) {
        const sd = (0.05 + level * 0.025) / f.skill;
        let lead = 0.24 + R.gauss() * sd;
        if (R.chance(0.01 + level * 0.012)) lead = R.chance(0.5) ? R.range(0.5, 0.75) : 0.005; // 멍 때림
        return lead;
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = actors.filter((a) => !a.gone);
        // 막대 뒤쪽 사람 먼저
        const armYs = Array.from({ length: arms }, (_, k) => arm + (k * TAU) / arms);
        const drawArm = (a) => {
          const [tx, ty] = armTip(a);
          softEllipse(p, (CX + tx) / 2, (CY + ty) / 2 + 3, Math.abs(tx - CX) / 2 + 3, Math.abs(ty - CY) / 2 + 2, hex("#000000"), 0.12);
          p.beam(CX, CY - 4, tx, ty - 4, 3, hex("#c83a2a"));
          p.line(CX, CY - 5, tx, ty - 5, hex("#ff6a4a"));
          p.circle(tx, ty - 4, 3, hex("#ffe066"));
        };
        const back = list.filter((a) => a.y < CY).sort((a, b) => a.y - b.y);
        const front = list.filter((a) => a.y >= CY).sort((a, b) => a.y - b.y);
        for (const a of back) a.draw(p, { tagSize: 7 });
        for (const a of armYs) if (Math.sin(a) < 0) drawArm(a);
        // 기둥
        p.rect(CX - 5, CY - 26, 10, 26, hex("#7a7a90"));
        p.rect(CX - 5, CY - 26, 3, 26, hex("#a8a8c0"));
        p.ellipse(CX, CY - 26, 7, 3, hex("#c8c8e0"));
        p.circle(CX, CY - 30, 3, spinning ? (Math.floor(ctx.t * 8) % 2 ? hex("#ff4a4a") : hex("#ffe066")) : hex("#5a5a70"));
        for (const a of armYs) if (Math.sin(a) >= 0) drawArm(a);
        for (const a of front) a.draw(p, { tagSize: 7 });
      },
      drawUI(u) {
        text(u, `남은 사람 ${actors.filter((a) => a.on).length}`, 240, 6, WHITE, { size: "b", align: "center", outline: INK });
        if (spinning) text(u, `속도 ${level + 1}단계${arms > 1 ? " · 막대 2개!" : ""}`, 240, 20, level >= 3 ? hex("#ff8a6a") : hex("#ffe066"), { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("막대에 걸리면 탈락! 한 바퀴마다 빨라져요");
        await ctx.prompt("막대 돌리기!");
        sfx.play("mech", { vol: 0.5 });
        w = 1.6 * R.sign();
        for (const f of actors) f.lead = this.pickLead(f);
        spinning = true;
        const hum = sfx.play("mech2", { vol: 0.12, loop: true, rate: 0.8 });
        ctx.tension(1);
        let lastLap = 0;
        while (!ctx.decided) {
          await ctx.until(() => queue.length || laps > lastLap);
          while (queue.length && !ctx.decided) {
            const f = queue.shift();
            await ctx.wait(0.35);
            ctx.fx.add("poof", { x: f.x, y: f.y });
            const pos = ctx.out(f.person.id);
            f.gone = true;
            f.flying = false;
            if (actors.filter((a) => a.on).length <= 2) ctx.tension(2);
            await reveal(ctx, pos, clamp(f.x, 40, 440), clamp(f.y - 26, 40, 250));
          }
          if (laps > lastLap) {
            lastLap = laps;
            level++;
            w = Math.sign(w) * Math.min(5.2, Math.abs(w) * 1.17);
            sfx.play("power2", { vol: 0.3, rate: 0.8 + level * 0.05 });
            hum.stop?.(0.1);
            if (level === 4 && arms === 1) {
              arms = 2;
              ctx.banner("막대가 두 개로!", "", "#ff8a6a", { tone: "bad", life: 1, wait: 0 });
              sfx.play("alarm", { vol: 0.35 });
            } else if (level === 7) {
              w = -w;
              ctx.pop(240, 40, "반대로 돈다!", "#ffe066", { ui: true, size: "b", scale: 2, life: 1 });
              sfx.play("whistleFall", { vol: 0.35 });
            } else ctx.pop(240, 40, "빨라진다!", "#ffe066", { ui: true, size: "b", life: 0.8 });
          }
        }
        spinning = false;
        ctx.tension(0);
        sfx.play("shutdown", { vol: 0.4 });
        for (const a of actors) if (a.on) (a.pose = "cheer"), (a.expr = "happy");
        await ctx.wait(0.5);
      },
    };
  },
};
