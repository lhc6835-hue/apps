// 인간 대포: 한 명씩(많으면 여러 명씩) 대포에 들어가 쾅! 날아간 거리로 순위를 겨룬다.
// 새에 부딪혀 뚝 떨어지기도, 트램펄린에서 한 번 더 튀기도. 다 쏘고 나면 결과 발표.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal } from "./common.js";
import { bake, vgrad, bayer, panel } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const GY = 226, CX = 70, WIDE = 2600, G = 260;
const meters = (x) => Math.max(0, (x - CX) / 10);

export default {
  id: "cannon",
  name: "인간 대포",
  desc: "쾅! 누가 제일 멀리 날아갈까? 비거리 대결",
  kind: "sequence",
  cats: ["win", "penalty", "order", "seat", "team", "pair", "item"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#5ab4ff"));
    p.rect(0, 19, 24, 5, hex("#4aa04a"));
    p.beam(5, 17, 12, 10, 3, hex("#3a3a4a"));
    p.circle(6, 18, 3, hex("#8a5a30"));
    p.circle(18, 6, 2, hex("#ffd8b8"));
    p.rect(17, 8, 3, 3, hex("#ff4a4a"));
    for (const [x, y] of [[13, 9], [15, 7]]) p.px(x, y, hex("#ffe066"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const order = shuffle(ctx.people, R);
    const actors = order.map((per) => Object.assign(new Actor(per, CX, GY), { st: "wait", h: 0, hv: 0, vx: 0, dist: null, grav: 0 }));
    const tramps = [], birds = [];
    for (let x = 520; x < WIDE - 300; x += R.range(380, 600)) tramps.push([x, R.range(30, 44)]);
    for (let i = 0; i < 6; i++) birds.push({ x: R.range(400, WIDE - 400), y: R.range(60, 150), t: R.range(0, 9), vx: R.range(-20, 20) });
    const view = { x: 0, y: 0 };
    let camX = 0, aim = 0.75, recoil = 0, best = null;
    const tall = bake((p) => {
      vgrad(p, 0, 0, WIDE, GY, ["#3a8ae8", "#5aa4f0", "#7abaf4", "#9ad0f8", "#c0e4fc"]);
      const RR = new Rng(17);
      for (let i = 0; i < 40; i++) {
        const x = RR.range(0, WIDE), y = RR.range(10, 110), w = RR.range(14, 34);
        p.ellipse(x, y, w, w * 0.32, hex("#ffffff"));
        p.ellipse(x + w * 0.35, y - 4, w * 0.5, w * 0.3, hex("#ffffff"));
      }
      // 먼 언덕
      for (let x = 0; x < WIDE; x++) {
        const h = GY - 40 - Math.sin(x * 0.006) * 18 - Math.sin(x * 0.017) * 8;
        for (let y = Math.floor(h); y < GY; y++) p.px(x, y, hex("#6ab86a"));
      }
      // 땅
      for (let y = GY; y < 270; y++) for (let x = 0; x < WIDE; x++) p.px(x, y, y < GY + 3 ? hex("#5ac85a") : bayer(x, y) < 0.12 ? hex("#3a8a3a") : hex("#4aa04a"));
      for (let d = 10; (d * 10 + CX) < WIDE; d += 10) {
        const x = CX + d * 10;
        p.rect(x, GY, 1, 6, hex("#ffffff"));
        text(p, `${d}m`, x, GY + 8, hex("#e8ffe8"), { size: 7, align: "center", outline: hex("#2a5a2a") });
      }
    }, WIDE, 270);
    const bgView = new Uint32Array(480 * 270);
    const flying = () => actors.filter((a) => a.st === "fly" || a.st === "slide");

    function fire(a) {
      const ang = R.range(0.6, 0.95), pw = R.range(230, 330) * (R.chance(0.08) ? 1.25 : 1);
      aim = ang;
      a.st = "fly";
      a.x = CX + Math.cos(ang) * 22;
      a.h = 12 + Math.sin(ang) * 22;
      a.vx = Math.cos(ang) * pw;
      a.hv = Math.sin(ang) * pw;
      a.wind = R.range(-14, 14);
      a.pose = "cheer";
      a.expr = "shock";
      a.flip = false;
      recoil = 1;
      sfx.play("cannon", { vol: 0.55, rate: R.range(0.9, 1.1) });
      ctx.fx.add("boom", { x: CX + Math.cos(ang) * 26, y: GY - 12 - Math.sin(ang) * 26, size: 0.6 });
      ctx.shake(3, 0.2);
    }

    function stop(a) {
      a.st = "done";
      a.dist = meters(a.x);
      a.pose = "idle";
      a.expr = a.dist > 120 ? "happy" : a.dist < 50 ? "sad" : "normal";
      if (!best || a.dist > best.dist) {
        best = a;
        if (actors.some((b) => b !== a && b.dist !== null)) {
          sfx.play("power3", { vol: 0.4 });
          ctx.pop(a.x, GY - 40, "신기록!", "#ffe066", { size: "b", life: 1.2 });
        }
      }
      ctx.pop(a.x, GY - 26, `${a.dist.toFixed(1)}m`, "#ffffff", { size: 9, life: 1.2 });
    }

    return {
      view,
      get bg() {
        const ox = Math.round(clamp(view.x, 0, WIDE - 480));
        for (let y = 0; y < 270; y++) bgView.set(tall.subarray(y * WIDE + ox, y * WIDE + ox + 480), y * 480);
        return bgView;
      },
      update(dt) {
        recoil = Math.max(0, recoil - dt * 3);
        for (const b of birds) {
          b.t += dt;
          b.x += b.vx * dt;
        }
        for (const a of actors) {
          if (a.st === "fly") {
            a.vx += a.wind * dt;
            a.hv -= G * dt;
            a.x += a.vx * dt;
            a.h += a.hv * dt;
            // 새
            for (const b of birds)
              if (!b.hit && Math.abs(b.x - a.x) < 10 && Math.abs(GY - b.y - a.h) < 10) {
                b.hit = 1;
                b.vx = 0;
                a.vx *= 0.35;
                a.hv = Math.min(a.hv, 0) - 40;
                a.expr = "dead";
                sfx.play("hit2", { vol: 0.4, rate: 1.5 });
                ctx.fx.add("poof", { x: a.x, y: GY - a.h, size: 0.6, palette: ["#5a5a6a", "#c8c8d8", "#ffffff"] });
                ctx.pop(a.x, GY - a.h - 14, "짹!?", "#ffb0a0", { size: 9, life: 0.8 });
              }
            if (a.h <= 0) {
              a.h = 0;
              const tr = tramps.find(([tx, tw]) => Math.abs(a.x - tx) < tw / 2);
              if (tr && a.hv < -60) {
                a.hv = -a.hv * 0.85;
                a.vx *= 1.05;
                sfx.play("jump2", { vol: 0.45, rate: 0.7 });
                ctx.pop(a.x, GY - 30, "통~!", "#8affff", { size: "b", life: 0.8 });
              } else if (a.hv < -140 && R.chance(0.5)) {
                a.hv = -a.hv * 0.3;
                a.vx *= 0.7;
                sfx.play("thud", { vol: 0.35 });
                ctx.fx.add("dust", { x: a.x, y: GY });
              } else {
                a.st = "slide";
                a.pose = "down";
                sfx.play("land", { vol: 0.4 });
                ctx.fx.add("dust", { x: a.x, y: GY, size: 1.2 });
              }
            }
          } else if (a.st === "slide") {
            a.vx *= Math.exp(-3.2 * dt);
            a.x += a.vx * dt;
            if (a.vx < 6) stop(a);
          }
          a.x = clamp(a.x, 0, WIDE - 10);
          a.z = a.h;
          a.update(dt);
        }
        const f = flying();
        if (f.length) camX = Math.max(...f.map((a) => a.x)) - 200;
        view.x += (clamp(camX, 0, WIDE - 480) - view.x) * Math.min(1, dt * (f.length ? 4 : 2.5));
      },
      draw(p, frame) {
        // 트램펄린
        for (const [x, w] of tramps) {
          p.rect(x - w / 2, GY - 6, w, 2, hex("#3a3a4a"));
          p.rect(x - w / 2 + 2, GY - 5, w - 4, 1, hex("#4ad8ff"));
          p.rect(x - w / 2, GY - 6, 2, 6, hex("#8a8aa0"));
          p.rect(x + w / 2 - 2, GY - 6, 2, 6, hex("#8a8aa0"));
        }
        for (const b of birds) {
          const y = b.y + Math.sin(b.t * 2) * 4, wing = Math.floor(b.t * 8) % 2;
          if (b.hit) continue;
          p.line(b.x - 4, y - wing * 2, b.x, y, hex("#2a2a3a"));
          p.line(b.x, y, b.x + 4, y - wing * 2, hex("#2a2a3a"));
          p.px(b.x, y + 1, hex("#ff8a2a"));
        }
        // 대포
        const ang = aim, bx = CX - Math.cos(ang) * recoil * 4, by = GY - 12 + Math.sin(ang) * recoil * 4;
        p.beam(bx, by, bx + Math.cos(ang) * 26, by - Math.sin(ang) * 26, 6, hex("#2a2a3a"));
        p.beam(bx, by - 2, bx + Math.cos(ang) * 26, by - 2 - Math.sin(ang) * 26, 2, hex("#5a5a70"));
        p.circle(bx + Math.cos(ang) * 26, by - Math.sin(ang) * 26, 4, hex("#1a1a24"));
        p.rect(CX - 14, GY - 10, 22, 8, hex("#8a5a30"));
        p.circle(CX - 8, GY - 3, 5, hex("#5a3a20"));
        p.circle(CX - 8, GY - 3, 2, hex("#c88a50"));
        ctx.fx.drawBack(frame);
        // 기록 깃발
        for (const a of actors) {
          if (a.dist === null) continue;
          const top = a === best;
          p.rect(a.x, GY - 22, 1, 22, hex("#e8e8f0"));
          p.tri(a.x + 1, GY - 22, a.x + 9, GY - 19, a.x + 1, GY - 16, hex(top ? "#ffe066" : a.person.color));
        }
        // 대기열
        const wait = actors.filter((a) => a.st === "wait");
        wait.forEach((a, i) => {
          if (i > 7) return;
          a.x = CX - 28 - i * 14;
          a.y = GY;
          a.draw(p, { tag: false });
        });
        for (const a of actors) {
          if (a.st === "wait") continue;
          a.draw(p, { tagSize: 7 });
        }
      },
      drawUI(u) {
        const done = actors.filter((a) => a.dist !== null).sort((a, b) => b.dist - a.dist);
        const show = done.slice(0, 5);
        if (show.length) {
          panel(u, 362, 6, 114, 16 + show.length * 12, { bg: "#100e20" });
          text(u, "비거리 순위", 419, 9, GOLD[3], { size: 7, align: "center" });
          show.forEach((a, i) => {
            u.rect(368, 22 + i * 12, 5, 5, hex(a.person.color));
            text(u, clip(a.person.name, 54, 7), 376, 20 + i * 12, WHITE, { size: 7 });
            text(u, `${a.dist.toFixed(1)}m`, 470, 20 + i * 12, hex("#a8e8ff"), { size: 7, align: "right" });
          });
        }
        text(u, `남은 발사 ${actors.filter((a) => a.st === "wait").length}`, 8, 8, WHITE, { size: 9, outline: INK });
      },
      async script() {
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "가장 짧게 날아간 사람이 벌칙!" : "가장 멀리 날아간 사람이 승리!");
        await ctx.prompt("발사 준비!");
        const per = n <= 8 ? 1 : n <= 16 ? 2 : n <= 28 ? 3 : 4;
        let k = 0;
        while (actors.some((a) => a.st === "wait")) {
          const group = actors.filter((a) => a.st === "wait").slice(0, per);
          camX = 0;
          await ctx.until(() => view.x < 30);
          for (const a of group) {
            a.x = CX;
            a.y = GY;
            a.st = "load";
            a.a = 0;
          }
          sfx.play("reload", { vol: 0.35 });
          await ctx.wait(per > 1 ? 0.25 : 0.45);
          for (const a of group) {
            a.a = 1;
            fire(a);
            if (per > 1) await ctx.wait(0.18);
          }
          await ctx.until(() => group.every((a) => a.st === "done"));
          await ctx.wait(k < 3 ? 0.8 : 0.4);
          k++;
        }
        // 결과 발표: 결과 쪽부터 극적으로
        const S = ctx.session, sorted = actors.slice().sort((a, b) => b.dist - a.dist);
        await ctx.banner("결과 발표!", "", "#ffe066", { tone: "neutral", life: 1.1, wait: 0.9 });
        const showList = S.full ? sorted.map((a, i) => i).reverse() : S.cat.id === "penalty" ? sorted.map((a, i) => i).filter((i) => S.isResult(i)) : sorted.map((a, i) => i).filter((i) => S.isResult(i)).reverse();
        for (const i of showList) {
          const a = sorted[i];
          const slow = !S.full || i < 3;
          if (slow) {
            camX = a.x - 240;
            await ctx.until(() => Math.abs(view.x - clamp(camX, 0, WIDE - 480)) < 8);
          }
          const pos = ctx.place(a.person.id, i);
          a.pose = "cheer";
          if (slow) {
            await reveal(ctx, pos, a.x, a.y - 30);
            await ctx.wait(0.7);
          } else {
            reveal(ctx, pos, a.x, a.y - 30);
            await ctx.wait(Math.max(0.08, 1.2 / n));
          }
        }
        // 나머지도 거리 순서대로 확정
        sorted.forEach((a, i) => ctx.ranked(a.person.id) || ctx.place(a.person.id, i));
        await ctx.wait(0.6);
      },
    };
  },
};
