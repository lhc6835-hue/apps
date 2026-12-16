// 작은 큐브가 모여 만든 몸(복셀 격자).
// - 칸마다 0(빈칸), 1(껍질 큐브), 2(코어)를 담는다. 그림은 인스턴스 메시 하나.
// - 총알은 격자 안을 한 칸씩 따라가며(DDA) 처음 만나는 큐브를 찾는다.
// - 맞은 자리 둘레의 큐브가 떨어져 나가고, 코어와 이어지지 않은 덩어리는 통째로 떨어진다.
// - 코어가 부서지면 남은 큐브가 모두 바닥으로 쏟아진다.
import * as THREE from 'three';
import { cubeMaterial } from './debris.js';

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// 모양 만들기 도우미: fn(x,y,z) → 0/1/2 를 격자 크기 안에서 채운다
export function shape(nx, ny, nz, fn) {
  const cells = new Uint8Array(nx * ny * nz);
  const cx = (nx - 1) / 2, cy = (ny - 1) / 2, cz = (nz - 1) / 2;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    cells[i + nx * (j + ny * k)] = fn(i - cx, j - cy, k - cz) | 0;
  }
  return { dims: [nx, ny, nz], cells };
}

export class VoxelBody {
  // spec: { dims, cells, size, palette(i,j,k,type) → {c: Color, g: glow} }
  constructor(spec, scene) {
    const [nx, ny, nz] = spec.dims;
    this.nx = nx; this.ny = ny; this.nz = nz;
    this.s = spec.size;
    this.cells = spec.cells.slice();
    this.spec0 = spec.cells;
    this.c0 = [(nx - 1) / 2, (ny - 1) / 2, (nz - 1) / 2];
    const n = nx * ny * nz;
    this.inst = new Int32Array(n).fill(-1);
    this.color = new Float32Array(n * 3);
    this.glowOf = new Float32Array(n);
    let count = 0;
    for (let c = 0; c < n; c++) if (this.cells[c]) count++;
    this.count = count;
    this.alive = count;
    this.coreCells = [];

    // 큐브는 칸보다 작게: 사이가 벌어져 작은 입자들이 떠서 몸을 이루는 것처럼 보인다
    this.cube = this.s * (spec.fill ?? 0.5);
    const geo = new THREE.BoxGeometry(this.cube, this.cube, this.cube);
    this.glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    geo.setAttribute('aGlow', this.glowAttr);
    this.mat = cubeMaterial();
    this.U = this.mat.userData.uniforms;
    this.U.uWob.value = 1;
    this.U.uFloat.value = this.s * 0.28;
    this.U.uHitR.value = this.s * 3.2;
    this.mesh = new THREE.InstancedMesh(geo, this.mat, count);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    scene.add(this.group);

    // 칸마다 인스턴스 배정, 색
    let k = 0;
    const col = new THREE.Color();
    this.home = new Float32Array(count * 3); // 인스턴스의 제자리(로컬)
    this.cellOf = new Int32Array(count);
    this.bsc = new Float32Array(count); // 인스턴스 기본 크기(코어 큐브는 조금 크다)
    for (let c = 0; c < n; c++) {
      const t = this.cells[c];
      if (!t) continue;
      const [i, j, kk] = this.ijk(c);
      const p = spec.palette(i - this.c0[0], j - this.c0[1], kk - this.c0[2], t, col);
      this.inst[c] = k;
      this.cellOf[k] = c;
      this.color.set([p.c.r, p.c.g, p.c.b], c * 3);
      this.glowOf[c] = p.g;
      this.mesh.instanceColor.setXYZ(k, p.c.r, p.c.g, p.c.b);
      this.glowAttr.setX(k, p.g);
      const lp = this.local(c, _v);
      this.home.set([lp.x, lp.y, lp.z], k * 3);
      this.bsc[k] = t === 2 ? 1.45 : 1;
      _m.makeScale(this.bsc[k], this.bsc[k], this.bsc[k]).setPosition(lp);
      this.mesh.setMatrixAt(k, _m);
      if (t === 2) this.coreCells.push(c);
      k++;
    }
    this.coreTotal = this.coreCells.length;
    this.coreAlive = this.coreTotal;
  }

  ijk(c) { const i = c % this.nx, j = ((c / this.nx) | 0) % this.ny, k = (c / (this.nx * this.ny)) | 0; return [i, j, k]; }
  idx(i, j, k) { return i + this.nx * (j + this.ny * k); }
  local(c, out) { const [i, j, k] = this.ijk(c); return out.set((i - this.c0[0]) * this.s, (j - this.c0[1]) * this.s, (k - this.c0[2]) * this.s); }
  world(c, out) { this.local(c, out); return out.applyMatrix4(this.mesh.matrixWorld); }

  // 세계 좌표 광선 → 처음 맞는 칸. { c, t(세계 거리), n(세계 법선), p(세계 점) }
  raycast(o, d, maxT) {
    this.mesh.updateWorldMatrix(true, false);
    _inv.copy(this.mesh.matrixWorld).invert();
    const lo = _v.copy(o).applyMatrix4(_inv);
    const ld = _d.copy(d).transformDirection(_inv); // 정규화된 로컬 방향
    const s = this.s;
    // 격자 좌표(칸 단위, 0..n)
    const g = [lo.x / s + this.c0[0] + 0.5, lo.y / s + this.c0[1] + 0.5, lo.z / s + this.c0[2] + 0.5];
    const D = [ld.x, ld.y, ld.z];
    const N = [this.nx, this.ny, this.nz];
    // 격자 상자에 들어가는 지점
    let t0 = 0, t1 = Infinity, enterAxis = -1;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(D[a]) < 1e-9) { if (g[a] < 0 || g[a] > N[a]) return null; continue; }
      let ta = (0 - g[a]) / D[a], tb = (N[a] - g[a]) / D[a];
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) { t0 = ta; enterAxis = a; }
      t1 = Math.min(t1, tb);
    }
    if (t0 > t1) return null;
    const p = [g[0] + D[0] * (t0 + 1e-6), g[1] + D[1] * (t0 + 1e-6), g[2] + D[2] * (t0 + 1e-6)];
    const cell = [Math.min(N[0] - 1, Math.max(0, Math.floor(p[0]))), Math.min(N[1] - 1, Math.max(0, Math.floor(p[1]))), Math.min(N[2] - 1, Math.max(0, Math.floor(p[2])))];
    const step = [Math.sign(D[0]), Math.sign(D[1]), Math.sign(D[2])];
    const tMax = [0, 0, 0], tDelta = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      if (step[a] === 0) { tMax[a] = Infinity; tDelta[a] = Infinity; continue; }
      const next = step[a] > 0 ? cell[a] + 1 : cell[a];
      tMax[a] = t0 + (next - p[a]) / D[a] + 1e-6;
      tDelta[a] = Math.abs(1 / D[a]);
    }
    let axis = enterAxis, t = t0;
    for (let it = 0; it < 256; it++) {
      const c = this.idx(cell[0], cell[1], cell[2]);
      if (this.cells[c]) {
        // 맞은 점과 법선을 세계로
        const hitL = new THREE.Vector3((g[0] + D[0] * t - this.c0[0] - 0.5) * s, (g[1] + D[1] * t - this.c0[1] - 0.5) * s, (g[2] + D[2] * t - this.c0[2] - 0.5) * s);
        const nL = new THREE.Vector3(axis === 0 ? -step[0] : 0, axis === 1 ? -step[1] : 0, axis === 2 ? -step[2] : 0);
        if (axis < 0) nL.copy(ld).negate();
        const pw = hitL.applyMatrix4(this.mesh.matrixWorld);
        const nw = nL.transformDirection(this.mesh.matrixWorld);
        const tw = pw.distanceTo(o);
        if (tw > maxT) return null;
        return { c, t: tw, p: pw, n: nw, core: this.cells[c] === 2 };
      }
      // 다음 칸
      if (tMax[0] < tMax[1] && tMax[0] < tMax[2]) axis = 0; else if (tMax[1] < tMax[2]) axis = 1; else axis = 2;
      t = tMax[axis];
      if (t > t1) return null;
      cell[axis] += step[axis];
      if (cell[axis] < 0 || cell[axis] >= N[axis]) return null;
      tMax[axis] += tDelta[axis];
    }
    return null;
  }

  // 코어 큐브 크기(체력 표시)
  setCoreScale(k) {
    for (const c of this.coreCells) {
      if (!this.cells[c]) continue;
      const i = this.inst[c];
      this.bsc[i] = 1.45 * k;
      _m.makeScale(this.bsc[i], this.bsc[i], this.bsc[i]).setPosition(this.home[i * 3], this.home[i * 3 + 1], this.home[i * 3 + 2]);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  // 칸 하나를 떼어 낸다 → 떨어지는 큐브로 넘긴다
  remove(c, debris, vel, life) { return this.removeTo(c, debris, vel, life, 0); }
  removeTo(c, debris, vel, life, hang) {
    const t = this.cells[c];
    if (!t) return false;
    this.cells[c] = 0;
    const k = this.inst[c];
    this.mesh.setMatrixAt(k, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alive--;
    if (t === 2) this.coreAlive--;
    if (debris) {
      const p = this.world(c, new THREE.Vector3());
      const col = new THREE.Color(this.color[c * 3], this.color[c * 3 + 1], this.color[c * 3 + 2]);
      const sc = _v.setFromMatrixScale(this.mesh.matrixWorld).x;
      debris.spawn(p, vel, col, this.cube * sc, t === 2 ? 3 : this.glowOf[c], life, hang);
    }
    return true;
  }

  // 맞은 자리 둘레를 떼어 낸다. r: 칸 단위 반지름. 코어 칸은 떼지 않는다(코어는 체력으로)
  chip(c0, r, nWorld, debris, baseVel, power = 1) {
    const [i0, j0, k0] = this.ijk(c0);
    const R = Math.ceil(r);
    const out = [];
    for (let dk = -R; dk <= R; dk++) for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const i = i0 + di, j = j0 + dj, k = k0 + dk;
      if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) continue;
      const c = this.idx(i, j, k);
      if (this.cells[c] !== 1) continue;
      const d = Math.sqrt(di * di + dj * dj + dk * dk);
      if (d > r) continue;
      if (d > 0.5 && Math.random() < (d / (r + 0.4)) ** 2 * 0.8) continue; // 가장자리는 들쭉날쭉
      out.push(c);
    }
    for (const c of out) {
      const v = new THREE.Vector3().copy(nWorld).multiplyScalar((1.4 + Math.random() * 2.6) * power)
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.6, Math.random() * 2.4 + 0.6, (Math.random() - 0.5) * 2.6))
        .add(baseVel);
      this.remove(c, debris, v, 5 + Math.random() * 3);
    }
    return out.length;
  }

  // 코어와 이어지지 않은 덩어리를 찾아 떨어뜨린다
  dropLoose(debris, baseVel) {
    const n = this.cells.length;
    const seen = new Uint8Array(n);
    const q = [];
    for (const c of this.coreCells) if (this.cells[c]) { seen[c] = 1; q.push(c); }
    if (!q.length) return 0;
    while (q.length) {
      const c = q.pop();
      const [i, j, k] = this.ijk(c);
      for (const [a, b, e] of N6) {
        const I = i + a, J = j + b, K = k + e;
        if (I < 0 || J < 0 || K < 0 || I >= this.nx || J >= this.ny || K >= this.nz) continue;
        const d = this.idx(I, J, K);
        if (!seen[d] && this.cells[d]) { seen[d] = 1; q.push(d); }
      }
    }
    let dropped = 0;
    // 떨어지는 덩어리의 가운데에서 바깥으로 살짝 벌어지게
    const loose = [];
    for (let c = 0; c < n; c++) if (this.cells[c] && !seen[c]) loose.push(c);
    if (!loose.length) return 0;
    const ctr = new THREE.Vector3();
    for (const c of loose) ctr.add(this.world(c, _v));
    ctr.divideScalar(loose.length);
    for (const c of loose) {
      const p = this.world(c, new THREE.Vector3());
      const v = p.sub(ctr).multiplyScalar(1.6).add(baseVel);
      v.y += Math.random() * 0.6;
      this.remove(c, debris, v, 6 + Math.random() * 3);
      dropped++;
    }
    return dropped;
  }

  // 코어가 부서졌다: 코어는 터져 나가고, 떠 있던 입자들은 힘을 잃고 우수수 쏟아진다.
  // 위쪽 입자일수록, 코어에서 멀수록 조금 늦게 떨어져서 위에서 아래로 무너져 내리는 것처럼 보인다.
  collapse(debris, baseVel) {
    const n = this.cells.length;
    const ctr = new THREE.Vector3().setFromMatrixPosition(this.mesh.matrixWorld);
    const H = this.ny * this.s;
    for (let c = 0; c < n; c++) {
      const t = this.cells[c];
      if (!t) continue;
      const p = this.world(c, new THREE.Vector3());
      const out = p.clone().sub(ctr);
      let v, hang;
      if (t === 2) {
        v = out.normalize().multiplyScalar(3 + Math.random() * 3).add(new THREE.Vector3(0, 2.5, 0));
        hang = 0;
      } else {
        v = out.multiplyScalar(0.35 + Math.random() * 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 0.7, Math.random() * 0.9 - 0.3, (Math.random() - 0.5) * 0.7));
        hang = 0.05 + Math.random() * 0.22 + Math.max(0, (p.y - ctr.y) / H) * 0.25 + out.length() * 0.02;
      }
      v.add(baseVel);
      this.removeTo(c, debris, v, 7 + Math.random() * 3, hang);
    }
  }

  // 조립되며 나타나기: from(세계 점)에서 큐브들이 날아와 제자리에 붙는다. u: 0..1
  assemble(u, fromLocal) {
    const n = this.count;
    for (let k = 0; k < n; k++) {
      const c = this.cellOf[k];
      if (!this.cells[c]) { this.mesh.setMatrixAt(k, ZERO); continue; }
      const delay = (Math.sin(k * 12.9898) * 0.5 + 0.5) * 0.45;
      let a = Math.min(1, Math.max(0, (u - delay) / 0.55));
      a = 1 - (1 - a) ** 3;
      const hx = this.home[k * 3], hy = this.home[k * 3 + 1], hz = this.home[k * 3 + 2];
      const sw = Math.sin(k * 7.13) * 0.6;
      _v.set(fromLocal.x + sw, fromLocal.y + Math.cos(k * 3.1) * 0.6, fromLocal.z + Math.sin(k * 5.3) * 0.6);
      _v.lerp(_d.set(hx, hy, hz), a);
      const sc = (a > 0 ? 0.4 + 0.6 * a : 0) * this.bsc[k];
      _m.makeScale(sc, sc, sc).setPosition(_v);
      this.mesh.setMatrixAt(k, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  settle() {
    for (let k = 0; k < this.count; k++) {
      const c = this.cellOf[k];
      if (!this.cells[c]) { this.mesh.setMatrixAt(k, ZERO); continue; }
      _m.makeScale(this.bsc[k], this.bsc[k], this.bsc[k]).setPosition(this.home[k * 3], this.home[k * 3 + 1], this.home[k * 3 + 2]);
      this.mesh.setMatrixAt(k, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  // 다시 자라기(덩치): 껍질 칸 하나를 제자리에 되살린다
  regrow(c) {
    if (this.cells[c] || !this.spec0) return false;
    if (this.spec0[c] !== 1) return false;
    this.cells[c] = 1;
    this.alive++;
    const k = this.inst[c];
    _m.makeTranslation(this.home[k * 3], this.home[k * 3 + 1], this.home[k * 3 + 2]);
    this.mesh.setMatrixAt(k, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
