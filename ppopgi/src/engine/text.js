// 한글 픽셀 텍스트: 갈무리(Galmuri) 비트맵 폰트를 제 크기로 찍고 알파를 0/1로 잘라서
// pixelfx 마스크로 만든다. 그래서 글자도 다른 픽셀과 똑같이 프레임에 그려지고 빛을 받는다.

import { hex } from "./core.js";

export const FONTS = {
  7: { fam: "Galmuri7", px: 8 },
  9: { fam: "Galmuri9", px: 10 },
  11: { fam: "Galmuri11", px: 12 },
  b: { fam: "Galmuri11Bold", px: 12 },
};

const cv = document.createElement("canvas");
cv.width = 512;
cv.height = 32;
const cx = cv.getContext("2d", { willReadFrequently: true });
const cache = new Map();

export async function loadFonts(base = "assets/font/") {
  const list = [
    ["Galmuri7", "Galmuri7.woff2"],
    ["Galmuri9", "Galmuri9.woff2"],
    ["Galmuri11", "Galmuri11.woff2"],
    ["Galmuri11Bold", "Galmuri11-Bold.woff2"],
  ];
  await Promise.all(
    list.map(async ([fam, file]) => {
      const f = new FontFace(fam, `url(${base}${file})`);
      await f.load();
      document.fonts.add(f);
    }),
  );
}

/** 문자열의 마스크 {w, h, data}. scale배 확대(최근접). */
export function textMask(str, size = 9, scale = 1) {
  const key = size + "|" + scale + "|" + str;
  let m = cache.get(key);
  if (m) return m;
  const F = FONTS[size] ?? FONTS[9];
  cx.font = `${F.px}px ${F.fam}`;
  const w = Math.max(1, Math.ceil(cx.measureText(str).width));
  const h = F.px + 2;
  if (w + 2 > cv.width) cv.width = w + 8;
  cx.clearRect(0, 0, cv.width, cv.height);
  cx.font = `${F.px}px ${F.fam}`;
  cx.fillStyle = "#fff";
  cx.textBaseline = "top";
  cx.fillText(str, 0, 0);
  const src = cx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * scale * h * scale);
  const W2 = w * scale;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (src[(y * w + x) * 4 + 3] > 110)
        for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) data[(y * scale + j) * W2 + x * scale + i] = 1;
  m = { w: W2, h: h * scale, data };
  if (cache.size > 3000) cache.clear();
  cache.set(key, m);
  return m;
}

export function textWidth(str, size = 9, scale = 1) {
  return textMask(str, size, scale).w;
}

/** 너비에 맞게 자르기 (…). */
export function clip(str, maxW, size = 9) {
  if (textWidth(str, size) <= maxW) return str;
  let s = str;
  while (s.length > 1 && textWidth(s + "…", size) > maxW) s = s.slice(0, -1);
  return s + "…";
}

/**
 * 픽셀 글자. opts: { size: 7|9|11|"b", scale, align: left|center|right, outline: color, shadow: color,
 * a, light: [color, k] (글자에 빛) }. c는 색 또는 (mx, my, m) => 색 (그라데이션).
 * (x, y)는 글자 윗변.
 */
export function text(p, str, x, y, c, o = {}) {
  str = String(str);
  if (!str) return [0, 0];
  const m = textMask(str, o.size ?? 9, o.scale ?? 1);
  const left = Math.round(o.align === "center" ? x - m.w / 2 : o.align === "right" ? x - m.w : x);
  const top = Math.round(y), a = o.a ?? 1;
  const col = typeof c === "function" ? (mx, my) => hex(c(mx, my, m)) : hex(c);
  if (o.shadow !== undefined) {
    const s = o.scale && o.scale > 1 ? 2 : 1;
    p.mask(m, left + s, top + s, hex(o.shadow), a);
    if (o.outline !== undefined) p.outline(m, left + s, top + s, hex(o.shadow), a);
  }
  if (o.outline !== undefined) {
    p.outline(m, left, top, hex(o.outline), a);
    if (o.thick) {
      p.outline(m, left - 1, top, hex(o.outline), a);
      p.outline(m, left + 1, top, hex(o.outline), a);
      p.outline(m, left, top + 1, hex(o.outline), a);
      p.outline(m, left, top - 1, hex(o.outline), a);
    }
  }
  p.mask(m, left, top, col, a);
  if (o.light) {
    const [lc, k] = o.light;
    p.glow(left + m.w / 2, top + m.h / 2, Math.max(m.w, m.h) * 0.7, hex(lc), k);
  }
  return [m.w, m.h];
}
