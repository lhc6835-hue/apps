// 화면: 월드 프레임(카메라 줌·흔들림 적용)과 UI 프레임(고정) 두 장을 pixelfx 방식으로 합성해서
// 저해상도 버퍼에 그린 뒤, 정수배 확대로 화면 캔버스에 찍는다.

import { createFrame, clearFrame, composite, painterFor, hex, clamp, lerp } from "./core.js";

export const W = 480, H = 270;

export class Screen {
  constructor(canvas) {
    this.view = canvas;
    this.vctx = canvas.getContext("2d");
    this.world = createFrame(W, H);
    this.ui = createFrame(W, H);
    this.buf = mk(W, H);
    this.ubuf = mk(W, H);
    this.bctx = this.buf.getContext("2d");
    this.uctx = this.ubuf.getContext("2d");
    this.img = this.bctx.createImageData(W, H);
    this.uimg = this.uctx.createImageData(W, H);
    this.cam = { x: W / 2, y: H / 2, zoom: 1, tx: W / 2, ty: H / 2, tzoom: 1, speed: 6 };
    this.shakeAmp = 0;
    this.shakeT = 0;
    this.sx = 0;
    this.sy = 0;
    this.flashA = 0;
    this.flashCol = "#ffffff";
    this.dim = 0;
    this.tdim = 0;
    this.dimCol = "0,0,0";
    this.vig = 0;
    this.tvig = 0;
    this.vigCol = "0,0,0";
    this.uiUsed = false;
    this.bg = hex("#000000");
    this.resize();
    addEventListener("resize", () => this.resize());
  }

  resize() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cw = this.view.parentElement.clientWidth, ch = this.view.parentElement.clientHeight;
    const fit = Math.min(cw / W, ch / H);
    // 정수배가 가능하면 정수배로 (픽셀이 고르게), 아니면 그냥 맞춤
    let css = fit >= 1 ? Math.max(1, Math.floor(fit * dpr) / dpr) : fit;
    if (fit - css > 0.35) css = fit;
    this.cssScale = css;
    this.view.style.width = Math.round(W * css) + "px";
    this.view.style.height = Math.round(H * css) + "px";
    const k = Math.max(1, Math.round(css * dpr));
    this.view.width = W * k;
    this.view.height = H * k;
    this.vctx.imageSmoothingEnabled = false;
    this._vig = null;
  }

  /** 카메라: 목표점으로 부드럽게. snap이면 즉시. */
  focus(x, y, zoom = 1, snap = false) {
    const c = this.cam;
    c.tx = x; c.ty = y; c.tzoom = zoom;
    if (snap) (c.x = x), (c.y = y), (c.zoom = zoom);
  }
  resetCam(snap = false) {
    this.focus(W / 2, H / 2, 1, snap);
  }
  shake(amp, time = 0.3) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeT = Math.max(this.shakeT, time);
  }
  flash(a = 1, col = "#ffffff") {
    this.flashA = Math.max(this.flashA, a);
    this.flashCol = col;
  }
  setDim(a, col = "0,0,0") {
    this.tdim = a;
    this.dimCol = col;
  }
  setVignette(a, col = "0,0,0") {
    this.tvig = a;
    this.vigCol = col;
    this._vig = null;
  }

  /** 실제 시간(rdt) 기준 갱신: 카메라, 흔들림, 플래시. */
  tick(rdt) {
    const c = this.cam, k = 1 - Math.exp(-c.speed * rdt);
    c.x = lerp(c.x, c.tx, k);
    c.y = lerp(c.y, c.ty, k);
    c.zoom = lerp(c.zoom, c.tzoom, k);
    if (this.shakeT > 0) {
      this.shakeT -= rdt;
      const a = this.shakeAmp * clamp(this.shakeT / 0.25);
      this.sx = Math.round((Math.random() * 2 - 1) * a);
      this.sy = Math.round((Math.random() * 2 - 1) * a);
      if (this.shakeT <= 0) this.shakeAmp = 0;
    } else this.sx = this.sy = 0;
    this.flashA = Math.max(0, this.flashA - rdt * 4);
    this.dim = lerp(this.dim, this.tdim, 1 - Math.exp(-5 * rdt));
    this.vig = lerp(this.vig, this.tvig, 1 - Math.exp(-4 * rdt));
  }

  begin() {
    clearFrame(this.world);
    clearFrame(this.ui);
    this.uiUsed = false;
    return painterFor(this.world);
  }
  get wp() {
    return painterFor(this.world);
  }
  /** UI 프레임 페인터 (카메라 영향 없음). */
  get up() {
    this.uiUsed = true;
    return painterFor(this.ui);
  }

  present(bg = this.bg) {
    composite(this.world, this.img.data, bg);
    this.bctx.putImageData(this.img, 0, 0);
    const v = this.vctx, c = this.cam, z = Math.max(1, c.zoom), sw = W / z, sh = H / z;
    let sx = clamp(c.x - sw / 2, 0, W - sw) + this.sx / z, sy = clamp(c.y - sh / 2, 0, H - sh) + this.sy / z;
    const K = this.view.width / W;
    v.imageSmoothingEnabled = false;
    v.fillStyle = "#000";
    v.fillRect(0, 0, this.view.width, this.view.height);
    // 줌 1에서는 정확한 픽셀 정렬
    if (z === 1 || Math.abs(z - 1) < 0.002) v.drawImage(this.buf, Math.round(this.sx) * K, Math.round(this.sy) * K, this.view.width, this.view.height);
    else v.drawImage(this.buf, sx, sy, sw, sh, 0, 0, this.view.width, this.view.height);
    if (this.vig > 0.01) {
      if (!this._vig) {
        const g = v.createRadialGradient(this.view.width / 2, this.view.height / 2, this.view.height * 0.25, this.view.width / 2, this.view.height / 2, this.view.width * 0.62);
        g.addColorStop(0, `rgba(${this.vigCol},0)`);
        g.addColorStop(1, `rgba(${this.vigCol},1)`);
        this._vig = g;
      }
      v.globalAlpha = this.vig;
      v.fillStyle = this._vig;
      v.fillRect(0, 0, this.view.width, this.view.height);
      v.globalAlpha = 1;
    }
    if (this.dim > 0.01) {
      v.fillStyle = `rgba(${this.dimCol},${this.dim})`;
      v.fillRect(0, 0, this.view.width, this.view.height);
    }
    if (this.uiUsed) {
      composite(this.ui, this.uimg.data, null);
      this.uctx.putImageData(this.uimg, 0, 0);
      v.drawImage(this.ubuf, 0, 0, this.view.width, this.view.height);
    }
    if (this.flashA > 0.01) {
      v.globalAlpha = Math.min(1, this.flashA);
      v.fillStyle = this.flashCol;
      v.fillRect(0, 0, this.view.width, this.view.height);
      v.globalAlpha = 1;
    }
  }

  /** 화면 좌표(CSS px) → 논리 좌표 */
  toLogical(clientX, clientY) {
    const r = this.view.getBoundingClientRect();
    return [((clientX - r.left) / r.width) * W, ((clientY - r.top) / r.height) * H];
  }
}

function mk(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
