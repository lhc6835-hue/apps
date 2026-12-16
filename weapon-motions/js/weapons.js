// 무기 정의: 모델, 동작, 자세, 반동, 연사 속도처럼 무기마다 다른 값을 한곳에 모은다.
// 뷰모델(viewmodel.js)은 이 값만 보고 움직이므로, 새 무기는 여기에 항목 하나를 더하면 된다.
import { lerp } from './dyn.js';
import { buildPistol, buildMag, buildCasingGeometry } from './pistol.js';
import { makePistolClips } from './clips.js';
import { buildRifle, buildRifleMag, buildRifleCasingGeometry } from './rifle.js';
import { makeRifleClips } from './rifleClips.js';

const rnd = (a, b) => a + Math.random() * (b - a);

export const WEAPONS = [
  {
    id: 'kp9',
    name: 'KP-9',
    kind: '권총',
    caliber: '9×19mm',
    build: buildPistol,
    buildMag,
    casingGeometry: buildCasingGeometry,
    clips: (p) => makePistolClips(p),
    cap: 12,
    reserve: 60,
    modes: ['semi'],
    interval: 0.115,
    pose: {
      hip: { p: [0.084, -0.1, -0.285], r: [0.5, 3.5, -1.5] },
      sprint: { p: [0.058, -0.13, -0.27], r: [-19, 24, 15] },
    },
    adsRelief: 0.235,
    shoulderR: [0.29, -0.27, 0.38],
    shoulderL: [-0.24, -0.3, 0.38],
    armRollR: 8,
    springs: { rPos: [8.5, 0.42], rRot: [7.4, 0.36], rSlow: [2.5, 0.72] },
    // 슬라이드: 0.016초에 뒤로, 0.026초까지 머물고, 0.07초에 닫힘
    cycle: { back: 0.016, hold: 0.026, fwd: 0.07, kick: -38 },
    flash: { scale: 1, light: 3.2 },
    eject: { delay: 0.012, dir: [[2.1, 2.8], [1.8, 2.6], [0.2, 0.9]], speed: [2.3, 3.0] },
    fov: { v: [52, 44], w: [74, 58] },
    spread: { hip: 0.9, ads: 0.1, bloom: 0 },
    orbit: { c: [0.03, -0.12, -0.32], r: 1.05 },
    sounds: { shot: 'shot', release: 'slideRelease' },
    recoil(vm, ads, R) {
      const k = lerp(1, 0.62, ads);
      // 빠른 반동: 총이 뒤로 밀리고 총구가 들린다(좌우·기울기는 매번 조금씩 다르게)
      vm.rPos.kick([rnd(-0.12, 0.12) * k * R, 0.22 * k * R, lerp(1.35, 1.05, ads) * R]);
      vm.rRot.kick([lerp(560, 330, ads) * R, rnd(-80, 80) * k * R, rnd(-170, 170) * k * R]);
      // 느린 반동: 손목이 돌아오는 여운
      vm.rSlow.kick([0.05 * R, 0.16 * R, 95 * k * R, rnd(-40, 40) * R]);
      vm.camK.kick([lerp(62, 40, ads) * R, rnd(-10, 10) * R, rnd(-12, 12) * R]);
    },
  },
  {
    id: 'kr21',
    name: 'KR-21',
    kind: '돌격소총',
    caliber: '5.56×45mm',
    build: buildRifle,
    buildMag: buildRifleMag,
    casingGeometry: buildRifleCasingGeometry,
    clips: (p, def) => makeRifleClips(p, def),
    cap: 30,
    reserve: 120,
    modes: ['auto', 'semi'],
    interval: 60 / 720, // 분당 720발
    pose: {
      hip: { p: [0.118, -0.138, -0.272], r: [0.8, 1.4, -1.6] },
      sprint: { p: [0.101, -0.116, -0.285], r: [-5.2, 23.4, 40.4] }, // 어깨 축으로 눕혀 가슴 앞에 비스듬히
    },
    adsRelief: 0.2,
    shoulderR: [0.27, -0.25, 0.36],
    shoulderL: [-0.4, -0.34, 0.26],
    armRollR: 6,
    springs: { rPos: [10, 0.5], rRot: [8.5, 0.42], rSlow: [2.2, 0.8] },
    cycle: { back: 0.013, hold: 0.02, fwd: 0.058, kick: -30 },
    flash: { scale: 1.55, light: 4.2 },
    eject: { delay: 0.01, dir: [[2.6, 3.4], [1.0, 1.8], [0.3, 1.0]], speed: [3.0, 3.8] },
    fov: { v: [52, 42], w: [74, 54] },
    spread: { hip: 1.5, ads: 0.12, bloom: 0.32 },
    orbit: { c: [0.05, -0.1, -0.4], r: 1.45 },
    sounds: { shot: 'rshot', release: 'boltHome' },
    // n: 끊지 않고 이어 쏜 발수(0부터). 연사할수록 총구가 올라가고 좌우로 조금씩 흔들린다.
    recoil(vm, ads, R, n) {
      const k = lerp(1, 0.55, ads);
      vm.rPos.kick([rnd(-0.03, 0.03) * k * R, 0.05 * k * R, lerp(0.8, 0.6, ads) * R]);
      vm.rRot.kick([lerp(150, 70, ads) * R, rnd(-30, 30) * k * R, rnd(-60, 60) * k * R]);
      vm.rSlow.kick([0.008 * R, 0.04 * R, 18 * k * R, rnd(-10, 10) * R]);
      vm.camK.kick([lerp(15, 11, ads) * R, rnd(-5, 5) * R, rnd(-6, 6) * R]);
      const yaw = Math.sin(n * 0.75 + 0.6) * 5 + rnd(-4, 4);
      vm.climb.kick([lerp(13, 11, ads) * (n < 3 ? 1.3 : 1) * R, yaw * R]);
    },
  },
];
