// Particles and one-off effects for the 3D arena. Everything is procedural.
import * as THREE from 'three';
import { dotTexture, flashTexture } from './gfx.js';

const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'life', 'max', 's0', 's1', 'r0', 'g0', 'b0', 'r1', 'g1', 'b1', 'a0', 'drag', 'grav'];

export class Particles {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    for (const f of FIELDS) this[f] = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color4', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { map: { value: dotTexture() }, uScale: { value: 600 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, toneMapped: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float size; attribute vec4 color4; varying vec4 vC; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_PointSize = size * uScale / -mv.z; vC = color4; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC;
        void main(){ float a = texture2D(map, gl_PointCoord).a * vC.a; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, a); }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
  }
  emit(o) {
    const c0 = new THREE.Color(o.color0 || '#fff'), c1 = new THREE.Color(o.color1 || o.color0 || '#fff');
    const k0 = o.bright ?? 1, k1 = o.bright1 ?? k0;
    for (let i = 0; i < (o.count || 1); i++) {
      if (this.n >= this.max) return;
      const j = this.n++;
      const sp = rnd(o.speed || [0, 0]);
      let dx, dy, dz;
      if (o.dir) {
        const s = o.spread ?? 0.4;
        dx = o.dir.x + (Math.random() - 0.5) * s * 2; dy = o.dir.y + (Math.random() - 0.5) * s * 2; dz = o.dir.z + (Math.random() - 0.5) * s * 2;
      } else { const u = Math.random() * Math.PI * 2, v = Math.acos(Math.random() * 2 - 1); dx = Math.sin(v) * Math.cos(u); dy = Math.abs(Math.cos(v)) * (o.up ?? 1); dz = Math.sin(v) * Math.sin(u); }
      const l = Math.hypot(dx, dy, dz) || 1;
      const jit = o.jitter || 0;
      this.x[j] = o.pos.x + (Math.random() - 0.5) * jit; this.y[j] = o.pos.y + (Math.random() - 0.5) * jit * 0.5; this.z[j] = o.pos.z + (Math.random() - 0.5) * jit;
      this.vx[j] = (dx / l) * sp; this.vy[j] = (dy / l) * sp; this.vz[j] = (dz / l) * sp;
      this.max[j] = this.life[j] = rnd(o.life || [0.5, 0.5]);
      const sz = rnd(o.size || [0.3, 0.3]);
      this.s0[j] = sz; this.s1[j] = sz * (o.grow ?? 0.2);
      this.r0[j] = c0.r * k0; this.g0[j] = c0.g * k0; this.b0[j] = c0.b * k0;
      this.r1[j] = c1.r * k1; this.g1[j] = c1.g * k1; this.b1[j] = c1.b * k1;
      this.a0[j] = o.alpha ?? 1; this.drag[j] = o.drag ?? 1.5; this.grav[j] = o.grav ?? 0;
    }
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.n--; for (const f of FIELDS) this[f][i] = this[f][this.n]; continue; }
      const d = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= d; this.vy[i] = this.vy[i] * d - this.grav[i] * dt; this.vz[i] *= d;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
      if (this.y[i] < 0.03 && this.grav[i] > 0) { this.y[i] = 0.03; this.vy[i] *= -0.35; this.vx[i] *= 0.6; this.vz[i] *= 0.6; }
      i++;
    }
    for (let j = 0; j < this.n; j++) {
      const k = 1 - this.life[j] / this.max[j];
      this.pos[j * 3] = this.x[j]; this.pos[j * 3 + 1] = this.y[j]; this.pos[j * 3 + 2] = this.z[j];
      this.col[j * 4] = this.r0[j] + (this.r1[j] - this.r0[j]) * k;
      this.col[j * 4 + 1] = this.g0[j] + (this.g1[j] - this.g0[j]) * k;
      this.col[j * 4 + 2] = this.b0[j] + (this.b1[j] - this.b0[j]) * k;
      this.col[j * 4 + 3] = this.a0[j] * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85 * (k > 0.5 ? 1 : 0.6));
      this.size[j] = this.s0[j] + (this.s1[j] - this.s0[j]) * k;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    g.attributes.position.needsUpdate = g.attributes.color4.needsUpdate = g.attributes.size.needsUpdate = true;
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
}

function rnd(v) { return Array.isArray(v) ? v[0] + Math.random() * (v[1] - v[0]) : v; }

// Short-lived meshes: flashes, fireballs, shockwave rings, debris; and decals that stay.
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group(); scene.add(this.group);
    this.decals = new THREE.Group(); scene.add(this.decals);
    this.add = new Particles(2600, true);
    this.smoke = new Particles(1400, false);
    scene.add(this.add.points, this.smoke.points);
    this.items = [];
    this.lights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffb060, 0, 9, 1.6); l.userData.life = 0; scene.add(l); this.lights.push(l); }
    this.shake = 0;
  }
  setScale(s) { this.add.uniforms.uScale.value = s; this.smoke.uniforms.uScale.value = s; }

  light(pos, color, intensity, dur) {
    const l = this.lights.reduce((a, b) => (a.userData.life < b.userData.life ? a : b));
    l.position.copy(pos); l.color.set(color); l.userData.i0 = intensity; l.userData.life = l.userData.max = dur;
    l.intensity = intensity;
  }

  flash(pos, color, size, dur, rot = 0) {
    const m = new THREE.SpriteMaterial({ map: flashTexture(), color: new THREE.Color(color).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, rotation: rot });
    const s = new THREE.Sprite(m); s.position.copy(pos); s.scale.setScalar(size);
    this.group.add(s);
    this.items.push({ obj: s, life: dur, max: dur, kind: 'flash', size });
  }

  fireball(pos, size, dur, delay = 0, vel = null) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2c4').multiplyScalar(3), transparent: true, depthWrite: false, toneMapped: false });
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), m);
    s.position.copy(pos); s.scale.setScalar(0.01); s.visible = delay <= 0;
    this.group.add(s);
    this.items.push({ obj: s, life: dur, max: dur, kind: 'fire', size, delay, vel });
  }

  ring(pos, color, r1, dur) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.4), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 64), m);
    s.rotation.x = -Math.PI / 2; s.position.set(pos.x, 0.06, pos.z);
    this.group.add(s);
    this.items.push({ obj: s, life: dur, max: dur, kind: 'ring', size: r1 });
  }

  scorch(pos, r) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, 'rgba(5,6,9,0.9)'); grd.addColorStop(0.6, 'rgba(10,12,16,0.55)'); grd.addColorStop(1, 'rgba(10,12,16,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    const s = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), m);
    s.rotation.x = -Math.PI / 2; s.rotation.z = Math.random() * 6; s.position.set(pos.x, 0.02, pos.z);
    this.decals.add(s);
  }

  debris(obj, vel, spin) {
    this.group.add(obj);
    this.items.push({ obj, life: 1e9, max: 1e9, kind: 'debris', vel, spin, rest: false });
  }

  update(dt) {
    this.add.update(dt); this.smoke.update(dt);
    for (const l of this.lights) { if (l.userData.life > 0) { l.userData.life -= dt; l.intensity = l.userData.i0 * Math.max(0, l.userData.life / l.userData.max); } else l.intensity = 0; }
    this.shake = Math.max(0, this.shake - dt * 2.5);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.delay > 0) { it.delay -= dt; if (it.delay <= 0) it.obj.visible = true; continue; }
      it.life -= dt;
      const k = 1 - it.life / it.max;
      if (it.kind === 'flash') { it.obj.scale.setScalar(it.size * (1 - k * 0.6)); it.obj.material.opacity = 1 - k; }
      else if (it.kind === 'fire') {
        const e = 1 - Math.pow(1 - Math.min(1, k * 1.6), 3);
        it.obj.scale.setScalar(it.size * (0.3 + e * 0.9));
        if (it.vel) it.obj.position.addScaledVector(it.vel, dt);
        const c = it.obj.material.color;
        if (k < 0.25) c.set('#fff2c4').multiplyScalar(3);
        else if (k < 0.5) c.set('#ffb347').multiplyScalar(2.4);
        else c.set('#e0562a').multiplyScalar(1.6 * (1 - k) + 0.2);
        it.obj.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      } else if (it.kind === 'ring') { const e = 1 - Math.pow(1 - k, 3); it.obj.scale.setScalar(0.2 + it.size * e); it.obj.material.opacity = 1 - k; }
      else if (it.kind === 'debris' && !it.rest) {
        it.vel.y -= 22 * dt;
        it.obj.position.addScaledVector(it.vel, dt);
        it.obj.rotation.x += it.spin.x * dt; it.obj.rotation.z += it.spin.z * dt;
        if (it.obj.position.y < 0.12) {
          it.obj.position.y = 0.12;
          if (Math.abs(it.vel.y) < 2.5) { it.rest = true; continue; }
          it.vel.y *= -0.35; it.vel.x *= 0.5; it.vel.z *= 0.5; it.spin.multiplyScalar(0.5);
        }
      }
      if (it.life <= 0) { this.group.remove(it.obj); it.obj.material?.dispose?.(); this.items.splice(i, 1); }
    }
  }

  clear() {
    for (const it of this.items) this.group.remove(it.obj);
    this.items = [];
    this.decals.clear();
    this.add.clear(); this.smoke.clear();
    for (const l of this.lights) { l.userData.life = 0; l.intensity = 0; }
    this.shake = 0;
  }
}
