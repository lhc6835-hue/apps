// 인형뽑기: 유리장 안에 쌓인 인형(참가자). 집게가 위에서 왔다갔다 하다 내려가 꽉! …스르륵 놓치기도 한다.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, drawPerson, reveal, roundBanner } from "./common.js";
import { bake, vgrad, tiles } from "../engine/bg.js";

const BX = 110, BW = 300, TOP = 40, FLOOR = 208, RAIL = 52, CHUTE = [BX + 34, FLOOR];

export default {
  id: "claw",
  name: "인형뽑기",
  desc: "집게가 집는 인형이 당첨! 근데 자꾸 미끄러진다…",
  kind: "single",
  cats: ["win", "penalty", "item", "order", "team", "pair"],
  hot: true,
  min: 2,
  max: 30,
  icon(p) {
    p.rect(2, 2, 20, 20, hex("#ff5a8a"));
    p.rect(4, 4, 16, 16, hex("#bfe8ff"));
    p.line(12, 4, 12, 10, hex("#5a5a70"));
    p.line(9, 13, 12, 10, hex("#8a8aa0"));
    p.line(15, 13, 12, 10, hex("#8a8aa0"));
    p.circle(8, 18, 2, hex("#ffc93c"));
    p.circle(14, 18, 2, hex("#3ccf6e"));
  },
  create(ctx) {
    const R = ctx.rng;
    const dolls = ctx.people.map((per) => ({ per, x: R.range(BX + 64, BX + BW - 18), y: FLOOR - R.range(0, 30), vy: 0, in: true, flip: R.chance(0.5), held: false, rot: 0 }));
    const claw = { x: BX + BW / 2, y: RAIL, open: 1, tx: BX + BW / 2, ty: RAIL, hold: null };
    let prize = null, hero = null, lights = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 270, ["#1a0a2a", "#2a0e3a", "#3a1248"]);
      tiles(p, 0, 226, 480, 44, "#2a1838", "#24142e", 12);
      // 기계 몸체
      p.rect(BX - 14, TOP - 26, BW + 28, 218 + 34, hex("#ff4a7a"));
      p.rect(BX - 14, TOP - 26, BW + 28, 4, hex("#ffa0c0"));
      p.rect(BX - 10, TOP - 22, BW + 20, 16, hex("#2a0a1a"));
      p.rect(BX - 2, TOP - 2, BW + 4, FLOOR - TOP + 14, hex("#5a1838"));
      p.rect(BX, TOP, BW, FLOOR - TOP + 10, hex("#20183a"));
      // 바닥 (인형 깔린 곳)
      p.rect(BX, FLOOR + 6, BW, 4, hex("#3a2a5a"));
      // 배출구
      p.rect(BX, FLOOR - 26, 56, 36, hex("#140e24"));
      p.rect(BX + 56, FLOOR - 26, 3, 36, hex("#d8f4ff"));
      p.rect(BX, FLOOR - 28, 59, 3, hex("#d8f4ff"));
      p.rect(BX + 8, FLOOR + 26, 40, 18, hex("#140e24"));
      p.rect(BX + 6, FLOOR + 24, 44, 2, hex("#ffa0c0"));
      // 레일
      p.rect(BX, RAIL - 10, BW, 4, hex("#8a8aa8"));
      p.rect(BX, RAIL - 10, BW, 1, hex("#d8d8f0"));
    });
    const settle = (dt) => {
      for (const d of dolls) {
        if (!d.in || d.held) continue;
        d.vy += 500 * dt;
        d.y += d.vy * dt;
        let floor = FLOOR;
        for (const o of dolls) if (o !== d && o.in && !o.held && o.y > d.y - 1 && Math.abs(o.x - d.x) < 12 && o.y - 14 < floor && o.y > d.y) floor = Math.min(floor, o.y - 14);
        if (d.y > floor) {
          if (d.vy > 120) sfx.play("soft", { vol: 0.15, rate: R.range(1.2, 1.6) });
          d.y = floor;
          d.vy = 0;
        }
        d.x = clamp(d.x, BX + 66, BX + BW - 12);
      }
    };

    return {
      bg,
      update(dt) {
        settle(dt);
        claw.x += clamp(claw.tx - claw.x, -dt * (claw.sp ?? 90), dt * (claw.sp ?? 90));
        claw.y += clamp(claw.ty - claw.y, -dt * (claw.vsp ?? 70), dt * (claw.vsp ?? 70));
        if (claw.hold) {
          claw.hold.x = claw.x + Math.sin(ctx.t * 9) * claw.sway;
          claw.hold.y = claw.y + 24;
          claw.hold.rot = Math.sin(ctx.t * 9) * claw.sway * 0.1;
        }
        if (prize) {
          prize.vy += 600 * dt;
          prize.y += prize.vy * dt;
          if (prize.y > FLOOR + 36) {
            prize.y = FLOOR + 36;
            if (prize.vy > 0) prize.done = true;
            prize.vy = 0;
          }
        }
        lights += dt;
        hero?.update(dt);
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        // 인형 (앉은 자세)
        const list = dolls.filter((d) => d.in).sort((a, b) => a.y - b.y);
        for (const d of list) {
          drawPerson(p, d.per, d.x, d.y, { pose: d.held ? "idle" : "sit", expr: d.held ? "shock" : "normal", flip: d.flip });
        }
        // 집게 줄
        p.line(claw.x, RAIL - 6, claw.x, claw.y, hex("#c8c8d8"));
        p.rect(claw.x - 8, RAIL - 12, 16, 8, hex("#6a6a88"));
        p.rect(claw.x - 8, RAIL - 12, 16, 2, hex("#a8a8c8"));
        // 집게 머리
        const cy = claw.y, o = claw.open;
        p.rect(claw.x - 6, cy, 12, 6, hex("#a8a8c0"));
        p.rect(claw.x - 6, cy, 12, 2, hex("#e8e8f8"));
        for (const s of [-1, 1]) {
          const ax = claw.x + s * 5, ay = cy + 6, bx = claw.x + s * (8 + o * 8), by = cy + 16, cx2 = claw.x + s * (3 + o * 6), cy2 = cy + 26;
          p.line(ax, ay, bx, by, hex("#c8c8d8"));
          p.line(ax + s, ay, bx + s, by, hex("#8a8aa0"));
          p.line(bx, by, cx2, cy2, hex("#c8c8d8"));
          p.line(bx + s, by, cx2 + s, cy2, hex("#8a8aa0"));
        }
        // 유리 반사
        p.line(BX + 80, TOP, BX + 40, FLOOR, WHITE, 0.08);
        p.line(BX + 90, TOP, BX + 50, FLOOR, WHITE, 0.05);
        if (prize) drawPerson(p, prize.per, prize.x, prize.y, { pose: "sit", expr: "shock" });
        if (hero) hero.draw(p, { tagSize: 11, tagMax: 100 });
      },
      drawUI(u) {
        // 위 전광판
        const on = Math.floor(lights * 4) % 2;
        text(u, "PPOPGI CATCHER", 240, 18, on ? GOLD[3] : hex("#ff8ab0"), { size: "b", align: "center" });
        for (let i = 0; i < 16; i++) u.px(BX - 10 + i * 21, TOP - 25, (i + Math.floor(lights * 6)) % 3 === 0 ? GOLD[3] : hex("#7a2040"));
        text(u, `남은 인형 ${dolls.filter((d) => d.in).length}`, 430, 60, WHITE, { size: 9, align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus("집게가 꺼내 온 인형이 뽑혀요");
        let round = 0, tries = 0;
        while (!ctx.decided) {
          await ctx.prompt(round === 0 ? "코인 넣기!" : "한 판 더!");
          sfx.play("coin", { vol: 0.5 });
          sfx.play("inter1", { vol: 0.35, delay: 0.15 });
          const fast = round >= (ctx.session.full ? 1 : 3) && dolls.filter((d) => d.in).length > 4;
          const pool = dolls.filter((d) => d.in);
          const target = pool[R.int(0, pool.length - 1)];
          // 좌우로 왔다갔다 (조준)
          claw.sp = fast ? 240 : 150;
          const sweeps = fast ? 1 : 3;
          for (let k = 0; k < sweeps; k++) {
            claw.tx = R.range(BX + 70, BX + BW - 16);
            const mv = sfx.play("mech", { vol: 0.2, loop: true, rate: 1.2 });
            await ctx.until(() => Math.abs(claw.x - claw.tx) < 1);
            mv.stop();
            await ctx.wait(0.12);
          }
          claw.sp = fast ? 160 : 90;
          claw.tx = target.x;
          const mv = sfx.play("mech", { vol: 0.2, loop: true, rate: 1.1 });
          await ctx.until(() => Math.abs(claw.x - claw.tx) < 1);
          mv.stop();
          sfx.play("tick2", { vol: 0.5 });
          await ctx.wait(fast ? 0.15 : 0.4);
          // 하강
          ctx.tension(1);
          claw.vsp = fast ? 140 : 90;
          claw.ty = target.y - 26;
          const dn = sfx.play("mech2", { vol: 0.25, loop: true, rate: 0.8 });
          await ctx.until(() => Math.abs(claw.y - claw.ty) < 1);
          dn.stop();
          // 집기
          for (let k = 0; k < 8; k++) {
            claw.open = 1 - (k + 1) / 8;
            await ctx.wait(0.03);
          }
          sfx.play("hit1", { vol: 0.4 });
          ctx.shake(1, 0.15);
          target.held = true;
          claw.hold = target;
          claw.sway = 1;
          await ctx.wait(fast ? 0.15 : 0.35);
          // 상승
          claw.ty = RAIL;
          claw.vsp = fast ? 120 : 70;
          const up = sfx.play("mech2", { vol: 0.25, loop: true, rate: 1 });
          // 놓치기 (첫 판엔 자주)
          const slip = !fast && !(ctx.session.full && round > 0) && (tries === 0 ? R.chance(0.6) : R.chance(0.25));
          if (slip) {
            await ctx.until(() => claw.y < target.y - 26 - 40 || claw.y <= RAIL + 1);
            claw.sway = 4;
            sfx.play("err2", { vol: 0.3 });
            await ctx.wait(0.4);
            claw.open = 0.6;
            claw.hold = null;
            target.held = false;
            target.vy = -40;
            target.x += R.range(-10, 10);
            sfx.play("fall1", { vol: 0.4 });
            ctx.pop(target.x, target.y - 30, "앗!", "#ff8a9a", { size: "b", scale: 2 });
            ctx.shake(2, 0.2);
            await ctx.until(() => claw.y <= RAIL + 1);
            up.stop();
            claw.open = 1;
            ctx.tension(0);
            await ctx.banner("아깝다!", "한 번 더 해요", "#ff8a9a", { tone: "bad", life: 1, wait: 0.8 });
            tries++;
            continue;
          }
          await ctx.until(() => claw.y <= RAIL + 1);
          up.stop();
          // 배출구로
          ctx.tension(2);
          claw.sp = fast ? 160 : 70;
          claw.sway = 2;
          claw.tx = CHUTE[0];
          const mv2 = sfx.play("mech", { vol: 0.2, loop: true, rate: 1 });
          await ctx.until(() => Math.abs(claw.x - claw.tx) < 1);
          mv2.stop();
          await ctx.wait(fast ? 0.1 : 0.4);
          ctx.tension(0);
          // 툭
          claw.open = 1;
          claw.hold = null;
          target.in = false;
          target.held = false;
          prize = { per: target.per, x: target.x, y: target.y, vy: 0 };
          sfx.play("fall3", { vol: 0.45, rate: 1.2 });
          await ctx.until(() => prize.done);
          sfx.play("land", { vol: 0.5 });
          ctx.shake(3, 0.25);
          const pos = ctx.chosen(target.per.id), tone = ctx.toneFor(pos);
          hero = new Actor(target.per, CHUTE[0], 252);
          hero.scale = 2;
          hero.expr = tone === "bad" ? "shock" : "happy";
          hero.pose = tone === "bad" ? "idle" : "cheer";
          hero.hop(260);
          prize = null;
          ctx.focus(CHUTE[0] + 40, 200, fast ? 1.3 : 1.7);
          ctx.flash(0.6);
          await reveal(ctx, pos, CHUTE[0], 200);
          await ctx.wait(fast ? 0.6 : 1.3);
          ctx.resetCam();
          hero = null;
          tries = 0;
          if (!ctx.decided) await roundBanner(ctx, target.per, pos);
          round++;
        }
        await ctx.wait(0.3);
      },
    };
  },
};
