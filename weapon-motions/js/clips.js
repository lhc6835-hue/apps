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

  // ── 재장전 공통 앞부분 ──
  // 원칙: 큰 동작은 짧은 예비 동작(반대로 살짝) 뒤에 'snap'으로 확 출발해 길게 감속한다.
  // 손이 무언가에 닿는 순간(주머니, 탄창 구멍, 슬라이드)은 'hit'으로 빠르게 들어와 멈춘다.
  // 멈춰 있는 구간에도 손이 미는 힘에 총이 조금씩 반응해서 완전히 굳지 않는다.
  const TILT = [[-0.068, 0.068, -0.006], [15, 23, -47]];
  const tilt = (t, dp = Z3, dr = Z3, f) => G(t, add3(TILT[0], dp), add3(TILT[1], dr), f);
  const headGun = [
    G(0, Z3, Z3),
    G(0.06, [0.003, -0.004, 0.003], [-2.5, -1.5, 3], 'go'), // 예비 동작: 살짝 가라앉으며 반대로
    tilt(0.28),
    tilt(0.34, [-0.002, 0.002, 0], [0.6, 0.6, -1.2]),
    tilt(0.6, [-0.004, -0.001, 0.001], [1.4, 1.4, -2.2]),
    tilt(0.84, [-0.005, -0.003, 0], [2, 1.6, -3.2], 'flat'), // 탄창 구멍을 손 쪽으로 내민다
    tilt(0.97, [-0.005, -0.004, 0], [2, 1.6, -3.4]),
    tilt(1.03, [-0.003, 0.002, -0.002], [-0.5, 0, -0.5]), // 손바닥에 밀려 올라감
  ];
  const headLh = [
    [0, SUP],
    [0.07, add3(SUP, [0.002, -0.01, 0.012]), 'go'],
    [0.22, [-0.1, -0.2, 0.07]],
    [0.36, BELT, 'land'],
    [0.42, add3(BELT, [0, -0.012, 0.004]), 'flat'], // 주머니 안에서 탄창을 쥔다
    [0.5, add3(BELT, [-0.006, 0.03, -0.01])],
    [0.7, add3(ins(0.07), [-0.03, -0.03, 0.022])],
    [0.82, ins(0.032), 'flat'], // 맞추고
    [0.97, ins(-0.005), 'hit'], // 손바닥으로 쳐 넣는다
    [1.05, add3(ins(0.012), [-0.006, -0.008, 0.004]), 'go'],
  ];
  const headEvents = [
    { t: 0.02, type: 'sound', name: 'cloth', vol: 0.5 },
    { t: 0.22, type: 'magOut' },
    { t: 0.22, type: 'kick', rot: [40, 0, -30], pos: [0, 0.05, 0] },
    { t: 0.42, type: 'magGrab' },
    { t: 0.9, type: 'sound', name: 'magIn' },
    { t: 0.97, type: 'magSeat' },
    { t: 0.97, type: 'kick', pos: [0, 0.5, 0], rot: [-130, 12, 24] },
    { t: 0.97, type: 'cam', rot: [-16, 0, 7] },
  ];

  const reloadTac = clip('reloadTac', 1.7, {
    gun: [
      ...headGun,
      tilt(1.1, [-0.002, 0.001, -0.001], [-0.5, 0, -0.5], 'go'),
      G(1.34, [-0.004, 0.004, 0.002], [1.2, 1.5, -2]),
      G(1.7, Z3, Z3),
    ],
    lh: [...headLh, [1.3, add3(SUP, [-0.012, -0.024, 0.022])], [1.4, SUP, 'hit'], [1.7, SUP]],
    lhDirW: [[0, 0], [0.08, 0], [0.3, 1], [1.12, 1], [1.36, 0], [1.7, 0]],
    lhDir: [[0.3, D_INS], [1.2, D_INS]],
    rhDirW: [[0, 0], [0.24, 1], [1.08, 1], [1.3, 0], [1.7, 0]],
    rhDir: [[0, D_RW], [1.7, D_RW]],
    cam: [[0, Z3], [0.26, [0.7, 0.5, -0.9]], [0.9, [0.35, 0.25, -0.7]], [1.36, [-0.1, 0, 0.1]], [1.7, Z3]],
    events: [...headEvents, { t: 1.4, type: 'sound', name: 'grab', vol: 0.3 }, { t: 1.4, type: 'kick', rot: [-6, 0, 4] }],
    opts: { blockFire: true, blockAds: true, sprintScale: 0.45 },
  });

  const reloadEmpty = clip('reloadEmpty', 2.2, {
    gun: [
      ...headGun,
      tilt(1.06, [-0.002, 0.001, -0.001], [-0.5, 0, -0.5], 'go'),
      G(1.28, [0.002, 0.026, -0.045], RACK_ROT),
      G(1.36, [0.002, 0.026, -0.046], add3(RACK_ROT, [0, -0.5, 0.5]), 'flat'),
      G(1.44, [0.008, 0.02, -0.06], [7, -40, 9]), // 슬라이드를 당기는 손에 끌려 온다
      G(1.51, [0.006, 0.022, -0.056], [8, -40, 10], 'go'),
      G(1.78, [0.002, -0.003, 0.002], [-1.5, -1, -1]),
      G(1.96, [0, 0.001, 0], [0.4, 0, 0.3]),
      G(2.2, Z3, Z3),
    ],
    lh: [
      ...headLh,
      [1.16, add3(ins(0.03), [-0.03, -0.045, 0.03])], // 총이 돌아가는 동안 손은 아래로 비켜 있다가
      [1.27, add3(GRAB_LOCKED, [-0.03, 0.035, -0.012])],
      [1.34, GRAB_LOCKED, 'hit'],
      [1.36, GRAB_LOCKED, 'snap'],
      [1.43, add3(GRAB_LOCKED, [0, 0.002, 0.0036]), 'whip'], // 당겼다가 그대로 놓아 버린다
      [1.57, add3(GRAB_LOCKED, [-0.065, 0.0, 0.065])],
      [1.8, add3(SUP, [-0.02, -0.03, 0.03])],
      [1.9, SUP, 'hit'],
      [2.2, SUP],
    ],
    lhDirW: [[0, 0], [0.08, 0], [0.3, 1], [1.54, 1], [1.7, 0.5], [1.86, 0], [2.2, 0]],
    lhDir: [[0.3, D_INS], [1.14, D_INS], [1.28, D_RACK], [1.74, D_RACK]],
    rhDirW: [[0, 0], [0.24, 1], [1.08, 1], [1.24, 0], [2.2, 0]],
    rhDir: [[0, D_RW], [2.2, D_RW]],
    slide: [[1.36, 1.0, 'snap'], [1.43, 1.12]],
    cam: [[0, Z3], [0.26, [0.7, 0.5, -0.9]], [0.9, [0.35, 0.25, -0.7]], [1.34, [0.2, 0.3, 0.4]], [2.2, Z3]],
    events: [
      ...headEvents,
      { t: 1.34, type: 'slideGrab' },
      { t: 1.34, type: 'sound', name: 'grab', vol: 0.6 },
      { t: 1.34, type: 'kick', rot: [-10, 4, 0] },
      { t: 1.44, type: 'slideRelease' },
      { t: 1.44, type: 'kick', pos: [0, 0.06, -0.6], rot: [110, -12, 40] },
      { t: 1.44, type: 'cam', rot: [12, 0, -6] },
      { t: 1.9, type: 'sound', name: 'grab', vol: 0.3 },
    ],
    opts: { blockFire: true, blockAds: true, sprintScale: 0.45 },
  });

  // ── 점검: 왼쪽 → (휙) 오른쪽 → 슬라이드를 살짝 당겨 약실 확인 ──
  const L = [[-0.075, 0.04, 0.035], [10, 38, -28]];
  const R = [[-0.04, 0.03, 0.02], [6, -36, 24]];
  const lv = (t, b, dp = Z3, dr = Z3, f) => G(t, add3(b[0], dp), add3(b[1], dr), f);
  const inspect = clip('inspect', 3.1, {
    gun: [
      G(0, Z3, Z3),
      G(0.08, [0.003, -0.006, 0.004], [-3, -4, 3], 'go'),
      lv(0.42, L),
      lv(0.5, L, [-0.001, 0.001, 0.001], [0.5, 2, -1.5]),
      lv(0.85, L, [0.001, 0.003, 0.001], [2.5, 3, 1]), // 고개를 들듯 위를 비춰 본다
      lv(1.1, L, [0.003, -0.001, 0.003], [-1.5, 4, -3], 'go'),
      lv(1.44, R),
      lv(1.52, R, [-0.001, 0, 0], [0.5, -2, 1.5]),
      lv(1.82, R, [-0.002, 0.001, -0.001], [1.5, -2.5, 1.5], 'flat'),
      lv(2.0, R, [0, 0, 0.004], [0, -1, 0.5]), // 슬라이드를 당기는 손 쪽으로 끌린다
      lv(2.08, R, [0, 0, 0.003], [0.3, -1.4, 0.8]),
      lv(2.24, R, [-0.003, 0.001, -0.003], [1, -3, 2], 'go'),
      G(2.6, [0.002, -0.003, 0.001], [-1.5, 1, -0.8]),
      G(3.1, Z3, Z3),
    ],
    lh: [
      [0, SUP], [1.5, SUP, 'go'],
      [1.72, add3(GRAB, [-0.012, 0.024, 0.002])],
      [1.82, GRAB, 'hit'],
      [1.98, add3(GRAB, [0, 0.001, 0.011])],
      [2.08, add3(GRAB, [0, 0.001, 0.011]), 'flat'],
      [2.16, GRAB, 'hit'],
      [2.32, add3(GRAB, [-0.03, 0.02, 0.02])],
      [2.56, add3(SUP, [-0.012, -0.02, 0.02])],
      [2.66, SUP, 'hit'], [3.1, SUP],
    ],
    lhDirW: [[0, 0], [1.5, 0], [1.74, 1], [2.3, 1], [2.6, 0], [3.1, 0]],
    lhDir: [[1.6, D_PC], [2.6, D_PC]],
    slide: [[1.82, 0], [1.98, 0.38], [2.08, 0.38, 'flat'], [2.16, 0, 'hit']],
    cam: [[0, Z3], [0.45, [0.5, 0.3, -0.4]], [1.15, [0.6, 0.2, -0.3]], [1.45, [0.2, -0.4, 0.4]], [2.1, [0.3, -0.3, 0.2]], [3.1, Z3]],
    events: [
      { t: 0.04, type: 'sound', name: 'cloth', vol: 0.6 },
      { t: 1.15, type: 'sound', name: 'cloth', vol: 0.4 },
      { t: 1.15, type: 'kick', rot: [0, 10, 0] },
      { t: 1.82, type: 'slideGrab' },
      { t: 1.84, type: 'sound', name: 'slideBack', vol: 0.55 },
      { t: 2.16, type: 'slideRelease', gentle: true },
      { t: 2.16, type: 'sound', name: 'slideHome', vol: 0.5 },
      { t: 2.16, type: 'kick', rot: [14, 0, 7] },
      { t: 2.66, type: 'sound', name: 'grab', vol: 0.3 },
    ],
    opts: { blockFire: false, blockAds: true, cancelable: true, sprintScale: 0.6 },
  });

  return { draw, holster, reloadTac, reloadEmpty, inspect, magInHand };
}
