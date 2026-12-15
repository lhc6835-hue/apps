// Pieces several screens share: falling ash, the top bar, modals (confirm, journal page, discovery, the codex).
import { G, text, clicked, hover, fx, dropText, measure, wrap } from "../engine.js";
import { panel, button, cell, rect, COL, soundToggles, silverIcon, bar } from "../ui.js";
import { audio } from "../audio.js";
import { S, known, rank, nextDue, hintFor, save } from "../state.js";
import { ITEMS, ITEM_LIST, JOURNAL, ELEMENTS, MORTAR, ALEMBIC } from "../data.js";
import { icon, iconShadow, bigIcon } from "../art/icons.js";
import * as rays from "../fx/alchemy/discovery-rays.js";

// ---------------------------------------------------------------- ash
export function ashField(n, x0, y0, w, h, seed = 1) {
  const flakes = Array.from({ length: n }, (_, i) => ({ x: x0 + ((i * 97 + seed * 13) % w), y: y0 + ((i * 53) % h), s: 4 + (i % 5) * 2, ph: i * 1.7 }));
  return (dt, col = "#8a8480", clip = null) => {
    for (const f of flakes) {
      f.y += f.s * dt; f.x += Math.sin(G.t * 0.8 + f.ph) * 6 * dt;
      if (f.y > y0 + h) { f.y = y0; f.x = x0 + Math.random() * w; }
      if (clip && (f.x < clip[0] || f.x >= clip[0] + clip[2] || f.y < clip[1] || f.y >= clip[1] + clip[3])) continue;
      rect(f.x | 0, f.y | 0, 1, 1, col);
    }
  };
}

// ---------------------------------------------------------------- top bar
const DAYW = ["", "월", "화", "수", "목", "금", "토", "일"];
export function topBar(o = {}) {
  rect(0, 0, 480, 18, "#120c0e"); rect(0, 18, 480, 1, COL.brass0);
  text(`${S.day}일차`, 6, 3, { bold: true, c: COL.brass3 });
  let x = 52;
  if (o.clock != null) {
    const mins = 9 * 60 + Math.floor(o.clock * 9 * 60);
    const hh = Math.floor(mins / 60), mm = mins % 60;
    text(`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`, x, 3, { c: o.clock > 0.88 ? COL.red : COL.text });
    x += 46;
  }
  silverIcon(x, 6); text(String(S.silver), x + 10, 3, { c: "#dfe3ea" }); x += 10 + measure(String(S.silver)) + 12;
  const due = nextDue();
  if (due) { text(`납부 ${due.day}일차 · ${due.amount}`, x, 4, { size: "s", c: due.day - S.day <= 1 ? COL.red : COL.dim }); x += measure(`납부 ${due.day}일차 · ${due.amount}`, "s") + 12; }
  if (S.strikes) text(`경고 ${S.strikes}/3`, x, 4, { size: "s", c: COL.red });
  text(rank().name, 404, 4, { size: "s", c: COL.brass2, align: "right" });
  let bx = 410;
  if (o.codex !== false) {
    const R = [bx, 3, 30, 12];
    rect(bx, 3, 30, 12, COL.ink); rect(bx + 1, 4, 28, 10, hover(R) ? COL.wood3 : COL.wood2);
    text("수기", bx + 15, 4, { size: "s", align: "center", c: COL.brass3 });
    if (clicked(R)) { audio.sfx("book"); openCodex(); }
  }
  soundToggles(446, 3);
}

// ---------------------------------------------------------------- modals
export function confirm(msg, yes, no = null, labels = ["예", "아니오"]) {
  G.modal = {
    draw() {
      dim();
      panel(110, 86, 260, 96, "paper");
      text(msg, 240, 102, { align: "center", c: COL.dark, sh: null, maxW: 230 });
      if (button(130, 150, 100, 18, labels[0])) { G.modal = null; yes(); }
      if (button(250, 150, 100, 18, labels[1], { kind: "wood" }) || G.input.key === "Escape") { G.modal = null; no?.(); }
    },
  };
}
export function dim(a = 0.6) { G.ctx.fillStyle = `rgba(6,4,8,${a})`; G.ctx.fillRect(0, 0, 480, 270); }

// a page of the master's journal
export function journalPage(id, then) {
  const pg = JOURNAL[id];
  audio.sfx("book");
  G.modal = {
    draw() {
      dim(0.7);
      panel(90, 26, 300, 218, "paper");
      // ruled lines and a stain
      for (let y = 60; y < 226; y += 14) rect(104, y, 272, 1, "#d2c09a");
      rect(330, 180, 30, 20, "rgba(120,90,50,0.12)");
      text("스승의 수기", 240, 36, { align: "center", size: "s", c: "#7a5a3a", sh: null });
      text(pg.title, 240, 48, { align: "center", bold: true, c: COL.dark, sh: null });
      text(pg.text, 106, 70, { c: "#3a2614", sh: null, maxW: 268, lh: 14, size: "s" });
      if (button(190, 220, 100, 18, "덮기", { sfx: "next" }) || G.input.key === "Escape" || G.input.key === "Enter") { G.modal = null; save(); then?.(); }
    },
  };
}

// the light that opens behind something made for the first time
export function discovery(id, then) {
  const it = ITEMS[id];
  audio.sfx("discover");
  const ray = fx.add(rays, { x: 240, y: 112, palette: ["#3a2a10", "#7a5a20", "#c89a3a", "#f0d080", "#fff6dc"], seed: id.length }, 9);
  let t = 0;
  G.modal = {
    draw(dt) {
      t += dt;
      dim(0.72);
      fx.render(9);
      G.ctx.drawImage(bigIcon(id, 3), 240 - 24, 112 - 24);
      text("새로운 발견", 240, 40, { align: "center", size: "s", c: COL.brass2 });
      text(it.name, 240, 150, { align: "center", bold: true, size: "l", c: COL.brass3 });
      text(it.desc, 240, 172, { align: "center", size: "s", c: COL.text, maxW: 260 });
      const kind = { potion: "물약", powder: "가루", essence: "정수", compound: "화합물", raw: "재료" }[it.kind];
      text(`${kind}${it.value ? ` · 시세 ${it.value} 은화` : ""}`, 240, 200, { align: "center", size: "s", c: COL.dim });
      if (t > 0.6 && (button(190, 222, 100, 18, "기록하기", { sfx: "book" }) || G.input.key === "Enter" || G.input.key === "Escape")) { ray.kill(); G.modal = null; then?.(); }
    },
  };
}

// ---------------------------------------------------------------- the codex: every recipe and the journal
const KIND = ["raw", "powder", "essence", "compound", "potion"];
const ORDER = [...ITEM_LIST].sort((a, b) => KIND.indexOf(a.kind) - KIND.indexOf(b.kind));
export function openCodex(onClose) {
  let tab = 0, sel = null, page = 0;
  G.modal = {
    draw() {
      dim(0.72);
      panel(16, 14, 448, 244, "wood");
      if (button(24, 20, 70, 16, "처방집", { kind: tab === 0 ? "brass" : "wood", size: "s", sfx: "tab" })) tab = 0;
      if (button(98, 20, 70, 16, "수기", { kind: tab === 1 ? "brass" : "wood", size: "s", sfx: "tab" })) tab = 1;
      text(`발견 ${S.known.length} / ${ITEM_LIST.length}`, 300, 23, { size: "s", c: COL.dim, align: "right" });
      if (button(420, 20, 36, 16, "닫기", { kind: "wood", size: "s" }) || G.input.key === "Escape") { G.modal = null; onClose?.(); return; }
      if (tab === 0) {
        // the grid: 14 x 8
        ORDER.forEach((it, i) => {
          const x = 24 + (i % 12) * 22, y = 42 + Math.floor(i / 12) * 21;
          const kn = known(it.id), hint = S.hinted.includes(it.id);
          rect(x, y, 20, 19, sel === it.id ? COL.brass2 : COL.ink);
          rect(x + 1, y + 1, 18, 17, kn ? "#2a1e18" : "#161012");
          G.ctx.drawImage(kn ? icon(it.id) : iconShadow(it.id), x + 2, y + 1);
          if (!kn && hint) rect(x + 15, y + 2, 3, 3, COL.gold);
          if (clicked([x, y, 20, 19])) { sel = it.id; audio.sfx("pick"); }
        });
        // details
        const X = 296, Y = 42;
        panel(X, Y, 160, 208, "paper");
        if (!sel) text("항목을 고르면 스승님의 기록이 펼쳐진다.", X + 8, Y + 10, { size: "s", c: COL.dark, sh: null, maxW: 144 });
        else {
          const it = ITEMS[sel], kn = known(sel);
          G.ctx.drawImage(kn ? bigIcon(sel, 2) : iconShadow(sel), X + 8, Y + 8, 32, 32);
          text(kn ? it.name : "???", X + 46, Y + 10, { bold: true, c: COL.dark, sh: null });
          const kind = { potion: "물약", powder: "가루", essence: "정수", compound: "화합물", raw: "재료" }[it.kind];
          text(kind + (it.value ? ` · ${it.value} 은화` : ""), X + 46, Y + 26, { size: "s", c: "#6a5030", sh: null });
          let y = Y + 48;
          if (kn) y += text(it.desc, X + 8, y, { size: "s", c: "#3a2614", sh: null, maxW: 144, lh: 13 }) + 6;
          const how = recipeText(sel, kn);
          if (how) { text("만드는 법", X + 8, y, { size: "s", bold: true, c: "#5a3a1a", sh: null }); y += 14; text(how, X + 8, y, { size: "s", c: "#3a2614", sh: null, maxW: 144, lh: 13 }); }
        }
      } else {
        JOURNAL.forEach((pg, i) => {
          const have = S.journal.includes(pg.id), y = 42 + i * 24;
          const R = [24, y, 140, 20];
          rect(24, y, 140, 20, page === i ? COL.brass1 : COL.ink); rect(25, y + 1, 138, 18, have ? COL.wood2 : "#161012");
          text(have ? pg.title : "찢겨 나간 장", 32, y + 4, { size: "s", c: have ? COL.text : "#5a4a3a" });
          if (have && clicked(R)) { page = i; audio.sfx("next"); }
        });
        panel(172, 42, 284, 208, "paper");
        const pg = JOURNAL[page];
        if (S.journal.includes(pg.id)) {
          text(pg.title, 314, 52, { bold: true, align: "center", c: COL.dark, sh: null });
          text(pg.text, 182, 74, { size: "s", c: "#3a2614", sh: null, maxW: 264, lh: 14 });
        }
      }
    },
  };
}

function recipeText(id, kn) {
  const it = ITEMS[id];
  const nm = (x) => (known(x) ? ITEMS[x].name : "???");
  if (it.kind === "raw") return it.free ? "우물에서 얼마든지 길어 온다." : "채집터에서 구한다.";
  const fromM = Object.entries(MORTAR).filter(([, v]) => v === id).map(([k]) => k);
  const fromA = Object.entries(ALEMBIC).filter(([, v]) => v === id).map(([k]) => k);
  if (fromM.length) return `절구에 ${kn ? fromM.map(nm).join(", ") : "무언가"}을(를) 빻는다.`;
  if (fromA.length) return `증류기에 ${kn ? fromA.map(nm).join(", ") : "무언가"}을(를) 올린다.`;
  if (id === "c_sludge") return "조합에 실패하면 남는다.";
  const ins = it.ins ?? (id === "c_brine" ? ["salt", "water"] : id === "c_powder" ? ["charcoal", "sulfur"] : null);
  if (!ins) return "";
  if (kn) return "가마솥에 " + ins.map((x) => ITEMS[x].name).join(" + ");
  if (S.hinted.includes(id)) {
    const h = hintFor(id);
    return `손님의 말로 미루어, '${ITEMS[ins[0]].name}'이(가) 들어가는 듯하다. 나머지는 ${ins.slice(1).map((x) => (ITEMS[x].el ?? []).map((e) => ELEMENTS[e].full).join("·") + " 성질의 " + kindName(ITEMS[x].kind)).join(", ")}.`;
  }
  return "아직 모르는 처방이다.";
}
const kindName = (k) => ({ raw: "재료", powder: "가루", essence: "정수", compound: "화합물", potion: "물약" }[k]);
