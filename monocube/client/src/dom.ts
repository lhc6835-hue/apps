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
