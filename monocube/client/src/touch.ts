// 모바일(터치) 조작
//  - 화면 왼쪽: 누른 자리에 생기는 이동 조이스틱
//  - 화면 오른쪽: 드래그해서 시점 돌리기
//  - 버튼: 공격(누른 채로 드래그하면 조준도 같이), 점프, 대시, 갈고리, 조준, 무기 교체, 내리기
// PC에서 시험해 보려면 주소 뒤에 ?touch=1
import { BTN, PLAYER } from '../../shared/constants';
import { MODE } from '../../shared/physics';
import type { Game } from './game';
import { put, viewport } from './dom';

export const IS_TOUCH =
  new URLSearchParams(location.search).has('touch') ||
  (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && 'ontouchstart' in window);

/** 진동 (안드로이드만 지원, 나머지는 조용히 무시) */
export function haptic(ms: number) {
  if (IS_TOUCH && navigator.vibrate) navigator.vibrate(ms);
}

const LOOK_GAIN = 2.3; // 손가락 1px = 마우스 2.3px
const STICK_R = 58;

type BtnKey = 'fire' | 'jump' | 'dash' | 'grap' | 'aim' | 'swap' | 'drop' | 'shop' | 'set';

export class TouchControls {
  private root: HTMLDivElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private btn = {} as Record<BtnKey, HTMLDivElement>;
  private stickId = -1;
  private stickO = { x: 0, y: 0 };
  private lookIds = new Map<number, { x: number; y: number }>();

  constructor(private game: Game) {
    document.body.classList.add('touch');
    const root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `
      <div class="stick-base"><div class="stick-knob"></div></div>
      <div class="tbtn fire" data-k="fire"><span>공격</span></div>
      <div class="tbtn jump" data-k="jump"><span>점프</span></div>
      <div class="tbtn dash" data-k="dash"><span>대시</span></div>
      <div class="tbtn grap" data-k="grap"><span>갈고리</span></div>
      <div class="tbtn aim" data-k="aim"><span>조준</span></div>
      <div class="tbtn swap" data-k="swap"><span>라이플</span></div>
      <div class="tbtn drop hidden" data-k="drop"><span>내리기</span></div>
      <div class="tbtn shop" data-k="shop"><span>상점</span></div>
      <div class="tbtn set" data-k="set"><span>설정</span></div>`;
    document.getElementById('hud')!.appendChild(root);
    this.root = root;
    this.base = root.querySelector('.stick-base')!;
    this.knob = root.querySelector('.stick-knob')!;
    for (const el of root.querySelectorAll<HTMLDivElement>('.tbtn')) this.btn[el.dataset.k as BtnKey] = el;

    // ── 바탕: 왼쪽은 조이스틱, 오른쪽은 시점
    root.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.tbtn')) return;
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      if (e.clientX < viewport.w * 0.42 && this.stickId < 0) {
        this.stickId = e.pointerId;
        this.stickO = { x: e.clientX, y: e.clientY };
        this.base.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
        this.base.classList.add('on');
        this.moveStick(e.clientX, e.clientY);
      } else {
        this.lookIds.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY);
      else this.lookMove(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        this.game.touchMove = [0, 0];
        this.knob.style.transform = '';
        this.base.classList.remove('on');
        this.base.style.transform = '';
      }
      this.lookIds.delete(e.pointerId);
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);

    // ── 버튼
    const hold = (k: BtnKey, down: () => void, up?: () => void, look = false) => {
      const el = this.btn[k];
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        el.classList.add('down');
        if (look) this.lookIds.set(e.pointerId, { x: e.clientX, y: e.clientY });
        down();
      });
      if (look) el.addEventListener('pointermove', (e) => this.lookMove(e));
      const release = (e: PointerEvent) => {
        el.classList.remove('down');
        this.lookIds.delete(e.pointerId);
        up?.();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };
    // 공격 버튼은 누른 채로 끌면 조준도 같이 움직여요 (엄지 하나로 쏘면서 따라가기)
    hold('fire', () => (game.mouseDown = true), () => (game.mouseDown = false), true);
    hold('jump', () => (game.btnQueue |= BTN.JUMP));
    hold('dash', () => (game.btnQueue |= BTN.DASH));
    hold('grap', () => (game.btnQueue |= BTN.GRAPPLE));
    hold('drop', () => (game.btnQueue |= BTN.RELEASE));
    hold('shop', () => {
      game.mouseDown = false;
      document.getElementById('shop-btn')?.click();
    });
    hold('set', () => {
      game.mouseDown = false;
      document.getElementById('set-btn')?.click();
    });
    hold('aim', () => (game.rightDown = !game.rightDown));
    hold('swap', () => {
      game.setSlot(1 - game.slot);
      game.rightDown = false;
    });

    window.addEventListener('blur', () => {
      game.touchMove = [0, 0];
      game.mouseDown = false;
    });
  }

  private moveStick(x: number, y: number) {
    let dx = x - this.stickO.x;
    let dy = y - this.stickO.y;
    const d = Math.hypot(dx, dy);
    // 손가락이 너무 멀리 가면 조이스틱 중심이 따라와요
    if (d > STICK_R * 1.6) {
      const k = (d - STICK_R * 1.6) / d;
      this.stickO.x += dx * k;
      this.stickO.y += dy * k;
      this.base.style.transform = `translate(${this.stickO.x}px, ${this.stickO.y}px)`;
      dx = x - this.stickO.x;
      dy = y - this.stickO.y;
    }
    const m = Math.min(1, Math.hypot(dx, dy) / STICK_R);
    const a = Math.atan2(dy, dx);
    this.knob.style.transform = `translate(${Math.cos(a) * m * STICK_R}px, ${Math.sin(a) * m * STICK_R}px)`;
    const v = m < 0.12 ? 0 : (m - 0.12) / 0.88;
    this.game.touchMove = [Math.cos(a) * v, -Math.sin(a) * v];
  }

  private lookMove(e: PointerEvent) {
    const p = this.lookIds.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    this.game.look(dx * LOOK_GAIN, dy * LOOK_GAIN);
  }

  /** 매 프레임: 쿨타임, 올라탐 여부, 현재 무기를 버튼에 반영 */
  update() {
    const g = this.game;
    const ph = g.phys;
    put(this.btn.dash, '--cd', Math.max(0, ph.dashCd / PLAYER.dashCd).toFixed(3));
    put(this.btn.grap, '--cd', Math.max(0, ph.gCd / PLAYER.grappleCd).toFixed(3));
    const riding = ph.mode === MODE.CUBE;
    this.btn.drop.classList.toggle('hidden', !riding);
    this.btn.aim.classList.toggle('hidden', g.slot !== 0);
    this.btn.aim.classList.toggle('active', g.rightDown);
    const label = g.slot === 0 ? '블레이드' : '라이플';
    const span = this.btn.swap.firstElementChild!;
    if (span.textContent !== label) span.textContent = label;
    this.root.classList.toggle('hidden', !g.alive);
  }
}
