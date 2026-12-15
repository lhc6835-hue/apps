// The ironmonger's, after closing: tools that change how the work goes.
import { G, text, go } from "../engine.js";
import { button, COL, rect, panel, silverIcon } from "../ui.js";
import { audio } from "../audio.js";
import { UPGRADES } from "../data.js";
import { S, save, has, checkpoint } from "../state.js";
import { topBar } from "./common.js";

export const store = {
  enter() { audio.play("market"); },
  draw() {
    const x = G.ctx;
    x.fillStyle = "#1a1210"; x.fillRect(0, 0, 480, 270);
    for (let j = 24; j < 270; j += 6) rect(0, j, 480, 1, (j / 6) % 3 ? "#1e1612" : "#231a14");
    topBar({});
    text("도구 상점", 240, 24, { align: "center", bold: true, c: COL.brass3 });
    text("가게 문을 닫은 뒤, 철물점 영감이 등불을 켜 두었다.", 240, 40, { align: "center", size: "s", c: COL.dim });
    UPGRADES.forEach((u, i) => {
      const X = 12 + (i % 3) * 154, Y = 56 + Math.floor(i / 3) * 62, own = has(u.id), locked = u.needs && !has(u.needs);
      panel(X, Y, 148, 56, own ? "dark" : "wood");
      text(u.name, X + 8, Y + 6, { bold: true, c: own ? COL.dim : COL.brass3 });
      text(u.desc, X + 8, Y + 21, { size: "s", c: own ? "#7a6a5a" : COL.text, maxW: 132, lh: 11 });
      if (own) text("갖춤", X + 140, Y + 6, { size: "s", align: "right", c: COL.green });
      else if (locked) text("큰 바구니 먼저", X + 140, Y + 6, { size: "s", align: "right", c: COL.dim });
      else {
        silverIcon(X + 92, Y + 9); text(String(u.price), X + 102, Y + 6, { size: "s", c: S.silver >= u.price ? COL.text : COL.red });
        if (button(X + 116, Y + 4, 28, 14, "사기", { size: "s", disabled: S.silver < u.price, sfx: "buy" })) { S.silver -= u.price; S.ups.push(u.id); audio.sfx("unlock", 0.7); save(); }
      }
    });
    if (button(180, 244, 120, 18, "다음 날 아침으로", { sfx: "next" })) {
      S.day++; S.today = null;
      save();
      if (S.lastPaid) { checkpoint(); S.lastPaid = null; save(); }
      go("map");
    }
  },
};
