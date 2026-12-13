// 경기장 지형. 서버 충돌 계산과 클라이언트 렌더링이 같은 데이터를 써요.
import type { V3 } from './math';

export interface Box {
  min: V3;
  max: V3;
  kind: 'pillar' | 'step' | 'cover';
}

function box(cx: number, cz: number, hx: number, hz: number, h: number, kind: Box['kind']): Box {
  return { min: [cx - hx, 0, cz - hz], max: [cx + hx, h, cz + hz], kind };
}

export const BOXES: Box[] = (() => {
  const out: Box[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // 기둥(원거리 저격 자리)과, 안쪽으로 계단 5개
    out.push(box(c * 205, s * 205, 5, 5, 18, 'pillar'));
    for (let n = 0; n < 5; n++) {
      const r = 197.5 - n * 4;
      out.push(box(c * r, s * r, 2.3, 2.3, 15 - n * 3, 'step'));
    }
  }
  // 엄폐물: 큐브 둘레 안쪽 고리 16개, 바깥 고리 8개
  for (let k = 0; k < 16; k++) {
    const b = (k / 16) * Math.PI * 2;
    out.push(box(Math.cos(b) * 140, Math.sin(b) * 140, 1.8, 1.8, 2.6, 'cover'));
  }
  for (let k = 0; k < 8; k++) {
    const b = (k / 8) * Math.PI * 2;
    out.push(box(Math.cos(b) * 255, Math.sin(b) * 255, 4, 4, 5, 'cover'));
  }
  return out;
})();

export function spawnPoint(seed: number): V3 {
  const a = seed * 2.399963 + 0.3; // 황금각으로 흩뿌리기
  return [Math.cos(a) * 232, 0, Math.sin(a) * 232];
}
