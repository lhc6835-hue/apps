// 야외 사격장: 사대, 칸막이, 흔들리는 강철 표적, 탄피·탄창 물리, 탄흔과 불꽃.
import * as THREE from 'three';
import { buildCasingGeometry, buildMag, MAT } from './pistol.js';

const rnd = (a, b) => a + Math.random() * (b - a);
export const BENCH = { z0: -1.32, z1: -0.72, top: 1.0 };
export const BOUNDS = { x0: -7.4, x1: 7.4, z0: -0.38, z1: 9.5 };

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function speck(x, w, h, n, col, a0, a1, s0, s1) {
  for (let i = 0; i < n; i++) {
    x.fillStyle = col.replace('A', rnd(a0, a1).toFixed(3));
    const s = rnd(s0, s1);
    x.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.shootables = [];
    this.plates = [];
    this.casings = [];
    this.mags = [];
    this.parts = [];
    this.decals = [];
    this.build();
  }

  build() {
    const S = this.scene;
    // 하늘: 위로 갈수록 짙어지는 반구
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color(0x5c95d6) }, mid: { value: new THREE.Color(0xb9d5ee) }, bot: { value: new THREE.Color(0xe7dccb) } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'uniform vec3 top,mid,bot; varying vec3 vP; void main(){ float y=vP.y; vec3 c = y>0. ? mix(mid, top, pow(clamp(y,0.,1.),0.6)) : mix(mid, bot, clamp(-y*4.,0.,1.)); gl_FragColor=vec4(c,1.); }',
      })
    );
    S.add(sky);
    S.fog = new THREE.Fog(0xc9dcec, 45, 170);

    S.add(new THREE.HemisphereLight(0xd6e8ff, 0xa58c6b, 1.15));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.7);
    sun.position.set(-9, 16, 7);
    sun.target.position.set(0, 0, -14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 26, bottom: -26, near: 1, far: 60 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    S.add(sun, sun.target);
    this.sun = sun;

    // 바닥: 콘크리트 사대 + 모래 사장
    const concrete = canvasTex(512, 512, (x, w, h) => {
      x.fillStyle = '#b9b3a8'; x.fillRect(0, 0, w, h);
      speck(x, w, h, 5000, 'rgba(70,60,50,A)', 0.03, 0.12, 1, 3);
      speck(x, w, h, 1500, 'rgba(255,255,255,A)', 0.04, 0.1, 1, 2);
      x.strokeStyle = 'rgba(60,55,50,0.35)'; x.lineWidth = 3; x.strokeRect(0, 0, w, h);
    }, [7, 6]);
    const sand = canvasTex(512, 512, (x, w, h) => {
      x.fillStyle = '#cdb48a'; x.fillRect(0, 0, w, h);
      speck(x, w, h, 9000, 'rgba(110,85,50,A)', 0.04, 0.16, 1, 3);
      speck(x, w, h, 3000, 'rgba(255,245,220,A)', 0.05, 0.14, 1, 2);
    }, [30, 30]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.92 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.002, 4.5);
    floor.receiveShadow = true;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: sand, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -40;
    ground.receiveShadow = true;
    S.add(floor, ground);
    this.shootables.push(ground, floor);

    // 거리 표시 줄
    for (const d of [5, 10, 15, 20, 25]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.08), new THREE.MeshStandardMaterial({ color: 0xf4efe3, roughness: 0.9 }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.004, -1 - d);
      line.receiveShadow = true;
      S.add(line);
      const tag = canvasTex(256, 128, (x) => {
        x.fillStyle = 'rgba(0,0,0,0)'; x.clearRect(0, 0, 256, 128);
        x.fillStyle = '#f4efe3'; x.font = '700 92px "Chakra Petch", Arial, sans-serif'; x.textAlign = 'center';
        x.fillText(d + 'm', 128, 100);
      });
      for (const sx of [-5.6, 5.6]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshStandardMaterial({ map: tag, transparent: true, roughness: 0.9 }));
        p.rotation.x = -Math.PI / 2;
        p.position.set(sx, 0.005, -1 - d + 0.5);
        S.add(p);
      }
    }

    // 사대 탁자와 칸막이
    const wood = new THREE.MeshStandardMaterial({ color: 0x9b7650, roughness: 0.78 });
    const paint = new THREE.MeshStandardMaterial({ color: 0x9fb1b4, roughness: 0.85 });
    const steelDark = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.55, metalness: 0.5 });
    const box = (w, h, d, m, x, y, z) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      o.castShadow = o.receiveShadow = true;
      S.add(o);
      this.shootables.push(o);
      return o;
    };
    const bz = (BENCH.z0 + BENCH.z1) / 2, bd = BENCH.z1 - BENCH.z0;
    box(15, 0.07, bd, wood, 0, BENCH.top - 0.035, bz);
    box(15, 0.9, 0.05, wood, 0, 0.45, BENCH.z0 + 0.06);
    for (const x of [-7.2, -3.6, 0, 3.6, 7.2]) box(0.08, 0.93, bd - 0.1, steelDark, x, 0.465, bz);
    for (const x of [-5.4, -1.8, 1.8, 5.4]) {
      box(0.05, 0.85, 0.7, paint, x, 1.45, bz - 0.05);
      box(0.07, 0.05, 0.7, steelDark, x, 1.9, bz - 0.05);
    }
    // 지붕 차양
    box(16, 0.12, 3.6, new THREE.MeshStandardMaterial({ color: 0xc9cfd3, roughness: 0.8 }), 0, 3.4, 0.9);
    for (const x of [-7.6, 7.6]) for (const z of [-1.2, 2.0]) box(0.14, 3.3, 0.14, steelDark, x, 1.65, z);

    // 흙 둔덕(뒤·옆)
    const berm = new THREE.MeshStandardMaterial({ color: 0xbfa173, roughness: 1 });
    const b1 = box(60, 9, 8, berm, 0, 2.2, -46);
    b1.rotation.x = -0.35;
    for (const sx of [-1, 1]) {
      const b = box(5, 4, 46, berm, sx * 17, 1.2, -22);
      b.rotation.z = sx * 0.45;
    }
    // 멀리 블록 나무
    const leaf = new THREE.MeshStandardMaterial({ color: 0x6f9a55, roughness: 0.9 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x6b5139, roughness: 0.9 });
    for (let i = 0; i < 26; i++) {
      const x = rnd(-60, 60), z = rnd(-75, -55);
      const h = rnd(3, 6);
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.5), bark);
      t.position.set(x, h / 2 + 2, z);
      const l = new THREE.Mesh(new THREE.BoxGeometry(rnd(2.5, 4), rnd(2.5, 4), rnd(2.5, 4)), leaf);
      l.position.set(x, h + 2.6, z);
      l.rotation.y = rnd(0, 1);
      S.add(t, l);
    }
    // 상자 몇 개
    const crate = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.85 });
    box(0.8, 0.8, 0.8, crate, -6.2, 0.4, -6);
    box(0.8, 0.8, 0.8, crate, -6.1, 1.2, -6.1).rotation.y = 0.3;
    box(1.0, 0.6, 0.7, crate, 6.4, 0.3, -9);
    const barrelM = new THREE.MeshStandardMaterial({ color: 0x4d6f8a, roughness: 0.55, metalness: 0.3 });
    for (const [x, z] of [[5.6, -5], [6.3, -5.4]]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 20), barrelM);
      b.position.set(x, 0.45, z);
      b.castShadow = b.receiveShadow = true;
      S.add(b);
      this.shootables.push(b);
    }

    // 강철 표적
    const plateM = new THREE.MeshStandardMaterial({ color: 0xece6d8, roughness: 0.55, metalness: 0.15 });
    const postM = new THREE.MeshStandardMaterial({ color: 0x7a5b3b, roughness: 0.85 });
    const specs = [
      [-2.4, -7, 'round', 0.22], [0, -9.5, 'rect', 0.5], [2.4, -7, 'round', 0.22],
      [-4.2, -14, 'rect', 0.6], [1.2, -16, 'round', 0.26], [4.4, -13, 'round', 0.2],
      [-1.6, -22, 'rect', 0.62], [3.4, -26, 'round', 0.3],
    ];
    for (const [x, z, kind, s] of specs) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const hingeY = kind === 'rect' ? 1.55 : 1.4;
      const pw = kind === 'rect' ? s * 0.62 : s * 2;
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, hingeY + 0.08, 0.09), postM);
        post.position.set(sx * (pw / 2 + 0.12), (hingeY + 0.08) / 2, 0);
        post.castShadow = post.receiveShadow = true;
        g.add(post);
        this.shootables.push(post);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, pw + 0.32, 10), steelDark);
      bar.rotation.z = Math.PI / 2;
      bar.position.y = hingeY;
      g.add(bar);
      const pivot = new THREE.Group();
      pivot.position.y = hingeY;
      g.add(pivot);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.012), steelDark);
      strap.position.y = -0.08;
      pivot.add(strap);
      let plate;
      if (kind === 'round') {
        plate = new THREE.Mesh(new THREE.CylinderGeometry(s, s, 0.012, 40), plateM);
        plate.rotation.x = Math.PI / 2;
        plate.position.y = -0.16 - s;
      } else {
        const sh = new THREE.Shape();
        const w = s * 0.31, h = s;
        sh.moveTo(-w * 0.55, 0); sh.lineTo(w * 0.55, 0); sh.lineTo(w * 0.55, -h * 0.22); sh.lineTo(w, -h * 0.32);
        sh.lineTo(w, -h); sh.lineTo(-w, -h); sh.lineTo(-w, -h * 0.32); sh.lineTo(-w * 0.55, -h * 0.22); sh.closePath();
        const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false });
        geo.translate(0, 0, -0.006);
        plate = new THREE.Mesh(geo, plateM);
        plate.position.y = -0.14;
      }
      plate.castShadow = plate.receiveShadow = true;
      pivot.add(plate);
      g.rotation.y = rnd(-0.08, 0.08);
      S.add(g);
      const P = { pivot, plate, a: 0, w: 0, size: s, x, z, flash: 0, mat: null };
      plate.material = plateM.clone();
      P.mat = plate.material;
      plate.userData.plate = P;
      this.plates.push(P);
      this.shootables.push(plate);
    }

    // 공용 재질과 텍스처
    this.casingGeo = buildCasingGeometry();
    this.holeTex = canvasTex(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(10,8,6,1)'); g.addColorStop(0.28, 'rgba(25,20,15,0.95)');
      g.addColorStop(0.5, 'rgba(60,50,40,0.45)'); g.addColorStop(1, 'rgba(60,50,40,0)');
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    });
    this.splatTex = canvasTex(64, 64, (x) => {
      x.translate(32, 32);
      for (let i = 0; i < 9; i++) {
        x.rotate(rnd(0.5, 0.9));
        x.fillStyle = `rgba(120,124,128,${rnd(0.5, 0.9)})`;
        x.beginPath(); x.ellipse(rnd(4, 12), 0, rnd(6, 16), rnd(1.5, 3.5), 0, 0, Math.PI * 2); x.fill();
      }
      x.fillStyle = 'rgba(90,92,96,1)'; x.beginPath(); x.arc(0, 0, 7, 0, 7); x.fill();
    });
    this.glowTex = canvasTex(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    });
    this.wLight = new THREE.PointLight(0xffb060, 0, 7, 2);
    S.add(this.wLight);
  }

  // 사격 판정: 맞은 곳에 탄흔·불꽃, 강철 표적이면 흔들고 '땡'
  shoot(origin, dir, sfx) {
    const rc = new THREE.Raycaster(origin, dir, 0.05, 200);
    const hit = rc.intersectObjects(this.shootables, false)[0];
    if (!hit) return null;
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    if (n.dot(dir) > 0) n.negate();
    const P = hit.object.userData.plate;
    this.decal(hit.object, hit.point, n, P ? this.splatTex : this.holeTex, P ? 0.034 : 0.022);
    if (P) {
      P.w += 2.6 + Math.random() * 0.8;
      P.flash = 1;
      this.sparks(hit.point, n, dir);
      const dist = hit.distance;
      sfx?.('ding', { vol: Math.min(1, 6 / dist) * 0.9, delay: dist / 343, rate: 0.85 + (0.28 - P.size) * 1.6, pan: Math.max(-1, Math.min(1, P.x / 6)) });
    } else {
      this.dust(hit.point, n);
      sfx?.('impact', { vol: Math.min(1, 4 / hit.distance) * 0.6, delay: hit.distance / 343 });
    }
    return { point: hit.point, plate: !!P, dist: hit.distance };
  }

  decal(obj, p, n, tex, size) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 0.9 })
    );
    m.position.copy(p).addScaledVector(n, 0.0015);
    m.lookAt(p.clone().add(n));
    m.rotateZ(Math.random() * Math.PI * 2);
    this.scene.add(m);
    obj.attach(m);
    this.decals.push(m);
    if (this.decals.length > 90) {
      const o = this.decals.shift();
      o.parent.remove(o);
      o.geometry.dispose(); o.material.dispose();
    }
  }

  particle(pos, vel, o) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: o.color, transparent: true, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: o.op ?? 1, fog: true }));
    m.position.copy(pos);
    m.scale.setScalar(o.size);
    this.scene.add(m);
    this.parts.push({ m, vel, life: o.life, age: 0, grow: o.grow || 0, g: o.g ?? -9.8, drag: o.drag ?? 0, op: o.op ?? 1, size: o.size });
  }
  sparks(p, n, dir) {
    const r = dir.clone().reflect(n);
    for (let i = 0; i < 10; i++) {
      const v = r.clone().multiplyScalar(rnd(2, 6)).add(new THREE.Vector3(rnd(-2, 2), rnd(-1, 3), rnd(-2, 2)));
      this.particle(p, v, { color: 0xffc068, size: rnd(0.025, 0.05), life: rnd(0.12, 0.3), add: true });
    }
    this.particle(p, new THREE.Vector3(), { color: 0xffe2a8, size: 0.32, life: 0.06, add: true, g: 0 });
  }
  dust(p, n) {
    for (let i = 0; i < 6; i++) {
      const v = n.clone().multiplyScalar(rnd(0.4, 1.4)).add(new THREE.Vector3(rnd(-0.4, 0.4), rnd(0, 0.6), rnd(-0.4, 0.4)));
      this.particle(p, v, { color: 0xa8957a, size: rnd(0.05, 0.1), life: rnd(0.5, 0.9), grow: 0.35, g: -1.5, drag: 2.5, op: 0.55 });
    }
  }
  smoke(p, vel) {
    for (let i = 0; i < 3; i++) {
      const v = vel.clone().multiplyScalar(rnd(0.2, 0.5)).add(new THREE.Vector3(rnd(-0.06, 0.06), rnd(0.1, 0.3), rnd(-0.06, 0.06)));
      this.particle(p, v, { color: 0xd8d8d8, size: rnd(0.04, 0.08), life: rnd(0.9, 1.5), grow: 0.22, g: 0.15, drag: 1.8, op: 0.16 });
    }
  }
  muzzleLight(p) {
    this.wLight.position.copy(p);
    this.wLight.intensity = 5;
  }

  spawnCasing(p, v, def) {
    this.casingGeos ||= {};
    const geo = def ? (this.casingGeos[def.id] ||= def.casingGeometry()) : this.casingGeo;
    const m = new THREE.Mesh(geo, MAT.brass);
    m.castShadow = true;
    m.position.copy(p);
    m.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
    this.scene.add(m);
    this.casings.push({ m, v: v.clone(), w: new THREE.Vector3(rnd(-25, 25), rnd(-25, 25), rnd(-40, 40)), bounces: 0, rest: false, age: 0 });
    if (this.casings.length > 140) {
      const c = this.casings.shift();
      this.scene.remove(c.m);
    }
  }
  spawnMag(p, yaw, def) {
    const m = def ? def.buildMag() : buildMag();
    m.userData.round.visible = false;
    m.position.set(p.x, 0.013, p.z);
    m.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
    m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(m);
    this.mags.push(m);
    if (this.mags.length > 14) this.scene.remove(this.mags.shift());
  }

  update(dt, sfx) {
    // 표적 흔들림(감쇠 진자)
    for (const P of this.plates) {
      const k = 38 / (0.6 + P.size * 2), c = 1.6;
      P.w += (-k * P.a - c * P.w) * dt;
      P.a += P.w * dt;
      P.pivot.rotation.x = P.a;
      P.flash = Math.max(0, P.flash - dt * 6);
      P.mat.emissive.setRGB(P.flash * 0.6, P.flash * 0.45, P.flash * 0.2);
    }
    // 탄피
    for (const c of this.casings) {
      if (c.rest) continue;
      c.age += dt;
      c.v.y -= 9.8 * dt;
      c.v.multiplyScalar(1 - 0.15 * dt);
      const m = c.m;
      m.position.addScaledVector(c.v, dt);
      m.rotation.x += c.w.x * dt; m.rotation.y += c.w.y * dt; m.rotation.z += c.w.z * dt;
      let floorY = 0.005;
      const p = m.position;
      if (p.z > BENCH.z0 && p.z < BENCH.z1 && Math.abs(p.x) < 7.5 && p.y > BENCH.top - 0.05) floorY = BENCH.top + 0.005;
      if (p.y < floorY) {
        p.y = floorY;
        if (c.v.y < -0.4) {
          const vol = Math.min(1, -c.v.y / 3.5) * (c.bounces === 0 ? 0.55 : 0.32);
          sfx?.('casing', { vol, pan: 0.3 });
          c.bounces++;
        }
        c.v.y = -c.v.y * 0.32;
        c.v.x *= 0.55; c.v.z *= 0.55;
        c.w.multiplyScalar(0.45);
        if (Math.abs(c.v.y) < 0.25 && c.v.lengthSq() < 0.09) {
          c.rest = true;
          m.rotation.set(0, m.rotation.y, 0);
          p.y = floorY;
        }
      }
    }
    // 입자
    for (const q of this.parts) {
      q.age += dt;
      q.vel.y += q.g * dt;
      if (q.drag) q.vel.multiplyScalar(Math.max(0, 1 - q.drag * dt));
      q.m.position.addScaledVector(q.vel, dt);
      const f = q.age / q.life;
      q.m.material.opacity = q.op * (1 - f) * (1 - f);
      q.m.scale.setScalar(q.size + q.grow * q.age);
    }
    const dead = this.parts.filter((q) => q.age >= q.life);
    for (const q of dead) { this.scene.remove(q.m); q.m.material.dispose(); }
    if (dead.length) this.parts = this.parts.filter((q) => q.age < q.life);
    this.wLight.intensity = Math.max(0, this.wLight.intensity - dt * 80);
  }
}
