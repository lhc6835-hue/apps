// Continues: finishes the gather, then plays the shop tutorial and screenshots each step.
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
const OUT = process.argv[2], W = +(process.argv[3] || 1280), H = +(process.argv[4] || 720);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: W, height: H } });
const errs = [];
p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto("http://localhost:8765/index.html?debug");
await p.waitForTimeout(600);
const box = await p.evaluate(() => { const c = document.querySelectorAll("canvas")[1].getBoundingClientRect(); return { x: c.left, y: c.top, w: c.width, h: c.height }; });
const at = (gx, gy) => [box.x + (gx / 480) * box.w, box.y + (gy / 270) * box.h];
const click = async (gx, gy, w = 250) => { const [x, y] = at(gx, gy); await p.mouse.click(x, y); await p.waitForTimeout(w); };
const shot = async (n) => p.screenshot({ path: `${OUT}/q_${n}.png` });
const ev = (f, a) => p.evaluate(f, a);
const tut = () => ev(() => window.__dbg.state.S.tut);
const cell = async (id) => {
  for (let k = 0; k < 2; k++) {
    const R = await ev((id) => window.__dbg.G.dbg.cell(id), id);
    if (!R) { console.log("no cell", id, errs); return [0, 0]; }
    if (R[1] === 23) { await click(R[0] + R[2] / 2, R[1] + R[3] / 2); continue; }
    return [R[0] + R[2] / 2, R[1] + R[3] / 2];
  }
};
// start a fresh save at the shop tutorial (as after the first gather)
await ev(() => { const st = window.__dbg.state; st.wipe(); st.S.tut = 5; st.S.inv.herb = 6; st.S.inv.feather = 1; st.S.inv.mud = 2; st.S.inv.honey = 2; st.S.inv.moonflower = 2; st.save(); window.__dbg.G.go ? 0 : 0; });
await p.goto("http://localhost:8765/index.html?debug&scene=shop"); await p.waitForTimeout(1500);
await shot("t5"); console.log("start", await tut());
await click(...(await cell("herb"))); await shot("t5b");
await click(150, 146); console.log("tut", await tut());
await click(...(await cell("water"))); await click(150, 146); console.log("tut", await tut()); await shot("t7");
await click(150, 180); await p.waitForTimeout(1200); await shot("t7_boil");
await p.waitForTimeout(2600); await shot("t7_done");
// discovery modal
await click(240, 231, 400); await shot("t8"); console.log("tut", await tut());
if (await ev(() => !!window.__dbg.G.modal)) { await shot("modal"); await p.keyboard.press("Escape"); await p.waitForTimeout(300); }
await click(...(await cell("heal"))); await click(150, 80, 600); await shot("t8_deliver"); console.log("tut", await tut());
await p.waitForTimeout(1800); await shot("t9");
await click(...(await cell("herb"))); await click(52, 146); await p.waitForTimeout(1000); await shot("t9_grind");
await p.waitForTimeout(2200); await shot("t10"); console.log("tut", await tut());
for (let k = 0; k < 3 && (await ev(() => !!window.__dbg.G.modal)); k++) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); }
await click(...(await cell("honey"))); await click(150, 146);
await click(...(await cell("p_herb"))); await click(150, 146); await click(150, 180); await p.waitForTimeout(3600);
for (let k = 0; k < 3 && (await ev(() => !!window.__dbg.G.modal)); k++) { await shot("t10_modal"); await p.keyboard.press("Escape"); await p.waitForTimeout(300); }
await click(...(await cell("cough"))); await click(150, 80, 600); console.log("tut", await tut()); await shot("t12");
await click(...(await cell("moonflower"))); await click(250, 146); await p.waitForTimeout(1500); await shot("t12_distill");
await p.waitForTimeout(3000);
for (let k = 0; k < 3 && (await ev(() => !!window.__dbg.G.modal)); k++) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); }
await shot("t13"); console.log("tut", await tut());
await click(425, 9, 600); await shot("codex");
await p.keyboard.press("Escape"); await p.waitForTimeout(300); console.log("tut", await tut());
await shot("t14");
await click(262, 180, 400); console.log("tut", await tut());
await p.waitForTimeout(9000); await shot("open");
await ev(() => window.__dbg.G.dbg.setClock(0.6)); await p.waitForTimeout(6000); await shot("busy");
await ev(() => window.__dbg.G.dbg.setClock(0.999)); await p.waitForTimeout(4000); await shot("ledger");
await click(240, 240, 1500); await shot("after_ledger");
await b.close();
if (errs.length) console.log("ERRORS:\n" + errs.join("\n"));
