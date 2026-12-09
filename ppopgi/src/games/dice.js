// 주사위 대결: 다 같이 주사위 두 개를 던진다. 합이 큰 순서대로 순위. 동점이면 그 사람들끼리 재대결!
// 공개는 긴장되는 쪽(결과)이 맨 마지막에 오도록 반대편부터 차례로.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, grid, reveal } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";

const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };

export function die(p, x, y, v, s = 5, o = {}) {
  const c = hex(o.col ?? "#fbfaf4"), d = hex(o.pip ?? "#1a1a2a");
  p.rect(x - s, y - s + 1, s * 2 + 1, s * 2 + 1, scale(c, 0.6));
  p.rect(x - s, y - s, s * 2 + 1, s * 2, c);
  const g = Math.max(2, Math.round(s * 0.55));
  for (const [i, j] of PIPS[v] ?? []) {
    const px = x + i * g, py = y + j * g;
    if (s >= 7) p.rect(px - 1, py - 1, 2, 2, v === 1 ? hex("#e8343f") : d);
    else p.px(px, py, v === 1 ? hex("#e8343f") : d);
  }
}

export default {
  id: "dice",
  name: "주사위 대결",
  desc: "모두 함께 던지는 주사위 두 개! 동점이면 재대결",
  kind: "sequence",
  cats: ["order", "win", "penalty", "team", "seat", "pair"],
  hot: false,
  min: 2,
  max: 30,
  icon(p) {
    die(p, 8, 10, 5, 6);
    die(p, 16, 15, 6, 6, { col: "#ff5a5a", pip: "#ffffff" });
  },
  create(ctx) {
    const R = ctx.rng, N = ctx.N;
    const actors = ctx.people.map((per) => new Actor(per, 240, 140));
    const cols = Math.min(N, N > 20 ? 8 : N > 10 ? 6 : 5);
    const rows = Math.ceil(N / cols);
    const cellH = Math.min(70, 190 / rows);
    grid(N, 240, 130, 440, rows * cellH, cols).forEach(([x, y], i) => {
      const a = actors[i];
      a.x = a.tx = x;
      a.y = a.ty = y + 6;
      a.d = [1, 1];
      a.dpos = [[x - 6, y + 14], [x + 6, y + 14]];
      a.sum = 0;
      a.rolling = 0;
      a.shown = false;
      a.dim = 0;
    });
    let flying = [];
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#1a0a0a", "#2a1010", "#3a1414"]);
      p.ellipse(240, 140, 238, 118, hex("#0a3a1e"));
      p.ellipse(240, 140, 232, 113, hex("#0e4a26"));
      for (let y = 30; y < 255; y += 2) for (let x = (y / 2) % 4; x < 480; x += 4) p.blend(x, y, hex("#000000"), 0.04);
      p.ring(240, 140, 236, 3, hex("#6a3a18"));
    });

    return {
      bg,
      update(dt) {
        for (const a of actors) {
          a.update(dt);
          if (a.rolling > 0) {
            a.rolling -= dt;
            if (R.chance(dt * 30)) a.d = [R.int(1, 6), R.int(1, 6)];
          }
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        for (const a of actors) {
          if (a.gone) continue;
          a.tint = a.dim ? "#0a0a14" : undefined;
          a.tintK = a.dim ? 0.55 : 0;
          a.draw(p, { tagSize: 7 });
          const rl = a.rolling > 0;
          for (let k = 0; k < 2; k++) {
            const [dx, dy] = a.dpos[k];
            const j = rl ? [Math.round(Math.sin(ctx.t * 40 + k * 2) * 3), Math.round(Math.cos(ctx.t * 37 + k) * 2) - 3] : [0, 0];
            die(p, dx + j[0], dy + 8 + j[1], a.d[k], 4, k ? { col: "#ff5a5a", pip: "#ffffff" } : {});
          }
          if (a.shown && !rl) {
            const hot = a.hl;
            text(p, String(a.sum), a.x + 13, a.y - 22, hot ? GOLD[3] : WHITE, { size: hot ? "b" : 9, align: "center", outline: INK });
          }
          if (a.tie) p.glow(a.x, a.y - 8, 20, hex("#ff8a2a"), 0.3 + 0.2 * Math.sin(ctx.t * 10));
        }
      },
      async script() {
        ctx.setStatus("두 주사위의 합이 큰 사람이 위! 동점은 재대결");
        const S = ctx.session;
        const cut = S.full ? -1 : S.cat.id === "penalty" ? N - S.K : S.K;
        // 1) 모두 굴리기 → 동점 묶음만 다시 (결과에 영향 있는 동점만)
        let groups = [actors.slice()], round = 0;
        const rollSet = async (list) => {
          for (const a of list) {
            a.rolling = 1 + R.range(0, 0.5);
            a.shown = false;
          }
          for (const a of list) a.hop(110);
          for (let k = 0; k < Math.min(6, list.length); k++) sfx.play(k % 2 ? "hit1" : "hit2", { vol: 0.25, rate: R.range(1.6, 2.2), delay: k * 0.05 });
          const roll = sfx.play("reload", { vol: 0.2, rate: 1.8, loop: true });
          await ctx.until(() => list.every((a) => a.rolling <= 0));
          roll.stop();
          for (const a of list) {
            a.d = [R.int(1, 6), R.int(1, 6)];
            a.sum = a.d[0] + a.d[1];
            a.shown = true;
            a.tie = false;
          }
          sfx.play("land", { vol: 0.5 });
          ctx.shake(2, 0.2);
          await ctx.wait(0.7);
        };
        const matters = (start, len) => len > 1 && (cut < 0 || (cut > start && cut < start + len));
        while (true) {
          const tied = [];
          let start = 0;
          for (const g of groups) {
            if (matters(start, g.length)) tied.push(...g);
            start += g.length;
          }
          if (!tied.length) break;
          if (round === 0) await ctx.prompt("주사위 던지기!");
          else {
            for (const a of tied) a.tie = true;
            for (const a of actors) a.dim = tied.includes(a) ? 0 : 1;
            sfx.play("alarm2", { vol: 0.2, rate: 1.4 });
            ctx.tension(1);
            await ctx.banner("동점! 재대결", clip(tied.map((a) => a.person.name).join(" · "), 300, 9), "#ff8a2a", { tone: "bad", life: 1.2, wait: 0.9 });
            await ctx.prompt("재대결 던지기!");
          }
          await rollSet(tied);
          // 묶음 쪼개기
          const next = [];
          start = 0;
          for (const g of groups) {
            if (!matters(start, g.length)) next.push(g);
            else {
              const by = new Map();
              for (const a of g) by.set(a.sum, [...(by.get(a.sum) ?? []), a]);
              for (const s of [...by.keys()].sort((x, y) => y - x)) next.push(by.get(s));
            }
            start += g.length;
          }
          groups = next;
          round++;
          if (round === 1) {
            // 첫 판은 전원 기준으로 다시 정렬 (첫 그룹은 전체였으므로 이미 정렬됨)
          }
          ctx.tension(0);
          for (const a of actors) a.dim = 0;
        }
        const order = groups.flat();
        for (const a of actors) (a.tie = false), (a.shown = true);
        // 2) 공개: 반대편부터 → 결과 쪽이 마지막
        await ctx.wait(0.3);
        const seq = S.full ? order.slice().reverse() : S.cat.id === "penalty" ? order.slice() : order.slice().reverse();
        ctx.tension(1);
        for (let i = 0; i < seq.length && !ctx.decided; i++) {
          const a = seq[i];
          const rank = order.indexOf(a);
          const left = seq.length - i;
          const fast = left > 4;
          a.hl = true;
          if (!fast) ctx.focus(a.x, a.y - 10, 1.6);
          if (left <= 2) {
            ctx.tension(2);
            const r = sfx.drumroll(0.8, { vol: 0.3 });
            await ctx.wait(0.8);
            r.stop();
          }
          const pos = ctx.place(a.person.id, rank);
          a.expr = ctx.toneFor(pos) === "bad" ? "shock" : ctx.toneFor(pos) === "good" ? "happy" : "normal";
          if (ctx.toneFor(pos) === "good") (a.pose = "cheer"), a.hop(140);
          await reveal(ctx, pos, a.x, a.y - 30);
          await ctx.wait(fast ? 0.25 : 0.8);
          a.hl = false;
          ctx.resetCam();
        }
        ctx.tension(0);
        await ctx.wait(0.4);
      },
    };
  },
};
