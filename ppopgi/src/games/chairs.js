// 의자 뺏기: 음악이 흐르는 동안 의자 주위를 빙글빙글. 음악이 뚝 끊기면 우르르! 못 앉은 한 명이 탈락.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner } from "./common.js";
import { bake, vgrad, tiles } from "../engine/bg.js";

const CX = 240, CY = 150;
// 멜로디 (반음 단위) — 직접 짠 짧은 반복구
const MEL = [0, 4, 7, 12, 7, 4, 5, 9, 12, 9, 5, 2, 7, 11, 14, 11];
const BASS = [0, 0, 5, 5, 7, 7, 0, 7];

function chair(p, x, y, col, part = "all") {
  const c = hex(col), d = scale(c, 0.6), l = mix(c, hex("#ffffff"), 0.35);
  if (part !== "front") {
    // 등받이 (앉은 사람 뒤로 보이게 크게)
    p.rect(x - 10, y - 30, 3, 26, d);
    p.rect(x + 7, y - 30, 3, 26, d);
    p.rect(x - 10, y - 31, 20, 7, c);
    p.rect(x - 10, y - 31, 20, 2, l);
  }
  if (part !== "back") {
    p.rect(x - 10, y - 5, 20, 4, c);
    p.rect(x - 10, y - 5, 20, 1, l);
    p.rect(x - 10, y - 1, 20, 1, d);
    p.rect(x - 9, y, 2, 6, d);
    p.rect(x + 7, y, 2, 6, d);
  }
}

export default {
  id: "chairs",
  name: "의자 뺏기",
  desc: "음악이 멈추면 앉아라! 의자는 늘 하나 모자라요",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 20,
  icon(p) {
    chair(p, 12, 30, "#ff5a5a");
    p.line(2, 4, 2, 9, hex("#ffffff"));
    p.rect(0, 8, 3, 2, hex("#ffffff"));
    p.line(2, 4, 6, 3, hex("#ffffff"));
  },
  create(ctx) {
    const R = ctx.rng;
    const actors = new Map(ctx.people.map((per) => [per.id, new Actor(per, CX, CY)]));
    let walkers = [], chairs = [], ang = 0, music = false, beat = 0, note = 0, rush = false, notes = [];
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 90, ["#2a1a3a", "#3a2048", "#4a2a58"]);
      tiles(p, 0, 70, 480, 200, "#e8d8c0", "#d8c8b0", 20);
      p.ellipse(CX, CY + 6, 170, 80, hex("#c8a888"), 0.5);
      // 스피커
      for (const x of [30, 450]) {
        p.rect(x - 14, 30, 28, 44, hex("#1a1a24"));
        p.circle(x, 42, 7, hex("#3a3a48"));
        p.circle(x, 62, 9, hex("#3a3a48"));
        p.circle(x, 62, 4, hex("#1a1a24"));
      }
    });
    const rc = () => Math.min(110, 24 + chairs.length * 9), rw = () => rc() + 30;
    const layoutChairs = (n) => {
      chairs = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * TAU - Math.PI / 2;
        return { a, x: CX + Math.cos(a) * rc(), y: CY + Math.sin(a) * rc() * 0.5, by: null, col: ["#ff5a5a", "#3f8cff", "#ffc93c", "#3ccf6e", "#b45cff", "#ff8a2a"][i % 6] };
      });
      // 반지름은 의자 수에 맞춰 한 번 더
      const r = rc();
      for (const c of chairs) (c.x = CX + Math.cos(c.a) * r), (c.y = CY + Math.sin(c.a) * r * 0.5);
    };

    return {
      bg,
      update(dt) {
        if (music) {
          ang += dt * 0.9;
          beat += dt;
          const step = 0.22;
          if (beat >= step) {
            beat -= step;
            const m = MEL[note % MEL.length];
            sfx.play("select", { vol: 0.22, rate: Math.pow(2, m / 12) * 0.9, jitter: 0 });
            if (note % 2 === 0) sfx.play("thud", { vol: 0.25, rate: Math.pow(2, BASS[(note / 2) % BASS.length] / 12) * 0.9, jitter: 0 });
            notes.push({ x: R.chance(0.5) ? 30 : 450, y: 30, t: 0, vx: R.range(-10, 10) });
            note++;
          }
        }
        for (const n of notes) (n.t += dt), (n.y -= 20 * dt), (n.x += n.vx * dt);
        notes = notes.filter((n) => n.t < 1.2);
        const n = walkers.length;
        walkers.forEach((a, i) => {
          if (!rush && a.tx === undefined) {
            const t = ang + (i / n) * TAU;
            const x = CX + Math.cos(t) * rw(), y = CY + Math.sin(t) * rw() * 0.5;
            a.flip = Math.cos(t + Math.PI / 2) < 0;
            a.x += (x - a.x) * Math.min(1, dt * 6);
            a.y += (y - a.y) * Math.min(1, dt * 6);
            a.running = music;
          }
          if (a.tx !== undefined) {
            const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy), sp = a.sp ?? 120;
            if (d > 1) {
              a.x += (dx / d) * Math.min(d, sp * dt);
              a.y += (dy / d) * Math.min(d, sp * dt);
              a.flip = dx < 0;
              a.running = true;
            } else a.running = false;
          }
        });
        for (const a of actors.values()) a.update(dt);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const things = [];
        for (const c of chairs) {
          things.push({ y: c.y - 2, d: () => chair(p, c.x, c.y, c.col, "back") });
          things.push({ y: c.y + 2, d: () => chair(p, c.x, c.y, c.col, "front") });
        }
        for (const a of actors.values()) if (!a.gone && (walkers.includes(a) || a.out)) things.push({ y: a.y + (a.pose === "sit" ? 0.5 : 0), d: () => a.draw(p, { tagSize: 7 }) });
        things.sort((a, b) => a.y - b.y);
        for (const t of things) t.d();
        for (const n of notes) text(p, "♪", n.x, n.y, hex("#ffe066"), { size: 9, align: "center", a: 1 - n.t / 1.2 });
      },
      drawUI(u) {
        text(u, `의자 ${chairs.length}개 · ${walkers.length}명`, 240, 6, WHITE, { size: 9, align: "center", outline: INK });
        if (music) text(u, "♪ 음악 재생 중 ♪", 240, 18, hex("#ffe066"), { size: 7, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("음악이 멈추면 앉아라! 못 앉으면 탈락");
        let round = 0;
        while (!ctx.decided) {
          walkers = ctx.remaining.map((per) => actors.get(per.id));
          for (const a of walkers) (a.tx = undefined), (a.pose = "idle"), (a.expr = "normal"), (a.sp = undefined);
          layoutChairs(walkers.length - 1);
          rush = false;
          await ctx.wait(0.5);
          await ctx.prompt(round === 0 ? "음악 시작!" : "다음 판 음악!");
          music = true;
          beat = 0.22;
          note = 0;
          for (const a of walkers) a.expr = "happy";
          const dur = R.range(2.5, 6) / (round > 2 ? 1.5 : 1);
          // 중간에 멈칫하는 척
          await ctx.wait(dur * 0.5);
          ctx.tension(1);
          await ctx.wait(dur * 0.5);
          // 뚝!
          music = false;
          sfx.play("noammo", { vol: 0.5 });
          sfx.play("shutdown", { vol: 0.3 });
          ctx.flash(0.4);
          ctx.shake(3, 0.2);
          ctx.tension(2);
          rush = true;
          for (const a of walkers) (a.expr = "shock"), a.hop(80);
          await ctx.wait(0.15);
          // 반응속도 + 거리로 차례대로 가장 가까운 빈 의자 잡기
          const free = chairs.slice();
          const plan = walkers.map((a) => ({ a, react: R.range(0.05, 0.45) })).sort((x, y) => x.react - y.react);
          const claims = [];
          for (const q of plan) {
            if (!free.length) {
              q.loser = true;
              claims.push(q);
              continue;
            }
            free.sort((c1, c2) => Math.hypot(c1.x - q.a.x, c1.y - q.a.y) - Math.hypot(c2.x - q.a.x, c2.y - q.a.y));
            q.chair = free.shift();
            claims.push(q);
          }
          const loser = claims.find((q) => q.loser);
          // 탈락자는 마지막으로 잡힌 의자를 같이 노린다
          const lastSeat = claims.filter((q) => !q.loser).slice(-1)[0];
          ctx.slowmo(0.35, 1.2);
          for (const q of claims) {
            q.a.sp = q.loser ? 105 : 150;
            q.delay = q.react;
          }
          const t0 = ctx.t;
          await ctx.until(() => {
            const el = ctx.t - t0;
            for (const q of claims) {
              if (q.go || el < q.delay) continue;
              q.go = true;
              const c = q.loser ? lastSeat.chair : q.chair;
              if (q.loser) {
                const dx = q.a.x - c.x, dy = q.a.y - c.y, d = Math.hypot(dx, dy) || 1;
                q.a.tx = c.x + (dx / d) * 13;
                q.a.ty = c.y + (dy / d) * 6;
              } else {
                q.a.tx = c.x;
                q.a.ty = c.y + 1;
              }
            }
            for (const q of claims) {
              if (q.loser || q.sat) continue;
              if (Math.hypot(q.a.x - q.a.tx, q.a.y - q.a.ty) < 1.5) {
                q.sat = true;
                q.a.pose = "sit";
                q.a.expr = "happy";
                q.a.running = false;
                q.chair.by = q.a;
                sfx.play("soft", { vol: 0.3, rate: R.range(1.2, 1.6) });
              }
            }
            return claims.every((q) => q.loser || q.sat) && Math.hypot(loser.a.x - loser.a.tx, loser.a.y - loser.a.ty) < 2;
          });
          // 쿵! 튕겨남
          const v = loser.a;
          v.tx = v.x + (v.x - CX) * 0.5;
          v.ty = v.y + (v.y - CY) * 0.5;
          v.sp = 160;
          v.hop(200);
          v.expr = "dead";
          v.white = 1;
          ctx.fx.add("hitspark", { x: v.x, y: v.y - 10 });
          sfx.play("punch2", { vol: 0.6 });
          sfx.play("fall2", { vol: 0.4, delay: 0.15 });
          ctx.shake(5, 0.3);
          ctx.hitstop(0.12);
          ctx.tension(0);
          await ctx.wait(0.5);
          v.pose = "down";
          v.out = true;
          const pos = ctx.out(v.person.id);
          await reveal(ctx, pos, v.x, v.y - 30);
          await ctx.wait(1.1);
          ctx.fx.add("poof", { x: v.x, y: v.y });
          v.gone = true;
          if (!ctx.decided) await roundBanner(ctx, v.person, pos);
          round++;
        }
        for (const a of walkers) if (!a.out) (a.pose = "cheer"), (a.expr = "happy");
        await ctx.wait(0.3);
      },
    };
  },
};
