// 지역 배경: 그라데이션 하늘 + 규칙적으로 배치한 도형의 시차(parallax) 층
// 먼 층은 작은 캔버스에 그려 늘려서 자연스럽게 흐리게 만든다.
import { rng, TAU, rgba, lerp } from './math.js';
import { glow } from './render.js';

const LAYER_W = 1536; // 월드 단위, 가로로 반복
const LAYER_H = 900;

function makeLayer(scale, draw) {
  const c = document.createElement('canvas');
  c.width = Math.round(LAYER_W * scale);
  c.height = Math.round(LAYER_H * scale);
  const g = c.getContext('2d');
  g.scale(scale, scale);
  draw(g);
  return c;
}

export class Background {
  constructor(theme, seed = 7) {
    this.theme = theme;
    this.layers = [];
    this.motes = [];
    const R = rng(seed);
    const th = theme;

    // 1) 가장 먼 층: 거대한 부서진 고리 (ORIGIN의 그림자) — 아주 흐리게
    this.layers.push({
      p: 0.06, py: 0.03, y0: -420, img: makeLayer(0.18, (g) => {
        const cx = LAYER_W * 0.62, cy = 430;
        g.lineCap = 'butt';
        for (let i = 0; i < 5; i++) {
          const r = 150 + i * 58;
          g.strokeStyle = rgba(th.far, 0.16 - i * 0.022);
          g.lineWidth = 16 - i * 2;
          // 고리마다 끊긴 구간 (붕괴)
          const gaps = 3 + i;
          for (let k = 0; k < gaps; k++) {
            const a0 = (k / gaps) * TAU + i * 0.7, a1 = a0 + (TAU / gaps) * (0.55 + 0.1 * Math.sin(i + k));
            g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
          }
        }
        g.fillStyle = rgba(th.skyGlow, 0.12);
        g.beginPath(); g.arc(cx, cy, 90, 0, TAU); g.fill();
        // 고리에서 떨어져 나간 큰 삼각 조각들
        for (let i = 0; i < 9; i++) {
          const a = i * 0.7 + 0.3, d = 470 + (i % 3) * 60;
          const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.6, s = 30 + (i % 4) * 14;
          g.fillStyle = rgba(th.far, 0.10);
          g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.8, y + s * 0.6); g.lineTo(x - s * 0.8, y + s * 0.5); g.closePath(); g.fill();
        }
        // 다른 쪽 작은 고리
        const c2 = LAYER_W * 0.12;
        for (let i = 0; i < 3; i++) {
          g.strokeStyle = rgba(th.far, 0.10);
          g.lineWidth = 8;
          g.beginPath(); g.arc(c2, 300, 80 + i * 40, i, i + 4.2); g.stroke();
        }
      }),
    });

    // 2) 먼 기둥 층: 일정한 간격의 기울어진 비석과 삼각탑
    this.layers.push({
      p: 0.16, py: 0.08, y0: -330, img: makeLayer(0.3, (g) => {
        const step = 96;
        for (let i = 0; i < LAYER_W / step; i++) {
          const x = i * step + 20;
          const h = 210 + Math.sin(i * 0.9) * 90 + Math.sin(i * 2.3) * 30;
          const w = 26 + (i % 3) * 10;
          const lean = Math.sin(i * 1.7) * 0.12;
          const base = 900;
          g.save();
          g.translate(x, base - 260);
          g.rotate(lean);
          const grd = g.createLinearGradient(0, -h, 0, 260);
          grd.addColorStop(0, rgba(th.mid, 0.0));
          grd.addColorStop(0.25, rgba(th.mid, 0.55));
          grd.addColorStop(1, rgba(th.mid, 0.8));
          g.fillStyle = grd;
          if (i % 4 === 1) { // 삼각탑
            g.beginPath(); g.moveTo(0, -h - 40); g.lineTo(w, 260); g.lineTo(-w, 260); g.closePath(); g.fill();
          } else { // 윗부분이 깨진 비석
            g.beginPath();
            g.moveTo(-w / 2, 260); g.lineTo(-w / 2, -h + 20); g.lineTo(-w / 6, -h);
            g.lineTo(w / 8, -h + 26); g.lineTo(w / 2, -h + 8); g.lineTo(w / 2, 260); g.closePath(); g.fill();
          }
          g.restore();
          // 비석 위로 떠오른 조각
          if (i % 2 === 0) {
            const fy = base - 260 - h - 40 - (i % 3) * 18;
            g.fillStyle = rgba(th.far, 0.35);
            g.save(); g.translate(x + 6, fy); g.rotate(i);
            g.fillRect(-6, -6, 12, 12);
            g.restore();
          }
        }
      }),
    });

    // 3) 중간 층: 선으로 그린 다면체 격자와 떠다니는 바위 (선명)
    this.layers.push({
      p: 0.34, py: 0.2, y0: -260, img: makeLayer(0.6, (g) => {
        const step = 192;
        for (let i = 0; i < LAYER_W / step; i++) {
          const x = i * step + 70 + Math.sin(i * 3.1) * 30;
          const y = 330 + Math.sin(i * 1.3) * 120;
          const r = 34 + (i % 3) * 14;
          // 육각 외곽선 + 안쪽 삼각 분할 (와이어 다면체)
          g.strokeStyle = rgba(th.far, 0.22);
          g.lineWidth = 1.2;
          g.beginPath();
          for (let k = 0; k <= 6; k++) {
            const a = (k / 6) * TAU + i * 0.4;
            const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
            if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          for (let k = 0; k < 6; k += 2) {
            const a = (k / 6) * TAU + i * 0.4;
            g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          }
          g.stroke();
          // 떠다니는 바위 조각
          const bx = x + 90, by = y + 140 + ((i * 37) % 60);
          const s = 16 + (i % 4) * 7;
          g.fillStyle = rgba(th.near, 0.95);
          g.beginPath();
          g.moveTo(bx - s, by); g.lineTo(bx - s * 0.3, by - s * 0.7); g.lineTo(bx + s, by - s * 0.2); g.lineTo(bx + s * 0.4, by + s * 0.9);
          g.closePath(); g.fill();
          g.strokeStyle = rgba(th.edge, 0.25);
          g.beginPath(); g.moveTo(bx - s, by); g.lineTo(bx - s * 0.3, by - s * 0.7); g.lineTo(bx + s, by - s * 0.2); g.stroke();
        }
        // 가로로 흐르는 가는 선 (질서의 잔상)
        g.strokeStyle = rgba(th.far, 0.08);
        g.lineWidth = 1;
        for (let k = 0; k < 5; k++) {
          const y = 120 + k * 150;
          g.beginPath(); g.moveTo(0, y); g.lineTo(LAYER_W, y); g.stroke();
        }
      }),
    });

    // 떠다니는 빛 알갱이 (화면 공간에서 시차)
    for (let i = 0; i < 46; i++) {
      this.motes.push({ x: R() * 2000, y: R() * 1200, p: lerp(0.45, 0.9, R()), s: lerp(0.6, 1.8, R()), ph: R() * TAU, sp: lerp(4, 12, R()), tri: R() < 0.3 });
    }
  }

  draw(ctx, cam, vw, vh, time) {
    const th = this.theme;
    // 하늘
    const g = ctx.createLinearGradient(0, 0, 0, vh);
    g.addColorStop(0, th.skyTop);
    g.addColorStop(0.55, th.skyMid);
    g.addColorStop(1, th.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, vw, vh);
    // 먼 빛 (아주 천천히 움직인다)
    const gx = vw * 0.68 - cam.x * 0.02, gy = vh * 0.18 - cam.y * 0.02;
    glow(ctx, gx, gy, vh * 1.1, th.skyGlow, 0.16);
    glow(ctx, vw * 0.2 - cam.x * 0.01, vh * 0.9, vh * 0.8, th.skyGlow, 0.06);

    for (const L of this.layers) {
      const ox = -((cam.x * L.p) % LAYER_W) - LAYER_W;
      const oy = vh / 2 + L.y0 - cam.y * L.py;
      for (let x = ox; x < vw; x += LAYER_W) {
        if (x + LAYER_W < 0) continue;
        ctx.drawImage(L.img, x, oy, LAYER_W, LAYER_H);
      }
    }
    // 빛 알갱이
    ctx.fillStyle = th.mote;
    for (const m of this.motes) {
      const x = ((m.x - cam.x * m.p) % (vw + 40) + vw + 40) % (vw + 40) - 20;
      const y = ((m.y - cam.y * m.p * 0.6 - time * m.sp) % (vh + 40) + vh + 40) % (vh + 40) - 20;
      const a = 0.25 + 0.25 * Math.sin(time * 1.3 + m.ph);
      ctx.globalAlpha = a;
      if (m.tri) {
        ctx.beginPath(); ctx.moveTo(x, y - m.s * 1.4); ctx.lineTo(x + m.s, y + m.s * 0.8); ctx.lineTo(x - m.s, y + m.s * 0.8); ctx.closePath(); ctx.fill();
      } else ctx.fillRect(x - m.s / 2, y - m.s / 2, m.s, m.s);
    }
    ctx.globalAlpha = 1;
  }
}
