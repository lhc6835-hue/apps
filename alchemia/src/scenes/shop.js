// The workshop by day: customers at the counter, the mortar, cauldron and alembic, the shelf of stock.
import { G, text, go, fx, hover, clicked, inRect, shake, measure } from "../engine.js";
import { button, COL, rect, panel, cell, bar, pointAt, note } from "../ui.js";
import { audio } from "../audio.js";
import { workshopBg, cauldronSprite, mortarSprite, alembicSprite, SHOP } from "../art/world.js";
import { portrait } from "../art/people.js";
import { icon, iconShadow } from "../art/icons.js";
import { ramp4 } from "../art/pixels.js";
import { ITEMS, ITEM_LIST, MORTAR, ALEMBIC, PEOPLE, ELEMENTS, recipeFor } from "../data.js";
import { S, save, count, give, take, know, known, has, slots, workMul, dayPlan, rank } from "../state.js";
import { topBar, discovery, ashField, openCodex } from "./common.js";
import { newDay } from "./map.js";
import * as simmer from "../fx/alchemy/cauldron-simmer.js";
import * as hearth from "../fx/alchemy/hearth-fire.js";
import * as burst from "../fx/alchemy/brew-burst.js";
import * as smoke from "../fx/alchemy/fail-smoke.js";
import * as grind from "../fx/alchemy/grind-dust.js";
import * as drip from "../fx/alchemy/distill-drip.js";
import * as coins from "../fx/alchemy/coin-pop.js";

const DAY_LEN = 240;
const TABS = ["재료", "가공품", "물약"];
const tabOf = (it) => (it.kind === "raw" ? 0 : it.kind === "potion" ? 2 : 1);
const THANKS = ["고맙소. 이걸로 한숨 돌리겠소.", "정말 고마워요.", "값은 넉넉히 쳐 드리지.", "스승님 못지않군.", "살았소.", "이 은혜는 잊지 않겠소."];
const WRONG = ["이건 내가 찾던 게 아니오.", "음… 다른 걸 부탁했는데.", "이걸로는 안 되오."];
const LEAVE = ["…다른 데를 알아보겠소.", "더는 못 기다리겠소."];
const SLOT = { mortar: [40, 134, 24, 24], alembic: [238, 134, 24, 24] };

let bg, spr, ash, clock, plan, nextIdx, arrivals, custs, st, sel, tab, pageN, drag, toasts, dialog, closing, closeT, warned, fire, sim, dripFx, portraits, tutQueue;

export const shop = {
  enter() {
    newDay();
    bg ??= workshopBg();
    spr ??= { cauldron: cauldronSprite(), mortar: mortarSprite(), alembic: alembicSprite() };
    portraits ??= {};
    ash = ashField(24, SHOP.window.x, SHOP.window.y - 20, SHOP.window.w, SHOP.window.h + 20, 5);
    clock = 0; custs = [null, null, null]; sel = null; tab = 0; pageN = 0; drag = null; toasts = []; dialog = null; closing = false; closeT = 0; warned = false;
    st = { mortar: { id: null, t: 0, dur: 0 }, alembic: { id: null, t: 0, dur: 0 }, cauldron: { ins: [], t: 0, dur: 0, on: false } };
    const tutorial = S.tut >= 5 && S.tut < 99;
    plan = dayPlan(S.day);
    if (tutorial) {
      if (S.tut < 9) tutQueue = [{ want: "heal", who: "sailor", line: 0 }, { want: "cough", who: "fisher", line: 0 }];
      else tutQueue = [{ want: "cough", who: "fisher", line: 0 }];
      plan = plan.slice(0, Math.max(2, plan.length - 2));
      if (count("herb") < 2) give("herb", 2 - count("herb"));
      if (count("honey") < 1) give("honey", 1);
      if (count("moonflower") < 1) give("moonflower", 1);
    } else tutQueue = [];
    nextIdx = 0;
    arrivals = plan.map((_, i) => 4 + (i * (DAY_LEN - 50)) / plan.length + ((i * 37) % 9));
    fire = fx.add(hearth, { x: SHOP.cauldron.x, y: 258, width: 15 }, 0);
    sim = fx.add(simmer, { x: SHOP.cauldron.x, y: SHOP.cauldron.y + 1, width: 27, heat: 0.45, palette: liquidRamp(null) }, 1);
    dripFx = null;
    G.dbg = { cell: (id) => shelfCellOf(id), st: () => st, custs: () => custs, setClock: (v) => (clock = v) };
    audio.play("work");
    if (tutQueue.length) arrive(tutQueue.shift(), 1);
  },
  update(dt) {
    const tutorial = S.tut < 99;
    // the clock and the line of customers
    if (!tutorial && !closing) {
      clock += dt / DAY_LEN;
      if (clock > 0.88 && !warned) { warned = true; audio.sfx("warn"); toast("곧 해가 진다."); }
      while (nextIdx < plan.length && clock * DAY_LEN >= arrivals[nextIdx]) {
        const slot = custs.findIndex((c) => !c);
        if (slot < 0) { arrivals[nextIdx] += 3; break; }
        arrive(plan[nextIdx], slot); nextIdx++;
      }
      if (clock >= 1) closeShop();
    }
    for (const [i, c] of custs.entries()) {
      if (!c) continue;
      c.t += dt;
      if (c.state === "wait" && !tutorial) {
        c.pat -= dt;
        if (c.pat <= 0) { c.state = "leave"; c.t = 0; S.missed++; S.today.missed++; audio.sfx("angry"); say(c, LEAVE[i % 2]); }
      }
      if (c.state === "enter" && c.t > 0.5) { c.state = "wait"; c.t = 0; }
      if ((c.state === "leave" || c.state === "happy") && c.t > (c.state === "happy" ? 1.4 : 0.8)) custs[i] = null;
    }
    // stations
    for (const k of ["mortar", "alembic"]) {
      const s = st[k];
      if (!s.id) continue;
      s.t += dt;
      if (k === "mortar" && Math.floor(s.t / 0.6) !== Math.floor((s.t - dt) / 0.6)) { audio.sfx("grind", 0.8); fx.add(grind, { x: SHOP.mortar.x, y: 222, palette: ramp4(ITEMS[s.id].c), seed: Math.floor(s.t * 10) }, 1); }
      if (s.t >= s.dur) finishStation(k);
    }
    const c = st.cauldron;
    if (c.on) { c.t += dt; if (c.t >= c.dur) finishBrew(); }
    audio.ambient(c.on);
    if (closing) { closeT += dt; if (closeT > 1.6 && custs.every((q) => !q)) go("ledger"); }
    toasts = toasts.filter((q) => (q.t -= dt) > 0);
    if (dialog) { dialog.t -= dt; if (dialog.t <= 0) dialog = null; }
    handleInput();
  },
  draw(dt, paused) {
    const x = G.ctx;
    x.drawImage(bg, 0, 0);
    ash(paused ? 0 : dt, "#b8b0a4", [SHOP.window.x, SHOP.window.y, SHOP.window.w, SHOP.window.h]);
    // customers behind the counter
    for (const [i, c] of custs.entries()) {
      if (!c) continue;
      const cx = SHOP.customersX[i];
      const off = c.state === "enter" ? (1 - c.t / 0.5) * 46 : c.state === "leave" || c.state === "happy" ? Math.max(0, c.t - (c.state === "happy" ? 0.8 : 0.2)) * 80 : 0;
      x.drawImage(portraitOf(c), cx - 20, SHOP.customerY + Math.round(off));
    }
    x.drawImage(bg, 0, SHOP.counterY, 300, 28, 0, SHOP.counterY, 300, 28);
    for (const [i, c] of custs.entries()) if (c && c.state === "wait") card(c, i);
    // stations
    fx.render(0);
    x.drawImage(spr.mortar, SHOP.mortar.x - 20, 238 - 33);
    x.drawImage(spr.cauldron, SHOP.cauldron.x - 40, SHOP.cauldron.y - 12);
    x.drawImage(spr.alembic, SHOP.alembic.x - 23, 246 - 71);
    fx.render(1);
    stationUI();
    shelf();
    topBar({ clock: S.tut < 99 ? 0 : clock });
    // the dialogue strip over the counter front
    if (dialog) {
      panel(4, 103, 292, 26, "paper");
      text(dialog.who, 10, 106, { size: "s", bold: true, c: "#6a3a1a", sh: null });
      text(dialog.s, 10 + measure(dialog.who, "s", true) + 6, 106, { size: "s", c: COL.dark, sh: null, maxW: 280 - measure(dialog.who, "s", true) - 6, lh: 11 });
    }
    for (const [i, q] of toasts.entries()) {
    const y = Math.round(70 - i * 15 - (2 - q.t) * 4), w = Math.ceil(measure(q.s)) + 12;
    x.globalAlpha = Math.min(1, q.t * 2) * 0.8; rect(150 - w / 2, y - 2, w, 15, "#0e0a0c"); x.globalAlpha = 1;
    text(q.s, 150, y, { align: "center", c: q.c ?? COL.brass3, alpha: Math.min(1, q.t * 2), sh: "#000" });
  }
    if (closing) { panel(90, 60, 120, 24, "dark"); text("가게 문을 닫는다", 150, 66, { align: "center", c: COL.brass3 }); }
    else if (S.tut >= 99 && nextIdx >= plan.length && custs.every((q) => !q) && button(6, 24, 74, 14, "문 닫기", { kind: "wood", size: "s" })) closeShop();
    if (drag && drag.live) { x.globalAlpha = 0.9; x.drawImage(icon(drag.id), Math.round(G.input.x - 8), Math.round(G.input.y - 8)); x.globalAlpha = 1; }
    if (!paused) tutorialDraw();
  },
};

// ---------------------------------------------------------------- customers
function portraitOf(c) { const k = c.who.id; return (portraits[k] ??= portrait(c.who.look, k.length)); }
function arrive(p, slot) {
  const who = PEOPLE.find((q) => q.id === p.who) ?? PEOPLE[0];
  const want = ITEMS[p.want];
  const pat = (S.tut < 99 ? 999 : Math.max(48, 78 - S.day * 1.5)) * (has("bell") ? 1.2 : 1);
  const c = { who, want: p.want, line: want.req[p.line % want.req.length], pat, max: pat, state: "enter", t: 0 };
  custs[slot] = c;
  audio.sfx("door", 0.7);
  if (!known(p.want) && !S.hinted.includes(p.want)) S.hinted.push(p.want);
  say(c, c.line, 7);
}
function say(c, s, t = 4.5) { dialog = { who: c.who.name, s, t }; }
function card(c, i) {
  const cx = SHOP.customersX[i], X = cx - 46, Y = 22, it = ITEMS[c.want], kn = known(c.want);
  panel(X, Y, 92, 30, "paper");
  G.ctx.drawImage(kn ? icon(c.want) : iconShadow(c.want), X + 4, Y + 4);
  text(kn ? it.name : "모르는 처방", X + 22, Y + 4, { size: "s", c: kn ? COL.dark : "#7a5030", sh: null, bold: kn });
  text(`${it.value} 은화`, X + 22, Y + 15, { size: "s", c: "#6a5a3a", sh: null });
  const v = c.pat / c.max;
  if (S.tut >= 99) bar(X + 4, Y + 24, 84, 4, v, v < 0.2 ? COL.red : v < 0.5 ? "#c8a040" : COL.green, "#b8a07a");
  if (v < 0.2 && S.tut >= 99 && Math.floor(G.t * 4) % 2) rect(X, Y, 92, 1, COL.red);
}
function deliver(i, id) {
  const c = custs[i];
  if (!c || c.state !== "wait") return false;
  if (ITEMS[id].kind !== "potion") { toast("손님은 물약을 원한다."); audio.sfx("wrong"); return false; }
  if (id !== c.want) { audio.sfx("wrong"); say(c, WRONG[(G.t * 3 | 0) % 3]); c.pat = Math.max(1, c.pat - c.max * 0.1); return false; }
  take(id);
  const base = ITEMS[id].value, tip = S.tut < 99 ? 0 : Math.floor(base * 0.5 * (c.pat / c.max));
  S.silver += base + tip; S.earned += base + tip; S.today.income += base + tip; S.served++; S.today.served++;
  c.state = "happy"; c.t = 0;
  audio.sfx("coin");
  fx.add(coins, { x: SHOP.customersX[i], y: SHOP.counterY + 2, count: 3 + Math.min(5, Math.floor((base + tip) / 30)) }, 1);
  say(c, THANKS[(S.served * 7) % THANKS.length], 3);
  toast(`+${base}${tip ? ` (+${tip} 사례)` : ""} 은화`, COL.gold);
  if (sel === id && count(id) <= 0) sel = null;
  if (S.tut === 8) { S.tut = 9; setTimeout(() => arrive(tutQueue.shift() ?? { want: "cough", who: "fisher", line: 0 }, 1), 900); }
  else if (S.tut === 11) S.tut = 12;
  save();
  return true;
}
function closeShop() {
  if (closing) return;
  closing = true; closeT = 0;
  for (const [i, c] of custs.entries()) if (c && c.state === "wait") { c.state = "leave"; c.t = 0; S.missed++; S.today.missed++; }
}

// ---------------------------------------------------------------- stations
function put(where, id) {
  const it = ITEMS[id];
  if (!id || count(id) <= 0) return false;
  if (where === "mortar" || where === "alembic") {
    const s = st[where], table = where === "mortar" ? MORTAR : ALEMBIC;
    if (s.id) { toast("아직 작업 중이다."); return false; }
    if (!table[id]) { audio.sfx("wrong"); toast(where === "mortar" ? `${it.name}은(는) 빻을 수 없다.` : `${it.name}은(는) 증류할 수 없다.`); return false; }
    take(id); s.id = id; s.t = 0; s.dur = (where === "mortar" ? 2.4 : 3.2) * workMul();
    audio.sfx("plop");
    if (where === "alembic") { audio.sfx("distill"); dripFx = fx.add(drip, { x: SHOP.alembic.x + 35, y: 221, fall: 9, palette: ramp4(ITEMS[table[id]].c).concat("#ffffff").slice(0, 5) }, 1); }
    if (sel === id && count(id) <= 0) sel = null;
    return true;
  }
  const c = st.cauldron;
  if (c.on) { toast("가마솥이 끓고 있다."); return false; }
  if (c.ins.length >= slots()) { toast(slots() < 3 ? "투입구가 두 개뿐이다." : "투입구가 가득 찼다."); return false; }
  take(id); c.ins.push(id);
  audio.sfx("plop");
  sim.set("palette", liquidRamp(c.ins));
  if (sel === id && count(id) <= 0) sel = null;
  return true;
}
function finishStation(k) {
  const s = st[k], out = (k === "mortar" ? MORTAR : ALEMBIC)[s.id];
  s.id = null;
  if (k === "alembic" && dripFx) { dripFx.stop(); dripFx = null; }
  produce(out, k === "mortar" ? SHOP.mortar.x : SHOP.alembic.x);
}
function brew() {
  const c = st.cauldron;
  if (c.on || c.ins.length < 2) return;
  c.on = true; c.t = 0; c.dur = 3 * workMul();
  audio.sfx("stir");
  sim.set("heat", 1.1);
}
function finishBrew() {
  const c = st.cauldron, out = recipeFor(c.ins);
  const ins = c.ins;
  c.on = false; c.ins = []; sim.set("heat", 0.45);
  if (!out) {
    fx.add(smoke, { x: SHOP.cauldron.x, y: SHOP.cauldron.y }, 1);
    audio.sfx("fail"); shake(1.5, 0.2);
    toast("조합에 실패했다. 검은 찌꺼기만 남았다.", COL.red);
    sim.set("palette", liquidRamp(null));
    produce("c_sludge", SHOP.cauldron.x, true);
    return;
  }
  fx.add(burst, { x: SHOP.cauldron.x, y: SHOP.cauldron.y, width: 22, palette: [...ramp4(ITEMS[out].c), "#fff8f0"].slice(0, 5) }, 1);
  const els = ins.flatMap((i) => ITEMS[i].el ?? []);
  const lead = els.find((e) => e !== "water" && e !== "life") ?? els[0] ?? "water";
  audio.sfx(ITEMS[out].vessel === "bomb" ? "boom" : lead);
  sim.set("palette", liquidRamp(null));
  produce(out, SHOP.cauldron.x);
}
function produce(id, x, failed) {
  give(id);
  if (id === "stone") S.stone = true;
  const fresh = know(id);
  tab = tabOf(ITEMS[id]); sel = id; pageN = 0;
  if (!failed) toast(`${ITEMS[id].name} 완성`, COL.brass3);
  // the tutorial follows what was made
  if (S.tut === 7 && id === "heal") S.tut = 8;
  if (S.tut === 9 && id === "p_herb") S.tut = 10;
  if (S.tut === 10 && id === "cough") S.tut = 11;
  if (S.tut === 12 && id === "e_light") S.tut = 13;
  save();
  if (fresh) discovery(id);
}
function liquidRamp(ins) {
  if (!ins || !ins.length) return ["#140c0a", "#2a1812", "#4a2a1a", "#6a3a22", "#8a5030", "#b0703a"];
  const cols = ins.map((i) => ITEMS[i].c);
  const r = ramp4(cols[cols.length - 1]);
  return ["#0e0a0c", r[0], r[1], r[2], r[3], "#fff4e0"];
}

function stationUI() {
  // mortar
  const sm = st.mortar, sa = st.alembic, sc = st.cauldron;
  slotBox(SLOT.mortar, sm.id, sm.id ? sm.t / sm.dur : 0, "절구");
  slotBox(SLOT.alembic, sa.id, sa.id ? sa.t / sa.dur : 0, "증류기");
  const n = slots(), x0 = SHOP.cauldron.x - (n * 26) / 2;
  for (let i = 0; i < n; i++) slotBox([x0 + i * 26 + 1, 134, 24, 24], sc.ins[i], sc.on ? sc.t / sc.dur : 0, null);
  text("가마솥", SHOP.cauldron.x, 122 + 38, { align: "center", size: "s", c: COL.dim });
  if (sc.ins.length >= 2 && !sc.on) {
    if (button(SHOP.cauldron.x - 26, 173, 52, 15, "끓이기", { size: "s", sfx: "click" })) brew();
  } else if (sc.on) bar(SHOP.cauldron.x - 26, 177, 52, 6, sc.t / sc.dur, COL.brass2);
}
function slotBox(R, id, prog, label) {
  const [x, y, w, h] = R, hot = hover(R) && (sel || drag?.live);
  rect(x - 1, y - 1, w + 2, h + 2, hot ? COL.brass2 : COL.ink);
  rect(x, y, w, h, "#1a1210");
  rect(x + 1, y + 1, w - 2, 1, "#0a0606");
  if (id) G.ctx.drawImage(icon(id), x + 4, y + 4);
  if (prog > 0) { rect(x, y + h - 3, w, 3, COL.ink); rect(x, y + h - 3, w * prog, 3, COL.brass2); }
  if (label) text(label, x + w / 2, y + h + 2, { align: "center", size: "s", c: COL.dim });
}

// ---------------------------------------------------------------- the shelf
function shelfItems() {
  return ITEM_LIST.filter((it) => tabOf(it) === tab && (it.free || count(it.id) > 0));
}
function cellRect(i) { const k = i % 30; return [306 + (k % 6) * 28, 42 + Math.floor(k / 6) * 28, 24, 24]; }
function shelf() {
  panel(300, 19, 180, 251, "wood");
  TABS.forEach((t, i) => {
    const R = [304 + i * 58, 23, 56, 15], on = tab === i, hot = hover(R);
    rect(R[0], R[1], R[2], R[3], COL.ink);
    rect(R[0] + 1, R[1] + 1, R[2] - 2, R[3] - 1, on ? COL.wood3 : hot ? COL.wood2 : COL.wood1);
    if (on) rect(R[0] + 1, R[1] + 1, R[2] - 2, 1, COL.brass2);
    text(t, R[0] + R[2] / 2, R[1] + 2, { align: "center", size: "s", c: on ? COL.brass3 : COL.dim });
    if (clicked(R)) { tab = i; pageN = 0; audio.sfx("tab"); }
  });
  const list = shelfItems(), pages = Math.max(1, Math.ceil(list.length / 30));
  pageN = Math.min(pageN, pages - 1);
  list.slice(pageN * 30, pageN * 30 + 30).forEach((it, i) => {
    const R = cellRect(i);
    cell(R[0], R[1], it.id, count(it.id), { selected: sel === it.id });
  });
  if (!list.length) text("비어 있다", 390, 100, { align: "center", size: "s", c: COL.dim });
  if (pages > 1) {
    if (button(306, 182, 24, 12, "◀", { kind: "wood", size: "s", sfx: "tab" })) pageN = (pageN + pages - 1) % pages;
    text(`${pageN + 1}/${pages}`, 390, 182, { align: "center", size: "s", c: COL.dim });
    if (button(450, 182, 24, 12, "▶", { kind: "wood", size: "s", sfx: "tab" })) pageN = (pageN + 1) % pages;
  }
  // what's selected
  panel(304, 198, 172, 68, "paper");
  if (sel) {
    const it = ITEMS[sel];
    text(it.name, 310, 202, { bold: true, c: COL.dark, sh: null });
    const tag = it.kind === "potion" ? `${it.value} 은화` : (it.el ?? []).map((e) => ELEMENTS[e].full).join(" · ");
    text(tag, 470, 203, { size: "s", align: "right", c: "#7a5a30", sh: null });
    text(it.desc, 310, 218, { size: "s", c: "#3a2614", sh: null, maxW: 160, lh: 12 });
    const uses = [MORTAR[sel] && "절구", ALEMBIC[sel] && "증류기"].filter(Boolean);
    if (uses.length) text(`${uses.join(", ")}에 쓸 수 있다`, 310, 254, { size: "s", c: "#7a6040", sh: null });
  } else text("선반에서 재료를 고른 뒤\n절구, 가마솥, 증류기나\n손님을 누른다. 끌어다 놓아도 된다.", 310, 204, { size: "s", c: "#5a4430", sh: null, lh: 13 });
}

// ---------------------------------------------------------------- input
function targetAt(x, y) {
  for (const k of ["mortar", "alembic"]) {
    const R = SLOT[k];
    if (inRect(x, y, [R[0] - 6, R[1] - 4, R[2] + 12, 120])) return k;
  }
  if (inRect(x, y, [SHOP.cauldron.x - 46, 130, 92, 130])) return "cauldron";
  for (let i = 0; i < 3; i++) if (custs[i] && inRect(x, y, [SHOP.customersX[i] - 46, 20, 92, 84])) return i;
  return null;
}
function handleInput() {
  const I = G.input;
  if (closing) return;
  // drag out of the shelf
  if (I.pressed && I.x >= 300) {
    const list = shelfItems().slice(pageN * 30, pageN * 30 + 30);
    const i = list.findIndex((_, k) => inRect(I.x, I.y, cellRect(k)));
    if (i >= 0) drag = { id: list[i].id, live: false };
  }
  if (drag && I.down && I.moved) drag.live = true;
  if (I.released && drag) {
    const d = drag; drag = null;
    if (d.live) {
      const tg = targetAt(I.x, I.y);
      if (tg === null) return;
      I.consumed = true;
      if (typeof tg === "number") deliver(tg, d.id); else { put(tg, d.id); tutorialPut(); }
      return;
    }
    // a plain click on a shelf cell selects
    if (I.x >= 300) { sel = d.id; audio.sfx("pick"); I.consumed = true; return; }
  }
  if (I.released && !I.moved && !I.consumed && I.x < 300 && I.y > 19) {
    // clicks on the work area
    const n = slots(), x0 = SHOP.cauldron.x - (n * 26) / 2, c = st.cauldron;
    for (let i = 0; i < n; i++) if (inRect(I.x, I.y, [x0 + i * 26 + 1, 134, 24, 24]) && c.ins[i] && !c.on && !sel) { give(c.ins[i]); c.ins.splice(i, 1); audio.sfx("pick"); sim.set("palette", liquidRamp(c.ins)); return; }
    const tg = targetAt(I.x, I.y);
    if (tg === null) { sel = null; return; }
    if (typeof tg === "number") {
      if (sel && ITEMS[sel].kind === "potion") deliver(tg, sel);
      else { const q = custs[tg]; if (q) say(q, q.line, 6); }
      return;
    }
    if (sel) { put(tg, sel); tutorialPut(); }
  }
}
function toast(s, c) { toasts.unshift({ s, t: 2, c }); toasts = toasts.slice(0, 3); }

// ---------------------------------------------------------------- the first day, step by step
function tutorialPut() {
  const c = st.cauldron.ins;
  if (S.tut === 5 && c.includes("herb")) S.tut = 6;
  if (S.tut === 6 && c.includes("herb") && c.includes("water")) S.tut = 7;
}
function shelfCellOf(id) {
  const it = ITEMS[id];
  if (tab !== tabOf(it)) return [304 + tabOf(it) * 58, 23, 56, 15];
  const i = shelfItems().findIndex((q) => q.id === id) % 30;
  return i >= 0 ? cellRect(i) : null;
}
const CAUL = () => [SHOP.cauldron.x - (slots() * 26) / 2, 134, slots() * 26, 24];
function tutorialDraw() {
  if (S.tut < 5 || S.tut >= 99) return;
  // the lesson never runs out of what it asks for
  for (const id of ["herb", "honey", "moonflower"]) if (count(id) < 1 && !st.cauldron.ins.includes(id)) give(id);
  const sign = { sign: "— 스승의 수기" };
  const N = (s) => note(302, 0, 176, s, { ...sign, bottom: 268 });
  const step = S.tut;
  if (step === 5) { pointAt(sel === "herb" ? CAUL() : shelfCellOf("herb")); N("손님이 상처 팅크를 찾는다. 처방은 약쑥과 우물물.\n선반의 약쑥을 눌러 고른 뒤, 가마솥을 눌러 넣어라."); }
  else if (step === 6) { pointAt(sel === "water" ? CAUL() : shelfCellOf("water")); N("우물물은 얼마든지 쓸 수 있다. 같은 방법으로 가마솥에 넣어라.\n끌어다 놓아도 된다."); }
  else if (step === 7) { if (!st.cauldron.on) pointAt([SHOP.cauldron.x - 26, 173, 52, 15]); N("'끓이기'를 눌러라. 들어간 순서는 상관없다."); }
  else if (step === 8) { pointAt(sel === "heal" ? [SHOP.customersX[1] - 22, 54, 44, 50] : shelfCellOf("heal")); N("완성된 팅크를 손님에게 건넨다.\n물약을 고른 뒤 손님을 누르거나, 손님에게 끌어다 놓아라."); }
  else if (step === 9) { pointAt(sel === "herb" ? SLOT.mortar : shelfCellOf("herb")); N("진해 시럽은 꿀과 약쑥 '가루'로 만든다.\n약쑥을 절구에 넣으면 가루가 된다."); }
  else if (step === 10) { const need = st.cauldron.ins.includes("honey") ? "p_herb" : "honey"; pointAt(st.cauldron.ins.length >= 2 ? [SHOP.cauldron.x - 26, 173, 52, 15] : sel === need ? CAUL() : shelfCellOf(need)); N("꿀과 약쑥 가루를 가마솥에 넣고 끓여라."); }
  else if (step === 11) { pointAt(sel === "cough" ? [SHOP.customersX[1] - 22, 54, 44, 50] : shelfCellOf("cough")); N("시럽을 손님에게 건네라."); }
  else if (step === 12) { pointAt(st.alembic.id ? SLOT.alembic : sel === "moonflower" ? SLOT.alembic : shelfCellOf("moonflower")); N("증류기는 재료에서 성질만 뽑아낸다.\n월하초를 증류기에 올려 보아라. 빛의 정수가 나온다."); }
  else if (step === 13) {
    pointAt([410, 3, 30, 12]);
    N("모르는 처방을 찾는 손님도 온다. 그럴 땐 '수기'를 펼쳐라.\n손님의 말에서 얻은 단서가 적혀 있다.");
    if (G.input.released && inRect(G.input.x, G.input.y, [410, 3, 30, 12])) S.tut = 14;
  } else if (step === 14 && !G.modal) {
    const h = N("이제 가게 문을 연다. 해가 지기 전까지 손님을 받아라.\n길드에 갚을 빚도 잊지 말 것.");
    pointAt([350, 268 - h - 22, 80, 16]);
    if (button(350, 268 - h - 22, 80, 16, "문 열기", { size: "s" })) { S.tut = 99; save(); }
  }
}
