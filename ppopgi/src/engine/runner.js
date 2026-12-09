// 게임 진행자: 뽑기 방식(게임) 하나를 돌리면서 시간(슬로모·히트스톱·빨리감기), 대기, 버튼 입력,
// 판정, 떠오르는 글자, 긴장감(심장박동·비네트), 그리고 카테고리별 피날레를 맡는다.

import { Rng, hex, mix, clamp, ease, TAU, WHITE } from "./core.js";
import { Session, slotLabel, groupResult, TEAM_COLORS, teamName, applySlot } from "./session.js";
import { FxLayer } from "./fxlayer.js";
import { sfx } from "./audio.js";
import { text, clip, textWidth } from "./text.js";
import { drawPerson, shadow } from "./people.js";
import { W, H } from "./screen.js";
import { panel } from "./bg.js";

export function cryptoSeed() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] || 1;
}

const GOLD = ["#5a3a08", "#a86c10", "#f0b424", "#ffe066", "#fff6c4"].map(hex);
const RED = ["#3a0810", "#8a1424", "#e8343f", "#ff8a8a", "#ffe0e0"].map(hex);
const INK = hex("#0b0a14");

export class Runner {
  constructor(app, game, setup) {
    this.app = app;
    this.screen = app.screen;
    this.gameDef = game;
    this.people = setup.people;
    this.session = new Session(setup.people, setup.cat, setup.opts);
    this.rng = new Rng(cryptoSeed());
    this.fx = new FxLayer();
    this.ufx = new FxLayer();
    this.pops = [];
    this.waits = [];
    this.banners = [];
    this.t = 0;
    this.slow = 1;
    this.slowT = 0;
    this.stop = 0;
    this.speed = 1;
    this.tensionLv = 0;
    this.beatT = 0;
    this.aborted = false;
    this.state = "play";
    this.ft = 0;
    this.prompting = null;
    this.ctx = this.makeCtx();
    this.screen.resetCam(true);
    this.screen.setDim(0);
    this.screen.setVignette(0);
    this.game = game.create(this.ctx);
    this.session.listeners.push((id, how, pos) => app.onRanked?.(this, id, how, pos));
    this.start();
  }

  async start() {
    try {
      await this.game.script();
      if (this.aborted) return;
      await this.finale();
    } catch (e) {
      if (e !== ABORT) console.error(e);
    }
  }

  abort() {
    this.aborted = true;
    this.tension(0);
    for (const w of this.waits) w.reject(ABORT);
    this.waits.length = 0;
    this.app.hidePrompt();
    this.game.dispose?.();
    sfx.stopLoops();
    this.screen.world.ox = this.screen.world.oy = 0;
    this.screen.setDim(0);
    this.screen.setVignette(0);
    this.screen.resetCam(true);
  }

  makeCtx() {
    const R = this;
    const s = this.session;
    return {
      runner: R,
      people: R.people,
      session: s,
      rng: R.rng,
      fx: R.fx,
      sfx,
      screen: R.screen,
      W,
      H,
      cat: s.cat,
      get K() { return s.K; },
      get N() { return s.N; },
      opts: s.opts,
      get t() { return R.t; },
      get decided() { return s.decided; },
      get remaining() { return s.remaining; },
      get need() { return s.need; },
      get speed() { return R.speed; },
      get aborted() { return R.aborted; },
      ranked: (id) => s.ranked(id),
      wait: (sec) => R.wait(sec),
      until: (fn) => R.until(fn),
      prompt: (label, o) => R.prompt(label, o),
      good: (id) => R.mark(id, s.good(id)),
      out: (id) => R.mark(id, s.out(id)),
      place: (id, i) => R.mark(id, s.place(id, i)),
      chosen: (id) => R.mark(id, s.chosen(id)),
      passed: (id) => R.mark(id, s.passed(id)),
      slot: (id, slot) => R.mark(id, applySlot(s, id, slot)),
      isResult: (pos) => s.isResult(pos),
      labelFor: (pos) => R.labelFor(pos),
      toneFor: (pos) => R.toneFor(pos),
      pop: (x, y, str, col, o) => R.pop(x, y, str, col, o),
      banner: (str, sub, col, o) => R.banner(str, sub, col, o),
      slowmo: (k, dur) => R.slowmo(k, dur),
      hitstop: (sec) => (R.stop = Math.max(R.stop, sec)),
      shake: (a, t) => R.screen.shake(a, t),
      flash: (a, c) => R.screen.flash(a, c),
      focus: (x, y, z, snap) => R.screen.focus(x, y, z, snap),
      resetCam: (snap) => R.screen.resetCam(snap),
      tension: (lv) => R.tension(lv),
      setStatus: (str) => R.app.setStatus(str),
    };
  }

  // ---- 시간
  wait(sec) {
    if (this.aborted) return Promise.reject(ABORT);
    return new Promise((res, rej) => this.waits.push({ at: this.t + sec, res, reject: rej }));
  }
  until(fn) {
    if (this.aborted) return Promise.reject(ABORT);
    return new Promise((res, rej) => this.waits.push({ fn, res, reject: rej }));
  }
  slowmo(k, dur) {
    this.slow = k;
    this.slowT = dur;
  }
  prompt(label, o = {}) {
    if (this.aborted) return Promise.reject(ABORT);
    return new Promise((res, rej) => {
      const done = () => {
        this.prompting = null;
        this.app.hidePrompt();
        sfx.play("select", { vol: 0.5 });
        res();
      };
      this.prompting = { done, auto: o.auto ?? (this.app.auto ? 0.6 : Infinity), t: 0 };
      this.waits.push({ fn: () => false, res: () => {}, reject: (e) => (this.app.hidePrompt(), rej(e)), prompt: true });
      this.app.showPrompt(label, done);
    });
  }

  // ---- 판정
  mark(id, pos) {
    if (pos < 0) return pos;
    this.app.updateTicker?.(this);
    return pos;
  }
  labelFor(pos) {
    const s = this.session, c = s.cat.id;
    if (s.full) return slotLabel(s, pos);
    if (c === "penalty") return s.isResult(pos) ? "벌칙!" : "통과";
    if (c === "item") return s.isResult(pos) ? "선택!" : "탈락";
    return s.isResult(pos) ? "당첨!" : "탈락";
  }
  toneFor(pos) {
    const s = this.session;
    if (s.full) return pos === 0 ? "good" : "neutral";
    if (s.cat.id === "penalty") return s.isResult(pos) ? "bad" : "safe";
    return s.isResult(pos) ? "good" : "out";
  }

  // ---- 연출
  pop(x, y, str, col = "#ffffff", o = {}) {
    this.pops.push({ x, y, str, col: hex(col), t: 0, life: o.life ?? 1.2, size: o.size ?? 9, scale: o.scale ?? 1, rise: o.rise ?? 18, ui: !!o.ui });
  }
  banner(str, sub = "", col = "#ffe066", o = {}) {
    this.banners.push({ str, sub, col: hex(col), t: 0, life: o.life ?? 1.4, tone: o.tone ?? "good" });
    return this.wait(o.wait ?? 0);
  }
  tension(lv) {
    this.tensionLv = lv;
    this.screen.setVignette(lv === 0 ? 0 : lv === 1 ? 0.35 : 0.6, lv >= 2 ? "40,0,10" : "0,0,0");
  }

  // ---- 루프
  update(rdt) {
    if (this.prompting && this.prompting.auto !== Infinity) {
      this.prompting.t += rdt;
      if (this.prompting.t > this.prompting.auto / this.speed) this.prompting.done();
    }
    if (this.tensionLv > 0 && this.state === "play") {
      this.beatT -= rdt;
      if (this.beatT <= 0) {
        sfx.heartbeat(this.tensionLv >= 2 ? 0.75 : 0.5);
        this.beatT = this.tensionLv >= 2 ? 0.48 : 0.85;
        if (this.tensionLv >= 2) this.screen.shake(1, 0.08);
      }
    }
    let dt = rdt;
    if (this.stop > 0) {
      this.stop -= rdt;
      dt = 0;
    } else {
      if (this.slowT > 0) {
        this.slowT -= rdt;
        dt *= this.slow;
        if (this.slowT <= 0) this.slow = 1;
      }
      dt *= this.speed;
    }
    if (dt > 0) {
      this.t += dt;
      this.game.update(dt);
      this.fx.update(dt);
      for (let i = this.pops.length - 1; i >= 0; i--) if ((this.pops[i].t += dt) > this.pops[i].life) this.pops.splice(i, 1);
    }
    this.ufx.update(rdt);
    for (let i = this.banners.length - 1; i >= 0; i--) if ((this.banners[i].t += rdt * Math.min(this.speed, 2)) > this.banners[i].life) this.banners.splice(i, 1);
    if (this.state === "finale") this.ft += rdt;
    // 대기 풀기
    for (let i = this.waits.length - 1; i >= 0; i--) {
      const w = this.waits[i];
      if (w.prompt) {
        if (!this.prompting) this.waits.splice(i, 1);
        continue;
      }
      if ((w.at !== undefined && this.t >= w.at) || (w.fn && w.fn())) {
        this.waits.splice(i, 1);
        w.res();
      }
    }
  }

  draw() {
    const sc = this.screen, v = this.game.view;
    sc.world.ox = v ? Math.round(v.x) : 0;
    sc.world.oy = v ? Math.round(v.y) : 0;
    const p = sc.begin();
    this.game.draw(p, sc.world);
    p.reset();
    this.fx.drawFront(sc.world);
    for (const q of this.pops) {
      if (q.ui) continue;
      this.drawPop(p, q);
    }
    if (this.game.drawTop) this.game.drawTop(p);
    if (this.banners.length || this.pops.some((q) => q.ui) || this.state === "finale" || this.game.drawUI) {
      const u = sc.up;
      if (this.game.drawUI) this.game.drawUI(u);
      for (const q of this.pops) if (q.ui) this.drawPop(u, q);
      for (const b of this.banners) this.drawBanner(u, b);
      if (this.state === "finale") this.drawFinale(u);
    }
    sc.present(this.game.bg ?? hex("#0c0b16"));
  }

  drawPop(p, q) {
    const u = q.t / q.life, y = q.y - q.rise * ease.outCubic(clamp(u * 2)), a = clamp((1 - u) / 0.3);
    const pop = q.t < 0.12 ? 1 + (1 - q.t / 0.12) * 0.6 : 1;
    text(p, q.str, q.x, y - (pop - 1) * 6, q.col, { size: q.size, scale: q.scale, align: "center", outline: INK, a });
  }

  drawBanner(p, b) {
    const u = b.t / b.life, inT = clamp(b.t / 0.18), outT = clamp((b.t - (b.life - 0.2)) / 0.2);
    const y = 96, h = 46, x = (1 - ease.outBack(inT)) * -W + outT * W * ease.inCubic(outT);
    const band = b.tone === "bad" ? hex("#2a0a14") : b.tone === "neutral" ? hex("#101830") : hex("#1a1408");
    p.rect(x, y, W, h, band, 0.92);
    p.rect(x, y, W, 2, b.col);
    p.rect(x, y + h - 2, W, 2, b.col);
    text(p, b.str, x + W / 2, y + 6, b.col, { size: "b", scale: 2, align: "center", outline: INK });
    if (b.sub) text(p, b.sub, x + W / 2, y + 32, hex("#ffffff"), { size: 9, align: "center", outline: INK });
  }

  // ---- 피날레
  async finale() {
    const s = this.session;
    if (!s.decided) return;
    s.settle();
    this.tension(0);
    this.state = "finale";
    this.ft = 0;
    this.res = s.result();
    this.groups = s.full ? groupResult(s) : null;
    const c = s.cat.id, sc = this.screen;
    sc.resetCam();
    sc.setDim(c === "penalty" ? 0.72 : 0.6, c === "penalty" ? "20,0,12" : "0,0,0");
    this.finKind = c === "penalty" ? "bad" : c === "win" || c === "item" ? "good" : c;
    const K = this.finKind;
    if (K === "good") {
      sfx.play("fanfare2", { vol: 0.8 });
      sfx.play("cheer", { vol: 0.55, delay: 0.15 });
      sfx.play("coins", { vol: 0.5, delay: 0.3 });
      this.ufx.add("rays", { x: W / 2, y: 170, radius: 150, count: 16, k: 0.75 });
      this.ufx.add("confetti", { x: 70, y: H + 6, power: 1.4, spread: 0.5, angle: 0.35 });
      this.ufx.add("confetti", { x: W - 70, y: H + 6, power: 1.4, spread: 0.5, angle: -0.35 });
      this.ufx.add("coins", { x: W / 2, y: H - 20, count: 30, power: 1.2 });
      this.fwT = 0.4;
    } else if (K === "bad") {
      sfx.play("expL", { vol: 0.8 });
      sfx.play("fall1", { vol: 0.6, delay: 0.5 });
      sfx.play("neg2", { vol: 0.6, delay: 1.0 });
      sc.flash(1, "#d8e8ff");
      sc.shake(6, 0.6);
      const ch = this.res.chosen, n = Math.min(5, ch.length);
      for (let i = 0; i < n; i++) {
        const x = this.slotX(i, n);
        this.ufx.add("bolt", { x, y: 196, height: 190 });
        this.ufx.add("curse", { x, y: 200 });
        this.ufx.add("raincloud", { x, y: 128 });
      }
    } else if (K === "order") {
      sfx.play("fanfare1", { vol: 0.8 });
      sfx.play("cheer_soft", { vol: 0.5 });
      this.ufx.add("confetti", { x: W / 2, y: H, power: 1.3 });
    } else {
      sfx.play("power3", { vol: 0.6 });
      this.revealT = 0;
      this.revealN = 0;
    }
    this.app.showResult(this);
  }

  slotX(i, n) {
    const gap = Math.min(92, (W - 60) / n);
    return W / 2 + (i - (n - 1) / 2) * gap;
  }

  drawFinale(p) {
    const t = this.ft, K = this.finKind, s = this.session;
    if (K === "good" || K === "bad") {
      // 불꽃놀이 반복
      if (K === "good") {
        this.fwT -= 1 / 60;
        if (this.fwT <= 0 && t < 12) {
          this.fwT = 0.7 + Math.random() * 0.6;
          const pal = [["#0a2a3a", "#1a6a9a", "#3cc8ff", "#a0e8ff", "#e0f8ff", "#ffffff"], ["#3a0a20", "#a0183c", "#ff4a5a", "#ff9a6a", "#ffe0a0", "#ffffff"], ["#1a3a0a", "#3a8a18", "#7ae04a", "#c8ff8a", "#f0ffe0", "#ffffff"], ["#2a0a3a", "#6a1a9a", "#c050ff", "#e8a0ff", "#f8e0ff", "#ffffff"]][Math.floor(Math.random() * 4)];
          this.ufx.add("firework", { x: 60 + Math.random() * (W - 120), y: H, height: 150 + Math.random() * 60, palette: pal, radius: 40 + Math.random() * 25 });
          sfx.play(Math.random() < 0.5 ? "expS" : "expS2", { vol: 0.25, delay: 0.55, rate: 1.3 });
        }
      }
      this.ufx.drawBack(this.screen.ui);
      const ch = this.res.chosen, n = Math.min(5, ch.length);
      const title = K === "good" ? (s.cat.id === "item" ? "결정!" : "당첨!") : "벌칙 당첨…";
      const tin = ease.outBack(clamp(t / 0.5)), ty = 22 - (1 - tin) * 60 + (K === "bad" ? Math.sin(t * 30) * Math.max(0, 1 - t) * 3 : 0);
      const R = K === "good" ? GOLD : RED;
      text(p, title, W / 2, ty, (mx, my, m) => R[Math.min(4, Math.max(1, 4 - Math.floor((my / m.h) * 4)))], { size: "b", scale: 4, align: "center", outline: INK, shadow: INK, thick: true });
      for (let i = 0; i < n; i++) {
        const per = ch[i], x = this.slotX(i, n), delay = 0.25 + i * 0.18, u = clamp((t - delay) / 0.35);
        if (u <= 0) continue;
        const jump = K === "good" ? Math.abs(Math.sin((t - delay) * 5 + i)) * 10 : 0;
        const y = 200 - jump - (1 - ease.outBack(u)) * 30;
        shadow(p, x, 201, 16, 0.5);
        const sc = n > 3 ? 2 : 3;
        drawPerson(p, per, x, y, { scale: sc, pose: K === "good" ? (Math.sin((t - delay) * 5 + i) > 0 ? "cheer" : "idle") : "idle", expr: K === "good" ? "happy" : Math.floor(t * 2) % 2 ? "shock" : "sad", squash: u < 1 ? (1 - u) * 0.3 : 0 });
        const nm = clip(per.name, n > 3 ? 84 : 140, 11);
        text(p, nm, x, 210, K === "good" ? hex("#ffffff") : hex("#ffd0d0"), { size: "b", scale: n > 2 ? 1 : 2, align: "center", outline: INK, shadow: INK });
      }
      if (ch.length > n) text(p, `외 ${ch.length - n}명`, W / 2, 246, hex("#ffffff"), { size: 11, align: "center", outline: INK });
      this.ufx.drawFront(this.screen.ui);
      return;
    }
    this.ufx.drawBack(this.screen.ui);
    if (K === "order") this.drawPodium(p, t);
    else if (K === "seat") this.drawSeats(p, t);
    else if (K === "team") this.drawTeams(p, t);
    else if (K === "pair") this.drawPairs(p, t);
    this.ufx.drawFront(this.screen.ui);
  }

  drawPodium(p, t) {
    const r = this.res.ranking;
    text(p, "순서 결정!", W / 2, 14, (mx, my, m) => GOLD[Math.min(4, 4 - Math.floor((my / m.h) * 3))], { size: "b", scale: 3, align: "center", outline: INK, shadow: INK });
    const spots = [[W / 2, 150, 0], [W / 2 - 96, 172, 1], [W / 2 + 96, 186, 2]];
    const cols = [GOLD[3], hex("#d0d8e8"), hex("#e0a060")];
    for (const [x, top, i] of spots) {
      if (!r[i]) continue;
      const u = clamp((t - (2 - i) * 0.35) / 0.4);
      if (u <= 0) continue;
      if (u > 0 && !this["pod" + i]) {
        this["pod" + i] = 1;
        sfx.play(i === 0 ? "power4" : "thud", { vol: 0.6 });
        if (i === 0) this.ufx.add("twinkle", { x, y: top - 4, r: 26, count: 8 });
      }
      const ph = 240 - top;
      panel(p, x - 40, top, 80, ph + 30, { bg: "#24203c" });
      text(p, `${i + 1}`, x, top + 8, cols[i], { size: "b", scale: 3, align: "center", outline: INK });
      const y = top - (1 - ease.outBack(u)) * 40;
      drawPerson(p, r[i], x, y, { scale: 2, pose: i === 0 && Math.sin(t * 6) > 0 ? "cheer" : "idle", expr: i === 0 ? "happy" : "normal" });
      text(p, clip(r[i].name, 110, 11), x, top - 58, hex("#ffffff"), { size: "b", align: "center", outline: INK });
    }
    if (r.length > 3) text(p, `4등부터는 아래 결과에서 확인!`, W / 2, 252, hex("#c8c8e8"), { size: 9, align: "center", outline: INK });
  }

  drawSeats(p, t) {
    const r = this.res.ranking, N = r.length, o = this.session.opts;
    const cols = o.cols || Math.max(2, Math.min(8, Math.ceil(Math.sqrt(N * 1.8))));
    const rows = Math.ceil(N / cols);
    text(p, "자리 배치", W / 2, 6, hex("#ffffff"), { size: "b", scale: 2, align: "center", outline: INK });
    // 칠판·교탁
    p.rect(W / 2 - 70, 32, 140, 14, hex("#1f4a34"));
    p.rect(W / 2 - 70, 46, 140, 2, hex("#8a5a30"));
    text(p, "앞 (교탁)", W / 2, 34, hex("#e8f0e0"), { size: 9, align: "center" });
    const cw = Math.min(56, (W - 20) / cols), ch = Math.min(46, (H - 64) / rows);
    const x0 = W / 2 - (cols * cw) / 2, y0 = 56;
    const step = Math.max(0.06, Math.min(0.25, 3 / N));
    const shown = Math.floor(t / step);
    if (shown > this.revealN && this.revealN < N) {
      this.revealN = Math.min(N, shown);
      sfx.play("tick2", { vol: 0.4, rate: 0.9 + (this.revealN / N) * 0.8, jitter: 0 });
      if (this.revealN === N) sfx.play("fanfare3", { vol: 0.6 });
    }
    for (let i = 0; i < N; i++) {
      const cx = i % cols, cy = Math.floor(i / cols), x = x0 + cx * cw + cw / 2, y = y0 + cy * ch;
      // 책상
      const u = clamp((t - i * step) / 0.2);
      if (u > 0 && r[i]) drawPerson(p, r[i], x, y + ch - 12 - (1 - ease.outBack(u)) * 10, { pose: "sit", expr: "normal", a: u });
      p.rect(x - 11, y + ch - 16, 22, 7, hex("#a87848"));
      p.rect(x - 11, y + ch - 16, 22, 1, hex("#d8a870"));
      p.rect(x - 10, y + ch - 9, 1, 3, hex("#5a3a20"));
      p.rect(x + 9, y + ch - 9, 1, 3, hex("#5a3a20"));
      text(p, `${i + 1}`, x - 9, y + ch - 16, hex("#5a3a20"), { size: 7 });
      if (u > 0 && r[i]) text(p, clip(r[i].name, cw - 4, 9), x, y + ch - 7, hex("#ffffff"), { size: 9, align: "center", outline: INK, a: u });
    }
  }

  drawTeams(p, t) {
    const teams = this.groups, T = teams.length;
    text(p, "팀 나누기 완료!", W / 2, 6, hex("#ffffff"), { size: "b", scale: 2, align: "center", outline: INK });
    const cw = Math.min(110, (W - 16) / T), x0 = W / 2 - (T * cw) / 2;
    const maxN = Math.max(...teams.map((x) => x.length));
    const rowH = Math.min(30, (H - 80) / Math.ceil(maxN / 2));
    let k = 0;
    const step = Math.max(0.08, Math.min(0.3, 3.5 / this.session.N));
    for (let ti = 0; ti < T; ti++) {
      const x = x0 + ti * cw, col = hex(TEAM_COLORS[ti % TEAM_COLORS.length]);
      panel(p, x + 3, 36, cw - 6, H - 44, { bg: "#1a1830" });
      p.rect(x + 4, 37, cw - 8, 18, mix(col, INK, 0.35));
      text(p, teamName(ti), x + cw / 2, 40, hex("#ffffff"), { size: "b", align: "center", outline: INK });
      const per = Math.max(1, Math.floor((cw - 10) / 34));
      teams[ti].forEach((pp, j) => {
        const order = j * T + ti, u = clamp((t - order * step) / 0.25);
        if (u <= 0) return;
        if (!this["tm" + order]) {
          this["tm" + order] = 1;
          sfx.play("land", { vol: 0.4, rate: 1 + ti * 0.1 });
        }
        const cx = x + 8 + 17 + (j % per) * ((cw - 16) / per), cy = 84 + Math.floor(j / per) * rowH;
        drawPerson(p, pp, cx, cy - (1 - ease.outBounce(u)) * 40, { expr: "happy" });
        text(p, clip(pp.name, (cw - 16) / per - 2, 7), cx, cy + 1, hex("#ffffff"), { size: 7, align: "center", outline: INK });
      });
    }
  }

  drawPairs(p, t) {
    const pairs = this.groups, n = pairs.length;
    text(p, "짝꿍 발표!", W / 2, 6, hex("#ff8ab8"), { size: "b", scale: 2, align: "center", outline: INK });
    const cols = Math.min(4, Math.ceil(Math.sqrt(n * 1.5))), rows = Math.ceil(n / cols);
    const cw = (W - 20) / cols, ch = Math.min(60, (H - 40) / rows);
    const step = Math.max(0.15, Math.min(0.5, 5 / n));
    pairs.forEach((pr, i) => {
      const u = clamp((t - i * step) / 0.3);
      if (u <= 0) return;
      if (!this["pr" + i]) {
        this["pr" + i] = 1;
        sfx.play("power1", { vol: 0.4, rate: 1 + (i % 4) * 0.08 });
        const x = 10 + (i % cols) * cw + cw / 2, y = 34 + Math.floor(i / cols) * ch + 30;
        this.ufx.add("hearts", { x, y, count: 5 });
      }
      const x = 10 + (i % cols) * cw + cw / 2, y = 34 + Math.floor(i / cols) * ch;
      panel(p, x - cw / 2 + 3, y, cw - 6, ch - 4, { bg: "#2a1830", hi: "#5a3060" });
      const m = pr.length, gap = Math.min(34, (cw - 20) / m);
      pr.forEach((pp, j) => {
        const px = x + (j - (m - 1) / 2) * gap, py = y + ch - 20 - (1 - ease.outBack(u)) * 10;
        drawPerson(p, pp, px, py, { expr: "happy", flip: j > 0 });
        text(p, clip(pp.name, gap - 2, 7), px, py + 2, hex("#ffffff"), { size: 7, align: "center", outline: INK });
      });
      text(p, `${i + 1}조`, x - cw / 2 + 8, y + 3, hex("#ff8ab8"), { size: 7 });
    });
  }
}

export const ABORT = new Error("abort");
