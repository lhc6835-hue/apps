// Gathering: things glint into view across the ground; tap to pick them (ore and roots take several strikes).
// Each ground has something that bites back; touching it costs time.
import { G, text, go, fx, shake, inRect, clicked } from "../engine.js";
import { button, COL, rect, panel, pointAt, note, bar } from "../ui.js";
import { audio } from "../audio.js";
import { placeBg, placeSpots } from "../art/world.js";
import { icon } from "../art/icons.js";
import { sprite } from "../art/pixels.js";
import { PLACES, ITEMS } from "../data.js";
import { S, save, give, know, has, basketSize, gatherTime } from "../state.js";
import { topBar, journalPage } from "./common.js";
import * as glint from "../fx/alchemy/gather-glint.js";
import * as sting from "../fx/alchemy/sting.js";
import * as dust from "../fx/alchemy/grind-dust.js";

const PAGE = { hill: 2, mine: 3, peak: 4, volcano: 6, marsh: 7 };
const STING_PAL = {
  wasp: ["#3a0a10", "#7a1a20", "#c03a2a", "#f08050", "#ffe0c0"], spider: ["#1a0a20", "#4a1a4a", "#8a3a8a", "#c87ac8", "#f0d0f0"],
  leech: ["#1a0a10", "#4a1018", "#8a2a2a", "#c86a5a", "#f0c0b0"], rock: ["#1a1414", "#3a3030", "#6a5e58", "#a89a90", "#e8e0d8"],
  miasma: ["#101a0a", "#2a4a1a", "#5a8a2a", "#a0c860", "#e0f0b0"], gust: ["#1a2028", "#4a5a6a", "#8aa0b0", "#c8d8e0", "#ffffff"],
  ember: ["#2a0a04", "#7a2a0a", "#d0601a", "#f0a040", "#fff0c0"],
};
const SPR = {
  wasp: sprite(["..kk..kk..", "..kmk.kmk.", "...kmmk...", ".kkkyykk..", "kyxyxyxyk.", ".kkkkkkk..", "...k..k..."], { m: "#c8d0d8", x: "#1a1414" }, 10, 7),
  spider: sprite(["k..k..k..k", ".k.kkkk.k.", "..kVVVVk..", "kkkVmVmVkk", "..kVVVVk..", ".k.kkkk.k.", "k..k..k..k"], { m: "#e05050" }, 10, 7),
  leech: sprite(["...kkkkk....", ".kkxdxdxkk..", "kdxdxdxdxdk.", ".kkkkkkkkk.."], { d: "#4a2a2a", x: "#2a1418" }, 12, 4),
  page: sprite(["kkkkkkkkkk..", "kPPPPPPPPpk.", "kPddPdddPppk", "kPPPPPPPPPpk", "kPdddPddPPpk", "kPPPPPPPPPpk", "kPddPdddPPpk", "kPPPPPPPPPpk", "kPdddPdPPPpk", "kpppppppppkk", "kkkkkkkkkk.."], { d: "#8a7050" }, 12, 11),
};

let P, bg, spots, items, hazards, basket, T, t, spawnT, msgs, stun, over, tutWasp, page, pageDone, warnT;
const total = () => Object.values(basket).reduce((a, b) => a + b, 0);

import { newDay } from "./map.js";
export const gather = {
  enter(id) {
    newDay();
    P = PLACES.find((p) => p.id === id);
    bg = placeBg(P); spots = placeSpots(P);
    items = []; basket = {}; msgs = []; stun = 0; over = false; spawnT = 0.3; warnT = 0;
    T = gatherTime(); t = 0;
    page = null; pageDone = !PAGE[P.id] || S.journal.includes(PAGE[P.id]);
    hazards = makeHazards(P.hazard.id);
    tutWasp = null;
    G.dbg = { items: () => items, hazards: () => hazards };
    if (S.tut === 1) S.tut = 2;
    if (S.tut === 2) spawn("herb", spots[3], 99);
    audio.play(P.dark ? "gather_dark" : "gather");
    if (!S.places.includes(P.id)) S.places.push(P.id);
  },
  update(dt) {
    const tut = S.tut >= 2 && S.tut <= 3;
    if (!over && !tut) {
      t += dt;
      if (T - t < 5 && Math.floor(T - t) !== warnT) { warnT = Math.floor(T - t); audio.sfx("warn", 0.6); }
      if (t >= T || total() >= basketSize()) finish();
    }
    stun = Math.max(0, stun - dt);
    // spawning
    if (!over && !tut) {
      spawnT -= dt;
      if (spawnT <= 0 && items.length < 5) {
        spawnT = 0.45 + Math.random() * 0.45;
        const free = spots.filter((s) => !items.some((i) => i.spot === s));
        if (free.length) {
          const sp = free[Math.floor(Math.random() * free.length)];
          if (!pageDone && !page && t > 6) { page = spawn("page", sp, 6); }
          else spawn(pickItem(), sp);
        }
      }
    }
    for (const it of items) { it.life -= dt; it.shake = Math.max(0, it.shake - dt); it.fly && (it.fly += dt * 2.2); }
    for (const it of items.filter((i) => i.life <= 0 && !i.fly)) { it.g.kill(); if (it.id === "page") page = null; }
    items = items.filter((i) => (i.life > 0 || i.fly) && !(i.fly > 1));
    for (const h of hazards) h.update(dt, t);
    msgs = msgs.filter((m) => (m.t -= dt) > 0);

    // taps
    const I = G.input;
    if (I.pressed && !over && stun <= 0 && I.y > 20 && I.y < 244) {
      const hz = hazards.find((h) => h.hit(I.x, I.y));
      if (hz && !(S.tut === 2)) hurt(hz, I.x, I.y);
      else {
        const it = items.find((i) => !i.fly && inRect(I.x, I.y, [i.x - 11, i.y - 18, 22, 22]));
        if (it) tapItem(it);
      }
    }
  },
  draw(dt) {
    const x = G.ctx;
    x.drawImage(bg, 0, 0);
    for (const h of hazards) h.draw(true);
    fx.render(1);
    for (const it of items) {
      if (it.fly) {
        const u = Math.min(1, it.fly), k = Object.keys(basket).indexOf(it.id), tx = 50 + Math.max(0, k) * 24, ty = 256;
        x.drawImage(icon(it.id === "page" ? "herb" : it.id), it.x - 8 + (tx - it.x) * u, it.y - 16 + (ty - it.y) * u - Math.sin(u * Math.PI) * 30);
        continue;
      }
      if (it.life < 0.6 && Math.floor(it.life * 10) % 2) continue;
      const bob = Math.round(Math.sin(G.t * 3 + it.x) * 1), sx = it.shake > 0 ? Math.round(Math.sin(it.shake * 80) * 2) : 0;
      // a shadow, then the thing half-hidden in the ground
      rect(it.x - 6, it.y + 1, 12, 2, "rgba(0,0,0,0.35)");
      if (it.id === "page") x.drawImage(SPR.page, it.x - 6 + sx, it.y - 12 + bob);
      else x.drawImage(icon(it.id), it.x - 8 + sx, it.y - 16 + bob);
      if (it.taps > 1 && it.max > 1) for (let k = 0; k < it.max; k++) rect(it.x - it.max * 2 + k * 4, it.y + 4, 3, 2, k < it.max - it.taps ? COL.brass2 : "#2a2020");
    }
    for (const h of hazards) h.draw(false);
    fx.render(2);
    // a red edge while stung
    if (stun > 0) { x.fillStyle = `rgba(140,20,20,${stun * 0.4})`; x.fillRect(0, 19, 480, 225); }
    // the top: place, time
    topBar({ codex: false });
    text(P.name, 240, 24, { align: "center", bold: true, c: COL.brass3 });
    bar(150, 40, 180, 6, 1 - t / T, T - t < 5 ? COL.red : COL.gold);
    text(`${Math.max(0, Math.ceil(T - t))}초`, 336, 37, { size: "s", c: COL.text });
    // the basket
    rect(0, 244, 480, 26, "rgba(14,10,12,0.88)"); rect(0, 244, 480, 1, COL.brass0);
    text("바구니", 6, 251, { size: "s", c: COL.dim });
    Object.entries(basket).forEach(([id, n], i) => { x.drawImage(icon(id), 42 + i * 24, 248); if (n > 1) text(String(n), 59 + i * 24, 256, { size: "s", c: "#fff", sh: "#000" }); });
    text(`${total()} / ${basketSize()}`, 474, 251, { size: "s", align: "right", c: total() >= basketSize() ? COL.red : COL.text });
    for (const m of msgs) text(m.s, m.x, m.y - (1.2 - m.t) * 14, { align: "center", size: "s", c: m.c, alpha: Math.min(1, m.t * 2), sh: "#000" });
    // the tutorial
    if (S.tut === 2) {
      const it = items[0];
      if (it) pointAt([it.x - 10, it.y - 18, 20, 20]);
      note(130, 60, 220, "반짝이는 곳에 재료가 있다. 눌러서 주워라.", { sign: "— 스승의 수기" });
    } else if (S.tut === 3) {
      const h = hazards[0];
      pointAt([h.x - 6, h.y - 5, 12, 10]);
      const nh = note(110, 60, 260, `${P.hazard.name} 같은 것은 건드리지 마라. 잘못 누르면 ${P.hazard.status} 때문에 시간을 잃는다.\n바구니가 차거나 시간이 다하면 돌아간다.`, { sign: "— 스승의 수기" });
      if (button(200, 60 + nh + 4, 80, 16, "알겠다", { size: "s" })) { S.tut = 4; save(); }
    }
    if (over) summary();
  },
};

function spawn(id, sp, life) {
  const it = ITEMS[id];
  let taps = it?.taps ?? 1;
  if (has("pick") && taps > 1) taps--;
  const rare = !!it?.rare;
  const obj = { id, spot: sp, x: sp[0], y: sp[1], life: life ?? (rare ? 1.7 : 3.4 + Math.random()), taps, max: taps, shake: 0, fly: 0, rare };
  obj.g = fx.add(glint, { x: sp[0], y: sp[1] - 9, palette: rare || id === "page" ? ["#4a3010", "#a07020", "#f0c040", "#fff4c0"] : ["#3a3020", "#8a7a50", "#d8cfa0", "#fffbe8"] }, 1);
  items.push(obj);
  return obj;
}
function pickItem() {
  const tot = P.items.reduce((a, [, w]) => a + w, 0);
  let r = Math.random() * tot;
  for (const [id, w] of P.items) if ((r -= w) <= 0) return id;
  return P.items[0][0];
}
function tapItem(it) {
  it.taps--; it.shake = 0.15;
  const ore = it.max > 1;
  if (it.taps > 0) { audio.sfx("tap", 0.9, 0.9 + Math.random() * 0.2); fx.add(dust, { x: it.x, y: it.y - 4, palette: ["#2a2420", "#5a4e44", "#8a7e70", "#c0b4a4"], seed: it.taps }, 2); return; }
  it.g.kill();
  if (it.id === "page") {
    it.life = 0; page = null; pageDone = true;
    const id = PAGE[P.id];
    S.journal.push(id); save();
    journalPage(id);
    return;
  }
  it.fly = 0.01;
  audio.sfx(it.rare ? "rare" : ore ? "tap" : "pluck");
  basket[it.id] = (basket[it.id] ?? 0) + 1;
  give(it.id);
  if (know(it.id)) msgs.push({ s: `처음 보는 재료: ${ITEMS[it.id].name}`, x: it.x, y: it.y - 24, t: 1.6, c: COL.brass3 });
  else msgs.push({ s: ITEMS[it.id].name, x: it.x, y: it.y - 22, t: 1, c: it.rare ? COL.brass3 : COL.text });
  if (S.tut === 2) { S.tut = 3; save(); }
}
function hurt(h, x, y) {
  const loss = has("gloves") ? 1.5 : 3;
  t += loss; stun = 0.6;
  shake(2.5, 0.3);
  audio.sfx(P.hazard.sfx);
  fx.add(sting, { x, y, palette: STING_PAL[h.kind] }, 2);
  msgs.push({ s: `${P.hazard.text}! −${loss}초`, x, y: y - 10, t: 1.4, c: COL.red });
}
function finish() {
  if (over) return;
  over = true;
  for (const it of items) it.g.kill();
  items = items.filter((i) => i.fly);
  if (S.tut === 4) S.tut = 5;
  save();
}
function summary() {
  panel(130, 70, 220, 130, "paper");
  text(total() >= basketSize() ? "바구니가 가득 찼다" : "해가 높이 떴다", 240, 80, { align: "center", bold: true, c: COL.dark, sh: null });
  const ents = Object.entries(basket);
  if (!ents.length) text("아무것도 줍지 못했다.", 240, 120, { align: "center", size: "s", c: "#5a4030", sh: null });
  ents.forEach(([id, n], i) => {
    const x = 146 + (i % 6) * 32, y = 100 + Math.floor(i / 6) * 26;
    G.ctx.drawImage(icon(id), x, y);
    text(`×${n}`, x + 18, y + 4, { size: "s", c: COL.dark, sh: null });
  });
  const more = (has("expedition") ? 2 : 1) - S.today.gathers;
  if (more > 0 && S.tut >= 99 && button(140, 176, 96, 16, "다른 채집터로", { kind: "wood", size: "s" })) go("map");
  if (button(more > 0 && S.tut >= 99 ? 244 : 190, 176, 96, 16, "공방으로", { size: "s" })) go("shop");
}

// ---------------------------------------------------------------- hazards
function makeHazards(kind) {
  const R = Math.random;
  const list = [];
  if (kind === "wasp") for (let i = 0; i < 3; i++) {
    const cx = 80 + i * 150 + R() * 60, cy = 120 + R() * 70, ph = R() * 6;
    list.push({ kind, x: cx, y: cy, update(dt, t) { this.x = cx + Math.sin(G.t * 1.3 + ph) * 46 + Math.sin(G.t * 7 + ph) * 3; this.y = cy + Math.sin(G.t * 2.1 + ph * 2) * 26; }, hit(x, y) { return Math.abs(x - this.x) < 9 && Math.abs(y - this.y) < 8; }, draw(back) { if (!back) G.ctx.drawImage(SPR.wasp, Math.round(this.x - 5), Math.round(this.y - 3 + (Math.floor(G.t * 20) % 2))); } });
  }
  if (kind === "spider") for (let i = 0; i < 3; i++) {
    const cx = 60 + i * 160 + R() * 60, ph = R() * 6;
    list.push({ kind, x: cx, y: 100, update() { this.y = 140 + Math.sin(G.t * 0.9 + ph) * 60; }, hit(x, y) { return Math.abs(x - this.x) < 8 && Math.abs(y - this.y) < 8; }, draw(back) { if (back) rect(this.x, 19, 1, this.y - 19, "rgba(220,220,220,0.5)"); else G.ctx.drawImage(SPR.spider, this.x - 5, Math.round(this.y - 3)); } });
  }
  if (kind === "leech") for (let i = 0; i < 4; i++) {
    const y = 175 + i * 18, sp = 18 + R() * 16, ph = R() * 480;
    list.push({ kind, x: 0, y, update(dt, t) { this.x = (ph + G.t * sp) % 520 - 20; }, hit(x, yy) { return Math.abs(x - this.x) < 9 && Math.abs(yy - this.y) < 6; }, draw(back) { if (!back) G.ctx.drawImage(SPR.leech, Math.round(this.x - 6), this.y - 2 + (Math.floor(G.t * 4) % 2)); } });
  }
  if (kind === "rock") for (let i = 0; i < 2; i++) {
    const st = { kind, x: 0, y: 0, ph: i * 1.6, gx: 0, gy: 0, fall: 0,
      update(dt) {
        this.ph -= dt;
        if (this.ph <= 0) { this.ph = 2.6 + R(); this.gx = 40 + R() * 400; this.gy = 160 + R() * 70; this.fall = 0; }
        this.fall = Math.min(1.4, this.fall + dt);
        const u = Math.max(0, (this.fall - 0.8) / 0.35);
        this.x = this.gx; this.y = u >= 1 ? -99 : 20 + (this.gy - 20) * u * u;
        if (u >= 1 && !this.landed) { this.landed = true; shake(1, 0.12); audio.sfx("earth", 0.5); fx.add(dust, { x: this.gx, y: this.gy, palette: ["#2a2420", "#5a4e44", "#8a7e70", "#c0b4a4"] }, 2); items = items.filter((it) => { if (!it.fly && Math.hypot(it.x - this.gx, it.y - this.gy) < 14) { it.g.kill(); return false; } return true; }); }
        if (u < 1) this.landed = false;
      },
      hit(x, y) { const warn = this.fall < 1.15; return warn && Math.abs(x - this.gx) < 12 && Math.abs(y - this.gy) < 8 || (this.y > 0 && Math.abs(x - this.x) < 8 && Math.abs(y - this.y) < 8); },
      draw(back) {
        if (this.fall >= 1.15) return;
        if (back) { const k = Math.min(1, this.fall / 0.8); rect(this.gx - 4 - k * 5, this.gy - 1, 8 + k * 10, 3, `rgba(0,0,0,${0.2 + 0.3 * k})`); }
        else if (this.y > 20) { rect(this.x - 4, this.y - 5, 9, 8, "#140e14"); rect(this.x - 3, this.y - 4, 7, 6, "#6a5e58"); rect(this.x - 3, this.y - 4, 3, 2, "#9a8e84"); }
      } };
    list.push(st);
  }
  if (kind === "miasma") for (let i = 0; i < 2; i++) {
    const ph = R() * 6, cy = 170 + i * 40;
    list.push({ kind, x: 0, y: cy, update() { this.x = 240 + Math.sin(G.t * 0.25 + ph) * 200; }, hit(x, y) { return Math.hypot((x - this.x) / 40, (y - this.y) / 22) < 1; },
      draw(back) { if (back) return; for (let k = 0; k < 7; k++) { const a = k * 0.9 + G.t * 0.6; G.ctx.fillStyle = "rgba(110,150,60,0.16)"; G.ctx.beginPath(); G.ctx.ellipse(this.x + Math.cos(a) * 22, this.y + Math.sin(a) * 9, 18, 10, 0, 0, 7); G.ctx.fill(); } } });
  }
  if (kind === "gust") {
    const st = { kind, x: 0, y: 0, ph: 1.5, update(dt) { this.ph -= dt; if (this.ph < -2.2) { this.ph = 2 + R() * 2; this.y = 150 + R() * 80; } this.x = this.ph < 0 ? -40 + (-this.ph / 2.2) * 560 : -999; },
      hit(x, y) { return this.ph < 0 && Math.abs(y - this.y) < 14 && Math.abs(x - this.x) < 80; },
      draw(back) { if (back || this.ph >= 0) return; for (let k = 0; k < 9; k++) { const yy = this.y - 12 + k * 3, len = 30 + (k * 37) % 50; rect(this.x - len - (k * 13) % 40, yy, len, 1, "rgba(240,244,250,0.55)"); } } };
    list.push(st);
  }
  if (kind === "ember") for (let i = 0; i < 3; i++) {
    const vx = 70 + i * 160 + R() * 60, ph = R() * 3;
    list.push({ kind, x: vx, y: 230, update() {}, hit(x, y) { const on = (G.t + ph) % 3 < 1.4; return on && Math.abs(x - vx) < 10 && y > 120 && y < 240; },
      draw(back) {
        rect(vx - 6, 236, 13, 3, "#2a0a04"); rect(vx - 4, 236, 9, 1, "#c8401a");
        if (back) return;
        const on = (G.t + ph) % 3 < 1.4;
        if (on) for (let k = 0; k < 14; k++) { const yy = 236 - ((G.t * 90 + k * 23) % 116), xx = vx + Math.sin(yy * 0.2 + k) * 4; rect(xx, yy, 1, 1, k % 3 ? "#f0a040" : "#fff0c0"); }
      } });
  }
  return list;
}
