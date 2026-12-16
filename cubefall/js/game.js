// CUBEFALL: 웨이브 생존 PvE. 권총 KP-9와 소총 KR-21(무기 모션 데모의 뷰모델을 그대로 쓴다)로
// 큐브 생명체의 껍질을 깎고 코어를 부순다.
//
// 그리기: 월드(맵·적·파편) → 깊이만 지우고 뷰모델(총·팔) → 블룸 → 톤 매핑.
// 뷰모델은 FrameHold로 12fps 스톱모션처럼 끊어서 보여 줄 수 있다(모션 계산은 그대로).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Viewmodel } from 'wm/viewmodel.js';
import { FrameHold } from 'wm/retro.js';
import { CityMap, GATES, STAIRS } from './map.js';
import { Debris } from './debris.js';
import { Enemy, Spit } from './enemies.js';
import { GameAudio } from './sound.js';
import { Fx } from './fx.js';
import { Nav } from './nav.js';

const $ = (s) => document.querySelector(s);
const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);

// 무기 세기: core = 코어 피해, chip = 깎는 반지름(칸), power = 파편 튀는 세기, push = 밀어내기
const GUN = {
  kp9: { core: 30, chip: 2.2, power: 1.25, push: 0.9 },
  kr21: { core: 11, chip: 1.4, power: 0.85, push: 0.35 },
};
const RIFLE_MAX = 240;

// ───────── 렌더러 ─────────
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
let gfx = localStorage.getItem('cf_gfx') || 'high';
let pixelScale = 1;

const wScene = new THREE.Scene();
const wCam = new THREE.PerspectiveCamera(74, 1, 0.05, 260);
wCam.rotation.order = 'YXZ';
const map = new CityMap(wScene);
map.bakeEnv(renderer);
const debris = new Debris(wScene, map);
const nav = new Nav(map);
const navBig = new Nav(map, 2); // 브루트·골렘(넓은 길만)
const audio = new GameAudio();
const fx = new Fx(wScene, map, audio);

// 뷰모델(총·팔)
const vScene = new THREE.Scene();
vScene.environment = wScene.environment;
vScene.environmentIntensity = 0.4;
const vCam = new THREE.PerspectiveCamera(52, 1, 0.01, 5);
const vHemi = new THREE.HemisphereLight(0xb8c8ff, 0x3a2050, 1.0);
const vKey = new THREE.DirectionalLight(0xffe8f4, 1.5);
vKey.castShadow = true;
vKey.shadow.mapSize.set(1024, 1024);
Object.assign(vKey.shadow.camera, { left: -0.45, right: 0.45, top: 0.45, bottom: -0.45, near: 0.01, far: 3 });
vKey.shadow.bias = -0.0006; vKey.shadow.normalBias = 0.002;
const vRimC = new THREE.DirectionalLight(0x2ef2ff, 0.7);
vRimC.position.set(0.8, 0.3, -0.4);
const vRimM = new THREE.DirectionalLight(0xff2bd6, 0.55);
vRimM.position.set(-0.9, 0.1, -0.2);
vScene.add(vHemi, vKey, vKey.target, vRimC, vRimM);
const vm = new Viewmodel(vScene);
vm.setPalette(2); // 장갑
const frames = new FrameHold(() => [...vm.rigs.flatMap((r) => [r.pose, r.carry]), vm.armR.g, vm.armL.g, ...vm.drops]);
frames.fps = +(localStorage.getItem('cf_fps') ?? 12);
const kp = vm.rigs[0], kr = vm.rigs[1];

// 후처리(블룸)
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
const rpW = new RenderPass(wScene, wCam);
const rpV = new RenderPass(vScene, vCam);
rpV.clear = false; rpV.clearDepth = true;
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.95);
composer.addPass(rpW); composer.addPass(rpV); composer.addPass(bloom); composer.addPass(new OutputPass());

// ───────── 플레이어 ─────────
const EYE = 1.62;
const player = {
  p: new THREE.Vector3(0, 0, 2.5), feet: 0, v: new THREE.Vector3(), vy: 0, grounded: true,
  yaw: Math.PI, pitch: -0.05, hp: 100, lastHurt: -9, eyeY: 0,
  eye: new THREE.Vector3(), center: new THREE.Vector3(),
};
function resetPlayer() {
  player.p.set(0, 0, 9.6);
  player.feet = map.floorAt(0, 9.6, 0.3, 5);
  player.eyeY = player.feet + EYE;
  player.v.set(0, 0, 0); player.vy = 0; player.grounded = true;
  player.yaw = 0; player.pitch = -0.04; player.hp = 100; player.lastHurt = -9;
}

// ───────── 게임 상태 ─────────
const G = {
  scene: wScene, map, debris, audio, player, nav, navBig, navT: 0, enemies: [], spits: [], stairs: STAIRS,
  state: 'title', time: 0, wave: 0, score: 0, kills: 0, shots: 0, hits: 0,
  queue: [], spawnT: 0, breakT: 0, waveTotal: 0, combo: 0, comboT: 0, trauma: 0, chipT: 0,
  los(a, b) {
    const d = b.clone().sub(a); const L = d.length(); d.divideScalar(L);
    const h = map.raycast(a, d, L);
    return !h || h.t > L - 0.2;
  },
  hurt(dmg, from) {
    if (G.state !== 'play' || G.god) return;
    player.hp -= dmg;
    player.lastHurt = G.time;
    audio.play('hurt', { vol: 0.9, rate: rnd(0.7, 0.85) });
    G.trauma = Math.min(1, G.trauma + dmg / 40);
    vm.shake.kick([0, -0.01, 0.02, -18, rnd(-8, 8), rnd(-10, 10)]);
    vigT = 0;
    // 맞은 방향 표시
    const a = Math.atan2(from.x - player.p.x, from.z - player.p.z);
    dmgDir(a);
    if (player.hp <= 0) gameOver();
  },
  shake(k) { G.trauma = Math.min(1, G.trauma + k); },
  shockwave(p, R, c) { fx.shockwave(p, R, c); },
  spit(from) { G.spits.push(new Spit(G, from, player.eye)); },
  chipSound(p) {
    if (G.time - G.chipT < 0.035) return;
    G.chipT = G.time;
    audio.play(['chip0', 'chip1', 'chip2'][(Math.random() * 3) | 0], { pos: p, vol: 0.75, rate: rnd(0.9, 1.25) });
  },
  onKill(e, c) {
    G.kills++;
    G.combo = G.comboT > 0 ? G.combo + 1 : 1;
    G.comboT = 3;
    const mult = 1 + Math.min(G.combo - 1, 9) * 0.25;
    const pts = Math.round(e.T.score * mult * (1 + G.wave * 0.05));
    G.score += pts;
    pop(c, `+${pts}`, e.T.boss || G.combo > 2);
    feed(`${e.T.name} 코어 파괴${G.combo > 1 ? ` · 연속 ${G.combo}` : ''}`);
    const col = e.type === 'spitter' ? 0xff2bd6 : e.type === 'golem' ? 0xffb020 : 0xff5a1a;
    fx.boom(c, col, e.T.boss ? 2.5 : e.type === 'brute' ? 1.5 : 1);
    audio.play('shatter', { pos: c, vol: 0.9, rate: rnd(0.8, 1.1) });
    audio.play(e.T.boss ? 'boomBig' : 'boom', { pos: c, vol: e.T.boss ? 1.2 : 0.8, rate: rnd(0.9, 1.1) });
    audio.play('pour0', { pos: c, vol: 0.9, delay: 0.18, rate: e.type === 'crawler' ? 1.1 : 0.85 });
    audio.play('pour1', { pos: c, vol: 0.8, delay: 0.45, rate: rnd(0.8, 1) });
    if (e.type !== 'crawler') audio.play('pour2', { pos: c, vol: 0.7, delay: 0.7, rate: 0.8 });
    G.shake(e.T.boss ? 0.6 : 0.08);
    // 떨어뜨리는 것
    const ground = new THREE.Vector3(c.x, Math.max(c.y, 0.6), c.z);
    if (e.T.boss || e.type === 'brute' || Math.random() < (e.type === 'spitter' ? 0.45 : 0.3)) fx.drop('ammo', ground);
    if (e.T.boss || Math.random() < (e.type === 'brute' ? 0.6 : 0.12)) fx.drop('hp', ground);
    if (e.T.boss) { fx.drop('ammo', ground); fx.drop('hp', ground); }
    hitMark('kill');
  },
};

// ───────── 웨이브 ─────────
function waveList(n) {
  const L = [];
  if (n % 5 === 0) {
    L.push('golem');
    for (let i = 0; i < 4 + n; i++) L.push(i % 4 === 3 ? 'spitter' : 'crawler');
    return L;
  }
  const crawl = Math.min(2 + n * 2, 22), spit = n >= 2 ? Math.min(Math.floor(n * 0.7), 7) : 0, brute = n >= 3 ? Math.min(Math.floor((n - 1) / 2), 4) : 0;
  for (let i = 0; i < crawl; i++) L.push('crawler');
  for (let i = 0; i < spit; i++) L.splice(((i + 1) * L.length / (spit + 1)) | 0, 0, 'spitter');
  for (let i = 0; i < brute; i++) L.splice(((i + 1) * L.length / (brute + 1)) | 0, 0, 'brute');
  return L;
}
function startWave(n) {
  G.wave = n;
  G.queue = waveList(n);
  G.waveTotal = G.queue.length;
  G.spawnT = 1.2;
  banner(`WAVE ${String(n).padStart(2, '0')}`, n % 5 === 0 ? '골렘 출현' : '큐브체 접근', n % 5 === 0 ? '거대한 코어 반응이 감지됐어요' : `${G.waveTotal}개체`);
  audio.play('ui', { vol: 0.8 });
  audio.music(n % 5 === 0 ? 'march' : n % 2 ? 'run' : 'brute');
  $('#wave').textContent = n;
}
function spawnOne() {
  const type = G.queue.shift();
  // 플레이어에게서 먼 문을 더 자주 고른다
  const w = GATES.map((g) => Math.hypot(g.x - player.p.x, g.z - player.p.z) ** 2);
  let r = Math.random() * w.reduce((a, b) => a + b, 0), gi = 0;
  for (; gi < w.length - 1; gi++) { r -= w[gi]; if (r <= 0) break; }
  const e = new Enemy(type, G, GATES[gi]);
  // 같은 문에서 겹치지 않게 옆으로 조금
  const side = rnd(-1.6, 1.6);
  e.pos.x += GATES[gi].dir[1] * side; e.pos.z += GATES[gi].dir[0] * side;
  G.enemies.push(e);
  map.pulseGate(gi);
  audio.play('spawn', { pos: e.pos, vol: 1, rate: type === 'golem' ? 0.6 : rnd(0.9, 1.1) });
  if (type === 'golem') audio.play('growl', { pos: e.pos, vol: 1, rate: 0.6, delay: 0.8 });
}
function updateWaves(dt) {
  if (G.state !== 'play') return;
  const alive = G.enemies.filter((e) => !e.dead).length;
  if (G.queue.length) {
    G.spawnT -= dt;
    const maxAlive = Math.min(3 + G.wave * 1.5, 15);
    if (G.spawnT <= 0 && alive < maxAlive) {
      spawnOne();
      G.spawnT = Math.max(0.45, 1.3 - G.wave * 0.06) * rnd(0.7, 1.3);
    }
  } else if (alive === 0 && G.breakT <= 0) {
    // 웨이브 끝
    const bonus = 250 * G.wave;
    G.score += bonus;
    banner('WAVE CLEAR', `웨이브 ${G.wave} 정리`, `보너스 +${bonus} · 다음 웨이브까지 8초`);
    audio.play('beep', { vol: 0.8 });
    feed(`보너스 +${bonus}`);
    G.breakT = 8;
    player.hp = Math.min(100, player.hp + 20);
    for (const s of map.stations) { s.ready = true; s.cd = 0; }
  }
  if (G.breakT > 0) {
    G.breakT -= dt;
    if (G.breakT <= 0) startWave(G.wave + 1);
  }
}

// ───────── 사격 ─────────
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
function vmToWorld(p) {
  const k = Math.tan((wCam.fov * D2R) / 2) / Math.tan((vCam.fov * D2R) / 2);
  return wCam.localToWorld(new THREE.Vector3(p.x * k, p.y * k, p.z));
}
function raycastAll(o, d, maxT = 220) {
  let best = { t: maxT, kind: 'none' };
  const mh = map.raycast(o, d, maxT);
  if (mh) best = { t: mh.t, kind: 'map', n: new THREE.Vector3(...mh.n) };
  for (const e of G.enemies) {
    if (e.dead || e.state === 'spawn') continue;
    const c = e.center;
    const ocx = c.x - o.x, ocy = c.y - o.y, ocz = c.z - o.z;
    const tca = ocx * d.x + ocy * d.y + ocz * d.z;
    if (tca < -e.radius) continue;
    const d2 = ocx * ocx + ocy * ocy + ocz * ocz - tca * tca;
    if (d2 > e.radius * e.radius || tca - e.radius > best.t) continue;
    const h = e.body.raycast(o, d, best.t);
    if (h && h.t < best.t) best = { t: h.t, kind: 'enemy', e, h, n: h.n };
  }
  for (const s of G.spits) {
    if (s.dead) continue;
    const oc = s.pos.clone().sub(o); const tca = oc.dot(d);
    if (tca < 0 || tca > best.t) continue;
    if (oc.lengthSq() - tca * tca < s.r * s.r) best = { t: tca, kind: 'spit', s };
  }
  return best;
}
vm.on.shot = ({ muzzle, def }) => {
  frames.now();
  const wp = vmToWorld(muzzle);
  fx.flashMuzzle(wp, def.id === 'kp9' ? 1 : 0.8);
  if (G.state !== 'play') return;
  G.shots++;
  const S = def.spread;
  const bloomS = S.bloom * Math.min(vm.streak, 8) * lerp(1, 0.35, vm.out.ads);
  const spread = (lerp(S.hip, S.ads, vm.out.ads) * 0.8 + bloomS + Math.min(1.2, player.v.length() * 0.15) + (player.grounded ? 0 : 1.5)) * D2R;
  const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
  _d.set(Math.cos(a) * Math.tan(r), Math.sin(a) * Math.tan(r), -1).normalize().applyQuaternion(wCam.quaternion);
  wCam.getWorldPosition(_o);
  const h = raycastAll(_o, _d);
  const end = _o.clone().addScaledVector(_d, h.t);
  fx.tracer(wp, end);
  const W = GUN[def.id];
  if (h.kind === 'enemy') {
    G.hits++;
    const res = h.e.hit(h.h, _d.clone(), W);
    if (res === 'core') hitMark('core');
    else if (res === 'shell') hitMark('shell');
  } else if (h.kind === 'spit') {
    G.hits++;
    h.s.burst(true);
    hitMark('core');
    G.score += 25;
    pop(end, '+25', false);
  } else if (h.kind === 'map') {
    fx.decal(end, h.n);
    const gray = new THREE.Color(0.5, 0.5, 0.55), spark = new THREE.Color(1, 0.6, 0.2);
    for (let i = 0; i < 4; i++) debris.spawn(end.clone().addScaledVector(h.n, 0.03), h.n.clone().multiplyScalar(rnd(1, 3)).add(new THREE.Vector3(rnd(-1, 1), rnd(0, 2), rnd(-1, 1))), gray, rnd(0.02, 0.04), 0, 0.6);
    for (let i = 0; i < 3; i++) debris.spawn(end.clone().addScaledVector(h.n, 0.03), h.n.clone().multiplyScalar(rnd(3, 6)).add(new THREE.Vector3(rnd(-2, 2), rnd(0, 3), rnd(-2, 2))), spark, 0.015, 4, 0.25);
    if (Math.random() < 0.5) audio.play('chip2', { pos: end, vol: 0.35, rate: rnd(1.4, 1.8) });
  }
};
vm.on.sound = (n, o) => audio.vm(n, o, vm.def.id);
vm.on.casing = ({ pos, vel, def }) => {
  const wp = vmToWorld(pos);
  const wv = vel.clone().applyQuaternion(wCam.quaternion).add(new THREE.Vector3(player.v.x, player.vy, player.v.z));
  fx.casing(wp, wv, def);
};
vm.on.magDrop = (def) => {
  const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const left = new THREE.Vector3(-Math.cos(player.yaw), 0, Math.sin(player.yaw));
  const p = player.p.clone().addScaledVector(fwd, 0.35).addScaledVector(left, 0.2);
  p.y = player.feet + 0.9;
  fx.mag(p, player.yaw + rnd(-0.6, 0.6), def);
};
vm.on.change = () => { kp.reserve = 999; hud(); };
vm.on.weapon = () => hud();

// ───────── HUD ─────────
const hpbar = $('#hpbar');
hpbar.innerHTML = '<i></i>'.repeat(20);
const hpSegs = [...hpbar.children];
let vigT = 9, hitT = 9;
function hud() {
  const d = vm.def;
  const n = vm.mag + (vm.chambered ? 1 : 0);
  $('#mag').textContent = n;
  $('#res').textContent = d.id === 'kp9' ? '/ ∞' : `/ ${vm.reserve}`;
  $('#wname').innerHTML = `<b>${d.name}</b> · ${d.kind}<span id="wmode">${d.modes.length > 1 ? (vm.mode === 'auto' ? '연발' : '단발') : ''}</span>`;
  $('#ammo').classList.toggle('low', n <= Math.max(2, Math.round(d.cap * 0.2)));
  document.querySelectorAll('[data-slot]').forEach((s) => s.classList.toggle('on', +s.dataset.slot === vm.index));
}
function hpHud() {
  const hp = Math.max(0, Math.ceil(player.hp));
  $('#hpn').textContent = hp;
  hpSegs.forEach((s, i) => s.classList.toggle('off', i >= Math.ceil(hp / 5)));
  $('#hpbox').classList.toggle('low', hp <= 30);
  $('#lowhp').style.opacity = hp <= 30 && G.state === 'play' ? 1 : 0;
}
function hitMark(kind) {
  const h = $('#hitm');
  h.className = kind;
  hitT = 0;
  if (kind === 'kill') audio.play('beep', { vol: 0.25, rate: 1.6 });
}
function dmgDir(a) {
  const el = document.createElement('i');
  $('#dmg').appendChild(el);
  el.dataset.a = a;
  el.dataset.t = G.time;
}
function banner(a, b, c) {
  $('#ba').textContent = a; $('#bb').textContent = b; $('#bc').textContent = c;
  const el = $('#banner');
  el.classList.add('on');
  clearTimeout(banner.t);
  banner.t = setTimeout(() => el.classList.remove('on'), 2600);
}
function feed(t) {
  const d = document.createElement('div');
  d.textContent = t;
  $('#feed').prepend(d);
  setTimeout(() => d.remove(), 3000);
  while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
}
const pops = [];
function pop(p, text, big) {
  const el = document.createElement('div');
  el.className = 'pop' + (big ? ' big' : '');
  el.textContent = text;
  $('#pops').appendChild(el);
  pops.push({ el, p: p.clone(), t: 0 });
}
const radar = $('#radar').getContext('2d');
function drawRadar() {
  const W = 264, R = 120, S = R / 30; // 30m가 가장자리
  radar.clearRect(0, 0, W, W);
  radar.save();
  radar.translate(W / 2, W / 2);
  radar.beginPath(); radar.arc(0, 0, R, 0, Math.PI * 2);
  radar.fillStyle = 'rgba(8,6,22,.72)'; radar.fill();
  radar.strokeStyle = 'rgba(46,242,255,.4)'; radar.lineWidth = 2; radar.stroke();
  radar.strokeStyle = 'rgba(46,242,255,.12)';
  for (const rr of [R / 3, (R * 2) / 3]) { radar.beginPath(); radar.arc(0, 0, rr, 0, Math.PI * 2); radar.stroke(); }
  radar.clip();
  const cy = Math.cos(player.yaw), sy = Math.sin(player.yaw);
  const tp = (x, z) => { const dx = x - player.p.x, dz = z - player.p.z; return [(dx * cy - dz * sy) * S, (dx * sy + dz * cy) * S]; };
  // 문, 탄약 자판기
  for (const g of GATES) { const [x, y] = tp(g.x, g.z); radar.fillStyle = 'rgba(255,43,214,.7)'; radar.fillRect(x - 6, y - 6, 12, 12); }
  for (const s of map.stations) { const [x, y] = tp(s.pos.x, s.pos.z); radar.fillStyle = s.ready ? '#5dff6a' : 'rgba(93,255,106,.3)'; radar.beginPath(); radar.arc(x, y, 6, 0, Math.PI * 2); radar.fill(); }
  for (const e of G.enemies) {
    if (e.dead) continue;
    const [x, y] = tp(e.pos.x, e.pos.z);
    const col = e.type === 'crawler' ? '#ff7a2a' : e.type === 'spitter' ? '#ff2bd6' : e.type === 'golem' ? '#ffb020' : '#ff3b30';
    const s = e.type === 'golem' ? 11 : e.type === 'brute' ? 8 : 5.5;
    radar.fillStyle = col; radar.shadowColor = col; radar.shadowBlur = 8;
    radar.fillRect(x - s / 2, y - s / 2, s, s);
  }
  radar.shadowBlur = 0;
  radar.restore();
  // 나
  radar.save(); radar.translate(W / 2, W / 2);
  radar.fillStyle = '#2ef2ff';
  radar.beginPath(); radar.moveTo(0, -11); radar.lineTo(8, 8); radar.lineTo(0, 4); radar.lineTo(-8, 8); radar.closePath(); radar.fill();
  radar.restore();
}

// ───────── 입력 ─────────
const keys = new Set();
const input = { ads: false, touchAds: false, lookX: 0, lookY: 0 };
let sens = +(localStorage.getItem('cf_sens') || 1);
let locked = false, lockFailed = false;
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
function look(dx, dy, s) {
  const k = s * sens * (1 - vm.out.ads * 0.4);
  player.yaw -= dx * k;
  player.pitch = clamp(player.pitch - dy * k, -1.45, 1.45);
  input.lookX += dx * k; input.lookY += -dy * k;
}
function requestLock() {
  if (isTouch) return;
  try { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => { lockFailed = true; }); } catch (_) { lockFailed = true; }
}
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (G.state !== 'play' || e.repeat) return;
  switch (e.code) {
    case 'KeyR': vm.reload(); break;
    case 'KeyF': vm.inspect(); break;
    case 'Digit1': vm.switchTo(0); break;
    case 'Digit2': vm.switchTo(1); break;
    case 'KeyQ': vm.switchTo(1 - vm.index); break;
    case 'KeyB': vm.toggleMode(); break;
    case 'KeyP': pauseGame(); break;
    case 'Space': jump(); e.preventDefault(); break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); input.ads = false; vm.releaseTrigger(); });
let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (G.state !== 'play' || isTouch) return;
  audio.init();
  if (e.button === 2) { input.ads = true; return; }
  if (e.button !== 0) return;
  if (locked) { vm.pressTrigger(); return; }
  drag = { x: e.clientX, y: e.clientY, moved: 0, t: performance.now(), held: false };
  if (lockFailed) {
    const d = drag;
    setTimeout(() => { if (drag === d && d.moved < 6) { d.held = true; vm.pressTrigger(); } }, 160);
  } else requestLock();
});
addEventListener('mouseup', (e) => {
  if (e.button === 2) input.ads = false;
  if (e.button === 0) {
    vm.releaseTrigger();
    if (drag && !locked && !drag.held && drag.moved < 6 && performance.now() - drag.t < 300 && lockFailed) { vm.pressTrigger(); setTimeout(() => vm.releaseTrigger(), 60); }
    drag = null;
  }
});
addEventListener('mousemove', (e) => {
  if (G.state !== 'play' || isTouch) return;
  if (locked) { look(e.movementX, e.movementY, 0.0022); return; }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  look(dx, dy, 0.004);
});
let wheelT = 0;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const now = performance.now();
  if (G.state !== 'play' || now - wheelT < 250 || Math.abs(e.deltaY) < 4) return;
  wheelT = now;
  vm.switchTo(1 - vm.index);
}, { passive: false });
document.addEventListener('pointerlockchange', () => {
  const was = locked;
  locked = document.pointerLockElement === canvas;
  if (locked) { drag = null; lockFailed = false; }
  if (was && !locked && G.state === 'play') pauseGame();
});
document.addEventListener('pointerlockerror', () => { lockFailed = true; });

// 터치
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
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && G.state === 'play') { touchLook.set(e.pointerId, { x: e.clientX, y: e.clientY }); audio.init(); } });
canvas.addEventListener('pointermove', (e) => {
  const t = touchLook.get(e.pointerId);
  if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY;
  look(dx, dy, 0.005);
});
const endLook = (e) => touchLook.delete(e.pointerId);
canvas.addEventListener('pointerup', endLook);
canvas.addEventListener('pointercancel', endLook);
const hold = (el, down, up) => {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); audio.init(); down(); });
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
};
hold($('#tfire'), () => vm.pressTrigger(), () => vm.releaseTrigger());
hold($('#tads'), () => { input.touchAds = !input.touchAds; $('#tads').classList.toggle('on', input.touchAds); }, () => {});
hold($('#tjump'), () => jump(), () => {});
hold($('#trl'), () => vm.reload(), () => {});
hold($('#tsw'), () => vm.switchTo(1 - vm.index), () => {});
hold($('#tpause'), () => pauseGame(), () => {});

function jump() { if (player.grounded) { player.vy = 5.4; player.grounded = false; } }

// ───────── 화면 전환 ─────────
function showScreen(id) {
  for (const s of ['title', 'pause', 'over']) $('#' + s).classList.toggle('hide', s !== id);
  $('#hud').classList.toggle('on', id === null || id === 'pause');
  document.body.classList.toggle('playing', id === null);
}
function clearWorld() {
  for (const e of G.enemies) e.dispose();
  for (const s of G.spits) s.burst(false);
  G.enemies = []; G.spits = [];
  debris.clear(); fx.clear();
}
function newGame() {
  audio.init();
  clearWorld();
  resetPlayer();
  Object.assign(G, { wave: 0, score: 0, kills: 0, shots: 0, hits: 0, queue: [], breakT: 0, combo: 0, comboT: 0, trauma: 0 });
  kp.mag = kp.def.cap; kp.chambered = true; kp.locked = false; kp.reserve = 999;
  kr.mag = kr.def.cap; kr.chambered = true; kr.locked = false; kr.reserve = 120;
  for (const s of map.stations) { s.ready = true; s.cd = 0; }
  if (vm.index !== 0) vm.setRig(0);
  vm.play('draw');
  G.state = 'play';
  showScreen(null);
  requestLock();
  canvas.focus();
  $('#score').textContent = 0;
  hud(); hpHud();
  setTimeout(() => { if (G.state === 'play' && G.wave === 0) startWave(1); }, 900);
  audio.music('run');
}
function pauseGame() {
  if (G.state !== 'play') return;
  G.state = 'pause';
  vm.releaseTrigger(); input.ads = false; keys.clear();
  showScreen('pause');
  if (document.pointerLockElement) document.exitPointerLock?.();
  syncSettings();
}
function resume() {
  G.state = 'play';
  showScreen(null);
  requestLock();
  canvas.focus();
}
function gameOver() {
  G.state = 'over';
  vm.releaseTrigger();
  if (document.pointerLockElement) document.exitPointerLock?.();
  const best = JSON.parse(localStorage.getItem('cf_best') || '{"score":0,"wave":0}');
  const nb = G.score > best.score || !best.wave;
  if (nb) localStorage.setItem('cf_best', JSON.stringify({ score: G.score, wave: G.wave }));
  $('#oWave').textContent = G.wave; $('#oScore').textContent = G.score.toLocaleString(); $('#oKills').textContent = G.kills;
  $('#oAcc').textContent = G.shots ? Math.round((G.hits / G.shots) * 100) + '%' : '-';
  $('#oBest').innerHTML = nb ? '<span class="newbest">새 최고 기록!</span>' : `최고 기록 <b>${best.score.toLocaleString()}</b> · 웨이브 ${best.wave}`;
  audio.music('over', 2.5);
  audio.play('boomBig', { vol: 0.6, rate: 0.6 });
  setTimeout(() => { showScreen('over'); }, 1400);
  slowmo = 1;
}
function toTitle() {
  G.state = 'title';
  clearWorld();
  showScreen('title');
  showBest();
  audio.music('title');
}
function showBest() {
  const best = JSON.parse(localStorage.getItem('cf_best') || '{"score":0,"wave":0}');
  $('#bestT').innerHTML = best.score ? `최고 기록 <b>${best.score.toLocaleString()}</b> · 웨이브 ${best.wave}` : '';
}
$('#go').addEventListener('click', () => { audio.init(); newGame(); });
$('#resume').addEventListener('click', () => { audio.init(); resume(); });
$('#quit').addEventListener('click', toTitle);
$('#again').addEventListener('click', () => { newGame(); });
$('#toTitle').addEventListener('click', toTitle);
addEventListener('keydown', (e) => { if (e.code === 'Escape' && G.state === 'pause') { /* 브라우저가 잠금을 막는 동안은 버튼으로 */ } });
canvas.addEventListener('click', () => { if (G.state === 'play' && !locked && !lockFailed && !isTouch) requestLock(); });

// 설정
function setFps(f) { frames.fps = f; frames.has = false; localStorage.setItem('cf_fps', f); syncSettings(); }
function setGfx(g) { gfx = g; localStorage.setItem('cf_gfx', g); applyGfx(); syncSettings(); }
function syncSettings() {
  document.querySelectorAll('[data-fps]').forEach((b) => b.classList.toggle('on', +b.dataset.fps === frames.fps));
  document.querySelectorAll('[data-gfx]').forEach((b) => b.classList.toggle('on', b.dataset.gfx === gfx));
  document.querySelectorAll('[data-mus]').forEach((b) => b.classList.toggle('on', (b.dataset.mus === '1') === audio.musicOn));
  document.querySelectorAll('[data-sfx]').forEach((b) => b.classList.toggle('on', (b.dataset.sfx === '1') === audio.sfxOn));
  $('#sens').value = sens; $('#psens').value = sens;
}
document.querySelectorAll('[data-fps]').forEach((b) => b.addEventListener('click', () => setFps(+b.dataset.fps)));
document.querySelectorAll('[data-gfx]').forEach((b) => b.addEventListener('click', () => setGfx(b.dataset.gfx)));
document.querySelectorAll('[data-mus]').forEach((b) => b.addEventListener('click', () => { audio.init(); audio.setMusic(b.dataset.mus === '1'); if (audio.musicOn && !audio.cur) audio.music(G.state === 'title' ? 'title' : 'run'); syncSettings(); }));
document.querySelectorAll('[data-sfx]').forEach((b) => b.addEventListener('click', () => { audio.init(); audio.setSfx(b.dataset.sfx === '1'); syncSettings(); }));
for (const id of ['#sens', '#psens']) $(id).addEventListener('input', (e) => { sens = +e.target.value; localStorage.setItem('cf_sens', sens); syncSettings(); });
// 첫 입력에 소리 켜기(시작 화면 음악)
addEventListener('pointerdown', () => { const first = !audio.ctx; audio.init(); if (first && G.state === 'title') audio.music('title'); }, { once: false });

function applyGfx() {
  const hi = gfx === 'high';
  renderer.shadowMap.enabled = hi;
  wScene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  resize();
}

// ───────── 크기 ─────────
let fovK = 1;
function resize() {
  const w = innerWidth, h = innerHeight;
  const pr = Math.min(devicePixelRatio, gfx === 'high' ? 1.5 : 1) * pixelScale;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  bloom.resolution.set(w * pr * 0.5, h * pr * 0.5);
  for (const c of [wCam, vCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  const asp = w / h;
  fovK = clamp(1.5 / asp, 1, 1.5);
  vm.xScale = clamp((asp - 0.4) / 1.0, 0.25, 1);
}
addEventListener('resize', resize);

// ───────── 루프 ─────────
const vin = { lookX: 0, lookY: 0, speed: 0, vLat: 0, vFwd: 0, vy: 0, grounded: true, landed: 0, sprint: false, ads: false };
let last = performance.now();
let fpsAvg = 60, slowFor = 0;
let slowmo = 0;
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const moonDir = new THREE.Vector3().copy(map.moon.position).sub(map.moon.target.position).normalize();
let titleT = 0;
let thunderT = rnd(25, 50);

function movePlayer(dt) {
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  let mx = 0, mz = 0;
  if (G.state === 'play') {
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    mx += stick.x; mz += stick.y;
  }
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const adsOn = input.ads || input.touchAds;
  const running = (sprint || Math.hypot(stick.x, stick.y) > 0.95) && mz < -0.3 && !adsOn;
  const spd = running ? 7.0 : adsOn ? 2.8 : 4.6;
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  const want = new THREE.Vector3((mx * cy + mz * sy) * spd, 0, (-mx * sy + mz * cy) * spd);
  const acc = 1 - Math.exp(-dt * (player.grounded ? 12 : 2.5));
  player.v.lerp(want, acc);
  player.p.x += player.v.x * dt; player.p.z += player.v.z * dt;
  map.pushOut(player.p, 0.34, player.feet, 1.75, 0.45);
  let landed = 0;
  const floor = map.floorAt(player.p.x, player.p.z, 0.34, player.feet, 0.45);
  if (player.grounded) {
    if (floor > player.feet) player.feet = floor; // 계단 오르기
    else if (floor < player.feet - 0.05) { player.grounded = false; player.vy = 0; }
    else player.feet = floor;
  }
  if (!player.grounded) {
    player.vy -= 15 * dt;
    player.feet += player.vy * dt;
    const fl = map.floorAt(player.p.x, player.p.z, 0.34, player.feet + 0.1, 0.45);
    if (player.feet <= fl) { landed = -player.vy; player.feet = fl; player.vy = 0; player.grounded = true; if (landed > 4) audio.play('step1', { vol: 0.6, rate: 0.8 }); }
  }
  // 계단에서 시점이 덜컥이지 않게
  const eyeT = player.feet + EYE;
  player.eyeY = eyeT > player.eyeY ? lerp(player.eyeY, eyeT, Math.min(1, dt * 16)) : eyeT;
  player.eye.set(player.p.x, player.eyeY, player.p.z);
  player.center.set(player.p.x, player.feet + 0.9, player.p.z);
  return { running, adsOn, landed };
}

function frame(now) {
  const dtR = clamp((now - last) / 1000, 0, 0.1);
  last = now;
  step(dtR, true);
  requestAnimationFrame(frame);
}

// 한 프레임: 움직임 → (그리기). 시험용으로 그리기 없이 빠르게 돌릴 수도 있다.
function step(dtR, draw) {
  fpsAvg = lerp(fpsAvg, 1 / Math.max(dtR, 1e-3), 0.05);
  let dt = Math.min(dtR, 0.05);
  if (slowmo > 0) { slowmo = Math.max(0, slowmo - dtR * 0.6); dt *= 0.25 + 0.75 * (1 - slowmo); }
  const playing = G.state === 'play' || G.state === 'over';
  if (G.state !== 'pause') G.time += dt;

  if (G.state === 'play' || G.state === 'over') {
    const m = movePlayer(G.state === 'play' ? dt : 0);
    // 뷰모델
    const lv = new THREE.Vector3(player.v.x, 0, player.v.z);
    const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw)), fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    vin.lookX = input.lookX; vin.lookY = input.lookY; input.lookX = input.lookY = 0;
    vin.speed = lv.length(); vin.vLat = lv.dot(right); vin.vFwd = lv.dot(fwd);
    vin.sprint = m.running; vin.vy = player.vy; vin.grounded = player.grounded; vin.landed = m.landed; vin.ads = m.adsOn;
    vm.gravityCam.set(0, -9.8, 0).applyQuaternion(_q.copy(wCam.quaternion).invert());
    const out = vm.update(G.state === 'play' ? dt : 0, vin);
    frames.tick(Math.min(dt, 1 / 20));
    // 카메라
    G.trauma = Math.max(0, G.trauma - dt * 1.4);
    const sh = G.trauma * G.trauma;
    const t = G.time;
    wCam.position.set(player.p.x, player.eyeY, player.p.z);
    _e.set(player.pitch + out.cam[0] * D2R + Math.sin(t * 37) * sh * 0.05, player.yaw + out.cam[1] * D2R + Math.sin(t * 41 + 1) * sh * 0.05, out.cam[2] * D2R + Math.sin(t * 29 + 2) * sh * 0.06, 'YXZ');
    wCam.quaternion.setFromEuler(_e);
    const F = vm.def.fov;
    wCam.fov = Math.min(100, (lerp(F.w[0], F.w[1], out.ads) + out.sprint * 5) * fovK);
    vCam.fov = Math.min(90, lerp(F.v[0], F.v[1], out.ads) * fovK);
  } else if (G.state === 'title') {
    // 시작 화면: 교차로를 천천히 도는 카메라
    titleT += dtR;
    const a = titleT * 0.06 + 0.6;
    wCam.position.set(Math.sin(a) * 15, 5.2 + Math.sin(titleT * 0.2) * 0.6, Math.cos(a) * 15);
    wCam.lookAt(0, 3.2, 0);
    wCam.fov = 62 * fovK;
  }
  wCam.updateProjectionMatrix(); vCam.updateProjectionMatrix();
  wCam.updateMatrixWorld();
  audio.listener.position.copy(wCam.position);
  audio.listener.quaternion.copy(wCam.quaternion);
  audio.listener.updateMatrixWorld();

  // 뷰모델 조명을 월드 방향에 맞춘다
  _q.copy(wCam.quaternion).invert();
  vKey.position.copy(moonDir).applyQuaternion(_q).multiplyScalar(1.5);
  vHemi.position.set(0, 1, 0).applyQuaternion(_q);
  vScene.environmentRotation.setFromQuaternion(_q);

  // 세상
  if (G.state !== 'pause') {
    if (G.state === 'play') {
      updateWaves(dt);
      G.navT -= dt;
      if (G.navT <= 0) { G.navT = 0.3; nav.update(player.p.x, player.p.z); if (G.enemies.some((e) => e.T.r > 1)) navBig.update(player.p.x, player.p.z); }
      for (const e of G.enemies) if (!e.dead) e.update(dt);
      G.enemies = G.enemies.filter((e) => !e.dead);
      for (const s of G.spits) s.update(dt);
      G.spits = G.spits.filter((s) => !s.dead);
      // 체력 회복: 4초 동안 안 맞으면
      if (G.time - player.lastHurt > 4 && player.hp < 100) player.hp = Math.min(100, player.hp + dt * 7);
      // 연속 처치
      G.comboT -= dt;
      // 탄약 자판기
      let near = null;
      for (const s of map.stations) {
        if (!s.ready) { s.cd -= dt; if (s.cd <= 0) { s.ready = true; audio.play('beep', { pos: s.pos, vol: 0.6 }); } }
        const u = s.ready ? 1 : 1 - s.cd / 30;
        s.bar.scale.x = Math.max(0.02, u);
        s.ring.material.opacity = s.ready ? 0.5 + Math.sin(G.time * 4) * 0.3 : 0.12;
        if (Math.hypot(player.p.x - s.pos.x, player.p.z - s.pos.z) < 1.7) near = s;
      }
      const hint = $('#hint');
      if (near && near.ready && kr.reserve < RIFLE_MAX) {
        near.ready = false; near.cd = 30;
        kr.reserve = RIFLE_MAX;
        audio.play('pickup', { vol: 0.9 }); audio.play('pouch', { vol: 0.6, delay: 0.1 });
        feed('탄약 보충 · 소총 예비탄 최대');
        hud();
      }
      if (near && !near.ready) { hint.innerHTML = `탄약 자판기 충전 중 · ${Math.ceil(near.cd)}초`; hint.classList.add('on'); }
      else if (vm.mag + (vm.chambered ? 1 : 0) === 0 && vm.visible && !vm.cur && vm.reserve > 0) { hint.innerHTML = '<kbd>R</kbd>재장전'; hint.classList.add('on'); }
      else if (vm.index === 1 && kr.reserve === 0 && kr.mag === 0 && !kr.chambered) { hint.innerHTML = '<kbd>1</kbd>소총 탄약이 없어요 · 탄약 자판기(초록)를 찾으세요'; hint.classList.add('on'); }
      else hint.classList.remove('on');
    }
    debris.update(dt);
    if (debris.bounces > 6 && G.time - (G.pourT || 0) > 0.12) { G.pourT = G.time; audio.play('pour2', { pos: debris.bounceAt, vol: Math.min(0.6, debris.bounces / 40), rate: rnd(1.1, 1.5) }); }
    fx.update(dt, player, (kind) => {
      if (kind === 'hp') { if (player.hp >= 100) return false; player.hp = Math.min(100, player.hp + 25); feed('체력 +25'); }
      else { kr.reserve = Math.min(RIFLE_MAX, kr.reserve + 30); feed('소총 탄약 +30'); hud(); }
      audio.play('pickup', { vol: 0.7, rate: kind === 'hp' ? 1.3 : 1 });
      return true;
    });
    map.update(dt, wCam.position);
    // 가끔 천둥과 번개
    thunderT -= dt;
    if (thunderT <= 0) {
      thunderT = rnd(35, 70);
      map.moon.intensity = 6;
      setTimeout(() => audio.play('thunder', { vol: 0.5, rate: rnd(0.85, 1) }), rnd(300, 1500));
    }
    map.moon.intensity = lerp(map.moon.intensity, 0.9, Math.min(1, dt * 5));
  }

  if (!draw) return;
  // HUD
  if (playing) {
    $('#score').textContent = G.score.toLocaleString();
    const alive = G.enemies.length + G.queue.length;
    $('#leftn').textContent = alive;
    $('#leftbar').style.width = (G.waveTotal ? (alive / G.waveTotal) * 100 : 0) + '%';
    const cb = $('#combo');
    cb.textContent = `연속 ×${G.combo}`;
    cb.classList.toggle('on', G.comboT > 0 && G.combo > 1);
    hpHud();
    const out = vm.out;
    const SP = vm.def.spread;
    const gap = 7 + (Math.min(1.2, player.v.length() * 0.15) + lerp(SP.hip, SP.ads, out.ads) * 0.8) * 9 + Math.min(16, out.recoil * 10);
    const xs = $('#xh').children;
    xs[0].style.top = -gap - 9 + 'px'; xs[1].style.top = gap + 'px';
    xs[2].style.left = -gap - 9 + 'px'; xs[3].style.left = gap + 'px';
    $('#xh').style.opacity = vm.visible && out.ads < 0.4 && out.sprint < 0.5 && G.state === 'play' ? 1 : 0;
    hitT += dtR;
    $('#hitm').style.opacity = hitT < 0.22 ? 1 - hitT / 0.22 : 0;
    $('#hitm').style.transform = `scale(${1 + Math.max(0, 0.1 - hitT) * 4})`;
    vigT += dtR;
    $('#vig').style.opacity = vigT < 0.5 ? (1 - vigT / 0.5) * 0.9 : 0;
    for (const el of [...$('#dmg').children]) {
      const age = G.time - +el.dataset.t;
      if (age > 1.2) { el.remove(); continue; }
      const rel = +el.dataset.a - player.yaw + Math.PI;
      el.style.transform = `rotate(${-rel}rad)`;
      el.style.opacity = 1 - age / 1.2;
    }
    if (G.time % 0.2 < dt) drawRadar();
  }
  for (const p of pops) {
    p.t += dtR;
    const v = p.p.clone().add(new THREE.Vector3(0, p.t * 0.8, 0)).project(wCam);
    p.el.style.left = (v.x * 0.5 + 0.5) * innerWidth + 'px';
    p.el.style.top = (-v.y * 0.5 + 0.5) * innerHeight + 'px';
    p.el.style.opacity = v.z < 1 ? Math.max(0, 1 - p.t / 1.1) : 0;
  }
  for (let i = pops.length - 1; i >= 0; i--) if (pops[i].t > 1.1) { pops[i].el.remove(); pops.splice(i, 1); }
  $('#stat').textContent = `${Math.round(fpsAvg)} FPS${frames.fps ? ` · 모션 ${frames.fps}fps` : ''}`;

  // 느리면 해상도를 낮춘다
  if (fpsAvg < 28 && gfx === 'high' && pixelScale > 0.6) { slowFor += dtR; if (slowFor > 3) { pixelScale = Math.max(0.6, pixelScale - 0.15); slowFor = 0; resize(); } } else slowFor = 0;

  // 그리기
  const showVm = G.state === 'play' || G.state === 'over' || G.state === 'pause';
  rpV.enabled = showVm;
  frames.apply();
  if (gfx === 'high') composer.render();
  else {
    renderer.autoClear = false;
    renderer.clear();
    renderer.render(wScene, wCam);
    if (showVm) { renderer.clearDepth(); renderer.render(vScene, vCam); }
    renderer.autoClear = true;
  }
  frames.restore();
}

// ───────── 시작 ─────────
resetPlayer();
applyGfx();
syncSettings();
showBest();
showScreen('title');
$('#go').disabled = false;
$('#go').textContent = '작전 시작';
$('#load').textContent = isTouch ? '왼쪽 막대로 이동 · 화면을 끌어 시점' : '클릭하면 마우스가 잠겨요 · Esc 일시정지';
requestAnimationFrame(frame);

// 확인용
window.__cf = {
  G, vm, map, debris, fx, player, audio, frames, wCam, raycastAll,
  start: () => newGame(),
  spawn: (type, gi = 0) => { const e = new Enemy(type, G, GATES[gi]); G.enemies.push(e); return e; },
  wave: (n) => { G.queue = []; for (const e of G.enemies) e.dispose(); G.enemies = []; startWave(n); },
  setGfx, setFps,
  sim: (sec, dt = 1 / 30) => { for (let t = 0; t < sec; t += dt) step(dt, false); },
};
