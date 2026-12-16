// 키보드, 마우스, 터치, 게임패드를 하나의 행동 상태로 묶는다.
import { clamp, len } from './math.js';

const KEYMAP = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  jump: ['Space', 'KeyZ', 'KeyK'],
  attack: ['KeyX', 'KeyJ'],
  dash: ['ShiftLeft', 'ShiftRight', 'KeyC', 'KeyL'],
  growth: ['KeyE', 'Tab'],
  pause: ['Escape', 'KeyP'],
  map: ['KeyM'],
  confirm: ['Enter', 'Space', 'KeyZ', 'KeyK', 'KeyJ'],
  back: ['Escape', 'Backspace', 'KeyX'],
};
const ACTIONS = Object.keys(KEYMAP);

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.held = {};
    this.pressed = {};
    this._pressQueue = new Set();
    for (const a of ACTIONS) { this.held[a] = false; this.pressed[a] = false; }
    this.mouse = { x: 0, y: 0, active: false, lastMove: 0, left: false, right: false };
    this.lastDevice = 'keyboard'; // keyboard | mouse | touch | pad
    this.touch = {
      enabled: false,
      stick: null, // {id, ox, oy, x, y}
      buttons: {}, // name -> touch id
      layout: null,
      taps: [], // 메뉴용 탭 좌표
    };
    this.moveX = 0; this.moveY = 0;
    this.aimStick = null; // 게임패드 오른쪽 스틱
    this.padIndex = -1;
    this._padPrev = {};
    this.onFirstGesture = null;
    this._bind();
  }

  _gesture() {
    if (this.onFirstGesture) { const f = this.onFirstGesture; this.onFirstGesture = null; f(); }
  }

  _bind() {
    const c = this.canvas;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) {
        this.down.add(e.code);
        for (const a of ACTIONS) if (KEYMAP[a].includes(e.code)) this._pressQueue.add(a);
      }
      this.lastDevice = this.mouse.active && performance.now() - this.mouse.lastMove < 4000 ? 'mouse' : 'keyboard';
      this._gesture();
    });
    window.addEventListener('keyup', (e) => { this.down.delete(e.code); });
    window.addEventListener('blur', () => { this.down.clear(); this.mouse.left = this.mouse.right = false; });

    c.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.mouse.active = true; this.mouse.lastMove = performance.now();
      if (this.lastDevice !== 'touch') this.lastDevice = 'mouse';
    });
    c.addEventListener('mousedown', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.mouse.active = true; this.mouse.lastMove = performance.now();
      this.lastDevice = 'mouse';
      if (e.button === 0) { this.mouse.left = true; this._pressQueue.add('attack'); this._pressQueue.add('click'); }
      if (e.button === 2) { this.mouse.right = true; this._pressQueue.add('dash'); }
      this._gesture();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    const opts = { passive: false };
    c.addEventListener('touchstart', (e) => { e.preventDefault(); this._touchStart(e); this._gesture(); }, opts);
    c.addEventListener('touchmove', (e) => { e.preventDefault(); this._touchMove(e); }, opts);
    c.addEventListener('touchend', (e) => { e.preventDefault(); this._touchEnd(e); }, opts);
    c.addEventListener('touchcancel', (e) => { e.preventDefault(); this._touchEnd(e); }, opts);

    window.addEventListener('gamepadconnected', (e) => { this.padIndex = e.gamepad.index; });
  }

  // HUD가 화면 크기에 맞춰 터치 버튼 배치를 넣어 준다 (CSS 픽셀 좌표)
  setTouchLayout(layout) { this.touch.layout = layout; }

  _hitButton(x, y) {
    const L = this.touch.layout;
    if (!L) return null;
    for (const b of L.buttons) {
      if (len(x - b.x, y - b.y) <= b.r * 1.25) return b.name;
    }
    return null;
  }

  _touchStart(e) {
    this.touch.enabled = true;
    this.lastDevice = 'touch';
    for (const t of e.changedTouches) {
      const x = t.clientX, y = t.clientY;
      this.touch.taps.push({ x, y });
      const btn = this._hitButton(x, y);
      if (btn) {
        this.touch.buttons[btn] = t.identifier;
        this._pressQueue.add(btn);
        continue;
      }
      const L = this.touch.layout;
      const stickZone = L ? x < L.stickZoneW : x < window.innerWidth * 0.45;
      if (stickZone && !this.touch.stick) {
        this.touch.stick = { id: t.identifier, ox: x, oy: y, x, y };
      }
    }
  }
  _touchMove(e) {
    for (const t of e.changedTouches) {
      const s = this.touch.stick;
      if (s && s.id === t.identifier) {
        s.x = t.clientX; s.y = t.clientY;
        // 손가락이 멀리 가면 기준점이 따라간다
        const R = this.touch.layout ? this.touch.layout.stickR : 60;
        const dx = s.x - s.ox, dy = s.y - s.oy, d = len(dx, dy);
        if (d > R * 1.4) { s.ox = s.x - (dx / d) * R * 1.4; s.oy = s.y - (dy / d) * R * 1.4; }
      }
    }
  }
  _touchEnd(e) {
    for (const t of e.changedTouches) {
      if (this.touch.stick && this.touch.stick.id === t.identifier) this.touch.stick = null;
      for (const k of Object.keys(this.touch.buttons)) if (this.touch.buttons[k] === t.identifier) delete this.touch.buttons[k];
    }
  }

  _pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    if (this.padIndex >= 0) pad = pads[this.padIndex];
    if (!pad) for (const p of pads) if (p) { pad = p; this.padIndex = p.index; break; }
    if (!pad) return null;
    const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
    const st = {
      jump: b(0), attack: b(2), dash: b(1) || b(5) || b(7), growth: b(3), pause: b(9), map: b(8),
      up: b(12), down: b(13), left: b(14), right: b(15), confirm: b(0), back: b(1),
    };
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
    let any = false;
    for (const k in st) {
      if (st[k] && !this._padPrev[k]) { this._pressQueue.add(k); any = true; }
    }
    // 스틱 메뉴 이동용 가상 눌림
    const sx = Math.abs(ax) > 0.6 ? Math.sign(ax) : 0, sy = Math.abs(ay) > 0.6 ? Math.sign(ay) : 0;
    const prevS = this._padPrev._s || [0, 0];
    if (sx && sx !== prevS[0]) this._pressQueue.add(sx < 0 ? 'left' : 'right');
    if (sy && sy !== prevS[1]) this._pressQueue.add(sy < 0 ? 'up' : 'down');
    st._s = [sx, sy];
    this._padPrev = st;
    if (any || Math.abs(ax) > 0.3 || Math.abs(ay) > 0.3 || Math.abs(rx) > 0.3) {
      this.lastDevice = 'pad';
      this._gesture();
    }
    return { st, ax, ay, rx, ry };
  }

  // 매 프레임 한 번 호출
  poll() {
    const pad = this._pollPad();
    const k = (a) => KEYMAP[a].some((c) => this.down.has(c));
    for (const a of ACTIONS) this.held[a] = k(a) || !!(pad && pad.st[a]);
    this.held.attack = this.held.attack || this.mouse.left || 'attack' in this.touch.buttons;
    this.held.dash = this.held.dash || this.mouse.right || 'dash' in this.touch.buttons;
    this.held.jump = this.held.jump || 'jump' in this.touch.buttons;

    let mx = (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);
    let my = (this.held.down ? 1 : 0) - (this.held.up ? 1 : 0);
    if (pad) {
      if (Math.abs(pad.ax) > 0.25) mx = pad.ax;
      if (Math.abs(pad.ay) > 0.25) my = pad.ay;
      this.aimStick = len(pad.rx, pad.ry) > 0.5 ? { x: pad.rx, y: pad.ry } : null;
    } else this.aimStick = null;
    const s = this.touch.stick;
    this.stickVec = null;
    if (s) {
      const R = this.touch.layout ? this.touch.layout.stickR : 60;
      let dx = (s.x - s.ox) / R, dy = (s.y - s.oy) / R;
      const d = len(dx, dy);
      if (d > 1) { dx /= d; dy /= d; }
      if (d > 0.18) {
        mx = Math.abs(dx) > 0.3 ? clamp(dx * 1.4, -1, 1) : 0;
        my = Math.abs(dy) > 0.45 ? Math.sign(dy) : 0;
        this.stickVec = { x: dx, y: dy };
      }
    }
    this.moveX = clamp(mx, -1, 1);
    this.moveY = clamp(my, -1, 1);

    // 아직 고정 틱이 소비하지 않은 눌림은 남겨 둔다
    for (const a of ACTIONS) this.pressed[a] = this.pressed[a] || this._pressQueue.has(a);
    this.pressed.click = this.pressed.click || this._pressQueue.has('click');
    this._pressQueue.clear();
    this.tapsThisFrame = this.touch.taps;
    this.touch.taps = [];
  }

  // 고정 틱에서 첫 스텝이 소비한 뒤 지운다
  consume() {
    for (const a in this.pressed) this.pressed[a] = false;
  }

  get usingTouch() { return this.lastDevice === 'touch'; }
}
