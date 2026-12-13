// 다른 플레이어 모습: 큐브 테마의 각진 아바타 + 이름표
import * as THREE from 'three';
import type { V3 } from '../../../shared/math';
import { viewport } from '../dom';

interface Av {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  gun: THREE.Mesh;
  sword: THREE.Mesh;
  tag: HTMLDivElement;
  hpBar: HTMLDivElement;
  walk: number;
  last: THREE.Vector3;
  speed: number;
  swing: number;
}

const tmp = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();

export class Avatars {
  private map = new Map<number, Av>();
  private scene: THREE.Scene;
  private layer: HTMLElement;
  private bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a3142, metalness: 0.6, roughness: 0.35 });

  constructor(scene: THREE.Scene, layer: HTMLElement) {
    this.scene = scene;
    this.layer = layer;
  }

  private create(id: number, name: string): Av {
    const hue = (id * 0.61803) % 1;
    const accent = new THREE.Color().setHSL(hue, 0.85, 0.6);
    const glow = new THREE.MeshBasicMaterial({ color: accent.clone().multiplyScalar(2.5) });
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      o.castShadow = true;
      return o;
    };
    body.add(box(0.62, 0.72, 0.36, this.bodyMat, 0, 1.12, 0));
    body.add(box(0.64, 0.06, 0.38, glow, 0, 1.3, 0));
    body.add(box(0.22, 0.22, 0.05, glow, 0, 1.1, -0.19));
    const head = new THREE.Group();
    head.position.set(0, 1.6, 0);
    head.add(box(0.42, 0.42, 0.42, this.bodyMat, 0, 0, 0));
    head.add(box(0.36, 0.08, 0.04, glow, 0, 0.03, -0.215));
    body.add(head);
    const legL = box(0.22, 0.76, 0.24, this.bodyMat, -0.16, 0.38, 0);
    const legR = box(0.22, 0.76, 0.24, this.bodyMat, 0.16, 0.38, 0);
    legL.geometry.translate(0, -0.38, 0);
    legR.geometry.translate(0, -0.38, 0);
    legL.position.y = legR.position.y = 0.76;
    body.add(legL, legR);
    const gun = box(0.1, 0.12, 0.6, this.bodyMat, 0.38, 1.15, -0.3);
    gun.add(box(0.11, 0.02, 0.5, glow, 0, 0.07, 0));
    const sword = box(0.04, 1.0, 0.06, new THREE.MeshBasicMaterial({ color: accent.clone().multiplyScalar(4) }), 0.4, 1.4, -0.2);
    body.add(gun, sword);
    this.scene.add(root);

    const tag = document.createElement('div');
    tag.className = 'nametag';
    tag.innerHTML = `<span></span><i><b></b></i>`;
    (tag.firstChild as HTMLElement).textContent = name;
    tag.style.setProperty('--accent', `#${accent.getHexString()}`);
    this.layer.appendChild(tag);
    return { root, body, head, legL, legR, gun, sword, tag, hpBar: tag.querySelector('b') as HTMLDivElement, walk: 0, last: new THREE.Vector3(), speed: 0, swing: 0 };
  }

  ensure(id: number, name: string) {
    if (!this.map.has(id)) this.map.set(id, this.create(id, name));
    else (this.map.get(id)!.tag.firstChild as HTMLElement).textContent = name;
  }

  remove(id: number) {
    const a = this.map.get(id);
    if (!a) return;
    this.scene.remove(a.root);
    a.tag.remove();
    this.map.delete(id);
  }

  ids() {
    return [...this.map.keys()];
  }

  place(id: number, feet: V3, up: V3, look: V3, o: { alive: boolean; melee: boolean; attacked: boolean; hp: number }, dt: number) {
    const a = this.map.get(id);
    if (!a) return;
    a.root.visible = o.alive;
    a.tag.style.display = o.alive ? '' : 'none';
    if (!o.alive) return;
    const pos = tmp.set(...feet);
    a.speed = a.speed * 0.8 + (pos.distanceTo(a.last) / Math.max(dt, 1e-3)) * 0.2;
    a.last.copy(pos);
    a.root.position.copy(pos);
    // 위 방향 = 서 있는 면의 법선, 앞 = 시선을 그 평면에 투영
    const U = new THREE.Vector3(...up).normalize();
    const L = new THREE.Vector3(...look);
    const F = L.clone().addScaledVector(U, -L.dot(U));
    if (F.lengthSq() < 1e-4) F.set(0, 0, -1);
    F.normalize();
    const X = new THREE.Vector3().crossVectors(U, F.clone().negate()).normalize();
    m4.makeBasis(X, U, F.clone().negate());
    a.root.quaternion.setFromRotationMatrix(m4);
    // 고개: 위아래 시선
    const pitch = Math.asin(Math.max(-1, Math.min(1, L.dot(U))));
    a.head.rotation.x = pitch;
    // 걷기
    const sp = Math.min(1, a.speed / 9);
    a.walk += dt * (4 + a.speed * 0.8);
    a.legL.rotation.x = Math.sin(a.walk) * 0.7 * sp;
    a.legR.rotation.x = -Math.sin(a.walk) * 0.7 * sp;
    a.body.position.y = Math.abs(Math.cos(a.walk)) * 0.05 * sp;
    a.gun.visible = !o.melee;
    a.sword.visible = o.melee;
    if (o.attacked) a.swing = 1;
    a.swing = Math.max(0, a.swing - dt * 5);
    a.sword.rotation.x = -a.swing * 2.2;
    a.gun.position.z = -0.3 + a.swing * 0.08;
    a.hpBar.style.width = `${Math.max(0, o.hp)}%`;
  }

  updateTags(cam: THREE.PerspectiveCamera) {
    const w = viewport.w;
    const h = viewport.h;
    for (const a of this.map.values()) {
      if (!a.root.visible) continue;
      tmp.copy(a.root.position).add(UP.clone().applyQuaternion(a.root.quaternion).multiplyScalar(2.3));
      const d = tmp.distanceTo(cam.position);
      tmp.project(cam);
      if (tmp.z > 1 || d > 120) {
        a.tag.style.display = 'none';
        continue;
      }
      a.tag.style.display = '';
      const x = (tmp.x * 0.5 + 0.5) * w;
      const y = (-tmp.y * 0.5 + 0.5) * h;
      a.tag.style.transform = `translate(-50%,-100%) translate(${x}px,${y}px) scale(${Math.max(0.6, Math.min(1, 30 / d))})`;
    }
  }
}
