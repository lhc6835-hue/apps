// 렌더링, 입력, 플레이어 이동, UI를 묶는다.
// 월드와 뷰모델은 따로 그린다: 월드를 그린 뒤 깊이만 지우고 뷰모델을 고정 시야각 카메라로 그린다.
// 그래서 총이 벽에 파묻히지 않고, 월드 시야각을 바꿔도 총 크기가 흔들리지 않는다.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Viewmodel } from './viewmodel.js';
import { World, BOUNDS } from './world.js';
import { Sfx } from './audio.js';
import { PALETTES } from './arms.js';
import { clamp, lerp } from './dyn.js';
import { FrameHold } from './retro.js';

const $ = (s) => document.querySelector(s);
const D2R = Math.PI / 180;

const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
renderer.setClearColor(0x000000, 0);

const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// 월드
const wScene = new THREE.Scene();
wScene.environment = envTex;
wScene.environmentIntensity = 0.35;
const wCam = new THREE.PerspectiveCamera(74, 1, 0.05, 400);
wCam.rotation.order = 'YXZ';
const world = new World(wScene);

// 뷰모델
const vScene = new THREE.Scene();
vScene.environment = envTex;
vScene.environmentIntensity = 0.6;
const vCam = new THREE.PerspectiveCamera(52, 1, 0.01, 5);
const vHemi = new THREE.HemisphereLight(0xd6e8ff, 0x8a7458, 0.95);
const vSun = new THREE.DirectionalLight(0xfff0d8, 2.0);
vSun.castShadow = true;
vSun.shadow.mapSize.set(1024, 1024);
Object.assign(vSun.shadow.camera, { left: -0.45, right: 0.45, top: 0.45, bottom: -0.45, near: 0.01, far: 3 });
vSun.shadow.bias = -0.0006;
vSun.shadow.normalBias = 0.002;
const vFill = new THREE.DirectionalLight(0xbfd2ff, 0.45);
vFill.position.set(-0.4, 0.2, 1);
vScene.add(vHemi, vSun, vSun.target, vFill);
const vm = new Viewmodel(vScene);
// 로우 프레임: 총·팔만 정해진 fps로 끊어서 그린다(모션 계산은 그대로)
const frames = new FrameHold(() => [...vm.rigs.flatMap((r) => [r.pose, r.carry]), vm.armR.g, vm.armL.g, ...vm.drops]);
const FPS_STEPS = [12, 8, 15, 0];
function setRetro(f) {
  frames.fps = f;
  frames.has = false;
  document.querySelectorAll('[data-fps]').forEach((b) => b.classList.toggle('on', +b.dataset.fps === f));
}

// 측면 보기용 카메라와 바닥 그림자
const oCam = new THREE.PerspectiveCamera(34, 1, 0.01, 20);
const orbit = { az: 68 * D2R, el: 12 * D2R, r: 1.05, auto: true };
const oCenter = new THREE.Vector3(0.03, -0.12, -0.32);
const oCenterT = oCenter.clone();

const sfx = new Sfx();
vm.on.sound = (n, o) => sfx.play(n, o);

// ───────── 플레이어 ─────────
const player = { p: new THREE.Vector3(0, 0, 1.6), v: new THREE.Vector3(), vy: 0, y: 0, yaw: 0, pitch: -0.035, grounded: true };
const EYE = 1.62;
const keys = new Set();
const input = { ads: false, adsToggle: false, touchAds: false, lookX: 0, lookY: 0, fireHeld: false };
let demoMove = '';
let view = 'fp';
let started = false;
let locked = false;

function look(dx, dy, sens) {
  const s = sens * (1 - vm.out.ads * 0.35);
  player.yaw -= dx * s;
  player.pitch = clamp(player.pitch - dy * s, -1.45, 1.45);
  input.lookX += dx * s;
  input.lookY += -dy * s;
}

// ───────── 탄피·연기를 월드로 옮기기 ─────────
// 뷰모델 공간의 점을 같은 화면 위치에 보이는 월드 점으로 바꾼다(시야각 차이 보정).
const _p = new THREE.Vector3();
function vmToWorld(p) {
  const k = Math.tan((wCam.fov * D2R) / 2) / Math.tan((vCam.fov * D2R) / 2);
  _p.set(p.x * k, p.y * k, p.z);
  return wCam.localToWorld(_p.clone());
}
function vmDirToWorld(v) {
  return v.clone().applyQuaternion(wCam.quaternion);
}
vm.on.casing = ({ pos, vel, def }) => {
  const wp = vmToWorld(pos);
  const wv = vmDirToWorld(vel).add(new THREE.Vector3(player.v.x, player.vy, player.v.z));
  world.spawnCasing(wp, wv, def);
};
let hitT = 9;
vm.on.shot = ({ muzzle, def }) => {
  frames.now(); // 쏘는 순간은 바로 새 그림으로(반응이 늦어 보이지 않게)
  const wp = vmToWorld(muzzle);
  world.muzzleLight(wp);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(wCam.quaternion);
  world.smoke(wp, fwd);
  // 퍼짐: 허리 사격 > 조준, 움직일수록, 이어 쏠수록 커진다
  const S = def.spread;
  const bloom = S.bloom * Math.min(vm.streak, 8) * lerp(1, 0.35, vm.out.ads);
  const spread = (lerp(S.hip, S.ads, vm.out.ads) + bloom + Math.min(1.2, player.v.length() * 0.18) + (player.grounded ? 0 : 1.5)) * D2R;
  const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
  const dir = new THREE.Vector3(Math.cos(a) * Math.tan(r), Math.sin(a) * Math.tan(r), -1).normalize().applyQuaternion(wCam.quaternion);
  const h = world.shoot(wCam.getWorldPosition(new THREE.Vector3()), dir, (n, o) => sfx.play(n, o));
  if (h && h.plate) hitT = 0;
};
vm.on.magDrop = (def) => {
  const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const left = new THREE.Vector3(-Math.cos(player.yaw), 0, Math.sin(player.yaw));
  const p = player.p.clone().addScaledVector(fwd, 0.35).addScaledVector(left, 0.22);
  world.spawnMag(p, player.yaw + (Math.random() - 0.5) * 1.2, def);
  setTimeout(() => sfx.play('magSeat', { vol: 0.25, rate: 0.7 }), 80);
};

// ───────── HUD ─────────
const pips = $('#pips');
let pipEls = [];
let pipCap = 0;
const MODE = { auto: '연발', semi: '단발' };
function hud() {
  const d = vm.def;
  if (pipCap !== d.cap) {
    pipCap = d.cap;
    pips.innerHTML = Array.from({ length: d.cap }, () => '<i></i>').join('') + '<i class="ch"></i>';
    pips.classList.toggle('many', d.cap > 15);
    pipEls = [...pips.children];
  }
  const n = vm.mag + (vm.chambered ? 1 : 0);
  $('#mag').textContent = n;
  $('#res').textContent = vm.reserve;
  for (let i = 0; i < d.cap; i++) pipEls[i].classList.toggle('off', i >= vm.mag);
  pipEls[d.cap].classList.toggle('off', !vm.chambered);
  $('#ammo').classList.toggle('low', n <= Math.max(3, Math.round(d.cap * 0.2)));
  $('#wname').textContent = `${d.name} · ${d.caliber}`;
  $('#wmode').textContent = d.modes.length > 1 ? MODE[vm.mode] : '';
  $('#bmode').disabled = d.modes.length < 2;
  $('#bmode').querySelector('span').textContent = d.modes.length > 1 ? `사격 방식: ${MODE[vm.mode]}` : '사격 방식: 단발';
}
vm.on.change = hud;
// 무기가 바뀌면 제목, 버튼, 측면 카메라 중심을 그 무기에 맞춘다
function onWeapon(W) {
  const d = W.def;
  $('#title b').textContent = d.name;
  $('#title span').textContent = `${d.kind} 모션 테스트`;
  document.querySelectorAll('[data-w]').forEach((b) => b.classList.toggle('on', +b.dataset.w === vm.rigs.indexOf(W)));
  $('#bburst').firstChild.textContent = d.modes.includes('auto') ? '연사 1초 ' : '3발 연사 ';
  oCenterT.set(...d.orbit.c);
  orbit.rT = d.orbit.r;
  hud();
}
vm.on.weapon = onWeapon;
onWeapon(vm.W);

const NAMES = { draw: '꺼내기', holster: '넣기', reloadTac: '재장전', reloadEmpty: '빈 탄창 재장전', inspect: '점검' };

// ───────── 입력 ─────────
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'range') return;
  keys.add(e.code);
  if (!started) return;
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyR': vm.reload(); break;
    case 'KeyF': vm.inspect(); break;
    case 'KeyQ': vm.toggleHolster(); break;
    case 'Digit1': vm.switchTo(0); break;
    case 'Digit2': vm.switchTo(1); break;
    case 'KeyB': vm.toggleMode(); break;
    case 'KeyT': setSpeed(vm.timeScale < 1 ? 1 : 0.25); break;
    case 'KeyV': setView(view === 'fp' ? 'side' : 'fp'); break;
    case 'KeyL': setRetro(FPS_STEPS[(FPS_STEPS.indexOf(frames.fps) + 1) % FPS_STEPS.length]); break;
    case 'KeyH': togglePanel(); break;
    case 'Space': if (player.grounded) { player.vy = 4.7; player.grounded = false; } e.preventDefault(); break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); input.ads = false; vm.releaseTrigger(); });

let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (!started) return;
  sfx.init();
  if (e.button === 2) { input.ads = true; return; }
  if (e.button !== 0) return;
  if (view === 'side') { drag = { x: e.clientX, y: e.clientY, orbit: true }; orbit.auto = false; return; }
  if (locked) { vm.pressTrigger(); return; }
  // 포인터 잠금을 시도하고, 안 되면 끌어서 시점 돌리기
  drag = { x: e.clientX, y: e.clientY, moved: 0, t: performance.now(), held: false };
  // 마우스 잠금이 안 될 때: 가만히 누르고 있으면 사격(연발), 끌면 시점 돌리기
  if (lockFailed) {
    const d = drag;
    setTimeout(() => { if (drag === d && d.moved < 6) { d.held = true; vm.pressTrigger(); } }, 170);
  }
  try {
    const r = canvas.requestPointerLock?.();
    if (r && r.catch) r.catch(() => {});
  } catch (_) {}
});
addEventListener('mouseup', (e) => {
  if (e.button === 2) input.ads = false;
  if (e.button === 0) {
    vm.releaseTrigger();
    if (drag && !drag.orbit && !locked && !drag.held && drag.moved < 6 && performance.now() - drag.t < 300 && lockFailed) { vm.pressTrigger(); setTimeout(() => vm.releaseTrigger(), 60); }
    drag = null;
  }
});
addEventListener('mousemove', (e) => {
  if (!started) return;
  if (locked) { look(e.movementX, e.movementY, 0.0022); return; }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.orbit) { orbit.az -= dx * 0.008; orbit.el = clamp(orbit.el + dy * 0.006, -1.2, 1.3); return; }
  drag.moved += Math.abs(dx) + Math.abs(dy);
  look(dx, dy, 0.0042);
});
let wheelT = 0;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (view === 'side') { orbit.r = clamp(orbit.r * (1 + e.deltaY * 0.001), 0.45, 3); orbit.rT = orbit.r; return; }
  // 1인칭에서는 휠로 무기 바꾸기
  const now = performance.now();
  if (!started || now - wheelT < 250 || Math.abs(e.deltaY) < 4) return;
  wheelT = now;
  vm.switchTo((vm.index + (e.deltaY > 0 ? 1 : vm.rigs.length - 1)) % vm.rigs.length);
}, { passive: false });
let lockFailed = false;
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (locked) { drag = null; lockFailed = false; }
  $('#lockhint').style.opacity = !locked && started && view === 'fp' && !isTouch ? 1 : 0;
});
document.addEventListener('pointerlockerror', () => { lockFailed = true; });

// 터치: 왼쪽 막대로 이동, 화면 끌어서 시점, 버튼으로 동작
const stick = { id: null, x: 0, y: 0, cx: 0, cy: 0 };
const touchLook = new Map();
$('#stick').addEventListener('pointerdown', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  stick.id = e.pointerId; stick.cx = r.left + r.width / 2; stick.cy = r.top + r.height / 2;
  e.currentTarget.setPointerCapture(e.pointerId);
  moveStick(e);
});
function moveStick(e) {
  if (e.pointerId !== stick.id) return;
  const dx = e.clientX - stick.cx, dy = e.clientY - stick.cy;
  const l = Math.min(1, Math.hypot(dx, dy) / 50) / (Math.hypot(dx, dy) || 1);
  stick.x = dx * l; stick.y = dy * l;
  $('#stick i').style.transform = `translate(${stick.x * 40}px,${stick.y * 40}px)`;
}
$('#stick').addEventListener('pointermove', moveStick);
const endStick = (e) => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; $('#stick i').style.transform = ''; } };
$('#stick').addEventListener('pointerup', endStick);
$('#stick').addEventListener('pointercancel', endStick);
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && started) { touchLook.set(e.pointerId, { x: e.clientX, y: e.clientY }); sfx.init(); } });
canvas.addEventListener('pointermove', (e) => {
  const t = touchLook.get(e.pointerId);
  if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY;
  if (view === 'side') { orbit.auto = false; orbit.az -= dx * 0.008; orbit.el = clamp(orbit.el + dy * 0.006, -1.2, 1.3); }
  else look(dx, dy, 0.0055);
});
const endLook = (e) => touchLook.delete(e.pointerId);
canvas.addEventListener('pointerup', endLook);
canvas.addEventListener('pointercancel', endLook);
const hold = (el, down, up) => {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.init(); down(); });
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
};
hold($('#tfire'), () => vm.pressTrigger(), () => vm.releaseTrigger());
hold($('#tads'), () => { input.touchAds = !input.touchAds; $('#tads').style.background = input.touchAds ? 'rgba(255,122,26,.45)' : ''; }, () => {});
hold($('#trl'), () => vm.reload(), () => {});
hold($('#tins'), () => vm.inspect(), () => {});
hold($('#tsw'), () => vm.switchTo((vm.index + 1) % vm.rigs.length), () => {});

// ───────── 패널 ─────────
function setSpeed(s) {
  vm.timeScale = s;
  sfx.rate = Math.max(0.3, s);
  $('#speed').value = s;
  $('#speedv').textContent = Math.round(s * 100) + '%';
  document.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', +b.dataset.s === s));
}
$('#speed').addEventListener('input', (e) => setSpeed(+e.target.value));
document.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => setSpeed(+b.dataset.s)));
function setView(v) {
  view = v;
  document.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'side' && locked) document.exitPointerLock?.();
  orbit.auto = true;
  $('#lockhint').style.opacity = 0;
}
document.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.v)));
function setDemo(m) {
  demoMove = m;
  document.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
}
document.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => setDemo(b.dataset.m)));
setDemo('');
setSpeed(1);
const burst = (n, gap) => { for (let i = 0; i < n; i++) setTimeout(() => { vm.pressTrigger(); setTimeout(() => vm.releaseTrigger(), 50); }, (i * gap) / Math.max(vm.timeScale, 0.05)); };
// 연발 무기: 방아쇠를 1초 동안 당기고 있는다
const holdFire = (sec) => { vm.pressTrigger(); setTimeout(() => vm.releaseTrigger(), (sec * 1000) / Math.max(vm.timeScale, 0.05)); };
const actions = {
  fire: () => burst(1, 0),
  burst: () => (vm.def.modes.includes('auto') && vm.mode === 'auto' ? holdFire(1) : burst(3, 170)),
  mode: () => vm.toggleMode(),
  ads: () => { input.adsToggle = !input.adsToggle; $('#bads').classList.toggle('on', input.adsToggle); },
  reload: () => vm.reload(),
  empty: () => {
    if (vm.reserve <= 0) vm.refill();
    if (vm.locked) { vm.reload(); return; }
    vm.emptyMag();
    burst(1, 0);
    setTimeout(() => vm.reload(), 520 / Math.max(vm.timeScale, 0.05));
  },
  inspect: () => vm.inspect(),
  holster: () => vm.toggleHolster(),
  refill: () => vm.refill(),
};
document.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => { sfx.init(); actions[b.dataset.a](); }));
document.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => { sfx.init(); vm.switchTo(+b.dataset.w); }));
document.querySelectorAll('[data-fps]').forEach((b) => b.addEventListener('click', () => setRetro(+b.dataset.fps)));
setRetro(12);
document.querySelectorAll('[data-l]').forEach((c) => c.addEventListener('change', () => { vm.layers[c.dataset.l] = c.checked; }));
$('#sw').innerHTML = PALETTES.map((p, i) => `<button data-p="${i}" class="${i ? '' : 'on'}"><span style="background:#${p.skin.toString(16).padStart(6, '0')}"></span><span style="background:#${p.sleeve.toString(16).padStart(6, '0')}"></span>${p.name}</button>`).join('');
$('#sw').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  vm.setPalette(+b.dataset.p);
  $('#sw').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#snd').addEventListener('click', () => {
  sfx.init();
  sfx.setOn(!sfx.on);
  $('#snd').textContent = sfx.on ? '효과음 켜짐' : '효과음 꺼짐';
  $('#snd').classList.toggle('on', sfx.on);
});
function togglePanel() {
  const p = $('#panel');
  p.classList.toggle('closed');
  const open = !p.classList.contains('closed');
  $('#ptoggle').textContent = open ? '접기' : '모션 패널';
  $('#ptoggle').setAttribute('aria-expanded', open);
  $('#ph').style.display = open ? '' : 'none';
}
$('#ptoggle').addEventListener('click', togglePanel);
if (innerWidth < 760) togglePanel();

$('#go').addEventListener('click', () => {
  started = true;
  sfx.init();
  $('#start').style.display = 'none';
  if (!isTouch) {
    try { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => { lockFailed = true; }); } catch (_) { lockFailed = true; }
  }
  canvas.focus();
  vm.play('draw');
});

// ───────── 크기 ─────────
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  for (const c of [wCam, vCam, oCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  // 세로로 긴 화면: 시야각을 넓히고 총을 가운데로 당긴다
  const asp = w / h;
  fovK = clamp(1.5 / asp, 1, 1.5);
  vm.xScale = clamp((asp - 0.4) / 1.0, 0.25, 1);
}
let fovK = 1;
addEventListener('resize', resize);
resize();

// ───────── 루프 ─────────
const vin = { lookX: 0, lookY: 0, speed: 0, vLat: 0, vFwd: 0, vy: 0, grounded: true, landed: 0, sprint: false, ads: false };
let last = performance.now();
let fpsAvg = 60;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const sunDirW = new THREE.Vector3().copy(world.sun.position).sub(world.sun.target.position).normalize();

function frame(now) {
  const dtR = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsAvg = lerp(fpsAvg, 1 / Math.max(dtR, 1e-3), 0.05);
  const dt = Math.min(dtR, 0.05) * vm.timeScale;

  // 이동
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  let mx = 0, mz = 0;
  if (started) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    mx += stick.x; mz += stick.y;
  }
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const adsOn = input.ads || input.adsToggle || input.touchAds;
  const running = (sprint || Math.hypot(stick.x, stick.y) > 0.95) && mz < -0.3 && !adsOn;
  const spd = running ? 6.6 : adsOn ? 2.6 : 4.3;
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  const want = new THREE.Vector3((mx * cy + mz * sy) * spd, 0, (-mx * sy + mz * cy) * spd);
  const acc = 1 - Math.exp(-dt * (player.grounded ? 11 : 2));
  player.v.lerp(want, acc);
  player.p.addScaledVector(player.v, dt);
  player.p.x = clamp(player.p.x, BOUNDS.x0, BOUNDS.x1);
  player.p.z = clamp(player.p.z, BOUNDS.z0, BOUNDS.z1);
  let landed = 0;
  if (!player.grounded) {
    player.vy -= 13 * dt;
    player.y += player.vy * dt;
    if (player.y <= 0) { landed = -player.vy; player.y = 0; player.vy = 0; player.grounded = true; }
  }

  // 뷰모델 입력
  const lv = new THREE.Vector3(player.v.x, 0, player.v.z);
  const right = new THREE.Vector3(cy, 0, -sy), fwd = new THREE.Vector3(-sy, 0, -cy);
  vin.lookX = input.lookX; vin.lookY = input.lookY;
  input.lookX = input.lookY = 0;
  vin.speed = lv.length(); vin.vLat = lv.dot(right); vin.vFwd = lv.dot(fwd);
  vin.sprint = running;
  if (demoMove) {
    vin.speed = demoMove === 'run' ? 6.6 : 4.3;
    vin.vFwd = vin.speed;
    vin.sprint = demoMove === 'run' && !adsOn;
  }
  vin.vy = player.vy; vin.grounded = player.grounded; vin.landed = landed;
  vin.ads = adsOn;
  // 중력 방향을 카메라 공간으로(떨어지는 탄창용)
  vm.gravityCam.set(0, -9.8, 0).applyQuaternion(_q.copy(wCam.quaternion).invert());
  const out = vm.update(dtR, vin);
  frames.tick(Math.min(dtR, 1 / 20) * vm.timeScale); // 슬로모션이면 한 장을 그만큼 오래 보여 준다

  // 카메라
  wCam.position.set(player.p.x, player.y + EYE, player.p.z);
  _e.set(player.pitch + out.cam[0] * D2R, player.yaw + out.cam[1] * D2R, out.cam[2] * D2R, 'YXZ');
  wCam.quaternion.setFromEuler(_e);
  const F = vm.def.fov;
  wCam.fov = Math.min(100, (lerp(F.w[0], F.w[1], out.ads) + out.sprint * 4) * fovK);
  vCam.fov = Math.min(90, lerp(F.v[0], F.v[1], out.ads) * fovK);
  wCam.updateProjectionMatrix();
  vCam.updateProjectionMatrix();
  wCam.updateMatrixWorld();

  // 뷰모델 조명을 월드 해 방향에 맞춘다(돌아보면 총의 명암도 바뀐다)
  _q.copy(wCam.quaternion).invert();
  vSun.position.copy(sunDirW).applyQuaternion(_q).multiplyScalar(1.5);
  vSun.target.position.set(0, 0, 0);
  vHemi.position.set(0, 1, 0).applyQuaternion(_q);
  vScene.environmentRotation.setFromQuaternion(_q);

  world.update(dt, (n, o) => sfx.play(n, o));

  // HUD
  const showX = started && view === 'fp' && vm.visible && out.ads < 0.4 && out.sprint < 0.5;
  const SP = vm.def.spread;
  const gap = 8 + (Math.min(1.2, player.v.length() * 0.18) + lerp(SP.hip, SP.ads, out.ads)) * 9 + Math.min(16, out.recoil * 10);
  const xs = $('#xh').children;
  xs[0].style.top = -gap - 9 + 'px'; xs[1].style.top = gap + 'px';
  xs[2].style.left = -gap - 9 + 'px'; xs[3].style.left = gap + 'px';
  $('#xh').style.opacity = showX ? 1 : 0;
  hitT += dtR;
  $('#hit').style.opacity = hitT < 0.18 ? 1 - hitT / 0.18 : 0;
  const empty = vm.mag + (vm.chambered ? 1 : 0) === 0 && vm.visible && !vm.cur;
  $('#prompt').style.opacity = empty && view === 'fp' ? 1 : 0;
  const st = vm.cur ? `${NAMES[vm.cur.name] || vm.cur.name} ${vm.cur.t.toFixed(2)}s` : !vm.visible ? '넣어 둠' : vm.triggerHeld && vm.mode === 'auto' && vm.chambered ? '연사' : out.ads > 0.5 ? '조준' : out.sprint > 0.5 ? '달리기' : vin.speed > 0.5 ? '이동' : '대기';
  $('#st').textContent = st + (vm.timeScale < 1 ? ` · 속도 ${Math.round(vm.timeScale * 100)}%` : '');
  $('#fps').textContent = ` · ${Math.round(fpsAvg)} fps`;

  // 그리기
  renderer.clear();
  if (view === 'fp') {
    renderer.render(wScene, wCam);
    renderer.clearDepth();
    frames.apply();
    renderer.render(vScene, vCam);
    frames.restore();
  } else {
    if (orbit.auto) orbit.az += dtR * 0.18;
    // 무기를 바꾸면 측면 카메라가 새 무기 크기에 맞춰 부드럽게 물러난다
    const kk = 1 - Math.exp(-dtR * 4);
    oCenter.lerp(oCenterT, kk);
    orbit.r += ((orbit.rT ?? orbit.r) - orbit.r) * kk;
    oCam.position.set(
      oCenter.x + orbit.r * Math.sin(orbit.az) * Math.cos(orbit.el),
      oCenter.y + orbit.r * Math.sin(orbit.el),
      oCenter.z + orbit.r * Math.cos(orbit.az) * Math.cos(orbit.el)
    );
    oCam.lookAt(oCenter);
    frames.apply();
    renderer.render(vScene, oCam);
    frames.restore();
  }
  requestAnimationFrame(frame);
}

// 준비 완료
$('#go').disabled = false;
$('#go').textContent = '시작하기';
$('#loading').textContent = isTouch ? '왼쪽 막대로 이동, 화면을 끌어서 시점을 돌려요' : '클릭하면 마우스가 화면에 잠겨요 · Esc로 해제';
requestAnimationFrame(frame);

// 확인용 훅
window.__kp9 = { vm, world, player, frames, setRetro, setView, setSpeed, setDemo, input, orbit, actions, start: () => $('#go').click() };
window.__vm = window.__kp9;
