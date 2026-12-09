// 가위바위보 토너먼트: 대진표대로 1:1 맞대결. 비기면 다시! 많을 땐 한 라운드를 동시에, 막판은 크게 1:1.
// 벌칙 모드는 "진 사람이 올라가는" 패자 토너먼트.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, shuffle, reveal } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";

const HANDS = {
  rock: [
    "..bbbbbb..",
    ".baaaaaab.",
    "baaaaaaaab",
    "baaaaaaaab",
    "bacacacaab",
    "baaaaaaaab",
    ".baaaaaab.",
    "..bbbbbb..",
  ],
  paper: [
    ".b.b.b.b..",
    "babababab.",
    "babababab.",
    "babababab.",
    "baaaaaaab.",
    "baaaaaaabb",
    "baaaaaaaab",
    "baaaaaaab.",
    ".baaaaab..",
    "..bbbbb...",
  ],
  scissors: [
    ".b....b...",
    "bab..bab..",
    "bab..bab..",
    ".bab.bab..",
    ".babbab...",
    "..baab....",
    ".baaaabb..",
    "baacaaaab.",
    "baaaaaaab.",
    ".baaaaab..",
    "..bbbbb...",
  ],
};
const BEATS = { rock: "scissors", scissors: "paper", paper: "rock" };
const KIND = ["rock", "paper", "scissors"];
const NAME = { rock: "바위", paper: "보", scissors: "가위" };

function hand(p, kind, x, y, s = 1, flip = false) {
  const rows = HANDS[kind], h = rows.length, w = rows[0].length;
  const pal = { a: hex("#ffd8b0"), b: hex("#5a2a1a"), c: hex("#d8a880") };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const ch = rows[j][i];
      if (ch === ".") continue;
      const ii = flip ? w - 1 - i : i;
      p.rect(Math.round(x - (w * s) / 2 + ii * s), Math.round(y - (h * s) / 2 + j * s), s, s, pal[ch]);
    }
}

export default {
  id: "rps",
  name: "가위바위보 대회",
  desc: "토너먼트 가위바위보! 벌칙은 지는 사람이 올라가요",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: false,
  min: 2,
  max: 32,
  icon(p) {
    hand(p, "scissors", 7, 9, 1);
    hand(p, "rock", 16, 16, 1);
  },
  create(ctx) {
    const R = ctx.rng, S = ctx.session;
    const loserUp = S.cat.id === "penalty";
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, 240, 150)]));
    let matches = [], duel = null, roundName = "";
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#0a1a3a", "#10244a", "#163058", "#1c3a66"]);
      for (let i = 0; i < 12; i++) p.glow(40 * i + 20, 0, 60, hex("#4a7aff"), 0.08);
      p.rect(0, 226, 480, 44, hex("#0a1228"));
      p.rect(0, 226, 480, 2, hex("#3a5aa8"));
    });

    function matchLayout() {
      const n = matches.length, cols = n > 8 ? 4 : n > 3 ? 3 : n;
      grid(n, 240, 132, 460, Math.ceil(n / cols) * 56, cols).forEach(([x, y], i) => {
        const m = matches[i];
        m.x = x;
        m.y = y;
        const [a, b] = m.ps.map((per) => actors.get(per.id));
        a.tx = x - 26;
        a.ty = y + 10;
        a.flip = false;
        if (b) {
          b.tx = x + 26;
          b.ty = y + 10;
          b.flip = true;
        }
      });
    }

    async function shoot(list, big) {
      // 가위! 바위! 보!
      for (const m of list) (m.h = null), (m.shake = 0);
      const words = ["가위!", "바위!", "보!"];
      for (let k = 0; k < 3; k++) {
        for (const m of list) m.shake = 1;
        sfx.play(k < 2 ? "hit2" : "punch1", { vol: k < 2 ? 0.35 : 0.5, rate: 1 + k * 0.15 });
        ctx.pop(240, big ? 46 : 24, words[k], k < 2 ? "#ffffff" : "#ffe066", { ui: true, size: "b", scale: big ? 3 : 2, life: 0.45, rise: 4 });
        await ctx.wait(big ? 0.42 : 0.3);
      }
      for (const m of list) {
        m.shake = 0;
        m.h = m.ps.map(() => R.pick(KIND));
      }
      ctx.shake(big ? 4 : 2, 0.2);
      ctx.flash(big ? 0.4 : 0.15);
      await ctx.wait(big ? 0.7 : 0.45);
    }

    return {
      bg,
      update(dt) {
        for (const a of actors.values()) {
          if (a.tx !== undefined) {
            a.x += (a.tx - a.x) * Math.min(1, dt * 7);
            a.y += (a.ty - a.y) * Math.min(1, dt * 7);
          }
          a.update(dt);
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        if (duel) {
          const m = duel;
          p.glow(240, 130, 120, hex(loserUp ? "#ff4060" : "#4a8aff"), 0.25);
          text(p, "VS", 240, 92, GOLD[3], { size: "b", scale: 2, align: "center", outline: INK });
        }
        for (const m of matches) {
          const big = m === duel, s = big ? 4 : 2;
          m.ps.forEach((per, k) => {
            const a = actors.get(per.id);
            if (a.gone) return;
            a.scale = big ? 2.5 : 1;
            a.draw(p, { tagSize: big ? 11 : 7, tagMax: big ? 120 : 50 });
            if (m.ps.length < 2) return;
            const dir = k ? -1 : 1, sh = m.shake ? Math.round(Math.sin(ctx.t * 30) * (big ? 6 : 3)) : 0;
            const hx = a.x + dir * (big ? 44 : 14), hy = a.y - (big ? 34 : 14) + sh;
            hand(p, m.h ? m.h[k] : "rock", hx, hy, s, k === 1);
            if (m.win !== undefined && m.h) {
              const won = m.win === k;
              if (won) p.glow(hx, hy, big ? 40 : 14, hex("#ffe066"), 0.4);
            }
          });
          if (m.ps.length < 2 && !big) text(p, "부전승", m.x, m.y - 26, hex("#8ab0ff"), { size: 7, align: "center", outline: INK });
          if (m.tie) text(p, "비김!", m.x, m.y - (big ? 70 : 30), hex("#ff8a2a"), { size: big ? "b" : 9, align: "center", outline: INK });
        }
      },
      drawUI(u) {
        text(u, roundName, 240, 6, WHITE, { size: 9, align: "center", outline: INK });
        if (loserUp) text(u, "패자 토너먼트: 계속 지는 사람이 벌칙", 240, 18, hex("#ff8a9a"), { size: 7, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(loserUp ? "이긴 사람은 빠져나가고, 진 사람이 올라가요" : "지면 탈락! 끝까지 이기면 우승");
        let round = 0;
        while (!ctx.decided) {
          const alive = shuffle(ctx.remaining, R);
          for (const a of actors.values()) if (!ctx.ranked(a.person.id)) a.scale = 1;
          matches = [];
          for (let i = 0; i < alive.length; i += 2) matches.push({ ps: alive.slice(i, i + 2) });
          const n = alive.length;
          roundName = n === 2 ? "결승!" : n <= 4 ? "준결승" : `${n}강`;
          if (loserUp) roundName = n === 2 ? "최후의 패자전!" : `패자전 ${n}명`;
          duel = null;
          const bigMode = matches.length <= 2;
          if (bigMode) {
            // 1:1 한 경기씩 크게
            for (const m of matches) {
              if (ctx.decided) break;
              const [a, b] = m.ps.map((per) => actors.get(per.id));
              for (const x of actors.values()) if (x !== a && x !== b) x.tx = undefined;
              const saveM = matches;
              matches = [m];
              if (!b) {
                a.tx = 240;
                a.ty = 200;
                a.scale = 2;
                await ctx.banner(`${a.person.name} 부전승`, "", "#8ab0ff", { tone: "neutral", life: 0.9, wait: 0.7 });
                matches = saveM;
                continue;
              }
              duel = m;
              a.tx = 150;
              a.ty = 200;
              a.flip = false;
              b.tx = 330;
              b.ty = 200;
              b.flip = true;
              await ctx.banner(roundName, `${a.person.name} vs ${b.person.name}`, loserUp ? "#ff6a7a" : "#8ab0ff", { tone: loserUp ? "bad" : "neutral", life: 1.2, wait: 1 });
              await ctx.prompt("가위바위보!");
              ctx.tension(n === 2 ? 2 : 1);
              let w;
              while (true) {
                m.tie = false;
                m.win = undefined;
                await shoot([m], true);
                if (m.h[0] === m.h[1]) {
                  m.tie = true;
                  sfx.play("err1", { vol: 0.4 });
                  await ctx.wait(0.6);
                  continue;
                }
                w = BEATS[m.h[0]] === m.h[1] ? 0 : 1;
                break;
              }
              m.win = w;
              ctx.tension(0);
              const [wa, la] = w === 0 ? [a, b] : [b, a];
              wa.pose = "cheer";
              wa.expr = "happy";
              la.expr = "shock";
              ctx.fx.add("hitspark", { x: la.x, y: la.y - 30, size: 1.5 });
              sfx.play("impact2", { vol: 0.5 });
              ctx.hitstop(0.12);
              const leave = loserUp ? wa : la;
              const pos = loserUp ? ctx.good(wa.person.id) : ctx.out(la.person.id);
              await reveal(ctx, pos, leave.x, leave.y - 60);
              await ctx.wait(1);
              wa.pose = "idle";
              la.expr = "normal";
              leave.gone = true;
              leave.tx = undefined;
              ctx.fx.add("poof", { x: leave.x, y: leave.y });
              matches = saveM;
              duel = null;
            }
          } else {
            // 동시 진행
            for (const a of actors.values()) if (!alive.some((p) => p.id === a.person.id)) a.tx = undefined;
            matchLayout();
            await ctx.wait(0.4);
            await ctx.banner(roundName, `${matches.length}경기 동시 진행`, "#8ab0ff", { tone: "neutral", life: 1, wait: 0.8 });
            await ctx.prompt(round === 0 ? "가위바위보!" : "다음 라운드!");
            let live = matches.filter((m) => m.ps.length === 2);
            while (live.length) {
              await shoot(live, false);
              for (const m of live) {
                if (m.h[0] === m.h[1]) {
                  m.tie = true;
                  continue;
                }
                m.tie = false;
                m.win = BEATS[m.h[0]] === m.h[1] ? 0 : 1;
              }
              const done = live.filter((m) => !m.tie);
              for (const m of done) {
                const [a, b] = m.ps.map((per) => actors.get(per.id));
                const [wa, la] = m.win === 0 ? [a, b] : [b, a];
                wa.pose = "cheer";
                la.expr = "shock";
                const leave = loserUp ? wa : la;
                if (ctx.decided) break;
                const pos = loserUp ? ctx.good(wa.person.id) : ctx.out(la.person.id);
                await reveal(ctx, pos, leave.x, leave.y - 26);
                await ctx.wait(0.08);
              }
              if (live.some((m) => m.tie)) sfx.play("err1", { vol: 0.3 });
              await ctx.wait(0.7);
              for (const m of done) {
                const [a, b] = m.ps.map((per) => actors.get(per.id));
                const leave = (m.win === 0) === loserUp ? a : b;
                leave.gone = true;
                ctx.fx.add("poof", { x: leave.x, y: leave.y });
                for (const x of [a, b]) x.pose = "idle";
              }
              live = live.filter((m) => m.tie);
              if (ctx.decided) break;
              if (live.length) await ctx.wait(0.3);
            }
          }
          for (const a of actors.values()) if (a.gone) a.tx = undefined;
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
