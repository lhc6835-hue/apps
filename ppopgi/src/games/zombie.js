// 좀비 술래잡기: 어둑한 공원에 좀비 등장! 한 명을 찍어 쫓아간다. 아슬아슬 피하다… 덥석!
// 잡히면 탈락. 끝까지 도망친 사람이 승리.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal, roundBanner, softEllipse } from "./common.js";
import { bake, vgrad, stars } from "../engine/bg.js";
import { makePeople } from "../engine/people.js";

const X0 = 24, X1 = 456, Y0 = 112, Y1 = 254;

export default {
  id: "zombie",
  name: "좀비 술래잡기",
  desc: "좀비가 찍은 사람을 쫓는다! 끝까지 도망쳐라",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 24,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#14201a"));
    p.circle(12, 9, 6, hex("#7acf6a"));
    p.rect(8, 8, 3, 2, hex("#ff2a2a"));
    p.rect(13, 8, 3, 2, hex("#ff2a2a"));
    p.rect(9, 12, 6, 1, hex("#1a2a1a"));
    p.rect(7, 15, 10, 8, hex("#5a6a8a"));
    p.rect(3, 16, 4, 2, hex("#7acf6a"));
    p.rect(17, 16, 4, 2, hex("#7acf6a"));
  },
  create(ctx) {
    const R = ctx.rng;
    const actors = ctx.people.map((per) => {
      const a = new Actor(per, R.range(X0 + 40, X1 - 20), R.range(Y0 + 10, Y1 - 10));
      a.alive = true;
      a.vx = a.vy = 0;
      return a;
    });
    const zper = { ...makePeople(["좀비"])[0], id: -1, name: "좀비", color: "#5a6a8a" };
    const Z = new Actor(zper, X0 + 10, (Y0 + Y1) / 2);
    Z.tint = "#6adf5a";
    Z.tintK = 0.45;
    Z.tag = false;
    let target = null, zsp = 0, groan = 0, fog = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 110, ["#0a0a18", "#101428", "#18203a", "#1e2a3a"]);
      stars(p, 4, 40, 0, 0, 480, 80);
      p.circle(70, 36, 14, hex("#e8f0d0"));
      p.circle(76, 32, 12, hex("#0e1222"));
      // 나무 실루엣
      for (const x of [20, 110, 300, 400, 460]) {
        p.rect(x - 2, 60, 4, 46, hex("#0a0e14"));
        p.circle(x, 56, 16, hex("#0a1410"));
        p.circle(x - 10, 64, 11, hex("#0a1410"));
        p.circle(x + 10, 64, 11, hex("#0a1410"));
      }
      vgrad(p, 0, 104, 480, 166, ["#1a2a1e", "#1e3022", "#223626", "#263c2a"]);
      for (let i = 0; i < 160; i++) p.px((i * 113) % 480, 108 + ((i * 41) % 160), hex(i % 2 ? "#2e4a32" : "#16241a"));
      // 가로등
      p.rect(238, 60, 3, 50, hex("#2a2a34"));
      p.rect(232, 56, 15, 5, hex("#3a3a44"));
      p.glow(240, 64, 90, hex("#d8ffb0"), 0.25);
    });
    const alive = () => actors.filter((a) => a.alive);

    return {
      bg,
      update(dt) {
        // 사람들: 좀비에게서 도망 (타깃은 필사적으로)
        for (const a of actors) {
          if (!a.alive) {
            a.update(dt);
            continue;
          }
          const dx = a.x - Z.x, dy = (a.y - Z.y) * 1.3, d = Math.hypot(dx, dy) || 1;
          const scared = a === target ? 1 : clamp(1 - d / 140);
          let vx = (dx / d) * scared * (a === target ? 52 : 60), vy = (dy / d) * scared * 50;
          // 평소엔 어슬렁
          if (!a.wx || R.chance(dt * 0.5) || Math.hypot(a.wx - a.x, a.wy - a.y) < 4) (a.wx = R.range(X0 + 20, X1 - 20)), (a.wy = R.range(Y0 + 10, Y1 - 10));
          if (a !== target) {
            const wx = a.wx - a.x, wy = a.wy - a.y, wd = Math.hypot(wx, wy) || 1;
            vx += (wx / wd) * 22 * (1 - scared);
            vy += (wy / wd) * 16 * (1 - scared);
          }
          // 벽에서 미끄러지기
          if (a.x < X0 + 20) vx += 60;
          if (a.x > X1 - 20) vx -= 60;
          if (a.y < Y0 + 10) vy += 50;
          if (a.y > Y1 - 10) vy -= 50;
          if (a.dodge > 0) {
            a.dodge -= dt;
            vx = a.dvx;
            vy = a.dvy;
          }
          a.vx += (vx - a.vx) * Math.min(1, dt * 6);
          a.vy += (vy - a.vy) * Math.min(1, dt * 6);
          a.x = clamp(a.x + a.vx * dt, X0, X1);
          a.y = clamp(a.y + a.vy * dt, Y0, Y1);
          a.running = Math.hypot(a.vx, a.vy) > 12;
          if (Math.abs(a.vx) > 4) a.flip = a.vx < 0;
          a.expr = a === target ? "shock" : scared > 0.3 ? "shock" : "normal";
          a.update(dt);
        }
        // 서로 밀어내기
        const live = alive();
        for (let i = 0; i < live.length; i++)
          for (let j = i + 1; j < live.length; j++) {
            const a = live[i], b = live[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
            if (d < 12 && d > 0.01) {
              const o = (12 - d) / 2;
              a.x -= (dx / d) * o;
              a.y -= (dy / d) * o;
              b.x += (dx / d) * o;
              b.y += (dy / d) * o;
            }
          }
        // 좀비
        if (target && zsp > 0) {
          const dx = target.x - Z.x, dy = target.y - Z.y, d = Math.hypot(dx, dy) || 1;
          Z.x += (dx / d) * zsp * dt;
          Z.y += (dy / d) * zsp * dt;
          Z.flip = dx < 0;
          Z.running = true;
        } else Z.running = false;
        Z.update(dt);
        groan -= dt;
        fog += dt;
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = [...actors.filter((a) => a.alive || !a.gone), Z].sort((a, b) => a.y - b.y);
        for (const a of list) {
          a.draw(p, { tagSize: 7 });
          if (a === Z) {
            // 빨간 눈 + 앞으로 뻗은 팔
            const hx = Z.x + (Z.flip ? -3 : 3), hy = Z.y - Z.z - 13;
            p.glow(hx, hy, 8, hex("#ff2a2a"), 0.6);
            p.rect(Z.x + (Z.flip ? -12 : 4), Z.y - Z.z - 10, 8, 2, hex("#7acf6a"));
          }
        }
        if (target) {
          const [x, y] = target.head;
          text(p, "!", x, y - 10 + Math.sin(ctx.t * 20) * 1, hex("#ff3a3a"), { size: "b", align: "center", outline: INK });
          softEllipse(p, target.x, target.y, 10, 3, hex("#ff2a2a"), 0.35);
        }
        // 안개
        for (let k = 0; k < 5; k++) softEllipse(p, ((fog * 12 + k * 110) % 600) - 60, 230 - k * 18, 70, 8, hex("#a8c8b8"), 0.06);
      },
      drawUI(u) {
        text(u, `생존 ${alive().length} / ${actors.length}`, 240, 6, hex("#a8ffa0"), { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("좀비에게 잡히면 탈락! 끝까지 도망쳐라");
        await ctx.prompt("좀비 풀기!");
        sfx.play("alien", { vol: 0.45, rate: 0.6 });
        ctx.flash(0.4, "#a8ffa0");
        await ctx.banner("좀비 출현!", "찍히면 도망쳐!", "#8aff8a", { tone: "bad", life: 1.3, wait: 1 });
        let round = 0;
        while (!ctx.decided) {
          const live = alive();
          const fast = round >= 3 && live.length > 4;
          // 타깃 고르기: 시선이 이리저리
          Z.expr = "fight";
          ctx.tension(1);
          for (let k = 0; k < (fast ? 3 : 6); k++) {
            target = R.pick(live);
            sfx.play("tick3", { vol: 0.25, rate: 0.6 });
            await ctx.wait(fast ? 0.12 : 0.2);
          }
          target = R.pick(live);
          sfx.play("robot", { vol: 0.35, rate: 0.5 });
          ctx.pop(target.x, target.y - 34, "찍혔다!", "#ff5a5a", { size: 9 });
          ctx.tension(2);
          // 추격: 피하기 1~3번
          zsp = 70;
          const dodges = fast ? R.int(0, 1) : R.int(1, 3);
          for (let k = 0; k < dodges; k++) {
            await ctx.until(() => Math.hypot(target.x - Z.x, target.y - Z.y) < 20);
            // 휙 피함
            const sx = R.sign();
            target.dodge = 0.35;
            target.dvx = (target.x < 240 ? 1 : -1) * 150;
            target.dvy = sx * 130;
            target.hop(110);
            sfx.play("jump1", { vol: 0.35, rate: 1.4 });
            ctx.pop(target.x, target.y - 30, "휙!", "#ffffff", { size: 9 });
            Z.shake = 0.3;
            zsp = 20;
            await ctx.wait(0.4);
            zsp = 70 + k * 10;
            if (alive().length > 2 && R.chance(0.3)) {
              // 좀비가 다른 사람으로 갈아탐
              const others = alive().filter((a) => a !== target);
              target = others.reduce((a, b) => (Math.hypot(a.x - Z.x, a.y - Z.y) < Math.hypot(b.x - Z.x, b.y - Z.y) ? a : b));
              ctx.pop(target.x, target.y - 34, "어? 나?!", "#ff8a8a", { size: 9 });
              sfx.play("robot", { vol: 0.3, rate: 0.55 });
            }
          }
          zsp = 95;
          await ctx.until(() => Math.hypot(target.x - Z.x, target.y - Z.y) < 10);
          // 덥석!
          zsp = 0;
          const v = target;
          target = null;
          ctx.hitstop(0.18);
          ctx.shake(6, 0.4);
          ctx.flash(0.7, "#c8ffc0");
          sfx.play("dmg1", { vol: 0.6 });
          sfx.play("alien", { vol: 0.4, rate: 0.45, delay: 0.1 });
          ctx.fx.add("hitspark", { x: v.x, y: v.y - 12, size: 1.3, palette: ["#0a2a0a", "#2a8a2a", "#8aff6a", "#e8ffd8", "#ffffff"] });
          v.alive = false;
          v.vx = v.vy = 0;
          v.running = false;
          v.expr = "dead";
          v.tint = "#6adf5a";
          v.tintK = 0.55;
          v.pose = "down";
          ctx.tension(0);
          const pos = ctx.out(v.person.id);
          await reveal(ctx, pos, v.x, v.y - 34);
          await ctx.wait(1);
          ctx.fx.add("poof", { x: v.x, y: v.y, palette: ["#1a2a1a", "#3a6a3a", "#8acf8a", "#e8ffe0"] });
          v.gone = true;
          // 좀비는 뒤로 물러남
          Z.expr = "happy";
          await ctx.wait(0.3);
          if (!ctx.decided) await roundBanner(ctx, v.person, pos);
          round++;
        }
        for (const a of alive()) (a.pose = "cheer"), (a.expr = "happy");
        await ctx.wait(0.4);
      },
    };
  },
};
