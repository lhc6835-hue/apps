// 스키 활강: 눈 덮인 슬로프를 다 같이 쏴아아! 나무에 꽈당, 점프대에서 붕~, 눈더미에서 감속.
// 카메라는 선두를 따라 내려가고, 결승선을 통과한 순서대로 순위.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, shuffle, reveal } from "./common.js";
import { bake, vgrad, bayer, panel } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const TOP = 60, FIN = 1900, HT = 2040, L = 30, Rr = 450;

export default {
  id: "ski",
  name: "스키 활강",
  desc: "나무 피하고 점프대에서 붕~! 슬로프 레이스",
  kind: "sequence",
  cats: ["win", "penalty", "order", "seat", "team", "pair", "item"],
  hot: false,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(0, 0, 24, 24, hex("#eef4ff"));
    p.tri(18, 4, 23, 12, 13, 12, hex("#1e6a4a"));
    p.rect(17, 12, 2, 3, hex("#5a3a20"));
    p.line(2, 6, 14, 20, hex("#8aa0c8"));
    p.circle(8, 9, 2, hex("#ffd8b8"));
    p.rect(7, 11, 3, 4, hex("#ff4a4a"));
    p.line(4, 17, 12, 13, hex("#3f8cff"));
    p.line(5, 18, 13, 14, hex("#3f8cff"));
  },
  create(ctx) {
    const R = ctx.rng, n = ctx.N;
    // 코스
    const trees = [], jumps = [], mounds = [], flags = [];
    for (let y = 260; y < FIN - 80; y += R.range(26, 46)) {
      const k = R.int(1, 3);
      for (let i = 0; i < k; i++) trees.push([R.range(L + 14, Rr - 14), y + R.range(-10, 10), R.range(6, 10)]);
    }
    for (let y = 420; y < FIN - 200; y += R.range(300, 420)) jumps.push([R.range(120, 360), y, 34]);
    for (let y = 340; y < FIN - 100; y += R.range(180, 300)) mounds.push([R.range(L + 40, Rr - 40), y, R.range(16, 26)]);
    for (let y = 300; y < FIN; y += 160) flags.push(y);
    // 점프대 근처 나무 치우기
    for (const [jx, jy] of jumps) for (let i = trees.length - 1; i >= 0; i--) if (Math.abs(trees[i][1] - jy) < 70 && Math.abs(trees[i][0] - jx) < 60) trees.splice(i, 1);

    const order = shuffle(ctx.people, R);
    const skiers = order.map((per, i) => {
      const a = new Actor(per, L + 20 + ((i + 0.5) / n) * (Rr - L - 40), TOP + (i % 2) * 8);
      a.vy = 0;
      a.vx = 0;
      a.top = R.range(118, 132);
      a.wob = R.range(0, TAU);
      a.wobF = R.range(1.4, 2.4);
      a.state = "ski";
      a.stT = 0;
      a.done = false;
      a.air = 0;
      a.tag = false;
      return a;
    });
    let go = false, count = -1, finished = [];
    const view = { x: 0, y: 0 };
    const tall = bake((p) => {
      for (let y = 0; y < HT; y++)
        for (let x = 0; x < 480; x++) {
          let c = bayer(x, y) < 0.05 ? hex("#d8e4f8") : hex("#f2f6ff");
          if (x < L || x > Rr) c = (x + y * 3) % 17 === 0 ? hex("#c8d4ec") : hex("#dce6f8");
          p.px(x, y, c);
        }
      // 가장자리 울타리
      for (let y = 0; y < HT; y += 8) {
        p.rect(L - 2, y, 2, 5, hex("#ff6a2a"));
        p.rect(Rr, y, 2, 5, hex("#ff6a2a"));
      }
      const RR = new Rng(7);
      for (let i = 0; i < 140; i++) {
        const side = RR.chance(0.5), x = side ? RR.range(2, L - 6) : RR.range(Rr + 6, 478), y = RR.range(0, HT), s = RR.range(5, 9);
        for (let k = 0; k < 3; k++) p.tri(x - s + k, y - k * s * 0.7, x + s - k, y - k * s * 0.7, x, y - (k + 1.6) * s * 0.7, hex("#2a5a4a"));
      }
      // 스키 자국 느낌
      for (let i = 0; i < 90; i++) {
        const x = RR.range(L, Rr), y = RR.range(0, HT), l = RR.range(20, 60);
        p.line(x, y, x + RR.range(-8, 8), y + l, hex("#e4ecfa"));
      }
      // 눈더미
      for (const [x, y, r] of mounds) {
        p.ellipse(x, y + 2, r, r * 0.4, hex("#c8d4ec"));
        p.ellipse(x, y, r, r * 0.35, hex("#ffffff"));
      }
      // 깃발 게이트
      for (const y of flags) {
        for (const x of [L + 6, Rr - 6]) {
          p.rect(x, y - 12, 1, 12, hex("#5a5a70"));
          p.tri(x + 1, y - 12, x + 9, y - 9, x + 1, y - 6, hex(y % 320 < 160 ? "#3f8cff" : "#ff4a4a"));
        }
        text(p, `${Math.round(((y - TOP) / (FIN - TOP)) * 100)}%`, 240, y - 10, hex("#b0bcd8"), { size: 7, align: "center" });
      }
      // 출발 게이트
      p.rect(L, TOP - 14, Rr - L, 4, hex("#3a3a5a"));
      text(p, "START", 240, TOP - 26, hex("#3a3a5a"), { size: 9, align: "center" });
      // 결승선
      for (let x = L; x < Rr; x += 4) for (let k = 0; k < 2; k++) p.rect(x, FIN + k * 4, 4, 4, (x / 4 + k) % 2 ? hex("#ffffff") : INK);
      p.rect(L - 6, FIN - 30, 4, 34, hex("#c8c8d8"));
      p.rect(Rr + 2, FIN - 30, 4, 34, hex("#c8c8d8"));
      p.rect(L - 6, FIN - 34, Rr - L + 12, 10, hex("#e8343f"));
      text(p, "FINISH", 240, FIN - 33, WHITE, { size: 7, align: "center" });
    }, 480, HT);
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
      if (pos === 0 || (ctx.isResult(pos) && !ctx.session.full)) ctx.hitstop(0.1);
    };

    const crash = (a, what) => {
      a.state = "crash";
      a.stT = 0;
      a.pose = "down";
      a.expr = "dead";
      a.vy *= 0.15;
      a.vx = 0;
      sfx.play(what === "tree" ? "hit3" : "soft", { vol: 0.3, rate: R.range(0.9, 1.2) });
      ctx.fx.add("poof", { x: a.x, y: a.y, size: 0.7, palette: ["#8aa0c8", "#d8e8ff", "#ffffff"] });
      ctx.pop(a.x, a.y - 22, "꽈당!", "#ffb0a0", { size: 7, life: 0.8 });
    };

    return {
      view,
      get bg() {
        const oy = Math.round(clamp(view.y, 0, HT - 270));
        bgView.set(tall.subarray(oy * 480, (oy + 270) * 480));
        return bgView;
      },
      update(dt) {
        for (const a of skiers) {
          a.update(dt);
          if (!go) continue;
          if (a.done) {
            a.vy *= Math.exp(-2.5 * dt);
            a.y += a.vy * dt;
            a.running = false;
            continue;
          }
          a.stT += dt;
          if (a.state === "crash") {
            if (a.stT > 1.1) {
              a.state = "ski";
              a.pose = "idle";
              a.expr = "fight";
            }
          } else {
            // 좌우로 리듬 타며 내려가기, 앞의 나무를 보면 피함
            a.wob += dt * a.wobF;
            let steer = Math.sin(a.wob) * 40;
            if (a.z <= 0) {
              for (const [tx, ty] of trees) {
                const dy = ty - a.y;
                if (dy > 0 && dy < 50 && Math.abs(tx - a.x) < 16) steer += (a.x < tx ? -1 : 1) * 110 * (1 - dy / 50) * (R.chance(0.9) ? 1 : -1);
              }
            }
            a.vx += (steer - a.vx) * Math.min(1, dt * 3);
            const want = a.top * (a.state === "slow" ? 0.45 : 1);
            a.vy += (want - a.vy) * Math.min(1, dt * 0.9);
            if (a.state === "slow" && a.stT > 0.6) a.state = "ski";
            a.expr = a.z > 0 ? "happy" : a.vy > 120 ? "fight" : "normal";
            a.flip = a.vx < 0;
          }
          a.x = clamp(a.x + a.vx * dt, L + 6, Rr - 6);
          a.y += a.vy * dt;
          // 장애물
          if (a.z <= 0 && a.state !== "crash") {
            for (const [tx, ty, r] of trees)
              if (Math.abs(ty - a.y) < 4 && Math.abs(tx - a.x) < r * 0.6) {
                crash(a, "tree");
                break;
              }
            for (const [mx, my, r] of mounds)
              if (a.state === "ski" && Math.abs(my - a.y) < 4 && Math.abs(mx - a.x) < r) {
                a.state = "slow";
                a.stT = 0;
                ctx.fx.add("poof", { x: a.x, y: a.y, size: 0.5, palette: ["#d8e8ff", "#ffffff"] });
              }
            for (const [jx, jy, w] of jumps)
              if (Math.abs(jy - a.y) < 4 && Math.abs(jx - a.x) < w / 2) {
                a.vz = R.range(150, 230);
                a.z = 1;
                a.grav = 420;
                a.vy *= 1.12;
                a.pose = "cheer";
                sfx.play("jump1", { vol: 0.25, rate: R.range(0.8, 1.1) });
                if (R.chance(0.5)) ctx.pop(a.x, a.y - 30, "붕~", "#8affff", { size: 7, life: 0.7 });
              }
          }
          if (a.z <= 0 && a.pose === "cheer" && a.state !== "crash") {
            a.pose = "idle";
            if (R.chance(0.12)) crash(a, "land");
          }
          if (a.y >= FIN) finish(a);
        }
        // 서로 부딪히지 않게 살짝 밀기
        for (let i = 0; i < skiers.length; i++)
          for (let j = i + 1; j < skiers.length; j++) {
            const a = skiers[i], b = skiers[j], dx = b.x - a.x, dy = b.y - a.y;
            if (Math.abs(dx) < 8 && Math.abs(dy) < 6) {
              const s = dx >= 0 ? 1 : -1;
              a.x -= s * 0.5;
              b.x += s * 0.5;
            }
          }
        // 카메라
        const al = skiers.filter((a) => !a.done);
        let cy = view.y + 120;
        if (al.length) {
          const ys = al.map((a) => a.y);
          const chaseLast = ctx.session.cat.id === "penalty" || (ctx.session.full && al.length <= 2) || (!ctx.session.full && ctx.need === 0);
          cy = chaseLast ? Math.min(...ys) : Math.max(...ys);
        }
        view.y += (clamp(cy - 150, 0, HT - 270) - view.y) * Math.min(1, dt * 3);
      },
      draw(p, frame) {
        // 점프대
        for (const [x, y, w] of jumps) {
          p.poly([[x - w / 2, y + 4], [x + w / 2, y + 4], [x + w / 2 - 4, y - 6], [x - w / 2 + 4, y - 6]], hex("#5aa0e8"));
          p.rect(x - w / 2 + 4, y - 7, w - 8, 2, hex("#c8e4ff"));
        }
        ctx.fx.drawBack(frame);
        const things = [];
        for (const t of trees) things.push([t[1], () => {
          const [x, y, s] = t;
          p.ellipse(x, y + 1, s * 0.8, 2, hex("#a8b8d8"), 0.6);
          p.rect(x - 1, y - 3, 3, 4, hex("#5a3a20"));
          for (let k = 0; k < 3; k++) p.tri(x - s + k * 1.5, y - 3 - k * s * 0.7, x + s - k * 1.5, y - 3 - k * s * 0.7, x, y - 3 - (k + 1.5) * s * 0.75, hex(k === 2 ? "#2a7a5a" : "#1e5a44"));
          p.tri(x - s * 0.35, y - 3 - 2.3 * s * 0.75, x + s * 0.35, y - 3 - 2.3 * s * 0.75, x, y - 3 - 3.4 * s * 0.75, hex("#ffffff"));
        }]);
        for (const a of skiers) things.push([a.y, () => {
          const sk = a.state === "crash" ? null : hex(a.person.color);
          if (sk) {
            const yy = a.y - a.z, d = a.vx / 60;
            p.line(a.x - 5 + d, yy - 1, a.x + 5 - d, yy + 1, mix(sk, INK, 0.2));
            p.line(a.x - 4 + d, yy + 1, a.x + 6 - d, yy + 3, mix(sk, INK, 0.2));
          }
          a.draw(p);
          text(p, clip(a.person.name, 44, 7), a.x, a.y - a.z - 30, WHITE, { size: 7, align: "center", outline: INK });
        }]);
        things.sort((a, b) => a[0] - b[0]).forEach((t) => t[1]());
      },
      drawUI(u) {
        // 진행 바 (세로)
        u.rect(8, 30, 6, 210, hex("#1a1830"));
        for (const a of skiers) u.rect(6, 30 + clamp((a.y - TOP) / (FIN - TOP)) * 206, 10, 3, hex(a.person.color));
        u.rect(4, 238, 14, 2, GOLD[3]);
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
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "마지막으로 내려오는 사람이 벌칙!" : "먼저 결승선을 통과하면 승리!");
        await ctx.prompt("출발!");
        for (let k = 3; k >= 1; k--) {
          count = k;
          sfx.play("tick2", { vol: 0.6, rate: 0.8 });
          await ctx.wait(0.55);
        }
        count = 0;
        go = true;
        sfx.play("whistle", { vol: 0.5 });
        const wind = sfx.play("noise", { vol: 0.08, loop: true, rate: 0.7 });
        await ctx.wait(0.7);
        count = -1;
        await ctx.until(() => ctx.decided);
        wind.stop?.(0.3);
        await ctx.wait(1.2);
      },
    };
  },
};
