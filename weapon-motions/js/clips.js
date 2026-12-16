// 권총 키프레임 동작: 꺼내기, 넣기, 재장전(전술/빈 탄창), 점검.
//
// gun   : 카메라 기준 위치 오프셋(m) + 회전(도) [px,py,pz, 피치(+총구 위), 요(+총구 왼쪽), 롤(+윗면 왼쪽)]
// cam   : 카메라 회전 오프셋(도)
// lh    : 왼손 끝 위치(총 로컬)
// lhDir : 왼팔이 뻗는 방향(총 로컬), lhDirW: 어깨를 향한 기본 방향과 섞는 비율
// slide : 손으로 슬라이드를 잡고 있는 동안의 슬라이드 위치(0 = 닫힘, 1 = 뒤로 멈춤)
// events: 소리, 충격(손바닥 치기·슬라이드 놓기의 2차 반동), 탄창 상태 변화
//
// 키 사이는 dyn.js의 Track(에르미트 곡선)이 메운다. 'flat' 표시는 그 키에서 잠깐 멈추듯
// 속도를 0으로 만든다(정렬했다가 밀어 넣는 순간 등).
import * as THREE from 'three';
import { Track, add3, norm3 } from './dyn.js';
import { MAG_LEN } from './pistol.js';
import { armQuat } from './arms.js';

export const EMBED = 0.013; // 탄창 밑판이 손 상자 안으로 들어가는 깊이

export function clip(name, dur, spec) {
  const c = { name, dur, events: (spec.events || []).sort((a, b) => a.t - b.t) };
  for (const k of ['gun', 'cam', 'lh', 'lhDir', 'lhDirW', 'rhDir', 'rhDirW', 'slide']) if (spec[k]) c[k] = new Track(spec[k]);
  Object.assign(c, spec.opts || {});
  return c;
}
export const G = (t, p, r, f) => [t, [...p, ...r], f];
export const Z3 = [0, 0, 0];

export function makePistolClips(pistol) {
  const S = pistol.sockets;
  const SUP = S.support.toArray();
  const top = S.mwTop.toArray();
  const dirM = S.mwDir.toArray();
  // 탄창을 깊이 d만큼 덜 꽂았을 때 왼손 끝이 있어야 할 자리
  const ins = (d) => add3(top, dirM, MAG_LEN - EMBED + d);
  const D_INS = norm3([-0.62, -0.78, 0.42]); // 탄창을 밀어 넣을 때 팔 방향
  // 화면 기준으로 정한 팔 방향을, 그 순간 총의 회전으로 되돌려 총 로컬 방향으로 바꾼다
  const D2R = Math.PI / 180;
  const camToGun = (dir, rot) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rot[0] + 0.5) * D2R, (rot[1] + 3.5) * D2R, (rot[2] - 1.5) * D2R, 'YXZ'));
    return new THREE.Vector3(...dir).normalize().applyQuaternion(q.invert()).toArray();
  };
  const RACK_ROT = [10, -42, 12];
  const D_RACK = camToGun([-0.88, -0.4, 0.25], RACK_ROT); // 위에서 슬라이드를 잡을 때 팔 방향
  const D_PC = camToGun([-0.8, -0.48, 0.34], [7, -38, 25]); // 점검 때
  const GRAB = S.slideGrab.toArray();
  const GRAB_LOCKED = add3(GRAB, [0, 0, pistol.slideTravel]);
  const BELT = [-0.11, -0.34, 0.1];
  const D_RW = norm3([0.62, 0.1, 0.78]); // 재장전 때 오른팔: 손잡이 밑이 보이게 옆으로 비킨다

  // 손에 든 탄창의 상대 자세: 끼운 순간 손과 탄창의 관계를 그대로 고정한다.
  const handSeat = new THREE.Matrix4().compose(
    new THREE.Vector3(...ins(0)),
    armQuat(new THREE.Vector3(...D_INS), new THREE.Vector3(0, 1, 0), 0),
    new THREE.Vector3(1, 1, 1)
  );
  const magSeat = new THREE.Matrix4().compose(
    pistol.magwell.position, pistol.magwell.quaternion, new THREE.Vector3(1, 1, 1)
  );
  const magInHand = handSeat.clone().invert().multiply(magSeat);

  const draw = clip('draw', 0.62, {
    gun: [
      G(0, [0.03, -0.21, 0.07], [-55, -8, -30]),
      G(0.16, [0.02, -0.075, 0.03], [-20, -3, -11]),
      G(0.3, [0, 0.006, -0.004], [4, 1, 2.5]),
      G(0.44, [0, -0.0015, 0.001], [-1.2, 0, -0.6]),
      G(0.62, Z3, Z3),
    ],
    cam: [[0, Z3], [0.26, [-0.4, 0, 0.3]], [0.62, Z3]],
    lh: [[0, add3(SUP, [-0.05, -0.24, 0.13])], [0.22, add3(SUP, [-0.02, -0.07, 0.04])], [0.38, add3(SUP, [0, 0.004, -0.002])], [0.5, SUP], [0.62, SUP]],
    events: [{ t: 0, type: 'show' }, { t: 0.0, type: 'sound', name: 'draw' }, { t: 0.31, type: 'kick', rot: [-35, 0, 0] }],
    opts: { blockFire: true, blockAds: true, sprintScale: 0.6 },
  });

  const holster = clip('holster', 0.45, {
    gun: [G(0, Z3, Z3), G(0.1, [0, 0.006, 0.003], [3, 0.5, 1.5]), G(0.45, [0.03, -0.22, 0.08], [-58, -8, -32])],
    cam: [[0, Z3], [0.2, [-0.3, 0, -0.2]], [0.45, Z3]],
    lh: [[0, SUP], [0.12, add3(SUP, [-0.01, -0.03, 0.02])], [0.4, add3(SUP, [-0.05, -0.25, 0.12])], [0.45, add3(SUP, [-0.05, -0.25, 0.12])]],
    events: [{ t: 0.05, type: 'sound', name: 'holster' }, { t: 0.45, type: 'hide' }],
    opts: { blockFire: true, blockAds: true, sprintScale: 0.6, keepEnd: true },
  });

  // 재장전 공통 앞부분: 탄창 빼기 → 허리에서 새 탄창 → 정렬 → 밀어 넣기 → 손바닥으로 치기
  const reloadHead = {
    gun: [
      G(0, Z3, Z3),
      G(0.1, [-0.006, 0.006, 0.004], [3, 3, -4]),
      G(0.3, [-0.066, 0.066, -0.006], [14, 22, -46]),
      G(0.55, [-0.069, 0.069, -0.005], [15, 23, -48]),
      G(0.85, [-0.072, 0.066, -0.006], [16, 24, -49]),
      G(1.02, [-0.072, 0.065, -0.006], [16, 24, -49], 'flat'),
      G(1.12, [-0.071, 0.069, -0.008], [14, 23, -46]),
    ],
    lh: [
      [0, SUP],
      [0.1, add3(SUP, [0, -0.012, 0.012])],
      [0.3, [-0.1, -0.22, 0.06]],
      [0.48, BELT],
      [0.74, add3(ins(0.065), [-0.03, -0.028, 0.022])],
      [0.92, ins(0.034), 'flat'],
      [1.06, ins(0.003)],
      [1.11, ins(-0.005)],
      [1.22, add3(ins(0.035), [-0.02, -0.02, 0.01])],
    ],
    lhDirW: [[0, 0], [0.12, 0], [0.44, 1], [1.22, 1]],
    lhDir: [[0.44, D_INS], [1.22, D_INS]],
    rhDirW: [[0, 0], [0.3, 1], [1.16, 1]],
    rhDir: [[0, D_RW], [1.16, D_RW]],
    cam: [[0, Z3], [0.3, [0.6, 0.4, -0.7]], [1.1, [0.3, 0.2, -0.6]]],
    events: [
      { t: 0.02, type: 'sound', name: 'cloth', vol: 0.5 },
      { t: 0.24, type: 'magOut' },
      { t: 0.24, type: 'kick', rot: [40, 0, -30], pos: [0, 0.05, 0] },
      { t: 0.46, type: 'magGrab' },
      { t: 0.98, type: 'sound', name: 'magIn' },
      { t: 1.1, type: 'magSeat' },
      { t: 1.1, type: 'kick', pos: [0, 0.42, 0], rot: [-110, 10, 20] },
      { t: 1.1, type: 'cam', rot: [-14, 0, 6] },
    ],
  };

  const reloadTac = clip('reloadTac', 1.78, {
    gun: [...reloadHead.gun, G(1.36, [-0.012, 0.01, 0.004], [4, 4, -6]), G(1.56, [0.001, -0.002, 0], [-0.8, -0.5, 0.4]), G(1.78, Z3, Z3)],
    lh: [...reloadHead.lh, [1.42, add3(SUP, [-0.015, -0.03, 0.025])], [1.6, SUP, 'flat'], [1.78, SUP]],
    lhDirW: [...reloadHead.lhDirW, [1.45, 0], [1.78, 0]],
    lhDir: reloadHead.lhDir,
    rhDirW: [...reloadHead.rhDirW, [1.4, 0], [1.78, 0]],
    rhDir: reloadHead.rhDir,
    cam: [...reloadHead.cam, [1.78, Z3]],
    events: reloadHead.events.slice(),
    opts: { blockFire: true, blockAds: true, sprintScale: 0.45 },
  });

  const reloadEmpty = clip('reloadEmpty', 2.3, {
    gun: [
      ...reloadHead.gun,
      G(1.32, [-0.004, 0.03, -0.02], [9, -20, 6]),
      G(1.5, [0.002, 0.026, -0.045], RACK_ROT, 'flat'),
      G(1.65, [0.006, 0.022, -0.056], [8, -40, 10]),
      G(1.9, [0.002, -0.004, 0.002], [-2, -1, -1]),
      G(2.1, [0, 0.001, 0], [0.5, 0, 0.3]),
      G(2.3, Z3, Z3),
    ],
    lh: [
      ...reloadHead.lh,
      [1.42, add3(GRAB_LOCKED, [-0.025, 0.03, -0.012])],
      [1.52, GRAB_LOCKED, 'flat'],
      [1.66, add3(GRAB_LOCKED, [0, 0.002, 0.0036])],
      [1.77, add3(GRAB_LOCKED, [-0.045, 0.03, 0.075])],
      [1.98, add3(SUP, [-0.02, -0.03, 0.03])],
      [2.14, SUP, 'flat'],
      [2.3, SUP],
    ],
    lhDirW: [...reloadHead.lhDirW, [1.42, 1], [1.72, 1], [1.88, 0.6], [2.06, 0], [2.3, 0]],
    lhDir: [[0.44, D_INS], [1.22, D_INS], [1.44, D_RACK], [1.74, D_RACK], [2.1, D_RACK]],
    rhDirW: [...reloadHead.rhDirW, [1.4, 0], [2.3, 0]],
    rhDir: reloadHead.rhDir,
    slide: [[1.52, 1.0], [1.66, 1.12]],
    cam: [...reloadHead.cam, [1.6, [0.2, 0.3, 0.4]], [2.3, Z3]],
    events: [
      ...reloadHead.events,
      { t: 1.52, type: 'slideGrab' },
      { t: 1.53, type: 'sound', name: 'grab', vol: 0.6 },
      { t: 1.68, type: 'slideRelease' },
      { t: 1.68, type: 'kick', pos: [0, 0.05, -0.5], rot: [90, -10, 35] },
      { t: 1.68, type: 'cam', rot: [10, 0, -5] },
    ],
    opts: { blockFire: true, blockAds: true, sprintScale: 0.45 },
  });

  const inspect = clip('inspect', 3.3, {
    gun: [
      G(0, Z3, Z3),
      G(0.45, [-0.075, 0.04, 0.035], [10, 38, -28]),
      G(1.25, [-0.072, 0.038, 0.038], [8, 42, -31]),
      G(1.75, [-0.04, 0.03, 0.02], [6, -36, 24]),
      G(2.0, [-0.042, 0.03, 0.02], [7, -38, 25], 'flat'),
      G(2.45, [-0.043, 0.031, 0.017], [7, -39, 26]),
      G(2.95, [0.002, -0.003, 0.001], [-1.5, 1, -0.8]),
      G(3.3, Z3, Z3),
    ],
    lh: [
      [0, SUP], [1.76, SUP],
      [2.02, add3(GRAB, [-0.012, 0.022, 0])],
      [2.1, GRAB, 'flat'],
      [2.32, add3(GRAB, [0, 0.001, 0.011])],
      [2.44, add3(GRAB, [0, 0.001, 0.011]), 'flat'],
      [2.56, GRAB],
      [2.72, add3(GRAB, [-0.03, 0.02, 0.02])],
      [3.0, SUP], [3.3, SUP],
    ],
    lhDirW: [[0, 0], [1.76, 0], [2.06, 1], [2.6, 1], [2.95, 0], [3.3, 0]],
    lhDir: [[1.85, D_PC], [2.95, D_PC]],
    slide: [[2.1, 0], [2.32, 0.38], [2.44, 0.38, 'flat'], [2.56, 0]],
    cam: [[0, Z3], [0.5, [0.5, 0.3, -0.4]], [1.7, [0.2, -0.4, 0.4]], [2.4, [0.3, -0.3, 0.2]], [3.3, Z3]],
    events: [
      { t: 0.04, type: 'sound', name: 'cloth', vol: 0.6 },
      { t: 1.3, type: 'sound', name: 'cloth', vol: 0.4 },
      { t: 2.1, type: 'slideGrab' },
      { t: 2.12, type: 'sound', name: 'slideBack', vol: 0.55 },
      { t: 2.56, type: 'slideRelease', gentle: true },
      { t: 2.56, type: 'sound', name: 'slideHome', vol: 0.5 },
      { t: 2.56, type: 'kick', rot: [12, 0, 6] },
    ],
    opts: { blockFire: false, blockAds: true, cancelable: true, sprintScale: 0.6 },
  });

  return { draw, holster, reloadTac, reloadEmpty, inspect, magInHand };
}
