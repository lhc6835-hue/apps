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
    // 기둥(원거리 저격 자리)과, 안쪽으로 계단 3개
    out.push(box(c * 61, s * 61, 3.6, 3.6, 12, 'pillar'));
    out.push(box(c * 55.5, s * 55.5, 2.3, 2.3, 9, 'step'));
    out.push(box(c * 51.5, s * 51.5, 2.3, 2.3, 6, 'step'));
    out.push(box(c * 47.5, s * 47.5, 2.3, 2.3, 3, 'step'));
    // 엄폐물
    const b = a + Math.PI / 8;
    out.push(box(Math.cos(b) * 32, Math.sin(b) * 32, 1.6, 1.6, 2.4, 'cover'));
  }
  return out;
})();

export function spawnPoint(seed: number): V3 {
  const a = seed * 2.399963 + 0.3; // 황금각으로 흩뿌리기
  return [Math.cos(a) * 80, 0, Math.sin(a) * 80];
}
