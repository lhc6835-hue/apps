// The frame loop, scaling, input, the text layer and the effects layer.
import { createFrame, clearFrame, createFx } from "./core/index.js";

export const W = 480, H = 270;
export const G = {
  W, H, t: 0, dt: 0, scene: null, scenes: {}, modal: null,
  input: { x: 0, y: 0, down: false, pressed: false, released: false, sx: 0, sy: 0, moved: false, wheel: 0, key: null, consumed: false },
  shakeT: 0, shakeA: 0, fade: 0, fadeDir: 0, next: null,
};

// ---------------------------------------------------------------- canvases
const game = document.createElement("canvas");
game.width = W; game.height = H;
const textC = document.createElement("canvas");
const ctx = game.getContext("2d");
const tctx = textC.getContext("2d");
ctx.imageSmoothingEnabled = false;
G.ctx = ctx;
let S = 1; // text canvas pixels per game pixel

function layout() {
  const dpr = window.devicePixelRatio || 1;
  const vw = window.innerWidth, vh = window.innerHeight;
  let k = Math.min(vw / W, vh / H);
  const dev = Math.floor(k * dpr);
  if (dev >= 2) k = dev / dpr; // whole device pixels per game pixel when we can
  const cw = Math.round(W * k), ch = Math.round(H * k);
  for (const c of [game, textC]) {
    c.style.width = cw + "px"; c.style.height = ch + "px";
    c.style.left = Math.round((vw - cw) / 2) + "px"; c.style.top = Math.round((vh - ch) / 2) + "px";
  }
  textC.width = Math.round(cw * dpr); textC.height = Math.round(ch * dpr);
  S = textC.width / W;
}

export function mount() {
  document.body.style.cssText = "margin:0;background:#0a080a;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none";
  for (const c of [game, textC]) c.style.cssText = "position:absolute;image-rendering:pixelated;image-rendering:crisp-edges";
  document.body.append(game, textC);
  layout();
  window.addEventListener("resize", layout);
  const pos = (e) => {
    const r = textC.getBoundingClientRect();
    G.input.x = ((e.clientX - r.left) / r.width) * W;
    G.input.y = ((e.clientY - r.top) / r.height) * H;
  };
  textC.addEventListener("pointerdown", (e) => {
    pos(e); textC.setPointerCapture?.(e.pointerId);
    Object.assign(G.input, { down: true, pressed: true, sx: G.input.x, sy: G.input.y, moved: false });
    G.onFirstInput?.();
  });
  textC.addEventListener("pointermove", (e) => {
    pos(e);
    if (G.input.down && Math.hypot(G.input.x - G.input.sx, G.input.y - G.input.sy) > 4) G.input.moved = true;
  });
  const up = (e) => { pos(e); if (G.input.down) { G.input.down = false; G.input.released = true; } };
  textC.addEventListener("pointerup", up);
  textC.addEventListener("pointercancel", up);
  textC.addEventListener("wheel", (e) => { G.input.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  window.addEventListener("keydown", (e) => { G.input.key = e.key; G.onFirstInput?.(); });
  textC.addEventListener("contextmenu", (e) => e.preventDefault());
}

// ---------------------------------------------------------------- text
const FAM = { m: "Galmuri11", s: "Galmuri9", b: "Galmuri11B" };
const SIZE = { s: 10, m: 12, l: 16, xl: 24 };
let queue = [];
const meas = document.createElement("canvas").getContext("2d");
function font(size, bold) {
  const px = SIZE[size] ?? size;
  const fam = bold ? FAM.b : px <= 10 ? FAM.s : FAM.m;
  return [px, `"${fam}", "Galmuri11", sans-serif`];
}
export function measure(str, size = "m", bold = false) {
  const [px, fam] = font(size, bold);
  meas.font = `${px}px ${fam}`;
  return meas.measureText(str).width;
}
export function wrap(str, size, maxW, bold) {
  const out = [];
  for (const para of String(str).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const cand = line ? line + " " + word : word;
      if (measure(cand, size, bold) <= maxW) { line = cand; continue; }
      if (line) out.push(line);
      if (measure(word, size, bold) <= maxW) { line = word; continue; }
      line = "";
      for (const ch of word) { if (measure(line + ch, size, bold) > maxW) { out.push(line); line = ch; } else line += ch; }
    }
    out.push(line);
  }
  return out;
}
// queue text in game pixels; drawn crisp on the text canvas at the end of the frame
export function text(str, x, y, o = {}) {
  const size = o.size ?? "m", bold = !!o.bold;
  const lines = o.maxW ? wrap(str, size, o.maxW, bold) : String(str).split("\n");
  const [px] = font(size, bold);
  const lh = o.lh ?? Math.round(px * 1.35);
  lines.forEach((ln, i) => queue.push({ s: ln, x, y: y + i * lh, size, bold, c: o.c ?? "#e8dcc0", a: o.align ?? "left", sh: o.sh === undefined ? "rgba(0,0,0,0.55)" : o.sh, al: o.alpha ?? 1 }));
  return lines.length * lh;
}
export function dropText() { queue = []; }
// a panel drawn over earlier text hides it (the text canvas sits above every game pixel)
export function occlude(x, y, w, h) {
  queue = queue.filter((q) => {
    const [px] = font(q.size, q.bold);
    if (q.y >= y + h || q.y + px <= y) return true;
    const tw = measure(q.s, q.size, q.bold), x0 = q.a === "center" ? q.x - tw / 2 : q.a === "right" ? q.x - tw : q.x;
    return x0 >= x + w || x0 + tw <= x;
  });
}

function flushText() {
  tctx.setTransform(1, 0, 0, 1, 0, 0);
  tctx.clearRect(0, 0, textC.width, textC.height);
  tctx.textBaseline = "top";
  const fadeA = 1 - G.fade;
  for (const q of queue) {
    const [px, fam] = font(q.size, q.bold);
    tctx.font = `${Math.round(px * S)}px ${fam}`;
    tctx.textAlign = q.a;
    tctx.globalAlpha = q.al * fadeA;
    const X = Math.round(q.x * S), Y = Math.round(q.y * S);
    if (q.sh) { tctx.fillStyle = q.sh; tctx.fillText(q.s, X + Math.max(1, Math.round(S * 0.5)), Y + Math.max(1, Math.round(S * 0.5))); }
    tctx.fillStyle = q.c;
    tctx.fillText(q.s, X, Y);
  }
  tctx.globalAlpha = 1;
  queue = [];
}

// ---------------------------------------------------------------- effects
const frame = createFrame(W, H);
const fxColor = new ImageData(W, H), fxLight = new ImageData(W, H);
const c32 = new Uint32Array(fxColor.data.buffer), l32 = new Uint32Array(fxLight.data.buffer);
const [colC, colX] = mk(W, H), [litC, litX] = mk(W, H);
function mk(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
let live = [];
export const fx = {
  add(mod, o = {}, layer = 1) {
    const inst = { f: createFx(mod, o), layer, mod };
    live.push(inst);
    return { stop: () => inst.f.stop(), set: (k, v) => (inst.f.options[k] = v), get done() { return inst.f.done(); }, kill: () => (live = live.filter((q) => q !== inst)) };
  },
  clear() { live = []; },
  update(dt, paused) {
    for (const q of live) if (!paused || q.layer === 9) q.f.update(dt);
    live = live.filter((q) => !q.f.done());
  },
  render(layer = 1, dx = 0, dy = 0) {
    const mine = live.filter((q) => q.layer === layer);
    if (!mine.length) return;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (const q of mine) {
      const m = q.f.meta, o = q.f.options, [sw, sh] = m.size, [ox, oy] = m.origin;
      x0 = Math.min(x0, o.x - Math.max(ox, sw - ox)); x1 = Math.max(x1, o.x + Math.max(ox, sw - ox));
      y0 = Math.min(y0, o.y - oy); y1 = Math.max(y1, o.y + sh - oy);
    }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) return;
    clearFrame(frame);
    for (const q of mine) q.f.draw(frame);
    const C = frame.color, L = frame.light;
    for (let j = y0; j < y1; j++) {
      const a = j * W + x0, b = j * W + x1;
      c32.set(C.subarray(a, b), a);
      for (let i = a; i < b; i++) { const l = L[i] & 0xffffff; l32[i] = l ? l | 0xff000000 : 0xff000000; }
    }
    const w = x1 - x0, h = y1 - y0;
    colX.putImageData(fxColor, 0, 0, x0, y0, w, h);
    litX.putImageData(fxLight, 0, 0, x0, y0, w, h);
    ctx.drawImage(colC, x0, y0, w, h, x0 + dx, y0 + dy, w, h);
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(litC, x0, y0, w, h, x0 + dx, y0 + dy, w, h);
    ctx.globalCompositeOperation = "source-over";
  },
};

// ---------------------------------------------------------------- scenes and the loop
export function go(name, args) {
  if (G.next) return;
  G.next = { name, args };
  G.fadeDir = 1;
}
function enter(name, args) {
  fx.clear();
  G.scene = G.scenes[name];
  G.sceneName = name;
  G.modal = null;
  G.scene.enter?.(args);
}
export function start(first, args) {
  enter(first, args);
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    G.dt = dt; G.t += dt;
    // fades between scenes
    if (G.fadeDir > 0) { G.fade = Math.min(1, G.fade + dt * 4); if (G.fade >= 1) { const n = G.next; G.next = null; G.fadeDir = -1; enter(n.name, n.args); } }
    else if (G.fadeDir < 0) { G.fade = Math.max(0, G.fade - dt * 4); if (G.fade <= 0) G.fadeDir = 0; }
    if (G.shakeT > 0) G.shakeT -= dt;
    const sx = G.shakeT > 0 ? Math.round(Math.sin(G.t * 90) * G.shakeA) : 0, sy = G.shakeT > 0 ? Math.round(Math.cos(G.t * 77) * G.shakeA * 0.6) : 0;
    G.sx = sx; G.sy = sy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a080a"; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(1, 0, 0, 1, sx, sy);
    G.input.consumed = false;
    if (!G.next || G.fadeDir < 0) {
      if (G.modal) { G.scene.draw?.(dt, true); dropText(); G.modal.draw(dt); }
      else { G.scene.update?.(dt); G.scene.draw?.(dt, false); }
    } else G.scene.draw?.(dt, true);
    fx.update(dt, !!G.modal);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (G.fade > 0) { ctx.fillStyle = `rgba(6,4,6,${G.fade})`; ctx.fillRect(0, 0, W, H); }
    flushText();
    Object.assign(G.input, { pressed: false, released: false, wheel: 0, key: null });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
export function shake(a = 2, t = 0.25) { G.shakeA = a; G.shakeT = t; }

// input helpers (immediate mode)
export const inRect = (x, y, r) => x >= r[0] && y >= r[1] && x < r[0] + r[2] && y < r[1] + r[3];
export function hover(r) { return inRect(G.input.x, G.input.y, r); }
export function clicked(r) {
  const I = G.input;
  if (!I.released || I.moved || I.consumed) return false;
  if (inRect(I.x, I.y, r) && inRect(I.sx, I.sy, r)) { I.consumed = true; return true; }
  return false;
}
export function pressedIn(r) { const I = G.input; return I.pressed && inRect(I.x, I.y, r); }
