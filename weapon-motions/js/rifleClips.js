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

  // 원칙(clips.js와 같다): 예비 동작 → 'snap'으로 확 출발해 길게 감속, 닿는 순간은 'hit'.
  // 멈춘 구간에도 손이 당기고 미는 힘에 총이 반응한다.
  const ANT = [[0.003, -0.006, 0.006], [-2, -1.5, 3]]; // 예비 동작: 살짝 가라앉으며 반대로 기운다
  const tiltIn = [
    G(0, Z3, Z3),
    G(0.07, ANT[0], ANT[1], 'go'),
    at(0.32, RL),
    at(0.36, RL, [-0.001, 0.002, 0.001], [0.6, 0.6, -1.2]),
  ];

  // ── 전술 재장전: 남은 탄창을 손으로 뽑아 던지고 새 탄창을 끼운다 ──
  const reloadTac = clip('reloadTac', 2.1, {
    gun: [
      ...tiltIn,
      at(0.44, RL, [-0.004, -0.007, 0.002], [-1.8, 1.5, -3.5]), // 탄창을 뽑는 손에 끌려 내려간다
      at(0.58, RL, [-0.002, 0.002, 0.002], [0.8, 1, -2]),
      at(0.9, RL, [-0.004, -0.001, 0], [0.4, 2, -3]),
      at(1.12, RL, [-0.005, -0.002, 0], [0, 2.2, -3.8], 'flat'), // 탄창 구멍을 손 쪽으로 내민다
      at(1.24, RL, [-0.005, -0.003, 0], [0, 2.2, -4]),
      at(1.3, RL, [-0.003, 0.005, -0.003], [-2, 1, -1]), // 손바닥에 밀려 올라감
      at(1.38, RL, [-0.002, 0.002, 0], [0, 1, -1.5], 'go'),
      G(1.66, [-0.006, 0.006, 0.003], [1.5, 2, -3]),
      G(1.86, [0.001, -0.0015, 0], [-0.5, -0.3, 0.3]),
      G(2.1, Z3, Z3),
    ],
    lh: [
      [0, SUP],
      [0.08, add3(SUP, [0, -0.014, 0.014]), 'go'],
      [0.26, add3(ins(0.016), [-0.012, -0.018, 0.01])],
      [0.34, ins(0), 'hit'], // 탄창을 움켜쥔다
      [0.38, ins(0), 'snap'], // 뽑아서
      [0.47, ins(0.065)],
      [0.56, add3(ins(0.1), [-0.03, -0.03, 0.03])], // 던지고 그대로 허리로
      [0.74, BELT, 'land'],
      [0.78, add3(BELT, [0, -0.012, 0.004]), 'flat'],
      [0.86, add3(BELT, [-0.006, 0.03, -0.01])],
      [1.04, add3(ins(0.075), [-0.025, -0.03, 0.025])],
      [1.12, ins(0.044), 'flat'],
      [1.24, ins(-0.004), 'hit'],
      [1.3, add3(ins(0.01), [-0.006, -0.008, 0.006]), 'go'],
      [1.56, add3(SUP, [-0.015, -0.03, 0.03])],
      [1.68, SUP, 'hit'],
      [2.1, SUP],
    ],
    lhDirW: [[0, 0], [0.08, 0], [0.26, 1], [1.32, 1], [1.62, 0], [2.1, 0]],
    rhDirW: [[0, 0], [0.26, 1], [1.36, 1], [1.64, 0], [2.1, 0]],
    rhDir: [[0, D_RW], [2.1, D_RW]],
    lhDir: [[0.26, D_INS], [0.46, D_INS], [0.58, D_OUT], [0.76, D_OUT], [0.98, D_APP], [1.12, D_INS], [1.5, D_INS]],
    cam: [[0, Z3], [0.3, [0.8, 0.6, -1]], [1.2, [0.4, 0.3, -0.8]], [1.66, [-0.1, 0, 0.15]], [2.1, Z3]],
    events: [
      { t: 0.02, type: 'sound', name: 'cloth', vol: 0.5 },
      { t: 0.34, type: 'sound', name: 'dry', vol: 0.4, rate: 0.7 },
      { t: 0.38, type: 'magPull' },
      { t: 0.4, type: 'kick', rot: [-24, 0, 14], pos: [0, -0.08, 0] },
      { t: 0.56, type: 'magToss' },
      { t: 0.78, type: 'magGrab' },
      { t: 1.17, type: 'sound', name: 'magIn', rate: 0.85 },
      { t: 1.24, type: 'magSeat' },
      { t: 1.24, type: 'kick', pos: [0, 0.44, 0], rot: [-90, 10, 30] },
      { t: 1.24, type: 'cam', rot: [-12, 0, 6] },
      { t: 1.68, type: 'sound', name: 'grab', vol: 0.3 },
      { t: 1.68, type: 'kick', rot: [-5, 0, 4] },
    ],
    opts: { blockAds: true, sprintScale: 0.45 },
  });

  // ── 빈 탄창 재장전: 탄창이 떨어지고, 새 탄창, 그다음 장전 손잡이를 당겨 노리쇠를 보낸다 ──
  const reloadEmpty = clip('reloadEmpty', 2.46, {
    gun: [
      ...tiltIn,
      at(0.68, RL, [-0.003, 0, 0.001], [0, 1, -2]),
      at(0.86, RL, [-0.005, -0.002, 0], [0, 2.2, -3.8], 'flat'),
      at(0.98, RL, [-0.005, -0.003, 0], [0, 2.2, -4]),
      at(1.04, RL, [-0.003, 0.005, -0.003], [-2, 1, -1]),
      at(1.1, RL, [-0.002, 0.002, -0.001], [0, 1.5, -2], 'go'),
      at(1.32, CH),
      at(1.38, CH, [0, 0.001, 0], [0, 1, -0.8], 'flat'),
      at(1.48, CH, [0.002, -0.003, 0.011], [-1.8, -1.2, 1.8]), // 장전 손잡이를 당기는 손에 끌려 온다
      at(1.56, CH, [0.003, 0.002, -0.004], [1, 1, 0], 'go'),
      G(1.86, [-0.006, 0.006, 0.003], [1.5, 2, -3]),
      G(2.11, [0.001, -0.0015, 0], [-0.5, -0.3, 0.3]),
      G(2.46, Z3, Z3),
    ],
    lh: [
      [0, SUP],
      [0.08, add3(SUP, [0, -0.014, 0.014])],
      [0.42, BELT, 'land'],
      [0.46, add3(BELT, [0, -0.012, 0.004]), 'flat'],
      [0.56, add3(BELT, [-0.006, 0.03, -0.01])],
      [0.72, add3(ins(0.075), [-0.025, -0.03, 0.025])],
      [0.84, ins(0.044), 'flat'],
      [0.98, ins(-0.004), 'hit'],
      [1.04, add3(ins(0.01), [-0.006, -0.008, 0.006]), 'go'],
      [1.22, add3(CHG, [-0.008, -0.034, -0.018])],
      [1.36, CHG, 'hit'],
      [1.39, CHG, 'snap'],
      [1.48, add3(CHG, [0, 0.002, travel * 1.04]), 'whip'], // 끝까지 당기고 그대로 놓는다
      [1.6, add3(CHG, [-0.004, -0.04, travel + 0.04])],
      [1.9, add3(SUP, [-0.02, -0.03, 0.03])],
      [2.02, SUP, 'hit'],
      [2.46, SUP],
    ],
    lhDirW: [[0, 0], [0.08, 0], [0.32, 1], [1.62, 1], [1.82, 0.5], [2, 0], [2.46, 0]],
    rhDirW: [[0, 0], [0.26, 1], [1.08, 1], [1.32, 0], [2.46, 0]],
    rhDir: [[0, D_RW], [2.46, D_RW]],
    lhDir: [[0.2, D_OUT], [0.42, D_OUT], [0.62, D_APP], [0.84, D_INS], [1.06, D_INS], [1.24, D_CH], [1.62, D_CH], [1.96, D_CH]],
    slide: [[1.39, 0, 'snap'], [1.48, 1.04]],
    cam: [[0, Z3], [0.3, [0.8, 0.6, -1]], [0.98, [0.4, 0.3, -0.8]], [1.42, [0.2, 0.4, 0.5]], [2.46, Z3]],
    events: [
      { t: 0.04, type: 'sound', name: 'cloth', vol: 0.5 },
      { t: 0.18, type: 'sound', name: 'dry', vol: 0.4, rate: 0.7 },
      { t: 0.2, type: 'magOut' },
      { t: 0.2, type: 'kick', rot: [26, 0, -20], pos: [0, 0.05, 0] },
      { t: 0.46, type: 'magGrab' },
      { t: 0.92, type: 'sound', name: 'magIn', rate: 0.85 },
      { t: 0.98, type: 'magSeat' },
      { t: 0.98, type: 'kick', pos: [0, 0.44, 0], rot: [-90, 10, 30] },
      { t: 0.98, type: 'cam', rot: [-12, 0, 6] },
      { t: 1.36, type: 'slideGrab' },
      { t: 1.36, type: 'kick', rot: [-8, 3, 0] },
      { t: 1.4, type: 'sound', name: 'slideBack', vol: 0.7, rate: 0.8 },
      { t: 1.49, type: 'slideRelease' },
      { t: 1.49, type: 'kick', pos: [0, 0.05, -0.7], rot: [85, -16, 46] },
      { t: 1.49, type: 'cam', rot: [10, 0, -6] },
      { t: 2.02, type: 'sound', name: 'grab', vol: 0.3 },
    ],
    opts: { blockAds: true, sprintScale: 0.45 },
  });

  // ── 점검: 오른쪽(배출구·노리쇠) → (휙) 왼쪽(각인) → 장전 손잡이를 살짝 당겨 약실 확인 ──
  const inspect = clip('inspect', 3.3, {
    gun: [
      G(0, Z3, Z3),
      G(0.08, [0.003, -0.006, 0.004], [-3, 3, 3], 'go'),
      at(0.44, IR),
      at(0.52, IR, [0.001, 0.001, 0], [0.5, -1.5, 1]),
      at(0.85, IR, [0.002, 0.004, 0], [2.5, -2, 0.5]), // 위로 들어 비춰 본다
      at(1.08, IR, [0.002, 0.003, 0], [1.5, -3, 2], 'go'),
      G(1.25, [-0.085, 0.05, -0.13], [24, -4, -6]), // 뒤집는 도중엔 총구를 들고 앞으로 밀어 개머리판이 카메라 아래로 지나가게
      at(1.42, IL),
      at(1.5, IL, [0, 0.001, 0.001], [0.6, 1.5, -1.5]),
      at(1.76, IL, [0, 0.002, 0.002], [0, 1, -1], 'flat'),
      at(1.94, IL, [0.001, 0, 0.004], [-0.8, 0.5, -0.5]), // 손잡이를 당기는 손에 끌린다
      at(2.06, IL, [0.001, 0, 0.003], [-0.5, 0.6, -0.7]),
      at(2.14, IL, [-0.001, 0.001, 0], [1, 2, -2]),
      at(2.22, IL, [0.002, 0, 0], [0, 0, 0], 'go'),
      G(2.62, [0.002, -0.003, 0.001], [-1.2, 0.8, -0.6]),
      G(3.3, Z3, Z3),
    ],
    lh: [
      [0, SUP],
      [0.1, add3(SUP, [0, -0.02, 0.02]), 'go'],
      [0.36, add3(ins(0.008), [-0.01, -0.012, 0.006])],
      [0.44, ins(0), 'hit'],
      [1.1, ins(0), 'go'],
      [1.34, add3(ins(0.03), [-0.02, -0.01, 0.01])],
      [1.66, add3(CHG, [-0.025, 0.022, -0.02])],
      [1.76, CHG, 'hit'],
      [1.78, CHG, 'snap'],
      [1.94, add3(CHG, [0, 0.001, travel * 0.36])],
      [2.06, add3(CHG, [0, 0.001, travel * 0.36]), 'flat'],
      [2.14, CHG, 'hit'],
      [2.3, add3(CHG, [-0.03, 0.02, 0.02])],
      [2.6, add3(SUP, [-0.012, -0.02, 0.02])],
      [2.72, SUP, 'hit'],
      [3.3, SUP],
    ],
    lhDirW: [[0, 0], [0.1, 0], [0.36, 1], [2.3, 1], [2.66, 0], [3.3, 0]],
    lhDir: [[0.36, D_MI], [1.14, D_MI], [1.6, D_CHI], [2.7, D_CHI]],
    rhDirW: [[0, 0], [0.42, 0.6], [1.16, 0.6], [1.42, 0], [3.3, 0]],
    rhDir: [[0, camD([0.6, -0.7, 0.4], IR)], [3.3, camD([0.6, -0.7, 0.4], IR)]],
    slide: [[1.78, 0, 'snap'], [1.94, 0.36], [2.06, 0.36, 'flat'], [2.14, 0, 'hit']],
    cam: [[0, Z3], [0.45, [0.4, -0.3, 0.4]], [1.4, [0.3, 0.4, -0.4]], [2.1, [0.3, 0.3, -0.2]], [3.3, Z3]],
    events: [
      { t: 0.04, type: 'sound', name: 'cloth', vol: 0.6 },
      { t: 0.44, type: 'sound', name: 'grab', vol: 0.5 },
      { t: 1.12, type: 'sound', name: 'cloth', vol: 0.4 },
      { t: 1.12, type: 'kick', rot: [0, -8, 0] },
      { t: 1.76, type: 'slideGrab' },
      { t: 1.78, type: 'sound', name: 'slideBack', vol: 0.5, rate: 0.85 },
      { t: 2.14, type: 'slideRelease', gentle: true },
      { t: 2.14, type: 'sound', name: 'slideHome', vol: 0.5, rate: 0.85 },
      { t: 2.14, type: 'kick', rot: [12, 0, -7] },
      { t: 2.72, type: 'sound', name: 'grab', vol: 0.3 },
    ],
    opts: { blockAds: true, cancelable: true, sprintScale: 0.6 },
  });

  return { draw, holster, reloadTac, reloadEmpty, inspect, magInHand, shoulder };
}
