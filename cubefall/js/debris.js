// 떨어져 나간 큐브들. 인스턴스 메시 하나에 수천 개까지 담아 간단한 물리로 굴린다.
// 바닥에 닿으면 튕기고 미끄러지다 멈춘다. 멈춘 큐브는 그 자리에 쌓여서(작은 높이 격자),
// 코어가 부서진 적의 큐브가 바닥에 수북이 쌓인다. 한동안 지나면 작아지며 사라진다.
import * as THREE from 'three';

const MAX = 6000;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export function cubeMaterial() {
  // 인스턴스마다 빛나는 정도(aGlow)를 받아 색 그대로 빛나게 한다(코어 조각, 무늬).
  // uFloat > 0이면 큐브 하나하나가 제자리 둘레를 따로 떠다니고 천천히 돈다(적의 몸).
  // uHitP/uHitK: 맞은 자리 둘레 큐브가 순간 바깥으로 흩어졌다 돌아온다.
  const m = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.12, envMapIntensity: 1.6 });
  m.userData.uniforms = {
    uFlash: { value: 0 }, uGlowK: { value: 2.2 }, uTime: { value: 0 }, uWob: { value: 0 },
    uFloat: { value: 0 }, uHitP: { value: new THREE.Vector3(0, 99, 0) }, uHitK: { value: 0 }, uHitR: { value: 0.3 },
  };
  const head = 'uniform float uTime;\nuniform float uWob;\nuniform float uFloat;\nuniform vec3 uHitP;\nuniform float uHitK;\nuniform float uHitR;\n'
    + 'float cubePh(){\n#ifdef USE_INSTANCING\n vec3 ip = instanceMatrix[3].xyz; return dot(ip, vec3(231.1, 177.7, 113.3));\n#else\n return 0.;\n#endif\n}\n'
    + 'vec3 cubeSpin(vec3 v, float ph){ float a = uFloat > 0. ? sin(uTime * 0.9 + ph) * 1.2 + uTime * 0.6 * sign(sin(ph * 3.1)) : 0.; float b = uFloat > 0. ? sin(uTime * 0.7 + ph * 1.7) * 0.7 : 0.;'
    + ' v.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * v.xz; v.yz = mat2(cos(b), -sin(b), sin(b), cos(b)) * v.yz; return v; }\n';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;\n' + head)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = cubeSpin(objectNormal, cubePh());')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = aGlow;
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz;
          float ph = cubePh();
          transformed *= 1.0 + uWob * 0.12 * sin(uTime * 3.0 + ph);
          transformed = cubeSpin(transformed, ph);
          // 제자리 둘레를 따로 떠다님
          transformed += uFloat * vec3(sin(uTime * 1.7 + ph * 1.3), sin(uTime * 2.3 + ph), sin(uTime * 1.5 + ph * 0.7));
          // 맞은 자리에서 바깥으로 밀려남
          vec3 hd = ip - uHitP; float hl = length(hd);
          transformed += uHitK * (hd / (hl + 1e-4)) * exp(-hl * hl / (uHitR * uHitR));
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float uFlash;\nuniform float uGlowK;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          totalEmissiveRadiance += vColor.rgb * vGlow * uGlowK;
        #endif
        totalEmissiveRadiance += vec3(uFlash);`);
  };
  m.customProgramCacheKey = () => 'voxcube2';
  return m;
}

export class Debris {
  constructor(scene, map) {
    this.map = map;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.glow.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGlow', this.glow);
    this.mat = cubeMaterial();
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    // 상태 배열
    this.n = 0;
    this.pos = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.rot = new Float32Array(MAX * 3);
    this.ang = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX);
    this.age = new Float32Array(MAX);
    this.life = new Float32Array(MAX);
    this.g0 = new Float32Array(MAX);
    this.rest = new Uint8Array(MAX);
    this.cell = new Int32Array(MAX).fill(-1);
    this.hang = new Float32Array(MAX); // 떨어지기 전 허공에 머무는 시간
    // 쌓임 격자(0.15m): 멈춘 큐브가 그 칸의 높이를 올린다
    this.PR = 0.15; this.PX0 = -36; this.PN = 480;
    this.pile = new Float32Array(this.PN * this.PN);
    this.bounces = 0; // 이번 프레임에 바닥에 부딪힌 수(소리용)
    this.bounceAt = new THREE.Vector3();
  }

  spawn(p, v, color, size, glow = 0, life = 7, hang = 0) {
    if (this.n >= MAX) this.kill(0); // 가득 차면 가장 오래된 것부터
    const i = this.n++;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.rot.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
    const w = 6 + Math.random() * 10;
    this.ang.set([(Math.random() - 0.5) * w, (Math.random() - 0.5) * w, (Math.random() - 0.5) * w], i * 3);
    this.size[i] = size;
    this.age[i] = 0;
    this.life[i] = life * (0.85 + Math.random() * 0.3);
    this.g0[i] = glow;
    this.rest[i] = 0;
    this.cell[i] = -1;
    this.hang[i] = hang;
    this.mesh.instanceColor.setXYZ(i, color.r, color.g, color.b);
    this.glow.setX(i, glow);
    return i;
  }

  // i번을 지우고 마지막 것을 그 자리로 옮긴다
  kill(i) {
    if (this.cell[i] >= 0) this.pile[this.cell[i]] = Math.max(0, this.pile[this.cell[i]] - this.size[i]);
    const j = --this.n;
    if (i !== j) {
      for (const A of [this.pos, this.vel, this.rot, this.ang]) { A[i * 3] = A[j * 3]; A[i * 3 + 1] = A[j * 3 + 1]; A[i * 3 + 2] = A[j * 3 + 2]; }
      this.size[i] = this.size[j]; this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.g0[i] = this.g0[j];
      this.rest[i] = this.rest[j]; this.cell[i] = this.cell[j]; this.hang[i] = this.hang[j];
      const c = this.mesh.instanceColor;
      c.setXYZ(i, c.getX(j), c.getY(j), c.getZ(j));
      this.glow.setX(i, this.glow.getX(j));
    }
  }

  pileIdx(x, z) {
    const i = Math.floor((x - this.PX0) / this.PR), k = Math.floor((z - this.PX0) / this.PR);
    if (i < 0 || k < 0 || i >= this.PN || k >= this.PN) return -1;
    return k * this.PN + i;
  }

  update(dt) {
    this.bounces = 0;
    const P = this.pos, V = this.vel, R = this.rot, W = this.ang;
    const G = 15;
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] > this.life[i] + 0.6) { this.kill(i); continue; }
      const s = this.size[i];
      if (this.hang[i] > 0) {
        // 힘을 잃기 직전: 제자리에서 살짝 떨다가 떨어진다
        this.hang[i] -= dt;
        R[i * 3] += W[i * 3] * dt * 0.15; R[i * 3 + 1] += W[i * 3 + 1] * dt * 0.15;
        this.age[i] = Math.min(this.age[i], 0.3);
      } else if (!this.rest[i]) {
        V[i * 3 + 1] -= G * dt;
        // 공기 저항(작은 조각이 너무 멀리 날지 않게)
        const dr = Math.exp(-dt * 0.35);
        V[i * 3] *= dr; V[i * 3 + 2] *= dr;
        let x = P[i * 3] + V[i * 3] * dt, y = P[i * 3 + 1] + V[i * 3 + 1] * dt, z = P[i * 3 + 2] + V[i * 3 + 2] * dt;
        let floor = this.map.heightAt(x, z);
        if (floor > y + 0.25) {
          // 벽에 부딪힘: 수평 속도를 뒤집는다
          const fx = this.map.heightAt(P[i * 3], z), fz = this.map.heightAt(x, P[i * 3 + 2]);
          if (fx > y + 0.25) { V[i * 3 + 2] *= -0.35; z = P[i * 3 + 2]; }
          if (fz > y + 0.25) { V[i * 3] *= -0.35; x = P[i * 3]; }
          floor = Math.min(this.map.heightAt(x, z), y);
        }
        const pi = this.pileIdx(x, z);
        const pileH = pi >= 0 ? this.pile[pi] : 0;
        const ground = floor + pileH + s * 0.5;
        if (y < ground) {
          y = ground;
          const vy = V[i * 3 + 1];
          if (vy < -2.5) { this.bounces++; this.bounceAt.set(x, y, z); }
          V[i * 3 + 1] = -vy * 0.32;
          V[i * 3] *= 0.55; V[i * 3 + 2] *= 0.55;
          W[i * 3] *= 0.5; W[i * 3 + 1] *= 0.5; W[i * 3 + 2] *= 0.5;
          const sp = Math.abs(V[i * 3]) + Math.abs(V[i * 3 + 1]) + Math.abs(V[i * 3 + 2]);
          if (sp < 0.45) {
            // 멈춤: 면이 바닥에 닿도록 회전을 90° 단위로 맞추고 그 칸에 쌓는다
            this.rest[i] = 1;
            const sn = (a) => Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
            R[i * 3] = sn(R[i * 3]); R[i * 3 + 2] = sn(R[i * 3 + 2]);
            V[i * 3] = V[i * 3 + 1] = V[i * 3 + 2] = 0;
            if (pi >= 0 && pileH < 0.5) { this.pile[pi] += s; this.cell[i] = pi; }
          }
        }
        P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
        R[i * 3] += W[i * 3] * dt; R[i * 3 + 1] += W[i * 3 + 1] * dt; R[i * 3 + 2] += W[i * 3 + 2] * dt;
      }
      // 끝 무렵 작아지며 사라짐, 빛은 점점 식는다
      const a = this.age[i], L = this.life[i];
      const k = a < L ? 1 : Math.max(0, 1 - (a - L) / 0.6);
      if (this.g0[i] > 0) this.glow.setX(i, this.g0[i] * Math.max(0.15, 1 - a / 2.5));
      _p.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      _q.setFromEuler(_e.set(R[i * 3], R[i * 3 + 1], R[i * 3 + 2]));
      _s.setScalar(s * 0.94 * k);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
      i++;
    }
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.glow.needsUpdate = true;
  }

  clear() {
    this.n = 0; this.mesh.count = 0; this.pile.fill(0);
  }
}
