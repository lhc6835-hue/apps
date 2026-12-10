// 팔씨름 토너먼트: 대진표대로 1:1 팔씨름. 힘 게이지가 밀고 밀리다가 끝까지 넘기면 승리!
// 막판 역전도 자주 나온다. 많을 땐 한 라운드를 동시에, 막판은 크게 한 경기씩. 벌칙 모드는 패자 토너먼트.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, shuffle, reveal, drawPerson, shadow } from "./common.js";
import { bake, vgrad, woodFloor, panel } from "../engine/bg.js";

function table(p, x, y, s) {
  p.rect(x - 22 * s, y - 2 * s, 44 * s, 6 * s, hex("#8a5a30"));
  p.rect(x - 22 * s, y - 2 * s, 44 * s, s, hex("#c88a50"));
  p.rect(x - 18 * s, y + 4 * s, 3 * s, 10 * s, hex("#5a3a20"));
  p.rect(x + 15 * s, y + 4 * s, 3 * s, 10 * s, hex("#5a3a20"));
}

/** 맞잡은 팔: 팔꿈치 둘 + 맞잡은 손. m: -1(왼쪽 승) ~ 1(오른쪽 승) */
function arms(p, x, y, s, m, ca, cb) {
  const ang = -Math.PI / 2 + m * 1.25; // 위(0)에서 좌우로 넘어감
  const hx = x + Math.cos(ang) * 14 * s, hy = y + Math.sin(ang) * 14 * s;
  const ex1 = x - 9 * s, ex2 = x + 9 * s;
  p.beam(ex1, y, hx, hy, 2.2 * s, hex(ca));
  p.beam(ex2, y, hx, hy, 2.2 * s, hex(cb));
  p.circle(hx, hy, 3 * s, hex("#f2c8a0"));
  p.circle(hx - s, hy - s, 1.5 * s, hex("#ffe0c0"));
  return [hx, hy];
}

export default {
  id: "armwrestle",
  name: "팔씨름 토너먼트",
  desc: "으으으…! 밀고 밀리는 1:1 힘겨루기, 역전도 있다",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: false,
  min: 2,
  max: 32,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#3a1a10"));
    p.rect(2, 16, 20, 3, hex("#c88a50"));
    p.beam(6, 16, 11, 8, 2, hex("#ff5a5a"));
    p.beam(18, 16, 13, 8, 2, hex("#3f8cff"));
    p.circle(12, 7, 3, hex("#f2c8a0"));
    p.line(3, 4, 6, 2, hex("#ffe066"));
    p.line(21, 4, 18, 2, hex("#ffe066"));
  },
  create(ctx) {
    const R = ctx.rng, S = ctx.session;
    const loserUp = S.cat.id === "penalty";
    const actors = new Map(ctx.people.map((per) => [per.id, Object.assign(new Actor(per, 240, 150), { pw: R.range(0.9, 1.1) })]));
    let matches = [], big = null, roundName = "";
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 150, ["#1a0c08", "#2a140c", "#3a1c10", "#4a2414"]);
      for (let i = 0; i < 6; i++) p.glow(40 + i * 80, 10, 70, hex("#ffb04a"), 0.12);
      woodFloor(p, 0, 150, 480, 120);
    });

    function layout() {
      const n = matches.length, cols = n > 8 ? 4 : n > 3 ? 3 : n;
      grid(n, 240, 140, 460, Math.ceil(n / cols) * 62, cols).forEach(([x, y], i) => {
        const m = matches[i];
        m.x = x;
        m.y = y;
      });
    }

    function newMatch(ps) {
      return { ps, m: 0, v: 0, t: 0, done: ps.length < 2, win: ps.length < 2 ? 0 : undefined, x: 240, y: 140, surge: 0 };
    }

    /** 경기 진행: 힘이 랜덤하게 오가다가 ±1을 넘기면 끝 */
    function step(m, dt) {
      if (m.done || !m.live) return;
      m.t += dt;
      const [a, b] = m.ps.map((p) => actors.get(p.id));
      m.surge -= dt;
      if (m.surge <= 0) {
        m.surge = R.range(0.35, 0.9);
        // 각자 힘 + 운. 밀리는 쪽이 가끔 역전의 기합!
        const behind = m.m > 0 ? -1 : 1;
        let push = (b.pw - a.pw) * 0.6 + R.gauss() * 0.9;
        if (Math.abs(m.m) > 0.55 && R.chance(0.28)) {
          push = behind * R.range(1.2, 2.2);
          m.yell = behind;
          m.yellT = 0.8;
          if (m === big) sfx.play("power1", { vol: 0.4 });
        }
        m.target = push;
      }
      m.v += ((m.target ?? 0) * 0.9 - m.v) * Math.min(1, dt * 3);
      // 시간이 지날수록 승부가 빨리 나게
      const k = 1 + m.t * 0.12;
      m.m += m.v * dt * 0.55 * k;
      m.yellT = Math.max(0, (m.yellT ?? 0) - dt);
      if (Math.abs(m.m) >= 1) {
        m.m = Math.sign(m.m);
        m.done = true;
        m.win = m.m < 0 ? 0 : 1;
      }
    }

    return {
      bg,
      update(dt) {
        for (const m of matches) step(m, dt);
        for (const a of actors.values()) a.update(dt);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        for (const m of matches) {
          if (big && m !== big) continue;
          const s = m === big ? 3 : 1;
          const x = m === big ? 240 : m.x, y = m === big ? 176 : m.y;
          const [pa, pb] = m.ps;
          if (m === big) p.glow(240, 150, 140, hex(loserUp ? "#ff4060" : "#ffb04a"), 0.2);
          const shake = m.live && !m.done ? Math.round(Math.sin(ctx.t * 50) * (s > 1 ? 1.5 : 0.6)) : 0;
          // 사람
          const lean = m.m * 4 * s;
          const tie = (k) => (m.done ? (m.win === k ? "happy" : "dead") : m.yellT > 0 && m.yell === (k ? 1 : -1) ? "shock" : "fight");
          drawPerson(p, pa, x - 26 * s + Math.min(0, lean) * 0.5, y + 4 * s, { scale: s, expr: tie(0), pose: m.done && m.win === 0 ? "cheer" : "idle" });
          if (pb) drawPerson(p, pb, x + 26 * s + Math.max(0, lean) * 0.5, y + 4 * s, { scale: s, expr: tie(1), flip: true, pose: m.done && m.win === 1 ? "cheer" : "idle" });
          if (pb) {
            table(p, x, y + 2 * s, s);
            const [hx, hy] = arms(p, x + shake, y - 2 * s, s, m.m, pa.color, pb.color);
            if (m.yellT > 0 && s > 1) p.glow(hx, hy, 18, hex("#ffe066"), 0.4);
            // 힘 게이지
            const gw = 40 * s, gy = y + 12 * s + 6;
            p.rect(x - gw / 2, gy, gw, 3 * Math.min(2, s), hex(pb.color));
            p.rect(x - gw / 2, gy, gw * (1 - (m.m + 1) / 2), 3 * Math.min(2, s), hex(pa.color));
            p.rect(x - 1, gy - 1, 2, 3 * Math.min(2, s) + 2, WHITE);
            const tagS = s > 1 ? 11 : 7, maxW = s > 1 ? 130 : 46;
            text(p, clip(pa.name, maxW, tagS), x - 26 * s, gy + (s > 1 ? 10 : 5), WHITE, { size: tagS, align: "center", outline: INK });
            text(p, clip(pb.name, maxW, tagS), x + 26 * s, gy + (s > 1 ? 10 : 5), WHITE, { size: tagS, align: "center", outline: INK });
          } else {
            text(p, clip(pa.name, 46, 7), x - 26 * s, y + 8, WHITE, { size: 7, align: "center", outline: INK });
            text(p, "부전승", x, y - 18, hex("#8ab0ff"), { size: 7, align: "center", outline: INK });
          }
          if (m.yellT > 0) {
            const yx = m.yell < 0 ? x - 26 * s : x + 26 * s;
            text(p, "으라차!", yx, y - 24 * s - 6, hex("#ffe066"), { size: s > 1 ? "b" : 7, align: "center", outline: INK });
          }
        }
      },
      drawUI(u) {
        text(u, roundName, 240, 6, WHITE, { size: 9, align: "center", outline: INK });
        if (loserUp) text(u, "패자 토너먼트: 계속 지는 사람이 벌칙", 240, 18, hex("#ff8a9a"), { size: 7, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(loserUp ? "이긴 사람은 빠져나가고, 진 사람끼리 또 붙어요" : "지면 탈락! 끝까지 이기면 우승");
        let round = 0;
        while (!ctx.decided) {
          const alive = shuffle(ctx.remaining, R);
          matches = [];
          for (let i = 0; i < alive.length; i += 2) matches.push(newMatch(alive.slice(i, i + 2)));
          const n = alive.length;
          roundName = n === 2 ? "결승!" : n <= 4 ? "준결승" : `${n}강`;
          if (loserUp) roundName = n === 2 ? "최후의 패자전!" : `패자전 ${n}명`;
          big = null;
          layout();
          const bigMode = matches.length <= 2;
          if (!bigMode) {
            await ctx.banner(roundName, `${matches.filter((m) => !m.done).length}경기 동시 진행`, "#ffb04a", { tone: "neutral", life: 1, wait: 0.8 });
            await ctx.prompt(round === 0 ? "레디… 고!" : "다음 라운드!");
            sfx.play("punch1", { vol: 0.5 });
            for (const m of matches) m.live = true;
            const grunt = sfx.play("depress", { vol: 0.12, loop: true, rate: 1.4 });
            const handled = new Set();
            const fresh = () => matches.filter((m) => m.done && m.ps.length === 2 && !handled.has(m));
            while (!ctx.decided) {
              await ctx.until(() => fresh().length || matches.every((m) => m.done));
              const list = fresh();
              if (!list.length) break;
              for (const m of list) {
                handled.add(m);
                if (ctx.decided) break;
                const lose = m.ps[1 - m.win], winP = m.ps[m.win];
                sfx.play("thud", { vol: 0.4, rate: 1.2 });
                ctx.fx.add("dust", { x: m.x + (m.win ? -14 : 14), y: m.y });
                const leave = loserUp ? winP : lose;
                const pos = loserUp ? ctx.good(winP.id) : ctx.out(lose.id);
                reveal(ctx, pos, m.x + (leave === m.ps[0] ? -26 : 26), m.y - 22);
              }
            }
            grunt.stop?.(0.2);
            await ctx.wait(0.8);
          } else {
            for (const m of matches) {
              if (ctx.decided) break;
              if (m.ps.length < 2) {
                await ctx.banner(`${m.ps[0].name} 부전승`, "", "#8ab0ff", { tone: "neutral", life: 0.9, wait: 0.7 });
                continue;
              }
              big = m;
              await ctx.banner(roundName, `${m.ps[0].name} vs ${m.ps[1].name}`, loserUp ? "#ff6a7a" : "#ffb04a", { tone: loserUp ? "bad" : "neutral", life: 1.2, wait: 1 });
              await ctx.prompt("레디… 고!");
              sfx.play("punch1", { vol: 0.6 });
              ctx.tension(n === 2 ? 2 : 1);
              const grunt = sfx.play("depress", { vol: 0.2, loop: true, rate: 1.2 });
              m.live = true;
              await ctx.until(() => m.done || Math.abs(m.m) > 0.85);
              if (!m.done) {
                ctx.slowmo(0.35, 0.9);
                await ctx.until(() => m.done);
              }
              grunt.stop?.(0.2);
              ctx.tension(0);
              sfx.play("impact2", { vol: 0.6 });
              ctx.shake(5, 0.3);
              ctx.hitstop(0.15);
              const hx = 240 + (m.win ? 1 : -1) * 40;
              ctx.fx.add("hitspark", { x: hx, y: 170, size: 1.5 });
              ctx.fx.add("dust", { x: hx, y: 182, size: 1.4 });
              const lose = m.ps[1 - m.win], winP = m.ps[m.win];
              const leave = loserUp ? winP : lose;
              const pos = loserUp ? ctx.good(winP.id) : ctx.out(lose.id);
              await reveal(ctx, pos, leave === m.ps[0] ? 162 : 318, 92);
              await ctx.wait(1);
              big = null;
            }
          }
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
