// Plays the first day through the tutorial and screenshots each step.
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
const shot = async (n) => p.screenshot({ path: `${OUT}/p_${n}.png` });
const tut = () => p.evaluate(() => window.__dbg.state.S.tut);
const scene = () => p.evaluate(() => window.__dbg.G.sceneName ?? Object.entries(window.__dbg.G.scenes).find(([, v]) => v === window.__dbg.G.scene)?.[0]);
await click(240, 167, 400);
for (let i = 0; i < 8 && (await scene()) === "story"; i++) { if (i === 1) await shot("story"); await click(240, 200, 700); }
await p.waitForTimeout(600); await shot("map_tut");
const hill = await p.evaluate(() => 0);
await click(150, 70, 300);
await shot("map_sel");
await click(428, 251, 900);
await shot("gather_tut1");
let it = await p.evaluate(() => window.__dbg.G.dbg.items().map((i) => [i.x, i.y]));
if (it[0]) await click(it[0][0], it[0][1] - 8, 600);
await shot("gather_tut2");
await click(240, 140, 300);
console.log("tut after gather tut:", await tut());
// play: grab what appears
for (let k = 0; k < 120; k++) {
  const its = await p.evaluate(() => window.__dbg.G.dbg.items().filter((i) => !i.fly).map((i) => [i.x, i.y]));
  if (its.length) { const [x, y] = its[0]; const [X, Y] = at(x, y - 8); await p.mouse.click(X, Y); }
  await p.waitForTimeout(200);
  if (k === 25) await shot("gather_play");
  if (await p.evaluate(() => window.__dbg.state.S.tut) === 5) break;
}
await p.waitForTimeout(800); await shot("gather_end");
console.log("tut:", await tut(), "inv:", JSON.stringify(await p.evaluate(() => window.__dbg.state.S.inv)));
await b.close();
if (errs.length) console.log("ERRORS:\n" + errs.join("\n"));
