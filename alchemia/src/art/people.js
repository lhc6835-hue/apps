// Customer portraits: 40x46 busts built from parts. Light comes from the window on the left.
import { canvas, rgbOf, css, mixc, h2 } from "./pixels.js";

const SKIN = [
  ["#8a5e4c", "#b88a70", "#d8ae90", "#ecc8aa"],
  ["#6a4430", "#9a6a4c", "#ba8a64", "#d0a47c"],
  ["#40281c", "#62402c", "#82583c", "#9c7050"],
];
const OUT = "#140e14";
const W = 40, H = 46, CX = 20, CY = 19;

function ramp(hex) {
  const c = rgbOf(hex), K = [16, 12, 18], L = [250, 240, 220];
  return [css(mixc(c, K, 0.55)), css(mixc(c, K, 0.25)), css(c), css(mixc(c, L, 0.25))];
}

export function portrait(look, seed = 0) {
  const [c, x] = canvas(W, H);
  const S = SKIN[look.skin ?? 0], HC = ramp(look.hc ?? "#3a2a20"), CL = ramp(look.cloth ?? "#4a4a5a");
  const P = (i, j, col) => { if (col) { x.fillStyle = col; x.fillRect(i, j, 1, 1); } };
  const lit = (i, j, base, k = 0) => (i < CX - 3 + k ? 2 : i > CX + 3 + k ? 0 : 1) + base;
  const grid = Array.from({ length: H }, () => new Array(W).fill(null));
  const put = (i, j, col) => { if (i >= 0 && j >= 0 && i < W && j < H) grid[j][i] = col; };

  // shoulders and chest
  for (let j = 32; j < H; j++) {
    const half = 9 + (j - 32) * 1.3;
    for (let i = 0; i < W; i++) {
      const d = Math.abs(i - CX + 0.5);
      if (d > Math.min(19, half)) continue;
      const side = i < CX - 6 ? 3 : i > CX + 7 ? 1 : 2;
      put(i, j, CL[Math.max(0, side - (j > 42 ? 1 : 0))]);
    }
  }
  // collar or neckline
  for (let j = 32; j < 37; j++) for (let i = CX - 3 + (j - 32) * 0.4; i <= CX + 3 - (j - 32) * 0.4; i++) put(Math.round(i), j, S[1]);
  // neck
  for (let j = 26; j < 33; j++) for (let i = CX - 3; i <= CX + 3; i++) put(i, j, i < CX - 1 ? S[2] : S[1]);
  // head: an egg, narrower at the jaw
  for (let j = CY - 11; j <= CY + 10; j++)
    for (let i = CX - 9; i <= CX + 9; i++) {
      const dy = (j - CY) / (j < CY ? 11 : 10), rx = j < CY + 3 ? 8 : 8 - (j - CY - 3) * 0.75;
      const dx = (i - CX + 0.5) / rx;
      if (dx * dx + dy * dy * (j < CY ? 1 : 0.3) > 1) continue;
      const k = i < CX - 4 ? 3 : i < CX + 3 ? 2 : 1;
      put(i, j, S[k]);
    }
  // ears
  put(CX - 9, CY + 1, S[2]); put(CX - 9, CY + 2, S[1]); put(CX + 8, CY + 1, S[1]); put(CX + 8, CY + 2, S[0]);

  // face: brows, eyes, nose, mouth
  const ey = CY + 1;
  for (const ex of [CX - 4, CX + 3]) {
    put(ex - 1, ey - 2, HC[0]); put(ex, ey - 2, HC[0]); put(ex + 1, ey - 2, HC[1]);
    put(ex, ey, "#1a1218"); put(ex - 1, ey, S[1]); put(ex + 1, ey, S[1]);
    put(ex, ey + 1, S[1]);
  }
  put(CX, ey + 2, S[1]); put(CX, ey + 3, S[1]); put(CX + 1, ey + 4, S[0]); put(CX - 1, ey + 4, S[1]);
  for (let i = CX - 2; i <= CX + 2; i++) put(i, ey + 7, i === CX + 2 ? S[0] : "#5a3030");
  put(CX - 5, ey + 4, S[3]);

  // beard
  if (look.beard === 2) {
    for (let j = ey + 4; j <= CY + 12; j++)
      for (let i = CX - 8; i <= CX + 8; i++) {
        const g = grid[j]?.[i];
        if (!g || g === "#1a1218") continue;
        if (j < ey + 6 && Math.abs(i - CX) < 3) continue;
        if (j === ey + 7 && Math.abs(i - CX) < 3) continue;
        put(i, j, h2(i, j, seed) < 0.2 ? HC[3] : i < CX - 3 ? HC[2] : HC[1]);
      }
  } else if (look.beard === 1) {
    for (let j = ey + 5; j <= CY + 10; j++) for (let i = CX - 7; i <= CX + 7; i++) if (grid[j]?.[i] && j > ey + 5 && h2(i, j, seed) < 0.3 && Math.abs(i - CX) > 1) put(i, j, S[1]);
  }
  if (look.scar) for (let k = 0; k < 6; k++) put(CX + 1 + k, ey - 3 + k, "#8a4a40");

  // hair and headwear
  const hair = look.hair;
  const cap = (top, bottom, cols, wide = 9) => {
    for (let j = top; j <= bottom; j++)
      for (let i = CX - wide; i <= CX + wide; i++) {
        const dy = (j - CY + 2) / 12, dx = (i - CX + 0.5) / (wide + 0.5);
        if (dx * dx + dy * dy > 1.02 && j < CY) continue;
        put(i, j, i < CX - 4 ? cols[3] : i < CX + 3 ? cols[2] : cols[1]);
      }
  };
  if (hair === "short" || hair === "long" || hair === "bun") {
    cap(CY - 12, CY - 5, HC);
    for (let j = CY - 5; j < CY + 1; j++) { put(CX - 9, j, HC[2]); put(CX - 8, j, HC[2]); put(CX + 8, j, HC[1]); put(CX + 7, j, HC[0]); }
    for (let i = CX - 6; i < CX + 6; i++) if (h2(i, 3, seed) < 0.6) put(i, CY - 5, HC[1]);
    if (hair === "long") for (let j = CY; j < 38; j++) { for (const i of [CX - 10, CX - 9, CX + 8, CX + 9]) put(i, j, i < CX ? HC[2] : HC[1]); }
    if (hair === "bun") { for (let j = CY - 16; j < CY - 11; j++) for (let i = CX - 3; i <= CX + 3; i++) if (Math.hypot(i - CX, j - CY + 13.5) < 3.4) put(i, j, i < CX ? HC[3] : HC[1]); }
  } else if (hair === "bald") {
    for (let j = CY - 2; j < CY + 2; j++) { put(CX - 9, j, HC[1]); put(CX + 8, j, HC[0]); }
    put(CX - 4, CY - 9, S[3]); put(CX - 3, CY - 9, S[3]);
  } else if (hair === "cap") {
    cap(CY - 12, CY - 6, HC);
    for (let i = CX - 10; i <= CX + 9; i++) put(i, CY - 5, i < CX ? HC[1] : HC[0]);
    put(CX + 8, CY - 13, HC[2]);
  } else if (hair === "helm") {
    cap(CY - 13, CY - 4, HC);
    for (let i = CX - 10; i <= CX + 9; i++) put(i, CY - 4, HC[0]);
    for (let j = CY - 4; j < CY + 4; j++) { put(CX - 10, j, HC[2]); put(CX - 9, j, HC[1]); put(CX + 8, j, HC[1]); put(CX + 9, j, HC[0]); }
    for (let j = CY - 4; j < CY + 3; j++) put(CX, j, HC[2]);
    put(CX - 5, CY - 10, HC[3]); put(CX - 4, CY - 11, HC[3]);
  } else if (hair === "hood" || hair === "veil") {
    for (let j = CY - 13; j < H; j++)
      for (let i = 0; i < W; i++) {
        const inFace = Math.abs(i - CX + 0.5) < 7 - Math.max(0, (CY - 6 - j)) * 0.6 && j > CY - 8 && j < CY + 11;
        const outer = j < 34 ? Math.hypot((i - CX + 0.5) / 12, (j - CY - 2) / 16) < 1 : Math.abs(i - CX + 0.5) < 12 + (j - 34) * 0.9;
        if (!outer || inFace) continue;
        if (j > 34 && grid[j][i] && Math.abs(i - CX + 0.5) > 12 + (j - 34) * 0.9 - 1) continue;
        put(i, j, i < CX - 7 ? HC[3] : i < CX + 3 ? HC[2] : HC[1]);
      }
    for (let i = CX - 7; i < CX + 7; i++) put(i, CY - 8, HC[0]);
  } else if (hair === "hat" || hair === "straw") {
    const crown = hair === "hat" ? 3 : 1;
    for (let j = CY - 12 - crown; j <= CY - 6; j++) for (let i = CX - 7; i <= CX + 7; i++) put(i, j, i < CX - 3 ? HC[3] : i < CX + 3 ? HC[2] : HC[1]);
    for (let j = CY - 6; j <= CY - 5; j++) for (let i = CX - 14; i <= CX + 14; i++) put(i, j, j === CY - 5 ? HC[0] : i < CX ? HC[2] : HC[1]);
    if (hair === "hat") for (let i = CX - 7; i <= CX + 7; i++) put(i, CY - 8, "#6a2a2a");
    else for (let i = CX - 14; i <= CX + 14; i += 2) put(i, CY - 6, HC[3]);
  } else if (hair === "kerchief") {
    cap(CY - 12, CY - 3, HC);
    for (let j = CY - 3; j < CY + 8; j++) { put(CX - 9, j, HC[2]); put(CX + 8, j, HC[1]); }
    put(CX + 9, CY + 8, HC[1]); put(CX + 10, CY + 9, HC[0]);
  }
  if (look.glasses) {
    for (const ex of [CX - 4, CX + 3]) { put(ex - 2, ey, "#c8c0a0"); put(ex + 2, ey, "#c8c0a0"); put(ex - 1, ey - 1, "#c8c0a0"); put(ex + 1, ey - 1, "#c8c0a0"); put(ex - 1, ey + 1, "#c8c0a0"); put(ex + 1, ey + 1, "#c8c0a0"); }
    put(CX, ey - 1, "#c8c0a0");
  }
  if (look.jewel) { put(CX, 36, "#e8c050"); put(CX - 1, 35, "#a08030"); put(CX + 1, 35, "#a08030"); put(CX, 37, "#5aa0c0"); }

  // outline everything
  const rim = [];
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (grid[j][i]) continue;
      const n = (grid[j - 1]?.[i]) || (grid[j + 1]?.[i]) || grid[j][i - 1] || grid[j][i + 1];
      if (n) rim.push([i, j]);
    }
  for (const [i, j] of rim) grid[j][i] = OUT;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) P(i, j, grid[j][i]);
  return c;
}
