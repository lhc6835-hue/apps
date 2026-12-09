// 참가자 캐릭터: 직접 디자인한 16x20 꼬마 캐릭터. 머리 모양·피부·옷 색·안경을 조합하고
// 표정(보통·웃음·놀람·기절·울상·전투)과 포즈(대기·달리기·만세·넘어짐)를 바꿔 그린다.
// 외곽선은 검정 한 색이 아니라 맞닿은 색을 어둡게 한 셀렉티브 아웃라인.

import { hex, mix, scale, hash, rgb } from "./core.js";

const INK = hex("#17111f");
export const SKINS = [
  ["#ffe0c4", "#f0b898"],
  ["#f6c8a0", "#dc9c76"],
  ["#dca078", "#b87854"],
  ["#a8704c", "#80502f"],
];
export const HAIRS = ["#2b2233", "#5a3524", "#8a5a2e", "#e8c25a", "#c8482c", "#f08cc0", "#4a74d4", "#e6e6f2", "#3aa070", "#8a58d0", "#1f2a44"];
export const SHIRTS = [
  "#e8434f", "#3f8cff", "#ffc93c", "#3ccf6e", "#b45cff", "#ff8a2a", "#2ad4d0", "#ff6fb5",
  "#8ad13c", "#5a6cff", "#d4a26a", "#f2f2f2", "#2e3a5c", "#c0304a", "#1fa38a", "#ffe08a",
];
const PANTS = ["#2c3350", "#3b2a22", "#24324a", "#41414f", "#4a2a40", "#203a30"];
export const STYLES = ["short", "spiky", "long", "bob", "bun", "cap", "twin"];

/** 이름과 순번으로 정해지는 외모 (같은 이름이면 늘 같은 모습). */
export function lookFor(name, index) {
  const h = hash(...[...String(name)].map((c) => c.charCodeAt(0)), 77);
  const r = (k, n) => hash(h, k) % n;
  return {
    skin: r(1, 10) < 6 ? r(2, 2) : r(3, SKINS.length),
    hair: HAIRS[r(4, HAIRS.length)],
    style: STYLES[r(5, STYLES.length)],
    shirt: SHIRTS[index % SHIRTS.length],
    pants: PANTS[r(6, PANTS.length)],
    glasses: r(7, 7) === 0,
    stripe: r(8, 4) === 0,
  };
}

const GW = 16, GH = 20;
export const FOOT_X = 8, FOOT_Y = 19;
const cache = new Map();

/**
 * 스프라이트 빌드: pose idle|run1|run2|cheer|down|sit, expr normal|happy|shock|dead|sad|fight
 */
export function build(look, pose = "idle", expr = "normal") {
  const key = JSON.stringify(look) + pose + expr;
  let s = cache.get(key);
  if (s) return s;
  const g = Array.from({ length: GH }, () => new Array(GW).fill(null));
  const C = {
    s: hex(SKINS[look.skin][0]), S: hex(SKINS[look.skin][1]),
    h: hex(look.hair), H: scale(hex(look.hair), 0.72), i: mix(hex(look.hair), hex("#ffffff"), 0.35),
    e: hex("#1b1424"), w: hex("#ffffff"), b: hex("#ff8a9a"), m: hex("#5a1e2a"), r: hex("#e8505a"),
    c: hex(look.shirt), C: scale(hex(look.shirt), 0.72), l: mix(hex(look.shirt), hex("#ffffff"), 0.4),
    p: hex(look.pants), P: scale(hex(look.pants), 0.75), k: hex("#2a2028"), t: hex("#7cc8ff"),
    q: mix(hex(look.shirt), hex("#ffffff"), 0.15), Q: scale(hex(look.shirt), 0.6), g: hex("#e8e8f8"),
  };
  const O = 1; // 가로 오프셋 (트윈테일 자리)
  const set = (x, y, k, force = true) => {
    x += O;
    if (x < 0 || y < 0 || x >= GW || y >= GH) return;
    if (!force && g[y][x]) return;
    g[y][x] = k;
  };
  const fill = (x0, y0, x1, y1, k, force) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, k, force);
  };
  const down = pose === "down", dy = pose === "sit" ? 1 : 0;

  // 긴 머리 / 트윈테일 (몸 뒤)
  if (look.style === "long") {
    fill(1, 4, 1, 12, "H");
    fill(12, 4, 12, 12, "H");
    fill(2, 10, 2, 12, "h");
    fill(11, 10, 11, 12, "h");
  }
  if (look.style === "twin") {
    fill(-1, 4, 0, 9, "h");
    fill(13, 4, 14, 9, "H");
    set(-1, 10, "H"); set(14, 10, "H");
    set(1, 4, "c"); set(12, 4, "c");
  }

  // 머리 (얼굴)
  fill(2, 2 + dy, 11, 10 + dy, "s");
  set(2, 2 + dy, null); set(11, 2 + dy, null); set(2, 10 + dy, null); set(11, 10 + dy, null);
  fill(11, 3 + dy, 11, 9 + dy, "S");
  fill(3, 10 + dy, 10, 10 + dy, "S");

  // 몸
  const by = 11 + dy;
  if (!down) {
    fill(3, by, 10, by + 4, "c");
    fill(10, by, 10, by + 4, "C");
    fill(3, by + 4, 10, by + 4, "C");
    if (look.stripe) fill(3, by + 2, 10, by + 2, "l");
    set(6, by, "s"); set(7, by, "s");
    // 팔
    if (pose === "cheer") {
      fill(1, 6 + dy, 1, 10 + dy, "c");
      fill(12, 6 + dy, 12, 10 + dy, "C");
      set(1, 5 + dy, "s"); set(12, 5 + dy, "s");
    } else if (pose === "run1" || pose === "run2") {
      const a = pose === "run1" ? 1 : -1;
      fill(2, by + (a > 0 ? 0 : 1), 2, by + (a > 0 ? 2 : 3), "c");
      fill(11, by + (a > 0 ? 1 : 0), 11, by + (a > 0 ? 3 : 2), "C");
      set(2, by + (a > 0 ? 3 : 4), "s"); set(11, by + (a > 0 ? 4 : 3), "s");
    } else {
      fill(2, by, 2, by + 3, "c");
      fill(11, by, 11, by + 3, "C");
      set(2, by + 4, "s"); set(11, by + 4, "s");
    }
    // 다리
    const ly = by + 5;
    if (pose === "run1") {
      fill(3, ly, 4, ly + 1, "p"); fill(3, ly + 2, 4, ly + 2, "k");
      fill(8, ly, 9, ly, "P"); fill(9, ly + 1, 10, ly + 1, "k");
    } else if (pose === "run2") {
      fill(4, ly, 5, ly, "p"); fill(3, ly + 1, 4, ly + 1, "k");
      fill(9, ly, 10, ly + 1, "P"); fill(9, ly + 2, 10, ly + 2, "k");
    } else if (pose === "sit") {
      fill(3, ly - 1, 10, ly - 1, "p");
      fill(4, ly, 5, ly, "k"); fill(8, ly, 9, ly, "k");
    } else {
      fill(4, ly, 5, ly + 1, "p"); fill(8, ly, 9, ly + 1, "P");
      fill(4, ly + 2, 5, ly + 2, "k"); fill(8, ly + 2, 9, ly + 2, "k");
    }
  } else {
    // 넘어짐: 몸통이 옆으로 (머리 아래 짧게)
    fill(3, by, 10, by + 2, "c");
    fill(3, by + 2, 10, by + 2, "C");
    fill(1, by + 3, 12, by + 4, "p");
    fill(0, by + 5, 1, by + 5, "k"); fill(12, by + 5, 13, by + 5, "k");
  }

  // 머리카락
  const hy = dy;
  const hair = () => {
    switch (look.style) {
      case "cap":
        fill(2, 1 + hy, 11, 3 + hy, "q");
        fill(3, 0 + hy, 10, 0 + hy, "q");
        fill(9, 1 + hy, 11, 3 + hy, "Q");
        set(5, 1 + hy, "w");
        fill(0, 4 + hy, 8, 4 + hy, "Q");
        set(10, 4 + hy, "h"); set(11, 4 + hy, "H"); set(11, 5 + hy, "H");
        return;
      case "spiky":
        set(3, 0 + hy, "h"); set(6, 0 + hy, "h"); set(9, 0 + hy, "H"); set(12, 1 + hy, "H"); set(1, 2 + hy, "h");
        break;
      case "bun":
        fill(5, -1 + hy, 8, 0 + hy, "h");
        set(8, 0 + hy, "H"); set(6, -1 + hy, "i");
        break;
    }
    fill(3, 1 + hy, 10, 1 + hy, "h");
    fill(2, 2 + hy, 11, 3 + hy, "h");
    fill(10, 2 + hy, 11, 3 + hy, "H");
    set(4, 2 + hy, "i"); set(5, 2 + hy, "i"); set(4, 3 + hy, "i");
    // 앞머리
    for (const x of [2, 3, 5, 6, 8, 10, 11]) set(x, 4 + hy, x >= 10 ? "H" : "h");
    set(2, 5 + hy, "h"); set(11, 5 + hy, "H");
    if (look.style === "bob" || look.style === "long") {
      fill(2, 5 + hy, 2, 9 + hy, "h");
      fill(11, 5 + hy, 11, 9 + hy, "H");
      fill(1, 3 + hy, 1, 8 + hy, "h");
      fill(12, 3 + hy, 12, 8 + hy, "H");
    }
  };
  hair();

  // 얼굴
  const ey = 6 + dy;
  const L = 4, R = 9;
  switch (expr) {
    case "happy":
      set(L, ey, "e"); set(L - 1, ey + 1, "e"); set(L + 1, ey + 1, "e");
      set(R, ey, "e"); set(R - 1, ey + 1, "e"); set(R + 1, ey + 1, "e");
      fill(6, ey + 2, 7, ey + 2, "m"); fill(6, ey + 3, 7, ey + 3, "r");
      set(3, ey + 2, "b"); set(10, ey + 2, "b");
      break;
    case "shock":
      fill(L, ey - 1, L, ey + 1, "e"); fill(R, ey - 1, R, ey + 1, "e");
      fill(6, ey + 2, 7, ey + 3, "m");
      set(12, 3 + dy, "t"); set(12, 4 + dy, "t");
      break;
    case "dead":
      for (const cx of [L, R]) {
        set(cx - 1, ey - 1, "e"); set(cx + 1, ey - 1, "e"); set(cx, ey, "e"); set(cx - 1, ey + 1, "e"); set(cx + 1, ey + 1, "e");
      }
      set(5, ey + 3, "m"); set(6, ey + 2, "m"); set(7, ey + 3, "m"); set(8, ey + 2, "m");
      break;
    case "sad":
      fill(L, ey, L, ey + 1, "e"); fill(R, ey, R, ey + 1, "e");
      set(L - 1, ey - 1, "e"); set(R + 1, ey - 1, "e");
      fill(6, ey + 2, 7, ey + 2, "m"); set(5, ey + 3, "m"); set(8, ey + 3, "m");
      set(L, ey + 2, "t"); set(L, ey + 3, "t");
      break;
    case "fight":
      fill(L, ey, L, ey + 1, "e"); fill(R, ey, R, ey + 1, "e");
      set(L - 1, ey - 1, "e"); set(L, ey - 1, "e"); set(R, ey - 1, "e"); set(R + 1, ey - 1, "e");
      fill(5, ey + 3, 8, ey + 3, "m");
      break;
    default:
      fill(L, ey, L, ey + 1, "e"); fill(R, ey, R, ey + 1, "e");
      set(3, ey + 2, "b"); set(10, ey + 2, "b");
      fill(6, ey + 3, 7, ey + 3, "m");
  }
  if (look.glasses && expr !== "dead") {
    fill(L - 1, ey - 1, L + 1, ey - 1, "e"); fill(R - 1, ey - 1, R + 1, ey - 1, "e");
    set(L - 1, ey, "e"); set(L + 1, ey, "e"); set(R - 1, ey, "e"); set(R + 1, ey, "e");
    set(6, ey - 1, "e"); set(7, ey - 1, "e");
  }

  // 색칠 + 셀렉티브 아웃라인
  const px = new Uint32Array(GW * GH);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (g[y][x]) px[y * GW + x] = C[g[y][x]];
  const out = px.slice();
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      if (px[y * GW + x]) continue;
      let n = 0;
      for (const [dx, dy2] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const X = x + dx, Y = y + dy2;
        if (X >= 0 && Y >= 0 && X < GW && Y < GH && px[Y * GW + X]) n = n || px[Y * GW + X];
      }
      if (n) out[y * GW + x] = mix(scale(n, 0.32), INK, 0.55);
    }
  s = { w: GW, h: GH, px: out };
  cache.set(key, s);
  return s;
}

/**
 * 캐릭터 그리기: (x, y)는 발 밑. o: { pose, expr, flip, scale, a, tint, white, squash }
 */
export function drawPerson(p, person, x, y, o = {}) {
  const s = build(person.look, o.pose ?? "idle", o.expr ?? "normal");
  const k = o.scale ?? 1, a = o.a ?? 1, flip = !!o.flip;
  const tint = o.tint !== undefined ? hex(o.tint) : 0, white = o.white ? hex("#ffffff") : 0;
  const sq = o.squash ?? 0; // >0 납작, <0 길쭉
  const sy = k * (1 - sq), sx = k * (1 + sq * 0.6);
  const ox = Math.round(x - FOOT_X * sx), oy = Math.round(y - FOOT_Y * sy - sy);
  for (let j = 0; j < s.h; j++)
    for (let i = 0; i < s.w; i++) {
      let c = s.px[j * s.w + (flip ? s.w - 1 - i : i)];
      if (!c) continue;
      if (white) c = white;
      else if (tint) c = mix(c, tint, o.tintK ?? 0.6);
      if (sx === 1 && sy === 1) p.dot(ox + i, oy + j, c, a);
      else p.rect(ox + Math.round(i * sx), oy + Math.round(j * sy), Math.max(1, Math.round((i + 1) * sx) - Math.round(i * sx)), Math.max(1, Math.round((j + 1) * sy) - Math.round(j * sy)), c, a);
    }
}

/** 발밑 그림자 */
const SH = hex("#000000");
export function shadow(p, x, y, w = 6, a = 0.35) {
  const h = Math.max(1.2, w * 0.3);
  for (let j = -Math.ceil(h); j <= Math.ceil(h); j++)
    for (let i = -Math.ceil(w); i <= Math.ceil(w); i++) {
      const d = (i + 0.5) ** 2 / (w * w) + (j + 0.5) ** 2 / (h * h);
      if (d <= 1) p.blend(Math.floor(x) + i, Math.floor(y) + j, SH, a * (d < 0.5 ? 1 : 0.7));
    }
}

/** 참가자 목록 → 캐릭터 정보 */
export function makePeople(names) {
  return names.map((name, i) => ({ id: i, name, look: lookFor(name, i), color: SHIRTS[i % SHIRTS.length] }));
}

export const personColor = (person) => hex(person.color);
export { rgb };
