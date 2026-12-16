// 소총 키프레임 동작: 꺼내기, 넣기, 전술 재장전, 빈 탄창 재장전, 점검.
// 값의 뜻은 clips.js와 같다(gun 오프셋, 왼손 위치·방향, slide = 장전 손잡이를 잡고 있는 동안의 위치).
//
// 왼손 위치는 화면(카메라) 기준으로 생각한 점을 그 순간 총의 자세로 되돌려 총 로컬로 바꾼다.
// 그래서 "허리 탄창 주머니" 같은 몸 쪽 위치가 총이 기울어 있어도 제자리에 있다.
import * as THREE from 'three';
import { add3 } from './dyn.js';
import { clip, G, Z3 } from './clips.js';
import { armQuat } from './arms.js';
import { RMAG } from './rifle.js';

const D2R = Math.PI / 180;
const EMBED = 0.012; // 손 상자 끝이 탄창 바닥판에 파묻히는 깊이

export function makeRifleClips(rifle, def) {
  const S = rifle.sockets;
  const H = def.pose.hip;
  const pivot = S.pivot;
  const SUP = S.support.toArray();
  const dirM = S.mwDir.toArray();

  // 총 오프셋(off = [px,py,pz, 피치,요,롤])일 때 카메라 공간 → 총 로컬
  const poseOf = (off) => {
    const p = new THREE.Vector3(H.p[0] + off[0], H.p[1] + off[1], H.p[2] + off[2]);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((H.r[0] + off[3]) * D2R, (H.r[1] + off[4]) * D2R, (H.r[2] + off[5]) * D2R, 'YXZ'));
    return { p, qi: q.invert() };
  };
  const camP = (pc, off) => { const { p, qi } = poseOf(off); return new THREE.Vector3(...pc).sub(p).applyQuaternion(qi).add(pivot).toArray(); };
  const camD = (dc, off) => new THREE.Vector3(...dc).normalize().applyQuaternion(poseOf(off).qi).toArray();

  // 탄창을 손바닥으로 받치는 자리: 바닥판 아래, 깊이 d만큼 덜 꽂혔을 때
  const seat = S.mwTop.clone().add(RMAG.bottom).addScaledVector(RMAG.bottomDir, -EMBED).toArray();
  const ins = (d) => add3(seat, dirM, d);

  // 재장전 자세: 총을 들어 올리고 오른쪽으로 눕혀 탄창 구멍이 화면 안쪽을 보게 한다
  // 어깨 축 자세: 개머리판 쪽 한 점(SH)을 어깨에 둔 채 dr만큼 돌리고, 그 점은 dq만큼만 옮긴다.
  // 손잡이를 축으로 돌리면 뒤쪽이 카메라 앞으로 솟아오르므로, 소총은 이렇게 어깨를 축으로 돌린다.
  const SH = new THREE.Vector3(0, -0.01, 0.1);
  const rotQ = (r) => new THREE.Quaternion().setFromEuler(new THREE.Euler((H.r[0] + r[0]) * D2R, (H.r[1] + r[1]) * D2R, (H.r[2] + r[2]) * D2R, 'YXZ'));
  const SHcam = SH.clone().sub(pivot).applyQuaternion(rotQ(Z3)).add(new THREE.Vector3(...H.p));
  const shoulder = (dq, dr) => {
    const P = SHcam.clone().add(new THREE.Vector3(...dq)).sub(SH.clone().sub(pivot).applyQuaternion(rotQ(dr)));
    return [P.x - H.p[0], P.y - H.p[1], P.z - H.p[2], ...dr];
  };
  // 기준 자세 b에서 위치 dp, 회전 dr만큼 더한 키
  const at = (t, b, dp = Z3, dr = Z3, f) => G(t, [b[0] + dp[0], b[1] + dp[1], b[2] + dp[2]], [b[3] + dr[0], b[4] + dr[1], b[5] + dr[2]], f);
  // 소총은 개머리판이 어깨에 걸려 있어서, 총구를 들고 눕히면 뒤쪽은 아래로 빠진다(카메라를 가리지 않게)
  const T = def.tune || {}; // 확인용: 자세 후보를 바꿔 끼워 본다
  const RL = shoulder(...(T.RL || [[-0.035, 0.02, -0.06], [20, 26, -40]]));
  const D_RW = camD(T.RW || [0.55, -0.75, 0.35], RL); // 오른팔: 손목을 꺾어 탄창 쪽을 비켜 준다
  const D_INS = camD([-0.42, -0.78, 0.46], RL); // 탄창을 밀어 올리는 팔
  const D_APP = camD([-0.2, -0.86, 0.46], RL); // 다가오는 동안(탄창이 살짝 기울어 있다)
  const D_OUT = camD([-0.5, -0.66, 0.56], RL);
  const BELT = camP([-0.17, -0.43, 0.03], RL); // 왼쪽 허리 탄창 주머니

  // 장전 손잡이(왼쪽 옆)를 당길 때: 총구를 더 왼쪽으로 돌려 왼쪽 옆면이 보이게 한다
  const CH = shoulder(...(T.CH || [[-0.035, 0, -0.08], [15, 26, -62]]));
  const CHG = add3(S.chGrab.toArray(), [-0.006, 0.003, 0.002]);
  const D_CH = camD(T.DCH || [-0.25, -0.88, 0.38], CH); // 총 아래에서 올라온 손
  const travel = rifle.slideTravel;

  // 점검 자세
  // 점검은 개머리판을 어깨에서 떼고 몸 앞으로 가져와 옆으로 돌려 본다(손잡이 축 기준 오프셋)
  const IR = T.IR || [-0.1, 0.085, -0.06, 5, -55, 14]; // 오른쪽(배출구, 노리쇠)
  const IL = T.IL || [-0.07, 0.065, -0.07, 8, 50, -30]; // 왼쪽(각인, 조정간, 장전 손잡이)
  const D_MI = camD([-0.4, -0.8, 0.45], IR); // 점검 중 탄창을 받쳐 든 왼팔
  const D_CHI = camD(T.DCHI || [-0.3, -0.85, 0.4], IL);

  // 손에 든 탄창의 상대 자세(끼운 순간의 손-탄창 관계를 고정)
  const handSeat = new THREE.Matrix4().compose(new THREE.Vector3(...ins(0)), armQuat(new THREE.Vector3(...D_INS), new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3(1, 1, 1));
  const magSeat = new THREE.Matrix4().compose(rifle.magwell.position, rifle.magwell.quaternion, new THREE.Vector3(1, 1, 1));
  const magInHand = handSeat.clone().invert().multiply(magSeat);

  const draw = clip('draw', 0.72, {
    gun: [
      G(0, [0.04, -0.24, 0.09], [-48, 24, -32]),
      G(0.2, [0.025, -0.08, 0.035], [-16, 8, -12]),
      G(0.36, [0, 0.007, -0.006], [3.5, -1, 2.5]),
      G(0.52, [0, -0.0015, 0.0015], [-1, 0.3, -0.6]),
      G(0.72, Z3, Z3),
    ],
    cam: [[0, Z3], [0.3, [-0.5, 0, 0.4]], [0.72, Z3]],
    lh: [[0, add3(SUP, [-0.04, -0.2, 0.16])], [0.24, add3(SUP, [-0.02, -0.06, 0.05])], [0.42, add3(SUP, [0, 0.004, -0.004])], [0.56, SUP], [0.72, SUP]],
    events: [{ t: 0, type: 'show' }, { t: 0, type: 'sound', name: 'draw', rate: 0.85 }, { t: 0.36, type: 'kick', rot: [-30, 0, 0], pos: [0, 0, 0.12] }],
    opts: { blockAds: true, sprintScale: 0.6 },
  });

  const holster = clip('holster', 0.5, {
    gun: [G(0, Z3, Z3), G(0.1, [0, 0.006, 0.004], [3, -0.5, 1.5]), G(0.5, [0.04, -0.25, 0.1], [-50, 24, -34])],
    cam: [[0, Z3], [0.22, [-0.3, 0, -0.2]], [0.5, Z3]],
    lh: [[0, SUP], [0.14, add3(SUP, [-0.01, -0.03, 0.03])], [0.44, add3(SUP, [-0.04, -0.21, 0.16])], [0.5, add3(SUP, [-0.04, -0.21, 0.16])]],
    events: [{ t: 0.05, type: 'sound', name: 'holster', rate: 0.85 }, { t: 0.5, type: 'hide' }],
    opts: { blockAds: true, sprintScale: 0.6, keepEnd: true },
  });

  // ── 전술 재장전: 남은 탄창을 손으로 뽑아 버리고 새 탄창을 끼운다 ──
  const reloadTac = clip('reloadTac', 2.25, {
    gun: [
      G(0, Z3, Z3),
      G(0.12, [-0.004, 0.006, 0.006], [2, 2, -4]),
      at(0.34, RL),
      at(0.62, RL, [-0.002, 0.003, 0.002], [1, 1, -2.5]),
      at(0.95, RL, [-0.004, -0.002, 0], [0, 2, -3]),
      at(1.24, RL, [-0.005, -0.001, 0], [0, 2, -3], 'flat'),
      at(1.38, RL, [-0.003, 0.004, -0.003], [-2, 1, -1]),
      at(1.52, RL, [-0.002, 0.001, 0], [0, 1, -1.5]),
      G(1.86, [-0.012, 0.012, 0.004], [3, 4, -6]),
      G(2.05, [0.001, -0.002, 0], [-0.6, -0.4, 0.3]),
      G(2.25, Z3, Z3),
    ],
    lh: [
      [0, SUP],
      [0.1, add3(SUP, [0, -0.012, 0.012])],
      [0.3, add3(ins(0.014), [-0.012, -0.016, 0.01])],
      [0.38, ins(0), 'flat'],
      [0.5, ins(0.05)],
      [0.62, add3(ins(0.1), [-0.03, -0.03, 0.03])],
      [0.8, BELT],
      [1.1, add3(ins(0.075), [-0.025, -0.03, 0.025])],
      [1.24, ins(0.044), 'flat'],
      [1.36, ins(0.004)],
      [1.4, ins(-0.004)],
      [1.52, add3(ins(0.03), [-0.02, -0.02, 0.012])],
      [1.84, add3(SUP, [-0.015, -0.03, 0.03])],
      [2.02, SUP, 'flat'],
      [2.25, SUP],
    ],
    lhDirW: [[0, 0], [0.12, 0], [0.3, 1], [1.52, 1], [1.86, 0], [2.25, 0]],
    rhDirW: [[0, 0], [0.3, 1], [1.5, 1], [1.84, 0], [2.25, 0]],
    rhDir: [[0, D_RW], [2.25, D_RW]],
    lhDir: [[0.3, D_INS], [0.5, D_INS], [0.66, D_OUT], [0.82, D_OUT], [1.06, D_APP], [1.24, D_INS], [1.6, D_INS]],
    cam: [[0, Z3], [0.34, [0.8, 0.6, -1]], [1.4, [0.4, 0.3, -0.8]], [2.25, Z3]],
    events: [
      { t: 0.02, type: 'sound', name: 'cloth', vol: 0.5 },
      { t: 0.37, type: 'sound', name: 'dry', vol: 0.4, rate: 0.7 },
      { t: 0.38, type: 'magPull' },
      { t: 0.4, type: 'kick', rot: [-18, 0, 12], pos: [0, -0.06, 0] },
      { t: 0.62, type: 'magToss' },
      { t: 0.86, type: 'magGrab' },
      { t: 1.3, type: 'sound', name: 'magIn', rate: 0.85 },
      { t: 1.4, type: 'magSeat' },
      { t: 1.4, type: 'kick', pos: [0, 0.36, 0], rot: [-70, 8, 26] },
      { t: 1.4, type: 'cam', rot: [-10, 0, 5] },
    ],
    opts: { blockAds: true, sprintScale: 0.45 },
  });

  // ── 빈 탄창 재장전: 탄창이 떨어지고, 새 탄창, 그다음 장전 손잡이를 당겨 노리쇠를 보낸다 ──
  const reloadEmpty = clip('reloadEmpty', 2.55, {
    gun: [
      G(0, Z3, Z3),
      G(0.12, [-0.004, 0.006, 0.006], [2, 2, -4]),
      at(0.34, RL),
      at(0.62, RL, [-0.003, 0, 0.001], [0, 1, -2]),
      at(0.86, RL, [-0.005, -0.001, 0], [0, 2, -3], 'flat'),
      at(1.0, RL, [-0.003, 0.004, -0.003], [-2, 1, -1]),
      at(1.12, RL, [-0.001, 0.001, -0.001], [0, 2, -2]),
      at(1.32, CH),
      at(1.44, CH, [0, 0.001, 0], [0, 1, -0.5], 'flat'),
      at(1.58, CH, [0.002, -0.002, 0.008], [-1.5, -1, 1]),
      at(1.7, CH, [0.003, 0.002, -0.004], [1, 1, 0]),
      G(1.98, [-0.008, 0.006, 0.004], [2, 3, -4]),
      G(2.25, [0.001, -0.0015, 0], [-0.5, -0.3, 0.3]),
      G(2.55, Z3, Z3),
    ],
    lh: [
      [0, SUP],
      [0.1, add3(SUP, [0, -0.012, 0.012])],
      [0.42, BELT],
      [0.72, add3(ins(0.075), [-0.025, -0.03, 0.025])],
      [0.86, ins(0.044), 'flat'],
      [0.98, ins(0.004)],
      [1.02, ins(-0.004)],
      [1.12, add3(ins(0.03), [-0.02, -0.02, 0.012])],
      [1.3, add3(CHG, [-0.008, -0.034, -0.018])],
      [1.44, CHG, 'flat'],
      [1.58, add3(CHG, [0, 0.002, travel * 1.04])],
      [1.68, add3(CHG, [-0.004, -0.04, travel + 0.04])],
      [1.96, add3(SUP, [-0.02, -0.03, 0.03])],
      [2.16, SUP, 'flat'],
      [2.55, SUP],
    ],
    lhDirW: [[0, 0], [0.1, 0], [0.42, 1], [1.66, 1], [1.86, 0.5], [2.06, 0], [2.55, 0]],
    rhDirW: [[0, 0], [0.3, 1], [1.12, 1], [1.4, 0], [2.55, 0]],
    rhDir: [[0, D_RW], [2.55, D_RW]],
    lhDir: [[0.3, D_OUT], [0.46, D_OUT], [0.68, D_APP], [0.86, D_INS], [1.14, D_INS], [1.34, D_CH], [1.7, D_CH], [2.0, D_CH]],
    slide: [[1.44, 0], [1.58, 1.04]],
    cam: [[0, Z3], [0.34, [0.8, 0.6, -1]], [1.02, [0.4, 0.3, -0.8]], [1.5, [0.2, 0.4, 0.5]], [2.55, Z3]],
    events: [
      { t: 0.04, type: 'sound', name: 'cloth', vol: 0.5 },
      { t: 0.2, type: 'sound', name: 'dry', vol: 0.4, rate: 0.7 },
      { t: 0.22, type: 'magOut' },
      { t: 0.22, type: 'kick', rot: [26, 0, -20], pos: [0, 0.05, 0] },
      { t: 0.48, type: 'magGrab' },
      { t: 0.92, type: 'sound', name: 'magIn', rate: 0.85 },
      { t: 1.02, type: 'magSeat' },
      { t: 1.02, type: 'kick', pos: [0, 0.36, 0], rot: [-70, 8, 26] },
      { t: 1.02, type: 'cam', rot: [-10, 0, 5] },
      { t: 1.44, type: 'slideGrab' },
      { t: 1.45, type: 'sound', name: 'slideBack', vol: 0.7, rate: 0.8 },
      { t: 1.6, type: 'slideRelease' },
      { t: 1.6, type: 'kick', pos: [0, 0.04, -0.6], rot: [70, -14, 40] },
      { t: 1.6, type: 'cam', rot: [9, 0, -5] },
    ],
    opts: { blockAds: true, sprintScale: 0.45 },
  });

  // ── 점검: 오른쪽(배출구·노리쇠) → 왼쪽(각인) → 장전 손잡이를 살짝 당겨 약실 확인 ──
  const inspect = clip('inspect', 3.5, {
    gun: [
      G(0, Z3, Z3),
      at(0.5, IR),
      at(1.2, IR, [0.002, 0.003, 0], [1.5, -3, 2]),
      at(1.62, IL),
      at(1.86, IL, [0, 0.002, 0.002], [0, 1, -1], 'flat'),
      at(2.45, IL, [-0.001, 0.001, 0], [1, 2, -2]),
      at(2.62, IL, [0.002, 0, 0], [0, 0, 0]),
      G(3.1, [0.002, -0.003, 0.001], [-1.2, 0.8, -0.6]),
      G(3.5, Z3, Z3),
    ],
    lh: [
      [0, SUP],
      [0.18, add3(SUP, [0, -0.02, 0.02])],
      [0.46, add3(ins(0.008), [-0.01, -0.012, 0.006])],
      [0.56, ins(0), 'flat'],
      [1.22, ins(0)],
      [1.5, add3(ins(0.03), [-0.02, -0.01, 0.01])],
      [2.0, add3(CHG, [-0.025, 0.022, -0.02])],
      [2.1, CHG, 'flat'],
      [2.3, add3(CHG, [0, 0.001, travel * 0.36])],
      [2.42, add3(CHG, [0, 0.001, travel * 0.36]), 'flat'],
      [2.54, CHG],
      [2.72, add3(CHG, [-0.03, 0.02, 0.02])],
      [3.1, SUP], [3.5, SUP],
    ],
    lhDirW: [[0, 0], [0.18, 0], [0.46, 1], [2.6, 1], [2.95, 0], [3.5, 0]],
    lhDir: [[0.46, D_MI], [1.24, D_MI], [1.75, D_CHI], [2.95, D_CHI]],
    rhDirW: [[0, 0], [0.5, 0.6], [1.3, 0.6], [1.7, 0], [3.5, 0]],
    rhDir: [[0, camD([0.6, -0.7, 0.4], IR)], [3.5, camD([0.6, -0.7, 0.4], IR)]],
    slide: [[2.1, 0], [2.3, 0.36], [2.42, 0.36, 'flat'], [2.54, 0]],
    cam: [[0, Z3], [0.5, [0.4, -0.3, 0.4]], [1.6, [0.3, 0.4, -0.4]], [2.4, [0.3, 0.3, -0.2]], [3.5, Z3]],
    events: [
      { t: 0.04, type: 'sound', name: 'cloth', vol: 0.6 },
      { t: 0.56, type: 'sound', name: 'grab', vol: 0.5 },
      { t: 1.25, type: 'sound', name: 'cloth', vol: 0.4 },
      { t: 2.1, type: 'slideGrab' },
      { t: 2.12, type: 'sound', name: 'slideBack', vol: 0.5, rate: 0.85 },
      { t: 2.54, type: 'slideRelease', gentle: true },
      { t: 2.54, type: 'sound', name: 'slideHome', vol: 0.5, rate: 0.85 },
      { t: 2.54, type: 'kick', rot: [10, 0, -6] },
    ],
    opts: { blockAds: true, cancelable: true, sprintScale: 0.6 },
  });

  return { draw, holster, reloadTac, reloadEmpty, inspect, magInHand, shoulder };
}
