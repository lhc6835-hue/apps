// The title: the logo over a slowly turning transmutation circle, ash falling, three choices.
import { G, text, fx, go } from "../engine.js";
import { button, COL, soundToggles, panel } from "../ui.js";
import { audio } from "../audio.js";
import { logo } from "../art/world.js";
import { hasSave, load, wipe, S, save, checkpoint } from "../state.js";
import { ashField, confirm, dim } from "./common.js";
import * as sigil from "../fx/alchemy/title-sigil.js";

let L = null, ash = null, credits = false;
export const title = {
  enter() {
    L ??= logo();
    ash = ashField(70, 0, 0, 480, 270, 3);
    fx.add(sigil, { x: 240, y: 100, radius: 86 }, 0);
    audio.play("title");
    credits = false;
  },
  draw(dt) {
    const x = G.ctx;
    // a dark room lit from below
    const g = x.createRadialGradient(240, 120, 10, 240, 120, 300);
    g.addColorStop(0, "#2a1c18"); g.addColorStop(1, "#0a0608");
    x.fillStyle = g; x.fillRect(0, 0, 480, 270);
    fx.render(0);
    ash(dt, "#6a625e");
    x.drawImage(L, 240 - Math.floor(L.width / 2), 62);
    // subtitle on a dark band, flanked by thin gilt rules
    const bg = x.createLinearGradient(140, 0, 340, 0);
    bg.addColorStop(0, "rgba(10,6,8,0)"); bg.addColorStop(0.5, "rgba(10,6,8,0.85)"); bg.addColorStop(1, "rgba(10,6,8,0)");
    x.fillStyle = bg; x.fillRect(140, 121, 200, 15);
    x.fillStyle = "#8a6a3a"; x.fillRect(176, 128, 26, 1); x.fillRect(278, 128, 26, 1);
    x.fillStyle = "#d8b070"; x.fillRect(203, 127, 2, 3); x.fillRect(275, 127, 2, 3);
    text("연금술 공방", 240, 123, { align: "center", size: "s", c: "#d8bc88", sh: "#000" });
    let y = 158;
    const cont = hasSave();
    if (cont && button(180, y, 120, 18, "이어하기")) { load(); go(S.tut < 99 && S.day === 1 ? "story" : "map"); }
    if (cont) y += 22;
    if (button(180, y, 120, 18, "새로 시작", { kind: cont ? "wood" : "brass" })) {
      const begin = () => { wipe(); save(); checkpoint(); go("story", "intro"); };
      if (cont) confirm("지금까지의 기록을 지우고\n처음부터 시작할까요?", begin); else begin();
    }
    y += 22;
    if (button(180, y, 120, 18, "출처", { kind: "wood" })) credits = true;
    soundToggles(446, 6);
    text("음악·효과음 OpenGameArt.org (CC0) · 글꼴 Galmuri (OFL) · pixelfx (MIT)", 474, 257, { align: "right", size: "s", c: "#6a5e54", sh: null });
    if (credits) {
      G.modal = {
        draw() {
          dim(0.75);
          panel(40, 20, 400, 230, "paper");
          text("출처", 240, 30, { align: "center", bold: true, c: COL.dark, sh: null });
          const lines = [
            "[음악] OpenGameArt.org · CC0",
            "Lament for a Warrior's Soul, The Old Tower Inn, Market Day,",
            "Exploration, Harvest Season, Victory / Defeat Theme — RandomMind",
            "Dark Forest Theme — cynicmusic · Lush Mossy Grotto — Tarush Singhal",
            "",
            "[효과음] OpenGameArt.org · CC0",
            "100 CC0 SFX, 80 CC0 RPG SFX, 40 CC0 water/splash/slime SFX — rubberduck",
            "RPG Sound Pack — artisticdude",
            "",
            "[글꼴] Galmuri — Lee Minseo (quiple) · SIL OFL 1.1",
            "[이펙트 코어] pixelfx — MIT",
            "그림, 캐릭터, 이펙트, UI는 모두 이 게임을 위해 새로 만들었습니다.",
          ];
          lines.forEach((l, i) => text(l, 54, 50 + i * 14, { size: "s", c: "#3a2614", sh: null }));
          if (button(200, 222, 80, 18, "닫기") || G.input.key === "Escape") { G.modal = null; credits = false; }
        },
      };
    }
  },
};
