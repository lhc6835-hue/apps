// Immediate-mode UI in game pixels: wood and parchment panels, brass buttons, icon cells, bars, toggles.
import { G, text, clicked, hover, measure, wrap, occlude } from "./engine.js";
import { audio } from "./audio.js";
import { icon, iconShadow } from "./art/icons.js";

export const COL = {
  ink: "#140e14", wood0: "#1e1410", wood1: "#2e2018", wood2: "#43301f", wood3: "#5e4428", brass0: "#4a3418", brass1: "#8a6a30",
  brass2: "#c8a050", brass3: "#f0d890", paper0: "#8a7450", paper1: "#c8b088", paper2: "#e0d0a8", paper3: "#f0e6c8",
  text: "#e8dcc0", dim: "#a89a80", dark: "#3a2a1a", red: "#c85a4a", green: "#8ab870", gold: "#e8c060",
};

const r = (x, y, w, h, c) => { G.ctx.fillStyle = c; G.ctx.fillRect(x, y, w, h); };
export const rect = r;

export function panel(x, y, w, h, kind = "wood") {
  x |= 0; y |= 0; w |= 0; h |= 0;
  occlude(x, y, w, h);
  if (kind === "paper") {
    r(x, y, w, h, COL.ink);
    r(x + 1, y + 1, w - 2, h - 2, COL.paper2);
    r(x + 1, y + h - 3, w - 2, 2, COL.paper1);
    r(x + 1, y + 1, w - 2, 1, COL.paper3);
    r(x + 1, y + 1, 1, h - 2, COL.paper3);
    r(x + w - 2, y + 1, 1, h - 2, COL.paper1);
    // worn corners
    for (const [cx, cy] of [[x + 1, y + 1], [x + w - 2, y + 1], [x + 1, y + h - 2], [x + w - 2, y + h - 2]]) r(cx, cy, 1, 1, COL.paper0);
    return;
  }
  if (kind === "dark") {
    G.ctx.fillStyle = "rgba(10,6,10,0.82)"; G.ctx.fillRect(x, y, w, h);
    r(x, y, w, 1, COL.brass0); r(x, y + h - 1, w, 1, COL.brass0); r(x, y, 1, h, COL.brass0); r(x + w - 1, y, 1, h, COL.brass0);
    return;
  }
  r(x, y, w, h, COL.ink);
  r(x + 1, y + 1, w - 2, h - 2, COL.wood1);
  r(x + 1, y + 1, w - 2, 1, COL.wood3);
  r(x + 1, y + h - 2, w - 2, 1, COL.wood0);
  // grain
  for (let j = y + 4; j < y + h - 3; j += 5) r(x + 3, j, w - 6, 1, (j >> 2) % 3 ? COL.wood0 : COL.wood2);
  // brass corners
  for (const [cx, cy] of [[x, y], [x + w - 4, y], [x, y + h - 4], [x + w - 4, y + h - 4]]) { r(cx, cy, 4, 4, COL.brass1); r(cx + 1, cy + 1, 2, 2, COL.brass2); }
}

// a button; returns true when clicked
export function button(x, y, w, h, label, o = {}) {
  const R = [x, y, w, h], on = !o.disabled, hot = on && hover(R), down = hot && G.input.down;
  const k = o.kind ?? "brass";
  r(x, y, w, h, COL.ink);
  if (k === "brass") {
    r(x + 1, y + 1, w - 2, h - 2, !on ? "#3a3028" : down ? COL.brass0 : hot ? "#a07c3a" : COL.brass1);
    r(x + 1, y + 1, w - 2, 1, !on ? "#4a3e32" : down ? COL.brass1 : COL.brass2);
    r(x + 1, y + h - 2, w - 2, 1, COL.brass0);
  } else if (k === "wood") {
    r(x + 1, y + 1, w - 2, h - 2, down ? COL.wood1 : hot ? COL.wood3 : COL.wood2);
    r(x + 1, y + 1, w - 2, 1, hot ? COL.brass1 : COL.wood3);
  } else if (k === "red") {
    r(x + 1, y + 1, w - 2, h - 2, down ? "#4a1414" : hot ? "#8a2a24" : "#6e2020");
    r(x + 1, y + 1, w - 2, 1, "#a04a3a");
  }
  if (label) text(label, x + w / 2, y + Math.round((h - (o.size === "s" ? 10 : 12)) / 2) + (down ? 1 : 0), { align: "center", size: o.size ?? "m", c: !on ? "#7a6a5a" : k === "brass" ? "#241808" : COL.text, sh: k === "brass" ? "rgba(255,240,200,0.35)" : undefined, bold: o.bold });
  if (on && clicked(R)) { audio.sfx(o.sfx ?? "click"); return true; }
  return false;
}

// a cell holding an item; count shown at the corner
export function cell(x, y, id, n, o = {}) {
  const sel = o.selected, hot = hover([x, y, 24, 24]);
  r(x, y, 24, 24, sel ? COL.brass2 : COL.ink);
  r(x + 1, y + 1, 22, 22, sel ? "#3a2c1a" : hot ? "#2e241c" : "#1a1412");
  r(x + 1, y + 22, 22, 1, "#0e0a0a");
  if (id) {
    const ic = o.shadow ? iconShadow(id) : icon(id);
    G.ctx.globalAlpha = o.dim ? 0.4 : 1;
    G.ctx.drawImage(ic, x + 4, y + 3);
    G.ctx.globalAlpha = 1;
    if (n != null && n !== Infinity && n > 1) text(String(n), x + 23, y + 14, { size: "s", align: "right", c: "#f0e6c8", sh: "#000" });
    if (n === Infinity) text("∞", x + 23, y + 13, { size: "s", align: "right", c: "#a8d0e0", sh: "#000" });
  }
}

export function bar(x, y, w, h, v, c = COL.gold, back = "#1a1210") {
  r(x, y, w, h, COL.ink); r(x + 1, y + 1, w - 2, h - 2, back);
  const f = Math.max(0, Math.min(1, v)) * (w - 2);
  if (f > 0) { r(x + 1, y + 1, f, h - 2, c); r(x + 1, y + 1, f, 1, "rgba(255,255,255,0.25)"); }
}

// the two sound switches, drawn as small brass plates with pixel glyphs
const NOTE = ["..##", "..#.", "..#.", "###.", "##..."];
const SPK = ["..#.", ".##.", "###.", ".##.", "..#."];
function glyph(rows, x, y, c) { rows.forEach((row, j) => [...row].forEach((ch, i) => ch === "#" && r(x + i, y + j, 1, 1, c))); }
export function soundToggles(x, y) {
  const items = [["music", NOTE], ["sfx", SPK]];
  items.forEach(([k, g], i) => {
    const X = x + i * 16, R = [X, y, 14, 12], on = audio.on(k), hot = hover(R);
    r(X, y, 14, 12, COL.ink); r(X + 1, y + 1, 12, 10, hot ? COL.wood3 : COL.wood2);
    glyph(g, X + 4, y + 3, on ? COL.brass3 : "#6a5a4a");
    if (!on) { for (let d = 0; d < 9; d++) r(X + 2 + d, y + 1 + d, 1, 1, COL.red); }
    if (clicked(R)) { audio.toggle(k); audio.sfx("click"); }
  });
}

// a small speech or note box with an arrow, used by the tutorial
export function note(x, y, w, str, o = {}) {
  const lines = wrap(str, "s", w - 12).length;
  const h = o.h ?? lines * 13 + 10 + (o.sign ? 12 : 0);
  if (o.bottom) y = o.bottom - h;
  panel(x, y, w, h, "paper");
  text(str, x + 6, y + 6, { size: "s", c: COL.dark, sh: null, maxW: w - 12, lh: 13 });
  if (o.sign) text(o.sign, x + w - 6, y + h - 14, { size: "s", c: "#7a5a3a", sh: null, align: "right" });
  return h;
}

// a pulsing frame around a rect, to point at something
export function pointAt(R, label) {
  if (!R) return;
  const k = 0.5 + 0.5 * Math.sin(G.t * 6), c = k > 0.5 ? COL.brass3 : COL.brass2;
  const [x, y, w, h] = R;
  r(x - 2, y - 2, w + 4, 1, c); r(x - 2, y + h + 1, w + 4, 1, c); r(x - 2, y - 2, 1, h + 4, c); r(x + w + 1, y - 2, 1, h + 4, c);
  const ax = x + w / 2, ay = y - 6 - Math.round(k * 2);
  for (let d = 0; d < 4; d++) r(ax - d, ay - d, d * 2 + 1, 1, c);
  if (label) text(label, ax, ay - 16, { size: "s", align: "center", c: COL.brass3 });
}

export function silverIcon(x, y) {
  r(x + 1, y, 5, 7, COL.ink); r(x, y + 1, 7, 5, COL.ink);
  r(x + 1, y + 1, 5, 5, "#a8acb8"); r(x + 2, y + 1, 2, 1, "#e8ecf0"); r(x + 1, y + 2, 1, 2, "#e8ecf0"); r(x + 3, y + 3, 1, 1, "#6a6e7a");
}
