// 무너지는 발판: 용암 위 격자 발판. 라운드마다 몇 칸이 빨갛게 깜빡이다 무너진다.
// 그 위에 선 사람은 옆 칸으로 폴짝 피해야 하는데… 늦으면 용암으로 풍덩. 발판은 점점 줄어든다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal } from "./common.js";
import { bake, vgrad, bayer } from "../engine/bg.js";

export default {
  id: "tiles",
  name: "무너지는 발판",
  desc: "빨갛게 깜빡이면 도망쳐! 용암 위 발판 서바이벌",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#5a1408"));
    for (let i = 0; i < 24; i += 3) p.px(i, (i * 7) % 24, hex("#ff8a2a"));
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) {
        const c = (x + y) % 3 === 1 ? "#ff4a3a" : "#c8b8a0";
        if (x === 2 && y === 0) continue;
        p.rect(2 + x * 7, 3 + y * 6, 6, 5, hex(c));
        p.rect(2 + x * 7, 7 + y * 6, 6, 1, hex("#6a5a48"));
      }
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const cols = n > 24 ? 10 : n > 12 ? 8 : 6, rows = n > 24 ? 6 : n > 12 ? 5 : 4;
    const tw = Math.floor(400 / cols), th = Math.floor(150 / rows);
    const x0 = 240 - (cols * tw) / 2, y0 = 92;
    const tiles = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) tiles.push({ c, r, x: x0 + c * tw + tw / 2, y: y0 + r * th + th / 2, st: "ok", t: 0, drop: 0, hue: R.int(0, 2) });
    const at = (c, r) => tiles.find((t) => t.c === c && t.r === r);
    const actors = ctx.people.map((per) => new Actor(per, 240, 160));
    const start = shuffle(tiles, R);
    actors.forEach((a, i) => {
      const t = start[i % start.length];
      a.tile = t;
      a.on = true;
      a.ox = R.range(-tw * 0.22, tw * 0.22);
      a.oy = R.range(-th * 0.15, th * 0.2);
      a.x = t.x + a.ox;
      a.y = t.y + a.oy;
      a.react = R.range(0.85, 1.15);
    });
    let lavaT = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#1a0604", "#3a0a06", "#5a1408", "#7a1e08", "#8a2a0a"]);
    });
    const liveTiles = () => tiles.filter((t) => t.st !== "gone");

    function moveTo(a, t) {
      a.from = [a.x, a.y];
      a.tile = t;
      a.ox = R.range(-tw * 0.22, tw * 0.22);
      a.oy = R.range(-th * 0.15, th * 0.2);
      a.mt = 0;
      a.hop(150);
      a.flip = t.x < a.x;
    }

    return {
      bg,
      update(dt) {
        lavaT += dt;
        for (const t of tiles) {
          t.t += dt;
          if (t.st === "fall") {
            t.drop += dt * (60 + t.drop * 4);
            if (t.drop > 80) t.st = "gone";
          }
        }
        for (const a of actors) {
          if (a.on && a.from) {
            a.mt = Math.min(1, a.mt + dt * 3.2);
            const k = ease.inOutQuad(a.mt);
            a.x = a.from[0] + (a.tile.x + a.ox - a.from[0]) * k;
            a.y = a.from[1] + (a.tile.y + a.oy - a.from[1]) * k;
            a.running = a.mt < 1;
            if (a.mt >= 1) a.from = null;
          }
          if (a.sinking) {
            a.sinkT += dt;
            a.y += dt * 14;
            a.a = Math.max(0, 1 - a.sinkT * 1.2);
          }
          a.update(dt);
        }
      },
      draw(p, frame) {
        // 용암 물결
        for (let y = 0; y < 270; y += 1)
          for (let x = (y * 7) % 11; x < 480; x += 11) {
            const v = Math.sin(x * 0.05 + lavaT * 2 + y * 0.09) + Math.sin(y * 0.11 - lavaT * 1.3);
            if (v > 1.2) p.px(x, y, hex(v > 1.7 ? "#ffd84a" : "#ff8a2a"));
          }
        // 발판
        const sorted = tiles.slice().sort((a, b) => a.r - b.r);
        for (const t of sorted) {
          if (t.st === "gone") continue;
          const x = Math.round(t.x - tw / 2 + 1), y = Math.round(t.y - th / 2 + t.drop), w = tw - 2, h = th - 3;
          const warn = t.st === "warn" && Math.floor(t.t * (6 + t.t * 10)) % 2 === 0;
          const top = warn ? hex("#ff4a3a") : hex(["#c8b8a0", "#bcae98", "#d0c2a8"][t.hue]);
          const a = t.st === "fall" ? clamp(1 - t.drop / 80) : 1;
          p.rect(x, y + h, w, 4, hex("#5a4a3a"), a);
          p.rect(x, y, w, h, top, a);
          p.rect(x, y, w, 1, mix(top, WHITE, 0.4), a);
          if (t.st === "warn" || t.st === "fall") {
            p.line(x + w * 0.2, y + 2, x + w * 0.5, y + h * 0.6, hex("#3a2a1a"), a);
            p.line(x + w * 0.5, y + h * 0.6, x + w * 0.8, y + h - 2, hex("#3a2a1a"), a);
          }
        }
        ctx.fx.drawBack(frame);
        const list = actors.filter((a) => !a.gone).sort((a, b) => a.y - b.y);
        for (const a of list) {
          const dy = a.on && a.tile && a.tile.st === "fall" ? a.tile.drop : 0;
          a.y += dy;
          a.draw(p, { tagSize: 7, tagMax: Math.max(30, tw + 8), shadow: !a.sinking });
          a.y -= dy;
        }
      },
      drawUI(u) {
        text(u, `남은 사람 ${actors.filter((a) => a.on).length} · 남은 발판 ${liveTiles().filter((t) => t.st === "ok").length}`, 240, 6, WHITE, { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("빨간 발판은 곧 무너져요! 늦으면 용암으로 풍덩");
        await ctx.prompt("발판 흔들기!");
        ctx.tension(1);
        let round = 0;
        while (!ctx.decided) {
          round++;
          const ok = liveTiles().filter((t) => t.st === "ok");
          const alive = actors.filter((a) => a.on);
          // 무너뜨릴 칸 수: 사람이 있는 칸을 적어도 하나 포함
          const occupied = ok.filter((t) => alive.some((a) => a.tile === t));
          let k = Math.max(1, Math.round(ok.length * (0.18 + Math.min(0.12, round * 0.02))));
          k = Math.max(1, Math.min(k, ok.length - 1));
          const pick = new Set();
          if (occupied.length) pick.add(R.pick(occupied));
          for (const t of shuffle(ok, R)) if (pick.size < k) pick.add(t);
          const warnTime = Math.max(0.55, 1.3 - round * 0.07);
          for (const t of pick) (t.st = "warn"), (t.t = 0);
          sfx.play("alarm2", { vol: 0.3, rate: 1.2 });
          ctx.shake(1, 0.2);
          // 위에 선 사람은 반응해서 도망
          const safe = ok.filter((t) => !pick.has(t));
          for (const a of alive) {
            if (!pick.has(a.tile)) continue;
            a.expr = "shock";
            const near = safe.slice().sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
            const target = R.chance(0.8) ? near[0] : R.pick(near.slice(0, 3));
            let delay = (0.28 + Math.abs(R.gauss()) * (0.22 + round * 0.03)) * a.react;
            if (R.chance(0.06 + round * 0.015)) delay += R.range(0.4, 0.9); // 얼어붙음
            const dist = Math.hypot(target.x - a.x, target.y - a.y);
            a.need = delay + dist / (tw * 3.2) * 0.35;
            a.plan = target;
          }
          const t0 = ctx.t;
          const runners = alive.filter((a) => a.plan);
          await ctx.until(() => {
            for (const a of runners) {
              if (a.plan && ctx.t - t0 >= a.need - 0.31) {
                moveTo(a, a.plan);
                a.plan = null;
                if (R.chance(0.5)) sfx.play("jump2", { vol: 0.2, rate: R.range(1, 1.4) });
              }
            }
            return ctx.t - t0 >= warnTime;
          });
          // 무너짐
          for (const t of pick) (t.st = "fall"), (t.drop = 0);
          sfx.play("expD", { vol: 0.4, rate: 0.9 });
          ctx.shake(4, 0.35);
          for (const t of pick) ctx.fx.add("dust", { x: t.x, y: t.y + th / 2 });
          // 아직 떠나지 못한 사람(이동이 덜 끝난 사람 포함) 판정
          const victims = alive.filter((a) => {
            if (a.plan) return true;
            if (a.from && pick.has(a.tile)) return true;
            if (a.from && a.mt < 0.5) return R.chance(0.5);
            return pick.has(a.tile);
          });
          for (const a of victims) a.plan = null;
          // 전원 탈락 방지: 마지막 한 명은 기적의 점프
          if (victims.length >= actors.filter((a) => a.on).length) {
            const lucky = R.pick(victims);
            victims.splice(victims.indexOf(lucky), 1);
            moveTo(lucky, R.pick(safe));
            ctx.pop(lucky.x, lucky.y - 30, "기적의 점프!", "#8affb0", { size: "b", life: 1 });
          }
          for (const a of victims) {
            a.expr = "dead";
            a.on = false;
            a.from = null;
          }
          await ctx.wait(0.35);
          for (const a of victims) {
            if (ctx.decided) break;
            a.sinking = true;
            a.sinkT = 0;
            ctx.fx.add("splash", { x: a.x, y: a.y + 6, size: 0.9, palette: ["#3a0a04", "#8a1a08", "#ff5a1a", "#ffa84a", "#ffe08a"] });
            sfx.play("vapor", { vol: 0.35 });
            const pos = ctx.out(a.person.id);
            if (actors.filter((x) => x.on).length <= 2) ctx.tension(2);
            await reveal(ctx, pos, a.x, a.y - 26);
            await ctx.wait(victims.length > 4 ? 0.08 : 0.25);
          }
          for (const a of actors) if (a.on) a.expr = "fight";
          await ctx.wait(0.6);
          // 발판이 너무 적으면 새 발판이 솟아오른다
          if (!ctx.decided && tiles.filter((t) => t.st === "ok").length < 3) {
            for (const t of tiles) if (t.st === "gone") (t.st = "ok"), (t.drop = 0), (t.t = 0);
            sfx.play("power4", { vol: 0.4 });
            await ctx.banner("새 발판 등장!", "", "#ffe066", { tone: "neutral", life: 1, wait: 0.8 });
          }
        }
        // 혹시 남은 판정은 순서대로
        ctx.tension(0);
        for (const a of actors) if (a.on) (a.pose = "cheer"), (a.expr = "happy");
        await ctx.wait(0.5);
      },
    };
  },
};
