// Cosmetics in 3D: skins are toon materials with a procedural pattern worked
// out in the robot's own space (so it stays put while the robot moves), head and
// back decorations are small meshes, and trails are particles left behind.
import * as THREE from 'three';
import { toonGradient, glowMat, solid, shade, toon } from './gfx.js';

const lookTime = { value: 0 };
export const tickLooks = (t) => { lookTime.value = t; };

// ---- skins ------------------------------------------------------------------
const GLSL_LIB = /* glsl */ `
uniform vec3 uA; uniform vec3 uB; uniform vec3 uG; uniform float uT; uniform float uDark;
varying vec3 vLP; varying vec3 vLN;
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float h21(vec2 p){ return h31(vec3(p, 3.7)); }
float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ return vnoise(p) * 0.55 + vnoise(p * 2.03 + 1.7) * 0.3 + vnoise(p * 4.1 + 3.1) * 0.15; }
vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
// flat coordinates on the face a point is on (picked by the robot-space normal)
vec2 faceUV(vec3 p, vec3 n){ vec3 a = abs(n); return a.y > 0.6 ? p.xz : (a.x > a.z ? p.zy : p.xy); }
float hexEdge(vec2 p){ p *= 5.0; vec2 r = vec2(1.0, 1.732); vec2 hh = r * 0.5;
  vec2 a = mod(p, r) - hh; vec2 b = mod(p - hh, r) - hh; vec2 g = dot(a, a) < dot(b, b) ? a : b; vec2 q = abs(g);
  return 0.5 - max(dot(q, normalize(r)), q.x); }
vec3 envBand(vec3 r){
  vec3 sky = mix(vec3(0.5, 0.58, 0.7), vec3(1.0), smoothstep(0.15, 0.8, r.y));
  vec3 ground = mix(vec3(0.12, 0.13, 0.16), vec3(0.32, 0.3, 0.28), smoothstep(-1.0, -0.1, r.y));
  vec3 c = r.y > 0.0 ? sky : ground;
  return mix(c, vec3(0.04), 1.0 - smoothstep(0.0, 0.07, abs(r.y)));
}
`;

// each skin edits diffuseColor (base colour) and totalEmissiveRadiance (glow)
const SKIN_GLSL = {
  camo: `float n1 = fbm(P * 2.1), n2 = fbm(P * 2.1 + 7.3);
    vec3 c = diffuseColor.rgb; c = mix(c, uA, step(0.53, n1)); c = mix(c, uB, step(0.6, n2)); diffuseColor.rgb = c;`,
  hazard: `float s = step(0.5, fract((P.x + P.y * 0.7 + P.z) * 2.4));
    diffuseColor.rgb = mix(vec3(0.92, 0.52, 0.01), vec3(0.012, 0.012, 0.016), s);`,
  check: `vec2 q = floor(faceUV(P, NL) * 4.0 + 0.001); float s = mod(q.x + q.y, 2.0); diffuseColor.rgb = mix(diffuseColor.rgb, uB, s);`,
  dots: `vec2 uv = faceUV(P, NL) * 5.0; vec2 g = fract(uv + vec2(0.5 * mod(floor(uv.y), 2.0), 0.0)) - 0.5;
    diffuseColor.rgb = mix(diffuseColor.rgb, uB, 1.0 - step(0.24, length(g)));`,
  carbon: `vec2 uv = faceUV(P, NL) * 16.0; vec2 c = floor(uv); vec2 f = fract(uv);
    float wv = mod(c.x + c.y, 2.0) < 1.0 ? f.x : f.y; float band = 0.55 + 0.45 * sin(wv * 3.14159);
    vec3 base = mix(vec3(0.015, 0.016, 0.02), vec3(0.09, 0.095, 0.11), band); diffuseColor.rgb = mix(base, base * uA * 2.0, 0.3);
    totalEmissiveRadiance += vec3(0.08) * pow(1.0 - abs(dot(N, V)), 3.0);`,
  pixel: `vec3 q = floor(P * 6.0) / 6.0; float n1 = fbm(q * 2.4), n2 = fbm(q * 2.4 + 5.1);
    vec3 c = diffuseColor.rgb; c = mix(c, uA, step(0.5, n1)); c = mix(c, uB, step(0.6, n2)); diffuseColor.rgb = c;`,
  tiger: `float n = fbm(P * 1.6); float s = sin(P.x * 7.0 + P.y * 2.0 + n * 6.0);
    diffuseColor.rgb = mix(vec3(0.85, 0.24, 0.02), vec3(0.01, 0.008, 0.006), smoothstep(0.45, 0.6, s));`,
  hex: `float e = hexEdge(faceUV(P, NL)); diffuseColor.rgb = mix(uA * 0.6, diffuseColor.rgb, smoothstep(0.05, 0.1, e));
    totalEmissiveRadiance += uG * 0.35 * (1.0 - smoothstep(0.0, 0.05, e));`,
  chrome: `vec3 R = reflect(-V, N); vec3 e = envBand(R); vec3 tint = mix(vec3(1.0), uA, 0.35);
    diffuseColor.rgb = e * e * tint * 0.25; totalEmissiveRadiance += e * e * tint * 0.45;`,
  circuit: `vec2 uv = faceUV(P, NL) * 6.0; vec2 c = floor(uv); vec2 f = fract(uv) - 0.5; float hr = h21(c);
    float l = hr < 0.5 ? abs(f.y) : abs(f.x);
    float trace = (1.0 - step(0.06, l)) * step(0.2, h21(c + 3.1)); float pad = (1.0 - step(0.14, length(f))) * step(0.75, hr);
    float pulse = 0.35 + 1.4 * pow(0.5 + 0.5 * sin(uT * 3.0 - (P.x + P.y + P.z) * 4.0), 6.0);
    diffuseColor.rgb = mix(vec3(0.05, 0.07, 0.09), uA * 0.25, 0.5) + uG * 0.3 * max(trace, pad);
    totalEmissiveRadiance += uG * max(trace, pad) * pulse;`,
  frost: `float n = fbm(P * 7.0); float fl = smoothstep(0.6, 0.66, n);
    vec3 base = mix(diffuseColor.rgb, vec3(0.45, 0.68, 0.95), 0.6); diffuseColor.rgb = mix(base, vec3(1.0), fl);
    float rim = pow(1.0 - abs(dot(N, V)), 2.5); totalEmissiveRadiance += vec3(0.55, 0.8, 1.0) * (rim * 0.45 + fl * 0.2);`,
  holo: `float fr = 1.0 - abs(dot(N, V)); vec3 c = hue(fr * 1.3 + P.y * 0.6 + uT * 0.12);
    float scan = step(0.6, fract(P.y * 18.0 - uT * 1.5));
    diffuseColor.rgb = mix(vec3(0.45, 0.5, 0.58), c, 0.7); totalEmissiveRadiance += c * (0.15 + 0.45 * fr) + vec3(0.06) * scan;`,
  lava: `float n = abs(fbm(P * 2.6) - 0.5); float crack = 1.0 - smoothstep(0.015, 0.06, n);
    float heat = 1.4 + 0.6 * sin(uT * 2.0 + P.x * 3.0 + P.z * 2.0);
    diffuseColor.rgb = mix(vec3(0.02, 0.012, 0.01), vec3(0.06, 0.035, 0.025), fbm(P * 6.0)) + vec3(0.9, 0.2, 0.02) * crack * 0.4;
    totalEmissiveRadiance += vec3(1.0, 0.38, 0.06) * crack * heat;`,
  galaxy: `float neb = fbm(P * 1.8 + vec3(0.0, uT * 0.05, 0.0));
    vec3 base = mix(vec3(0.05, 0.03, 0.12), mix(vec3(0.35, 0.12, 0.5), vec3(0.1, 0.25, 0.6), fbm(P * 3.0 + 2.0)), smoothstep(0.35, 0.75, neb));
    vec3 cell = floor(P * 26.0); float st = step(0.975, h31(cell)); float tw = 0.5 + 0.5 * sin(uT * 4.0 + h31(cell + 1.0) * 40.0);
    diffuseColor.rgb = base; totalEmissiveRadiance += base * 0.3 + vec3(1.0, 0.95, 0.9) * st * (0.6 + 1.2 * tw);`,
  gold: `vec3 R = reflect(-V, N); vec3 e = envBand(R); e = e * e; vec3 g = vec3(1.0, 0.55, 0.08);
    vec3 cell = floor(P * 18.0); float sp = step(0.985, h31(cell)) * pow(0.5 + 0.5 * sin(uT * 5.0 + h31(cell + 2.0) * 50.0), 8.0);
    diffuseColor.rgb = e * g * 0.35; totalEmissiveRadiance += e * g * 0.6 + vec3(1.0, 0.95, 0.8) * sp * 2.0;`,
  prism: `float fr = 1.0 - abs(dot(N, V)); vec3 c = hue(P.x * 0.45 + P.y * 0.7 + P.z * 0.2 - uT * 0.25);
    diffuseColor.rgb = c * 0.75 + 0.15; totalEmissiveRadiance += c * 0.35 + vec3(1.0) * pow(fr, 3.0) * 0.6;`,
};

const skinCache = new Map();
export function skinMaterial(color, skin, C, dark = false) {
  if (!SKIN_GLSL[skin]) return null;
  const key = [color, skin, C.main, C.sub, C.glow, dark].join('|');
  if (skinCache.has(key)) return skinCache.get(key);
  const m = new THREE.MeshToonMaterial({ color: new THREE.Color(color), gradientMap: toonGradient() });
  const pal = {
    camo: [shade(C.main, 0.55), C.sub], pixel: [shade(C.main, 0.6), shade(C.sub, 1.4)],
    check: [C.main, shade(C.sub, 1.6)], dots: [C.main, C.glow], hex: [shade(C.main, 0.45), C.main],
  }[skin] || [C.main, C.sub];
  const uniforms = {
    uA: { value: new THREE.Color(pal[0]) }, uB: { value: new THREE.Color(pal[1]) }, uG: { value: new THREE.Color(C.glow) },
    uT: lookTime, uDark: { value: dark ? 0.72 : 1 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 lookPos; attribute vec3 lookNrm; varying vec3 vLP; varying vec3 vLN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = lookPos; vLN = lookNrm;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_LIB)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 P = vLP; vec3 NL = normalize(vLN + 1e-4); vec3 N = normal; vec3 V = normalize(vViewPosition);
          ${SKIN_GLSL[skin]}
          diffuseColor.rgb *= uDark; }`);
  };
  m.customProgramCacheKey = () => 'skin-' + skin;
  m.userData.skin = skin;
  skinCache.set(key, m);
  return m;
}

// Skinned meshes get their robot-space position and normal baked in once, so
// the pattern stays glued to the part even while legs and turret move.
export function bakeSkin(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.material?.userData?.skin) return;
    const g = o.geometry.clone();
    m.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m);
    const pos = g.attributes.position, nrm = g.attributes.normal;
    const lp = new Float32Array(pos.count * 3), ln = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m); lp.set([v.x, v.y, v.z], i * 3);
      if (nrm) { v.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize(); ln.set([v.x, v.y, v.z], i * 3); }
    }
    g.setAttribute('lookPos', new THREE.BufferAttribute(lp, 3));
    g.setAttribute('lookNrm', new THREE.BufferAttribute(ln, 3));
    o.geometry = g;
  });
}

// ---- decorations ----------------------------------------------------------------
const additive = (color, k = 2.4, opacity = 0.85) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
const flat = (pts, depth = 0.02) => { // a shape in the XY plane, extruded a little along Z
  const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return g;
};
const GOLD = '#e8b84a';
const veil = (color, opacity) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.15), transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });

// head: on top of the turret. a: anim list of (t, speed) => void
export function addHead(turret, id, C, { y, x }) {
  const g = new THREE.Group(); g.position.set(x, y, 0); g.scale.setScalar(1.5); turret.add(g);
  const anim = [];
  const glow = glowMat(C.glow, 2.2);
  if (id === 'flag') {
    solid(g, new THREE.CylinderGeometry(0.016, 0.016, 0.55, 6), toon('#c9ced6'), 0, 0.27, 0, { th: 0.015 });
    const fl = new THREE.Group(); fl.position.set(0, 0.5, 0); g.add(fl);
    solid(fl, flat([[0, 0], [-0.34, -0.08], [0, -0.17]], 0.015), toon(C.main), 0, 0, 0, { th: 0.015 });
    anim.push((t) => { fl.rotation.y = Math.sin(t * 3) * 0.25; });
  } else if (id === 'cone') {
    solid(g, new THREE.ConeGeometry(0.16, 0.42, 14), toon(C.glow), 0, 0.21, 0, { th: 0.02 });
    for (const [yy, r] of [[0.08, 0.135], [0.2, 0.095]]) solid(g, new THREE.CylinderGeometry(r, r + 0.012, 0.05, 14), toon(C.main), 0, yy, 0, { outline: false });
    solid(g, new THREE.SphereGeometry(0.06, 10, 8), toon('#ffffff'), 0, 0.44, 0, { th: 0.015 });
    g.rotation.z = 0.15;
  } else if (id === 'spike') {
    solid(g, new THREE.ConeGeometry(0.075, 0.46, 10), toon('#e8ecf2'), 0, 0.23, 0, { th: 0.02 });
    solid(g, new THREE.CylinderGeometry(0.1, 0.11, 0.05, 10), toon('#59606b'), 0, 0.02, 0, { outline: false });
    g.rotation.z = -0.35; g.position.x += 0.08;
  } else if (id === 'spring') {
    const pts = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 10; pts.push(new THREE.Vector3(Math.cos(a) * 0.04, i / 60 * 0.42, Math.sin(a) * 0.04)); }
    const sp = new THREE.Group(); g.add(sp);
    sp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.009, 5), toon('#c9ced6')));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), glow); ball.position.y = 0.47; sp.add(ball);
    anim.push((t, s) => { sp.rotation.z = Math.sin(t * 7) * (0.12 + Math.min(0.3, Math.abs(s) * 4)); sp.rotation.x = Math.cos(t * 5.3) * 0.08; });
  } else if (id === 'cat') {
    g.position.x = 0.02;
    for (const z of [0.25, -0.25]) {
      solid(g, new THREE.ConeGeometry(0.11, 0.24, 4), toon(shade(C.main, 0.72)), 0, 0.1, z, { rx: Math.sign(z) * 0.3, th: 0.02 });
      solid(g, new THREE.ConeGeometry(0.055, 0.14, 4), toon('#ff9fb2'), 0.045, 0.08, z * 0.98, { rx: Math.sign(z) * 0.3, outline: false });
    }
  } else if (id === 'mohawk') {
    g.position.x = -0.12;
    for (let i = 0; i < 5; i++) {
      const hgt = 0.18 + Math.sin((i / 4) * Math.PI) * 0.14;
      solid(g, flat([[0.05, 0], [-0.07, 0], [-0.1, hgt]], 0.05), toon(C.glow), -i * 0.075, 0, 0, { th: 0.015 });
    }
  } else if (id === 'bull') {
    g.position.x = -0.02;
    const bone = toon('#eee4cf');
    for (const s of [1, -1]) {
      solid(g, new THREE.CylinderGeometry(0.05, 0.065, 0.2, 8), toon('#59606b'), 0, 0.05, s * 0.2, { rx: s * Math.PI / 2, th: 0.015 });
      solid(g, new THREE.CylinderGeometry(0.04, 0.05, 0.16, 8), bone, 0.02, 0.1, s * 0.33, { rx: s * 1.0, th: 0.015 });
      solid(g, new THREE.ConeGeometry(0.04, 0.2, 8), bone, 0.05, 0.26, s * 0.37, { rx: s * 0.2, rz: -0.25, th: 0.015 });
    }
  } else if (id === 'crest') {
    g.position.x = 0.02;
    const cr = new THREE.Group(); cr.position.y = 0.3; cr.rotation.y = Math.PI / 2; g.add(cr);
    solid(cr, new THREE.TorusGeometry(0.24, 0.035, 6, 24, Math.PI * 1.05), toon(GOLD), 0, 0, 0, { rz: -Math.PI * 0.025, th: 0.015 });
    solid(g, new THREE.CylinderGeometry(0.03, 0.04, 0.32, 6), toon(GOLD), 0, 0.14, 0, { th: 0.015 });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), glowMat('#ff5f6d', 2.4)); gem.position.set(0.04, 0.12, 0); g.add(gem);
  } else if (id === 'propeller') {
    solid(g, new THREE.SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(C.main), 0, 0, 0, { th: 0.02 });
    solid(g, new THREE.CylinderGeometry(0.015, 0.015, 0.16, 6), toon('#59606b'), 0, 0.22, 0, { outline: false });
    const rot = new THREE.Group(); rot.position.y = 0.3; g.add(rot);
    for (const [r, c] of [[0, C.glow], [Math.PI, '#ff5f6d']]) { const b = solid(rot, new THREE.BoxGeometry(0.26, 0.012, 0.07), toon(c), Math.cos(r) * 0.14, 0, 0, { th: 0.012 }); b.rotation.x = 0.25 * (r ? -1 : 1); }
    anim.push((t, s, dt) => { rot.rotation.y += dt * (10 + Math.abs(s) * 120); });
  } else if (id === 'halo') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.026, 8, 36), glowMat('#fff1b8', 2.8)); ring.rotation.x = Math.PI / 2; g.add(ring);
    anim.push((t) => { ring.position.y = 0.5 + Math.sin(t * 2) * 0.04; ring.rotation.y = Math.sin(t * 1.3) * 0.12; });
  } else if (id === 'flame') {
    const fl = [];
    for (const [px, pz, sz, c] of [[0, 0, 1, '#ff7a2a'], [-0.08, 0.08, 0.7, '#ff9a3c'], [-0.08, -0.08, 0.7, '#ff9a3c'], [0, 0, 0.55, '#ffe39a']]) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.13 * sz, 0.5 * sz, 10, 1, true), additive(c, 2.6, 0.85)); m.position.set(px, 0.25 * sz, pz); g.add(m); fl.push([m, sz]);
    }
    anim.push((t) => fl.forEach(([m, sz], i) => { const k = 0.85 + Math.sin(t * 13 + i * 2) * 0.12 + Math.random() * 0.1; m.scale.set(1, k, 1); m.position.y = 0.25 * sz * k; }));
  } else if (id === 'crown') {
    solid(g, new THREE.CylinderGeometry(0.2, 0.18, 0.11, 10, 1, true), toon(GOLD), 0, 0.06, 0, { th: 0.015 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      solid(g, new THREE.ConeGeometry(0.045, 0.14, 6), toon(GOLD), Math.cos(a) * 0.19, 0.18, Math.sin(a) * 0.19, { outline: false });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), glowMat(i % 2 ? '#4fa3ff' : '#ff5f6d', 2.4)); gem.position.set(Math.cos(a) * 0.205, 0.06, Math.sin(a) * 0.205); g.add(gem);
    }
  } else if (id === 'planet') {
    const orbit = new THREE.Group(); orbit.position.y = 0.5; g.add(orbit);
    const pl = new THREE.Group(); pl.position.x = 0.32; orbit.add(pl);
    solid(pl, new THREE.SphereGeometry(0.1, 14, 10), toon('#6f8de8'), 0, 0, 0, { th: 0.015 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.19, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(1.6), side: THREE.DoubleSide, toneMapped: false })); ring.rotation.x = 1.2; pl.add(ring);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), glowMat('#ffffff', 2)); orbit.add(moon);
    anim.push((t) => { orbit.rotation.y = t * 1.2; moon.position.set(Math.cos(-t * 3) * -0.2, Math.sin(t * 2) * 0.05, Math.sin(-t * 3) * 0.2); pl.rotation.y = t * 2; });
  }
  return anim;
}

// back: behind the hull, at its top
export function addBack(body, id, C, { y, x }) {
  const g = new THREE.Group(); g.position.set(x, y, 0); body.add(g);
  const anim = [];
  const metal = toon('#59606b'), dark = toon('#1b1f27');
  if (id === 'pipes') {
    for (const z of [0.24, -0.24]) {
      solid(g, new THREE.CylinderGeometry(0.06, 0.07, 0.5, 10), metal, -0.08, 0.22, z, { rz: 0.35, th: 0.02 });
      solid(g, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 10), dark, -0.17, 0.46, z, { rz: 0.35, th: 0.02 });
    }
  } else if (id === 'banner') {
    const pole = new THREE.Group(); pole.position.set(0, 0, -0.38); g.add(pole);
    solid(pole, new THREE.CylinderGeometry(0.02, 0.02, 1.25, 6), toon('#2b2f38'), 0, 0.6, 0, { th: 0.015 });
    const fl = new THREE.Group(); fl.position.set(0, 1.18, 0); pole.add(fl);
    solid(fl, new THREE.BoxGeometry(0.42, 0.62, 0.015), toon(C.main), -0.22, -0.32, 0, { th: 0.015 });
    solid(fl, new THREE.BoxGeometry(0.42, 0.08, 0.02), toon(C.glow), -0.22, -0.12, 0, { outline: false });
    solid(fl, new THREE.BoxGeometry(0.46, 0.025, 0.025), toon('#2b2f38'), -0.22, 0, 0, { outline: false });
    anim.push((t, s) => { fl.rotation.y = Math.sin(t * 2.5) * 0.12 - Math.min(0.5, Math.abs(s) * 6); });
  } else if (id === 'tank') {
    solid(g, new THREE.CylinderGeometry(0.14, 0.14, 0.72, 14), toon('#b5452f'), -0.06, 0.16, 0, { rx: Math.PI / 2, th: 0.02 });
    for (const z of [0.22, -0.22]) solid(g, new THREE.CylinderGeometry(0.15, 0.15, 0.04, 14), dark, -0.06, 0.16, z, { rx: Math.PI / 2, outline: false });
    solid(g, new THREE.CylinderGeometry(0.04, 0.04, 0.08, 8), metal, -0.06, 0.16, 0.4, { rx: Math.PI / 2, outline: false });
  } else if (id === 'fins') {
    for (const s of [1, -1]) solid(g, flat([[0.1, 0], [-0.25, 0], [-0.32, 0.42], [-0.14, 0.42]], 0.035), toon(shade(C.main, 0.72)), -0.02, 0.02, s * 0.36, { rx: s * 0.35, th: 0.015 });
  } else if (id === 'swords') {
    for (const s of [1, -1]) {
      const sw = new THREE.Group(); sw.position.set(-0.06, 0.25, 0); sw.rotation.x = s * 0.75; g.add(sw);
      solid(sw, new THREE.BoxGeometry(0.03, 0.95, 0.07), toon('#d8dee8'), 0, 0.15, 0, { th: 0.015 });
      solid(sw, new THREE.BoxGeometry(0.06, 0.04, 0.22), toon(GOLD), 0, -0.34, 0, { th: 0.015 });
      solid(sw, new THREE.CylinderGeometry(0.025, 0.025, 0.2, 6), dark, 0, -0.46, 0, { outline: false });
      const pm = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), glowMat(C.glow, 2)); pm.position.y = -0.57; sw.add(pm);
    }
  } else if (id === 'cape') {
    const cape = new THREE.Group(); cape.position.set(0.05, 0.04, 0); g.add(cape);
    const segs = [];
    let parent = cape;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group(); seg.position.y = i ? -0.29 : 0; parent.add(seg);
      solid(seg, new THREE.BoxGeometry(0.03, 0.3, 1.05 + i * 0.08), toon(shade(C.main, 0.55)), 0, -0.15, 0, { th: 0.012 });
      solid(seg, new THREE.BoxGeometry(0.012, 0.3, 1.0 + i * 0.08), toon(C.glow), 0.022, -0.15, 0, { outline: false });
      segs.push(seg); parent = seg;
    }
    anim.push((t, s) => segs.forEach((sg, i) => { sg.rotation.z = (i ? 0.22 : -0.75 - Math.min(0.6, Math.abs(s) * 8)) + Math.sin(t * 3 - i) * 0.07; }));
  } else if (id === 'sail') {
    const pts = [[0.2, 0]]; for (let i = 0; i <= 8; i++) { const a = Math.PI * (i / 8); pts.push([0.2 - (1 - Math.cos(a)) * 0.35, Math.sin(a) * 0.55 * (i % 2 ? 1 : 0.86)]); }
    solid(g, flat(pts, 0.03), toon(shade(C.main, 0.8)), 0.05, 0, 0, { th: 0.015 });
    for (let i = 1; i < 8; i += 2) { const a = Math.PI * (i / 8); solid(g, new THREE.CylinderGeometry(0.012, 0.02, Math.sin(a) * 0.55, 5), toon(C.sub), 0.25 - (1 - Math.cos(a)) * 0.35, Math.sin(a) * 0.27, 0, { outline: false }); }
  } else if (id === 'ewings' || id === 'seraph' || id === 'dragon') {
    const wings = [];
    for (const s of [1, -1]) {
      const w = new THREE.Group(); w.position.set(0, 0.12, s * 0.35); w.scale.setScalar(1.3); g.add(w);
      if (id === 'ewings') {
        const m = new THREE.Mesh(flat([[0, 0], [-0.25, 0.25], [-0.2, 0.8], [-0.45, 1.05], [-0.55, 0.6], [-0.5, 0.15]], 0.01), veil(C.glow, 0.45));
        m.rotation.x = s * 0.55; w.add(m);
        const edge = new THREE.Mesh(flat([[0, 0], [-0.25, 0.25], [-0.2, 0.8], [-0.45, 1.05], [-0.43, 0.97], [-0.23, 0.8], [-0.28, 0.27], [-0.05, 0.03]], 0.012), additive(C.glow, 2.4, 0.95));
        edge.rotation.x = s * 0.55; w.add(edge);
      } else if (id === 'seraph') {
        for (let i = 0; i < 3; i++) {
          const pts = [[0, 0], [-0.05, 0.08], [-0.08, 0.6 - i * 0.1], [0, 0.78 - i * 0.12], [0.06, 0.55 - i * 0.1], [0.04, 0.08]];
          const f = new THREE.Mesh(flat(pts, 0.01), veil(i ? '#ffd98a' : '#fff1c8', 0.8)); f.rotation.x = s * (0.45 + i * 0.35); f.rotation.z = 0.25 + i * 0.15; w.add(f);
          const core = new THREE.Mesh(flat(pts.map(([x, y]) => [x * 0.35, y * 0.92]), 0.014), additive('#fff6dc', 2.2, 0.9)); core.rotation.copy(f.rotation); w.add(core);
        }
      } else {
        const mem = toon(shade(C.main, 0.5)); mem.side = THREE.DoubleSide;
        const bone = toon(C.sub);
        const arm = new THREE.Group(); arm.rotation.x = s * 0.7; w.add(arm);
        solid(arm, flat([[0, 0], [-0.1, 0.55], [-0.15, 1.1], [-0.45, 0.85], [-0.42, 0.55], [-0.62, 0.62], [-0.55, 0.3], [-0.68, 0.2], [-0.4, 0.02]], 0.02), mem, 0, 0, 0, { th: 0.015 });
        for (const [x2, y2] of [[-0.15, 1.1], [-0.62, 0.62], [-0.68, 0.2]]) {
          const len = Math.hypot(x2, y2), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, len, 6), bone);
          rod.position.set(x2 / 2, y2 / 2, 0.015); rod.rotation.z = Math.atan2(-x2, y2); arm.add(rod);
        }
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 6), toon('#e8ecf2')); claw.position.set(-0.15, 1.16, 0); arm.add(claw);
      }
      wings.push([w, s]);
    }
    const sp = id === 'dragon' ? 2.2 : 1.6, amp = id === 'dragon' ? 0.32 : 0.14;
    anim.push((t) => wings.forEach(([w, s]) => { w.rotation.x = s * Math.sin(t * sp) * amp; }));
  } else if (id === 'drones') {
    const orbit = new THREE.Group(); orbit.position.set(0.7, 0.45, 0); g.add(orbit);
    for (const a of [0, Math.PI]) {
      const d = new THREE.Group(); d.position.set(Math.cos(a) * 1.25, 0, Math.sin(a) * 1.25); orbit.add(d);
      solid(d, new THREE.BoxGeometry(0.2, 0.1, 0.16), toon(C.sub), 0, 0, 0, { th: 0.015 });
      solid(d, new THREE.BoxGeometry(0.08, 0.04, 0.24), toon(C.main), -0.02, 0.06, 0, { outline: false });
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), glowMat(C.glow, 2.6)); eye.position.x = 0.1; d.add(eye);
    }
    anim.push((t) => { orbit.rotation.y = t * 1.4; orbit.children.forEach((d, i) => { d.position.y = Math.sin(t * 3 + i * 3) * 0.08; d.rotation.y = -orbit.rotation.y - Math.PI / 2; }); });
  }
  return anim;
}

// ---- trails ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const tmpC = new THREE.Color();
// fx: { add, smoke } particle systems. p: ground point, k: robot scale
export function emitTrail(fx, id, p, k, C, t) {
  const at = (y) => p.clone().setY(y * k);
  switch (id) {
    case 'dust': fx.smoke.emit({ pos: at(0.15), jitter: 0.7 * k, count: 1, speed: [0.2, 0.6], dir: UP, spread: 0.8, life: [0.9, 1.4], size: [0.5 * k, 0.7 * k], grow: 2.2, color0: '#c8b494', color1: '#7d6e5a', alpha: 0.5, drag: 1.5 }); break;
    case 'spark': fx.add.emit({ pos: at(0.12), jitter: 0.6 * k, count: 2, speed: [1.5 * k, 3.5 * k], dir: UP, spread: 0.9, life: [0.3, 0.6], size: [0.09 * k, 0.15 * k], color0: '#fff2c4', color1: '#ff6a2a', bright: 2.6, grav: 12 * k, drag: 1 }); break;
    case 'bubble': fx.smoke.emit({ pos: at(0.3), jitter: 0.8 * k, count: 1, speed: [0.3 * k, 0.7 * k], dir: UP, spread: 0.3, life: [1.0, 1.8], size: [0.15 * k, 0.28 * k], grow: 1.3, color0: '#dff6ff', color1: '#7fc8ff', alpha: 0.7, drag: 1 }); break;
    case 'neon': fx.add.emit({ pos: at(0.25), count: 1, speed: [0, 0.05], life: [1.1, 1.3], size: [0.42 * k, 0.5 * k], grow: 0.15, color0: C.glow, color1: C.glow, bright: 2.2, bright1: 0.8, drag: 0 }); break;
    case 'petal': fx.smoke.emit({ pos: at(1.1), jitter: 1.0 * k, count: 1, speed: [0.2 * k, 0.6 * k], spread: 1, life: [1.3, 2.0], size: [0.16 * k, 0.24 * k], grow: 0.8, color0: '#ffc4d8', color1: '#ff8fb5', alpha: 0.95, grav: 1.2 * k, drag: 2.5 }); break;
    case 'rainbow': tmpC.setHSL((t * 0.6) % 1, 0.95, 0.6); fx.add.emit({ pos: at(0.3), count: 1, speed: [0, 0.05], life: [1.1, 1.3], size: [0.42 * k, 0.5 * k], grow: 0.2, color0: '#' + tmpC.getHexString(), bright: 2, bright1: 0.8, drag: 0 }); break;
    case 'ice':
      fx.add.emit({ pos: at(0.5), jitter: 0.9 * k, count: 2, speed: [0.2, 0.6], spread: 1, life: [0.7, 1.2], size: [0.1 * k, 0.18 * k], color0: '#ffffff', color1: '#7fc8ff', bright: 2.6, grav: 3 * k, drag: 1 });
      if (Math.random() < 0.5) fx.smoke.emit({ pos: at(0.1), jitter: 0.6 * k, count: 1, speed: [0.1, 0.3], dir: UP, spread: 1, life: [0.7, 1.1], size: [0.4 * k, 0.6 * k], grow: 1.8, color0: '#e8f6ff', color1: '#a8d8ff', alpha: 0.3, drag: 1 });
      break;
    case 'stardust': fx.add.emit({ pos: at(0.6), jitter: 1.1 * k, count: 2, speed: [0.1 * k, 0.5 * k], dir: UP, spread: 1, life: [0.8, 1.4], size: [0.08 * k, 0.18 * k], grow: 0.1, color0: '#fff6c8', color1: '#ffb84a', bright: 3, drag: 1 }); break;
    case 'void':
      fx.smoke.emit({ pos: at(0.25), jitter: 0.6 * k, count: 1, speed: [0.2, 0.5], dir: UP, spread: 0.6, life: [1.0, 1.5], size: [0.5 * k, 0.75 * k], grow: 1.6, color0: '#2a1640', color1: '#07040c', alpha: 0.6, drag: 1.2 });
      if (Math.random() < 0.6) fx.add.emit({ pos: at(0.3), jitter: 0.7 * k, count: 1, speed: [0.5 * k, 1.5 * k], dir: UP, spread: 1, life: [0.2, 0.4], size: [0.08 * k, 0.14 * k], color0: '#e8c8ff', color1: '#6a2cff', bright: 3, drag: 3 });
      break;
    default:
  }
}
// distance between puffs, in robot radii
export const TRAIL_STEP = { dust: 0.55, spark: 0.45, bubble: 0.5, neon: 0.14, petal: 0.5, rainbow: 0.14, ice: 0.4, stardust: 0.35, void: 0.4 };
