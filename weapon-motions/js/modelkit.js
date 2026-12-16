// 모델링 도구: 옆모습 윤곽 압출, 단면 압출, 둥근 상자, 원기둥, CSG 빼기.
// 모든 치수는 밀리미터로 적고 미터로 바꾼다. u = 앞쪽(-Z), v = 위(+Y), x = 오른쪽.
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const MM = 0.001;
export const D2R = Math.PI / 180;

// 둥근 모서리 다각형 경로. pts: [[u, v, 반지름?], ...]
export function polyPath(path, pts) {
  const n = pts.length;
  const P = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const corner = (i) => {
    const c = P[i], a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    const r = Math.min(pts[i][2] || 0, c.distanceTo(a) / 2, c.distanceTo(b) / 2);
    return {
      c, r,
      i: c.clone().add(a.clone().sub(c).normalize().multiplyScalar(r)),
      o: c.clone().add(b.clone().sub(c).normalize().multiplyScalar(r)),
    };
  };
  const cs = P.map((_, i) => corner(i));
  path.moveTo(cs[0].o.x, cs[0].o.y);
  for (let k = 1; k <= n; k++) {
    const q = cs[k % n];
    path.lineTo(q.i.x, q.i.y);
    if (q.r > 0) path.quadraticCurveTo(q.c.x, q.c.y, q.o.x, q.o.y);
  }
  return path;
}

// 옆모습 윤곽을 폭(width, mm)만큼 압출해서 총 좌표계로 돌린다.
export function extrude(pts, width, bevel, holes = [], x = 0) {
  const shape = polyPath(new THREE.Shape(), pts);
  for (const h of holes) shape.holes.push(polyPath(new THREE.Path(), h));
  const depth = Math.max(0.2, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 10,
  });
  g.translate(0, 0, -depth / 2 + x);
  g.rotateY(Math.PI / 2);
  g.scale(MM, MM, MM);
  return g;
}

// 축 정렬 상자(mm). x: 좌우, v: 위아래, u: 앞뒤
export function boxMM(x0, x1, v0, v1, u0, u1) {
  const g = new THREE.BoxGeometry((x1 - x0) * MM, (v1 - v0) * MM, (u1 - u0) * MM);
  g.translate(((x0 + x1) / 2) * MM, ((v0 + v1) / 2) * MM, (-(u0 + u1) / 2) * MM);
  return g;
}
export function rboxMM(x0, x1, v0, v1, u0, u1, r) {
  const g = new RoundedBoxGeometry((x1 - x0) * MM, (v1 - v0) * MM, (u1 - u0) * MM, 2, r * MM);
  g.translate(((x0 + x1) / 2) * MM, ((v0 + v1) / 2) * MM, (-(u0 + u1) / 2) * MM);
  return g;
}
// u축(앞뒤)을 따라 놓인 원기둥
export function cylU(r, v, u0, u1, seg = 28, x = 0) {
  const g = new THREE.CylinderGeometry(r * MM, r * MM, (u1 - u0) * MM, seg);
  g.rotateX(Math.PI / 2);
  g.translate(x * MM, v * MM, (-(u0 + u1) / 2) * MM);
  return g;
}

const ev = new Evaluator();
ev.attributes = ['position', 'normal'];
ev.useGroups = false;
function strip(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return g.index ? g.toNonIndexed() : g;
}
export function carve(base, cutters) {
  let a = new Brush(strip(base));
  a.updateMatrixWorld();
  for (const c of cutters) {
    const b = new Brush(strip(c));
    b.updateMatrixWorld();
    a = ev.evaluate(a, b, SUBTRACTION);
  }
  return a.geometry;
}

// 단면(x, v)을 u0~u1 구간으로 앞뒤 방향으로 압출한다(총열 덮개 같은 긴 부품용).
export function extrudeU(pts, u0, u1, bevel, holes = []) {
  const shape = polyPath(new THREE.Shape(), pts);
  for (const h of holes) shape.holes.push(polyPath(new THREE.Path(), h));
  const depth = Math.max(0.2, u1 - u0 - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  g.translate(0, 0, -depth / 2 - (u0 + u1) / 2);
  g.scale(MM, MM, MM);
  return g;
}
// 여러 자르개를 하나로 합친다(빼기 한 번으로 끝내려고)
export function merge(list) {
  return mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
}

export function mesh(g, m) {
  const o = new THREE.Mesh(g, m);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

