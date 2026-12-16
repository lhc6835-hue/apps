// 그리기 도구: 빛 번짐 스프라이트, 면을 나눈 다각형, 글자
import { hexToRgb, TAU, clamp } from './math.js';

const glowCache = new Map();
// 가산 합성용 원형 빛 (색별로 한 번만 만든다)
export function glowSprite(color) {
  let c = glowCache.get(color);
  if (c) return c;
  const S = 128;
  c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const [r, gg, b] = hexToRgb(color);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, `rgba(${r},${gg},${b},1)`);
  grd.addColorStop(0.18, `rgba(${r},${gg},${b},0.55)`);
  grd.addColorStop(0.45, `rgba(${r},${gg},${b},0.16)`);
  grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  glowCache.set(color, c);
  return c;
}

export function glow(ctx, x, y, r, color, alpha = 1) {
  if (alpha <= 0.003 || r <= 0) return;
  const prevOp = ctx.globalCompositeOperation, prevA = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp(alpha, 0, 1) * prevA;
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = prevOp;
  ctx.globalAlpha = prevA;
}

export function pathPoly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

// 중심에서 각 변으로 삼각형을 나눠 빛 방향에 따라 명암을 준다 (보석 같은 면)
export function facetPoly(ctx, cx, cy, pts, base, light, opt = {}) {
  const n = pts.length;
  const [br, bg, bb] = hexToRgb(base);
  const [lr, lg, lb] = hexToRgb(light);
  const lx = opt.lx ?? -0.55, ly = opt.ly ?? -0.83;
  const inner = opt.inner ?? [cx, cy];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const mx = (a[0] + b[0]) / 2 - cx, my = (a[1] + b[1]) / 2 - cy;
    const ml = Math.hypot(mx, my) || 1;
    let k = ((mx / ml) * lx + (my / ml) * ly) * 0.5 + 0.5; // 0..1
    k = Math.pow(k, 1.3) * (opt.contrast ?? 1);
    const r = Math.round(br + (lr - br) * k), g = Math.round(bg + (lg - bg) * k), bl = Math.round(bb + (lb - bb) * k);
    ctx.fillStyle = `rgb(${r},${g},${bl})`;
    ctx.beginPath();
    ctx.moveTo(inner[0], inner[1]);
    ctx.lineTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.closePath();
    ctx.fill();
  }
  if (opt.edge) {
    ctx.strokeStyle = opt.edge;
    ctx.lineWidth = opt.edgeW ?? 1;
    ctx.lineJoin = 'round';
    pathPoly(ctx, pts);
    ctx.stroke();
  }
  if (opt.spokes) {
    ctx.strokeStyle = opt.spokes;
    ctx.lineWidth = (opt.edgeW ?? 1) * 0.6;
    ctx.beginPath();
    for (const p of pts) { ctx.moveTo(inner[0], inner[1]); ctx.lineTo(p[0], p[1]); }
    ctx.stroke();
  }
}

export const FONT_KO = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
export const FONT_EN = 'Jost, Pretendard, sans-serif';

export function text(ctx, str, x, y, opt = {}) {
  ctx.font = `${opt.weight ?? 400} ${opt.size ?? 14}px ${opt.en ? FONT_EN : FONT_KO}`;
  ctx.textAlign = opt.align ?? 'left';
  ctx.textBaseline = opt.base ?? 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = (opt.spacing ?? 0) + 'px';
  ctx.fillStyle = opt.color ?? '#e8fbff';
  if (opt.shadow) { ctx.shadowColor = opt.shadow; ctx.shadowBlur = opt.shadowBlur ?? 12; }
  ctx.fillText(str, x, y);
  if (opt.shadow) { ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; }
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

// 작은 마름모
export function diamond(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
  ctx.closePath();
}
export function hexPath(ctx, x, y, r, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (i / 6) * TAU;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}
