// 배틀로얄: 모두가 원형 경기장에서 가장 가까운 상대를 때린다. 넉백·크리티컬·기절 별,
// 둘이 남으면 최후의 대결 줌인, 마지막 일격은 슬로모션. 끝까지 살아남은 사람이 1등.
import { hex, mix, scale, clamp, ease, TAU, WHITE, INK, GOLD, text, clip, sfx, Actor, reveal } from "./common.js";
import { bake, vgrad, bayer } from "../engine/bg.js";
import { Rng } from "../engine/core.js";

const AX = 240, AY = 172, ARX = 200, ARY = 72;
const WEAPONS = ["fist", "sword", "hammer", "magic", "spear"];

export default {
  id: "battle",
  name: "배틀로얄",
  desc: "치고받는 난투극! 마지막까지 살아남는 사람은?",
  kind: "elim",
  cats: ["win", "penalty", "order", "item"],
  hot: true,
  min: 2,
  max: 40,
  icon(p) {
    p.line(4, 20, 16, 4, hex("#d0d8e8"));
    p.line(5, 20, 17, 4, hex("#8a96aa"));
    p.rect(3, 17, 6, 2, hex("#a86c10"));
    p.line(20, 20, 8, 4, hex("#d0d8e8"));
    p.line(19, 20, 7, 4, hex("#8a96aa"));
    p.rect(15, 17, 6, 2, hex("#a86c10"));
    p.circle(12, 12, 3, hex("#ffe066"));
    p.px(12, 12, hex("#ffffff"));
  },
  create(ctx) {
    const R = ctx.rng;
    const n = ctx.N;
    const fighters = ctx.people.map((per, i) => {
      const a = (i / n) * TAU + R.range(-0.1, 0.1), k = R.range(0.75, 0.95);
      const f = new Actor(per, AX + Math.cos(a) * ARX * k, AY + Math.sin(a) * ARY * k);
      f.hp = 100;
      f.cd = R.range(0.5, 1.5);
      f.weapon = R.pick(WEAPONS);
      f.speed = R.range(32, 44);
      f.state = "walk";
      f.st = 0;
      f.expr = "fight";
      f.alive = true;
      f.hitT = 0;
      f.dizzy = null;
      f.koT = 0;
      return f;
    });
    const shots = [];
    let fightOn = false, power = 1, elapsed = 0, finalDuel = false, crowd = 0;
    const bg = bake((p) => {
      vgrad(p, 0, 0, 480, 110, ["#100a1a", "#1a1028", "#24162e", "#2e1c34"]);
      // 관중석
      const RR = new Rng(5);
      for (let row = 0; row < 6; row++) {
        const y = 28 + row * 12;
        p.rect(0, y + 8, 480, 4, hex(row % 2 ? "#3a2a2a" : "#4a3430"));
        for (let x = 4 + (row % 2) * 5; x < 480; x += 10) {
          const c = hex(["#e8434f", "#3f8cff", "#ffc93c", "#3ccf6e", "#b45cff", "#ff8a2a", "#f2f2f2"][RR.int(0, 6)]);
          p.rect(x, y + 3, 5, 5, scale(c, 0.5));
          p.rect(x + 1, y, 3, 3, hex(["#f0c8a0", "#c89070", "#8a5a3a"][RR.int(0, 2)]));
        }
      }
      p.rect(0, 100, 480, 6, hex("#6a5040"));
      p.rect(0, 100, 480, 1, hex("#a88060"));
      // 경기장 바닥
      vgrad(p, 0, 106, 480, 164, ["#5a4630", "#6a5238", "#5a4630", "#4a3a28"]);
      p.ellipse(AX, AY, ARX + 14, ARY + 12, hex("#3a2c1c"));
      p.ellipse(AX, AY, ARX + 10, ARY + 8, (d, a) => (d > 0.93 ? hex("#c8a060") : hex("#8a6a44")));
      p.shade(AX - ARX, AY - ARY, AX + ARX, AY + ARY, (x, y) => {
        const dx = (x - AX) / (ARX + 6), dy = (y - AY) / (ARY + 4);
        if (dx * dx + dy * dy > 1) return;
        const k = Math.sin(x * 0.7) * Math.sin(y * 1.3);
        return k > 0.85 ? hex("#9a7a50") : k < -0.85 ? hex("#7a5a3a") : undefined;
      });
      text(p, "★ 배틀 아레나 ★", 240, 6, GOLD[3], { size: "b", align: "center", outline: INK });
      // 횃불 기둥
      for (const x of [20, 460]) {
        p.rect(x - 4, 90, 8, 40, hex("#4a4a5a"));
        p.rect(x - 6, 86, 12, 5, hex("#6a6a7a"));
        p.glow(x, 80, 50, hex("#ff8a2a"), 0.4);
      }
    });
    const alive = () => fighters.filter((f) => f.alive);

    const hit = (att, tgt, dmgBase, kind) => {
      if (!tgt.alive) return;
      const last = alive().length === 2;
      let dmg = dmgBase * power * R.range(0.8, 1.2);
      const crit = R.chance(0.12);
      if (crit) dmg *= 2;
      dmg = Math.round(dmg);
      const willKO = tgt.hp - dmg <= 0;
      if (willKO && last && !finalDuel) finalDuel = true;
      if (willKO && last) {
        ctx.slowmo(0.22, 1.4);
        ctx.hitstop(0.35);
        ctx.flash(1);
        ctx.shake(8, 0.6);
        sfx.play("expM", { vol: 0.7 });
      }
      tgt.hp -= dmg;
      tgt.white = 1;
      tgt.shake = 0.15;
      const dir = Math.sign(tgt.x - att.x) || 1;
      tgt.vx += dir * (kind === "hammer" ? 160 : 90) * (crit ? 1.6 : 1);
      tgt.flip = dir > 0;
      if (tgt.z <= 0 && (kind === "hammer" || crit)) tgt.hop(110);
      const hx = tgt.x - dir * 3, hy = tgt.y - 12;
      ctx.fx.add("hitspark", { x: hx, y: hy, size: crit ? 1.5 : 1, palette: kind === "magic" ? ["#140a26", "#6b2cc0", "#c684ff", "#ecc8ff", "#ffffff"] : undefined });
      ctx.pop(tgt.x, tgt.y - 24, crit ? `${dmg}!!` : String(dmg), crit ? "#ffe066" : "#ffffff", { size: crit ? "b" : 9, life: 0.8, rise: 14 });
      if (crit) ctx.pop(tgt.x, tgt.y - 36, "크리티컬!", "#ff8a2a", { size: 7, life: 0.8 });
      sfx.play(kind === "sword" || kind === "spear" ? (R.chance(0.5) ? "sword1" : "sword2") : kind === "magic" ? "laser2" : kind === "hammer" ? "hit3" : R.chance(0.5) ? "punch1" : "punch2", { vol: 0.35 + (crit ? 0.2 : 0) });
      if (alive().length <= 4) {
        ctx.hitstop(crit ? 0.09 : 0.04);
        ctx.shake(crit ? 3 : 1.5, 0.15);
      }
      if (tgt.hp <= 0) ko(tgt, att);
    };

    const ko = (f, by) => {
      f.alive = false;
      f.hp = 0;
      f.state = "ko";
      f.expr = "dead";
      f.pose = "down";
      f.koT = 0;
      f.vx = Math.sign(f.x - by.x) * 140;
      f.hop(180);
      sfx.play("robot", { vol: 0.3, rate: 1.4 });
      f.dizzy = ctx.fx.add("dizzy", { follow: () => [f.x, f.y - f.z - 22] });
      by.expr = "happy";
      setTimeout(() => (by.expr = "fight"), 600);
      crowd = 1;
      if (ctx.decided) return;
      const pos = ctx.out(f.person.id);
      if (pos >= 0) reveal(ctx, pos, f.x, f.y - 30);
    };

    const ai = (f, dt) => {
      if (!f.alive) {
        f.koT += dt;
        f.vx *= Math.exp(-4 * dt);
        f.x += f.vx * dt;
        if (f.koT > 1.6 && !f.gone) {
          f.a = clamp(1 - (f.koT - 1.6) / 0.5);
          if (f.a <= 0) {
            f.gone = true;
            f.dizzy?.stop();
            ctx.fx.add("poof", { x: f.x, y: f.y });
          }
        }
        return;
      }
      // 넉백 감속
      f.vx *= Math.exp(-6 * dt);
      f.vy *= Math.exp(-6 * dt);
      const list = alive().filter((o) => o !== f);
      if (!list.length) {
        f.running = false;
        f.expr = "happy";
        f.pose = Math.sin(f.t * 6) > 0 ? "cheer" : "idle";
        return;
      }
      if (!fightOn) return;
      let tgt = f.target;
      if (!tgt || !tgt.alive || R.chance(dt * 0.3)) {
        tgt = list.reduce((b, o) => (Math.hypot(o.x - f.x, (o.y - f.y) * 2) < Math.hypot(b.x - f.x, (b.y - f.y) * 2) ? o : b), list[0]);
        f.target = tgt;
      }
      const range = f.weapon === "magic" ? 90 : f.weapon === "spear" ? 20 : 14;
      const dx = tgt.x - f.x, dy = tgt.y - f.y, d = Math.hypot(dx, dy * 1.6);
      f.flip = dx < 0;
      f.cd -= dt;
      if (f.state === "windup") {
        f.st += dt;
        if (f.st > 0.2) {
          f.state = "walk";
          f.cd = R.range(0.55, 1.05);
          if (f.weapon === "magic") {
            shots.push({ x: f.x + (f.flip ? -8 : 8), y: f.y - 12, tgt, from: f, sp: 170, t: 0 });
            sfx.play("laser1", { vol: 0.25, rate: 1.3 });
          } else if (Math.hypot(tgt.x - f.x, (tgt.y - f.y) * 1.6) < range + 8) hit(f, tgt, f.weapon === "hammer" ? 17 : f.weapon === "fist" ? 11 : 14, f.weapon);
          else sfx.play("dagger", { vol: 0.15 });
        }
        return;
      }
      if (d > range) {
        f.running = true;
        const sp = f.speed;
        f.x += (dx / d) * sp * dt + f.vx * dt;
        f.y += ((dy * 1.6) / d) * sp * 0.6 * dt + f.vy * dt;
      } else {
        f.running = false;
        f.x += f.vx * dt;
        if (f.cd <= 0) {
          f.state = "windup";
          f.st = 0;
        }
      }
      // 겹침 방지
      for (const o of list) {
        const ex = f.x - o.x, ey = (f.y - o.y) * 1.8, e = Math.hypot(ex, ey);
        if (e < 10 && e > 0.01) {
          f.x += (ex / e) * (10 - e) * 0.5;
          f.y += (ey / e / 1.8) * (10 - e) * 0.5;
        }
      }
      // 경기장 안
      const ex = (f.x - AX) / ARX, ey = (f.y - AY) / ARY, e = Math.hypot(ex, ey);
      if (e > 1) {
        f.x = AX + (ex / e) * ARX;
        f.y = AY + (ey / e) * ARY;
      }
    };

    const weapon = (p, f) => {
      if (!f.alive) return;
      const s = f.flip ? -1 : 1, hx = f.x + s * 7, hy = f.y - f.z - 7;
      const swing = f.state === "windup" ? -1 : clamp(1 - (f.cd < 0 ? 0 : 1), 0, 1);
      const a = f.state === "windup" ? -2.2 : -0.6 + (f.cd > 0.4 ? 0.9 : 0);
      const ca = Math.cos(a), sa = Math.sin(a);
      switch (f.weapon) {
        case "sword":
          p.line(hx, hy, hx + s * ca * 10, hy + sa * 10, hex("#e8f0ff"));
          p.line(hx - s, hy, hx - s + s * ca * 9, hy + sa * 9, hex("#8a96aa"));
          p.rect(hx - 1, hy - 1, 3, 2, hex("#a86c10"));
          break;
        case "spear":
          p.line(hx - s * ca * 6, hy - sa * 6, hx + s * ca * 14, hy + sa * 14, hex("#8a5a30"));
          p.px(hx + s * ca * 15, hy + sa * 15, hex("#e8f0ff"));
          p.px(hx + s * ca * 16, hy + sa * 16, hex("#ffffff"));
          break;
        case "hammer": {
          const ex = hx + s * ca * 9, ey = hy + sa * 9;
          p.line(hx, hy, ex, ey, hex("#8a5a30"));
          p.rect(ex - 3, ey - 3, 6, 5, hex("#7d7d8c"));
          p.rect(ex - 3, ey - 3, 6, 1, hex("#c0c0d0"));
          break;
        }
        case "magic":
          p.line(hx, hy + 3, hx + s * 2, hy - 9, hex("#6a4428"));
          p.circle(hx + s * 2, hy - 10, 2, hex("#c684ff"));
          p.light(hx + s * 2, hy - 10, hex("#9a48ec"), 0.6);
          break;
        default:
          p.rect(hx - 1, hy - 1, 3, 3, hex("#e8343f"));
      }
    };

    return {
      bg,
      update(dt) {
        elapsed += fightOn ? dt : 0;
        power = 1 + Math.max(0, elapsed - 12) * 0.06;
        crowd *= Math.exp(-2 * dt);
        for (const f of fighters) {
          ai(f, dt);
          f.update(dt);
        }
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.t += dt;
          const dx = s.tgt.x - s.x, dy = s.tgt.y - 12 - s.y, d = Math.hypot(dx, dy);
          if (d < 6 || s.t > 1.2 || !s.tgt.alive) {
            if (d < 8 && s.tgt.alive) hit(s.from, s.tgt, 13, "magic");
            shots.splice(i, 1);
            continue;
          }
          s.x += (dx / d) * s.sp * dt;
          s.y += (dy / d) * s.sp * dt;
        }
      },
      draw(p, frame) {
        ctx.fx.drawBack(frame);
        const list = fighters.slice().sort((a, b) => a.y - b.y);
        for (const f of list) {
          f.draw(p, { tag: false });
          weapon(p, f);
        }
        for (const s of shots) {
          p.circle(s.x, s.y, 2.5, hex("#c684ff"));
          p.px(s.x, s.y, WHITE);
          p.glow(s.x, s.y, 10, hex("#9a48ec"), 0.6);
        }
        // 이름 + 체력바
        for (const f of list) {
          if (f.gone || !f.alive) continue;
          const y = f.y - f.z - 26, w = 14, k = clamp(f.hp / 100);
          if (f.hp < 100) {
            p.rect(f.x - w / 2 - 1, y - 1, w + 2, 4, INK);
            p.rect(f.x - w / 2, y, w * k, 2, k > 0.5 ? hex("#3ccf6e") : k > 0.25 ? hex("#ffc93c") : hex("#e8343f"));
          }
          text(p, clip(f.person.name, 40, 7), f.x, f.y + 2, WHITE, { size: 7, align: "center", outline: INK });
        }
      },
      drawUI(u) {
        const al = alive().length;
        text(u, `생존 ${al} / ${n}`, 240, 22, al <= 3 ? hex("#ff8a8a") : WHITE, { size: "b", align: "center", outline: INK });
      },
      async script() {
        ctx.setStatus(ctx.session.cat.id === "penalty" ? "가장 먼저 쓰러지는 사람이 벌칙!" : "마지막 생존자가 승리!");
        await ctx.prompt("싸움 시작!");
        for (const s of ["준비…", "싸워라!"]) {
          ctx.banner(s, "", s === "싸워라!" ? "#ff6a5a" : "#ffffff", { life: 0.7, tone: "bad" });
          sfx.play(s === "싸워라!" ? "whistle" : "tick2", { vol: 0.6 });
          await ctx.wait(0.75);
        }
        fightOn = true;
        sfx.play("cheer_soft", { vol: 0.3 });
        let duelShown = false;
        await ctx.until(() => {
          if (!duelShown && alive().length === 2 && !ctx.decided) {
            duelShown = true;
            const [a, b] = alive();
            ctx.banner("최후의 대결!", `${a.person.name} vs ${b.person.name}`, "#ff8a5a", { life: 1.6, tone: "bad" });
            ctx.tension(2);
            sfx.play("alarm2", { vol: 0.3 });
          }
          if (duelShown && alive().length === 2) {
            const [a, b] = alive();
            ctx.focus((a.x + b.x) / 2, (a.y + b.y) / 2 - 10, 1.8);
          }
          return ctx.decided;
        });
        ctx.tension(0);
        await ctx.wait(1.2);
        ctx.resetCam();
        await ctx.wait(0.6);
      },
    };
  },
};
