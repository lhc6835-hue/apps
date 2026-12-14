// 이펙트: 불꽃 파티클, 튀는 파편 큐브, 총알 궤적, 충격파, 레이저, 갈고리 줄, 데미지 숫자
import * as THREE from 'three';
import type { V3 } from '../../../shared/math';
import { CUBE_HALF } from '../../../shared/constants';
import { BEAM, SLAM } from '../../../shared/boss';
import { PALETTE } from './stage';
import { screenFS } from './out';
import { commas, viewport } from '../dom';

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

// ─────────────────────────────────────────── 파티클 (GPU 포인트, CPU에서 이동 계산)
export class Particles {
  private max: number;
  /** 그래픽 설정에 따라 실제로 쓰는 개수와 뿌리는 양 */
  private cap: number;
  private mul = 1;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private baseSize: Float32Array;
  private baseCol: Float32Array;
  private next = 0;
  /** 살아 있는 파티클이 없으면 매 프레임 계산·업로드를 건너뛰어요 */
  private idle = true;
  private geo: THREE.BufferGeometry;
  points: THREE.Points;

  constructor(scene: THREE.Scene, max = 5000) {
    this.max = max;
    this.cap = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.baseCol = new Float32Array(max * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      uniforms: { uScale: { value: window.innerHeight * 0.5 } },
      vertexShader: /* glsl */ `
        attribute float size; attribute float alpha;
        uniform float uScale;
        varying vec3 vCol; varying float vA;
        void main(){
          vCol = color; vA = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(size * uScale / max(0.1, -mv.z), 48.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: screenFS(/* glsl */ `
        varying vec3 vCol; varying float vA;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.0, d);
          a = a * a;
          if (a * vA < 0.003) discard;
          gl_FragColor = vec4(vCol * a * vA, 1.0);
        }`),
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    window.addEventListener('resize', () => (mat.uniforms.uScale.value = window.innerHeight * 0.5));
  }

  emit(p: V3, v: V3, life: number, size: number, color: THREE.Color, drag = 2, grav = 0) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    this.idle = false;
    this.pos.set(p, i * 3);
    this.vel.set(v, i * 3);
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.drag[i] = drag;
    this.grav[i] = grav;
    this.baseCol[i * 3] = color.r;
    this.baseCol[i * 3 + 1] = color.g;
    this.baseCol[i * 3 + 2] = color.b;
  }

  /** 파티클 양: 1이 기본, 낮추면 한 번에 뿌리는 양과 최대 개수가 같이 줄어요 */
  setBudget(mul: number) {
    this.mul = mul;
    const cap = Math.max(200, Math.min(this.max, Math.round(this.max * mul)));
    for (let i = cap; i < this.cap; i++) {
      this.life[i] = 0;
      this.alpha[i] = 0;
    }
    this.cap = cap;
    this.next %= cap;
    this.geo.setDrawRange(0, cap);
  }

  burst(p: V3, n: number, speed: number, color: THREE.Color, opts: { life?: number; size?: number; spread?: V3 | null; cone?: number; grav?: number; drag?: number } = {}) {
    n = this.mul >= 1 ? n : Math.max(1, Math.round(n * this.mul));
    for (let k = 0; k < n; k++) {
      let d: THREE.Vector3;
      if (opts.spread) {
        d = new THREE.Vector3(...opts.spread)
          .add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(opts.cone ?? 1.2))
          .normalize();
      } else d = new THREE.Vector3().randomDirection();
      const s = speed * (0.3 + Math.random() * 0.9);
      this.emit(p, [d.x * s, d.y * s, d.z * s], (opts.life ?? 0.5) * (0.5 + Math.random()), (opts.size ?? 0.3) * (0.5 + Math.random()), color, opts.drag ?? 3, opts.grav ?? 0);
    }
  }

  update(dt: number) {
    if (this.idle) return;
    let live = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) this.alpha[i] = 0;
        continue;
      }
      live++;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const dr = Math.exp(-this.drag[i] * dt);
      const j = i * 3;
      this.vel[j] *= dr;
      this.vel[j + 1] = this.vel[j + 1] * dr - this.grav[i] * dt;
      this.vel[j + 2] *= dr;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.02 && this.grav[i] > 0) {
        this.pos[j + 1] = 0.02;
        this.vel[j + 1] *= -0.3;
      }
      this.alpha[i] = k;
      this.size[i] = this.baseSize[i] * (0.4 + 0.6 * k);
      this.col[j] = this.baseCol[j];
      this.col[j + 1] = this.baseCol[j + 1];
      this.col[j + 2] = this.baseCol[j + 2];
    }
    // 다 꺼졌으면 마지막으로 한 번(투명하게) 올리고 쉬어요
    if (live === 0) this.idle = true;
    // 쓰는 범위만 GPU로 올려요
    for (const n of ['position', 'color', 'size', 'alpha']) {
      const a = this.geo.getAttribute(n) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.cap * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

// ─────────────────────────────────────────── 파편 큐브 (작은 큐브가 튀고 굴러감)
class Debris {
  private mesh: THREE.InstancedMesh;
  private n: number;
  private p: Float32Array;
  private v: Float32Array;
  private r: Float32Array;
  private w: Float32Array;
  private s: Float32Array;
  private life: Float32Array;
  private next = 0;
  constructor(scene: THREE.Scene, n = 360) {
    this.n = n;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xe8eef6,
      roughness: 0.25,
      metalness: 0.2,
      emissive: PALETTE.seam,
      emissiveIntensity: 0.35,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.r = new Float32Array(n * 3);
    this.w = new Float32Array(n * 3);
    this.s = new Float32Array(n);
    this.life = new Float32Array(n);
    tmpM.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, tmpM);
    scene.add(this.mesh);
  }
  mul = 1;
  spawn(p: V3, dir: V3, count: number, speed: number, size: number) {
    if (this.mul < 1) count = Math.max(1, Math.round(count * this.mul));
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const d = new THREE.Vector3(...dir).add(new THREE.Vector3().randomDirection().multiplyScalar(0.9)).normalize();
      const s = speed * (0.4 + Math.random() * 0.8);
      this.p.set(p, i * 3);
      this.v.set([d.x * s, d.y * s + 3, d.z * s], i * 3);
      this.r.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
      this.w.set([(Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20], i * 3);
      this.s[i] = size * (0.4 + Math.random() * 0.8);
      this.life[i] = 1.6 + Math.random() * 1.6;
    }
  }
  update(dt: number) {
    const e = new THREE.Euler();
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      this.v[j + 1] -= 30 * dt;
      for (let a = 0; a < 3; a++) {
        this.p[j + a] += this.v[j + a] * dt;
        this.r[j + a] += this.w[j + a] * dt;
      }
      const half = this.s[i] / 2;
      if (this.p[j + 1] < half) {
        this.p[j + 1] = half;
        this.v[j + 1] *= -0.35;
        this.v[j] *= 0.7;
        this.v[j + 2] *= 0.7;
        for (let a = 0; a < 3; a++) this.w[j + a] *= 0.6;
      }
      const sc = this.life[i] < 0.5 ? this.s[i] * (this.life[i] / 0.5) : this.s[i];
      e.set(this.r[j], this.r[j + 1], this.r[j + 2]);
      tmpQ.setFromEuler(e);
      tmpM.compose(tmpV.set(this.p[j], this.p[j + 1], this.p[j + 2]), tmpQ, tmpV2.setScalar(Math.max(0, sc)));
      this.mesh.setMatrixAt(i, tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ─────────────────────────────────────────── 총알 궤적
class Tracers {
  private pool: { m: THREE.Mesh; u: { uColor: { value: THREE.Color }; uK: { value: number }; uLen: { value: number } }; t: number; life: number }[] = [];
  private i = 0;
  constructor(scene: THREE.Scene, n = 64) {
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0, 0.5);
    for (let k = 0; k < n; k++) {
      const u = { uColor: { value: new THREE.Color() }, uK: { value: 0 }, uLen: { value: 1 } };
      // 총구 쪽(카메라 바로 앞)은 흐리게 시작해서 몇 m 뒤부터 밝아져요. 화면 전체가 번지지 않게
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: u,
        vertexShader: `varying float vZ; void main(){ vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: screenFS(`uniform vec3 uColor; uniform float uK, uLen; varying float vZ;
          void main(){ float d = vZ * uLen; float a = smoothstep(0.5, 7.0, d) * 0.85 + 0.15 * smoothstep(0.0, 0.5, d); gl_FragColor = vec4(uColor * a * uK, 1.0); }`),
      });
      const m = new THREE.Mesh(g, mat);
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.pool.push({ m, u, t: 0, life: 0.09 });
    }
  }
  fire(a: V3, b: V3, color: THREE.Color, width = 0.06, life = 0.09) {
    const o = this.pool[this.i++ % this.pool.length];
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    o.m.position.copy(A);
    o.m.quaternion.setFromUnitVectors(Z, B.sub(A).normalize());
    o.m.scale.set(width, width, len);
    o.u.uColor.value.copy(color);
    o.u.uLen.value = len;
    o.u.uK.value = 1;
    o.t = 0;
    o.life = life;
    o.m.visible = true;
  }
  update(dt: number) {
    for (const o of this.pool) {
      if (!o.m.visible) continue;
      o.t += dt;
      const k = 1 - o.t / o.life;
      if (k <= 0) {
        o.m.visible = false;
        continue;
      }
      o.u.uK.value = k;
      o.m.scale.x = o.m.scale.y = Math.max(0.01, o.m.scale.x * (0.85 + 0.15 * k));
    }
  }
}

// ─────────────────────────────────────────── 충격파 (빛의 벽이 퍼져나감)
class Shockwaves {
  private list: { m: THREE.Mesh; u: { uK: { value: number }; uColor: { value: THREE.Color } }; t: number; cx: number; cz: number; speed: number; r0: number; life: number }[] = [];
  private scene: THREE.Scene;
  private geo: THREE.CylinderGeometry;
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.geo = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true);
    this.geo.translate(0, 0.5, 0);
  }
  spawn(cx: number, cz: number, r0: number, speed: number, life: number, color?: THREE.Color) {
    const u = { uK: { value: 1 }, uColor: { value: color ? color.clone() : PALETTE.hot.clone().lerp(new THREE.Color(1, 0.85, 0.6), 0.35) } };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: u,
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: screenFS(/* glsl */ `
        uniform float uK; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          float a = pow(1.0 - vUv.y, 2.5) * uK;
          a *= 0.75 + 0.25 * sin(vUv.x * 160.0);
          gl_FragColor = vec4(uColor * a * 2.2, 1.0);
        }`),
    });
    const m = new THREE.Mesh(this.geo, mat);
    m.frustumCulled = false;
    this.scene.add(m);
    this.list.push({ m, u, t: 0, cx, cz, speed, r0, life });
  }
  /** 바닥 셰이더에 넘길 (반지름, 세기) 목록 */
  update(dt: number, out: THREE.Vector2[]) {
    for (const o of out) o.set(0, 0);
    let k = 0;
    this.list = this.list.filter((w) => {
      w.t += dt;
      const f = w.t / w.life;
      if (f >= 1) {
        this.scene.remove(w.m);
        (w.m.material as THREE.Material).dispose();
        return false;
      }
      const r = w.r0 + w.t * w.speed;
      w.m.position.set(w.cx, 0, w.cz);
      w.m.scale.set(r, 7 * (1 - f * 0.6), r);
      w.u.uK.value = (1 - f) * (1 - f);
      if (k < out.length) out[k++].set(r, (1 - f) * (1 - f));
      return true;
    });
  }
}

// ─────────────────────────────────────────── 큐브 레이저
class Beam {
  group = new THREE.Group();
  private sight: THREE.Mesh;
  private core: THREE.Mesh;
  private outer: THREE.Mesh;
  private sightMat: THREE.MeshBasicMaterial;
  private outerU = { uTime: { value: 0 }, uK: { value: 0 }, uColor: { value: PALETTE.hot.clone() } };
  private coreMat: THREE.MeshBasicMaterial;
  constructor(scene: THREE.Scene) {
    const cyl = (r: number) => {
      const g = new THREE.CylinderGeometry(r, r, 1, 24, 1, true);
      g.translate(0, 0.5, 0);
      g.rotateX(Math.PI / 2); // +Z 방향으로 뻗게
      return g;
    };
    this.sightMat = new THREE.MeshBasicMaterial({ color: PALETTE.hot.clone().multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.sight = new THREE.Mesh(cyl(0.12), this.sightMat);
    this.coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.85).multiplyScalar(6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.core = new THREE.Mesh(cyl(0.55 * BEAM.radius / 1.5), this.coreMat);
    this.outer = new THREE.Mesh(
      cyl(1.7 * BEAM.radius / 1.5),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: this.outerU,
        vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: screenFS(/* glsl */ `uniform float uTime, uK; uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){
            float f = abs(dot(vN, vV));
            float stripes = 0.6 + 0.4 * sin(vUv.y * 400.0 - uTime * 90.0 + vUv.x * 20.0);
            float a = pow(f, 1.5) * stripes * uK;
            gl_FragColor = vec4(uColor * a * 3.0, 1.0);
          }`),
      }),
    );
    this.group.add(this.sight, this.core, this.outer);
    this.group.visible = false;
    this.group.frustumCulled = false;
    for (const c of this.group.children) c.frustumCulled = false;
    scene.add(this.group);
  }
  /** phase: 0 없음, 1 조준(추적), 2 고정(번쩍), 3 발사 */
  set(phase: number, from: V3, dir: V3, k: number, time: number) {
    if (phase === 0) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(...from);
    this.group.quaternion.setFromUnitVectors(Z, tmpV.set(...dir).normalize());
    const len = 560;
    this.sight.scale.set(1, 1, len);
    this.core.scale.set(1, 1, len);
    this.outer.scale.set(1, 1, len);
    this.outerU.uTime.value = time;
    if (phase === 1) {
      this.sight.visible = true;
      this.sightMat.opacity = 0.35 + 0.35 * k + 0.2 * Math.sin(time * 30);
      this.sight.scale.x = this.sight.scale.y = 1 + k * 1.5;
      this.core.visible = this.outer.visible = false;
    } else if (phase === 2) {
      this.sight.visible = true;
      this.sightMat.opacity = Math.sin(time * 60) > 0 ? 1 : 0.3;
      this.sight.scale.x = this.sight.scale.y = 4;
      this.core.visible = this.outer.visible = false;
    } else {
      this.sight.visible = false;
      this.core.visible = this.outer.visible = true;
      const w = Math.sin(Math.min(1, k) * Math.PI);
      this.core.scale.x = this.core.scale.y = 0.4 + w;
      this.outer.scale.x = this.outer.scale.y = 0.5 + w * 0.8;
      this.outerU.uK.value = w;
      this.coreMat.opacity = w;
    }
  }
}

// ─────────────────────────────────────────── 데미지 숫자 (DOM)
class DamageNumbers {
  private layer: HTMLElement;
  private pool: { el: HTMLDivElement; p: THREE.Vector3; t: number; life: number; vx: number; vy: number; active: boolean }[] = [];
  constructor(layer: HTMLElement) {
    this.layer = layer;
    for (let i = 0; i < 64; i++) {
      const el = document.createElement('div');
      el.className = 'dmg';
      el.style.display = 'none';
      layer.appendChild(el);
      this.pool.push({ el, p: new THREE.Vector3(), t: 0, life: 0.9, vx: 0, vy: 0, active: false });
    }
  }
  spawn(p: V3, amount: number, crit: boolean, melee: boolean, mine: boolean) {
    const o = this.pool.find((x) => !x.active) ?? this.pool[0];
    o.active = true;
    o.p.set(...p);
    o.t = 0;
    o.life = melee || crit ? 1.1 : 0.75;
    o.vx = (Math.random() - 0.5) * 60;
    o.vy = -60 - Math.random() * 30;
    o.el.textContent = commas(amount);
    o.el.className = `dmg${crit ? ' crit' : ''}${melee ? ' melee' : ''}${mine ? '' : ' other'}`;
    o.el.style.display = 'block';
  }
  update(dt: number, cam: THREE.Camera) {
    const w = viewport.w;
    const h = viewport.h;
    for (const o of this.pool) {
      if (!o.active) continue;
      o.t += dt;
      if (o.t >= o.life) {
        o.active = false;
        o.el.style.display = 'none';
        continue;
      }
      tmpV.copy(o.p).project(cam);
      if (tmpV.z > 1) {
        o.el.style.display = 'none';
        continue;
      }
      o.el.style.display = 'block';
      const k = o.t / o.life;
      const x = (tmpV.x * 0.5 + 0.5) * w + o.vx * k;
      const y = (-tmpV.y * 0.5 + 0.5) * h + o.vy * k + 80 * k * k;
      const pop = k < 0.12 ? 1.6 - (k / 0.12) * 0.6 : 1;
      o.el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px) scale(${pop})`;
      o.el.style.opacity = String(k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
    }
  }
}

export class Effects {
  private spheres: { m: THREE.Mesh; u: { uK: { value: number } }; t: number; life: number; maxR: number }[] = [];
  private scene: THREE.Scene;
  particles: Particles;
  debris: Debris;
  tracers: Tracers;
  waves: Shockwaves;
  beam: Beam;
  numbers: DamageNumbers;

  /** 그래픽 설정의 파티클 양 (0.35 적게 ~ 1 많이) */
  setBudget(mul: number) {
    this.particles.setBudget(mul);
    this.debris.mul = mul;
  }

  constructor(scene: THREE.Scene, dmgLayer: HTMLElement) {
    this.scene = scene;
    this.particles = new Particles(scene);
    this.debris = new Debris(scene);
    this.tracers = new Tracers(scene);
    this.waves = new Shockwaves(scene);
    this.beam = new Beam(scene);
    this.numbers = new DamageNumbers(dmgLayer);
  }

  /** 큐브 표면 피격 (n = 바깥 방향 월드 법선) */
  cubeHit(p: V3, n: V3, crit: boolean, melee: boolean, heavy: boolean) {
    const c = crit ? PALETTE.gold.clone().multiplyScalar(2.5) : PALETTE.seam.clone().multiplyScalar(2);
    const white = new THREE.Color(1.6, 1.7, 1.8);
    if (melee) {
      this.particles.burst(p, heavy ? 90 : 45, heavy ? 26 : 18, c, { spread: n, cone: 2.2, life: 0.55, size: 0.16, grav: 12 });
      this.particles.burst(p, 6, 2, white, { life: 0.12, size: heavy ? 0.9 : 0.6 });
      this.debris.spawn(p, n, heavy ? 14 : 6, heavy ? 16 : 10, heavy ? 0.55 : 0.35);
    } else {
      this.particles.burst(p, 10, 12, c, { spread: n, cone: 1.6, life: 0.3, size: 0.12, grav: 8 });
      this.particles.burst(p, 2, 1, white, { life: 0.08, size: 0.5 });
      if (Math.random() < 0.25) this.debris.spawn(p, n, 1, 8, 0.2);
    }
    if (crit) this.particles.burst(p, 24, 10, PALETTE.gold.clone().multiplyScalar(3), { spread: n, cone: 3, life: 0.7, size: 0.14 });
  }

  /** 타일 폭격 착탄 */
  rainImpact(p: V3) {
    const hot = PALETTE.hot.clone().multiplyScalar(3);
    this.particles.burst(p, 70, 26, hot, { spread: [0, 1, 0], cone: 2.6, life: 0.9, size: 0.5, grav: 14 });
    this.particles.burst(p, 12, 6, new THREE.Color(1.4, 1.3, 1.2), { life: 0.16, size: 1.6 });
    this.debris.spawn(p, [0, 1, 0], 9, 16, 0.7);
  }

  /** 날아가는 타일 꼬리 */
  trail(p: V3) {
    this.particles.emit(p, [(Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2], 0.5, 1.1, PALETTE.hot.clone().multiplyScalar(2.2), 2, 0);
  }

  /** 큐블릿 맞음 / 터짐 */
  minionSpark(p: V3) {
    this.particles.burst(p, 12, 10, PALETTE.hot.clone().multiplyScalar(2.5), { life: 0.3, size: 0.18, grav: 6 });
  }
  minionPop(p: V3, boom: boolean) {
    const c = boom ? PALETTE.hot.clone().multiplyScalar(3.2) : PALETTE.seam.clone().multiplyScalar(2.6);
    this.particles.burst(p, boom ? 90 : 55, boom ? 22 : 16, c, { life: 0.7, size: 0.3, grav: 8 });
    this.particles.burst(p, 8, 3, new THREE.Color(1.6, 1.6, 1.6), { life: 0.14, size: boom ? 2.4 : 1.4 });
    this.debris.spawn(p, [0, 1, 0], boom ? 8 : 6, 12, 0.45);
  }

  /** 페이즈 전환: 큐브에서 새 색의 빛이 사방으로 터지고, 빛의 벽이 경기장 끝까지 퍼져요 */
  phaseBurst(c: V3, color: THREE.Color) {
    const hot = color.clone().multiplyScalar(2.6);
    const white = new THREE.Color(1.4, 1.4, 1.5);
    this.particles.burst(c, 420, 110, hot, { life: 1.8, size: 2.6, drag: 1.1 });
    this.particles.burst(c, 160, 60, white, { life: 1.2, size: 1.6, drag: 1.6 });
    // 큐브 모서리 8곳에서 빛줄기
    for (let i = 0; i < 8; i++) {
      const s: V3 = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1];
      const p: V3 = [c[0] + s[0] * CUBE_HALF, c[1] + s[1] * CUBE_HALF, c[2] + s[2] * CUBE_HALF];
      this.particles.burst(p, 40, 140, hot, { life: 1.4, size: 2.2, spread: s, cone: 0.35, drag: 0.8 });
    }
    this.waves.spawn(c[0], c[2], CUBE_HALF, 130, 3.4, color.clone().lerp(white, 0.25));
  }

  /** 격파: 큐브 자리에서 빛의 구가 부풀어 오르며 경기장을 삼켰다가 사라져요 */
  lightSphere(c: V3, color: THREE.Color, maxR = 260, life = 2.6) {
    const u = { uK: { value: 1 }, uColor: { value: color.clone() } };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: u,
      vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: screenFS(/* glsl */ `
        uniform float uK; uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
        void main(){
          // 가운데가 가장 밝고 가장자리로 갈수록 스르르 사라져요 (딱딱한 테두리 없이)
          float f = abs(dot(normalize(vN), normalize(vV)));
          float a = (pow(f, 1.6) * 0.75 + pow(f, 8.0) * 0.5) * uK;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`),
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    m.position.set(c[0], c[1], c[2]);
    m.frustumCulled = false;
    this.scene.add(m);
    this.spheres.push({ m, u, t: 0, life, maxR });
  }

  /** 격자 폭발: 터지는 칸마다 바닥에서 불꽃이 솟구쳐요 (가까운 칸만) */
  gridBoom(cells: V3[]) {
    const col = PALETTE.hot.clone().lerp(new THREE.Color(1, 0.85, 0.6), 0.4).multiplyScalar(2.4);
    for (const p of cells) {
      this.particles.burst(p, 14, 26, col, { life: 0.9, size: 1.3, spread: [0, 1, 0], cone: 1.4, grav: 18, drag: 1.4 });
    }
  }

  /** 갈고리 일격: 벤 자리에서 금빛 불꽃이 베는 방향으로 쏟아지고, 조각이 흩어져요 */
  strike(p: V3, dir: V3, big = true) {
    const gold = PALETTE.gold.clone().multiplyScalar(2.6);
    const seam = PALETTE.seam.clone().multiplyScalar(2.4);
    this.particles.burst(p, big ? 90 : 45, 30, gold, { spread: dir, cone: 0.8, life: 0.5, size: 0.2, grav: 5, drag: 2.2 });
    this.particles.burst(p, big ? 50 : 25, 16, seam, { life: 0.6, size: 0.18, grav: 7 });
    this.particles.burst(p, 2, 2, new THREE.Color(1.4, 1.3, 1.15), { life: 0.1, size: big ? 1 : 0.8 });
    this.debris.spawn(p, dir, big ? 7 : 4, 16, 0.32);
  }

  worldHit(p: V3) {
    this.particles.burst(p, 6, 6, new THREE.Color(1.5, 1.6, 2), { spread: [0, 1, 0], life: 0.25, size: 0.18, grav: 10 });
  }

  slamImpact(cx: number, cz: number) {
    this.waves.spawn(cx, cz, CUBE_HALF, SLAM.waveSpeed, SLAM.waveLife);
    const hot = PALETTE.hot.clone().multiplyScalar(3);
    // 거대한 바닥면 둘레 전체에서 불꽃이 튀어요 (사각형 테두리를 따라)
    for (let i = 0; i < 520; i++) {
      const side = i % 4;
      const u = (Math.random() * 2 - 1) * CUBE_HALF;
      const lx = side === 0 ? CUBE_HALF : side === 1 ? -CUBE_HALF : u;
      const lz = side === 2 ? CUBE_HALF : side === 3 ? -CUBE_HALF : u;
      const a = Math.atan2(lz, lx) + (Math.random() - 0.5) * 0.6;
      const s = 30 + Math.random() * 60;
      this.particles.emit([cx + lx, 0.5, cz + lz], [Math.cos(a) * s, 4 + Math.random() * 22, Math.sin(a) * s], 1.2 + Math.random() * 0.8, 1.2 + Math.random() * 1.4, i % 3 ? hot : new THREE.Color(1.5, 1.5, 1.6), 2.2, 9);
    }
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = CUBE_HALF * (1.05 + Math.random() * 0.25);
      this.debris.spawn([cx + Math.cos(a) * r, 1, cz + Math.sin(a) * r], [Math.cos(a), 1.4, Math.sin(a)], 3, 26, 1.8);
    }
  }

  update(dt: number, cam: THREE.Camera, waveOut: THREE.Vector2[]) {
    if (this.spheres.length) {
      this.spheres = this.spheres.filter((s) => {
        s.t += dt;
        const f = s.t / s.life;
        if (f >= 1) {
          this.scene.remove(s.m);
          s.m.geometry.dispose();
          (s.m.material as THREE.Material).dispose();
          return false;
        }
        const r = 4 + s.maxR * (1 - Math.pow(1 - f, 3));
        s.m.scale.setScalar(r);
        s.u.uK.value = Math.min(1, f * 8) * (1 - f) * (1 - f);
        return true;
      });
    }
    this.particles.update(dt);
    this.debris.update(dt);
    this.tracers.update(dt);
    this.waves.update(dt, waveOut);
    this.numbers.update(dt, cam);
  }
}

export { UP };
