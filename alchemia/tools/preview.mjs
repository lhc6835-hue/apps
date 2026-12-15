// Bundle an entry and screenshot it: node tools/preview.mjs <entry.js> <out.png> [w h scale]
import { build } from "esbuild";
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "fs";
const [entry, out, w = "480", h = "270", sc = "3"] = process.argv.slice(2);
const r = await build({ entryPoints: [entry], bundle: true, write: false, format: "iife" });
const html = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#111"><script>${r.outputFiles[0].text}</script>`;
const tmp = out.replace(/\.png$/, ".html"); fs.writeFileSync(tmp, html);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +sc });
p.on("console", (m) => console.log("console:", m.text())); p.on("pageerror", (e) => console.log("ERR", e.message));
await p.goto("file://" + tmp + (process.env.HASH || "")); await p.waitForTimeout(400);
await p.screenshot({ path: out }); await b.close();
