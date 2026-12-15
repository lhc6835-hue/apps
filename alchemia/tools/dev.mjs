// Bundle the game for local checks: dist-dev/index.html + audio. node tools/dev.mjs
import { build } from "esbuild";
import fs from "fs";
const out = "dist-dev";
fs.mkdirSync(out + "/audio", { recursive: true });
for (const f of fs.readdirSync("assets/audio")) fs.copyFileSync("assets/audio/" + f, out + "/audio/" + f);
const r = await build({ entryPoints: ["src/main.js"], bundle: true, write: false, format: "iife", loader: { ".woff2": "dataurl" }, minify: false });
fs.writeFileSync(out + "/index.html", `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>ALCHEMIA</title><body><script>${r.outputFiles[0].text}</script></body></html>`);
console.log("ok", (r.outputFiles[0].text.length / 1024).toFixed(0) + "KB");
