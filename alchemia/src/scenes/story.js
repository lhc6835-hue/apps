// Pages of story over black: the opening, the workshop seized.
import { G, text, go } from "../engine.js";
import { audio } from "../audio.js";
import { STORY } from "../data.js";
import { S, save, loadCheckpoint } from "../state.js";
import { ashField } from "./common.js";
import { button, COL } from "../ui.js";

let pages = [], i = 0, t = 0, kind = "intro", ash;
export const story = {
  enter(arg = "intro") {
    kind = arg; i = 0; t = 0;
    pages = arg === "seized" ? [STORY.seized] : STORY.intro;
    ash = ashField(50, 0, 0, 480, 270, 7);
    audio.play(arg === "seized" ? "evening" : "title");
    if (arg === "seized") audio.duck(true);
  },
  draw(dt) {
    t += dt;
    G.ctx.fillStyle = "#0a0608"; G.ctx.fillRect(0, 0, 480, 270);
    ash(dt, "#4a4440");
    const a = Math.min(1, t / 0.8);
    text(pages[i], 240, 110, { align: "center", c: "#d8c8a8", alpha: a, lh: 20, maxW: 400 });
    text(`${i + 1} / ${pages.length}`, 240, 238, { align: "center", size: "s", c: "#5a5048", alpha: a });
    if (kind === "seized") {
      if (t > 1 && button(160, 190, 160, 18, "마지막 납부일로 돌아가기")) { audio.duck(false); loadCheckpoint(); go("map"); }
      return;
    }
    if (t > 0.5 && (G.input.released && !G.input.moved || G.input.key === "Enter" || G.input.key === " ")) {
      audio.sfx("next");
      i++; t = 0;
      if (i >= pages.length) { i = pages.length - 1; S.tut = Math.max(S.tut, 1); save(); go("map"); }
    }
    text("화면을 눌러 계속", 470, 256, { align: "right", size: "s", c: "#5a5048", alpha: Math.min(1, t) });
  },
};
