// 효과: 총알 궤적, 벽 탄흔, 탄피·탄창, 충격파 고리, 주울 것(탄약·체력 큐브), 빛 번쩍임.
import * as THREE from 'three';

const rnd = (a, b) => a + Math.random() * (b - a);

export class Fx {
  constructor(scene, map, audio) {
    this.scene = scene; this.map = map; this.audio = audio;
    // 궤적: 짧게 빛나는 선
    this.tracers = [];
    const tm = new THREE.LineBasicMaterial({ color: new THREE.Color(1, 0.85, 0.55).multiplyScalar(3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 14; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const l = new THREE.Line(g, tm.clone());
      l.frustumCulled = false; l.visible = false;
      scene.add(l);
      this.tracers.push({ l, t: 9 });
    }
    this.ti = 0;
    // 탄흔
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.35, 'rgba(10,8,12,.9)'); gr.addColorStop(0.5, 'rgba(255,140,60,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const dt = new THREE.CanvasTexture(c); dt.colorSpace = THREE.SRGBColorSpace;
    this.decalMat = new THREE.MeshBasicMaterial({ map: dt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.decalGeo = new THREE.PlaneGeometry(0.13, 0.13);
    this.decals = []; this.di = 0;
    // 빛: 총구, 번쩍임(코어 폭발)
    this.muzzle = new THREE.PointLight(0xffb15a, 0, 9, 1.8);
    this.pop = new THREE.PointLight(0xff6a2a, 0, 16, 1.6);
    scene.add(this.muzzle, this.pop);
    // 충격파
    this.waves = [];
    // 탄피·탄창
    this.bits = [];
    this.brass = new THREE.MeshStandardMaterial({ color: 0xc9a046, metalness: 0.9, roughness: 0.28 });
    this.casingGeo = {};
    // 주울 것
    this.pickups = [];
    this.pkGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    this.pkMat = {
      ammo: new THREE.MeshStandardMaterial({ color: 0x0a2a10, emissive: new THREE.Color(0.36, 1, 0.42), emissiveIntensity: 2.2, roughness: 0.4 }),
      hp: new THREE.MeshStandardMaterial({ color: 0x2a0a1a, emissive: new THREE.Color(1, 0.25, 0.6), emissiveIntensity: 2.2, roughness: 0.4 }),
    };
  }

  tracer(a, b) {
    const T = this.tracers[this.ti++ % this.tracers.length];
    const p = T.l.geometry.attributes.position;
    // 총구 쪽 끝은 조금 앞에서 시작해 화면을 가로지르지 않게
    const d = b.clone().sub(a); const L = d.length();
    const s = a.clone().addScaledVector(d, Math.min(0.6, 1.5 / Math.max(L, 0.01)));
    p.setXYZ(0, s.x, s.y, s.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
    T.l.visible = true; T.t = 0;
  }
  decal(p, n) {
    let D = this.decals[this.di % 90];
    if (!D) { D = new THREE.Mesh(this.decalGeo, this.decalMat); this.scene.add(D); this.decals.push(D); }
    this.di++;
    D.position.copy(p).addScaledVector(n, 0.012);
    D.lookAt(p.clone().add(n));
    D.rotateZ(Math.random() * 6);
    D.scale.setScalar(rnd(0.7, 1.2));
  }
  flashMuzzle(p, k = 1) { this.muzzle.position.copy(p); this.muzzle.intensity = 9 * k; }
  boom(p, color, k = 1) { this.pop.position.copy(p); this.pop.color.set(color); this.pop.intensity = 28 * k; }

  shockwave(p, R, color) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    m.position.copy(p).add(new THREE.Vector3(0, 0.05, 0));
    this.scene.add(m);
    this.waves.push({ m, t: 0, R });
  }

  // 탄피(뷰모델에서 받은 월드 위치·속도)
  casing(p, v, def) {
    if (!this.casingGeo[def.id]) this.casingGeo[def.id] = def.casingGeometry();
    const m = new THREE.Mesh(this.casingGeo[def.id], this.brass);
    m.position.copy(p); m.castShadow = false;
    this.scene.add(m);
    this.addBit(m, v, 0.012, 7, 'casing');
  }
  mag(p, yaw, def) {
    const m = def.buildMag();
    m.position.copy(p); m.rotation.set(rnd(-0.3, 0.3), yaw, rnd(-0.4, 0.4));
    m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(m);
    this.addBit(m, new THREE.Vector3(rnd(-0.3, 0.3), -0.5, rnd(-0.3, 0.3)), 0.03, 14, 'mag');
  }
  addBit(m, v, r, life, kind) {
    this.bits.push({ m, v: v.clone(), w: new THREE.Vector3(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), r, life, t: 0, kind, bounces: 0, rest: false });
    if (this.bits.length > 60) { const b = this.bits.shift(); this.scene.remove(b.m); }
  }

  drop(kind, p) {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(this.pkGeo, this.pkMat[kind]);
      m.position.set((i % 2) * 0.17 - 0.085, ((i / 2) | 0) * 0.17, 0);
      g.add(m);
    }
    g.position.copy(p);
    this.scene.add(g);
    this.pickups.push({ g, kind, t: 0, v: new THREE.Vector3(rnd(-1.5, 1.5), rnd(3, 5), rnd(-1.5, 1.5)), y0: 0 });
  }

  update(dt, player, onPick) {
    for (const T of this.tracers) {
      if (!T.l.visible) continue;
      T.t += dt;
      T.l.material.opacity = Math.max(0, 1 - T.t / 0.07);
      if (T.t > 0.07) T.l.visible = false;
    }
    this.muzzle.intensity *= Math.exp(-dt * 40);
    this.pop.intensity *= Math.exp(-dt * 6);
    for (const w of this.waves) {
      w.t += dt;
      const u = w.t / 0.45;
      w.m.scale.setScalar(0.3 + u * w.R);
      w.m.material.opacity = Math.max(0, 1 - u);
    }
    this.waves = this.waves.filter((w) => { if (w.t > 0.45) { this.scene.remove(w.m); w.m.geometry.dispose(); w.m.material.dispose(); return false; } return true; });
    // 탄피·탄창
    for (const b of this.bits) {
      b.t += dt;
      if (!b.rest) {
        b.v.y -= 13 * dt;
        b.m.position.addScaledVector(b.v, dt);
        b.m.rotation.x += b.w.x * dt; b.m.rotation.y += b.w.y * dt; b.m.rotation.z += b.w.z * dt;
        const fl = this.map.heightAt(b.m.position.x, b.m.position.z);
        if (fl > b.m.position.y + 0.3) { b.v.x *= -0.3; b.v.z *= -0.3; }
        else if (b.m.position.y < fl + b.r) {
          b.m.position.y = fl + b.r;
          if (b.v.y < -1 && b.bounces < 3) {
            if (b.kind === 'casing') this.audio.play('casing', { pos: b.m.position, vol: 0.35 / (b.bounces + 1), rate: rnd(1.1, 1.4) });
            else this.audio.play('chip0', { pos: b.m.position, vol: 0.4, rate: 0.6 });
          }
          b.bounces++;
          b.v.y *= -0.35; b.v.x *= 0.6; b.v.z *= 0.6; b.w.multiplyScalar(0.5);
          if (Math.abs(b.v.y) < 0.6) { b.rest = true; b.m.rotation.x = Math.PI / 2 * (b.kind === 'casing' ? 1 : 0); b.m.rotation.z = b.kind === 'casing' ? 0 : Math.PI / 2; }
        }
      }
      if (b.t > b.life) b.m.scale.setScalar(Math.max(0.001, 1 - (b.t - b.life) / 0.5));
    }
    this.bits = this.bits.filter((b) => { if (b.t > b.life + 0.5) { this.scene.remove(b.m); return false; } return true; });
    // 주울 것: 튀어 오른 뒤 떠서 돌고, 가까이 가면 끌려온다
    for (const k of this.pickups) {
      k.t += dt;
      const g = k.g;
      const fl = this.map.floorAt(g.position.x, g.position.z, 0.1, g.position.y + 0.3);
      if (k.t < 1.2) {
        k.v.y -= 13 * dt;
        g.position.addScaledVector(k.v, dt);
        if (g.position.y < fl + 0.35) { g.position.y = fl + 0.35; k.v.y *= -0.4; k.v.x *= 0.6; k.v.z *= 0.6; }
        k.y0 = g.position.y;
      } else {
        g.position.y = fl + 0.5 + Math.sin(k.t * 3) * 0.08;
      }
      g.rotation.y += dt * 2.2; g.rotation.x = Math.sin(k.t * 1.3) * 0.3;
      const d = g.position.distanceTo(player.center);
      if (d < 3.2 && k.t > 0.5) g.position.lerp(player.center, Math.min(1, dt * (5 - d)));
      if (d < 0.75 && k.t > 0.4) { k.got = onPick(k.kind); }
      if (k.t > 20) g.scale.setScalar(Math.max(0.01, 1 - (k.t - 20) / 1));
    }
    this.pickups = this.pickups.filter((k) => { if (k.got || k.t > 21) { this.scene.remove(k.g); return false; } return true; });
  }

  clear() {
    for (const b of this.bits) this.scene.remove(b.m);
    for (const k of this.pickups) this.scene.remove(k.g);
    for (const d of this.decals) d.scale.setScalar(0.0001);
    this.bits = []; this.pickups = [];
  }
}
