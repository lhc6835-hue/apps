// 룰렛: 이름 칸이 그려진 원판이 돌고, 포인터 핀이 칸마다 딸깍 튕긴다. 마지막엔 경계선에서 아슬아슬하게.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, nameTag, reveal, roundBanner } from "./common.js";
import { bake, vgrad } from "../engine/bg.js";
import { drawPerson } from "../engine/people.js";

const CX = 176, CY = 150, RR = 100;

export default {
  id: "roulette",
  name: "룰렛",
  desc: "딸깍딸깍… 아슬아슬하게 멈추는 운명의 원판",
  kind: "single",
  cats: ["win", "penalty", "item", "order"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    const cols = ["#ff4a5a", "#ffc93c", "#3f8cff", "#3ccf6e", "#b45cff", "#ff8a2a"].map(hex);
    p.shade(1, 2, 23, 24, (x, y) => {
      const dx = x - 12, dy = y - 13, d = Math.hypot(dx, dy);
      if (d > 11) return;
      if (d > 9.6) return hex("#c48412");
      if (d < 2) return hex("#ffe066");
      const a = (Math.atan2(dy, dx) + TAU) % TAU;
      return cols[Math.floor((a / TAU) * 6)];
    });
    p.tri(9, 0, 15, 0, 12, 5, hex("#ffffff"));
    p.px(12, 1, hex("#e8343f"));
  },
  create(ctx) {
    const R = ctx.rng;
    let list = ctx.remaining.slice();
    let rot = R.range(0, TAU), vel = 0, flap = 0, lastSeg = -1, lights = 0;
    let spinning = false, hi = -1, hiT = 0, plateBump = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#2a0610", "#3a0a18", "#4a0e20", "#3a0a18", "#22040c"]);
      // 다이아 무늬
      for (let y = 0; y < 270; y++)
        for (let x = 0; x < 480; x++) {
          const u = (x + y) % 24, v = (x - y + 960) % 24;
          if (u === 0 || v === 0) p.px(x, y, hex("#561424"));
        }
      p.glow(CX, CY, 170, hex("#ff8a3a"), 0.18);
      // 오른쪽 패널
      p.rect(312, 46, 158, 212, hex("#140810"));
      p.rect(312, 46, 158, 2, hex("#c48412"));
      p.rect(312, 256, 158, 2, hex("#c48412"));
    });
    const segOf = (a) => {
      const n = list.length, x = (((a - rot) % TAU) + TAU) % TAU;
      return Math.floor((x / TAU) * n) % n;
    };
    const POINT = -Math.PI / 2;

    async function spin() {
      const n = list.length;
      const target = R.int(0, n - 1);
      // 경계 근처에 멈출 확률을 높여 긴장감
      const r0 = R.next();
      const off = r0 < 0.4 ? (R.chance(0.5) ? R.range(0.02, 0.1) : R.range(0.9, 0.98)) : R.range(0.15, 0.85);
      const segA = TAU / n;
      const want = POINT - (target + off) * segA; // rot 값
      const base = rot;
      let delta = ((want - base) % TAU + TAU) % TAU;
      delta += TAU * R.int(5, 7);
      const D = R.range(5.6, 7);
      let t = 0;
      spinning = true;
      sfx.play("mech", { vol: 0.35 });
      let roll = null;
      await new Promise((res) => {
        const step = (dt) => {
          t += dt;
          const u = clamp(t / D);
          const f = 1 - Math.pow(1 - u, 3.2);
          const prev = rot;
          rot = base + delta * f;
          vel = (rot - prev) / Math.max(dt, 1e-4);
          if (!roll && u > 0.55) {
            roll = sfx.drumroll(D * 0.45, { vol: 0.28 });
            ctx.tension(1);
          }
          if (u > 0.82) ctx.tension(2);
          if (u >= 1) {
            spinning = false;
            vel = 0;
            stepFn = null;
            roll?.stop();
            res();
          }
        };
        stepFn = step;
      });
      return target;
    }
    let stepFn = null;

    return {
      bg,
      update(dt) {
        if (stepFn) stepFn(dt);
        lights += dt * (spinning ? 12 : 3);
        flap *= Math.exp(-10 * dt);
        plateBump *= Math.exp(-14 * dt);
        hiT += dt;
        const s = segOf(POINT);
        if (s !== lastSeg) {
          if (lastSeg !== -1 && spinning) {
            const sp = Math.abs(vel);
            sfx.play("tick", { vol: 0.35 + Math.min(0.3, 3 / (sp + 1)), rate: 1 + Math.min(0.5, sp * 0.02), jitter: 0.02 });
            flap = Math.min(1, 0.4 + sp * 0.03);
            plateBump = 1;
          }
          lastSeg = s;
        }
      },
      draw(p, frame) {
        const n = list.length, segA = TAU / n;
        // 원판 그림자
        p.ellipse(CX + 4, CY + 6, RR + 8, RR + 8, hex("#12030a"), 0.6);
        // 원판
        p.shade(CX - RR - 1, CY - RR - 1, CX + RR + 1, CY + RR + 1, (x, y, o) => {
          const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy);
          if (d > RR) return;
          if (d < 14) return d < 12 ? (dx + dy < -4 ? GOLD[4] : dx + dy > 6 ? GOLD[1] : GOLD[3]) : GOLD[0];
          const a = (((Math.atan2(dy, dx) - rot) % TAU) + TAU) % TAU, f = (a / segA), i = Math.floor(f) % n, fr = f - Math.floor(f);
          let c = hex(list[i].color);
          if (i % 2 === 1 && n % 2 === 0) c = mix(c, WHITE, 0.08);
          if (fr < 0.5 / (d * segA) * 2 || fr > 1 - 0.5 / (d * segA)) return INK;
          if (d > RR - 4) return scale(c, 0.55);
          if (d < 20) return scale(c, 0.75);
          // 위쪽이 밝게
          if (dy < -d * 0.5 && d > RR * 0.5) c = mix(c, WHITE, 0.12);
          if (i === hi && Math.floor(hiT * 8) % 2 === 0) { o.k = 0.3; return mix(c, WHITE, 0.6); }
          return c;
        });
        // 테두리 + 전구
        p.ring(CX, CY, RR + 7, 7, (v, a) => (v > 0.7 ? GOLD[3] : v > 0.3 ? GOLD[2] : GOLD[1]));
        p.ring(CX, CY, RR + 8, 1, INK);
        const bulbs = 24;
        for (let i = 0; i < bulbs; i++) {
          const a = (i / bulbs) * TAU, x = CX + Math.cos(a) * (RR + 3.5), y = CY + Math.sin(a) * (RR + 3.5);
          const on = (Math.floor(lights) + i) % 3 === 0;
          p.rect(x - 1, y - 1, 2, 2, on ? hex("#fff6c4") : hex("#8a5a10"));
          if (on) p.glow(x, y, 6, hex("#ffd86a"), 0.35);
        }
        // 이름표
        if (n <= 24) {
          for (let i = 0; i < n; i++) {
            const a = rot + (i + 0.5) * segA, r = n <= 12 ? RR * 0.62 : RR * 0.72;
            const x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r;
            const chord = Math.min(60, segA * r * 1.4);
            const label = n <= 14 ? clip(list[i].name, Math.max(14, chord + 10), n <= 8 ? 9 : 7) : String(ctx.people.indexOf(list[i]) + 1);
            text(p, label, x, y - 4, WHITE, { size: n <= 8 ? 9 : 7, align: "center", outline: INK });
          }
        }
        // 포인터 핀
        const px = CX, py = CY - RR - 10, fa = flap * 0.6;
        const tip = [px + Math.sin(fa) * 14, py + Math.cos(fa) * 14];
        p.poly([[px - 7, py - 2], [px + 7, py - 2], tip], hex("#e8343f"));
        p.line(px - 7, py - 2, tip[0], tip[1], hex("#8a1424"));
        p.line(px + 7, py - 2, tip[0], tip[1], hex("#ff8a8a"));
        p.circle(px, py - 2, 4, GOLD[3]);
        p.px(px - 1, py - 3, WHITE);
        // 현재 이름판
        const cur = list[segOf(POINT)];
        const bw = 150, bx = CX - bw / 2, by = 6 - plateBump * 2;
        p.rect(bx - 2, by - 2, bw + 4, 30, INK);
        p.rect(bx, by, bw, 26, hex("#1a0a10"));
        p.rect(bx, by, bw, 2, hex(cur.color));
        p.rect(bx, by + 24, bw, 2, hex(cur.color));
        text(p, clip(cur.name, bw - 12, "b"), CX, by + 6, WHITE, { size: "b", align: "center", outline: INK });
        // 오른쪽 목록
        text(p, `남은 칸 ${n}개`, 391, 52, GOLD[3], { size: 9, align: "center" });
        const rows = Math.min(ctx.people.length, 18), lh = Math.min(11, 190 / rows);
        const all = ctx.people;
        const cols = all.length > 18 ? 2 : 1, perCol = Math.ceil(all.length / cols), cw = 150 / cols;
        all.forEach((pp, i) => {
          const c = Math.floor(i / perCol), r = i % perCol, x = 318 + c * cw, y = 66 + r * Math.min(11, 186 / perCol);
          const done = ctx.ranked(pp.id);
          p.rect(x, y + 2, 5, 5, hex(pp.color));
          text(p, clip(pp.name, cw - 12, 7), x + 8, y, done ? hex("#6a5a6a") : WHITE, { size: 7 });
          if (done) p.line(x + 7, y + 5, x + cw - 6, y + 5, hex("#c84a5a"));
        });
      },
      async script() {
        let round = 0;
        while (!ctx.decided) {
          ctx.setStatus(`${ctx.cat.title} · ${round + 1}번째 돌리기`);
          await ctx.prompt(round === 0 ? "룰렛 돌리기!" : "한 번 더 돌리기!", { auto: round > 0 && ctx.speed > 1 ? 0.3 : undefined });
          const i = await spin();
          const per = list[i];
          ctx.tension(0);
          sfx.play("impact2", { vol: 0.6 });
          ctx.hitstop(0.25);
          hi = i;
          hiT = 0;
          ctx.focus(CX, 40, 1.6);
          await ctx.wait(0.6);
          const pos = ctx.chosen(per.id);
          await reveal(ctx, pos, CX, 34);
          await ctx.wait(1.2);
          ctx.resetCam();
          hi = -1;
          if (!ctx.decided) {
            await roundBanner(ctx, per, pos);
            list = list.filter((x) => x !== per);
            lastSeg = -1;
          }
          round++;
        }
        await ctx.wait(0.4);
      },
    };
  },
};
