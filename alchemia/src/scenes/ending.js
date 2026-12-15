// The end of the Great Work.
import { G, text, go, fx } from "../engine.js";
import { button, COL } from "../ui.js";
import { audio } from "../audio.js";
import { STORY } from "../data.js";
import { S, save } from "../state.js";
import { bigIcon } from "../art/icons.js";
import * as sigil from "../fx/alchemy/title-sigil.js";
import { ashField } from "./common.js";

let i = 0, t = 0, ash;
export const ending = {
  enter() {
    i = 0; t = 0;
    fx.add(sigil, { x: 240, y: 96, radius: 70, palette: ["#1a0a0c", "#3a1418", "#6a2228", "#a83a3a", "#e87a6a", "#ffe0d0"] }, 0);
    ash = ashField(40, 0, 0, 480, 270, 4);
    audio.play("ending");
  },
  draw(dt) {
    t += dt;
    G.ctx.fillStyle = "#0c0608"; G.ctx.fillRect(0, 0, 480, 270);
    fx.render(0);
    ash(dt, "#5a4a44");
    G.ctx.drawImage(bigIcon("stone", 3), 240 - 24, 96 - 24);
    const done = i >= STORY.ending.length;
    if (!done) {
      text(STORY.ending[i], 240, 160, { align: "center", c: "#e8d8c0", alpha: Math.min(1, t), maxW: 400, lh: 18 });
      text("화면을 눌러 계속", 470, 256, { align: "right", size: "s", c: "#5a4a44" });
      if (t > 0.6 && G.input.released && !G.input.moved) { i++; t = 0; audio.sfx("next"); }
      return;
    }
    text("ALCHEMIA", 240, 150, { align: "center", bold: true, size: "l", c: COL.brass3 });
    text(`${S.day}일 동안 ${S.served}명의 손님을 맞았다. 발견한 처방 ${S.known.length}가지.`, 240, 172, { align: "center", size: "s", c: COL.text });
    if (button(130, 200, 100, 18, "계속 운영하기")) { S.ending = true; save(); go("store"); }
    if (button(250, 200, 100, 18, "타이틀로", { kind: "wood" })) { S.ending = true; save(); go("title"); }
  },
};
