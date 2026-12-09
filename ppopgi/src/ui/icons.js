// 메뉴 아이콘: 24x24 픽셀 그림을 캔버스로 구워 이미지 URL로.
import { createFrame, painterFor, composite, hex } from "../engine/core.js";

const cache = new Map();
export function iconURL(key, draw, size = 24) {
  if (cache.has(key)) return cache.get(key);
  const f = createFrame(size, size), p = painterFor(f);
  draw(p);
  const out = new Uint8ClampedArray(size * size * 4);
  composite(f, out, null);
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  c.getContext("2d").putImageData(new ImageData(out, size, size), 0, 0);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

/** 문자열 스프라이트 + 팔레트로 그리고, 셀렉티브 아웃라인 자동. */
export function spr(p, rows, pal, x = 0, y = 0, outline = "#0b0a14") {
  const h = rows.length, w = rows[0].length, at = (i, j) => i >= 0 && j >= 0 && j < h && i < w && rows[j][i] !== ".";
  for (let j = -1; j <= h; j++)
    for (let i = -1; i <= w; i++) {
      if (at(i, j)) p.px(x + i, y + j, hex(pal[rows[j][i]]));
      else if (outline && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) p.px(x + i, y + j, hex(outline));
    }
}

export const CAT_ICONS = {
  win: (p) =>
    spr(p, [
      "..yyyyyyyyyyyyyyy...",
      "yyYYYYYYYYYYYYYYYyy.",
      "y.yYYwYYYYYYYYYYy.y.",
      "y.yYwYYYYYYYYYYoy.y.",
      ".yyYYYYYYYYYYYYoyy..",
      "...yYYYYYYYYYYoy....",
      "....yYYYYYYYYoy.....",
      ".....yyYYYYooy......",
      ".......yyYyy........",
      "........yYy.........",
      "........yYy.........",
      "......ooooooo.......",
      ".....oOOOOOOOo......",
      ".....ooooooooo......",
    ], { y: "#c48412", Y: "#ffd23c", w: "#fff6c4", o: "#5a3a20", O: "#8a5a30" }, 2, 5),
  penalty: (p) =>
    spr(p, [
      "....wwwwwwwwww....",
      "..wwWWWWWWWWWWww..",
      ".wWWWWWWWWWWWWWWw.",
      ".wWWWWWWWWWWWWWgw.",
      "wWWkkkWWWWWWkkkgWw",
      "wWkkrkkWWWWkkrkkgw",
      "wWkkkkkWWWWkkkkkgw",
      "wWWkkkWWkkWWkkkWgw",
      ".wWWWWWWkkWWWWWgw.",
      "..wwWWWWWWWWWWgw..",
      "...wWkWkWkWkWgw...",
      "....wkwkwkwkww....",
    ], { w: "#8a7aa8", W: "#e8e0f8", g: "#b8a8d8", k: "#1a1020", r: "#ff3040" }, 3, 6),
  order: (p) => {
    spr(p, [
      ".......ggggggg........",
      ".......gGGGGGg........",
      "sssssssgGGyGGg........",
      "sSSSSSsgGyyGGg........",
      "sSSwSSsgGGyGGgbbbbbbb.",
      "sSwSwSsgGGyGGgbBBBBBb.",
      "sSSwSSsgGGyGGgbBwwBBb.",
      "sSwSSSsgGGyGGgbBBwBBb.",
      "sSwwwSsgGyyyGgbBwwBBb.",
      "sSSSSSsgGGGGGgbBBBBBb.",
    ], { g: "#a86c10", G: "#ffd23c", y: "#5a3a08", s: "#7d7d8c", S: "#d0d8e8", w: "#3a3a4a", b: "#8a4a20", B: "#e0a060" }, 1, 8);
  },
  seat: (p) =>
    spr(p, [
      "..bbbbbbbbbbbbbbbb..",
      "..bBBBBBBBBBBBBBBb..",
      "..bBBBBBBBBBBBBBBb..",
      "..bbbbbbbbbbbbbbbb..",
      "...d............d...",
      "...d...cccccc...d...",
      "...d...cCCCCc...d...",
      "...d...cCCCCc...d...",
      ".......cccccc.......",
      "....ccccccccccccc...",
      "....cCCCCCCCCCCCc...",
      "....c...........c...",
      "....c...........c...",
    ], { b: "#6a4428", B: "#c8925a", d: "#5a3a20", c: "#2a4a8a", C: "#3f8cff" }, 2, 6),
  team: (p) => {
    spr(p, ["p......", "prrrrr.", "pRRRRr.", "prrrr..", "p......", "p......", "p......", "p......", "p......", "p......", "p......", "p......"], { p: "#d0c8b0", r: "#c8202a", R: "#ff5a5a" }, 2, 4);
    spr(p, ["......p", ".bbbbbp", ".bBBBBp", "..bbbbp", "......p", "......p", "......p", "......p", "......p", "......p", "......p", "......p"], { p: "#d0c8b0", b: "#1a4ab8", B: "#3f8cff" }, 15, 4);
    spr(p, ["vv.vv", "v.v.v", "v...v", ".v.v.", "..v.."], { v: "#ffd23c" }, 10, 8, null);
  },
  pair: (p) =>
    spr(p, [
      "..rrrr....rrrr..",
      ".rRRRRr..rRRRRr.",
      "rRwwRRRrrRRRRRRr",
      "rRwRRRRRRRRRRRRr",
      "rRRRRRRRRRRRRRRr",
      ".rRRRRRRRRRRRRr.",
      "..rRRRRRRRRRRr..",
      "...rRRRRRRRRr...",
      "....rRRRRRRr....",
      ".....rRRRRr.....",
      "......rRRr......",
      ".......rr.......",
    ], { r: "#a01838", R: "#ff4a7a", w: "#ffd0e0" }, 4, 6),
  item: (p) =>
    spr(p, [
      "...rr....rr...",
      "..rRRr..rRRr..",
      "...rRRrrRRr...",
      "gggggggggggggg",
      "gGGGGGGrGGGGGg",
      "gggggggrgggggg",
      ".gGGGGGrGGGGg.",
      ".gGGGwGrGGGGg.",
      ".gGGwwGrGGGGg.",
      ".gGGGGGrGGGGg.",
      ".gGGGGGrGGGGg.",
      ".gggggggggggg.",
    ], { r: "#c8202a", R: "#ff5a5a", g: "#1a7a4a", G: "#3ccf6e", w: "#d0ffe0" }, 5, 6),
};
