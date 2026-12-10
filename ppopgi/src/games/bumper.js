// 범퍼카 풍선 배틀: 모두 범퍼카 뒤에 풍선을 달고 출발. 남의 뒤를 들이받으면 풍선이 펑!
// 풍선을 다 잃으면 탈락. 시간이 지날수록 다들 더 사나워진다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, drawPerson, reveal, softEllipse } from "./common.js";
import { bake, vgrad, bayer } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const AX0 = 24, AX1 = 456, AY0 = 74, AY1 = 252, SQ = 0.62, RAD = 11;

export default {
  id: "bumper",
  name: "범퍼카 풍선 배틀",
  desc: "뒤를 들이받으면 풍선이 펑! 마지막까지 달리는 차가 승리",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#2a2a44"));
    p.ellipse(10, 16, 8, 5, hex("#3f8cff"));
    p.ellipse(10, 15, 6, 3, hex("#8ac0ff"));
    p.circle(9, 10, 3, hex("#ffd8b8"));
    p.line(4, 15, 3, 7, hex("#c8c8d8"));
    p.circle(3, 5, 3, hex("#ff4a5a"));
    p.circle(19, 7, 3, hex("#ffe066"));
    p.line(19, 10, 16, 15, hex("#c8c8d8"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const lives = n > 16 ? 1 : 2;
    const cars = ctx.people.map((per, i) => {
      const a = (i / n) * TAU;
      const c = {
        person: per,
        x: 240 + Math.cos(a) * 150,
        y: (AY0 + AY1) / 2 + Math.sin(a) * 60,
        h: a + Math.PI + R.range(-0.4, 0.4),
        v: 0,
        vx: 0,
        vy: 0,
        bal: lives,
        on: true,
        expr: "fight",
        t: R.range(0, 9),
        target: null,
        retarget: 0,
        skill: R.range(0.85, 1.15),
        white: 0,
        pops: [],
        spinT: 0,
        a: 1,
      };
      return c;
    });
    let drive = false, rage = 1, lastPop = 0, sudden = false;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 70, ["#1a0a2a", "#2a1040", "#3a1450", "#4a1a5a"]);
      const RR = new Rng(4);
      for (let i = 0; i < 40; i++) p.glow(RR.range(0, 480), RR.range(4, 40), 3, hex(RR.pick(["#ff4a8a", "#ffe066", "#4ad8ff", "#8aff8a"])), 0.6);
      text(p, "BUMPER ARENA", 240, 16, hex("#ffe066"), { size: "b", scale: 2, align: "center", outline: INK });
      // 바닥
      for (let y = AY0 - 6; y < 270; y++)
        for (let x = 0; x < 480; x++) {
          const inside = x >= AX0 && x <= AX1 && y >= AY0 && y <= AY1;
          p.px(x, y, inside ? (((x >> 4) + (y >> 3)) % 2 ? hex("#3a3a52") : hex("#34344a")) : hex("#1a1a28"));
        }
      // 고무 펜스
      for (let x = AX0 - 6; x < AX1 + 6; x += 6) {
        p.rect(x, AY0 - 8, 6, 6, hex((x / 6) % 2 ? "#ff4a4a" : "#f2f2f2"));
        p.rect(x, AY1 + 2, 6, 6, hex((x / 6) % 2 ? "#ff4a4a" : "#f2f2f2"));
      }
      for (let y = AY0 - 8; y < AY1 + 8; y += 6) {
        p.rect(AX0 - 8, y, 6, 6, hex((y / 6) % 2 ? "#ff4a4a" : "#f2f2f2"));
        p.rect(AX1 + 2, y, 6, 6, hex((y / 6) % 2 ? "#ff4a4a" : "#f2f2f2"));
      }
    });
    const live = () => cars.filter((c) => c.on);
    const queue = [];

    function popBalloon(victim, by) {
      if (victim.bal <= 0) return;
      // 마지막 생존자는 지킨다
      if (victim.bal === 1 && live().filter((c) => c.bal > 0).length <= 1) return;
      victim.bal--;
      lastPop = ctx.t;
      const [bx, by2] = balloonPos(victim, victim.bal);
      ctx.fx.add("hitspark", { x: bx, y: by2, size: 0.8 });
      ctx.fx.add("confetti", { x: bx, y: by2, count: 10, power: 0.4, palette: [victim.person.color, "#ffffff"] });
      sfx.play("expS", { vol: 0.4, rate: 1.6 });
      ctx.pop(bx, by2 - 6, "펑!", "#ffe066", { size: "b", life: 0.7 });
      ctx.hitstop(0.05);
      victim.expr = "shock";
      victim.white = 0.4;
      victim.spinT = 0.7;
      by.expr = "happy";
      if (victim.bal <= 0) {
        victim.on = false;
        queue.push(victim);
      }
    }

    const balloonPos = (c, k) => {
      const bx = -Math.cos(c.h), by = -Math.sin(c.h) * SQ;
      return [c.x + bx * 10 + (k - (lives - 1) / 2) * 6, c.y + by * 10 - 30 - k * 2 + Math.sin(c.t * 3 + k) * 1.5];
    };

    return {
      bg,
      update(dt) {
        const L = live();
        for (const c of cars) {
          c.t += dt;
          c.white = Math.max(0, c.white - dt);
          if (!c.on) {
            c.v *= Math.exp(-3 * dt);
            c.x += Math.cos(c.h) * c.v * dt;
            c.y += Math.sin(c.h) * c.v * dt * SQ;
            continue;
          }
          if (!drive) continue;
          if (c.spinT > 0) {
            c.spinT -= dt;
            c.h += dt * 12;
            c.v *= Math.exp(-2 * dt);
          } else {
            c.retarget -= dt;
            if (c.retarget <= 0 || !c.target || !c.target.on) {
              const others = L.filter((o) => o !== c);
              others.sort((p, q) => Math.hypot(p.x - c.x, p.y - c.y) - Math.hypot(q.x - c.x, q.y - c.y));
              c.target = R.chance(0.65) ? others[0] : R.pick(others);
              c.retarget = R.range(1.5, 3.5);
            }
            const t = c.target;
            let gx = 240, gy = (AY0 + AY1) / 2;
            if (t) {
              // 상대의 뒤쪽을 노림
              const back = sudden ? 0 : 14;
              gx = t.x - Math.cos(t.h) * back;
              gy = t.y - Math.sin(t.h) * back * SQ;
            }
            // 벽 근처면 안쪽으로
            if (c.x < AX0 + 30) gx = Math.max(gx, c.x + 60);
            if (c.x > AX1 - 30) gx = Math.min(gx, c.x - 60);
            if (c.y < AY0 + 20) gy = Math.max(gy, c.y + 40);
            if (c.y > AY1 - 20) gy = Math.min(gy, c.y - 40);
            const want = Math.atan2((gy - c.y) / SQ, gx - c.x);
            let d = want - c.h;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            c.h += clamp(d, -1, 1) * dt * (sudden ? 7 : 2.6) + Math.sin(c.t * 1.7) * dt * 0.6;
            // 가끔 부스터로 돌진 (서로 꼬리만 쫓으며 빙빙 도는 걸 깨 줌)
            c.dash = Math.max(0, (c.dash ?? 0) - dt);
            if (!c.dash && R.chance(dt * 0.12 * rage) && t && Math.abs(d) < 0.5) {
              c.dash = 0.7;
              sfx.play("power2", { vol: 0.15, rate: 1.5 });
              ctx.pop(c.x, c.y - 34, "부스터!", "#8affff", { size: 7, life: 0.6 });
            }
            const top = 58 * rage * c.skill * (c.dash ? 1.9 : 1);
            c.v += (top - c.v) * Math.min(1, dt * 1.5);
          }
          c.x += Math.cos(c.h) * c.v * dt + c.vx * dt;
          c.y += Math.sin(c.h) * c.v * dt * SQ + c.vy * dt;
          c.vx *= Math.exp(-4 * dt);
          c.vy *= Math.exp(-4 * dt);
          // 벽
          if (c.x < AX0 + RAD || c.x > AX1 - RAD) {
            c.x = clamp(c.x, AX0 + RAD, AX1 - RAD);
            c.h = Math.PI - c.h;
            c.v *= 0.6;
            sfx.play("thud2", { vol: 0.12, rate: 1.3 });
          }
          if (c.y < AY0 + RAD * SQ || c.y > AY1 - 2) {
            c.y = clamp(c.y, AY0 + RAD * SQ, AY1 - 2);
            c.h = -c.h;
            c.v *= 0.6;
            sfx.play("thud2", { vol: 0.12, rate: 1.3 });
          }
          c.expr = c.spinT > 0 ? "shock" : c.v > 70 ? "fight" : c.expr === "happy" && R.chance(dt) ? "fight" : c.expr;
        }
        // 충돌
        for (let i = 0; i < L.length; i++)
          for (let j = i + 1; j < L.length; j++) {
            const a = L[i], b = L[j];
            const dx = b.x - a.x, dy = (b.y - a.y) / SQ, d = Math.hypot(dx, dy);
            if (d >= RAD * 2 || d < 0.01) continue;
            const nx = dx / d, ny = dy / d, o = (RAD * 2 - d) / 2;
            a.x -= nx * o;
            a.y -= ny * o * SQ;
            b.x += nx * o;
            b.y += ny * o * SQ;
            const avx = Math.cos(a.h) * a.v, avy = Math.sin(a.h) * a.v, bvx = Math.cos(b.h) * b.v, bvy = Math.sin(b.h) * b.v;
            const rv = (avx - bvx) * nx + (avy - bvy) * ny;
            if (rv <= 8) continue;
            // 누가 누구의 뒤를 쳤나: 맞은 쪽의 진행 방향과 충돌 방향이 같으면 뒤를 맞은 것
            const bBack = Math.cos(b.h) * nx + Math.sin(b.h) * ny; // a→b 방향과 b의 진행 방향
            const aBack = -(Math.cos(a.h) * nx + Math.sin(a.h) * ny);
            const aHead = Math.cos(a.h) * nx + Math.sin(a.h) * ny, bHead = -(Math.cos(b.h) * nx + Math.sin(b.h) * ny);
            a.vx -= nx * rv * 1.4;
            a.vy -= ny * rv * 1.4 * SQ;
            b.vx += nx * rv * 1.4;
            b.vy += ny * rv * 1.4 * SQ;
            a.v *= 0.5;
            b.v *= 0.5;
            sfx.play(R.chance(0.5) ? "hit1" : "hit2", { vol: Math.min(0.4, rv / 200), rate: R.range(0.8, 1.1) });
            ctx.fx.add("hitspark", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 6, size: 0.5 });
            if (rv > (sudden ? 12 : 30)) {
              // 더 정면으로 들이받은 쪽이 이김. 비슷하면(정면충돌) 가끔 운으로.
              const diff = aHead - bHead;
              if ((bBack > 0.3 && aHead > 0.6) || diff > 0.7) popBalloon(b, a);
              else if ((aBack > 0.3 && bHead > 0.6) || diff < -0.7) popBalloon(a, b);
              else if (sudden || R.chance(0.12 * rage)) diff >= 0 ? popBalloon(b, a) : popBalloon(a, b);
            }
          }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = cars.filter((c) => c.a > 0).sort((a, b) => a.y - b.y);
        for (const c of list) {
          const col = hex(c.person.color), body = c.on ? col : mix(col, hex("#4a4a5a"), 0.7);
          const fx = Math.cos(c.h), fy = Math.sin(c.h) * SQ;
          softEllipse(p, c.x, c.y + 3, 14, 7, hex("#000000"), 0.3);
          // 차체 (아래 고무 링 + 몸통)
          p.ellipse(c.x, c.y + 1, 13, 7, hex("#1a1a24"));
          p.ellipse(c.x, c.y - 1, 12, 6, body);
          p.ellipse(c.x + fx * 4, c.y - 2 + fy * 4, 7, 3, mix(body, WHITE, 0.35));
          // 앞 범퍼 표시
          p.circle(c.x + fx * 11, c.y - 1 + fy * 11, 2, hex("#ffe066"));
          drawPerson(p, c.person, c.x - fx * 2, c.y - 2 - fy * 2, { pose: "sit", expr: c.on ? c.expr : "dead", flip: fx < 0, white: c.white > 0.2, a: c.a });
          // 안테나 + 풍선
          if (c.on || c.bal > 0)
            for (let k = 0; k < c.bal; k++) {
              const [bx, by] = balloonPos(c, k);
              p.line(c.x - fx * 9, c.y - 4 - fy * 9, bx, by + 5, hex("#c8c8d8"));
              p.ellipse(bx, by, 4, 5, col);
              p.px(bx - 1, by - 2, mix(col, WHITE, 0.7));
              p.px(bx, by + 5, mix(col, INK, 0.3));
            }
          text(p, clip(c.person.name, 44, 7), c.x, c.y + 6, c.on ? WHITE : hex("#9090a8"), { size: 7, align: "center", outline: INK });
        }
      },
      drawUI(u) {
        text(u, `남은 차 ${live().length}${sudden ? " · 서든데스" : ""}`, 240, 52, sudden ? hex("#ff8a9a") : WHITE, { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(`뒤를 받히면 풍선이 터져요! 풍선 ${lives}개를 다 잃으면 탈락`);
        await ctx.prompt("시동 걸기!");
        sfx.play("poweron", { vol: 0.5 });
        await ctx.wait(0.4);
        sfx.play("whistle", { vol: 0.5 });
        drive = true;
        lastPop = ctx.t;
        const motor = sfx.play("robot", { vol: 0.08, loop: true, rate: 0.6 });
        ctx.tension(1);
        while (!ctx.decided) {
          await ctx.until(() => queue.length || ctx.t - lastPop > 6);
          if (!queue.length) {
            // 한동안 아무도 안 터지면 더 빨라짐
            rage = Math.min(2.2, rage + 0.2);
            lastPop = ctx.t;
            if (sudden && rage >= 2) {
              // 그래도 안 끝나면 하늘에서 번개가 풍선 하나를 터뜨림
              const pool = live().filter((c) => c.bal > 0);
              const v = R.pick(pool);
              const [bx, by] = balloonPos(v, v.bal - 1);
              ctx.fx.add("bolt", { x: bx, y: by, height: by });
              sfx.play("laser2", { vol: 0.4 });
              ctx.flash(0.4, "#d8e8ff");
              popBalloon(v, v);
            } else if (!sudden && rage >= 1.4) {
              sudden = true;
              sfx.play("alarm", { vol: 0.4 });
              ctx.banner("서든데스!", "이제 부딪히기만 해도 펑!", "#ff6a7a", { tone: "bad", life: 1.2, wait: 0 });
            } else ctx.pop(240, 66, "더 빠르게!", "#ff8a6a", { ui: true, size: "b", life: 0.9 });
            sfx.play("power2", { vol: 0.3 });
            continue;
          }
          while (queue.length && !ctx.decided) {
            const c = queue.shift();
            await ctx.wait(0.4);
            ctx.fx.add("poof", { x: c.x, y: c.y, size: 0.8 });
            sfx.play("shutdown", { vol: 0.3, rate: 1.4 });
            const pos = ctx.out(c.person.id);
            if (live().length <= 2) ctx.tension(2);
            rage = Math.max(rage, Math.min(2.2, 1 + (1 - live().length / n) * 0.8));
            await reveal(ctx, pos, c.x, c.y - 30);
            // 탈락 차는 서서히 사라짐
            const fade = () => (c.a = Math.max(0, c.a - 0.05));
            c.fading = true;
            for (let k = 0; k < 20; k++) ctx.wait(0.04 * k).then(fade, () => {});
          }
        }
        drive = false;
        motor.stop?.(0.3);
        ctx.tension(0);
        for (const c of cars) if (c.on) (c.expr = "happy"), (c.v = 0);
        await ctx.wait(0.6);
      },
    };
  },
};
