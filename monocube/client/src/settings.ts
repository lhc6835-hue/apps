// 설정 창: 그래픽 프리셋과 항목별 조절, 음악·감도. 바꾸는 즉시 화면에 적용돼요.
import { matchPreset, presetGfx, PRESET_NAMES, type Gfx, type PresetId } from './gfx';

type Opt<T> = { label: string; value: T }[];

const SHADOWS: Opt<Gfx['shadows']> = [
  { label: '끔', value: 0 },
  { label: '보통', value: 1 },
  { label: '선명', value: 2 },
];
const PARTICLES: Opt<Gfx['particles']> = [
  { label: '적게', value: 0 },
  { label: '보통', value: 1 },
  { label: '많이', value: 2 },
];
const FPS: Opt<Gfx['fpsCap']> = [
  { label: '30', value: 30 },
  { label: '60', value: 60 },
  { label: '제한 없음', value: 0 },
];
const ONOFF: Opt<boolean> = [
  { label: '끔', value: false },
  { label: '켬', value: true },
];

const $ = (id: string) => document.getElementById(id)!;

export class Settings {
  open = false;
  onClose: () => void = () => {};
  private g: Gfx;
  private apply: (g: Gfx) => void;
  private root: HTMLElement;
  private body: HTMLElement;

  constructor(initial: Gfx, apply: (g: Gfx) => void, private sound: { music: HTMLInputElement; sens: HTMLInputElement }) {
    this.g = { ...initial };
    this.apply = apply;
    this.root = $('settings');
    this.body = $('set-body');
    $('set-close').onclick = () => this.close();
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') this.close();
    });
    // 음악·감도 입력칸은 시작 화면에서 이 창 안으로 옮겨와요
    $('set-sound').append(this.row('음악', sound.music), this.row('감도', sound.sens));
    this.render();
  }

  get value() {
    return this.g;
  }

  show() {
    this.open = true;
    this.root.classList.remove('hidden');
    this.render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.classList.add('hidden');
    this.onClose();
  }

  private set(patch: Partial<Gfx>) {
    this.g = { ...this.g, ...patch };
    this.g.preset = matchPreset(this.g);
    this.apply(this.g);
    this.render();
  }

  private usePreset(id: Exclude<PresetId, 'custom'>) {
    this.g = presetGfx(id, this.g.showFps);
    this.apply(this.g);
    this.render();
  }

  private row(label: string, ...els: HTMLElement[]) {
    const r = document.createElement('div');
    r.className = 'set-row';
    const l = document.createElement('span');
    l.className = 'set-lbl';
    l.textContent = label;
    const c = document.createElement('div');
    c.className = 'set-ctl';
    c.append(...els);
    r.append(l, c);
    return r;
  }

  private seg<T>(opts: Opt<T>, cur: T, on: (v: T) => void) {
    const d = document.createElement('div');
    d.className = 'seg';
    for (const o of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = o.label;
      if (o.value === cur) b.classList.add('on');
      b.onclick = () => on(o.value);
      d.append(b);
    }
    return d;
  }

  private render() {
    const g = this.g;
    const b = this.body;
    b.innerHTML = '';
    const presets = document.createElement('div');
    presets.className = 'seg presets';
    for (const id of ['potato', 'low', 'mid', 'high'] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = PRESET_NAMES[id];
      if (g.preset === id) btn.classList.add('on');
      btn.onclick = () => this.usePreset(id);
      presets.append(btn);
    }
    b.append(this.row('프리셋', presets));
    if (g.preset === 'custom') {
      const n = document.createElement('p');
      n.className = 'set-note';
      n.textContent = '사용자 지정 설정을 쓰고 있어요.';
      b.append(n);
    }

    const res = document.createElement('input');
    res.type = 'range';
    res.min = '0.4';
    res.max = '2';
    res.step = '0.05';
    res.value = String(g.scale);
    const resVal = document.createElement('em');
    const max = window.devicePixelRatio;
    const show = (v: number) => (resVal.textContent = `${Math.round(Math.min(v, max) * 100)}%`);
    show(g.scale);
    res.oninput = () => show(Number(res.value));
    res.onchange = () => this.set({ scale: Number(res.value) });
    b.append(this.row('해상도', res, resVal));
    b.append(this.row('자동 해상도', this.seg(ONOFF, g.autoRes, (v) => this.set({ autoRes: v }))));
    b.append(this.row('프레임 제한', this.seg(FPS, g.fpsCap, (v) => this.set({ fpsCap: v }))));
    b.append(this.row('그림자', this.seg(SHADOWS, g.shadows, (v) => this.set({ shadows: v }))));
    b.append(this.row('빛 번짐', this.seg(ONOFF, g.bloom, (v) => this.set({ bloom: v }))));
    b.append(this.row('화면 효과', this.seg(ONOFF, g.post, (v) => this.set({ post: v }))));
    b.append(this.row('파티클', this.seg(PARTICLES, g.particles, (v) => this.set({ particles: v }))));
    b.append(this.row('배경 디테일', this.seg(ONOFF, g.scenery, (v) => this.set({ scenery: v }))));
    b.append(this.row('FPS 표시', this.seg(ONOFF, g.showFps, (v) => this.set({ showFps: v }))));
    const tip = document.createElement('p');
    tip.className = 'set-note';
    tip.textContent = '버벅이면 해상도를 먼저 낮춰 보세요. 빛 번짐과 화면 효과를 둘 다 끄면 가장 가벼워져요.';
    b.append(tip);
  }
}
