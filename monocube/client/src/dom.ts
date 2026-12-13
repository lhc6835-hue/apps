// 매 프레임 같은 값을 DOM에 다시 쓰면 휴대폰에서 레이아웃 계산이 반복돼요. 바뀔 때만 써요.
const memo = new WeakMap<HTMLElement, Map<string, string>>();

/** key: 'text'면 글자, '--이름'이면 CSS 변수, 그 밖은 style 속성 이름 */
export function put(el: HTMLElement, key: string, val: string) {
  let m = memo.get(el);
  if (!m) memo.set(el, (m = new Map()));
  if (m.get(key) === val) return;
  m.set(key, val);
  if (key === 'text') el.textContent = val;
  else el.style.setProperty(key, val);
}

/** 1234567 → "1,234,567" (toLocaleString은 매번 국제화 처리를 해서 휴대폰에서 느려요) */
export function commas(n: number): string {
  const neg = n < 0;
  let s = String(Math.floor(Math.abs(n)));
  for (let i = s.length - 3; i > 0; i -= 3) s = s.slice(0, i) + ',' + s.slice(i);
  return neg ? '-' + s : s;
}

/** CSS 애니메이션을 처음부터 다시 틀기. 클래스를 뺐다 넣는 방식은 강제 레이아웃이 생겨서 Web Animations로 해요 */
// 같은 요소는 애니메이션 하나를 만들어 두고 처음으로 되감아 다시 틀어요 (매번 새로 만드는 비용도 아껴요)
const running = new WeakMap<HTMLElement, { a: Animation; key: Keyframe[] }>();
export function replay(el: HTMLElement, frames: Keyframe[], ms: number, easing = 'ease-out') {
  if (typeof el.animate !== 'function') return;
  const r = running.get(el);
  if (r && r.key === frames) {
    r.a.currentTime = 0;
    r.a.play();
    return;
  }
  r?.a.cancel();
  running.set(el, { a: el.animate(frames, { duration: ms, easing }), key: frames });
}

/**
 * 화면 크기. window.innerWidth를 매 프레임 읽으면, 그 앞에서 글자·위치를 바꾼 경우
 * 브라우저가 레이아웃을 그 자리에서 다시 계산해요(휴대폰에서 특히 비쌈). 크기가 바뀔 때만 읽어 둬요.
 */
export const viewport = { w: window.innerWidth, h: window.innerHeight };
window.addEventListener('resize', () => {
  viewport.w = window.innerWidth;
  viewport.h = window.innerHeight;
});
