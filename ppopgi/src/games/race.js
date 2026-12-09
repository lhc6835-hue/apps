// 달리기 경주: 레인별로 달리는 참가자들. 전력질주, 꽈당, 부스터가 랜덤으로 터지고
// 결승선 앞 접전이면 사진 판정 슬로모션. 들어온 순서대로 순위.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal } from "./common.js";
import { bake, vgrad, bayer, panel } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const START = 60, FINISH = 1500, TRACK_TOP = 104, TRACK_BOT = 246;

export default {
  id: "race",
  name: "달리기 경주",
  desc: "꽈당! 부스터! 사진 판정까지 가는 달리기",
  kind: "sequence",
  cats: ["win", "penalty", "order", "seat", "team", "pair", "item"],
  hot: false,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(0, 14, 24, 10, hex("#c8503a"));
    p.rect(0, 18, 24, 1, hex("#ffffff"));
    for (let y = 14; y < 24; y += 2) p.rect(19 + (y % 4 ? 1 : 0), y, 1, 1, hex("#ffffff"));
    p.circle(8, 7, 3, hex("#ffd8b8"));
    p.rect(6, 10, 5, 4, hex("#3f8cff"));
    p.line(6, 14, 3, 17, hex("#2c3350"));
    p.line(10, 14, 13, 16, hex("#2c3350"));
    p.line(2, 8, 0, 8, hex("#ffffff"));
    p.line(2, 11, 0, 11, hex("#ffffff"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    const order = shuffle(ctx.people, R);
    const laneH = (TRACK_BOT - TRACK_TOP) / n;
    const runners = order.map((per, i) => {
      const a = new Actor(per, START, TRACK_TOP + (i + 0.7) * laneH + 6);
      a.base = R.range(78, 86);
      a.v = 0;
      a.mod = 1;
      a.modT = 0;
      a.state = "run";
      a.stT = 0;
      a.done = false;
      a.lane = i;
      a.boost = 0;
      return a;
    });
    let go = false, view = { x: 0, y: 0 }, photoCool = 0, finished = [], count = -1, camTarget = 0;
    // 배경 (긴 트랙)
    const WIDE = FINISH + 300;
    const tall = bake((p) => {
      vgrad(p, 0, 0, WIDE, 70, ["#5ab4ff", "#7ac4ff", "#9ad4ff", "#bfe4ff"]);
      // 구름
      const RR = new Rng(3);
      for (let i = 0; i < 30; i++) {
        const x = RR.range(0, WIDE), y = RR.range(8, 40), w = RR.range(14, 30);
        p.ellipse(x, y, w, w * 0.35, hex("#ffffff"));
        p.ellipse(x + w * 0.3, y - 3, w * 0.5, w * 0.3, hex("#ffffff"));
      }
      // 관중석
      for (let x = 0; x < WIDE; x++) {
        for (let y = 70; y < 98; y++) {
          const row = Math.floor((y - 70) / 7), cell = Math.floor((x + row * 3) / 5);
          const r = new Rng(cell * 31 + row * 7).next();
          p.px(x, y, (y - 70) % 7 === 6 ? hex("#3a3a4a") : r < 0.15 ? hex("#e8434f") : r < 0.3 ? hex("#3f8cff") : r < 0.45 ? hex("#ffc93c") : r < 0.6 ? hex("#f2c8a0") : hex("#5a5a6a"));
        }
      }
      p.rect(0, 98, WIDE, 6, hex("#e8e8f0"));
      p.rect(0, 103, WIDE, 1, hex("#a8a8b8"));
      // 트랙
      for (let y = TRACK_TOP; y < 270; y++) for (let x = 0; x < WIDE; x++) p.px(x, y, y > TRACK_BOT + 4 ? hex("#3a8a3a") : (x + y) % 7 === 0 ? hex("#b84a34") : hex("#c8563c"));
      for (let i = 0; i <= n; i++) {
        const y = Math.round(TRACK_TOP + i * laneH + 4);
        for (let x = 0; x < WIDE; x += 1) if (x % 12 < 8) p.px(x, y, hex("#f0e0d0"));
      }
      // 거리 표시
      for (let d = 200; d < FINISH; d += 200) {
        p.rect(START + d, 100, 2, 4, hex("#ffffff"));
        text(p, `${Math.round((d / (FINISH - START)) * 100)}%`, START + d, 90, hex("#ffffff"), { size: 7, align: "center", outline: INK });
      }
      // 출발선·결승선
      p.rect(START, TRACK_TOP, 2, TRACK_BOT - TRACK_TOP + 4, hex("#ffffff"));
      for (let y = TRACK_TOP; y < TRACK_BOT + 4; y += 3) for (let k = 0; k < 2; k++) p.rect(FINISH + k * 3, y, 3, 3, (Math.floor(y / 3) + k) % 2 ? hex("#ffffff") : INK);
      p.rect(FINISH - 2, 60, 3, TRACK_TOP - 60, hex("#d0d0e0"));
      p.rect(FINISH + 6, 60, 3, TRACK_TOP - 60, hex("#d0d0e0"));
      p.rect(FINISH - 30, 56, 70, 12, hex("#e8343f"));
      text(p, "FINISH", FINISH + 4, 58, WHITE, { size: 7, align: "center" });
    }, WIDE, 270);
    const bgView = new Uint32Array(480 * 270);

    const finish = (a) => {
      a.done = true;
      finished.push(a);
      if (ctx.decided) return;
      const pos = ctx.good(a.person.id);
      if (pos < 0) return;
      a.expr = "happy";
      a.pose = "cheer";
      reveal(ctx, pos, a.x, a.y - 28);
      if (pos === 0 || (ctx.isResult(pos) && !ctx.session.full)) {
        ctx.hitstop(0.12);
        ctx.flash(0.4);
      }
    };

    return {
      view,
      get bg() {
        const ox = Math.round(clamp(view.x, 0, WIDE - 480));
        for (let y = 0; y < 270; y++) bgView.set(tall.subarray(y * WIDE + ox, y * WIDE + ox + 480), y * 480);
        return bgView;
      },
      update(dt) {
        for (const a of runners) {
          a.update(dt);
          if (!go || a.done) {
            if (a.done) {
              a.running = false;
              a.x += a.v * dt;
              a.v *= Math.exp(-3 * dt);
            }
            continue;
          }
          a.modT -= dt;
          if (a.modT <= 0) {
            a.modT = R.range(0.5, 1.3);
            a.mod = R.range(0.78, 1.22);
            const ev = R.next();
            if (ev < 0.035 && a.state === "run") {
              a.state = "trip";
              a.stT = 0;
              a.pose = "down";
              a.expr = "dead";
              a.running = false;
              sfx.play("hit1", { vol: 0.3 });
              ctx.fx.add("dust", { x: a.x, y: a.y });
              ctx.pop(a.x, a.y - 20, "꽈당!", "#ffb0a0", { size: 7, life: 0.8 });
            } else if (ev < 0.075 && a.state === "run") {
              a.boost = R.range(0.8, 1.4);
              sfx.play("power2", { vol: 0.25, rate: 1.4 });
              ctx.pop(a.x, a.y - 20, "부스터!", "#8affff", { size: 7, life: 0.8 });
            }
          }
          if (a.state === "trip") {
            a.stT += dt;
            a.v *= Math.exp(-5 * dt);
            if (a.stT > 1.0) {
              a.state = "run";
              a.pose = "idle";
              a.expr = "fight";
            }
          } else {
            a.running = true;
            a.expr = a.boost > 0 ? "happy" : "fight";
            const want = a.base * a.mod * (a.boost > 0 ? 1.7 : 1);
            a.v += (want - a.v) * Math.min(1, dt * 2.5);
            a.boost = Math.max(0, a.boost - dt);
          }
          a.x += a.v * dt;
          if (a.x >= FINISH) finish(a);
        }
        // 카메라: 선두(벌칙이면 꼴찌)를 따라
        const al = runners.filter((a) => !a.done);
        if (al.length) {
          const xs = al.map((a) => a.x);
          const chaseLast = ctx.session.cat.id === "penalty" || (ctx.session.full && al.length <= 2) || (!ctx.session.full && ctx.need === 0);
          camTarget = chaseLast ? Math.min(...xs) : Math.max(...xs);
        }
        view.x += (clamp(camTarget - 300, 0, WIDE - 480) - view.x) * Math.min(1, dt * 3);
        // 사진 판정
        photoCool -= dt;
        if (photoCool <= 0) {
          const near = al.filter((a) => a.x > FINISH - 40).sort((a, b) => b.x - a.x);
          if (near.length >= 2 && near[0].x - near[1].x < 6) {
            ctx.slowmo(0.25, 0.8);
            photoCool = 2.5;
            sfx.play("pauseIn", { vol: 0.4 });
            ctx.flash(0.3);
          }
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        for (const a of runners.slice().sort((a, b) => a.y - b.y)) {
          if (a.boost > 0) for (let k = 1; k < 4; k++) p.line(a.x - 8 - k * 5, a.y - 6 - k * 3, a.x - 14 - k * 5, a.y - 6 - k * 3, hex("#8affff"), 0.6);
          a.draw(p, { tag: false });
          text(p, clip(a.person.name, 44, 7), a.x - 12, a.y - 14, WHITE, { size: 7, align: "right", outline: INK });
        }
      },
      drawUI(u) {
        // 진행 바
        u.rect(90, 8, 300, 6, hex("#1a1830"));
        u.rect(90, 8, 300, 1, hex("#4a4680"));
        for (const a of runners) u.rect(90 + clamp((a.x - START) / (FINISH - START)) * 296, 6, 3, 10, hex(a.person.color));
        u.rect(388, 4, 2, 14, GOLD[3]);
        // 순위판
        if (finished.length) {
          const show = finished.slice(-8);
          panel(u, 392, 22, 84, 14 + show.length * 12, { bg: "#100e20" });
          show.forEach((a, i) => {
            const k = finished.length - show.length + i + 1;
            text(u, `${k}`, 404, 28 + i * 12, GOLD[3], { size: 7, align: "center" });
            u.rect(410, 30 + i * 12, 5, 5, hex(a.person.color));
            text(u, clip(a.person.name, 54, 7), 418, 28 + i * 12, WHITE, { size: 7 });
          });
        }
        if (count > 0) text(u, String(count), 240, 120, GOLD[3], { size: "b", scale: 5, align: "center", outline: INK, thick: true });
        else if (count === 0) text(u, "GO!", 240, 120, hex("#7af08a"), { size: "b", scale: 5, align: "center", outline: INK, thick: true });
      },
      async script() {
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "꼴찌가 벌칙!" : "먼저 들어오는 사람이 승리!");
        await ctx.prompt("준비… 탕!");
        for (let k = 3; k >= 1; k--) {
          count = k;
          sfx.play("tick2", { vol: 0.6, rate: 0.8 });
          await ctx.wait(0.6);
        }
        count = 0;
        go = true;
        sfx.play("shot", { vol: 0.6 });
        sfx.play("cheer_soft", { vol: 0.35, delay: 0.2 });
        const steps = sfx.play("steps", { vol: 0.12, loop: true, rate: 1.3 });
        await ctx.wait(0.7);
        count = -1;
        await ctx.until(() => ctx.decided);
        steps.stop();
        await ctx.wait(1.4);
      },
      dispose() {},
    };
  },
};
