// Builds a robot model from its parts. Each slot changes the silhouette, so a
// player can read a robot's build at a glance. Facing +x, radius about 1.
import * as THREE from 'three';
import { toon, glowMat, solid, prism, regular, shade } from './gfx.js';
import { PARTS, GRADES } from '../shared/parts.js';
import { skinMaterial, bakeSkin, addHead, addBack, emitTrail, TRAIL_STEP, tickLooks } from './look3d.js';
import { Particles } from './fx3d.js';

export const DEFAULT_COLORS = { main: '#3fc7a2', sub: '#24303f', glow: '#b6fff0' };

const BASE_TOP = { wheels: 0.5, treads: 0.56, legs: 0.82, hover: 0.62, thruster: 0.66 };
const kind = (slot, id) => PARTS[slot]?.[id]?.kind || id;
const grade = (slot, id) => PARTS[slot]?.[id]?.grade || 0;

export function buildRobot(parts, colors = DEFAULT_COLORS) {
  const C = { ...DEFAULT_COLORS, ...colors };
  const main = skinMaterial(C.main, C.skin, C) || toon(C.main), mainDark = skinMaterial(C.main, C.skin, C, true) || toon(shade(C.main, 0.72)), sub = toon(C.sub), metal = toon('#59606b'), dark = toon('#1b1f27');
  const glow = glowMat(C.glow, 2.2);

  const root = new THREE.Group();
  const body = new THREE.Group(); // bobs and tilts
  root.add(body);
  const anim = { wheels: [], treads: [], legs: [], hover: null, flames: [], heatParts: [], lights: [], spin: [], jets: [], pilot: null, charge: [] };
  const K = { mob: kind('mobility', parts.mobility), ch: kind('chassis', parts.chassis), cpu: kind('cpu', parts.cpu), mod: kind('module', parts.module), wpn: kind('weapon', parts.weapon), sen: kind('sensor', parts.sensor) };
  // a small glowing gem in the part's grade colour marks shop parts
  const gem = (parent, g, x, y, z, size = 0.07) => {
    if (!g) return;
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), glowMat(GRADES[g].color, 2.2));
    m.position.set(x, y, z); parent.add(m); anim.lights.push(m);
  };

  // ---- mobility -------------------------------------------------------
  const mob = K.mob;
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
    const sp = K.ch === 'heavy' || K.ch === 'titan' ? 1.22 : K.ch === 'light' ? 0.95 : 1.08;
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
  } else if (mob === 'thruster') {
    solid(body, new THREE.BoxGeometry(1.3, 0.2, 1.05), sub, 0, 0.6, 0);
    const jetMat = glowMat('#7fd8ff', 2.4);
    for (const [x, z] of [[0.52, 0.62], [-0.52, 0.62], [0.52, -0.62], [-0.52, -0.62]]) {
      const pod = new THREE.Group(); pod.position.set(x, 0.42, z);
      solid(pod, new THREE.CylinderGeometry(0.2, 0.15, 0.36, 10), metal, 0, 0, 0);
      solid(pod, new THREE.CylinderGeometry(0.22, 0.22, 0.08, 10), dark, 0, 0.16, 0, { outline: false });
      const nozzle = new THREE.Mesh(new THREE.CircleGeometry(0.12, 10), jetMat); nozzle.rotation.x = Math.PI / 2; nozzle.position.y = -0.185; pod.add(nozzle);
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#7fd8ff').multiplyScalar(2.6), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      jet.position.y = -0.46; pod.add(jet); anim.jets.push(jet);
      body.add(pod);
    }
    anim.hover = 'thruster';
  } else { // hover
    const skirt = solid(body, new THREE.CylinderGeometry(0.92, 1.02, 0.22, 16), sub, 0, 0.5, 0);
    skirt.userData.skirt = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.06, 6, 32), glow);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.42;
    body.add(ring); anim.hover = ring;
    for (const a of [0.8, 2.35, 3.93, 5.5]) solid(body, new THREE.BoxGeometry(0.3, 0.16, 0.22), dark, Math.cos(a) * 0.86, 0.44, Math.sin(a) * 0.86, { ry: -a });
  }

  // ---- chassis (hull) --------------------------------------------------
  const top = BASE_TOP[mob] ?? 0.6;
  const ch = K.ch === 'titan' ? 'heavy' : K.ch === 'reactive' || K.ch === 'nano' ? 'std' : K.ch;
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
  if (K.ch === 'titan') {
    for (const z of [1.0, -1.0]) solid(body, new THREE.BoxGeometry(1.5, 0.46, 0.14), mainDark, -0.05, top + 0.26, z, { th: 0.03 });
    for (const z of [0.6, -0.6]) solid(body, new THREE.BoxGeometry(0.7, 0.1, 0.22), sub, -0.45, top + hullH + 0.05, z, { th: 0.025 });
    const vent = glowMat('#ff8a4c', 1.4);
    for (const z of [0.6, -0.6]) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 0.12), vent); v.position.set(-0.45, top + hullH + 0.105, z); body.add(v); }
  } else if (K.ch === 'reactive') {
    for (const z of [0.72, -0.72]) for (const x of [0.4, 0, -0.4]) solid(body, new THREE.BoxGeometry(0.34, 0.24, 0.1), mainDark, x, top + 0.22, z, { th: 0.025 });
  } else if (K.ch === 'nano') {
    const seam = glowMat('#7dffb0', 2);
    for (const z of [0.69, -0.69]) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.02), seam); m.position.set(-0.05, top + 0.22, z); body.add(m); anim.lights.push(m); }
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 1.0), seam); m.position.set(0.86, top + 0.22, 0); body.add(m);
  }
  if (K.ch === 'light' && grade('chassis', parts.chassis)) for (const z of [0.4, -0.4]) solid(body, new THREE.BoxGeometry(0.5, 0.04, 0.05), glowMat(C.glow, 1.4), -0.2, top + hullH + 0.01, z, { outline: false });
  const hullTop = top + hullH;
  gem(body, grade('chassis', parts.chassis), -0.82, hullTop - 0.06, 0);
  // headlights
  for (const z of [0.28, -0.28]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.16), glow);
    l.position.set(ch === 'light' ? 0.62 : ch === 'heavy' ? 1.0 : 0.88, top + hullH * 0.55, ch === 'light' ? z * 1.2 : z);
    if (ch === 'light') l.rotation.y = -Math.sign(z) * 0.75;
    body.add(l);
  }

  // ---- cpu: antennas / heat sink on the back ---------------------------
  const cpu = K.cpu;
  if (cpu === 'neural') {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glowMat('#c08bff', 1.7));
    solid(body, new THREE.CylinderGeometry(0.24, 0.26, 0.08, 12), sub, -0.58, hullTop + 0.04, 0, { outline: false });
    dome.position.set(-0.58, hullTop + 0.08, 0); body.add(dome); anim.lights.push(dome);
    if (grade('cpu', parts.cpu) >= 4) {
      const orbit = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.018, 6, 28), glowMat('#ffd27a', 2.4));
      orbit.position.set(-0.58, hullTop + 0.2, 0); orbit.rotation.x = 1.1; body.add(orbit); anim.spin.push([orbit, 'z', 2.2]);
    }
  } else if (cpu === 'quad') {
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
  gem(body, grade('cpu', parts.cpu), -0.75, hullTop + 0.02, -0.22, 0.05);
  const mod = K.mod;
  if (mod === 'repair') {
    solid(body, new THREE.BoxGeometry(0.34, 0.16, 0.3), sub, -0.25, hullTop + 0.08, 0.46);
    const drone = new THREE.Group(); drone.position.set(-0.25, hullTop + 0.32, 0.46);
    solid(drone, new THREE.BoxGeometry(0.18, 0.07, 0.18), main, 0, 0, 0, { th: 0.02 });
    const cross = glowMat('#7dffb0', 2.2);
    for (const r of [0, Math.PI / 2]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.035), cross); c.position.y = 0.04; c.rotation.y = r; drone.add(c); }
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.01, 0.03), toon('#8a919c')); rotor.position.y = 0.07; drone.add(rotor); anim.spin.push([rotor, 'y', 24]);
    body.add(drone); anim.drone = drone;
  } else if (mod === 'overclock') {
    for (let i = 0; i < 3; i++) solid(body, new THREE.BoxGeometry(0.04, 0.18, 0.3), metal, -0.15 - i * 0.08, hullTop + 0.09, 0.46, { th: 0.02 });
    const hot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.32), glowMat('#ff8a4c', 1.8)); hot.position.set(-0.23, hullTop + 0.02, 0.46); body.add(hot); anim.lights.push(hot);
  } else if (mod === 'mine') {
    solid(body, new THREE.BoxGeometry(0.3, 0.2, 0.5), sub, -0.82, top + hullH * 0.6, 0);
    for (const z of [-0.13, 0.13]) {
      solid(body, new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10), dark, -0.82, hullTop + 0.04, z, { outline: false });
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), glowMat('#ff5f6d', 2.5)); l.position.set(-0.82, hullTop + 0.08, z); body.add(l); anim.lights.push(l);
    }
  } else if (mod === 'teleport') {
    const coil = new THREE.Group(); coil.position.set(-0.3, hullTop + 0.18, 0.44);
    solid(coil, new THREE.CylinderGeometry(0.05, 0.05, 0.36, 8), metal, 0, 0, 0);
    for (const y of [-0.1, 0, 0.1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 18), glowMat('#b07cff', 2.2)); r.rotation.x = Math.PI / 2; r.position.y = y; coil.add(r); anim.lights.push(r); }
    body.add(coil); anim.spin.push([coil, 'y', 3]);
  } else if (mod === 'cloak') {
    solid(body, new THREE.CylinderGeometry(0.05, 0.07, 0.26, 8), metal, -0.3, hullTop + 0.13, 0.44);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3), glowMat('#9fb6ff', 1.3));
    dish.position.set(-0.3, hullTop + 0.22, 0.44); dish.material.side = THREE.DoubleSide; body.add(dish); anim.lights.push(dish);
  } else if (mod === 'emp') {
    solid(body, new THREE.CylinderGeometry(0.13, 0.17, 0.1, 10), sub, -0.3, hullTop + 0.05, 0.44);
    for (let i = 0; i < 3; i++) solid(body, new THREE.CylinderGeometry(0.09 - i * 0.015, 0.09 - i * 0.015, 0.04, 10), metal, -0.3, hullTop + 0.14 + i * 0.07, 0.44, { outline: false });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), glowMat('#8fd3ff', 3)); orb.position.set(-0.3, hullTop + 0.38, 0.44); body.add(orb); anim.lights.push(orb); anim.orb = orb;
  }
  gem(body, grade('module', parts.module), -0.42, hullTop + 0.02, 0.62, 0.05);
  if (mod === 'shield') {
    solid(body, new THREE.CylinderGeometry(0.2, 0.26, 0.12, 10), sub, -0.25, hullTop + 0.06, 0.48);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glowMat('#7fe9ff', 1.6));
    dome.position.set(-0.25, hullTop + 0.12, 0.48); body.add(dome); anim.lights.push(dome);
  } else if (mod === 'boost') {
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
  const weapon = K.wpn, wg = grade('weapon', parts.weapon);
  const barrelMat = toon('#3a404b', { unique: true });
  anim.heatParts.push(barrelMat);
  if (weapon === 'flame') {
    solid(turret, new THREE.CylinderGeometry(0.15, 0.15, 0.5, 12), toon('#b5452f'), -0.05, 0.24, 0.24, { rz: Math.PI / 2 });
    solid(turret, new THREE.CylinderGeometry(0.16, 0.16, 0.05, 12), dark, -0.05, 0.24, 0.24, { rz: Math.PI / 2, outline: false });
    solid(turret, new THREE.CylinderGeometry(0.075, 0.1, 0.7, 10), barrelMat, 0.66, 0.22, 0, { rz: Math.PI / 2, th: 0.03 });
    solid(turret, new THREE.CylinderGeometry(0.14, 0.1, 0.2, 10), dark, 1.05, 0.22, 0, { rz: Math.PI / 2, th: 0.03 });
    const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), glowMat('#6fb8ff', 3)); pilot.position.set(1.17, 0.14, 0); turret.add(pilot); anim.pilot = pilot;
    if (wg >= 4) for (const x of [0.5, 0.75]) solid(turret, new THREE.TorusGeometry(0.1, 0.025, 6, 14), toon('#d6a640'), x, 0.22, 0, { ry: Math.PI / 2, outline: false });
    muzzleX = 1.18;
  } else if (weapon === 'laser') {
    solid(turret, new THREE.CylinderGeometry(0.1, 0.12, 1.1, 12), barrelMat, 0.78, 0.24, 0, { rz: Math.PI / 2, th: 0.03 });
    for (const x of [0.45, 0.72, 0.99]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 6, 16), glowMat(wg >= 4 ? '#ff8bf0' : '#ff5f6d', 1.6)); r.rotation.y = Math.PI / 2; r.position.set(x, 0.24, 0); turret.add(r); anim.charge.push(r); }
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), glowMat(wg >= 4 ? '#ffc8f6' : '#ffb0b6', 3)); lens.position.set(1.35, 0.24, 0); turret.add(lens); anim.charge.push(lens);
    solid(turret, new THREE.BoxGeometry(0.32, 0.18, 0.34), sub, 0.3, 0.24, 0);
    muzzleX = 1.4;
  } else if (weapon === 'missile') {
    const cols = wg >= 4 ? 3 : 2;
    // a launcher box on each side of the turret, warheads poking out the front
    for (const side of [1, -1]) {
      const zc = side * (0.26 + cols * 0.05);
      solid(turret, new THREE.BoxGeometry(0.7, 0.3, cols * 0.13 + 0.06), sub, 0.35, 0.3, zc, { th: 0.03 });
      solid(turret, new THREE.BoxGeometry(0.05, 0.32, cols * 0.13 + 0.08), toon('#e0a83a'), 0.71, 0.3, zc, { outline: false });
      for (let i = 0; i < cols; i++) for (const y of [0.24, 0.37]) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 8), toon('#e8ecf2')); tip.rotation.z = -Math.PI / 2; tip.position.set(0.8, y, zc + (i - (cols - 1) / 2) * 0.13); turret.add(tip);
      }
    }
    muzzleX = 0.85;
  } else if (weapon === 'mortar') {
    const tube = new THREE.Group(); tube.position.set(0.1, 0.3, 0); tube.rotation.z = -0.6;
    solid(tube, new THREE.CylinderGeometry(wg >= 4 ? 0.22 : 0.18, 0.21, 0.85, 14), barrelMat, 0, 0.38, 0);
    solid(tube, new THREE.CylinderGeometry(wg >= 4 ? 0.26 : 0.22, wg >= 4 ? 0.26 : 0.22, 0.1, 14), toon('#e0a83a'), 0, 0.78, 0, { outline: false });
    const bore = new THREE.Mesh(new THREE.CircleGeometry(wg >= 4 ? 0.17 : 0.14, 14), toon('#0b0e14')); bore.rotation.x = -Math.PI / 2; bore.position.y = 0.835; tube.add(bore);
    for (const z of [0.24, -0.24]) solid(turret, new THREE.BoxGeometry(0.34, 0.32, 0.06), sub, 0.05, 0.3, z);
    turret.add(tube);
    muzzleX = 0.55;
  } else if (weapon === 'rail') {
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
    if (wg >= 1) for (const z of [0.11, -0.11]) solid(turret, new THREE.CylinderGeometry(0.045, 0.045, 0.6, 8), barrelMat, 0.62, 0.36, z, { rz: Math.PI / 2, th: 0.03 });
    solid(turret, new THREE.BoxGeometry(0.3, 0.16, 0.36), sub, 0.38, 0.22, 0);
    muzzleX = 1.16;
  }
  gem(turret, wg, -0.28, 0.42, 0);
  const muzzle = new THREE.Object3D(); muzzle.position.set(muzzleX, 0.22, 0); turret.add(muzzle);

  // ---- sensor on the turret ----------------------------------------------
  const sensor = K.sen;
  if (sensor === 'radar') {
    solid(turret, new THREE.CylinderGeometry(0.035, 0.05, 0.36, 8), metal, -0.15, tTop + 0.18, 0);
    const dish = new THREE.Group(); dish.position.set(-0.15, tTop + 0.4, 0);
    const big = grade('sensor', parts.sensor) >= 4;
    solid(dish, new THREE.BoxGeometry(big ? 0.1 : 0.08, big ? 0.22 : 0.18, big ? 0.7 : 0.56), sub, 0, 0, 0, { th: 0.02 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, big ? 0.62 : 0.48), glowMat(C.glow, 2.2)); bar.position.x = 0.06; dish.add(bar);
    turret.add(dish); anim.spin.push([dish, 'y', 2.6]);
  } else if (sensor === 'thermal') {
    solid(turret, new THREE.BoxGeometry(0.3, 0.2, 0.36), sub, 0.05, tTop + 0.08, 0);
    solid(turret, new THREE.BoxGeometry(0.06, 0.24, 0.42), dark, 0.22, tTop + 0.08, 0, { outline: false });
    for (const z of [0.1, -0.1]) { const lens = new THREE.Mesh(new THREE.CircleGeometry(0.075, 14), glowMat('#ff9a3c', 3)); lens.position.set(0.255, tTop + 0.08, z); lens.rotation.y = Math.PI / 2; turret.add(lens); anim.lights.push(lens); }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.37), glowMat('#ff9a3c', 1.4)); stripe.position.set(0.05, tTop + 0.19, 0); turret.add(stripe);
  } else if (sensor === 'wide') {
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

  // ---- cosmetics -------------------------------------------------------------
  const looks = [];
  if (C.head) looks.push(...addHead(turret, C.head, C, { x: sensor === 'radar' ? -0.4 : -0.22, y: tTop }));
  if (C.back) looks.push(...addBack(body, C.back, C, { x: ch === 'heavy' ? -0.86 : -0.76, y: hullTop }));
  if (C.skin) bakeSkin(root);

  // shield bubble (shown while the module is active)
  const bubble = makeShieldBubble();
  bubble.position.y = hullTop * 0.6;
  bubble.visible = false;
  root.add(bubble);

  // cloak: swap every material for a faint shimmer while it lasts
  let cloaked = false;
  const cloakMat = makeCloakMat();
  const setCloak = (on) => {
    if (on === cloaked) return;
    cloaked = on;
    root.traverse((o) => {
      if (!o.isMesh || o === bubble) return;
      if (on) { o.userData.mat = o.material; o.material = cloakMat; } else if (o.userData.mat) { o.material = o.userData.mat; delete o.userData.mat; }
    });
  };

  let dist = 0, t = 0;
  const robot = {
    root, body, turret, muzzle, bubble, colors: C, parts, hullTop,
    height: hullTop + 0.6,
    // speed: world units moved this frame (signed), yawRate for leg shuffle
    animate(dt, { speed = 0, heat = 0, boost = false, shield = false, over = false, charge = 0, cloak = false, dash = false, active = '' } = {}) {
      t += dt; dist += speed;
      for (const w of anim.wheels) w.children.forEach((c) => { if (c.userData.spoke) c.rotation.x = -dist / 0.34; });
      for (const r of anim.treads) r.position.x = (((dist % 0.2) + 0.2) % 0.2) - 0.1;
      for (const L of anim.legs) {
        const p = dist * 3.2 + L.ph;
        L.hip.rotation.z = Math.sin(p) * 0.45 * Math.min(1, Math.abs(speed) * 12 + 0.05);
        L.thigh.rotation.x = L.out * (0.55 + Math.max(0, Math.cos(p)) * 0.25 * Math.min(1, Math.abs(speed) * 12));
      }
      if (anim.legs.length) body.position.y = Math.abs(Math.sin(dist * 3.2)) * 0.05;
      if (anim.hover) { body.position.y = Math.sin(t * 2.4) * 0.06 + 0.04; if (anim.hover.material) anim.hover.material.color.setScalar(1); }
      for (const j of anim.jets) { const k = dash ? 2.2 : 0.7 + Math.random() * 0.3; j.scale.set(1, k, 1); j.position.y = -0.2 - 0.27 * k; }
      for (const [o, ax, sp] of anim.spin) o.rotation[ax] += dt * sp;
      if (anim.pilot) anim.pilot.scale.setScalar(0.8 + Math.random() * 0.4);
      if (anim.drone) anim.drone.position.y = robot.hullTop + (active === 'repair' ? 0.75 + Math.sin(t * 5) * 0.08 : 0.32);
      if (anim.orb) anim.orb.scale.setScalar(1 + Math.sin(t * 7) * 0.15);
      for (const c of anim.charge) c.scale.setScalar(1 + charge * 0.6 + (charge > 0.98 ? Math.sin(t * 30) * 0.12 : 0));
      for (const f of looks) f(t, speed, dt);
      if (C.skin) tickLooks(performance.now() / 1000);
      setCloak(cloak);
      const hk = Math.min(1, heat / 100);
      for (const m of anim.heatParts) {
        m.emissive.setRGB(1.0 * hk * hk, 0.25 * hk * hk, 0.05 * hk);
        m.emissiveIntensity = over ? 1.6 + Math.sin(t * 20) * 0.4 : 1.3;
      }
      for (const f of anim.flames) { f.visible = boost; if (boost) f.scale.set(1, 0.8 + Math.random() * 0.5, 1); }
      bubble.visible = shield;
      if (cloak) cloakMat.uniforms.uTime.value = t;
      if (shield) bubble.material.uniforms.uTime.value = t;
    },
  };
  return robot;
}

function makeCloakMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.FrontSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vY = (modelMatrix * vec4(position,1.)).y; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float f = pow(1. - abs(dot(vN, vV)), 3.); float band = 0.5 + 0.5 * sin(vY * 9. - uTime * 6.);
        float a = f * (0.35 + band * 0.25); gl_FragColor = vec4(vec3(0.55, 0.75, 1.0) * a * 1.4, a); }`,
  });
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
    this.trail = null; this.trailAcc = 0; this.trailT = 0;
  }
  // a trail preview: the robot "drives" forward, so puffs slide away behind it
  setTrail(id) {
    if (!id) { if (this.trail) { this.scene.remove(this.trail.add.points, this.trail.smoke.points); this.trail = null; } return; }
    if (!this.trail) {
      this.trail = { add: new Particles(500, true), smoke: new Particles(300, false) };
      this.scene.add(this.trail.add.points, this.trail.smoke.points);
      this.updateTrailScale();
    }
    this.trail.add.clear(); this.trail.smoke.clear();
    this.trail.id = id; this.trailAcc = 0;
  }
  updateTrailScale() {
    if (!this.trail) return;
    const h = this.renderer.domElement.height;
    const k = h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.trail.add.uniforms.uScale.value = this.trail.smoke.uniforms.uScale.value = k;
  }
  stepTrail(dt) {
    const T = this.trail, v = 2.6;
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    for (const P of [T.add, T.smoke]) for (let i = 0; i < P.n; i++) { P.x[i] -= fx * v * dt; P.z[i] -= fz * v * dt; }
    this.trailT += dt; this.trailAcc += v * dt;
    const step = TRAIL_STEP[T.id] || 0.4;
    while (this.trailAcc > step) { this.trailAcc -= step; emitTrail(T, T.id, new THREE.Vector3(-fx * 0.9, 0, -fz * 0.9), 1, this.robot.colors, this.trailT); }
    T.add.update(dt); T.smoke.update(dt);
  }
  setRobot(parts, colors) {
    if (this.robot) this.scene.remove(this.robot.root);
    this.robot = buildRobot(parts, colors);
    this.robot.root.rotation.y = this.yaw;
    this.scene.add(this.robot.root);
    this.setTrail(colors?.trail);
    this.render(0);
  }
  resize(w, h) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.updateTrailScale(); }
  render(dt) {
    if (this.robot) {
      if (this.autoRotate) this.yaw += dt * 0.5;
      this.robot.root.rotation.y = this.yaw;
      this.robot.animate(dt, { speed: this.trail ? 0.04 : 0 });
      if (this.trail && dt > 0) this.stepTrail(dt);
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
export function robotThumbnail(parts, colors, size = 320, yaw = 0.35) {
  const key = JSON.stringify([parts, colors, size, yaw]);
  if (thumbCache.has(key)) return thumbCache.get(key);
  if (!thumbStage) {
    const c = document.createElement('canvas');
    thumbStage = new RobotStage(c, { autoRotate: false, transparent: true });
  }
  thumbStage.resize(size, size);
  thumbStage.yaw = yaw;
  thumbStage.setRobot(parts, colors);
  if (colors?.trail) for (let i = 0; i < 50; i++) thumbStage.render(1 / 30);
  const url = thumbStage.renderer.domElement.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}
