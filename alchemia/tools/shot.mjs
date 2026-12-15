// Screenshot the dev build: node tools/shot.mjs <out.png> [query] [w h dpr] [actions.json]
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
const [out, q = "", w = "1280", h = "720", dpr = "1", acts] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
const errs = [];
p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto("http://localhost:8765/index.html" + q);
await p.waitForTimeout(700);
if (acts) {
  const A = JSON.parse(acts);
  const box = await p.evaluate(() => { const c = document.querySelectorAll("canvas")[1].getBoundingClientRect(); return { x: c.left, y: c.top, w: c.width, h: c.height }; });
  const at = (gx, gy) => [box.x + (gx / 480) * box.w, box.y + (gy / 270) * box.h];
  for (const a of A) {
    if (a.click) { const [x, y] = at(...a.click); await p.mouse.click(x, y); }
    if (a.drag) { const [x0, y0] = at(a.drag[0], a.drag[1]), [x1, y1] = at(a.drag[2], a.drag[3]); await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 }); await p.mouse.move(x1, y1, { steps: 4 }); await p.mouse.up(); }
    if (a.wait) await p.waitForTimeout(a.wait);
    if (a.eval) await p.evaluate(a.eval);
    if (a.shot) await p.screenshot({ path: a.shot });
  }
}
await p.screenshot({ path: out });
if (errs.length) console.log("ERRORS:\n" + errs.join("\n"));
await b.close();
