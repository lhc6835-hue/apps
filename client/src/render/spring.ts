/** 프레임이 느려도 터지지 않는 스프링 (작은 간격으로 나눠서 계산) */
export function spring(x: number, v: number, k: number, c: number, dt: number): [number, number] {
  const n = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    v += (-x * k - v * c) * h;
    x += v * h;
  }
  return [x, v];
}
