// 공 떨어뜨리기 (마블 레이스): 각자의 공이 핀밭·회전 날개·지그재그 경사로·범퍼를 지나
// 결승 구멍에 떨어진 순서대로 순위가 정해진다. 카메라가 선두를 따라가고 미니맵으로 전체를 본다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, reveal } from "./common.js";
import { bake, vgrad, bayer, panel } from "../engine/bg.js";

const L = 100, Rt = 380, BR = 5, G = 540;
const GOAL = 1330, HT = 1400;

function buildTrack(R) {
  const segs = [], pegs = [], bumps = [], spins = [];
  const seg = (x1, y1, x2, y2) => segs.push([x1, y1, x2, y2]);
  seg(L, -40, L, GOAL + 40);
  seg(Rt, -40, Rt, GOAL + 40);
  // 핀밭
  for (let row = 0, y = 104; y < 420; row++, y += 22)
    for (let x = L + 17 + (row % 2 ? 12 : 0); x <= Rt - 17; x += 24) if (R.chance(0.92)) pegs.push([x + R.range(-1.5, 1.5), y, 2.5]);
  // 깔때기 → 회전 날개 방
  seg(L, 440, 214, 492);
  seg(Rt, 440, 266, 492);
  spins.push({ cx: 190, cy: 570, len: 46, a: R.range(0, TAU), w: 2.6 * R.sign() });
  spins.push({ cx: 296, cy: 600, len: 46, a: R.range(0, TAU), w: 2.2 * R.sign() });
  spins.push({ cx: 240, cy: 650, len: 30, a: R.range(0, TAU), w: 3.4 * R.sign() });
  for (const [x, y] of [[130, 530], [350, 540], [125, 625], [355, 655]]) pegs.push([x, y, 4]);
  // 지그재그 경사로
  const zz = [[L, 696, Rt - 50, 756], [Rt, 790, L + 50, 850], [L, 884, Rt - 50, 944], [Rt, 978, L + 50, 1038]];
  for (const [x1, y1, x2, y2] of zz) {
    seg(x1, y1, x2, y2);
    // 경사로 위 작은 둔덕 (구르는 힘으로 넘어갈 수 있는 높이)
    const k = R.range(0.3, 0.7), len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const nx = uy, ny = -ux; // 경사로 위쪽 법선
    const at = (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
    const [ax, ay] = at(k - 8 / len), [cx, cy] = at(k), [bx, by] = at(k + 8 / len);
    const h = 3.5, sgn = ny < 0 ? 1 : -1;
    seg(ax, ay, cx + nx * h * sgn, cy + ny * h * sgn);
    seg(cx + nx * h * sgn, cy + ny * h * sgn, bx, by);
  }
  // 범퍼
  for (const [x, y] of [[170, 1080], [310, 1080], [240, 1130], [140, 1170], [340, 1170], [205, 1205], [275, 1205]]) bumps.push([x + R.range(-6, 6), y, 9, 0]);
  // 결승 깔때기
  seg(L, 1240, 233, 1306);
  seg(Rt, 1240, 247, 1306);
  return { segs, pegs, bumps, spins };
}

export default {
  id: "marble",
  name: "공 떨어뜨리기",
  desc: "핀밭과 경사로를 굴러 떨어진 순서대로! 마블 레이스",
  kind: "sequence",
  cats: ["win", "penalty", "order", "seat", "team", "pair", "item"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.rect(2, 1, 20, 22, hex("#1a1830"));
    for (let y = 4; y < 16; y += 4) for (let x = 5 + ((y / 4) % 2) * 2; x < 20; x += 4) p.px(x, y, hex("#a8a8c8"));
    p.line(3, 16, 11, 20, hex("#c8c8e8"));
    p.line(21, 16, 13, 20, hex("#c8c8e8"));
    for (const [x, y, c] of [[8, 6, "#ff4a5a"], [15, 9, "#3f8cff"], [11, 13, "#ffc93c"], [12, 21, "#3ccf6e"]]) {
      p.circle(x, y, 2, hex(c));
      p.px(x - 1, y - 1, hex("#ffffff"));
    }
  },
  create(ctx) {
    const R = ctx.rng, T = buildTrack(R);
    const balls = ctx.people.map((per, i) => ({
      per, x: 0, y: 0, vx: 0, vy: 0, w: 0, ang: R.range(0, TAU), touch: false, done: false, still: 0, init: [...per.name][0] ?? "?", c: hex(per.color), lit: mix(hex(per.color), WHITE, 0.5), dk: scale(hex(per.color), 0.55),
    }));
    // 출발 위치 섞기
    const order = balls.map((_, i) => i).sort(() => R.next() - 0.5);
    const cols = Math.min(order.length, 20);
    order.forEach((bi, k) => {
      const b = balls[bi], c = k % cols, row = Math.floor(k / cols);
      b.x = L + 10 + (c + 0.5) * ((Rt - L - 20) / cols) + R.range(-1, 1);
      b.y = 58 - row * 12;
    });
    let gate = true, viewY = 0, focusY = 0, count = -1, finished = [], photoCool = 0, bumpFlash = new Map();
    const view = { x: 0, y: 0 };
    const tall = bake((p) => {
      // 구간별 배경
      const bands = [[0, 440, ["#0e0c22", "#141030", "#1a1440"]], [440, 680, ["#1a1036", "#22123e", "#2a1446"]], [680, 1040, ["#0c1a2e", "#10223a", "#142a46"]], [1040, 1240, ["#2a0c22", "#34102a", "#3e1432"]], [1240, HT, ["#1a1808", "#2a2410", "#3a3214"]]];
      for (const [y0, y1, ramp] of bands) vgrad(p, 0, y0, 480, y1 - y0, ramp);
      // 바깥 영역
      for (let y = 0; y < HT; y++) {
        for (let x = 0; x < L - 2; x++) p.px(x, y, (x + y) % 16 === 0 ? hex("#0a0816") : hex("#06050e"));
        for (let x = Rt + 3; x < 480; x++) p.px(x, y, (x - y + 2000) % 16 === 0 ? hex("#0a0816") : hex("#06050e"));
      }
      // 구간 이름
      const lab = [[86, "핀밭"], [520, "회전 날개"], [690, "지그재그"], [1050, "범퍼 지옥"], [1252, "결승"]];
      for (const [y, s] of lab) text(p, s, L + 6, y, hex("#4a4a7a"), { size: 9 });
      // 벽·경사로
      for (const [x1, y1, x2, y2] of T.segs) {
        p.beam(x1, y1, x2, y2, 4, hex("#8a8ab8"));
        p.line(x1, y1 - 2, x2, y2 - 2, hex("#c8c8f0"));
        p.line(x1, y1 + 2, x2, y2 + 2, hex("#3a3a5a"));
      }
      for (const [x, y, r] of T.pegs) {
        p.circle(x, y, r + 1, hex("#2a2a48"));
        p.circle(x, y, r, hex("#b8b8e0"));
        p.px(x - 1, y - 1, WHITE);
      }
      // 결승선
      for (let x = 200; x < 280; x += 4) {
        p.rect(x, GOAL, 2, 2, hex("#ffffff"));
        p.rect(x + 2, GOAL + 2, 2, 2, hex("#ffffff"));
      }
      text(p, "GOAL", 240, GOAL + 10, GOLD[3], { size: "b", align: "center", outline: INK });
      p.glow(240, GOAL, 60, GOLD[2], 0.3);
    }, 480, HT);

    // 접촉 처리: 구슬(속이 찬 구, I = 2/5·m·r²)의 반발 + 마찰 + 회전.
    // n: 면에서 공 쪽으로 향하는 법선, (svx, svy): 면의 속도(회전 날개 등)
    const MU = 0.45;
    const contact = (b, nx, ny, svx, svy, e) => {
      const rvx = b.vx - svx, rvy = b.vy - svy, vn = rvx * nx + rvy * ny;
      if (vn >= 0) return;
      // 살살 닿는 접촉은 튀지 않게 (굴러가는 중 떨림 방지)
      const ee = vn > -40 ? 0 : e;
      const jn = -(1 + ee) * vn;
      b.vx += jn * nx;
      b.vy += jn * ny;
      // 접점 미끄러짐 = 접선 속도 - ω·r  (t = (-ny, nx))
      const tx = -ny, ty = nx;
      const slip = (b.vx - svx) * tx + (b.vy - svy) * ty - b.w * BR;
      let jt = slip / 3.5;
      const lim = MU * jn;
      if (jt > lim) jt = lim;
      if (jt < -lim) jt = -lim;
      b.vx -= jt * tx;
      b.vy -= jt * ty;
      b.w += (2.5 * jt) / BR;
      b.touch = true;
    };
    const collideSeg = (b, x1, y1, x2, y2, e = 0.3, vx0 = 0, vy0 = 0) => {
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
      const u = clamp(((b.x - x1) * dx + (b.y - y1) * dy) / L2);
      const px = x1 + dx * u, py = y1 + dy * u, ex = b.x - px, ey = b.y - py, d = Math.hypot(ex, ey), m = BR + 2;
      if (d >= m || d < 1e-6) return false;
      const nx = ex / d, ny = ey / d;
      b.x = px + nx * m;
      b.y = py + ny * m;
      contact(b, nx, ny, vx0, vy0, e);
      return true;
    };
    const collideCircle = (b, x, y, r, e) => {
      const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy), m = BR + r;
      if (d >= m || d < 1e-6) return false;
      const nx = dx / d, ny = dy / d;
      b.x = x + nx * m;
      b.y = y + ny * m;
      const vn = b.vx * nx + b.vy * ny;
      contact(b, nx, ny, 0, 0, e);
      return vn < 0;
    };

    const step = (dt) => {
      for (const s of T.spins) s.a += s.w * dt;
      for (const b of balls) {
        if (b.done) continue;
        b.vy += G * dt;
        // 공기 저항 + 바닥에 닿아 있을 때 약한 구름 저항
        const drag = Math.exp(-(b.touch ? 0.12 : 0.04) * dt);
        b.vx *= drag;
        b.vy *= drag;
        b.w *= Math.exp(-(b.touch ? 0.1 : 0.02) * dt);
        b.touch = false;
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 560) (b.vx *= 560 / sp), (b.vy *= 560 / sp);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.ang += b.w * dt;
        if (gate && b.y > 66) {
          b.y = 66;
          b.vy = Math.min(0, b.vy) * -0.2;
        }
        for (const s of T.segs) collideSeg(b, ...s);
        for (const [x, y, r] of T.pegs) if (Math.abs(b.y - y) < 12 && collideCircle(b, x, y, r, 0.5) && Math.abs(b.vy) > 60 && R.chance(0.08)) sfx.play("tick3", { vol: 0.08, rate: 1.6 });
        for (const bm of T.bumps)
          if (Math.abs(b.y - bm[1]) < 18 && collideCircle(b, bm[0], bm[1], bm[2], 1.1)) {
            if (!bm[3] || bm[3] < ctx.t - 0.15) sfx.play("inter4", { vol: 0.2, rate: 1.2 + R.range(0, 0.4) });
            bm[3] = ctx.t;
          }
        for (const s of T.spins) {
          if (Math.abs(b.y - s.cy) > s.len + 10) continue;
          const ca = Math.cos(s.a), sa = Math.sin(s.a);
          const x1 = s.cx - ca * s.len, y1 = s.cy - sa * s.len, x2 = s.cx + ca * s.len, y2 = s.cy + sa * s.len;
          // 접점 속도 (회전)
          const rx = b.x - s.cx, ry = b.y - s.cy;
          collideSeg(b, x1, y1, x2, y2, 0.4, -s.w * ry, s.w * rx);
        }
        if (b.y > GOAL && b.x > 200 && b.x < 280) {
          b.done = true;
          finished.push(b);
          onFinish(b);
        }
      }
      // 공끼리
      for (let i = 0; i < balls.length; i++) {
        const A = balls[i];
        if (A.done) continue;
        for (let j = i + 1; j < balls.length; j++) {
          const B = balls[j];
          if (B.done) continue;
          const dx = B.x - A.x, dy = B.y - A.y;
          if (Math.abs(dx) > 10 || Math.abs(dy) > 10) continue;
          const d = Math.hypot(dx, dy);
          if (d < BR * 2 && d > 1e-6) {
            const nx = dx / d, ny = dy / d, o = (BR * 2 - d) / 2;
            A.x -= nx * o; A.y -= ny * o; B.x += nx * o; B.y += ny * o;
            const vn = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
            if (vn < 0) {
              const ee = vn > -40 ? 0 : 0.85;
              const k = (-vn * (1 + ee)) / 2;
              A.vx -= nx * k; A.vy -= ny * k; B.vx += nx * k; B.vy += ny * k;
              // 접점 미끄러짐 (서로의 회전 포함)
              const tx = -ny, ty = nx;
              const slip = (B.vx - A.vx) * tx + (B.vy - A.vy) * ty + (A.w + B.w) * BR;
              let jt = slip / 7;
              const lim = 0.15 * k;
              jt = Math.max(-lim, Math.min(lim, jt));
              A.vx += jt * tx; A.vy += jt * ty; B.vx -= jt * tx; B.vy -= jt * ty;
              A.w -= (2.5 * jt) / BR; B.w -= (2.5 * jt) / BR;
              A.touch = B.touch = true;
            }
          }
        }
      }
    };

    const onFinish = (b) => {
      if (ctx.decided) return;
      const pos = ctx.good(b.per.id);
      if (pos < 0) return;
      const big = ctx.isResult(pos) && !ctx.session.full;
      reveal(ctx, pos, 240, GOAL - 24);
      if (big || pos === 0) {
        ctx.hitstop(0.15);
        ctx.shake(3, 0.3);
      }
      ctx.fx.add("hitspark", { x: 240, y: GOAL - 2, size: 1.2, palette: [hex(b.per.color), WHITE, WHITE] });
    };

    const alive = () => balls.filter((b) => !b.done);

    return {
      view,
      get bg() {
        const y = Math.round(view.y);
        return tall.subarray(y * 480, (y + 270) * 480);
      },
      update(dt) {
        const n = Math.max(2, Math.ceil(dt * 480));
        for (let i = 0; i < n; i++) step(dt / n);
        // 멈춘 공 툭 치기
        for (const b of balls) {
          if (b.done || gate) continue;
          if (Math.hypot(b.vx, b.vy) < 6) b.still += dt;
          else b.still = 0;
          if (b.still > 2.5) {
            // 기계를 톡 친 것처럼 살짝만
            b.vx += R.range(-40, 40);
            b.vy -= R.range(30, 60);
            b.still = 0;
          }
        }
        // 카메라
        const al = alive();
        if (al.length) {
          const s = ctx.session;
          const chaseLast = s.cat.id === "penalty" || (s.full && al.length <= 3) || (!s.full && s.cat.id !== "penalty" && ctx.need === 0);
          const ys = al.map((b) => b.y);
          focusY = chaseLast ? Math.min(...ys) : Math.max(...ys);
          if (gate) focusY = 60;
        }
        const target = clamp(focusY - 120, 0, HT - 270);
        view.y += (target - view.y) * Math.min(1, dt * 3.2);
        view.y = clamp(view.y, 0, HT - 270);
        // 사진 판정
        photoCool -= dt;
        if (photoCool <= 0 && al.length >= 2) {
          const near = al.filter((b) => b.y > GOAL - 50 && b.x > 190 && b.x < 290).sort((a, b) => b.y - a.y);
          if (near.length >= 2 && near[0].y - near[1].y < 18) {
            ctx.slowmo(0.3, 0.7);
            photoCool = 2.5;
            sfx.play("pauseIn", { vol: 0.4 });
          }
        }
      },
      draw(p) {
        // 범퍼
        for (const [x, y, r, hitT] of T.bumps) {
          const hot = hitT && ctx.t - hitT < 0.12;
          p.circle(x, y, r + 1, hex("#3a0a1a"));
          p.circle(x, y, hot ? r + 1 : r, (d) => (d < 0.4 ? hex(hot ? "#ffffff" : "#ff9ab0") : d < 0.8 ? hex("#ff4a7a") : hex("#a01840")));
          p.glow(x, y, r * 2.4, hex("#ff4a7a"), hot ? 0.6 : 0.15);
        }
        // 회전 날개
        for (const s of T.spins) {
          const ca = Math.cos(s.a), sa = Math.sin(s.a);
          p.beam(s.cx - ca * s.len, s.cy - sa * s.len, s.cx + ca * s.len, s.cy + sa * s.len, 5, hex("#ffc93c"));
          p.line(s.cx - ca * s.len, s.cy - sa * s.len - 1, s.cx + ca * s.len, s.cy + sa * s.len - 1, hex("#fff0a0"));
          p.circle(s.cx, s.cy, 4, hex("#a86c10"));
          p.px(s.cx, s.cy, WHITE);
        }
        // 출발 문
        if (gate) {
          p.rect(L, 70, Rt - L, 4, hex("#e8343f"));
          for (let x = L; x < Rt; x += 8) p.rect(x, 70, 4, 4, hex("#ffffff"));
        }
        // 공
        const al = alive();
        const lead = al.slice().sort((a, b) => b.y - a.y).slice(0, 3);
        for (const b of balls) {
          if (b.done) continue;
          p.circle(b.x, b.y, BR + 0.5, b.dk);
          p.circle(b.x, b.y, BR - 0.5, (d, a) => (d > 0.55 && Math.sin(a) > 0.2 ? b.dk : b.c));
          // 구슬 속 무늬 (회전 표시)
          for (const o of [0, Math.PI]) {
            const mx = b.x + Math.cos(b.ang + o) * 3.2, my = b.y + Math.sin(b.ang + o) * 3.2;
            p.px(mx, my, b.lit);
          }
          p.px(b.x - 2, b.y - 3, b.lit);
          p.px(b.x - 3, b.y - 2, b.lit);
          p.px(b.x - 2, b.y - 2, WHITE);
          text(p, b.init, b.x + 0.5, b.y - 4, WHITE, { size: 7, align: "center", outline: b.dk });
        }
        for (const b of lead) text(p, clip(b.per.name, 60, 7), b.x + 8, b.y - 12, WHITE, { size: 7, outline: INK });
      },
      drawUI(u) {
        // 미니맵
        panel(u, 4, 30, 84, 236, { bg: "#100e20" });
        text(u, "코스", 46, 34, hex("#a8a8d8"), { size: 9, align: "center" });
        const my0 = 50, mh = 206, mx = 46;
        u.rect(mx - 1, my0, 3, mh, hex("#2a2a48"));
        const vy0 = my0 + (view.y / HT) * mh, vh = (270 / HT) * mh;
        u.rect(mx - 9, vy0, 19, 1, hex("#8a8ab8"));
        u.rect(mx - 9, vy0 + vh, 19, 1, hex("#8a8ab8"));
        u.rect(mx - 9, vy0, 1, vh, hex("#8a8ab8"));
        u.rect(mx + 9, vy0, 1, vh, hex("#8a8ab8"));
        u.rect(mx - 10, my0 + (GOAL / HT) * mh, 21, 1, GOLD[3]);
        for (const b of balls) if (!b.done) u.rect(mx - 6 + ((b.x - L) / (Rt - L)) * 12, my0 + (clamp(b.y, 0, HT) / HT) * mh - 1, 2, 2, b.c);
        // 순위판
        panel(u, 392, 30, 84, 236, { bg: "#100e20" });
        text(u, "도착 순서", 434, 34, GOLD[3], { size: 9, align: "center" });
        const show = finished.slice(-16);
        const off = finished.length - show.length;
        show.forEach((b, i) => {
          const y = 50 + i * 13;
          const pos = ctx.session.pos.get(b.per.id);
          u.rect(397, y + 2, 6, 6, b.c);
          text(u, `${off + i + 1}`, 412, y, GOLD[3], { size: 7, align: "center" });
          text(u, clip(b.per.name, 52, 7), 420, y, pos !== undefined && ctx.isResult(pos) && !ctx.session.full ? hex(ctx.session.cat.id === "penalty" ? "#ff8a9a" : "#ffe066") : WHITE, { size: 7 });
        });
        text(u, `남은 공 ${alive().length}`, 434, 254, hex("#a8a8d8"), { size: 7, align: "center" });
        if (count > 0) text(u, String(count), 240, 100, GOLD[3], { size: "b", scale: 5, align: "center", outline: INK, thick: true });
        else if (count === 0) text(u, "GO!", 240, 100, hex("#7af08a"), { size: "b", scale: 5, align: "center", outline: INK, thick: true });
      },
      async script() {
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "마지막으로 떨어지는 공이 벌칙!" : "먼저 떨어지는 공이 이겨요");
        await ctx.prompt("출발!");
        for (let k = 3; k >= 1; k--) {
          count = k;
          sfx.play("tick2", { vol: 0.6, rate: 0.8 });
          await ctx.wait(0.6);
        }
        count = 0;
        gate = false;
        sfx.play("whistle", { vol: 0.6 });
        ctx.shake(2, 0.2);
        await ctx.wait(0.6);
        count = -1;
        await ctx.until(() => ctx.decided);
        await ctx.wait(1.6);
      },
    };
  },
};
