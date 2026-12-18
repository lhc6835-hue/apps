// 3D battle viewer. The battle is computed by shared/sim.js on a 2D plane;
// this only draws the recorded frames and events, interpolated to 60 fps.
import * as THREE from 'three';
import { sfx } from './audio.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MAPS, ARENA_W, ARENA_H, PARTS } from '../shared/parts.js';
import { buildRobot } from './robot3d.js';
import { Effects } from './fx3d.js';
import { toon, glowMat, solid } from './gfx.js';

const S = 1 / 16;
const AW = ARENA_W * S, AH = ARENA_H * S;
export const SIDE_COLORS = ['#3fe0b5', '#ff8a4c'];
const BULLET_Y = 1.75;
export const ROBOT_SCALE = 1.6;

export function toWorld(x, y, h = 0) { return new THREE.Vector3(x * S - AW / 2, h, y * S - AH / 2); }
const rad = (d) => (d * Math.PI) / 180;
function lerpAngle(a, b, k) { let d = ((b - a + 540) % 360) - 180; return a + d * k; }

export class Arena3D {
  constructor(container, { controls = true, bloom = true, shadows = true, margin = [0.94, 0.94], sound = false } = {}) {
    this.margin = margin;
    this.sound = sound;
    this.el = container;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'arena-canvas';
    container.appendChild(this.canvas);
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = shadows;
    r.shadowMap.type = THREE.PCFShadowMap;

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color('#0c1019');
    scene.fog = new THREE.Fog('#0c1019', 60, 120);
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 300);
    this.home = { pos: new THREE.Vector3(0, 46, 37), look: new THREE.Vector3(0, 0, 1.6) };
    this.camera.position.copy(this.home.pos);
    this.camera.lookAt(this.home.look);
    if (controls) {
      this.controls = new OrbitControls(this.camera, this.canvas);
      this.controls.target.copy(this.home.look);
      this.controls.enableDamping = true;
      this.controls.maxPolarAngle = 1.25; this.controls.minDistance = 12;
      this.controls.enablePan = true; this.controls.screenSpacePanning = false;
    }

    scene.add(new THREE.HemisphereLight('#c4d6ff', '#1b2130', 1.15));
    const key = new THREE.DirectionalLight('#fff4e6', 2.5);
    key.position.set(-22, 40, 16);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -38, right: 38, top: 26, bottom: -26, near: 1, far: 120 });
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.04;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#7fb8ff', 0.7); rim.position.set(20, 14, -30); scene.add(rim);

    this.fx = new Effects(scene);
    this.mapGroup = new THREE.Group(); scene.add(this.mapGroup);
    this.robotGroup = new THREE.Group(); scene.add(this.robotGroup);
    this.bulletGroup = new THREE.Group(); scene.add(this.bulletGroup);
    this.bulletPool = [];

    if (bloom) {
      this.composer = new EffectComposer(r);
      this.composer.addPass(new RenderPass(scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.4, 0.9);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.t = 0; this.playing = false; this.speed = 1; this.result = null;
    this.robots = []; this.lastTick = -1; this.onFrame = null; this.onEnd = null;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.setMap('plain');
    this.running = true;
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
      this.frame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize() {
    const w = Math.max(10, this.el.clientWidth), h = Math.max(10, this.el.clientHeight);
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitCamera();
    this.fx.setScale((h * this.renderer.getPixelRatio()) / 2 / Math.tan(rad(this.camera.fov) / 2));
  }

  // move the camera along its view direction until the whole arena fits
  fitCamera() {
    // on a tall screen (a phone held upright) look along the arena's long side so it fills the height
    const tall = this.camera.aspect < 0.9;
    const dir = (tall ? new THREE.Vector3(37, 52, 0) : new THREE.Vector3(0, 46, 37)).normalize(), look = this.home.look;
    if (tall) look.set(0, 0, 0); else look.set(0, 0, 1.6);
    const pts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1.2]) pts.push(new THREE.Vector3(sx * (AW / 2 + 0.9), y, sz * (AH / 2 + 0.9)));
    const cam = this.camera, [mx, my] = this.margin;
    let lo = 15, hi = 400;
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(look).addScaledVector(dir, d); cam.lookAt(look); cam.updateMatrixWorld();
      const ok = pts.every((p) => { const q = p.clone().project(cam); return Math.abs(q.x) <= mx && Math.abs(q.y) <= my; });
      if (ok) hi = d; else lo = d;
    }
    this.home.pos.copy(look).addScaledVector(dir, hi);
    this.scene.fog.near = Math.max(60, hi + 8); this.scene.fog.far = Math.max(120, hi * 2.2);
    cam.far = Math.max(300, hi * 3); cam.updateProjectionMatrix();
    cam.position.copy(this.home.pos); cam.lookAt(look);
    if (this.controls) { this.controls.target.copy(look); this.controls.maxDistance = hi * 1.6; }
  }

  setMap(id) {
    if (this.mapId === id) return;
    this.mapId = id;
    const g = this.mapGroup; g.clear();
    const map = MAPS[id] || MAPS.plain;
    // ground outside the arena
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(240, 160), new THREE.MeshLambertMaterial({ color: '#0e131d' }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; g.add(outer);
    // floor with panel grid
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(AW, AH), new THREE.MeshLambertMaterial({ map: floorTexture() }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
    // border walls with a light strip
    const wallMat = toon('#2b3446'), capMat = toon('#3b465c');
    const T = 0.8, H = 0.9;
    for (const [x, z, w, d] of [[0, -AH / 2 - T / 2, AW + T * 2, T], [0, AH / 2 + T / 2, AW + T * 2, T], [-AW / 2 - T / 2, 0, T, AH], [AW / 2 + T / 2, 0, T, AH]]) {
      solid(g, new THREE.BoxGeometry(w, H, d), wallMat, x, H / 2, z, { th: 0.05 });
      solid(g, new THREE.BoxGeometry(w, 0.12, d), capMat, x, H + 0.06, z, { outline: false });
    }
    const strip = glowMat('#3fe0b5', 1.3);
    for (const [x, z, w, d] of [[0, -AH / 2 + 0.03, AW, 0.06], [0, AH / 2 - 0.03, AW, 0.06], [-AW / 2 + 0.03, 0, 0.06, AH], [AW / 2 - 0.03, 0, 0.06, AH]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), strip); m.position.set(x, 0.03, z); g.add(m);
    }
    // obstacles
    const blockMat = toon('#343e52'), topMat = toon('#465169'), bandMat = toon('#e0a83a');
    for (const [rx, ry, rw, rh] of map.rects) {
      const c = toWorld(rx + rw / 2, ry + rh / 2);
      const w = rw * S, d = rh * S, h = 1.9;
      solid(g, new THREE.BoxGeometry(w, h, d), blockMat, c.x, h / 2, c.z, { th: 0.06 });
      solid(g, new THREE.BoxGeometry(Math.max(0.2, w - 0.35), 0.1, Math.max(0.2, d - 0.35)), topMat, c.x, h + 0.05, c.z, { outline: false });
      solid(g, new THREE.BoxGeometry(w + 0.04, 0.16, d + 0.04), bandMat, c.x, 0.32, c.z, { outline: false });
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w - 0.35, 0.01, d - 0.35)), new THREE.LineBasicMaterial({ color: new THREE.Color('#3fe0b5').multiplyScalar(0.9) }));
      edge.position.set(c.x, h + 0.11, c.z); g.add(edge);
    }
  }

  // metas: [{name, parts, colors}]
  load(result, metas) {
    this.result = result;
    this.metas = metas;
    this.setMap(result.map);
    this.robotGroup.clear();
    this.robots = metas.map((m, i) => {
      const model = buildRobot(m.parts, m.colors);
      model.root.scale.setScalar(ROBOT_SCALE);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(SIDE_COLORS[i]).multiplyScalar(1.6), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
      const holder = new THREE.Group(); holder.add(model.root); holder.add(ring);
      this.robotGroup.add(holder);
      return { model, holder, ring, recoil: 0, prev: null, wreck: null, hitJolt: 0, steam: 0, turretBase: model.turret.position.x };
    });
    this.eventsByTick = new Map();
    for (const e of result.events) { if (!this.eventsByTick.has(e.t)) this.eventsByTick.set(e.t, []); this.eventsByTick.get(e.t).push(e); }
    this.destroyTick = [Infinity, Infinity];
    for (const e of result.events) if (e.k === 'destroyed') this.destroyTick[e.r] = Math.min(this.destroyTick[e.r], e.t);
    this.fx.clear();
    this.t = 0; this.lastTick = -1;
    this.ended = false;
    this.applyState(0, true);
  }

  get duration() { return this.result ? this.result.frames.length - 1 : 0; }
  play() { if (this.t >= this.duration) this.seek(0); this.playing = true; }
  pause() { this.playing = false; }
  seek(t) {
    t = Math.max(0, Math.min(this.duration, t || 0));
    const back = t < this.t;
    this.t = t;
    this.fx.clear();
    for (const R of this.robots) { R.recoil = 0; if (R.wreck) { this.scene.remove(R.wreck); R.wreck = null; } }
    this.lastTick = Math.floor(t);
    this.ended = t >= this.duration;
    this.applyState(0, true);
    if (back) this.ended = false;
  }

  frame(dt) {
    if (this.result && this.playing) {
      this.t += dt * 20 * this.speed;
      if (this.t >= this.duration) { this.t = this.duration; this.playing = false; if (!this.ended) { this.ended = true; this.onEnd?.(); } }
    }
    if (this.result) {
      const cur = Math.floor(this.t);
      if (cur > this.lastTick) {
        for (let k = this.lastTick + 1; k <= cur; k++) for (const e of this.eventsByTick.get(k) || []) this.event(e);
        this.lastTick = cur;
      }
      this.applyState(dt, false);
      this.onFrame?.(this.t);
    }
    this.fx.update(dt);
    if (this.controls) this.controls.update();
    const sh = this.fx.shake, saved = this.camera.position.clone();
    if (sh > 0) { this.camera.position.x += (Math.random() - 0.5) * sh; this.camera.position.y += (Math.random() - 0.5) * sh; }
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    this.camera.position.copy(saved);
  }

  applyState(dt, snap) {
    const F = this.result.frames;
    const i0 = Math.min(F.length - 1, Math.floor(this.t)), i1 = Math.min(F.length - 1, i0 + 1), k = this.t - i0;
    const A = F[i0], B = F[i1];
    this.robots.forEach((R, i) => {
      const a = A.r[i], b = B.r[i];
      const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k;
      const hd = lerpAngle(a[2], b[2], k), tu = lerpAngle(a[3], b[3], k);
      const p = toWorld(x, y);
      const dead = this.t >= this.destroyTick[i];
      let speed = 0;
      if (R.prev && !snap) { const dx = p.x - R.prev.x, dz = p.z - R.prev.z; speed = Math.hypot(dx, dz) * Math.sign(dx * Math.cos(rad(hd)) + dz * Math.sin(rad(hd)) || 1); }
      R.prev = p.clone();
      R.holder.position.copy(p);
      R.model.root.rotation.y = -rad(hd);
      R.model.turret.rotation.y = -rad(tu - hd);
      R.recoil = Math.max(0, R.recoil - dt * 9);
      R.model.turret.position.x = R.turretBase - R.recoil * 0.18;
      R.hitJolt = Math.max(0, R.hitJolt - dt * 6);
      R.model.body.rotation.z = Math.sin(this.t * 9) * 0.06 * R.hitJolt;
      R.model.animate(dt, { speed, heat: a[5], over: !!a[6], boost: a[7] === 'boost', shield: a[7] === 'shield' });
      R.holder.visible = !dead;
      if (dead && !R.wreck) this.makeWreck(i, p, false);
      // overheat steam
      if (a[6] && !dead && Math.random() < dt * 14) {
        const mp = new THREE.Vector3(); R.model.turret.getWorldPosition(mp); mp.y += 0.4;
        this.fx.smoke.emit({ pos: mp, count: 1, speed: [0.8, 1.6], dir: new THREE.Vector3(0, 1, 0), spread: 0.4, life: [0.6, 1.1], size: [0.6, 0.9], grow: 2.2, color0: '#dfe6f0', color1: '#8a93a3', alpha: 0.5, drag: 1.2 });
      }
      if (R.wreck && Math.random() < dt * 9) {
        this.fx.smoke.emit({ pos: R.wreck.position.clone().setY(0.8), count: 1, speed: [0.8, 1.5], dir: new THREE.Vector3(0.15, 1, 0.05), spread: 0.25, life: [1.6, 2.6], size: [0.8, 1.3], grow: 3, color0: '#3a3e47', color1: '#20232a', alpha: 0.55, drag: 0.6 });
        if (Math.random() < 0.3) this.fx.add.emit({ pos: R.wreck.position.clone().setY(0.6), count: 1, speed: [0.5, 1.2], dir: new THREE.Vector3(0, 1, 0), spread: 0.5, life: [0.3, 0.6], size: [0.25, 0.4], color0: '#ffb347', color1: '#e0562a', bright: 2, alpha: 0.9 });
      }
    });
    this.drawBullets(A, B, k);
  }

  drawBullets(A, B, k) {
    const nextById = new Map(B.b.map((b) => [b[6], b]));
    const list = [];
    for (const b of A.b) list.push([b[0] + b[2] * k, b[1] + b[3] * k, b[2], b[3], b[4], b[5]]);
    if (k > 0.01) { const ids = new Set(A.b.map((b) => b[6])); for (const b of B.b) if (!ids.has(b[6])) list.push([b[0] - b[2] * (1 - k), b[1] - b[3] * (1 - k), b[2], b[3], b[4], b[5]]); }
    void nextById;
    while (this.bulletPool.length < list.length) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false }));
      this.bulletGroup.add(m); this.bulletPool.push(m);
    }
    this.bulletPool.forEach((m, i) => {
      const b = list[i];
      if (!b) { m.visible = false; return; }
      m.visible = true;
      const p = toWorld(b[0], b[1], BULLET_Y);
      m.position.copy(p);
      const ang = Math.atan2(b[3], b[2]);
      m.rotation.set(0, -ang, 0);
      const kind = b[4], side = b[5];
      const c = new THREE.Color(SIDE_COLORS[side]);
      if (kind === 'rail') { m.scale.set(3.2, 0.14, 0.14); m.material.color.set('#e8fbff').lerp(c, 0.25).multiplyScalar(4); }
      else if (kind === 'shot') { m.scale.set(0.42, 0.16, 0.16); m.material.color.set('#ffe3b0').lerp(c, 0.35).multiplyScalar(3); }
      else { m.scale.set(0.95, 0.13, 0.13); m.material.color.set('#fff0c8').lerp(c, 0.45).multiplyScalar(3.2); }
    });
  }

  event(e) {
    const fx = this.fx;
    if (this.sound && this.playing) this.audio(e);
    if (e.k === 'fire') {
      const R = this.robots[e.r];
      if (!R) return;
      const mp = new THREE.Vector3(); R.model.muzzle.getWorldPosition(mp);
      const dir = new THREE.Vector3(Math.cos(rad(e.a)), 0, Math.sin(rad(e.a)));
      const big = e.w === 'rail' ? 1.8 : e.w === 'shot' ? 1.3 : 0.75;
      fx.flash(mp.clone().addScaledVector(dir, 0.25), e.w === 'rail' ? '#cff6ff' : '#ffd27a', big, 0.09, Math.random() * 6);
      fx.add.emit({ pos: mp, count: e.w === 'gun' ? 3 : 10, dir, spread: e.w === 'shot' ? 0.5 : 0.25, speed: [6, 14], life: [0.08, 0.2], size: [0.15, 0.3], color0: '#fff2c4', color1: '#ff9a3c', bright: 2.5, drag: 6 });
      if (e.w !== 'gun') fx.smoke.emit({ pos: mp, count: 4, dir, spread: 0.4, speed: [1, 3], life: [0.4, 0.8], size: [0.4, 0.7], grow: 2.4, color0: '#9aa3b2', color1: '#5d6472', alpha: 0.35, drag: 3 });
      fx.light(mp, e.w === 'rail' ? '#bdeeff' : '#ffb060', e.w === 'rail' ? 30 : 12, 0.08);
      R.recoil = e.w === 'rail' ? 1.6 : e.w === 'shot' ? 1.2 : 0.6;
      if (e.w === 'rail') fx.shake = Math.max(fx.shake, 0.25);
    } else if (e.k === 'hit') {
      const p = toWorld(e.x, e.y, BULLET_Y);
      const R = this.robots[e.r];
      if (e.shield) {
        fx.add.emit({ pos: p, count: 14, speed: [2, 6], life: [0.2, 0.45], size: [0.2, 0.35], color0: '#bff6ff', color1: '#3fb8ff', bright: 2.5, drag: 4 });
        fx.flash(p, '#7fe9ff', 1.2, 0.12);
      } else {
        const big = e.dmg >= 15;
        fx.flash(p, '#fff', big ? 2.4 : 1.0, big ? 0.14 : 0.08, Math.random() * 6);
        fx.add.emit({ pos: p, count: big ? 34 : 12, speed: [4, big ? 14 : 9], life: [0.25, 0.6], size: [0.12, 0.24], color0: '#fff6d8', color1: '#ff7a2a', bright: 3, drag: 2.2, grav: 14, up: 0.9 });
        fx.smoke.emit({ pos: p, count: big ? 6 : 2, speed: [0.5, 1.5], life: [0.5, 0.9], size: [0.5, 0.8], grow: 2, color0: '#8b92a0', color1: '#4b505b', alpha: 0.4, drag: 2 });
        fx.light(p, '#ffa050', big ? 22 : 8, 0.1);
        if (R) R.hitJolt = big ? 1 : 0.5;
        if (big) fx.shake = Math.max(fx.shake, 0.35);
      }
    } else if (e.k === 'spark') {
      const p = toWorld(e.x, e.y, BULLET_Y);
      fx.add.emit({ pos: p, count: 7, speed: [3, 8], life: [0.15, 0.4], size: [0.1, 0.2], color0: '#fff2c4', color1: '#ff9a3c', bright: 2.5, drag: 3, grav: 12 });
      fx.smoke.emit({ pos: p, count: 2, speed: [0.3, 1], life: [0.4, 0.7], size: [0.4, 0.6], grow: 1.8, color0: '#7e8696', color1: '#4b505b', alpha: 0.3, drag: 2 });
    } else if (e.k === 'fizzle') {
      fx.add.emit({ pos: toWorld(e.x, e.y, BULLET_Y), count: 3, speed: [0.5, 2], life: [0.15, 0.3], size: [0.12, 0.2], color0: '#ffd27a', color1: '#ff7a2a', bright: 1.5 });
    } else if (e.k === 'destroyed') {
      const p = toWorld(e.x, e.y);
      this.makeWreck(e.r, p, true);
    } else if (e.k === 'module:shield') {
      const R = this.robots[e.r];
      const p = R.holder.position.clone().setY(1);
      fx.ring(p, '#5fe3ff', 2.4, 0.4);
    } else if (e.k === 'module:boost') {
      const R = this.robots[e.r];
      fx.ring(R.holder.position.clone(), '#ffb35c', 2, 0.35);
    }
  }

  // sounds follow the action: panned by where it happens, quieter when fast-forwarding
  audio(e) {
    const pan = e.x != null ? ((e.x / 960) * 2 - 1) * 0.7 : 0;
    const v = this.speed > 1 ? 0.6 : 1;
    if (e.k === 'fire') sfx(e.w, { pan, vol: (e.w === 'gun' ? 0.45 : 0.7) * v, gap: e.w === 'gun' ? 0.06 : 0.02 });
    else if (e.k === 'hit') sfx(e.shield ? 'shield' : 'hit', { pan, vol: (e.shield ? 0.35 : e.dmg >= 15 ? 0.9 : 0.5) * v, rate: e.dmg >= 15 ? 0.8 : 1.1, gap: 0.07 });
    else if (e.k === 'destroyed') sfx('boom', { pan, vol: 1, gap: 0 });
    else if (e.k === 'module:shield') sfx('shield', { vol: 0.7 * v });
    else if (e.k === 'module:boost') sfx('boost', { vol: 0.6 * v });
  }

  makeWreck(i, p, explode) {
    const R = this.robots[i];
    if (R.wreck) return;
    const fx = this.fx;
    // burnt hull stays on the floor
    const wreck = new THREE.Group();
    const burnt = toon('#2a2c31'), burnt2 = toon('#3b3936');
    wreck.scale.setScalar(ROBOT_SCALE);
    solid(wreck, new THREE.BoxGeometry(1.5, 0.45, 1.25), burnt, 0, 0.3, 0, { th: 0.05 });
    solid(wreck, new THREE.BoxGeometry(0.8, 0.25, 0.7), burnt2, -0.2, 0.62, 0.1, { th: 0.04, rz: 0.2 });
    wreck.position.set(p.x, 0, p.z); wreck.rotation.y = R.model.root.rotation.y + 0.3; wreck.rotation.z = 0.08;
    this.scene.add(wreck);
    R.wreck = wreck;
    R.holder.visible = false;
    if (!explode) { fx.scorch(p, 2.4); return; }
    const c = p.clone().setY(0.9);
    fx.flash(c, '#fff', 5, 0.16);
    fx.light(c, '#ffb060', 80, 0.6);
    fx.shake = 1.0;
    fx.fireball(c, 2.0, 0.7);
    for (let j = 0; j < 6; j++) {
      const off = new THREE.Vector3((Math.random() - 0.5) * 2.2, Math.random() * 1.2, (Math.random() - 0.5) * 2.2);
      fx.fireball(c.clone().add(off), 0.9 + Math.random() * 0.8, 0.5 + Math.random() * 0.4, 0.03 + Math.random() * 0.12, off.clone().multiplyScalar(1.5).setY(1.5));
    }
    fx.ring(p, '#ffcf8a', 7, 0.55);
    fx.add.emit({ pos: c, count: 120, speed: [6, 20], life: [0.4, 1.2], size: [0.14, 0.3], color0: '#fff6d8', color1: '#ff6a2a', bright: 3, drag: 1.6, grav: 16, up: 1.2 });
    fx.smoke.emit({ pos: c, count: 40, speed: [1, 5], life: [1.4, 2.8], size: [1.1, 1.8], grow: 2.2, color0: '#4a4d55', color1: '#1e2026', alpha: 0.65, drag: 1.4, jitter: 1.5, up: 0.8 });
    fx.scorch(p, 3);
    // the turret flies off, panels scatter
    const tur = R.model.turret.clone(true); tur.scale.setScalar(ROBOT_SCALE);
    const tw = new THREE.Vector3(); R.model.turret.getWorldPosition(tw);
    tur.position.copy(tw); tur.rotation.y = R.model.root.rotation.y + R.model.turret.rotation.y;
    fx.debris(tur, new THREE.Vector3((Math.random() - 0.5) * 4, 11, (Math.random() - 0.5) * 4), new THREE.Vector3(Math.random() * 8 - 4, 0, Math.random() * 8 - 4));
    const mainMat = toon(R.model.colors.main), subMat = toon(R.model.colors.sub);
    for (let j = 0; j < 9; j++) {
      const s = (0.18 + Math.random() * 0.3) * ROBOT_SCALE;
      const chunk = new THREE.Group();
      solid(chunk, new THREE.BoxGeometry(s * 1.6, s * 0.5, s), j % 3 ? mainMat : subMat, 0, 0, 0, { th: 0.03 });
      chunk.position.copy(c);
      const a = Math.random() * Math.PI * 2, v = 2.5 + Math.random() * 4.5;
      fx.debris(chunk, new THREE.Vector3(Math.cos(a) * v, 6 + Math.random() * 7, Math.sin(a) * v), new THREE.Vector3(Math.random() * 14 - 7, 0, Math.random() * 14 - 7));
    }
  }

  // screen position (css px) above a robot, for name tags
  screenPos(i) {
    const R = this.robots[i];
    if (!R) return null;
    const p = (R.wreck ? R.wreck.position.clone() : R.holder.position.clone()).setY(R.model.height * ROBOT_SCALE + 0.8);
    p.project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.el.clientWidth, y: (-p.y * 0.5 + 0.5) * this.el.clientHeight, visible: p.z < 1 };
  }

  resetCamera() { this.camera.position.copy(this.home.pos); this.controls?.target.copy(this.home.look); this.camera.lookAt(this.home.look); }

  dispose() {
    this.running = false; cancelAnimationFrame(this.raf); this.ro.disconnect();
    this.controls?.dispose(); this.renderer.dispose(); this.canvas.remove();
  }
}

let floorTex = null;
function floorTexture() {
  if (floorTex) return floorTex;
  const W = 1920, H = 1080, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#1d2534'; g.fillRect(0, 0, W, H);
  const cell = W / 30; // 2 world units per panel
  for (let y = 0; y < H / cell; y++) for (let x = 0; x < 30; x++) {
    const v = ((x * 7 + y * 13) % 5) * 2;
    g.fillStyle = `rgb(${29 + v},${37 + v},${52 + v})`;
    g.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4);
  }
  g.strokeStyle = '#2c374b'; g.lineWidth = 2;
  for (let x = 0; x <= 30; x++) { g.beginPath(); g.moveTo(x * cell, 0); g.lineTo(x * cell, H); g.stroke(); }
  for (let y = 0; y <= H / cell; y++) { g.beginPath(); g.moveTo(0, y * cell); g.lineTo(W, y * cell); g.stroke(); }
  // center marks
  g.strokeStyle = 'rgba(63,224,181,0.22)'; g.lineWidth = 4;
  g.beginPath(); g.arc(W / 2, H / 2, cell * 2.2, 0, Math.PI * 2); g.stroke();
  g.setLineDash([18, 14]); g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke(); g.setLineDash([]);
  // corner brackets
  g.strokeStyle = 'rgba(224,168,58,0.5)'; g.lineWidth = 6;
  for (const [x, y, sx, sy] of [[16, 16, 1, 1], [W - 16, 16, -1, 1], [16, H - 16, 1, -1], [W - 16, H - 16, -1, -1]]) {
    g.beginPath(); g.moveTo(x, y + sy * 70); g.lineTo(x, y); g.lineTo(x + sx * 70, y); g.stroke();
  }
  floorTex = new THREE.CanvasTexture(c);
  floorTex.colorSpace = THREE.SRGBColorSpace;
  floorTex.anisotropy = 4;
  return floorTex;
}

export { PARTS };
