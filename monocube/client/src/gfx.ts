// 그래픽 설정: 프리셋 + 항목별 조절. 브라우저에 저장해요.
import { IS_TOUCH } from './touch';

export type PresetId = 'potato' | 'low' | 'mid' | 'high' | 'custom';

export interface Gfx {
  preset: PresetId;
  /** 화면 해상도 배율 (1 = 화면 픽셀 그대로, 기기 화면 밀도보다 높게는 안 올라가요) */
  scale: number;
  /** 프레임이 떨어지면 해상도를 알아서 낮췄다 올려요 */
  autoRes: boolean;
  /** 0 = 제한 없음 */
  fpsCap: 0 | 30 | 60;
  /** 0 끔, 1 보통, 2 선명 */
  shadows: 0 | 1 | 2;
  bloom: boolean;
  /** 색수차·비네트·필름 그레인 같은 화면 효과 */
  post: boolean;
  /** 0 적게, 1 보통, 2 많이 */
  particles: 0 | 1 | 2;
  /** 하늘 성운, 떠다니는 먼지, 멀리 떠 있는 큐브 */
  scenery: boolean;
  showFps: boolean;
}

export const PRESETS: Record<Exclude<PresetId, 'custom'>, Omit<Gfx, 'preset' | 'showFps'>> = {
  potato: { scale: 0.5, autoRes: true, fpsCap: 30, shadows: 0, bloom: false, post: false, particles: 0, scenery: false },
  low: { scale: 0.75, autoRes: true, fpsCap: 60, shadows: 0, bloom: false, post: false, particles: 1, scenery: false },
  mid: { scale: 1, autoRes: true, fpsCap: 60, shadows: 1, bloom: true, post: true, particles: 1, scenery: true },
  high: { scale: 1.75, autoRes: false, fpsCap: 0, shadows: 2, bloom: true, post: true, particles: 2, scenery: true },
};

export const PRESET_NAMES: Record<PresetId, string> = {
  potato: '최저',
  low: '낮음',
  mid: '중간',
  high: '높음',
  custom: '사용자 지정',
};

export const PARTICLE_MUL = [0.35, 0.7, 1] as const;

const KEY = 'mc.gfx';

export function presetGfx(id: Exclude<PresetId, 'custom'>, showFps = false): Gfx {
  return { preset: id, ...PRESETS[id], showFps };
}

export function loadGfx(): Gfx {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const g = JSON.parse(raw) as Partial<Gfx>;
      const base = presetGfx(g.preset && g.preset !== 'custom' ? g.preset : IS_TOUCH ? 'low' : 'high');
      return { ...base, ...g };
    }
  } catch {
    /* 깨진 값은 무시 */
  }
  // 예전 버전의 "그래픽" 선택값을 이어받아요
  const old = localStorage.getItem('mc.quality');
  if (old === 'low' || old === 'mid' || old === 'high') return presetGfx(old);
  return presetGfx(IS_TOUCH ? 'low' : 'high');
}

export function saveGfx(g: Gfx) {
  localStorage.setItem(KEY, JSON.stringify(g));
}

/** 지금 값이 어떤 프리셋과 똑같으면 그 이름, 아니면 사용자 지정 */
export function matchPreset(g: Gfx): PresetId {
  for (const id of Object.keys(PRESETS) as (keyof typeof PRESETS)[]) {
    const p = PRESETS[id];
    if ((Object.keys(p) as (keyof typeof p)[]).every((k) => p[k] === g[k])) return id;
  }
  return 'custom';
}
