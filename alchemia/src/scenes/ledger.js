// The evening: the day's ledger, and the guild's man at the door when a payment falls due.
import { G, text, go, fx } from "../engine.js";
import { button, COL, rect, panel, silverIcon } from "../ui.js";
import { audio } from "../audio.js";
import { S, save, settle, nextDue, rank, debtLeft } from "../state.js";
import { ashField } from "./common.js";

let res, t, ash, stamp;
export const ledger = {
  enter() {
    res = settle();
    t = 0; stamp = 0;
    ash = ashField(40, 0, 0, 480, 270, 9);
    S.lastPaid = res ? res.paid : null;
    save();
    const good = !res || res.paid;
    audio.play(good ? "clear_j" : "fail_j", { then: "evening" });
    audio.duck(true);
  },
  draw(dt) {
    t += dt;
    const x = G.ctx;
    x.fillStyle = "#120c0c"; x.fillRect(0, 0, 480, 270);
    const g = x.createRadialGradient(240, 150, 10, 240, 150, 260); g.addColorStop(0, "rgba(120,70,30,0.35)"); g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, 480, 270);
    ash(dt, "#4a4040");
    panel(100, 16, 280, 238, "paper");
    for (let y = 54; y < 236; y += 16) rect(112, y, 256, 1, "#d2c09a");
    text(`${S.day}일차 장부`, 240, 26, { align: "center", bold: true, size: "l", c: COL.dark, sh: null });
    const T = S.today ?? { income: 0, served: 0, missed: 0 };
    const rows = [
      ["응대한 손님", `${T.served}명`],
      ["돌려보낸 손님", `${T.missed}명`],
      ["오늘 수입", `${T.income} 은화`],
      ["보유 은화", `${S.silver} 은화`],
      ["평판", `${rank().name} (누적 ${S.served}명)`],
    ];
    rows.forEach(([a, b], i) => { if (t > 0.2 + i * 0.15) { text(a, 116, 42 + i * 16, { size: "s", c: "#4a3420", sh: null }); text(b, 364, 42 + i * 16, { size: "s", c: COL.dark, sh: null, align: "right" }); } });
    let y = 130;
    if (res && t > 1.1) {
      text("길드 납부", 116, y, { bold: true, c: "#5a2a1a", sh: null });
      text(`${res.due} 은화`, 364, y, { c: COL.dark, sh: null, align: "right" });
      // the stamp lands
      stamp = Math.min(1, stamp + dt * 4);
      const k = 1 + (1 - stamp) * 0.6;
      x.save(); x.translate(300, y + 34); x.rotate(-0.12); x.scale(k, k);
      x.globalAlpha = stamp;
      x.strokeStyle = res.paid ? "#2a5a3a" : "#8a2020"; x.lineWidth = 2; x.strokeRect(-46, -12, 92, 24);
      x.restore(); x.globalAlpha = 1;
      if (stamp >= 1) text(res.paid ? "납부 완료" : "납부 불가", 300, y + 28, { align: "center", bold: true, c: res.paid ? "#2a5a3a" : "#8a2020", sh: null });
      if (!res.paid) text(`경고 ${res.strike} / 3 — 미납금에 2할이 붙어 다음 납부일로 넘어간다.`, 116, y + 52, { size: "s", c: "#8a2020", sh: null, maxW: 250 });
      y += 70;
    } else if (!res && t > 1.1) {
      const due = nextDue(S.day + 1);
      text(due ? `다음 납부: ${due.day}일차, ${due.amount} 은화` : "길드에 갚을 빚이 남지 않았다.", 116, y, { size: "s", c: "#5a3a1a", sh: null });
      text(`남은 빚 ${debtLeft()} 은화`, 116, y + 16, { size: "s", c: "#7a5a3a", sh: null });
      y += 40;
    }
    if (t < 1.4) return;
    if (res?.seized) { if (button(180, 226, 120, 18, "다음 날 아침…", { kind: "red" })) { audio.duck(false); go("story", "seized"); } return; }
    if (S.stone && !S.ending) { if (button(170, 226, 140, 18, "그날 밤, 가마솥에서…")) { audio.duck(false); go("ending"); } return; }
    if (button(180, 226, 120, 18, "도구 상점으로")) { audio.duck(false); go("store"); }
  },
};
