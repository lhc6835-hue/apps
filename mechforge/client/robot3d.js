// Builds a robot model from its parts. Each slot changes the silhouette, so a
// player can read a robot's build at a glance. Facing +x, radius about 1.
import * as THREE from 'three';
import { toon, glowMat, solid, prism, regular, shade } from './gfx.js';

export const DEFAULT_COLORS = { main: '#3fc7a2', sub: '#24303f', glow: '#b6fff0' };

const BASE_TOP = { wheels: 0.5, treads: 0.56, legs: 0.82, hover: 0.62 };

export function buildRobot(parts, colors = DEFAULT_COLORS) {
  const C = { ...DEFAULT_COLORS, ...colors };
  const main = toon(C.main), mainDark = toon(shade(C.main, 0.72)), sub = toon(C.sub), metal = toon('#59606b'), dark = toon('#1b1f27');
  const glow = glowMat(C.glow, 2.2);

  const root = new THREE.Group();
  const body = new THREE.Group(); // bobs and tilts
  root.add(body);
  const anim = { wheels: [], treads: [], legs: [], hover: null, flames: [], heatParts: [], lights: [] };

  // ---- mobility -------------------------------------------------------
  const mob = parts.mobility;
  if (mob === 'wheels') {
    const tire = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14);
    const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.26, 8);
    for (const [x, z] of [[0.58, 0.74], [-0.58, 0.74], [0.58, -0.74], [-0.58, -0.74]]) {
      const w = new THREE.Group(); w.position.set(x, 0.34, z);
      solid(w, tire, dark, 0, 0, 0, { rx: Math.PI / 2 });
      solid(w, hub, sub, 0, 0, z > 0 ? 0.02 : -0.02, { rx: Math.PI / 2, outline: false });
      const spoke = solid(w, new THREE.BoxGeometry(0.42, 0.06, 0.27), metal, 0, 0, 0, { outline: false });
      spoke.userData.spoke = true;
      body.add(w); anim.wheels.push(w);
    }
    solid(body, new THREE.BoxGeometry(1.5, 0.16, 1.18), sub, 0, 0.42, 0);
  } else if (mob === 'treads') {
    for (const z of [0.7, -0.7]) {
      const t = new THREE.Group(); t.position.set(0, 0, z);
      solid(t, new THREE.BoxGeometry(1.5, 0.46, 0.44), dark, 0, 0.3, 0);
      solid(t, new THREE.CylinderGeometry(0.23, 0.23, 0.44, 12), dark, 0.75, 0.3, 0, { rx: Math.PI / 2 });
      solid(t, new THREE.CylinderGeometry(0.23, 0.23, 0.44, 12), dark, -0.75, 0.3, 0, { rx: Math.PI / 2 });
      for (const x of [-0.5, 0, 0.5]) solid(t, new THREE.CylinderGeometry(0.15, 0.15, 0.46, 8), metal, x, 0.3, 0, { rx: Math.PI / 2, outline: false });
      const ridges = new THREE.Group();
      for (let i = 0; i < 9; i++) solid(ridges, new THREE.BoxGeometry(0.07, 0.05, 0.46), sub, -0.8 + i * 0.2, 0.55, 0, { outline: false, shadow: false });
      t.add(ridges); anim.treads.push(ridges);
      solid(t, new THREE.BoxGeometry(1.7, 0.08, 0.5), mainDark, 0, 0.6, 0, { th: 0.03 });
      body.add(t);
    }
    solid(body, new THREE.BoxGeometry(1.2, 0.2, 1.0), sub, 0, 0.48, 0);
  } else if (mob === 'legs') {
    const upper = new THREE.BoxGeometry(0.16, 0.5, 0.16), lower = new THREE.BoxGeometry(0.13, 0.55, 0.13), foot = new THREE.BoxGeometry(0.34, 0.08, 0.24);
    const sp = parts.chassis === 'heavy' ? 1.22 : parts.chassis === 'light' ? 0.95 : 1.08;
    for (const [x, z, ph] of [[0.48 * sp, 0.55 * sp, 0], [-0.48 * sp, -0.55 * sp, 0], [0.48 * sp, -0.55 * sp, Math.PI], [-0.48 * sp, 0.55 * sp, Math.PI]]) {
      const hip = new THREE.Group(); hip.position.set(x, 0.78, z);
      const out = Math.sign(z);
      solid(hip, new THREE.SphereGeometry(0.13, 10, 8), metal, 0, 0, 0);
      const thigh = new THREE.Group(); hip.add(thigh);
      thigh.rotation.x = out * 0.55;
      solid(thigh, upper, main, 0, -0.25, 0);
      const knee = new THREE.Group(); knee.position.y = -0.5; thigh.add(knee);
      knee.rotation.x = -out * 0.95;
      solid(knee, lower, sub, 0, -0.27, 0);
      solid(knee, foot, dark, 0.06, -0.55, 0);
      body.add(hip); anim.legs.push({ hip, thigh, knee, ph, out });
    }
    solid(body, new THREE.BoxGeometry(1.1, 0.18, 1.0), sub, 0, 0.78, 0);
  } else { // hover
    const skirt = solid(body, new THREE.CylinderGeometry(0.92, 1.02, 0.22, 16), sub, 0, 0.5, 0);
    skirt.userData.skirt = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.06, 6, 32), glow);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.42;
    body.add(ring); anim.hover = ring;
    for (const a of [0.8, 2.35, 3.93, 5.5]) solid(body, new THREE.BoxGeometry(0.3, 0.16, 0.22), dark, Math.cos(a) * 0.86, 0.44, Math.sin(a) * 0.86, { ry: -a });
  }

  // ---- chassis (hull) --------------------------------------------------
  const top = BASE_TOP[mob];
  const ch = parts.chassis;
  let hullH;
  if (ch === 'light') {
    hullH = 0.32;
    solid(body, prism([[0.98, 0], [0.38, 0.58], [-0.72, 0.52], [-0.86, 0], [-0.72, -0.52], [0.38, -0.58]], hullH, 0.05), main, 0, top, 0);
    solid(body, prism([[0.6, 0], [0.2, 0.18], [-0.5, 0.18], [-0.5, -0.18], [0.2, -0.18]], 0.06, 0), sub, 0, top + hullH, 0, { outline: false });
  } else if (ch === 'heavy') {
    hullH = 0.52;
    solid(body, prism([[0.95, 0.42], [0.68, 0.82], [-0.8, 0.82], [-0.98, 0.58], [-0.98, -0.58], [-0.8, -0.82], [0.68, -0.82], [0.95, -0.42]], hullH, 0.06), main, 0, top, 0);
    for (const z of [0.88, -0.88]) solid(body, new THREE.BoxGeometry(1.3, 0.36, 0.12), mainDark, -0.05, top + 0.2, z);
    solid(body, new THREE.BoxGeometry(0.16, 0.24, 1.2), sub, 0.92, top + 0.2, 0);
  } else {
    hullH = 0.42;
    solid(body, prism([[0.85, 0.36], [0.58, 0.68], [-0.7, 0.68], [-0.88, 0.48], [-0.88, -0.48], [-0.7, -0.68], [0.58, -0.68], [0.85, -0.36]], hullH, 0.05), main, 0, top, 0);
    solid(body, new THREE.BoxGeometry(1.1, 0.05, 0.16), sub, -0.1, top + hullH + 0.005, 0.42, { outline: false });
    solid(body, new THREE.BoxGeometry(1.1, 0.05, 0.16), sub, -0.1, top + hullH + 0.005, -0.42, { outline: false });
  }
  const hullTop = top + hullH;
  // headlights
  for (const z of [0.28, -0.28]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.16), glow);
    l.position.set(ch === 'light' ? 0.62 : ch === 'heavy' ? 1.0 : 0.88, top + hullH * 0.55, ch === 'light' ? z * 1.2 : z);
    if (ch === 'light') l.rotation.y = -Math.sign(z) * 0.75;
    body.add(l);
  }

  // ---- cpu: antennas / heat sink on the back ---------------------------
  const cpu = parts.cpu;
  if (cpu === 'quad') {
    for (let i = 0; i < 4; i++) solid(body, new THREE.BoxGeometry(0.05, 0.22, 0.42), metal, -0.52 - i * 0.09, hullTop + 0.11, 0, { th: 0.025 });
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), glow); core.position.set(-0.65, hullTop + 0.27, 0); body.add(core);
    anim.lights.push(core);
  } else {
    const n = cpu === 'fast' ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const z = n === 1 ? -0.45 : (i ? -0.45 : 0.45);
      solid(body, new THREE.CylinderGeometry(0.025, 0.035, 0.7, 5), metal, -0.6, hullTop + 0.35, z, { th: 0.02 });
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), glow); tip.position.set(-0.6, hullTop + 0.72, z); body.add(tip);
      anim.lights.push(tip);
    }
  }

  // ---- module ------------------------------------------------------------
  if (parts.module === 'shield') {
    solid(body, new THREE.CylinderGeometry(0.2, 0.26, 0.12, 10), sub, -0.25, hullTop + 0.06, 0.48);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glowMat('#7fe9ff', 1.6));
    dome.position.set(-0.25, hullTop + 0.12, 0.48); body.add(dome); anim.lights.push(dome);
  } else if (parts.module === 'boost') {
    for (const z of [0.3, -0.3]) {
      solid(body, new THREE.CylinderGeometry(0.14, 0.18, 0.36, 10), metal, -0.95, top + hullH * 0.5, z, { rz: Math.PI / 2 });
      const inner = new THREE.Mesh(new THREE.CircleGeometry(0.11, 10), glowMat('#ffb35c', 1.4));
      inner.position.set(-1.14, top + hullH * 0.5, z); inner.rotation.y = -Math.PI / 2; body.add(inner);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.9, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb35c').multiplyScalar(3), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      flame.rotation.z = Math.PI / 2; flame.position.set(-1.6, top + hullH * 0.5, z); flame.visible = false;
      body.add(flame); anim.flames.push(flame);
    }
  }

  // ---- turret -------------------------------------------------------------
  const turret = new THREE.Group();
  turret.position.set(ch === 'heavy' ? 0.02 : 0.08, hullTop, 0);
  body.add(turret);
  const tr = ch === 'heavy' ? 0.5 : ch === 'light' ? 0.38 : 0.44;
  solid(turret, new THREE.CylinderGeometry(tr * 0.7, tr * 0.8, 0.1, 12), dark, 0, 0.05, 0, { outline: false });
  solid(turret, prism(regular(6, tr, Math.PI / 6).map(([x, z]) => [x * 1.1, z]), 0.3, 0.04), mainDark, 0, 0.08, 0);
  const tTop = 0.38;
  let muzzleX = 1;
  const weapon = parts.weapon;
  const barrelMat = toon('#3a404b', { unique: true });
  anim.heatParts.push(barrelMat);
  if (weapon === 'rail') {
    for (const z of [0.09, -0.09]) solid(turret, new THREE.BoxGeometry(1.5, 0.09, 0.07), barrelMat, 0.95, 0.24, z, { th: 0.03 });
    const core = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.04, 0.08), glowMat(C.glow, 2.6)); core.position.set(0.95, 0.24, 0); turret.add(core);
    for (const x of [0.45, 0.85, 1.25]) solid(turret, new THREE.BoxGeometry(0.08, 0.2, 0.3), sub, x, 0.24, 0, { th: 0.03 });
    muzzleX = 1.75;
  } else if (weapon === 'shot') {
    solid(turret, new THREE.BoxGeometry(0.62, 0.26, 0.42), barrelMat, 0.62, 0.22, 0);
    for (const z of [-0.12, 0, 0.12]) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 8), toon('#0b0e14'));
      hole.rotation.z = Math.PI / 2; hole.position.set(0.94, 0.22, z); turret.add(hole);
    }
    solid(turret, new THREE.BoxGeometry(0.2, 0.06, 0.46), sub, 0.42, 0.37, 0, { outline: false });
    muzzleX = 1.0;
  } else {
    for (const z of [0.11, -0.11]) {
      solid(turret, new THREE.CylinderGeometry(0.055, 0.055, 0.8, 8), barrelMat, 0.72, 0.22, z, { rz: Math.PI / 2, th: 0.03 });
      solid(turret, new THREE.CylinderGeometry(0.08, 0.08, 0.12, 8), dark, 1.08, 0.22, z, { rz: Math.PI / 2, th: 0.03 });
    }
    solid(turret, new THREE.BoxGeometry(0.3, 0.16, 0.36), sub, 0.38, 0.22, 0);
    muzzleX = 1.16;
  }
  const muzzle = new THREE.Object3D(); muzzle.position.set(muzzleX, 0.22, 0); turret.add(muzzle);

  // ---- sensor on the turret ----------------------------------------------
  const sensor = parts.sensor;
  if (sensor === 'wide') {
    const visor = new THREE.Mesh(new THREE.TorusGeometry(tr * 0.92, 0.05, 6, 24, Math.PI * 1.1), glowMat(C.glow, 2));
    visor.rotation.x = Math.PI / 2; visor.rotation.z = -Math.PI * 0.55; visor.position.y = tTop - 0.02;
    turret.add(visor); anim.lights.push(visor);
    solid(turret, new THREE.BoxGeometry(0.3, 0.08, 0.5), sub, -0.05, tTop + 0.02, 0, { outline: false });
  } else if (sensor === 'scope') {
    solid(turret, new THREE.CylinderGeometry(0.09, 0.09, 0.8, 10), sub, 0.2, tTop + 0.1, -0.26, { rz: Math.PI / 2 });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.075, 12), glowMat(C.glow, 3)); lens.position.set(0.61, tTop + 0.1, -0.26); lens.rotation.y = Math.PI / 2;
    turret.add(lens); anim.lights.push(lens);
  } else {
    solid(turret, new THREE.BoxGeometry(0.26, 0.2, 0.26), sub, 0.05, tTop + 0.08, 0);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.075, 12), glowMat(C.glow, 3)); lens.position.set(0.185, tTop + 0.08, 0); lens.rotation.y = Math.PI / 2;
    turret.add(lens); anim.lights.push(lens);
  }

  // shield bubble (shown while the module is active)
  const bubble = makeShieldBubble();
  bubble.position.y = hullTop * 0.6;
  bubble.visible = false;
  root.add(bubble);

  let dist = 0, t = 0;
  const robot = {
    root, body, turret, muzzle, bubble, colors: C, parts, hullTop,
    height: hullTop + 0.6,
    // speed: world units moved this frame (signed), yawRate for leg shuffle
    animate(dt, { speed = 0, heat = 0, boost = false, shield = false, over = false } = {}) {
      t += dt; dist += speed;
      for (const w of anim.wheels) w.children.forEach((c) => { if (c.userData.spoke) c.rotation.x = -dist / 0.34; });
      for (const r of anim.treads) r.position.x = (((dist % 0.2) + 0.2) % 0.2) - 0.1;
      for (const L of anim.legs) {
        const p = dist * 3.2 + L.ph;
        L.hip.rotation.z = Math.sin(p) * 0.45 * Math.min(1, Math.abs(speed) * 12 + 0.05);
        L.thigh.rotation.x = L.out * (0.55 + Math.max(0, Math.cos(p)) * 0.25 * Math.min(1, Math.abs(speed) * 12));
      }
      if (anim.legs.length) body.position.y = Math.abs(Math.sin(dist * 3.2)) * 0.05;
      if (anim.hover) { body.position.y = Math.sin(t * 2.4) * 0.06 + 0.04; anim.hover.material.color.setScalar(1); }
      const hk = Math.min(1, heat / 100);
      for (const m of anim.heatParts) {
        m.emissive.setRGB(1.0 * hk * hk, 0.25 * hk * hk, 0.05 * hk);
        m.emissiveIntensity = over ? 1.6 + Math.sin(t * 20) * 0.4 : 1.3;
      }
      for (const f of anim.flames) { f.visible = boost; if (boost) f.scale.set(1, 0.8 + Math.random() * 0.5, 1); }
      bubble.visible = shield;
      if (shield) bubble.material.uniforms.uTime.value = t;
    },
  };
  return robot;
}

function makeShieldBubble() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#5fe3ff') } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = pow(1. - abs(dot(vN, vV)), 2.2);
        vec2 h = vec2(atan(vP.z, vP.x) * 4.0, vP.y * 7.0);
        float hex = step(0.92, max(abs(fract(h.x) - .5), abs(fract(h.y + uTime*.5) - .5)) * 2.);
        float a = f * 1.3 + hex * 0.25 + 0.06;
        gl_FragColor = vec4(uColor * a * 1.6, a); }`,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(1.45, 28, 18), mat);
}

// Small stage that renders a single robot (thumbnails, detail page, garage).
export class RobotStage {
  constructor(canvas, { autoRotate = true, transparent = false } = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: transparent, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.camera.position.set(4.6, 3.6, 4.6);
    this.camera.lookAt(0, 0.7, 0);
    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x1a2030, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(-3, 6, 4); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fe9ff, 1.2); rim.position.set(3, 2, -4); this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.1, 48), new THREE.MeshToonMaterial({ color: 0x1c2433 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.scene.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.07, 2.11, 64), glowMat('#3fe0b5', 0.55));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.005; this.scene.add(ring);
    if (!transparent) this.scene.background = new THREE.Color(0x141a26);
    this.autoRotate = autoRotate; this.yaw = 0.35; this.robot = null; this.running = false;
  }
  setRobot(parts, colors) {
    if (this.robot) this.scene.remove(this.robot.root);
    this.robot = buildRobot(parts, colors);
    this.robot.root.rotation.y = this.yaw;
    this.scene.add(this.robot.root);
    this.render(0);
  }
  resize(w, h) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  render(dt) {
    if (this.robot) {
      if (this.autoRotate) this.yaw += dt * 0.5;
      this.robot.root.rotation.y = this.yaw;
      this.robot.animate(dt, {});
    }
    this.renderer.render(this.scene, this.camera);
  }
  start() {
    if (this.running) return; this.running = true;
    let last = performance.now();
    const loop = (now) => { if (!this.running) return; this.render(Math.max(0, Math.min(0.05, (now - last) / 1000))); last = now; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  stop() { this.running = false; }
  dispose() { this.stop(); this.renderer.dispose(); }
}

// One offscreen renderer makes every gallery thumbnail.
let thumbStage = null;
const thumbCache = new Map();
export function robotThumbnail(parts, colors, size = 320) {
  const key = JSON.stringify([parts, colors, size]);
  if (thumbCache.has(key)) return thumbCache.get(key);
  if (!thumbStage) {
    const c = document.createElement('canvas');
    thumbStage = new RobotStage(c, { autoRotate: false, transparent: true });
  }
  thumbStage.resize(size, size);
  thumbStage.yaw = 0.35;
  thumbStage.setRobot(parts, colors);
  const url = thumbStage.renderer.domElement.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}
