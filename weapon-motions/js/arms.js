// 로블록스풍 직육면체 팔. 팔꿈치 없이 긴 상자 하나가 손끝에서 어깨 쪽으로 뻗는다.
// 원점은 손끝 면의 중심, +Z가 어깨 방향. 손(피부)과 소매 두 덩어리로 칠한다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const ARM = { w: 0.066, len: 0.95, hand: 0.105 };

export const PALETTES = [
  { name: '기본', skin: 0xc58a62, sleeve: 0x2b3a55, cuff: 0x22304a },
  { name: '클래식', skin: 0xf3c94a, sleeve: 0x2f6fd0, cuff: 0x285fb4 },
  { name: '장갑', skin: 0x2a2b2e, sleeve: 0x55603f, cuff: 0x434c31 },
];

// 팔 상자의 기준 축: z = 어깨 쪽, y = up을 z에 수직으로 맞춘 것(그다음 roll만큼 돌림)
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
export function armQuat(dir, up, roll, out = new THREE.Quaternion()) {
  const z = _z.copy(dir).normalize();
  const y = _y.copy(up).addScaledVector(z, -up.dot(z));
  if (y.lengthSq() < 1e-8) y.set(0, 1, 0).addScaledVector(z, -z.y);
  y.normalize();
  if (roll) y.applyAxisAngle(z, (roll * Math.PI) / 180);
  const x = _x.crossVectors(y, z).normalize();
  _m.makeBasis(x, y, z);
  return out.setFromRotationMatrix(_m);
}

export class Arm {
  constructor(side) {
    this.side = side;
    this.g = new THREE.Group();
    this.g.name = side + 'Arm';
    this.skin = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0 });
    this.sleeve = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0 });
    this.cuff = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
    const { w, len, hand } = ARM;
    const hg = new RoundedBoxGeometry(w, w, hand, 3, 0.0065);
    hg.translate(0, 0, hand / 2);
    const cuffLen = 0.03;
    const cg = new RoundedBoxGeometry(w * 1.08, w * 1.08, cuffLen, 3, 0.006);
    cg.translate(0, 0, hand + cuffLen / 2 - 0.002);
    const sg = new RoundedBoxGeometry(w * 1.04, w * 1.04, len - hand - cuffLen, 3, 0.007);
    sg.translate(0, 0, hand + cuffLen + (len - hand - cuffLen) / 2 - 0.004);
    for (const [geo, mat] of [[hg, this.skin], [cg, this.cuff], [sg, this.sleeve]]) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = m.receiveShadow = true;
      this.g.add(m);
    }
    this.setPalette(PALETTES[0]);
  }
  setPalette(p) {
    this.skin.color.setHex(p.skin);
    this.sleeve.color.setHex(p.sleeve);
    this.cuff.color.setHex(p.cuff);
  }
  // pos: 손끝 중심, dir: 어깨 쪽 방향, up: 손등 방향의 기준, roll: 팔 축 회전(도)
  pose(pos, dir, up, roll = 0) {
    armQuat(dir, up, roll, this.g.quaternion);
    this.g.position.copy(pos);
  }
}
