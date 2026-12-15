// Small pixel helpers shared by all the art: canvases, colours, sprites from strings, dithering.

export function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d");
  x.imageSmoothingEnabled = false;
  return [c, x];
}

export function rgbOf(h) {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const css = ([r, g, b], a = 1) => (a >= 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})`);
export const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mulc = (a, k) => [Math.min(255, a[0] * k), Math.min(255, a[1] * k), Math.min(255, a[2] * k)];
export const hexMix = (a, b, t) => css(mixc(rgbOf(a), rgbOf(b), t));
export const hexMul = (a, k) => css(mulc(rgbOf(a), k));

// a 4-step ramp from one colour: shadow, body, lit, hot
export function ramp4(hex) {
  const c = rgbOf(hex), W = [255, 250, 235], K = [20, 14, 24];
  return [css(mixc(c, K, 0.45)), css(c), css(mixc(c, W, 0.35)), css(mixc(c, W, 0.72))];
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

// a deterministic hash for art
export function h2(x, y, s = 0) {
  let n = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// the shared palette for hand-drawn sprites
export const PAL = {
  k: "#1a1220", K: "#2e2230", d: "#4a3a3a", b: "#5a3d2b", B: "#8a5a3a", t: "#b88a5a", p: "#d9c08c", w: "#f4efe0",
  g: "#2f4a24", G: "#4f7a30", l: "#8ab84a", r: "#6e2025", R: "#b03a2e", o: "#d8763a", y: "#e8c25a", Y: "#f6e8a0",
  n: "#24344a", u: "#3a5f8a", U: "#6fa0c8", c: "#b8e0ec", v: "#3e2650", V: "#6a4a8a", m: "#b49ad0", s: "#45464e",
  S: "#767a86", e: "#a8acb8", i: "#dcdfe6", h: "#6a5020", H: "#b08a30", z: "#e8b830", x: "#2a2420", q: "#7aa088",
  f: "#f0a050", a: "#58c8c0", A: "#a8f0e0", j: "#5a2a20", O: "#ffd890", P: "#ecdcb0", T: "#6a4a30",
};

// draw rows of letters; extra maps letters to colours (overrides PAL)
export function sprite(rows, extra = {}, w = 16, h = 16) {
  const [c, x] = canvas(w, h);
  const H = rows.length, oy = Math.floor((h - H) / 2);
  rows.forEach((row, j) => {
    const ox = Math.floor((w - row.length) / 2);
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === "." || ch === " ") continue;
      const col = extra[ch] ?? PAL[ch];
      if (!col) continue;
      x.fillStyle = col;
      x.fillRect(ox + i, oy + j, 1, 1);
    }
  });
  return c;
}

// outline every opaque shape on a canvas with a 1 px dark rim (in place, onto a bigger canvas)
export function outlined(src, col = PAL.k, pad = 1) {
  const w = src.width + pad * 2, h = src.height + pad * 2;
  const [c, x] = canvas(w, h);
  const d = src.getContext("2d").getImageData(0, 0, src.width, src.height).data;
  x.fillStyle = col;
  for (let j = 0; j < src.height; j++)
    for (let i = 0; i < src.width; i++) {
      if (d[(j * src.width + i) * 4 + 3] < 128) continue;
      x.fillRect(i + pad - 1, j + pad, 1, 1); x.fillRect(i + pad + 1, j + pad, 1, 1);
      x.fillRect(i + pad, j + pad - 1, 1, 1); x.fillRect(i + pad, j + pad + 1, 1, 1);
    }
  x.drawImage(src, pad, pad);
  return c;
}

// a silhouette of a canvas in one colour
export function silhouette(src, col) {
  const [c, x] = canvas(src.width, src.height);
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = "source-in";
  x.fillStyle = col;
  x.fillRect(0, 0, src.width, src.height);
  return c;
}

// fill a rect with a dithered vertical gradient between colours (list of hex), in bands
export function ditherV(x, X, Y, W, H, cols) {
  const C = cols.map(rgbOf), n = C.length - 1;
  for (let j = 0; j < H; j++) {
    const u = (j / Math.max(1, H - 1)) * n, k = Math.min(n - 1, Math.floor(u)), f = u - k;
    for (let i = 0; i < W; i++) {
      const pick = f > bayer(X + i, Y + j) ? C[k + 1] : C[k];
      x.fillStyle = css(pick);
      x.fillRect(X + i, Y + j, 1, 1);
    }
  }
}
