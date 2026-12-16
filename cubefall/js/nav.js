// 땅 위 적의 길 찾기: 0.5m 격자 위에 "플레이어까지 걸어가는 거리"를 깔아 두고(다익스트라),
// 적은 자기 칸 둘레에서 거리가 가장 작은 쪽으로 걷는다. 단상 가장자리(1m)는 못 오르고 계단(0.25m)은 오른다.
// 벽 바로 옆 칸은 비용을 더 줘서 모서리를 바짝 붙어 돌다 끼이지 않게 한다.
const R = 0.5, X0 = -40, N = 160;
const STEP = 0.45;
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

export class Nav {
  // clear: 벽에서 이만큼(칸) 떨어진 칸만 다닌다(덩치 큰 적용)
  constructor(map, clear = 0) {
    this.h = new Float32Array(N * N);
    this.pen = new Float32Array(N * N);
    this.dist = new Float32Array(N * N).fill(1e9);
    // 칸 높이: 칸 안 네 점 중 가장 높은 것
    for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
      const x = X0 + (i + 0.5) * R, z = X0 + (k + 0.5) * R;
      let m = 0;
      for (const [a, b] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0, 0]]) m = Math.max(m, map.heightAt(x + a, z + b));
      this.h[k * N + i] = m;
    }
    // 벽 옆 벌점(두 칸까지)
    for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
      const c = k * N + i, hc = this.h[c];
      let p = 0;
      for (let dk = -2; dk <= 2; dk++) for (let di = -2; di <= 2; di++) {
        const I = i + di, K = k + dk;
        if (I < 0 || K < 0 || I >= N || K >= N) { p = Math.max(p, 2); continue; }
        if (this.h[K * N + I] - hc > STEP) p = Math.max(p, Math.max(Math.abs(di), Math.abs(dk)) === 1 ? 3 : 1);
      }
      this.pen[c] = p;
    }
    this.block = new Uint8Array(N * N);
    if (clear > 0) {
      for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
        const c = k * N + i, hc = this.h[c];
        for (let dk = -clear; dk <= clear && !this.block[c]; dk++) for (let di = -clear; di <= clear; di++) {
          const I = i + di, K = k + dk;
          if (I < 0 || K < 0 || I >= N || K >= N || this.h[K * N + I] - hc > STEP) { this.block[c] = 1; break; }
        }
      }
    }
    this.heap = new Int32Array(N * N * 4);
    this.hd = new Float32Array(N * N * 4);
    this.at = -1;
  }
  cell(x, z) {
    const i = Math.floor((x - X0) / R), k = Math.floor((z - X0) / R);
    if (i < 0 || k < 0 || i >= N || k >= N) return -1;
    return k * N + i;
  }
  // 목표(플레이어) 둘레로 거리 다시 깔기
  update(x, z) {
    const s = this.cell(x, z);
    if (s < 0) return;
    const D = this.dist; D.fill(1e9);
    const H = this.heap, HD = this.hd;
    let n = 0;
    const push = (c, d) => {
      let j = n++;
      while (j > 0) { const p = (j - 1) >> 1; if (HD[p] <= d) break; H[j] = H[p]; HD[j] = HD[p]; j = p; }
      H[j] = c; HD[j] = d;
    };
    const pop = () => {
      const c = H[0], last = H[--n], ld = HD[n];
      let j = 0;
      for (;;) {
        let l = 2 * j + 1; if (l >= n) break;
        if (l + 1 < n && HD[l + 1] < HD[l]) l++;
        if (HD[l] >= ld) break;
        H[j] = H[l]; HD[j] = HD[l]; j = l;
      }
      H[j] = last; HD[j] = ld;
      return c;
    };
    D[s] = 0; push(s, 0);
    while (n > 0) {
      const d0 = HD[0];
      const c = pop();
      if (d0 > D[c]) continue;
      const i = c % N, k = (c / N) | 0, hc = this.h[c];
      for (const [di, dk, w] of NB) {
        const I = i + di, K = k + dk;
        if (I < 0 || K < 0 || I >= N || K >= N) continue;
        const b = K * N + I;
        if (Math.abs(this.h[b] - hc) > STEP || this.block[b]) continue;
        // 대각선은 양옆이 막혀 있으면 못 지나감
        if (w > 1 && (Math.abs(this.h[k * N + I] - hc) > STEP || Math.abs(this.h[K * N + i] - hc) > STEP)) continue;
        const nd = d0 + w * (1 + this.pen[b]);
        if (nd < D[b]) { D[b] = nd; if (n < H.length - 1) push(b, nd); }
      }
    }
  }
  // (x,z)에서 갈 방향 [dx, dz] (정규화), 못 찾으면 null
  dir(x, z) {
    const c = this.cell(x, z);
    if (c < 0) return null;
    const i = c % N, k = (c / N) | 0, D = this.dist;
    let best = -1, bd = D[c];
    const hc = this.h[c];
    for (const [di, dk, w] of NB) {
      const I = i + di, K = k + dk;
      if (I < 0 || K < 0 || I >= N || K >= N) continue;
      const b = K * N + I;
      if (Math.abs(this.h[b] - hc) > STEP || (this.block[b] && !this.block[c])) continue;
      if (w > 1 && (Math.abs(this.h[k * N + I] - hc) > STEP || Math.abs(this.h[K * N + i] - hc) > STEP)) continue;
      if (D[b] < bd) { bd = D[b]; best = b; }
    }
    if (best < 0) return null;
    const bx = X0 + ((best % N) + 0.5) * R, bz = X0 + (((best / N) | 0) + 0.5) * R;
    const dx = bx - x, dz = bz - z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  distAt(x, z) { const c = this.cell(x, z); return c < 0 ? 1e9 : this.dist[c] * R; }
}
