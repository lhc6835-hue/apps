// Scenes and props: the workshop, its three stations, the gathering grounds, the map and the title logo.
import { canvas, rgbOf, css, mixc, mulc, bayer, h2, ditherV, PAL } from "./pixels.js";

const OUT = "#140e14";
function px(x, i, j, col) { x.fillStyle = col; x.fillRect(i, j, 1, 1); }
function rect(x, i, j, w, h, col) { x.fillStyle = col; x.fillRect(i, j, w, h); }
// a per-pixel painter: fn(i, j) returns a colour or null
function shade(x, X0, Y0, X1, Y1, fn) {
  for (let j = Y0; j < Y1; j++) for (let i = X0; i < X1; i++) { const c = fn(i, j); if (c) px(x, i, j, c); }
}

// ------------------------------------------------------------------ stations
export function cauldronSprite() {
  const [c, x] = canvas(80, 52);
  const cx = 40, top = 12;
  const IR = ["#0e0c12", "#1e1c24", "#34323e", "#55525f", "#7d7a88"];
  shade(x, 0, 0, 80, 52, (i, j) => {
    // body: a squat bowl below the rim
    const u = (i - cx + 0.5) / 34, v = (j - top) / 34;
    if (j >= top && j < 46) {
      const half = 34 * Math.sqrt(Math.max(0, 1 - Math.pow((j - top - 4) / 32, 2))) + (j < top + 6 ? 0 : 0);
      if (Math.abs(i - cx + 0.5) <= half) {
        if (Math.abs(i - cx + 0.5) > half - 1 || j === 45) return OUT;
        const lx = (i - cx) / half;
        const k = lx < -0.55 ? 3 : lx < -0.15 ? 2 : lx < 0.55 ? 1 : 0;
        if (lx < -0.6 && lx > -0.75 && j > top + 6 && j < top + 22) return IR[4];
        if (j > 40) return IR[Math.max(0, k - 1)];
        return IR[k];
      }
    }
    return null;
  });
  // rim: a thick ellipse
  shade(x, 0, 0, 80, 52, (i, j) => {
    const dx = (i - cx + 0.5) / 37, dy = (j - top) / 8.5, d = dx * dx + dy * dy;
    const dx2 = (i - cx + 0.5) / 32, dy2 = (j - top) / 6.2, d2 = dx2 * dx2 + dy2 * dy2;
    if (d > 1) return null;
    if (d2 <= 1) return j < top ? IR[0] : "#0a080c"; // the mouth, the brew is drawn in it
    if (d > 0.86) return OUT;
    return j < top - 3 ? IR[2] : i < cx - 12 ? IR[4] : i < cx + 14 ? IR[3] : IR[2];
  });
  // handles and legs
  for (const s of [-1, 1]) {
    const hx = cx + s * 37;
    shade(x, hx - 4, top + 2, hx + 5, top + 14, (i, j) => {
      const d = Math.hypot(i - hx + 0.5, j - top - 8);
      return d < 4.5 && d > 2.4 ? (d > 3.8 ? OUT : s < 0 ? IR[3] : IR[2]) : null;
    });
    rect(x, cx + s * 22 - 3, 44, 6, 6, OUT); rect(x, cx + s * 22 - 2, 44, 4, 5, IR[1]);
  }
  rect(x, cx - 2, 45, 5, 6, OUT); rect(x, cx - 1, 45, 3, 5, IR[1]);
  return c;
}

export function mortarSprite() {
  const [c, x] = canvas(40, 34);
  const ST = ["#2a2828", "#4a4644", "#6e6a64", "#94908a", "#b8b4ac"];
  // pestle leaning out to the right
  for (let k = 0; k < 18; k++) {
    const i = 24 + k * 0.5, j = 4 + k;
    rect(x, Math.round(i) - 1, j, 4, 1, OUT);
    rect(x, Math.round(i), j, 2, 1, k < 5 ? "#8a6a4a" : "#b08a60");
  }
  shade(x, 2, 12, 38, 34, (i, j) => {
    const cx = 20, w = j < 16 ? 16 : 16 - (j - 16) * 0.55;
    if (Math.abs(i - cx + 0.5) > w || j > 31) return null;
    if (Math.abs(i - cx + 0.5) > w - 1 || j === 31) return OUT;
    if (j < 16) {
      const dy = (j - 14) / 2.2, dx = (i - cx + 0.5) / 13;
      if (dx * dx + dy * dy < 1) return "#1a1616";
      return i < cx ? ST[4] : ST[3];
    }
    const lx = (i - cx) / w;
    const g = h2(i, j, 4) < 0.12 ? 1 : 0;
    return ST[Math.max(0, (lx < -0.4 ? 3 : lx < 0.3 ? 2 : 1) - g)];
  });
  rect(x, 9, 31, 22, 3, OUT); rect(x, 10, 31, 20, 2, ST[1]);
  return c;
}

export function alembicSprite() {
  const [c, x] = canvas(72, 72);
  const CU = ["#3a1a10", "#6a3418", "#a0582a", "#d08a48", "#f0c080"];
  const GL = ["#2a3040", "#5a6a80", "#a0b4c8"];
  // the receiving phial at the bottom right
  shade(x, 50, 46, 66, 70, (i, j) => {
    const cx = 58, r = 7, cy = 61;
    if (j < 52) return Math.abs(i - cx + 0.5) <= 2 ? (Math.abs(i - cx + 0.5) > 1 ? OUT : GL[1]) : null;
    const d = Math.hypot(i - cx + 0.5, j - cy);
    if (d > r) return null;
    if (d > r - 1) return OUT;
    if (j > cy + 1) return "#3a7aa8";
    return i < cx - 2 ? GL[2] : GL[0];
  });
  // brazier
  shade(x, 6, 58, 40, 72, (i, j) => {
    if (j < 60) return i > 8 && i < 37 ? (j === 58 ? OUT : "#2a2026") : null;
    if (i < 10 || i > 35) return null;
    if (i === 10 || i === 35 || j === 71) return OUT;
    return (i + j) % 4 === 0 ? "#4a3a30" : "#2e2420";
  });
  // the pot (cucurbit)
  shade(x, 4, 26, 42, 60, (i, j) => {
    const cx = 23, cy = 44, d = Math.hypot((i - cx + 0.5) / 16, (j - cy) / 14);
    if (d > 1 || j > 58) return null;
    if (d > 0.92 || j === 58) return OUT;
    const lx = (i - cx) / 16;
    if (lx < -0.55 && lx > -0.7 && j > cy - 8 && j < cy + 4) return CU[4];
    return CU[lx < -0.45 ? 3 : lx < 0.2 ? 2 : lx < 0.6 ? 1 : 0];
  });
  // the head (dome) and the neck
  shade(x, 12, 6, 36, 32, (i, j) => {
    const cx = 23;
    if (j >= 24) return Math.abs(i - cx + 0.5) < 5 ? (Math.abs(i - cx + 0.5) > 4 ? OUT : CU[i < cx ? 3 : 1]) : null;
    const d = Math.hypot((i - cx + 0.5) / 10, (j - 17) / 9);
    if (d > 1) return null;
    if (d > 0.88) return OUT;
    const lx = (i - cx) / 10;
    return CU[lx < -0.4 ? 4 : lx < 0.1 ? 3 : lx < 0.5 ? 2 : 1];
  });
  // the spout: from the dome down to the phial
  for (let k = 0; k <= 30; k++) {
    const i = 31 + k * 0.9, j = 14 + k * 1.05;
    rect(x, Math.round(i) - 1, Math.round(j) - 1, 3, 3, OUT);
  }
  for (let k = 0; k <= 30; k++) {
    const i = 31 + k * 0.9, j = 14 + k * 1.05;
    px(x, Math.round(i), Math.round(j), CU[k % 7 === 0 ? 4 : 2]);
  }
  return c;
}

// ------------------------------------------------------------------ workshop
// layout constants shared with the game
export const SHOP = {
  counterY: 100, customersX: [50, 150, 250], customerY: 56,
  mortar: { x: 52, y: 214 }, cauldron: { x: 150, y: 214 }, alembic: { x: 250, y: 204 },
  window: { x: 108, y: 24, w: 84, h: 64 },
};

export function workshopBg() {
  const [c, x] = canvas(480, 270);
  // back wall: stone blocks
  shade(x, 0, 0, 300, 112, (i, j) => {
    const row = Math.floor(j / 9), off = row % 2 ? 7 : 0, col = Math.floor((i + off) / 14);
    const mortar = j % 9 === 8 || (i + off) % 14 === 13;
    const g = h2(col, row, 2), n = h2(i, j, 3);
    const warm = Math.max(0, 1 - Math.hypot(i - 150, j - 140) / 220);
    let base = mixc([42, 34, 38], [58, 46, 44], g * 0.6);
    if (mortar) base = [26, 20, 24];
    else if (n < 0.08) base = mulc(base, 0.85);
    base = mixc(base, [110, 70, 40], warm * 0.25);
    return css(base);
  });
  // ceiling beam and hanging herbs
  rect(x, 0, 0, 300, 10, "#1e1612"); rect(x, 0, 10, 300, 2, "#3a2a1e"); rect(x, 0, 12, 300, 1, OUT);
  for (const hx of [20, 34, 236, 252, 270, 286]) {
    for (let j = 13; j < 20; j++) px(x, hx, j, "#6a5a3a");
    shade(x, hx - 4, 20, hx + 5, 36, (i, j) => {
      const w = 4 - (j - 20) * 0.22;
      if (Math.abs(i - hx) > w) return null;
      return h2(i, j, hx) < 0.45 ? "#4a5a2a" : h2(i, j, 7) < 0.5 ? "#5e6e34" : "#3a4422";
    });
  }
  // the window: ash sky, rooftops, the volcano's glow far off
  const Wn = SHOP.window;
  shade(x, Wn.x, Wn.y, Wn.x + Wn.w, Wn.y + Wn.h, (i, j) => {
    const u = (j - Wn.y) / Wn.h;
    const sky = mixc([88, 84, 82], [150, 136, 118], u);
    // distant volcano
    const vx = i - (Wn.x + 62), vh = Wn.y + 40 + Math.abs(vx) * 0.7;
    if (j > vh && Math.abs(vx) < 30) return css(mixc([60, 54, 56], [90, 70, 60], (j - vh) / 30));
    // rooftops
    const roof = Wn.y + 46 + Math.floor(h2(Math.floor((i - Wn.x) / 9), 1, 9) * 10) - ((i - Wn.x) % 9 < 4 ? (i - Wn.x) % 9 : 8 - ((i - Wn.x) % 9)) * 0.8;
    if (j > roof) return css(mixc([40, 36, 40], [30, 26, 30], u));
    if (Math.abs(vx) < 3 && j < Wn.y + 40 && j > Wn.y + 8) return css(mixc(sky, [120, 112, 108], 0.5));
    return css(sky);
  });
  // window frame and mullions
  rect(x, Wn.x - 4, Wn.y - 4, Wn.w + 8, 4, "#3a2a1e"); rect(x, Wn.x - 4, Wn.y + Wn.h, Wn.w + 8, 5, "#4a3424");
  rect(x, Wn.x - 4, Wn.y, 4, Wn.h, "#3a2a1e"); rect(x, Wn.x + Wn.w, Wn.y, 4, Wn.h, "#2a1e16");
  rect(x, Wn.x + Wn.w / 2 - 1, Wn.y, 3, Wn.h, "#2e2018"); rect(x, Wn.x, Wn.y + Wn.h / 2 - 1, Wn.w, 3, "#2e2018");
  rect(x, Wn.x - 4, Wn.y + Wn.h, Wn.w + 8, 1, "#6a4a30");
  // shelves with jars and books
  const shelf = (X, Y, W, seed) => {
    rect(x, X, Y, W, 3, "#5a3e28"); rect(x, X, Y + 3, W, 1, OUT); rect(x, X, Y, W, 1, "#7a5a3a");
    let i = X + 2;
    while (i < X + W - 6) {
      const r = h2(i, Y, seed), w = 4 + Math.floor(r * 5), h = 8 + Math.floor(h2(i, 2, seed) * 8);
      if (r < 0.4) { // jar
        const col = ["#4a6a5a", "#6a4a3a", "#5a5a7a", "#7a6a3a", "#5a3a4a"][Math.floor(h2(i, 3, seed) * 5)];
        rect(x, i, Y - h, w, h, OUT); rect(x, i + 1, Y - h + 2, w - 2, h - 2, col); rect(x, i + 1, Y - h + 1, w - 2, 1, "#8a6a4a");
        px(x, i + 1, Y - h + 3, "#c8c0b0");
      } else if (r < 0.78) { // books
        for (let b = 0; b < w; b += 2) { const bc = ["#4a2a2a", "#2a3a4a", "#4a4a2a", "#3a2a3a"][Math.floor(h2(i + b, 5, seed) * 4)]; rect(x, i + b, Y - h + 2, 2, h - 2, bc); px(x, i + b, Y - h + 4, "#a08a5a"); }
      } else if (r < 0.86) { // a skull
        rect(x, i, Y - 6, 6, 6, OUT); rect(x, i + 1, Y - 5, 4, 4, "#a89e88"); px(x, i + 2, Y - 4, OUT); px(x, i + 4, Y - 4, OUT);
      } else { // a candle stub
        rect(x, i + 1, Y - 7, 3, 7, OUT); rect(x, i + 2, Y - 6, 1, 6, "#d8ccb0"); px(x, i + 2, Y - 8, "#f0a050");
      }
      i += w + 2;
    }
  };
  shelf(8, 46, 88, 1); shelf(8, 76, 88, 2); shelf(208, 46, 86, 3); shelf(208, 76, 86, 4);
  // counter top and front
  const CY = SHOP.counterY;
  shade(x, 0, CY, 300, 128, (i, j) => {
    if (j < CY + 6) return j === CY ? "#a07a50" : j === CY + 5 ? OUT : h2(i >> 3, j, 5) < 0.3 ? "#7a5634" : "#86603a";
    const plank = i % 24 === 0;
    if (plank || j === 127) return OUT;
    const g = h2(Math.floor(i / 24), Math.floor(j / 3), 8);
    return g < 0.2 ? "#3e2a1c" : g < 0.6 ? "#4a3222" : "#523826";
  });
  // floor: dark flagstones lit warm from the hearth
  shade(x, 0, 128, 300, 270, (i, j) => {
    const row = Math.floor((j - 128) / 14), off = row % 2 ? 12 : 0, col = Math.floor((i + off) / 24);
    const seam = (j - 128) % 14 === 13 || (i + off) % 24 === 23;
    const warm = Math.max(0, 1 - Math.hypot((i - 150) * 0.8, j - 250) / 170);
    let base = mixc([30, 26, 30], [44, 38, 40], h2(col, row, 6));
    if (seam) base = [18, 14, 18];
    base = mixc(base, [120, 64, 30], warm * 0.45);
    if (!seam && warm * 0.6 > bayer(i, j) + 0.25) base = mixc(base, [150, 84, 40], 0.18);
    return css(base);
  });
  // hearth arch behind the cauldron
  const hx = SHOP.cauldron.x;
  shade(x, hx - 58, 140, hx + 58, 268, (i, j) => {
    const dx = Math.abs(i - hx + 0.5);
    const archTop = 150 + (dx > 30 ? 0 : 0);
    const inner = dx < 40 && (j > 168 || Math.hypot(dx / 40, (j - 168) / 22) < 1);
    const outer = dx < 56 && (j > 160 || Math.hypot(dx / 56, (j - 160) / 22) < 1);
    if (!outer) return null;
    if (inner) {
      const glow = Math.max(0, 1 - Math.hypot(dx * 0.9, j - 255) / 90);
      return css(mixc([14, 10, 12], [90, 40, 20], glow * 0.8));
    }
    const row = Math.floor(j / 8), col = Math.floor((i + (row % 2) * 6) / 12);
    if (j % 8 === 7 || (i + (row % 2) * 6) % 12 === 11) return "#1a1416";
    return css(mixc([62, 54, 52], [96, 70, 56], h2(col, row, 11) * 0.5 + Math.max(0, 1 - Math.abs(j - 250) / 60) * 0.3));
  });
  // benches
  const bench = (X, W, Y) => {
    rect(x, X, Y, W, 6, OUT); rect(x, X + 1, Y, W - 2, 1, "#a07a50"); rect(x, X + 1, Y + 1, W - 2, 4, "#6a4a30");
    rect(x, X + 4, Y + 6, 4, 268 - Y - 6, OUT); rect(x, X + 5, Y + 6, 2, 268 - Y - 6, "#4a3222");
    rect(x, X + W - 8, Y + 6, 4, 268 - Y - 6, OUT); rect(x, X + W - 7, Y + 6, 2, 268 - Y - 6, "#4a3222");
    rect(x, X + 4, 250, W - 8, 3, "#3a281a");
  };
  bench(10, 86, 238); bench(206, 88, 246);
  // right side: the cabinet backing for the shelf panel
  shade(x, 300, 0, 480, 270, (i, j) => css(mixc([26, 20, 18], [34, 26, 22], h2(i >> 2, j >> 4, 13))));
  return c;
}

// ------------------------------------------------------------------ gathering grounds
function layer(x, top, fn, colFn) {
  for (let i = 0; i < 480; i++) {
    const y0 = Math.round(fn(i));
    for (let j = Math.max(0, y0); j < top; j++) { const c = colFn(i, j, j - y0); if (c) px(x, i, j, c); }
  }
}
const n1 = (i, s, f) => {
  const a = i * f, k = Math.floor(a), t = a - k, u = t * t * (3 - 2 * t);
  return h2(k, 0, s) * (1 - u) + h2(k + 1, 0, s) * u;
};
const ridge = (i, s, f, amp) => n1(i, s, f) * amp + n1(i, s + 7, f * 2.3) * amp * 0.4;

export function placeBg(place) {
  const [c, x] = canvas(480, 270);
  const id = place.id;
  const PALS = {
    hill: { sky: ["#6e6a66", "#9a948a", "#b8ae9a"], far: "#5a6058", mid: "#4a5a3a", near: "#3a4a2a", ground: ["#4e5e34", "#3e4c28", "#5a6a3a"] },
    forest: { sky: ["#1a2018", "#2a3424", "#3a4430"], far: "#1e2a1c", mid: "#182214", near: "#141c10", ground: ["#2a3a22", "#22301c", "#344628"] },
    lake: { sky: ["#7a8a92", "#a8b4b8", "#c8ccc8"], far: "#6a7a82", mid: "#5a6a70", near: "#3a4a3a", ground: ["#6a6a58", "#5a5a48", "#7a7864"] },
    mine: { sky: ["#0e0c0c", "#1a1614", "#241e1a"], far: "#2a2420", mid: "#221c18", near: "#1a1412", ground: ["#3a3028", "#2e2620", "#463a30"] },
    marsh: { sky: ["#2e2e28", "#4a4a3e", "#5e5e4e"], far: "#3a3a30", mid: "#2a2a22", near: "#20201a", ground: ["#3a3a2a", "#2e2e22", "#46463a"] },
    peak: { sky: ["#8a9aaa", "#b8c4d0", "#dce2e8"], far: "#9aa4b0", mid: "#7a8490", near: "#5a6470", ground: ["#c8ccd0", "#aab0b8", "#e0e4e8"] },
    volcano: { sky: ["#1a0c0a", "#3a1610", "#6a2818"], far: "#2a1410", mid: "#1e100c", near: "#160a08", ground: ["#2e1a14", "#24140e", "#3a2018"] },
  };
  const P = PALS[id];
  const SK = P.sky.map(rgbOf), steps = [];
  for (let k = 0; k <= 6; k++) { const u = k / 6 * 2, a = Math.min(1, Math.floor(u)); const m = mixc(SK[a], SK[a + 1], u - a); steps.push("#" + m.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")); }
  ditherV(x, 0, 0, 480, 150, steps);
  // long low clouds (or ash plumes), dithered at their soft edges
  if (id !== "mine" && id !== "forest") {
    const lit = css(mixc(SK[2], [255, 255, 255], id === "volcano" ? 0 : 0.15)), dark = css(mixc(SK[0], [0, 0, 0], 0.18));
    const bands = id === "volcano" ? [[34, 16], [70, 10]] : [[30, 9], [58, 13], [96, 8]];
    for (const [k, [cy, th]] of bands.entries()) for (let j = cy - th; j < cy + th; j++) for (let i = 0; i < 480; i++) {
      const v = n1(i, 20 + k, 0.011 + k * 0.004) * 0.7 + n1(i, 30 + k, 0.05) * 0.3;
      const w = 1 - Math.abs(j - cy + (v - 0.5) * th) / th;
      if (v * w > bayer(i, j) * 0.35 + 0.28) px(x, i, j, j > cy + th * 0.3 ? dark : id === "volcano" ? "#3a2018" : lit);
    }
  }
  if (id === "volcano") {
    // the cone with its glowing crater
    layer(x, 150, (i) => 30 + Math.abs(i - 300) * 0.55 + ridge(i, 3, 0.05, 6), (i, j, d) => (d < 2 && Math.abs(i - 300) < 26 ? "#e86a2a" : d < 1 ? "#4a2016" : P.far));
  }
  if (id === "mine") {
    // the cave: rock walls closing in, a timbered tunnel mouth
    shade(x, 0, 0, 480, 270, (i, j) => {
      const r = Math.hypot((i - 240) / 260, (j - 150) / 170);
      if (r < 0.78) return null;
      return css(mixc([34, 28, 24], [20, 16, 14], h2(i >> 3, j >> 3, 5) * 0.6 + (r - 0.78)));
    });
    rect(x, 190, 40, 12, 120, "#3a2a1a"); rect(x, 278, 40, 12, 120, "#3a2a1a"); rect(x, 184, 34, 112, 10, "#4a3422");
    rect(x, 202, 44, 76, 116, "#0a0808");
  } else {
    layer(x, 150, (i) => 70 + ridge(i, 1, 0.012, 40), (i, j, d) => (d < 1 ? css(mixc(rgbOf(P.far), [255, 255, 255], 0.1)) : P.far));
    layer(x, 200, (i) => 100 + ridge(i, 2, 0.02, 34), (i, j, d) => (d < 1 ? css(mixc(rgbOf(P.mid), [255, 255, 255], 0.08)) : P.mid));
  }
  if (id === "forest" || id === "marsh") {
    // trunks
    for (let t = 0; t < 14; t++) {
      const tx = Math.floor(h2(t, 1, 3) * 480), tw = 6 + Math.floor(h2(t, 2, 3) * 10), dark = id === "marsh" ? "#1a1a14" : "#141a10";
      rect(x, tx, 0, tw, 170, dark); rect(x, tx + 1, 0, 1, 170, id === "marsh" ? "#2a2a20" : "#22301c");
    }
  }
  if (id === "lake") {
    // the water, with a band of mist
    shade(x, 0, 120, 480, 180, (i, j) => {
      const u = (j - 120) / 60, ripple = (Math.floor(i / 6 + j * 0.7) + j) % 9 === 0;
      return ripple ? "#9aaab0" : css(mixc([120, 140, 150], [70, 90, 100], u));
    });
    for (let j = 108; j < 130; j++) for (let i = 0; i < 480; i++) if (bayer(i, j) < 0.4 * (1 - Math.abs(j - 119) / 11)) px(x, i, j, "#d0d4d0");
  }
  if (id === "peak") {
    // a sea of cloud below
    for (let j = 120; j < 175; j++) for (let i = 0; i < 480; i++) if (n1(i + j * 3, 5, 0.03) * 0.6 + (j - 120) / 110 > bayer(i, j) * 0.5 + 0.3) px(x, i, j, j % 7 === 0 ? "#c8d0d8" : "#e8ecf0");
  }
  if (id === "hill") {
    // a ruined watchtower far off, standing stones, and a dead tree bent by the wind
    const fr = css(mulc(rgbOf(P.far), 0.85));
    const ty = Math.round(70 + ridge(318, 1, 0.012, 40));
    rect(x, 312, ty - 22, 12, 24, fr); rect(x, 311, ty - 24, 3, 3, fr); rect(x, 316, ty - 24, 3, 3, fr); rect(x, 321, ty - 23, 3, 2, fr); rect(x, 316, ty - 14, 2, 3, css(mixc(rgbOf(P.sky[1]), [0, 0, 0], 0.2)));
    for (const [sx, h] of [[392, 14], [404, 19], [418, 12], [430, 16]]) {
      const by = Math.round(100 + ridge(sx, 2, 0.02, 34)) + 6;
      rect(x, sx, by - h, 6, h, "#3e4636"); rect(x, sx, by - h, 2, h, "#56604a"); rect(x, sx, by - h, 6, 1, "#6a7260");
    }
    const tb = Math.round(100 + ridge(70, 2, 0.02, 34)) + 10, tree = "#262c20";
    const branch = (bx, by, ang, len, w) => {
      for (let t = 0; t < len; t++) { const X = Math.round(bx + Math.cos(ang) * t), Y = Math.round(by - Math.sin(ang) * t); rect(x, X, Y, w, 1, tree); }
      if (len > 5) { const ex = bx + Math.cos(ang) * len, ey = by - Math.sin(ang) * len; branch(ex, ey, ang + 0.5, len * 0.6, Math.max(1, w - 1)); branch(ex, ey, ang - 0.35, len * 0.7, Math.max(1, w - 1)); }
    };
    branch(70, tb, 1.35, 22, 3);
  }
  // the ground where things are picked: soft strata, tufts, stones
  const G = P.ground.map(rgbOf);
  shade(x, 0, 150, 480, 270, (i, j) => {
    const top = 156 + ridge(i, 9, 0.015, 14);
    if (j < top) return null;
    if (j < top + 1) return css(G[2]);
    const depth = (j - top) / 110;
    const n = (h2(i >> 3, j >> 2, 4) + h2((i + 4) >> 3, (j + 2) >> 2, 5)) * 0.35 + h2(i >> 1, j >> 1, 6) * 0.3;
    let col = n < 0.33 ? G[1] : n > 0.78 ? G[2] : G[0];
    col = mixc(col, mulc(G[1], 0.8), Math.min(0.5, depth * 0.5));
    return css(col);
  });
  for (let k = 0; k < 120; k++) {
    const i = Math.floor(h2(k, 3, 7) * 480), j = 160 + Math.floor(h2(k, 4, 7) * 108), kind = h2(k, 5, 7);
    if (kind < 0.55) { for (let b = -2; b <= 2; b++) for (let hh = 0; hh < 2 + (b === 0 ? 3 : 1) - Math.abs(b) * 0.5; hh++) px(x, i + b * (hh > 1 ? 1 : 1), j - hh, hh > 1 ? P.ground[2] : css(mulc(G[2], 0.85))); }
    else if (kind < 0.8) { rect(x, i, j, 5, 3, P.near); rect(x, i + 1, j, 3, 1, css(mixc(G[2], [200, 200, 200], 0.2))); }
  }
  // props that belong to each ground
  const rng = (k, s) => h2(k, s, 31);
  if (id === "hill") for (let k = 0; k < 14; k++) { const i = 20 + rng(k, 1) * 440, j = 170 + rng(k, 2) * 90; px(x, i, j, "#d8d0e8"); px(x, i + 1, j - 1, "#c8c0d8"); }
  if (id === "forest") {
    for (let k = 0; k < 4; k++) { const tx = [8, 120, 350, 452][k], tw = [26, 14, 18, 30][k]; rect(x, tx, 0, tw, 270, "#0c100a"); rect(x, tx + 2, 0, 2, 270, "#1a2414"); }
    for (let k = 0; k < 30; k++) { const i = rng(k, 1) * 480, j = 160 + rng(k, 2) * 100; px(x, i, j, "#8ad070"); }
  }
  if (id === "marsh") {
    shade(x, 0, 170, 480, 270, (i, j) => (n1(i * 0.6 + j * 7.3, 8, 0.05) > 0.72 ? (j % 3 === 0 ? "#4a4e44" : "#2a2e28") : null));
    for (let k = 0; k < 40; k++) { const i = Math.floor(rng(k, 1) * 480), j = 175 + Math.floor(rng(k, 2) * 90), h = 8 + Math.floor(rng(k, 3) * 10); for (let t = 0; t < h; t++) px(x, i + Math.round(t * 0.15), j - t, t > h - 3 ? "#6a5a3a" : "#4a4a30"); }
  }
  if (id === "mine") {
    for (let i = 0; i < 480; i++) { px(x, i, 238, "#5a4a3a"); px(x, i, 252, "#5a4a3a"); if (i % 12 === 0) rect(x, i, 236, 4, 19, "#3a2a1e"); }
  }
  if (id === "peak") for (let k = 0; k < 10; k++) { const i = rng(k, 1) * 460, j = 180 + rng(k, 2) * 80; rect(x, i, j, 14, 8, "#5a6470"); rect(x, i + 1, j, 12, 3, "#f0f4f8"); }
  if (id === "volcano") {
    for (let k = 0; k < 16; k++) { let i = rng(k, 1) * 480, j = 170 + rng(k, 2) * 90; for (let t = 0; t < 14; t++) { i += rng(k, t + 9) * 3 - 1; j += rng(k, t + 40) * 2 - 1; px(x, i, j, t % 4 === 0 ? "#f0a050" : "#c8401a"); } }
  }
  if (id === "lake") for (let k = 0; k < 30; k++) { const i = Math.floor(rng(k, 1) * 480), j = 168 + Math.floor(rng(k, 2) * 30), h = 6 + Math.floor(rng(k, 3) * 8); for (let t = 0; t < h; t++) px(x, i, j - t, "#5a6a4a"); }
  // dark grass in the near foreground frames the scene
  if (id !== "mine") {
    const fg = css(mixc(rgbOf(P.near), [0, 0, 0], 0.45));
    for (let k = 0; k < 70; k++) {
      const side = k % 2, i0 = side ? 479 - Math.floor(h2(k, 7, 9) * 110) : Math.floor(h2(k, 7, 9) * 110);
      const edge = side ? 479 - i0 : i0, h = Math.max(3, 26 - edge * 0.22 + h2(k, 8, 9) * 10), lean = (h2(k, 9, 9) - 0.5) * 0.5 + (side ? -0.15 : 0.15);
      for (let t = 0; t < h; t++) rect(x, Math.round(i0 + lean * t), 270 - t, t < h * 0.6 ? 2 : 1, 1, fg);
    }
  }
  // a soft darkening towards the bottom corners
  shade(x, 0, 200, 480, 270, (i, j) => {
    const e = Math.min(i, 479 - i) / 90 + (269 - j) / 80;
    return e < 1 && e < bayer(i, j) * 0.6 + 0.4 ? css(mixc(rgbOf(P.near), [0, 0, 0], 0.5)) : null;
  });
  return c;
}

// where things can show up in each ground: [x, y] in the 480x270 scene
export function placeSpots(place) {
  const out = [];
  for (let k = 0; k < 40 && out.length < 14; k++) {
    const sx = 40 + Math.floor(h2(k, 1, place.day) * 400), sy = 176 + Math.floor(h2(k, 2, place.day) * 58);
    if (out.every(([a, b]) => Math.hypot(a - sx, (b - sy) * 1.6) > 44)) out.push([sx, sy]);
  }
  return out;
}

// ------------------------------------------------------------------ the map
export const MAP_POS = { hill: [150, 70], forest: [92, 132], lake: [218, 150], mine: [300, 92], marsh: [160, 208], peak: [372, 52], volcano: [404, 168] };
export const CITY_POS = [64, 210];

export function mapBg() {
  const [c, x] = canvas(480, 270);
  // parchment with stains
  shade(x, 0, 0, 480, 270, (i, j) => {
    const v = n1(i + j * 7, 3, 0.02) * 0.5 + n1(j + i * 3, 4, 0.015) * 0.5;
    const edge = Math.min(i, 479 - i, j, 269 - j);
    let col = mixc([200, 180, 140], [226, 210, 172], v);
    if (edge < 18) col = mixc(col, [120, 90, 60], (1 - edge / 18) * 0.5);
    if (h2(i, j, 1) < 0.04) col = mulc(col, 0.94);
    return css(col);
  });
  // the sea to the south-west, hatched
  shade(x, 0, 0, 480, 270, (i, j) => {
    const coast = 150 + n1(i, 7, 0.03) * 30 + i * 0.35;
    if (j < coast || i > 200) return null;
    return (i + j * 2) % 7 === 0 ? "#6a7a7a" : (j % 4 === 0 && (i >> 2) % 3 === 0) ? "#8a9688" : null;
  });
  const ink = "#4a3420", ink2 = "#7a5a3a";
  // the coastline
  for (let i = 0; i < 200; i++) { const j = Math.round(150 + n1(i, 7, 0.03) * 30 + i * 0.35); px(x, i, j, ink); }
  // roads, dotted
  const road = (a, b) => { const [x0, y0] = a, [x1, y1] = b, n = Math.hypot(x1 - x0, y1 - y0); for (let k = 0; k < n; k += 3) px(x, Math.round(x0 + (x1 - x0) * k / n), Math.round(y0 + (y1 - y0) * k / n + Math.sin(k * 0.08) * 3), ink2); };
  road(CITY_POS, MAP_POS.hill); road(MAP_POS.hill, MAP_POS.forest); road(MAP_POS.hill, MAP_POS.lake); road(MAP_POS.hill, MAP_POS.mine);
  road(MAP_POS.lake, MAP_POS.marsh); road(MAP_POS.mine, MAP_POS.peak); road(MAP_POS.lake, MAP_POS.volcano); road(CITY_POS, MAP_POS.marsh);
  // little drawn symbols
  const tri = (cx, cy, s, fill) => { for (let k = 0; k < s; k++) { rect(x, cx - k, cy - s + k, k * 2 + 1, 1, fill); px(x, cx - k, cy - s + k, ink); px(x, cx + k, cy - s + k, ink); } };
  for (const [mx, my] of [[300, 80], [320, 96], [282, 98], [372, 44], [356, 58], [390, 60], [404, 160]]) tri(mx, my, 9, "#b8a07a");
  for (let k = 0; k < 9; k++) { const tx = 70 + (k % 3) * 12 + (k >> 2) * 4, ty = 120 + (k >> 1) * 7; tri(tx, ty, 5, "#8a9a6a"); px(x, tx, ty + 1, ink); }
  return c;
}

// ------------------------------------------------------------------ the title logo
// serif capitals, 13 x 20; the I is a phial and the A's bar is a star
const GLYPH = {
  A: ["......#......", ".....###.....", ".....###.....", "....##.##....", "....##.##....", "....##.###...", "...##...##...", "...##...##...", "...##...###..", "..##.....##..", "..##.....##..", "..##.....###.", ".##.......##.", ".##.......##.", ".##.......###", "##.........##", "##.........##", "##.........##", "###.......###", "####.....####"],
  L: ["#####........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.........", ".###.......##", ".###.......##", ".###......###", ".###########.", "############."],
  C: ["....######...", "..###....###.", ".###......##.", ".##........#.", "###..........", "###..........", "###..........", "###..........", "###..........", "###..........", "###..........", "###..........", "###..........", "###..........", "###..........", ".##........#.", ".###......##.", "..###....###.", "...#######...", "....#####...."],
  H: ["#####...#####", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###########.", ".###########.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", ".###.....###.", "#####...#####"],
  E: ["############.", ".###......##.", ".###.......#.", ".###.........", ".###.........", ".###.........", ".###.....#...", ".###....##...", ".#########...", ".###....##...", ".###.....#...", ".###.........", ".###.........", ".###.........", ".###.........", ".###.......#.", ".###......##.", ".###.....###.", ".###########.", "############."],
  M: ["###.......###", ".###.....###.", ".####...####.", ".####...####.", ".##.##.##.##.", ".##.##.##.##.", ".##..###..##.", ".##..###..##.", ".##...#...##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", ".##.......##.", "####.....####"],
  I: [".....###.....", "....#####....", ".....#.#.....", ".....#.#.....", ".....#.#.....", ".....#.#.....", ".....#.#.....", "....#...#....", "...#.....#...", "..#.......#..", ".#.........#.", ".#.........#.", "#...........#", "#...........#", "#...........#", "#...........#", ".#.........#.", ".#.........#.", "..##.....##..", "....#####...."],
};
(function buildA() {
  const rows = [];
  for (let j = 0; j < 20; j++) {
    const r = new Array(13).fill(".");
    const half = 0.6 + j * 0.3;
    const L0 = Math.round(6 - half - 0.4), R0 = Math.round(6 + half);
    for (let i = L0; i <= L0 + 2; i++) if (i >= 0 && i < 13) r[i] = "#";
    for (let i = R0 - 2; i <= R0; i++) if (i >= 0 && i < 13) r[i] = "#";
    if (j === 19) { for (let i = 0; i < 4; i++) r[i] = "#"; for (let i = 9; i < 13; i++) r[i] = "#"; }
    rows.push(r.join(""));
  }
  GLYPH.A = rows;
})();
const GOLD = ["#3a2410", "#6a4418", "#a06a24", "#c8943a", "#e8c060", "#fbe7a4"];

export function logo() {
  const word = "ALCHEMIA", S = 2, GW = 13, GH = 20, gap = 3;
  const W = word.length * (GW + gap) * S + 16, H = GH * S + 18;
  const [c, x] = canvas(W, H);
  const mask = Array.from({ length: H }, () => new Uint8Array(W));
  const isPhial = Array.from({ length: H }, () => new Uint8Array(W));
  let ox = 8;
  for (const ch of word) {
    const g = GLYPH[ch];
    for (let j = 0; j < GH; j++)
      for (let i = 0; i < GW; i++) if (g[j][i] === "#") for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) { mask[6 + j * S + a][ox + i * S + b] = 1; if (ch === "I") { isPhial[6 + j * S + a][ox + i * S + b] = 1; mask[6 + j * S + a][ox + i * S + b + 1] ||= 1; isPhial[6 + j * S + a][ox + i * S + b + 1] = 1; } }
    if (ch === "I") {
      // fill the phial's belly with a red liquid
      for (let j = 13; j < GH - 1; j++) for (let i = 1; i < GW - 1; i++) {
        const inside = g[j].indexOf("#") < i && g[j].lastIndexOf("#") > i;
        if (inside) for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) { mask[6 + j * S + a][ox + i * S + b] = 2; }
      }
    }
    if (ch === "A") {
      // the star where the bar should be
      const sx = ox + 6.5 * S, sy = 6 + 12.5 * S;
      for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) {
        const r = Math.abs(i) + Math.abs(j), arm = Math.min(Math.abs(i), Math.abs(j));
        if (r <= 2 || (arm === 0 && r <= 5)) mask[Math.round(sy + j)][Math.round(sx + i)] = r <= 1 ? 4 : 3;
      }
    }
    ox += (GW + gap) * S;
  }
  // drop shadow, outline, then the gold with a bevel lit from the top left
  const at = (i, j) => (j >= 0 && j < H && i >= 0 && i < W ? mask[j][i] : 0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!at(i, j) && at(i - 2, j - 3)) px(x, i, j, "#0a0608");
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!at(i, j) && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) px(x, i, j, "#120a08");
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const m = at(i, j);
      if (!m) continue;
      const v = (j - 6) / (GH * S);
      if (m === 2) { px(x, i, j, !at(i - 2, j) || !at(i - 1, j - 1) ? "#e0604a" : v > 0.88 ? "#5a1010" : !at(i + 2, j) ? "#781818" : "#a42424"); continue; }
      if (m === 4) { px(x, i, j, "#ffffff"); continue; }
      if (m === 3) { px(x, i, j, Math.abs(i - Math.round(i)) || true ? (at(i - 1, j) === 3 && at(i, j - 1) === 3 ? GOLD[5] : GOLD[4]) : GOLD[4]); continue; }
      let k = v < 0.15 ? 5 : v < 0.35 ? 4 : v < 0.55 ? 3 : v < 0.62 ? 5 : v < 0.8 ? 3 : 2;
      if (!at(i - 1, j) || !at(i, j - 1)) k = Math.min(5, k + 1);
      if (!at(i + 1, j) || !at(i, j + 1)) k = Math.max(1, k - 2);
      if (isPhial[j][i]) k = Math.min(k, 4);
      px(x, i, j, GOLD[k]);
    }
  return c;
}
