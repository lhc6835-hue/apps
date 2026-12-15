// The morning: a parchment map of the country round Orben. Pick a gathering ground, or go straight to the shop.
import { G, text, go, hover, clicked, measure } from "../engine.js";
import { button, COL, rect, panel, pointAt, note } from "../ui.js";
import { audio } from "../audio.js";
import { mapBg, MAP_POS, CITY_POS } from "../art/world.js";
import { icon, iconShadow } from "../art/icons.js";
import { PLACES, ITEMS } from "../data.js";
import { S, save, known, has } from "../state.js";
import { topBar, journalPage } from "./common.js";

let bg = null, sel = null;
export function newDay() {
  if (S.today?.day === S.day) return false;
  S.today = { day: S.day, gathers: 0, income: 0, served: 0, missed: 0 };
  save();
  return true;
}
export const map = {
  enter() {
    bg ??= mapBg();
    sel = null;
    audio.play("market");
    if (newDay() && S.day === 2 && !S.journal.includes(5)) { S.journal.push(5); journalPage(5); }
  },
  draw() {
    G.ctx.drawImage(bg, 0, 0);
    const tut = S.tut === 1;
    const maxG = has("expedition") ? 2 : 1;
    const left = maxG - S.today.gathers;
    // the city
    const [cx, cy] = CITY_POS;
    rect(cx - 9, cy - 8, 19, 12, "#5a4030"); rect(cx - 8, cy - 7, 17, 10, "#8a6a4a");
    for (const [dx, h] of [[-6, 7], [-1, 11], [4, 8]]) { rect(cx + dx, cy - h, 4, h - 6, "#4a3424"); rect(cx + dx + 1, cy - h - 2, 2, 2, "#4a3424"); }
    G.ctx.fillStyle = "rgba(222,206,168,0.72)"; G.ctx.fillRect(cx - 30, cy + 7, 60, 26);
    text("오르벤", cx, cy + 8, { align: "center", size: "s", c: "#3a2614", sh: null, bold: true });
    text("스승의 공방", cx, cy + 20, { align: "center", size: "s", c: "#6a5030", sh: null });
    // the grounds
    for (const pl of PLACES) {
      const [mx, my] = MAP_POS[pl.id], open = pl.day <= S.day;
      const R = [mx - 12, my - 12, 24, 24], hot = hover(R);
      // a wax seal with the ground's best-known find
      rect(mx - 10, my - 9, 20, 18, COL.ink); rect(mx - 9, my - 10, 18, 20, COL.ink);
      const wax = !open ? "#5a5048" : hot || sel === pl.id ? "#a83a2a" : "#7a2a22";
      rect(mx - 9, my - 8, 18, 16, wax); rect(mx - 8, my - 9, 16, 18, wax);
      rect(mx - 8, my - 8, 16, 1, "rgba(255,200,180,0.25)");
      const show = pl.items[0][0];
      G.ctx.drawImage(open ? icon(show) : iconShadow(show), mx - 8, my - 8);
      // a faded paper patch keeps labels legible over the sea hatching
      const lw = Math.ceil(Math.max(measure(pl.name, "s", open), open ? 0 : measure(`${pl.day}일차부터`, "s"))) + 6;
      G.ctx.fillStyle = "rgba(222,206,168,0.72)"; G.ctx.fillRect(Math.round(mx - lw / 2), my + 11, lw, open ? 13 : 25);
      text(pl.name, mx, my + 12, { align: "center", size: "s", c: open ? "#2a1a0e" : "#6a5a48", sh: null, bold: open });
      if (!open) text(`${pl.day}일차부터`, mx, my + 24, { align: "center", size: "s", c: "#7a5a3a", sh: null });
      if (open && clicked(R) && (!tut || pl.id === "hill")) { sel = pl.id; audio.sfx("pick"); }
    }
    // details of the chosen ground
    if (sel) {
      const pl = PLACES.find((p) => p.id === sel);
      panel(300, 196, 172, 66, "paper");
      text(pl.name, 308, 202, { bold: true, c: COL.dark, sh: null });
      text(pl.desc, 308, 218, { size: "s", c: "#4a3420", sh: null, maxW: 158, lh: 12 });
      pl.items.slice(0, 5).forEach(([id], i) => G.ctx.drawImage(known(id) ? icon(id) : iconShadow(id), 466 - (Math.min(5, pl.items.length) - i) * 17, 199));
      if (left > 0 && button(390, 244, 76, 14, "채집하러 가기", { size: "s" })) { S.today.gathers++; save(); go("gather", sel); }
    }
    topBar({ codex: !tut });
    text(left > 0 ? `오늘 갈 수 있는 채집터: ${left}곳` : "오늘은 더 나갈 시간이 없다.", 8, 24, { size: "s", c: "#3a2614", sh: null });
    if (!tut && button(8, 244, 110, 18, left > 0 ? "곧장 가게 열기" : "가게 열기", { kind: left > 0 ? "wood" : "brass" })) go("shop");
    if (tut) {
      const [hx, hy] = MAP_POS.hill;
      pointAt(sel ? [390, 244, 76, 14] : [hx - 12, hy - 12, 24, 24]);
      if (sel) note(300, 0, 172, "'채집하러 가기'를 누른다.", { sign: "— 스승의 수기", bottom: 192 });
      else note(200, 0, 270, "재료는 직접 구해야 한다.\n먼저 도시 북쪽의 '바람 언덕'을 눌러 보자.", { sign: "— 스승의 수기", bottom: 266 });
    }
  },
};
