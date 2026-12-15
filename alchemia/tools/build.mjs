// Release build: keeps only the glyphs the game uses, then bundles dist/index.html + dist/audio.
// node tools/build.mjs   (needs python3 with fontTools + brotli for pyftsubset)
import { build } from "esbuild";
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

const out = "dist", tmp = "dist/.fonts";
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
fs.mkdirSync(out + "/audio", { recursive: true });

// every character written anywhere in the source, plus printable ASCII
const chars = new Set();
for (let c = 0x20; c < 0x7f; c++) chars.add(String.fromCharCode(c));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".js") && [...fs.readFileSync(path.join(d, e.name), "utf8")].forEach((ch) => ch.charCodeAt(0) > 0x7f && chars.add(ch))));
walk("src");
fs.writeFileSync(tmp + "/chars.txt", [...chars].join(""));
for (const f of ["Galmuri11", "Galmuri9", "Galmuri11-Bold"]) {
  execFileSync("pyftsubset", [`assets/fonts/${f}.woff2`, `--text-file=${tmp}/chars.txt`, "--flavor=woff2", "--layout-features=*", `--output-file=${tmp}/${f}.woff2`]);
}
const before = ["Galmuri11", "Galmuri9", "Galmuri11-Bold"].reduce((a, f) => a + fs.statSync(`assets/fonts/${f}.woff2`).size, 0);
const after = ["Galmuri11", "Galmuri9", "Galmuri11-Bold"].reduce((a, f) => a + fs.statSync(`${tmp}/${f}.woff2`).size, 0);

const subset = { name: "subset-fonts", setup(b) { b.onResolve({ filter: /\.woff2$/ }, (a) => ({ path: path.resolve(tmp, path.basename(a.path)) })); } };
const r = await build({ entryPoints: ["src/main.js"], bundle: true, write: false, format: "iife", loader: { ".woff2": "dataurl" }, minify: true, plugins: [subset], legalComments: "none" });
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0a080a"><title>ALCHEMIA</title><meta name="claude:search" content="ALCHEMIA는 픽셀아트 연금술 공방 경영 게임이다. 채집터에서 재료를 직접 모으고, 절구와 증류기와 가마솥으로 섞어 112종의 물질과 물약을 만들어 손님의 의뢰를 해결한다. 잿빛 하늘 아래 어두운 공방, 중세풍 음악과 실제 녹음 효과음이 어우러진 포션 크래프팅 게임이다."></head><body><script>${r.outputFiles[0].text}</script></body></html>`;
fs.writeFileSync(out + "/index.html", html);
for (const f of fs.readdirSync("assets/audio")) fs.copyFileSync("assets/audio/" + f, out + "/audio/" + f);
fs.copyFileSync("CREDITS.txt", out + "/CREDITS.txt");
fs.rmSync(tmp, { recursive: true, force: true });
const audioKB = fs.readdirSync(out + "/audio").reduce((a, f) => a + fs.statSync(out + "/audio/" + f).size, 0) / 1024;
console.log(`glyphs ${chars.size} · fonts ${(before / 1024).toFixed(0)}KB → ${(after / 1024).toFixed(0)}KB · index.html ${(html.length / 1024).toFixed(0)}KB · audio ${audioKB.toFixed(0)}KB`);
