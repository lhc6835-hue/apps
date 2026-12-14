// 게임 본체: 입력 → 내 캐릭터 예측 → 서버 보정, 다른 플레이어 보간, 연출.
import * as THREE from 'three';
import {
  ACTION,
  BEAM,
  CORE,
  GRID,
  MINION,
  PHASE_FX,
  PULSE,
  RAGE,
  SLAM,
  SURGE,
  SWARM,
  SWEEP,
  type BossAction,
  type Pose,
  activeAction,
  bossPose,
  coreOpen,
  dirToLocal,
  dirToWorld,
  gridLit,
  gridWave,
  pulseRingAt,
  rageAmount,
  rainImpacts,
  runningActions,
  slamImpactAt,
  surgeBands,
  sweepAngle,
  sweepPhase,
  toLocal,
  toWorld,
} from '../../shared/boss';
import { ARENA_RADIUS, BOSS_HOVER_Y, BTN, CUBE_HALF, DT, FACE_N, INPUTS_PER_PACKET, INTERP_DELAY, PLAYER, SERVER_TICK_HZ, faceAxis, faceSign, serverClock } from '../../shared/constants';
import { isWeak, rayBoxes, rayCube } from '../../shared/combat';
import { Body, VN, VS, VSTATE, cellOf, fromB64, vCenter, vIdx, vShift, voxelMaxHp } from '../../shared/body';
import { type MeleeDef, type RangedDef, meleeDamage, meleeDef, nextComboFor, rangedDamage, rangedDef } from '../../shared/weapons';
import { type V3, dist3, norm3 } from '../../shared/math';
import { MODE, type InputCmd, type Phys, type StepEvents, clonePhys, eyeWorld, feetWorld, hookTarget, newPhys, ropeAnchor, step, upWorld } from '../../shared/physics';
import { MSG, PF, type MinionRec, type RemotePlayer, type ServerEvent, type Snapshot, WEAPON_ID, decodeSnapshot, encodeAttack, encodeInputs, quantizeInput, readMessage } from '../../shared/protocol';
import { phaseDef, phaseOf } from '../../shared/phase';
import { sfx } from './audio';
import type { SeasonBoard } from './season';
import { Hud } from './hud';
import { Net } from './net';
import { Avatars } from './render/avatars';
import { BossView, voxelOut } from './render/boss';
import { Effects } from './render/effects';
import { HookRope } from './render/grapple';
import { MinionView, RainFx, type RainView, SweepFx } from './render/patterns';
import { PALETTE, Stage } from './render/stage';
import { ViewModel, swingTiming } from './render/viewmodel';
import { spring } from './render/spring';
import { IS_TOUCH, TouchControls, haptic } from './touch';

const v = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);
const arr = (x: THREE.Vector3): V3 => [x.x, x.y, x.z];
const Y = new THREE.Vector3(0, 1, 0);
const IDQ = new THREE.Quaternion();
/** 산탄 퍼짐 (화면용, 서버도 같은 범위로 따로 계산) */
function spreadDir(d: V3, spread: number): V3 {
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * spread;
  const up: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const s1 = norm3([d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]);
  const s2: V3 = [d[1] * s1[2] - d[2] * s1[1], d[2] * s1[0] - d[0] * s1[2], d[0] * s1[1] - d[1] * s1[0]];
  return norm3([d[0] + (s1[0] * Math.cos(a) + s2[0] * Math.sin(a)) * r, d[1] + (s1[1] * Math.cos(a) + s2[1] * Math.sin(a)) * r, d[2] + (s1[2] * Math.cos(a) + s2[2] * Math.sin(a)) * r]);
}
const RainFx_meteor = (r: RainView, t: number) => RainFx.meteorPos(r, t);

interface SnapBuf {
  t: number;
  players: Map<number, RemotePlayer>;
  minions: Map<number, MinionRec>;
}

export class Game {
  stage: Stage;
  boss: BossView;
  fx: Effects;
  /** 내 갈고리 연출 */
  private hook!: HookRope;
  /** 다른 플레이어의 갈고리 연출 */
  private remoteHooks = new Map<number, HookRope>();
  /** 끌려가는 동안 몸이 기울어지는 정도 (라디안) */
  private hookRoll = 0;
  vm: ViewModel;
  avatars: Avatars;
  hud = new Hud();
  net = new Net();

  joined = false;
  myId = 0;
  names = new Map<number, string>();

  // ── 예측
  phys: Phys = newPhys([0, 0, 80]);
  prevPhys: Phys = clonePhys(this.phys);
  pending: InputCmd[] = [];
  outbox: InputCmd[] = [];
  seq = 0;
  simT = 0;
  acc = 0;
  alive = true;
  hp = 100;
  deadAt = 0;

  // ── 서버에서 받은 것
  actions: BossAction[] = [];
  /** 약점 큐브 번호 (-1 = 없음) */
  weak = -1;
  /** 보스 몸 (작은 큐브 상태). 서버가 알려주는 대로 바뀌어요 */
  body = new Body();
  snaps: SnapBuf[] = [];
  global = { hp: 0, maxHp: 1, dps: 0, online: 0, season: 1, state: 0 };
  private localDmg: { amt: number; at: number }[] = [];
  private lastGlobalHp = -1;
  myDamage = 0;

  // ── 카메라
  bodyQ = new THREE.Quaternion();
  pitch = 0;
  visDelta = new THREE.Quaternion();
  posDelta = new THREE.Vector3();
  private trauma = 0;
  private fovKick = 0;
  private kickPitch = 0;
  private landDip = 0;
  private landDipV = 0;
  private bobT = 0;
  private hitstop = 0;
  /** 갈고리 일격: 건 큐블릿 id, 끝나면 총으로 돌아갈지, 돌아갈 시각 */
  private mobHook = 0;
  private lastMob = 0;
  private strikeReturn = false;
  private strikeReturnAt = 0;
  private hitstopMax = 0;
  private ca = 0;
  private dmgFlash = 0;
  private flash = 0;
  sens = 1;
  baseFov = 85;

  // ── 입력
  keys = new Set<string>();
  btnQueue = 0;
  /** 터치 조이스틱 [오른쪽, 앞] -1..1 */
  touchMove: [number, number] = [0, 0];
  private touch: TouchControls | null = null;
  mouseDown = false;
  rightDown = false;
  private mdx = 0;
  private mdy = 0;
  slot = 0;
  private lastFire = 0;
  /** 장착 무기 (서버가 확정해서 알려줘요) */
  rangedW: RangedDef = rangedDef(null);
  meleeW: MeleeDef = meleeDef(null);
  rangedLv = 0;
  meleeLv = 0;
  private burstLeft = 0;
  private burstAt = 0;
  private beamSoundAt = 0;
  /** 이번 판에 번 파편 */
  earned = 0;
  onEarn: ((n: number, why?: string) => void) | null = null;
  onShards: ((total: number) => void) | null = null;
  private lastSwingT = -10;
  private combo = 0;
  private swingHitAt = 0;
  private swingCombo = 0;
  private nextSwingAt = 0;
  locked = false;
  bot = new URLSearchParams(location.search).has('bot');

  // ── 연출 상태
  private seenActions = new Set<string>();
  private rainFx: RainFx;
  private sweepFx: SweepFx;
  private minionView: MinionView;
  private rainViews = new Map<string, RainView>();
  /** 큐블릿이 맞아서 번쩍이는 정도 */
  private minionFlash = new Map<number, number>();
  private deadMinions = new Set<number>();
  /** 지금 화면에 그린 큐블릿 위치 (내 총알 판정용) */
  private minionDraw: { id: number; p: V3 }[] = [];
  private sweepCueAt = 0;
  /** 화면에 보이는 페이즈 (전환 연출이 터지는 순간 바뀌어요) */
  private phaseShown = 0;
  private phaseSeason = 0;
  private phaseLagSince = 0;
  /** 시즌 결과·순위 창 (main 에서 넣어줘요) */
  board: SeasonBoard | null = null;
  /** 마지막으로 본 시즌 상태 (-1 = 아직 모름) */
  private seenState = -1;
  private lastBeamDir: V3 = [0, 0, 1];
  private time = 0;
  private titleT = 0;
  private corrections: number[] = [];
  private snapCount = 0;
  private snapRate = 0;
  private lastRateAt = 0;
  private showNet = false;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.boss = new BossView(this.stage.scene);
    this.fx = new Effects(this.stage.scene, document.getElementById('dmg-layer')!);
    this.hook = new HookRope(this.stage.scene, this.fx.particles, true);
    this.hook.onHome = () => {
      this.vm.hookHome();
      sfx.hookHome();
    };
    this.rainFx = new RainFx(this.stage.scene);
    this.sweepFx = new SweepFx(this.stage.scene);
    this.minionView = new MinionView(this.stage.scene);
    // 떨어진 큐브가 땅에 쿵, 다 굴러간 뒤 부서져요
    this.boss.debris.onLand = (p, k) => {
      this.fx.rainImpact(p);
      sfx.play('slam_rubble', { pos: p, ref: 40, vol: 0.6 + k * 0.6, rate: 0.7 });
      const d = dist3(p, arr(this.stage.camera.position));
      this.trauma = Math.min(1, this.trauma + Math.max(0, 0.4 * k - d / 150));
    };
    this.boss.debris.onShatter = (p) => this.fx.minionPop(p, false);
    this.vm = new ViewModel(this.stage.viewScene);
    this.vm.root.visible = false;
    this.avatars = new Avatars(this.stage.scene, document.getElementById('tag-layer')!);
    this.bindInput(canvas);
    this.net.onBinary = (b) => this.onBinary(b);
    this.net.onJson = (m) => this.onEvent(m);
    this.net.onClose = () => {
      if (this.joined) this.goOffline();
    };
    // 휴대폰 화면을 껐다 켜거나 다른 앱에 갔다 오면: 연결이 살아 있는지 보고, 죽었으면 바로 다시 이어요
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !this.joined) return;
      if (this.offline) void this.reconnect();
      else if (!this.net.open || performance.now() - this.net.lastMsgAt > 2500) {
        this.net.drop();
        this.goOffline();
      }
    });
    window.addEventListener('online', () => this.offline && void this.reconnect());
    document.getElementById('offline-retry')!.addEventListener('click', () => void this.reconnect());
    // 화면이 켜져 있는데 서버 소식이 한참 없으면 (와이파이 ↔ 데이터 전환 등) 끊긴 걸로 봐요
    setInterval(() => {
      if (this.joined && !this.offline && !document.hidden && performance.now() - this.net.lastMsgAt > 6000) {
        this.net.drop();
        this.goOffline();
      }
    }, 1000);
    this.hud.setSlot(0);
  }

  // ─────────────────────────────────────────── 입장
  private joinName = '';
  private joinToken: string | null = null;
  /** 서버와 끊겨서 다시 잇는 중 (게임 화면은 그대로, 조작만 멈춰요) */
  offline = false;
  private reconnecting = false;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  async join(name: string, token: string | null = null) {
    this.joinName = name;
    this.joinToken = token;
    await this.connectSession();
    this.joined = true;
    this.vm.root.visible = true;
    this.hud.show(true);
    if (IS_TOUCH && !this.touch) this.touch = new TouchControls(this);
    sfx.playMusic('battle');
  }

  /** 서버에 붙고 시계가 맞을 때까지 잠깐 기다려요 */
  private async connectSession(fresh = false) {
    await this.net.connect(this.joinName, this.joinToken);
    // 연결이 열린 바로 그 순간(첫 메시지 전)에 지난 연결 것들을 비워요. 끊긴 동안엔 화면을 그대로 둬요
    if (fresh) this.resetSession();
    for (let i = 0; i < 40 && !this.net.synced; i++) await new Promise((r) => setTimeout(r, 50));
  }

  /** 연결이 끊겼어요: 화면은 그대로 두고 안내를 띄운 뒤 다시 이어요 */
  private goOffline() {
    if (this.offline) return;
    this.offline = true;
    this.retries = 0;
    this.keys.clear();
    this.mouseDown = this.rightDown = false;
    this.btnQueue = 0;
    this.hud.setOffline(true);
    // 화면이 꺼져 있으면 켜질 때(visibilitychange) 이어요
    if (!document.hidden) void this.reconnect();
  }

  private async reconnect() {
    if (!this.offline || this.reconnecting) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.reconnecting = true;
    this.hud.setOffline(true, this.retries ? `${this.retries + 1}번째 시도 중…` : '잠깐만 기다려 주세요');
    try {
      await this.connectSession(true);
      this.offline = false;
      this.retries = 0;
      this.hud.setOffline(false);
      this.hud.feed('다시 연결됐어요', 'join');
    } catch {
      this.net.drop();
      this.retries++;
      const wait = Math.min(10, 2 ** Math.min(this.retries, 4) / 2);
      this.hud.setOffline(true, navigator.onLine === false ? '인터넷 연결을 확인해 주세요. 연결되면 바로 다시 들어가요' : `${Math.round(wait)}초 뒤 다시 시도해요`);
      if (!document.hidden) this.retryTimer = setTimeout(() => void this.reconnect(), wait * 1000);
    } finally {
      this.reconnecting = false;
    }
  }

  /** 새 연결을 받기 전에 지난 연결에서 받은 것들을 비워요 (서버에선 새로 들어온 사람이에요) */
  private resetSession() {
    this.snaps = [];
    this.pending = [];
    this.outbox = [];
    this.simT = 0;
    this.acc = 0;
    this.gotFirst = false;
    this.alive = true;
    this.names.clear();
    this.deadMinions.clear();
    this.minionFlash.clear();
    this.minionDraw = [];
  }

  // ─────────────────────────────────────────── 입력
  private bindInput(canvas: HTMLCanvasElement) {
    const press = (code: string) => {
      if (code === 'Space') this.btnQueue |= BTN.JUMP;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.btnQueue |= BTN.DASH;
      if (code === 'KeyE') this.btnQueue |= BTN.GRAPPLE;
      if (code === 'KeyX') this.btnQueue |= BTN.RELEASE;
      if (code === 'Digit1') this.setSlot(0);
      if (code === 'Digit2') this.setSlot(1);
      if (code === 'KeyQ') this.setSlot(1 - this.slot);
      if (code === 'F3') {
        this.showNet = !this.showNet;
        if (!this.showNet) this.hud.setNet(null);
      }
    };
    window.addEventListener('keydown', (e) => {
      if (!this.joined) return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.code === 'Space' || e.code === 'F3' || e.code.startsWith('Shift')) e.preventDefault();
      if (!e.repeat) press(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = this.rightDown = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.joined) return;
      if (!this.locked && !this.bot && !IS_TOUCH) {
        canvas.requestPointerLock();
        return;
      }
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.rightDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', () => this.joined && this.setSlot(1 - this.slot));
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.joined && !IS_TOUCH) this.hud.setPaused(!this.locked && !this.bot);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.look(e.movementX, e.movementY);
    });
    // 봇/테스트용 조종 손잡이
    (window as unknown as { __game: Game }).__game = this;
    this.pressCode = press;
  }
  pressCode: (code: string) => void = () => {};

  look(dx: number, dy: number) {
    const s = 0.0022 * this.sens * (this.rightDown && this.slot === 0 ? 0.55 : 1);
    this.bodyQ.multiply(new THREE.Quaternion().setFromAxisAngle(Y, -dx * s));
    this.pitch = Math.max(-1.53, Math.min(1.53, this.pitch - dy * s));
    this.mdx += dx;
    this.mdy += dy;
  }

  setSlot(s: number) {
    if (s === this.slot) return;
    this.slot = s;
    this.vm.setSlot(s);
    this.hud.setSlot(s);
    this.net.sendJson({ type: 'slot', slot: s });
    // 꺼내는 동안엔 공격이 조금 늦게 나가요 (집어넣기 + 꺼내기 앞부분)
    const tnow = performance.now() / 1000;
    const ready = tnow + ViewModel.SWAP_LOCK;
    this.nextSwingAt = Math.max(this.nextSwingAt, ready);
    this.lastFire = Math.max(this.lastFire, ready - this.rangedW.interval);
    sfx.weaponSwap(s === 0 ? 'gun' : this.meleeW.sound);
  }

  // ─────────────────────────────────────────── 좌표계 도우미
  pose(t: number): Pose {
    return bossPose(t, activeAction(this.actions, t));
  }
  private frameQ(s: Phys, pose: Pose) {
    return s.mode === MODE.CUBE ? new THREE.Quaternion(pose.rot[0], pose.rot[1], pose.rot[2], pose.rot[3]) : new THREE.Quaternion();
  }
  private frameUp(s: Phys) {
    return s.mode === MODE.CUBE ? v(FACE_N[s.face]) : Y.clone();
  }
  /** 시선 방향 (월드) */
  lookWorld(pose: Pose): V3 {
    const q = this.frameQ(this.phys, pose).multiply(this.bodyQ).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch));
    return arr(new THREE.Vector3(0, 0, -1).applyQuaternion(q));
  }

  /** 모드/면이 바뀌면 카메라 방향을 새 좌표계로 옮기고, 화면은 부드럽게 돌아가게 해요 */
  private transition(a: Phys, b: Phys, pose: Pose) {
    if (a.mode === b.mode && (a.mode !== MODE.CUBE || a.face === b.face)) return;
    const oldWorld = this.frameQ(a, pose).multiply(this.bodyQ);
    if (a.mode === MODE.CUBE && b.mode === MODE.CUBE) {
      const R = new THREE.Quaternion().setFromUnitVectors(v(FACE_N[a.face]), v(FACE_N[b.face]));
      this.bodyQ.premultiply(R);
    } else {
      const local = this.frameQ(b, pose).invert().multiply(oldWorld);
      const up = Y.clone().applyQuaternion(local);
      local.premultiply(new THREE.Quaternion().setFromUnitVectors(up, this.frameUp(b)));
      this.bodyQ.copy(local);
    }
    this.bodyQ.normalize();
    const newWorld = this.frameQ(b, pose).multiply(this.bodyQ);
    this.visDelta.multiply(oldWorld.multiply(newWorld.invert())).normalize();
  }

  // ─────────────────────────────────────────── 물리 틱 (60Hz, 예측)
  private physTick() {
    const t = this.simT;
    const pose = this.pose(t);
    // 몸의 위 방향이 바닥 법선과 어긋나지 않게 계속 맞춰줘요
    const up = Y.clone().applyQuaternion(this.bodyQ);
    this.bodyQ.premultiply(new THREE.Quaternion().setFromUnitVectors(up, this.frameUp(this.phys))).normalize();

    const f = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) + this.touchMove[1];
    const r = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) + this.touchMove[0];
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.bodyQ);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.bodyQ);
    const wish = fwd.multiplyScalar(f).addScaledVector(right, r);
    if (wish.lengthSq() > 1) wish.normalize();

    const lookW = this.lookWorld(pose);
    const mob = this.btnQueue & BTN.GRAPPLE && this.phys.gs === 0 && this.phys.gCd <= 0 ? this.aimMob(eyeWorld(this.phys, pose), lookW) : undefined;
    const inp = quantizeInput({ seq: ++this.seq, t, wish: arr(wish), look: lookW, btn: this.btnQueue, mob });
    this.btnQueue = 0;
    this.prevPhys = clonePhys(this.phys);
    const ev: StepEvents = {};
    step(this.phys, inp, activeAction(this.actions, t), this.body, ev);
    this.transition(this.prevPhys, this.phys, pose);
    if (ev.grappleFired) this.lastMob = inp.mob?.id ?? 0;
    this.onStepEvents(ev);
    this.pending.push(inp);
    this.outbox.push(inp);
    if (this.outbox.length >= INPUTS_PER_PACKET) {
      this.net.send(encodeInputs(this.outbox));
      this.outbox = [];
    }
    if (this.pending.length > 300) this.pending.shift();
  }

  /**
   * 갈고리 조준: 시선 근처의 큐블릿을 골라요. 멀수록 조금 더 너그럽게 잡아줘요.
   * 큐브나 기둥이 앞을 막고 있으면 물리 쪽에서 큐브·기둥에 걸어요.
   */
  private aimMob(eye: V3, look: V3): { id: number; p: V3 } | undefined {
    let best: { id: number; p: V3 } | undefined;
    let bt = Infinity;
    for (const m of this.minionDraw) {
      const d: V3 = [m.p[0] - eye[0], m.p[1] - eye[1], m.p[2] - eye[2]];
      const t = d[0] * look[0] + d[1] * look[1] + d[2] * look[2];
      if (t < 2 || t > PLAYER.grappleRange) continue;
      const off = Math.hypot(d[0] - look[0] * t, d[1] - look[1] * t, d[2] - look[2] * t);
      if (off > MINION.radius + 1.2 + t * 0.035) continue;
      if (t < bt) {
        bt = t;
        best = { id: m.id, p: [...m.p] as V3 };
      }
    }
    return best;
  }

  /** 갈고리 일격: 큐블릿과 만나는 순간 */
  private onStrike() {
    const pose = this.pose(this.simT);
    const eye = eyeWorld(this.phys, pose);
    const look = this.lookWorld(pose);
    const m = this.minionDraw.find((x) => x.id === this.mobHook);
    const mp: V3 = m ? m.p : [eye[0] + look[0] * 3, eye[1] + look[1] * 3, eye[2] + look[2] * 3];
    const dir = norm3([mp[0] - eye[0], mp[1] - eye[1], mp[2] - eye[2]]);
    // 바로 눈앞에서 터지면 화면을 덮으니, 조금 앞쪽에서 터뜨려요
    const dd = Math.max(5, dist3(mp, eye));
    const at: V3 = [eye[0] + dir[0] * dd, eye[1] + dir[1] * dd, eye[2] + dir[2] * dd];
    this.vm.finisher();
    this.hud.banner(this.vm.finisherName, '갈고리 일격', 'gold', 1100);
    // 화면에서 바로 사라지게 (서버 확인은 뒤따라와요)
    if (m) this.deadMinions.add(m.id);
    // 칼이 지나가는 타이밍에 맞춰 터뜨려요
    const delay = 0.07;
    setTimeout(() => {
      this.fx.strike(at, dir, true);
      this.hitStop(0.13);
      this.trauma = Math.min(1, this.trauma + 0.45);
      this.ca = Math.max(this.ca, 1.2);
      this.flash = Math.max(this.flash, 0.08);
      this.fovKick = Math.max(this.fovKick, 1);
      this.hud.hitMarker(true);
      sfx.strike(this.meleeW.sound, at);
      haptic(40);
    }, delay * 1000);
    if (this.strikeReturn) this.strikeReturnAt = performance.now() / 1000 + 0.85;
    this.mobHook = 0;
  }

  private onStepEvents(ev: StepEvents) {
    if (ev.grappleFired) this.mobHook = this.phys.gk === 2 ? this.lastMob : 0;
    if (ev.latched && this.phys.gk === 2) {
      // 큐블릿에 걸림: 근접 무기를 꺼내 들고 힘을 모아요
      if (this.slot === 0) {
        this.strikeReturn = true;
        this.setSlot(1);
      }
      this.vm.finisherReady();
      sfx.strikeCharge();
    }
    if (ev.struck) this.onStrike();
    else if ((ev.released || ev.hookLost) && this.mobHook) {
      this.vm.finisherCancel();
      this.mobHook = 0;
      if (this.strikeReturn) this.strikeReturnAt = performance.now() / 1000 + 0.2;
    }
    if (ev.dashed) {
      sfx.dash();
      this.fovKick = 1;
    }
    if (ev.jumped) sfx.jump();
    if (ev.landed) {
      sfx.land(ev.landed);
      this.landDipV -= Math.min(1, ev.landed / 25) * 3;
      this.vm.landing(ev.landed);
      if (ev.landed > 14) this.trauma = Math.min(1, this.trauma + 0.15);
    }
    if (ev.grappleFired) {
      sfx.grapple();
      this.vm.grapple(true);
      this.kickPitch -= 0.012;
    }
    if (ev.grappleMiss && !this.hook.busy) {
      sfx.hookMiss();
      this.vm.grapple(true);
      this.hook.miss(this.handWorld(), this.lookWorld(this.pose(this.simT)));
    }
    if (ev.latched) {
      const pose = this.pose(this.simT);
      sfx.hookLatch(hookTarget(this.phys, pose), true);
      this.vm.hookLatch();
      // 확 잡아채이는 느낌: 시야가 넓어지고 살짝 흔들려요
      this.fovKick = Math.max(this.fovKick, 0.7);
      this.trauma = Math.min(1, this.trauma + 0.14);
      this.ca += 0.35;
      haptic(18);
    }
    if (ev.released || ev.hookLost) sfx.hookReel();
    if (ev.hookLost) this.hook.lost();
    if (ev.attached) {
      sfx.attach();
      this.trauma = Math.min(1, this.trauma + 0.2);
    }
  }

  // ─────────────────────────────────────────── 네트워크 수신
  private onBinary(buf: ArrayBuffer) {
    const { type, r } = readMessage(buf);
    if (type !== MSG.SNAPSHOT) return;
    const s = decodeSnapshot(r);
    this.snapCount++;
    this.applySnapshot(s);
  }

  /**
   * 적응형 보간 지연: 스냅샷이 '서버가 보낸 시각'보다 얼마나 늦게 도착하는지 최근 2초를 보고,
   * 거의 모든 스냅샷(상위 95%)이 도착한 뒤를 그리도록 지연을 천천히 조절해요.
   * 지연이 고르면 짧게(반응 빠름), 흔들리면 길게(끊김 없음).
   */
  private late: number[] = [];
  interpDelay = INTERP_DELAY;
  private interpTarget = INTERP_DELAY;
  private trackLateness(t: number) {
    if (!this.net.synced) return;
    this.late.push(this.net.serverNow() - t);
    if (this.late.length > 40) this.late.shift();
    if (this.late.length < 10) return;
    const sorted = [...this.late].sort((a, b) => a - b);
    const base = sorted[0];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    // 서버 틱 간격(1/20초) + 흔들림 폭 + 여유
    this.interpTarget = Math.min(0.35, Math.max(INTERP_DELAY, 1 / SERVER_TICK_HZ + (p95 - base) + Math.max(0, base) + 0.015));
  }

  private gotFirst = false;
  private applySnapshot(s: Snapshot) {
    if (!this.gotFirst) {
      this.gotFirst = true;
      this.phys = clonePhys(s.self);
      this.prevPhys = clonePhys(s.self);
      this.faceCube(s.self.p);
    }
    // 1) 다른 플레이어 보간용 버퍼
    const map = new Map<number, RemotePlayer>();
    for (const p of s.players) map.set(p.id, p);
    const mm = new Map<number, MinionRec>();
    for (const m of s.minions) mm.set(m.id, m);
    this.snaps.push({ t: s.t, players: map, minions: mm });
    this.trackLateness(s.t);
    while (this.snaps.length > 2 && this.snaps[1].t < s.t - 1.0) this.snaps.shift();

    // 2) 전 세계 체력
    const g = s.global.maxHp > 1 ? s.global : this.global;
    if (g.hp !== this.lastGlobalHp) {
      if (this.lastGlobalHp >= 0 && g.hp < this.lastGlobalHp) this.hud.bump();
      this.lastGlobalHp = g.hp;
      const now = performance.now() / 1000;
      this.localDmg = this.localDmg.filter((d) => now - d.at < 1.1);
    }
    this.global = g;
    if (g.maxHp > 1 && g.state !== this.seenState) {
      const first = this.seenState < 0;
      this.seenState = g.state;
      // 격파된 뒤에 들어왔으면 연출 없이 결과부터
      if (g.state === 1 && first) {
        this.board?.setIntermission(true);
        void this.board?.autoResult(g.season);
      } else if (g.state === 0) this.board?.setIntermission(false);
    }
    this.hud.setGlobal(this.displayHp(), g.maxHp, g.dps, g.online, g.season, g.state === 1);

    // 3) 살았나 죽었나
    if (this.alive && !s.selfAlive) {
      this.alive = false;
      this.deadAt = performance.now() / 1000;
      sfx.death();
      this.trauma = 1;
    } else if (!this.alive && s.selfAlive) {
      this.alive = true;
      this.faceCube(s.self.p);
    }
    this.hp = s.selfHp;
    this.hud.setHp(this.hp);

    // 4) 내 위치 보정 (서버 상태 + 아직 확인 안 된 입력 다시 계산)
    const pose = this.pose(this.simT);
    const before = v(eyeWorld(this.phys, pose));
    const beforeState = clonePhys(this.phys);
    this.phys = s.self;
    this.pending = this.pending.filter((p) => p.seq > s.ack);
    for (const p of this.pending) step(this.phys, p, activeAction(this.actions, p.t), this.body);
    this.transition(beforeState, this.phys, pose);
    const after = v(eyeWorld(this.phys, pose));
    const err = before.distanceTo(after);
    this.corrections.push(err);
    if (this.corrections.length > 60) this.corrections.shift();
    if (err < 5) this.posDelta.add(before.sub(after));
    else this.posDelta.set(0, 0, 0);
    this.prevPhys = clonePhys(this.phys);

    // 5) 다른 사람의 공격이 맞은 자리
    const bp = this.pose(serverClockNow(this));
    for (const h of s.hits) {
      if (h.by === this.myId) continue;
      const wp = toWorld(bp, h.local);
      const n = dirToWorld(bp, faceNormalOf(h.local));
      this.fx.cubeHit(wp, n, h.crit, h.melee, false);
      this.boss.addHit(h.local, h.melee ? 0.7 : 0.18, this.time);
      if (h.melee || h.crit) this.fx.numbers.spawn(wp, h.dmg, h.crit, h.melee, false);
      if (h.melee) sfx.hitCube(h.crit, true, 0, wp);
      const shooter = map.get(h.by);
      if (shooter && !h.melee) {
        const from = shooter.mode === MODE.CUBE ? toWorld(bp, shooter.pos) : shooter.pos;
        this.fx.tracers.fire([from[0], from[1] + 1.4, from[2]], wp, PALETTE.seam.clone().multiplyScalar(2), 0.04, 0.07);
      }
    }
  }

  private displayHp() {
    const pend = this.localDmg.reduce((a, d) => a + d.amt, 0);
    return Math.max(0, this.global.hp - pend);
  }

  private onEvent(m: ServerEvent) {
    switch (m.type) {
      case 'welcome':
        this.setLoadout(m.loadout);
        this.myId = m.id;
        for (const [id, n] of Object.entries(m.names)) this.names.set(Number(id), n);
        this.actions = m.actions;
        this.weak = m.weak;
        this.loadBody(m.vox);
        this.hud.feed(`${m.arena}에 입장했어요`);
        break;
      case 'vreset':
        this.loadBody(m.vox);
        break;
      case 'vox':
        for (let i = 0; i + 1 < m.u.length; i += 2) this.boss.setHp(m.u[i], m.u[i + 1]);
        break;
      case 'vbreak':
        this.onVoxelBreak(m.i, m.by);
        break;
      case 'vmove':
        this.onIslandMove(m.cells, m.off);
        break;
      case 'swarm':
        this.onSwarmSpawn(m.list);
        break;
      case 'join':
        this.names.set(m.id, m.name);
        break;
      case 'loadout':
        this.setLoadout(m.loadout);
        this.hud.feed(`무기를 바꿨어요: ${this.rangedW.name} / ${this.meleeW.name}`);
        break;
      case 'earn':
        this.earned += m.n;
        this.hud.earn(m.n, m.why);
        this.onEarn?.(m.n, m.why);
        if (m.why) sfx.uiConfirm();
        break;
      case 'shards':
        this.onShards?.(m.total);
        break;
      case 'mine':
        // 서버가 확인한 내 누적 (계정에 저장돼서 다시 들어와도 이어져요)
        this.myDamage = m.total;
        this.hud.setMine(this.myDamage);
        break;
      case 'leave':
        this.names.delete(m.id);
        this.avatars.remove(m.id);
        break;
      case 'action':
        this.actions.push(m.a);
        if (this.actions.length > 40) this.actions.shift();
        break;
      case 'minionHit': {
        this.minionFlash.set(m.id, 1);
        this.fx.numbers.spawn(m.p, m.dmg, false, false, true);
        this.fx.minionSpark(m.p);
        break;
      }
      case 'strike': {
        if (m.id === this.myId) break; // 내 일격은 이미 화면에서 터뜨렸어요
        const cam = arr(this.stage.camera.position);
        const dir = norm3([m.p[0] - cam[0], m.p[1] - cam[1], m.p[2] - cam[2]]);
        this.fx.strike(m.p, dir, false);
        sfx.strike('', m.p);
        break;
      }
      case 'minionDie': {
        this.deadMinions.add(m.id);
        if (this.deadMinions.size > 300) this.deadMinions.clear();
        this.fx.minionPop(m.p, m.boom);
        const d = dist3(m.p, arr(this.stage.camera.position));
        sfx.play(m.boom ? 'slam_rubble' : 'hit_heavy', { pos: m.p, ref: 25, vol: m.boom ? 1 : 0.8, rate: m.boom ? 1.3 : 1.5 });
        if (m.boom) this.trauma = Math.min(1, this.trauma + Math.max(0, 0.5 - d / 40));
        if (m.by === this.myId) {
          this.hud.hitMarker(true);
          sfx.play('crit', { vol: 0.7 });
          haptic(20);
        }
        break;
      }
      case 'beamLock': {
        const a = this.actions.find((x) => x.id === m.id);
        if (a) a.dir = m.dir;
        break;
      }
      case 'weak':
        this.weak = m.w;
        if (m.w >= 0) {
          const p = this.pose(serverClockNow(this));
          sfx.weakAppear(arr(v(p.pos)));
        }
        break;
      case 'hurt':
        sfx.hurt();
        this.trauma = Math.min(1, this.trauma + 0.45);
        this.dmgFlash = 1;
        this.ca = Math.max(this.ca, 0.6);
        if (m.from) this.hud.hurt(this.screenAngle(m.from));
        haptic(40);
        break;
      case 'feed':
        this.hud.feed(m.text, m.kind);
        break;
      case 'respawn':
        this.pending = [];
        break;
      case 'season':
        this.seenState = m.state;
        if (m.state === 1) this.onDefeat(m.season, m.killer ?? null, m.nextIn ?? 0);
        else this.onNewSeason(m.season, m.maxHp);
        break;
      default:
        break;
    }
  }

  private faceCube(p: V3) {
    const d = norm3([-p[0], 0, -p[2]]);
    this.bodyQ.setFromAxisAngle(Y, Math.atan2(-d[0], -d[2]));
    this.pitch = 0.25;
    this.visDelta.identity();
    this.posDelta.set(0, 0, 0);
  }

  private screenAngle(from: V3) {
    const cam = this.stage.camera;
    const d = new THREE.Vector3(...from).sub(cam.position).applyQuaternion(cam.quaternion.clone().invert());
    return Math.atan2(d.x, -d.z);
  }

  // ─────────────────────────────────────────── 공격
  private attack(now: number, pose: Pose) {
    if (!this.alive || this.global.state === 1) return;
    // 갈고리 일격 중에는 평소 공격이 끼어들지 않아요
    if (this.vm.finishing || this.mobHook) return;
    const eye = eyeWorld(this.phys, pose);
    const look = this.lookWorld(pose);
    const tnow = performance.now() / 1000;

    const w = this.rangedW;
    if (this.slot === 0 && this.mouseDown && tnow - this.lastFire >= w.interval && this.burstLeft === 0) {
      this.lastFire = tnow;
      this.burstLeft = w.burst ?? 1;
      this.burstAt = tnow;
    }
    if (this.slot !== 0) this.burstLeft = 0;
    while (this.burstLeft > 0 && tnow >= this.burstAt) {
      this.burstLeft--;
      this.burstAt += w.burstGap ?? 0;
      this.fireShot(now, pose, eye, look);
    }

    if (this.slot === 1 && this.mouseDown && tnow >= this.nextSwingAt && this.swingHitAt === 0) {
      const mw = this.meleeW;
      const combo = nextComboFor(mw, this.combo, this.lastSwingT, now);
      this.combo = combo;
      this.lastSwingT = now;
      const tm = swingTiming(mw.model, combo);
      const k = 1 / mw.speed;
      this.swingHitAt = tnow + (tm.windup + tm.slash * 0.5) * k;
      this.swingCombo = combo;
      // 서버는 간격의 80%까지 허용해요
      this.nextSwingAt = tnow + Math.max(mw.interval * 0.85, (tm.windup + tm.slash) * k + (combo === 2 ? mw.interval * 0.8 : mw.interval * 0.4));
      this.vm.swing(combo);
      sfx.swingWith(mw.sound, combo);
    }
    if (this.swingHitAt && tnow >= this.swingHitAt) {
      this.swingHitAt = 0;
      this.meleeHit(now, pose, eye, look, this.swingCombo);
    }
  }

  /** 원거리 한 발 (산탄이면 여러 갈래). 화면 반응은 바로, 피해 확정은 서버 */
  private fireShot(now: number, pose: Pose, eye: V3, look: V3) {
    const w = this.rangedW;
    const moving = Math.hypot(this.phys.v[0], this.phys.v[1], this.phys.v[2]) > 2;
    const aimSpread = this.rightDown ? 0.0015 : moving ? 0.014 : 0.006;
    const muzzle = this.muzzleWorld();
    // 탄 궤적: 연사가 빠를수록 가늘고 어둡게 (화면이 번지지 않게)
    const fast = w.interval < 0.1 ? 0.55 : 1;
    const color = new THREE.Color(w.color[0], w.color[1], w.color[2]).multiplyScalar(1.7 * fast);
    const width = 0.045 * w.tracer * fast;
    const sendDir = norm3([look[0] + (Math.random() - 0.5) * aimSpread * 2, look[1] + (Math.random() - 0.5) * aimSpread * 2, look[2] + (Math.random() - 0.5) * aimSpread * 2]);
    let total = 0;
    let crit = false;
    let firstHit: { wp: V3; local: V3; face: number } | null = null;
    for (let k = 0; k < w.pellets; k++) {
      const dir = w.spread > 0 ? spreadDir(sendDir, w.spread) : sendDir;
      const ch = rayCube(pose, this.body, eye, dir, w.range, this.openFace(now));
      const bh = rayBoxes(eye, dir, w.range);
      const mh = this.rayMinion(eye, dir, w.range);
      if (mh && (!ch || mh.t < ch.t) && (!bh || mh.t < bh.t)) {
        this.fx.tracers.fire(muzzle, w.pierce && ch ? toWorld(pose, ch.local) : mh.p, color, width);
        this.fx.minionSpark(mh.p);
        this.minionFlash.set(mh.id, 0.6);
        if (w.splash) this.fx.minionPop(mh.p, true);
        this.hud.hitMarker(false);
        if (k === 0) sfx.hitCube(false, false, 0, mh.p);
        if (!w.pierce || !ch) continue;
      }
      if (ch && (!bh || ch.t < bh.t)) {
        const wp = toWorld(pose, ch.local);
        const c = isWeak(this.weak, ch.idx);
        crit ||= c;
        total += rangedDamage(w, this.rangedLv, c) * this.coreMul(ch.face, now);
        if (!firstHit) firstHit = { wp, local: ch.local, face: ch.face };
        if (!(mh && w.pierce)) this.fx.tracers.fire(muzzle, wp, color, width);
        if (k < 3) this.fx.cubeHit(wp, dirToWorld(pose, FACE_N[ch.face]), c, false, w.dmg > 60);
        this.boss.addHit(ch.local, w.dmg > 60 ? 0.8 : 0.3, this.time);
        if (w.splash) this.fx.minionPop(wp, true);
      } else if (!mh) {
        const end: V3 = bh ? bh.point : [eye[0] + dir[0] * 200, eye[1] + dir[1] * 200, eye[2] + dir[2] * 200];
        this.fx.tracers.fire(muzzle, end, color, width);
        if (bh) this.fx.worldHit(bh.point);
      }
    }
    if (firstHit && total > 0) {
      this.fx.numbers.spawn(firstHit.wp, total, crit, false, true);
      this.hud.hitMarker(crit);
      sfx.hitCube(crit, false, 0, firstHit.wp);
      this.addMyDamage(total);
    }
    this.net.send(encodeAttack({ weapon: WEAPON_ID.RIFLE, combo: 0, t: now, origin: eye, dir: sendDir }));
    this.vm.fire(w.kick);
    // 프리즘 빔은 초당 20발이라 소리는 몇 발에 한 번만
    const tn = performance.now() / 1000;
    if (w.sound !== 'beam' || tn - this.beamSoundAt > 0.16) {
      this.beamSoundAt = tn;
      sfx.weaponFire(w.sound);
    }
    this.kickPitch += (this.rightDown ? 0.004 : 0.009) * w.kick;
    this.trauma = Math.min(1, this.trauma + 0.03 * w.kick);
    this.hud.setSpread(6 * Math.min(2.5, w.kick));
  }

  /** 장착 무기 적용: 손에 든 모델도 바꿔요 */
  setLoadout(l: { ranged: string; rangedLv: number; melee: string; meleeLv: number }) {
    this.rangedW = rangedDef(l.ranged);
    this.meleeW = meleeDef(l.melee);
    this.rangedLv = l.rangedLv;
    this.meleeLv = l.meleeLv;
    this.vm.setWeapons(this.rangedW, this.rangedLv, this.meleeW, this.meleeLv);
    this.hud.setWeapons(this.rangedW, this.rangedLv, this.meleeW, this.meleeLv);
  }

  private meleeHit(now: number, pose: Pose, eye: V3, look: V3, combo: number) {
    const heavy = combo === 2;
    const mw = this.meleeW;
    let local: V3 | null = null;
    let face = 0;
    let idx = -1;
    const ch = rayCube(pose, this.body, eye, look, mw.range, this.openFace(now));
    if (ch) {
      local = ch.local;
      face = ch.face;
      idx = ch.idx;
    } else if (this.phys.mode === MODE.CUBE) {
      const n = FACE_N[this.phys.face];
      const q = [this.phys.p[0] - n[0] * 0.5, this.phys.p[1] - n[1] * 0.5, this.phys.p[2] - n[2] * 0.5].map(cellOf);
      if (this.body.solid(q[0], q[1], q[2])) {
        local = [...this.phys.p] as V3;
        face = this.phys.face;
        idx = vIdx(q[0], q[1], q[2]);
      }
    }
    this.net.send(encodeAttack({ weapon: WEAPON_ID.BLADE, combo, t: now, origin: eye, dir: look }));
    // 앞에 있는 큐블릿 베기 (반응만 먼저, 피해는 서버 확인)
    for (const m of this.minionDraw) {
      const d: V3 = [m.p[0] - eye[0], m.p[1] - eye[1], m.p[2] - eye[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      if (l > mw.range + MINION.radius + 0.6) continue;
      if (l > 1.5 && (d[0] * look[0] + d[1] * look[1] + d[2] * look[2]) / l < 0.45) continue;
      this.fx.minionSpark(m.p);
      this.minionFlash.set(m.id, 0.8);
      this.hitStop(0.05);
      sfx.hitCube(false, true, combo, m.p);
    }
    if (!local) return;
    haptic(heavy ? 25 : 12);
    const crit = isWeak(this.weak, idx);
    const dmg = meleeDamage(mw, this.meleeLv, combo, crit) * this.coreMul(face, now);
    const wp = toWorld(pose, local);
    if (heavy && mw.quake) this.fx.minionPop(wp, true);
    this.fx.cubeHit(wp, dirToWorld(pose, FACE_N[face]), crit, true, heavy);
    this.boss.addHit(local, heavy ? 1.0 : 0.6, this.time);
    this.boss.U.uFlash.value = heavy ? 0.5 : 0.2;
    this.fx.numbers.spawn(wp, dmg, crit, true, true);
    this.hud.hitMarker(crit);
    sfx.hitCube(crit, true, combo, wp);
    this.hitStop(heavy ? 0.11 : 0.065);
    this.trauma = Math.min(1, this.trauma + (heavy ? 0.42 : 0.17));
    this.ca = Math.max(this.ca, heavy ? 1 : 0.5);
    this.addMyDamage(dmg);
  }

  private hitStop(d: number) {
    if (d <= this.hitstop) return;
    this.hitstop = d;
    this.hitstopMax = d;
  }

  private addMyDamage(dmg: number) {
    this.myDamage += dmg;
    this.localDmg.push({ amt: dmg, at: performance.now() / 1000 });
    this.hud.setMine(this.myDamage);
  }

  private muzzleWorld(): V3 {
    const ndc = this.vm.muzzleNDC(this.stage.viewCam);
    const cam = this.stage.camera;
    const p = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(1.0).add(cam.position);
    return arr(p);
  }

  // ─────────────────────────────────────────── 매 프레임
  frame(dtReal: number) {
    const dt = Math.min(dtReal, 0.1);
    this.time += dt;
    // 히트스톱: 화면 연출만 아주 잠깐 멈춰요 (물리/서버 시간은 그대로)
    // 맞는 순간 거의 멈췄다가, 뚝 끊기지 않게 점점 원래 속도로 풀려요
    let vdt = dt;
    if (this.strikeReturnAt && performance.now() / 1000 >= this.strikeReturnAt && !this.vm.finishing) {
      this.strikeReturnAt = 0;
      if (this.strikeReturn && this.slot === 1) this.setSlot(0);
      this.strikeReturn = false;
    }
    if (this.hitstop > 0) {
      const r = Math.max(0, this.hitstop / Math.max(this.hitstopMax, 1e-3));
      const u = 1 - r;
      vdt = dt * (0.05 + 0.95 * u * u * (3 - 2 * u));
      this.hitstop -= dt;
    }

    if (this.joined && this.net.synced) {
      const sn = this.net.serverNow();
      if (this.simT === 0 || Math.abs(this.simT - sn) > 0.25) {
        this.simT = sn;
        this.acc = 0;
      }
      if (this.alive && !this.offline) {
        this.acc += dt;
        let n = 0;
        while (this.acc >= DT && n++ < 10) {
          this.physTick();
          this.acc -= DT;
          this.simT += DT;
        }
      } else {
        this.simT = sn;
        this.acc = 0;
      }
      if (!this.offline) this.attack(sn, this.pose(sn));
      this.renderGame(dt, vdt, sn);
    } else {
      this.renderTitle(dt);
    }
    this.mdx = this.mdy = 0;
  }

  private renderTitle(dt: number) {
    this.titleT += dt;
    const t = serverClock();
    const pose = bossPose(t, null);
    this.boss.setPose(pose);
    this.boss.sync(this.body);
    this.boss.update(this.time, dt, { charge: 0, beamDir: null, beamAmt: 0, weak: -1, damage: 1 - this.global.hp / Math.max(1, this.global.maxHp || 1), dead: false });
    const a = this.titleT * 0.06 + 0.6;
    const cam = this.stage.camera;
    // 땅에서 올려다보는 구도: 큐브가 화면을 압도하게
    cam.position.set(Math.cos(a) * 250, 6 + Math.sin(this.titleT * 0.13) * 3, Math.sin(a) * 250);
    cam.lookAt(0, BOSS_HOVER_Y * 0.85, 0);
    cam.fov = 60;
    cam.updateProjectionMatrix();
    this.stage.cubeLight.position.set(...pose.pos);
    this.stage.floorU.uCubePos.value.set(...pose.pos);
    this.stage.floorU.uCubeGlow.value = 0.8 + this.boss.pulse * 0.4;
    this.stage.update(this.time, dt);
    this.fx.update(dt, cam, this.stage.floorU.uWaves.value);
    sfx.update({ pos: arr(cam.position), fwd: arr(cam.getWorldDirection(new THREE.Vector3())), up: [0, 1, 0] }, pose.pos, 0, this.boss.pulse);
    this.stage.final.uniforms.uTime.value = this.time;
    this.stage.render();
  }

  private renderGame(dt: number, vdt: number, sn: number) {
    const act = activeAction(this.actions, sn);
    const pose = bossPose(sn, act);
    const cam = this.stage.camera;
    const st = this.stage;

    // ── 보스 패턴 연출
    let charge = 0;
    let beamAmt = 0;
    let beamDirLocal: V3 | null = null;
    let warn = 0;
    let danger = 0;
    this.fx.beam.set(0, [0, 0, 0], [0, 0, 1], 0, this.time);
    for (const a of this.actions) this.actionEdges(a, sn, pose);
    if (act && act.kind === ACTION.SLAM) {
      charge = pose.charge;
      const el = sn - act.start;
      if (el < SLAM.rise + SLAM.drop) warn = Math.min(1, el / 0.4);
    } else if (act && act.kind === ACTION.BEAM) {
      const el = sn - act.start;
      const center = pose.pos;
      let dir: V3;
      if (el < BEAM.track || !act.dir) {
        const tp = this.targetPos(act.target, sn, pose);
        dir = tp ? norm3([tp[0] - center[0], tp[1] - center[1], tp[2] - center[2]]) : this.lastBeamDir;
        this.lastBeamDir = dir;
      } else dir = act.dir;
      const from: V3 = [center[0] + dir[0] * (CUBE_HALF + 3), center[1] + dir[1] * (CUBE_HALF + 3), center[2] + dir[2] * (CUBE_HALF + 3)];
      beamDirLocal = dirToLocal(pose, dir);
      if (el < BEAM.track) {
        beamAmt = el / BEAM.track;
        this.fx.beam.set(1, from, dir, beamAmt, this.time);
        if (act.target === this.myId) danger = 1;
      } else if (el < BEAM.track + BEAM.lock) {
        beamAmt = 1;
        this.fx.beam.set(2, from, dir, 1, this.time);
        if (act.target === this.myId) danger = 1;
      } else {
        const k = (el - BEAM.track - BEAM.lock) / BEAM.fire;
        beamAmt = 1 - Math.max(0, k - 0.6);
        if (k < 1) this.fx.beam.set(3, from, dir, k, this.time);
      }
    }

    // ── 새 패턴들
    const rage = rageAmount(this.actions, sn);
    this.hud.setRage(rage);
    const surge: { axis: number; pos: number }[] = [];
    for (const a of runningActions(this.actions, sn, ACTION.SURGE)) {
      for (const b of surgeBands(a, sn)) {
        surge.push(b);
        // 내가 올라타 있고 띠가 다가오면 화면 가장자리가 붉게
        if (this.phys.mode === MODE.CUBE && Math.abs(this.phys.p[b.axis] - b.pos) < 16) danger = Math.max(danger, 1);
      }
    }
    const open = act && act.kind === ACTION.CORE ? { face: act.data?.[0] ?? 0, k: coreOpen(act, sn) } : null;
    this.updateSweep(sn, pose);
    this.updateRain(sn, pose);
    this.updateMinions(sn);

    this.boss.setPose(pose);
    this.updateSwarmTele(sn);
    this.boss.sync(this.body);
    const dmgRatio = 1 - this.global.hp / Math.max(1, this.global.maxHp);
    this.boss.update(this.time, vdt, { charge, beamDir: beamDirLocal, beamAmt, weak: this.weak, damage: dmgRatio, dead: this.global.state === 1, surge, open, rage });
    this.boss.inner.updateWorldMatrix(true, false);
    this.boss.debris.update(vdt, this.time);
    this.updateTargetHud(pose);

    // ── 다른 플레이어 (100ms 과거로 보간)
    // 보간 지연은 시간이 튀지 않게 아주 천천히 따라가요 (초당 최대 5% 빠르거나 느리게)
    const dd = this.interpTarget - this.interpDelay;
    this.interpDelay += Math.max(-0.05 * dt, Math.min(0.05 * dt, dd));
    this.renderRemotes(sn - this.interpDelay, dt);

    // ── 카메라
    const alpha = this.acc / DT;
    const ep = v(eyeWorld(this.phys, pose));
    if (this.prevPhys.mode === this.phys.mode && this.prevPhys.face === this.phys.face) {
      ep.lerpVectors(v(eyeWorld(this.prevPhys, pose)), ep, alpha);
    }
    this.posDelta.multiplyScalar(Math.exp(-dt * 12));
    this.visDelta.slerp(IDQ, 1 - Math.exp(-dt * 9));
    ep.add(this.posDelta);

    const upW = v(upWorld(this.phys, pose));
    const hs = Math.hypot(this.phys.v[0], this.phys.v[1], this.phys.v[2]);
    if (this.phys.ground) this.bobT += dt * (5 + hs * 0.7);
    const bob = this.phys.ground ? Math.sin(this.bobT) * 0.045 * Math.min(1, hs / 9) : 0;
    [this.landDip, this.landDipV] = spring(this.landDip, this.landDipV, 120, 14, dt);
    ep.addScaledVector(upW, bob + this.landDip * 0.25);

    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const sh = this.trauma * this.trauma;
    const tt = this.time * 30;
    const shakeQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.sin(tt * 1.3) * 0.05 * sh, Math.sin(tt * 1.7 + 2) * 0.05 * sh, Math.sin(tt * 1.1 + 4) * 0.07 * sh),
    );
    this.kickPitch *= Math.exp(-dt * 14);
    const q = this.visDelta.clone()
      .multiply(this.frameQ(this.phys, pose))
      .multiply(this.bodyQ)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch + this.kickPitch + this.vm.lean[1]))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.hookRoll + this.vm.lean[0]))
      .multiply(shakeQ);
    cam.position.copy(ep);
    cam.quaternion.copy(q);
    this.fovKick *= Math.exp(-dt * 5);
    const ads = this.rightDown && this.slot === 0 ? 1 : 0;
    const targetFov = this.baseFov - ads * 30 + this.fovKick * 12 + Math.min(10, hs * 0.25);
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 12);
    cam.updateProjectionMatrix();

    // ── 무대, 이펙트, 무기
    st.cubeLight.position.set(...pose.pos);
    st.cubeLight.color.copy(this.boss.U.uSeam.value).lerp(PALETTE.hot, Math.max(charge, beamAmt * 0.7, rage * 0.8)).lerp(PALETTE.gold, open ? open.k * 0.7 : 0);
    st.cubeLight.intensity = (120 + this.boss.pulse * 60 + charge * 400 + beamAmt * 250) * 22;
    st.floorU.uCubePos.value.set(...pose.pos);
    // 큐브가 땅에 가까울수록 바닥 빛 웅덩이가 진해져요
    st.floorU.uCubeGlow.value = (0.6 + this.boss.pulse * 0.4) * Math.min(1.8, 0.55 + 1.25 * (1 - Math.min(1, (pose.pos[1] - CUBE_HALF) / 30)));
    st.floorU.uWarn.value = Math.max(warn, this.updatePulse(sn, pose));
    if (this.updateGrid(sn, pose)) danger = Math.max(danger, 1);
    this.syncPhase(sn);
    st.update(this.time, dt);
    this.fx.update(vdt, cam, st.floorU.uWaves.value);
    this.avatars.updateTags(cam);
    this.vm.update(vdt, {
      mdx: this.mdx,
      mdy: this.mdy,
      speed: hs,
      ground: this.phys.ground,
      ads: this.rightDown,
      time: this.time,
      grappling: this.phys.mode === MODE.GRAPPLE || this.hook.busy,
      tint: PALETTE.seam,
      hookDir: this.hook.busy ? this.hook.tip.clone().sub(cam.position).applyQuaternion(cam.quaternion.clone().invert()) : null,
      hookTaut: this.hook.phase === 'latched',
    });
    this.updateHook(dt, pose, cam);

    // ── 화면 후처리 값
    this.ca *= Math.exp(-dt * 5);
    this.dmgFlash *= Math.exp(-dt * 3);
    this.flash *= Math.exp(-dt * 6);
    const fu = st.final.uniforms;
    fu.uTime.value = this.time;
    fu.uCA.value = this.ca + this.fovKick * 0.25;
    fu.uDamage.value = Math.max(this.dmgFlash, this.hp <= 30 ? 0.35 + 0.15 * Math.sin(this.time * 5) : 0);
    fu.uDanger.value += (danger - fu.uDanger.value) * Math.min(1, dt * 8);
    fu.uFlash.value = this.flash;
    fu.uDesat.value += ((this.alive ? 0 : 0.85) - fu.uDesat.value) * Math.min(1, dt * 3);

    // ── HUD
    this.hud.tick(dt);
    this.hud.setGlobal(this.displayHp(), this.global.maxHp, this.global.dps, this.global.online, this.global.season, this.global.state === 1);
    this.hud.setCooldowns(this.phys.dashCd / PLAYER.dashCd, this.phys.gCd / PLAYER.grappleCd);
    this.touch?.update();
    this.hud.setRiding(this.phys.mode === MODE.CUBE);
    this.hud.setSpread(Math.max(0, (hs > 2 ? 5 : 0) - (this.rightDown ? 4 : 0)));
    this.hud.setDead(!this.alive, PLAYER.respawnSec - (performance.now() / 1000 - this.deadAt));
    if (this.showNet) this.updateNetText();

    // ── 소리
    sfx.update(
      { pos: arr(cam.position), fwd: arr(new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)), up: arr(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion)) },
      pose.pos,
      Math.max(charge, beamAmt * 0.6, dmgRatio > 0.75 ? 0.4 : 0),
      this.boss.pulse,
    );

    st.render();
  }

  /** 패턴의 특정 순간(시작, 착지, 발사)에 한 번씩만 일어나는 연출 */
  private actionEdges(a: BossAction, sn: number, pose: Pose) {
    const fire = (key: string, at: number, fn: () => void) => {
      const k = `${a.id}:${key}`;
      if (sn >= at && sn < at + 1.5 && !this.seenActions.has(k)) {
        this.seenActions.add(k);
        fn();
      }
    };
    const myPos = this.stage.camera.position;
    const dist = Math.hypot(myPos.x - pose.pos[0], myPos.z - pose.pos[2]);
    const riding = this.phys.mode === MODE.CUBE;
    if (a.kind === ACTION.SLAM) {
      fire('start', a.start, () => {
        sfx.slamCharge(pose.pos);
        if (!riding) this.hud.banner('내려찍기', '큐브 밑에서 벗어나고, 충격파는 점프로 넘으세요');
      });
      fire('impact', slamImpactAt(a), () => {
        this.fx.slamImpact(pose.pos[0], pose.pos[2]);
        this.boss.impact(1);
        this.boss.U.uFlash.value = 1;
        sfx.slamImpact(dist);
        this.trauma = Math.min(1, this.trauma + Math.max(0.35, 1 - dist / 420));
        this.ca = Math.max(this.ca, 0.8);
        this.flash = 0.12;
      });
    } else if (a.kind === ACTION.BEAM) {
      fire('start', a.start, () => {
        sfx.beamCharge(a.target === this.myId, pose.pos);
        if (a.target === this.myId) this.hud.banner('조준 광선', '나를 노려요! 빛이 고정되면 옆으로 피하세요');
      });
      fire('fire', a.start + BEAM.track + BEAM.lock, () => {
        sfx.beamFire(pose.pos);
        this.trauma = Math.min(1, this.trauma + (a.target === this.myId ? 0.6 : 0.25));
        this.boss.impact(0.25);
      });
    } else if (a.kind === ACTION.RAIN) {
      fire('start', a.start, () => {
        sfx.play('slam_charge', { pos: pose.pos, ref: 140, rate: 1.4, vol: 0.7, vary: 0 });
        if (!riding) this.hud.banner('타일 폭격', '바닥의 붉은 원 밖으로 피하세요');
      });
    } else if (a.kind === ACTION.SWEEP) {
      fire('start', a.start, () => {
        sfx.beamCharge(false, [pose.pos[0], 5, pose.pos[2]]);
        if (!riding) this.hud.banner('회전 레이저', '바닥을 도는 레이저가 오면 점프!');
      });
      fire('fire', a.start + SWEEP.tele, () => {
        sfx.beamFire([pose.pos[0], 5, pose.pos[2]]);
        this.boss.impact(0.3);
      });
    } else if (a.kind === ACTION.SURGE) {
      fire('start', a.start, () => {
        sfx.play('beam_zap', { pos: pose.pos, ref: 140, rate: 0.6, vol: 1, vary: 0 });
        if (riding) this.hud.banner('표면 전류', '빛나는 띠가 지나갈 때 점프하세요');
      });
      for (let b = 0; b < 2; b++) {
        fire(`band${b}`, a.start + SURGE.tele + b * SURGE.gap, () => sfx.play('beam_zap', { pos: pose.pos, ref: 140, rate: 0.8, vol: 0.9, vary: 0 }));
      }
    } else if (a.kind === ACTION.SWARM) {
      fire('start', a.start, () => {
        sfx.weakAppear(pose.pos);
        this.hud.banner('큐블릿 출현', '보스가 표면에서 큐블릿을 만들어 내보내요. 쫓아와 자폭하니 다가오기 전에 잡으세요', 'info');
        for (const idx of a.data ?? []) this.boss.addHit(vCenter(idx), 1.6, this.time);
      });
      fire('spawn', a.start + SWARM.tele, () => sfx.play('grapple', { pos: pose.pos, ref: 140, rate: 0.7, vol: 1, vary: 0 }));
    } else if (a.kind === ACTION.RAGE) {
      fire('start', a.start, () => {
        sfx.play('slam_charge', { pos: pose.pos, ref: 300, rate: 0.45, vol: 1.2, vary: 0 });
        this.hud.banner('폭주', '패턴이 몰아쳐요. 버텨내면 코어가 열려요', 'danger', 3200);
        this.trauma = Math.min(1, this.trauma + 0.5);
        this.ca = Math.max(this.ca, 1);
      });
    } else if (a.kind === ACTION.CORE) {
      fire('start', a.start, () => {
        sfx.play('slam_charge', { pos: pose.pos, ref: 300, rate: 0.5, vol: 1.1, vary: 0 });
        sfx.uiConfirm();
        this.hud.banner('코어 노출!', `열린 면을 때리면 피해 ×${CORE.mul}`, 'gold', 3200);
        this.boss.impact(0.6);
      });
    } else if (a.kind === ACTION.PHASE) {
      const n = a.data?.[0] ?? 2;
      const def = phaseDef(n);
      fire('start', a.start, () => {
        sfx.play('slam_charge', { pos: pose.pos, ref: 400, rate: 0.38, vol: 1.3, vary: 0 });
        this.hud.banner(`PHASE ${n} · ${def.name}`, def.desc, 'gold', 5200);
        this.trauma = Math.min(1, this.trauma + 0.25);
      });
      fire('burst', a.start + PHASE_FX.burst, () => {
        this.setPhase(n);
        const col = new THREE.Color(...def.color);
        this.fx.phaseBurst(pose.pos, col);
        this.boss.impact(1);
        this.boss.U.uFlash.value = 1;
        sfx.slamImpact(dist * 0.6);
        sfx.play('crit', { vol: 1, rate: 0.5, vary: 0 });
        this.trauma = Math.min(1, this.trauma + 0.7);
        this.ca = Math.max(this.ca, 1.3);
        this.flash = 0.18;
        this.fovKick = Math.max(this.fovKick, 1.5);
        haptic(60);
      });
    } else if (a.kind === ACTION.GRID) {
      fire('start', a.start, () => {
        sfx.play('slam_charge', { pos: pose.pos, ref: 200, rate: 1.1, vol: 0.8, vary: 0 });
        if (!riding) this.hud.banner('격자 폭발', '빛나는 칸이 터져요. 어두운 칸으로 옮기세요', 'danger', 2600);
      });
      for (let n = 0; n < 2; n++) {
        fire(`boom${n}`, gridWave(a, n).at, () => this.gridBoom(a, n));
      }
    } else if (a.kind === ACTION.PULSE) {
      fire('start', a.start, () => {
        sfx.slamCharge(pose.pos);
        if (!riding) this.hud.banner('삼중 파동', '충격파가 세 번 와요. 박자에 맞춰 점프!', 'danger', 2600);
      });
      for (let i = 0; i < PULSE.rings; i++) {
        fire(`ring${i}`, pulseRingAt(a, i), () => {
          const col = this.boss.U.uSeam.value.clone().lerp(PALETTE.hot, 0.55).multiplyScalar(1.2);
          this.fx.waves.spawn(pose.pos[0], pose.pos[2], CUBE_HALF, PULSE.speed, PULSE.life, col);
          this.boss.impact(0.35);
          this.boss.U.uFlash.value = Math.max(this.boss.U.uFlash.value, 0.6);
          sfx.play('slam_impact', { vol: Math.max(0.3, 0.9 - dist / 600), rate: 0.95 + i * 0.12, vary: 0 });
          this.trauma = Math.min(1, this.trauma + Math.max(0.15, 0.4 - dist / 900));
        });
      }
    }
    if (this.seenActions.size > 400) this.seenActions.clear();
  }

  // ─────────────────────────────────────────── 시즌 끝과 시작
  /** 격파: 마지막 큐브가 터지고, 빛의 구가 경기장을 삼키고, 큰 글씨 → 결과 화면 */
  private onDefeat(season: number, killer: string | null, nextIn: number) {
    const pose = bossPose(serverClock(), null);
    const c: V3 = [pose.pos[0], pose.pos[1], pose.pos[2]];
    const gold = PALETTE.gold.clone();
    const white = new THREE.Color(1, 0.97, 0.9);
    this.board?.setIntermission(true, nextIn);
    this.hud.hideBanner();
    this.hud.showDefeat(season, killer);
    this.fx.phaseBurst(c, gold);
    this.fx.lightSphere(c, gold.clone().lerp(white, 0.3).multiplyScalar(1.3), 320, 3.2);
    this.boss.U.uFlash.value = 1;
    this.boss.impact(1);
    this.flash = 0.45;
    this.trauma = 1;
    this.ca = 2;
    this.fovKick = Math.max(this.fovKick, 2);
    sfx.slamImpact(0);
    sfx.play('crit', { vol: 1.2, rate: 0.45, vary: 0 });
    haptic(200);
    // 여운: 빛의 벽이 몇 번 더 퍼지고, 하늘로 불꽃이 솟구쳐요
    [0.45, 0.95, 1.6].forEach((t, i) =>
      window.setTimeout(() => {
        this.fx.waves.spawn(c[0], c[2], 6, 140 - i * 25, 3.4, (i % 2 ? white : gold).clone().multiplyScalar(1.4));
        this.fx.particles.burst([c[0], c[1], c[2]], 160, 120, gold.clone().multiplyScalar(2.4), { life: 2.2, size: 2.4, spread: [0, 1, 0], cone: 1.6, grav: 14, drag: 0.6 });
        sfx.play('slam_impact', { vol: 0.8 - i * 0.2, rate: 0.6 + i * 0.1, vary: 0 });
        this.trauma = Math.min(1, this.trauma + 0.35);
      }, t * 1000),
    );
    this.hud.feed(killer ? `${killer} 님이 마지막 일격으로 모노큐브를 격파했어요!` : '모노큐브 격파!', 'gold');
    window.setTimeout(() => {
      if (!this.joined || this.global.state !== 1) return;
      if (document.pointerLockElement) document.exitPointerLock();
      this.mouseDown = this.rightDown = false;
      void this.board?.autoResult(season);
    }, 7200);
  }

  /** 새 시즌: 흩어졌던 큐브가 다시 모여들어요 (uDead 1 → 0) */
  private onNewSeason(season: number, maxHp: number) {
    this.board?.setIntermission(false);
    if (this.board?.isOpen) this.board.close();
    const pose = bossPose(serverClock(), null);
    sfx.play('slam_charge', { pos: pose.pos, ref: 400, rate: 0.4, vol: 1.2, vary: 0 });
    this.hud.banner(`SEASON ${season}`, `새 모노큐브가 나타났어요 · 체력 ${maxHp.toLocaleString()}`, 'gold', 5000);
    window.setTimeout(() => {
      const p = bossPose(serverClock(), null);
      this.fx.phaseBurst(p.pos, PALETTE.seam.clone());
      this.boss.impact(0.8);
      this.boss.U.uFlash.value = 1;
      this.trauma = Math.min(1, this.trauma + 0.5);
      sfx.slamImpact(200);
    }, 1800);
  }

  // ─────────────────────────────────────────── 페이즈
  private setPhase(n: number) {
    this.phaseShown = n;
    this.phaseLagSince = 0;
    const def = phaseDef(n);
    this.boss.seamTarget.setRGB(...def.color);
    this.stage.seamTarget.setRGB(...def.color);
    this.hud.setPhase(n, def.name, def.color);
  }

  /** 처음 들어오거나 새 시즌이면 바로 맞추고, 그 뒤로는 전환 연출에 맞춰 바꿔요 */
  private syncPhase(sn: number) {
    const g = this.global;
    if (g.maxHp <= 1) return;
    const real = g.state === 0 ? phaseOf(g.hp, g.maxHp) : Math.max(1, this.phaseShown);
    if (!this.phaseShown || g.season !== this.phaseSeason) {
      this.phaseSeason = g.season;
      this.setPhase(real);
      return;
    }
    if (real > this.phaseShown) {
      // 전환 연출을 놓쳤으면 (폭주 중이라 늦어지는 등) 조금 기다렸다가 맞춰요
      const pending = this.actions.some((a) => a.kind === ACTION.PHASE && sn < a.start + PHASE_FX.burst + 1);
      if (pending) this.phaseLagSince = 0;
      else if (!this.phaseLagSince) this.phaseLagSince = sn;
      else if (sn - this.phaseLagSince > 45) this.setPhase(real);
    } else this.phaseLagSince = 0;
  }

  /** 격자 폭발 바닥 표시. 내가 터질 칸에 서 있으면 true */
  private updateGrid(sn: number, pose: Pose): boolean {
    const U = this.stage.floorU;
    const list = runningActions(this.actions, sn, ACTION.GRID);
    const a = list[list.length - 1];
    if (!a) {
      U.uGrid.value.w = 0;
      return false;
    }
    const d = a.data ?? [0, 0, 0];
    U.uGrid.value.set(d[0], d[1], d[2], 1);
    const k = [0, 0, 0, 0];
    let danger = false;
    const f = feetWorld(this.phys, pose);
    for (let n = 0; n < 2; n++) {
      const w = gridWave(a, n);
      if (sn >= w.warnAt && sn < w.at) {
        k[n * 2] = 0.3 + 0.7 * ((sn - w.warnAt) / GRID.tele);
        if (this.phys.mode !== MODE.CUBE && f[1] < GRID.height && gridLit(a, n, f[0], f[2])) danger = true;
      }
      if (sn >= w.at) k[n * 2 + 1] = Math.max(0, 1 - (sn - w.at) / GRID.boom);
    }
    U.uGridK.value.set(k[0], k[1], k[2], k[3]);
    return danger;
  }

  /** 터지는 순간: 내 주변 칸에서 불꽃, 소리, 흔들림 */
  private gridBoom(a: BossAction, n: number) {
    const cam = this.stage.camera.position;
    const d = a.data ?? [0, 0, 0];
    const cx = Math.floor((cam.x - d[0]) / GRID.cell);
    const cz = Math.floor((cam.z - d[1]) / GRID.cell);
    const cells: V3[] = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const x = d[0] + (cx + i + 0.5) * GRID.cell;
        const z = d[1] + (cz + j + 0.5) * GRID.cell;
        if (Math.hypot(x, z) > ARENA_RADIUS - 6 || !gridLit(a, n, x, z)) continue;
        cells.push([x, 0.4, z]);
      }
    }
    this.fx.gridBoom(cells);
    sfx.play('slam_impact', { vol: 0.7, rate: 1.35, vary: 0 });
    sfx.play('slam_rubble', { vol: 0.5, rate: 1.2, delay: 0.04 });
    const ground = this.phys.mode !== MODE.CUBE && cam.y < 40;
    if (ground) this.trauma = Math.min(1, this.trauma + 0.3);
  }

  /** 삼중 파동: 고리가 다가오면 "삑", 예고 중엔 큐브 밑 경고 원. 경고 세기를 돌려줘요 */
  private updatePulse(sn: number, pose: Pose): number {
    let warn = 0;
    for (const a of runningActions(this.actions, sn, ACTION.PULSE)) {
      const el = sn - a.start;
      if (el < PULSE.tele) warn = Math.max(warn, Math.min(1, el / 0.4));
      if (this.phys.mode !== MODE.WORLD || this.phys.p[1] > 1.1) continue;
      const dme = Math.hypot(this.phys.p[0] - pose.pos[0], this.phys.p[2] - pose.pos[2]);
      for (let i = 0; i < PULSE.rings; i++) {
        const r = (sn - pulseRingAt(a, i)) * PULSE.speed + CUBE_HALF;
        const soon = (dme - r) / PULSE.speed;
        const key = `${a.id}:cue${i}`;
        if (soon > 0 && soon < 0.32 && !this.seenActions.has(key)) {
          this.seenActions.add(key);
          sfx.beep();
        }
      }
    }
    return warn;
  }

  // ─────────────────────────────────────────── 새 패턴 연출
  private updateSweep(sn: number, pose: Pose) {
    const list = runningActions(this.actions, sn, ACTION.SWEEP);
    const a = list[list.length - 1];
    if (!a) {
      this.sweepFx.set(-1, 0, 0, 0, 0, 0, sn);
      return;
    }
    const ph = sweepPhase(a, sn);
    const el = sn - a.start;
    const k = ph < 0 ? 0 : Math.min(1, el / 0.4, (SWEEP.tele + SWEEP.active + 0.5 - el) / 0.5);
    const ang = sweepAngle(a, sn);
    this.sweepFx.set(ph < 0 ? (k > 0 ? 1 : -1) : ph, ang, pose.pos[0], pose.pos[2], pose.pos[1] - CUBE_HALF, Math.max(0, k), sn);
    // 레이저가 나한테 오기 직전에 "삑" 소리로 점프 타이밍을 알려줘요
    if (ph === 1 && this.phys.mode !== MODE.CUBE) {
      const f = feetWorld(this.phys, pose);
      const r = Math.hypot(f[0] - pose.pos[0], f[2] - pose.pos[2]);
      const th = Math.atan2(f[2] - pose.pos[2], f[0] - pose.pos[0]);
      const dir = a.data?.[1] ?? 1;
      let soon = Infinity;
      for (let i = 0; i < SWEEP.arms; i++) {
        const armA = ang + (i * Math.PI * 2) / SWEEP.arms;
        let d = (th - armA) * dir;
        d = ((d % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        soon = Math.min(soon, d / SWEEP.omega);
      }
      if (r > 4 && soon < 0.38 && sn - this.sweepCueAt > 0.8) {
        this.sweepCueAt = sn;
        sfx.beep();
      }
    }
  }

  private updateRain(sn: number, pose: Pose) {
    const views: RainView[] = [];
    for (const a of runningActions(this.actions, sn, ACTION.RAIN)) {
      const list = rainImpacts(a);
      for (let i = 0; i < list.length; i++) {
        const im = list[i];
        const key = `${a.id}:${i}`;
        let rv = this.rainViews.get(key);
        if (!rv && sn >= im.warnAt) {
          // 큐브 표면에서 착탄점 쪽으로 가장 가까운 곳에서 타일이 떨어져 나와요
          const l = toLocal(pose, [im.x, 0, im.z]);
          const m = Math.max(Math.abs(l[0]), Math.abs(l[1]), Math.abs(l[2])) || 1;
          const sl: V3 = [(l[0] / m) * CUBE_HALF, (l[1] / m) * CUBE_HALF, (l[2] / m) * CUBE_HALF];
          rv = { key, x: im.x, z: im.z, warnAt: im.warnAt, at: im.at, from: toWorld(pose, sl) };
          this.rainViews.set(key, rv);
          this.boss.addHit(sl, 0.8, this.time);
        }
        if (!rv) continue;
        views.push(rv);
        const mp = RainFx_meteor(rv, sn);
        if (mp && Math.random() < 0.7) this.fx.trail(mp);
        if (sn >= im.at && !this.seenActions.has(`rain:${key}`)) {
          this.seenActions.add(`rain:${key}`);
          this.fx.rainImpact([im.x, 0.5, im.z]);
          const d = Math.hypot(this.stage.camera.position.x - im.x, this.stage.camera.position.z - im.z);
          sfx.play('slam_rubble', { pos: [im.x, 1, im.z], ref: 30, vol: 0.9, rate: 1.1 });
          this.trauma = Math.min(1, this.trauma + Math.max(0, 0.45 - d / 60));
        }
      }
    }
    this.rainFx.update(views, sn);
    if (this.rainViews.size > 200) {
      for (const [k, v] of this.rainViews) if (sn - v.at > 5) this.rainViews.delete(k);
    }
  }

  private updateMinions(sn: number) {
    const t = sn - this.interpDelay;
    const S = this.snaps;
    const draw: { id: number; p: V3; hp: number; flash: number }[] = [];
    if (S.length) {
      let a = S[0];
      let b = S[S.length - 1];
      for (let i = 0; i < S.length - 1; i++) {
        if (S[i].t <= t && S[i + 1].t >= t) {
          a = S[i];
          b = S[i + 1];
          break;
        }
      }
      const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
      for (const [id, mb] of b.minions) {
        if (this.deadMinions.has(id)) continue;
        const ma = a.minions.get(id);
        const p: V3 = ma ? [ma.pos[0] + (mb.pos[0] - ma.pos[0]) * k, ma.pos[1] + (mb.pos[1] - ma.pos[1]) * k, ma.pos[2] + (mb.pos[2] - ma.pos[2]) * k] : mb.pos;
        const fl = this.minionFlash.get(id) ?? 0;
        draw.push({ id, p, hp: mb.hp, flash: fl });
      }
    }
    for (const [id, f] of this.minionFlash) {
      const nf = f * 0.82;
      if (nf < 0.02) this.minionFlash.delete(id);
      else this.minionFlash.set(id, nf);
    }
    this.minionDraw = draw;
    this.minionView.set(draw, this.time);
  }

  // ─────────────────────────────────────────── 보스 몸 (작은 큐브)
  /** 서버가 보낸 몸 전체 (큐브마다 체력 1바이트, 0 = 부서짐) */
  private loadBody(vox: string) {
    const hp = fromB64(vox);
    for (let n = 0; n < hp.length; n++) {
      this.body.set(n, hp[n] === 0 ? VSTATE.DEAD : VSTATE.SOLID);
      this.boss.hpq[n] = hp[n];
    }
    this.boss.clearFx();
    // hpq를 바꿨으니 다시 그리기
    this.body.version++;
  }

  /** 떨어진 덩어리가 큰 덩어리 쪽으로 미끄러져 와서 붙어요 */
  private onIslandMove(cells: number[], off: [number, number, number]) {
    const moved = new Set(cells);
    // 내가 그 덩어리 위에 서 있었으면 같이 옮겨가요 (서버도 똑같이 옮겨요)
    if (this.phys.mode === MODE.CUBE) {
      const n = FACE_N[this.phys.face];
      for (const d of [0.3, 1.5, 3, 4.5]) {
        const q = this.phys.p.map((v, a) => v - n[a] * d);
        const i = cellOf(q[0]), j = cellOf(q[1]), k = cellOf(q[2]);
        if (i < 0 || j < 0 || k < 0 || i >= VN || j >= VN || k >= VN) continue;
        const idx = vIdx(i, j, k);
        if (!this.body.isSolid(idx)) continue;
        if (moved.has(idx)) for (let a = 0; a < 3; a++) this.phys.p[a] += off[a] * VS;
        break;
      }
    }
    const hp = cells.map((c) => this.boss.hpq[c]);
    const st = cells.map((c) => this.body.st[c]);
    for (const c of cells) {
      this.body.set(c, VSTATE.DEAD);
      this.boss.hpq[c] = 0;
    }
    cells.forEach((c, i) => {
      const to = vShift(c, off);
      this.body.set(to, st[i] === VSTATE.SOLID ? VSTATE.SOLID : VSTATE.DEAD);
      this.boss.hpq[to] = hp[i];
    });
    this.body.version++;
    const steps = Math.abs(off[0]) + Math.abs(off[1]) + Math.abs(off[2]);
    const dur = Math.min(2.4, 0.7 + steps * 0.12);
    this.boss.slide(cells, off, this.time, dur);
    // 소리와 빛: 끌려오는 동안 우웅, 붙는 순간 쿵
    const pose = this.pose(this.net.serverNow());
    const from: V3 = [0, 0, 0];
    for (const c of cells) {
      const v = vCenter(c);
      for (let a = 0; a < 3; a++) from[a] += v[a] / cells.length;
    }
    const to: V3 = [from[0] + off[0] * VS, from[1] + off[1] * VS, from[2] + off[2] * VS];
    const big = Math.min(1, Math.sqrt(cells.length) / 12);
    sfx.play('slam_charge', { pos: toWorld(pose, from), ref: 120, rate: 1.6 - big * 0.6, vol: 0.5 + big * 0.5, vary: 0 });
    window.setTimeout(() => {
      const p = this.pose(this.net.serverNow());
      const wp = toWorld(p, to);
      this.boss.addHit(to, 0.8 + big * 1.6, this.time);
      this.boss.impact(0.15 + big * 0.5);
      sfx.play('slam_rubble', { pos: wp, ref: 120, vol: 0.6 + big * 0.6, rate: 1.1 - big * 0.4 });
      this.fx.particles.burst(wp, 30 + Math.round(big * 120), 16 + big * 30, this.boss.U.uSeam.value.clone().multiplyScalar(2.2), { life: 0.9, size: 0.9 + big * 1.2, drag: 2 });
      const d = dist3(wp, arr(this.stage.camera.position));
      this.trauma = Math.min(1, this.trauma + Math.max(0, (0.25 + big * 0.35) * (1 - d / 220)));
    }, dur * 1000 * 0.92);
  }

  /** 큐브 하나가 다 닳아 떨어져 나가요 */
  private onVoxelBreak(idx: number, by: number) {
    if (this.body.st[idx] !== VSTATE.SOLID) return;
    const out = voxelOut(this.body, idx);
    this.body.set(idx, VSTATE.DEAD);
    this.boss.hpq[idx] = 0;
    const pose = this.pose(this.net.serverNow());
    const c = vCenter(idx);
    const wp = toWorld(pose, c);
    const outW = dirToWorld(pose, out);
    this.boss.debris.drop(wp, outW, new THREE.Quaternion(pose.rot[0], pose.rot[1], pose.rot[2], pose.rot[3]));
    this.boss.addHit(c, 1.4, this.time);
    this.fx.cubeHit(wp, outW, false, true, true);
    this.fx.minionPop(wp, false);
    const d = dist3(wp, arr(this.stage.camera.position));
    sfx.play('slam_rubble', { pos: wp, ref: 45, vol: 1, rate: 0.8 });
    this.trauma = Math.min(1, this.trauma + Math.max(0, 0.35 - d / 120));
    if (by === this.myId) {
      this.hud.voxelBreak();
      sfx.play('crit', { vol: 0.8, rate: 0.7 });
      haptic(30);
    }
  }

  /** 보스가 표면에서 큐블릿을 만들어 내보내요: 그 자리 큐브가 번쩍이고 불꽃이 튀어요 (몸은 그대로) */
  private onSwarmSpawn(list: number[]) {
    const pose = this.pose(this.net.serverNow());
    for (const idx of list) {
      if (this.body.st[idx] !== VSTATE.SOLID) continue;
      const c = vCenter(idx);
      const out = dirToWorld(pose, voxelOut(this.body, idx));
      const wp = toWorld(pose, c);
      this.boss.setFx(idx, 0);
      this.boss.addHit(c, 1.2, this.time);
      this.fx.cubeHit(wp, out, false, true, false);
    }
    sfx.play('slam_rubble', { pos: pose.pos, ref: 140, vol: 0.8, rate: 1.4 });
  }

  /** 큐블릿 소환 예고: 큐블릿이 나올 자리가 들썩이며 달아올라요 */
  private updateSwarmTele(sn: number) {
    for (const a of this.actions) {
      if (a.kind !== ACTION.SWARM) continue;
      const el = sn - a.start;
      if (el < -0.2 || el > SWARM.tele + 0.5) continue;
      const k = el < 0 || el >= SWARM.tele ? 0 : Math.min(1, el / (SWARM.tele * 0.7));
      for (const idx of a.data ?? []) if (this.body.st[idx] === VSTATE.SOLID) this.boss.setFx(idx, k);
    }
  }

  /** 조준한 큐브의 남은 체력 */
  private updateTargetHud(pose: Pose) {
    if (!this.alive) {
      this.hud.setTarget(null, 0);
      return;
    }
    const eye = eyeWorld(this.phys, pose);
    const look = this.lookWorld(pose);
    const range = this.slot === 0 ? this.rangedW.range : this.meleeW.range + 2;
    const ch = rayCube(pose, this.body, eye, look, range, this.openFace(serverClock()));
    const bh = ch ? rayBoxes(eye, look, ch.t) : null;
    if (!ch || (bh && bh.t < ch.t)) {
      this.hud.setTarget(null, 0);
      return;
    }
    const frac = this.boss.hpq[ch.idx] / 255;
    this.hud.setTarget(frac, frac * voxelMaxHp(ch.idx, this.global.maxHp), ch.idx === this.weak);
  }

  /** 내 총알이 화면에 보이는 큐블릿에 맞는지 (서버가 최종 판정) */
  private rayMinion(o: V3, d: V3, maxT: number): { id: number; t: number; p: V3 } | null {
    let res: { id: number; t: number; p: V3 } | null = null;
    const R = MINION.radius + 0.3;
    for (const m of this.minionDraw) {
      const oc: V3 = [m.p[0] - o[0], m.p[1] - o[1], m.p[2] - o[2]];
      const tc = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
      if (tc < 0 || tc > maxT) continue;
      const off2 = oc[0] * oc[0] + oc[1] * oc[1] + oc[2] * oc[2] - tc * tc;
      if (off2 > R * R) continue;
      const th = tc - Math.sqrt(R * R - off2);
      if (!res || th < res.t) res = { id: m.id, t: th, p: [o[0] + d[0] * th, o[1] + d[1] * th, o[2] + d[2] * th] };
    }
    return res;
  }

  /** 코어 노출 중 열린 면이면 피해 배율 */
  private coreMul(face: number, t: number) {
    return face >= 0 && face === this.openFace(t) ? CORE.mul : 1;
  }

  /** 지금 활짝 열려 있는 면 (-1 = 없음). 그 면의 구멍 안을 맞히면 무조건 코어 피해 */
  private openFace(t: number) {
    const a = activeAction(this.actions, t);
    return a && a.kind === ACTION.CORE && coreOpen(a, t) > 0.5 ? (a.data?.[0] ?? -1) : -1;
  }

  private targetPos(id: number, sn: number, pose: Pose): V3 | null {
    if (id === this.myId) {
      const f = feetWorld(this.phys, pose);
      return [f[0], f[1] + 1, f[2]];
    }
    const r = this.remoteAt(id, sn - this.interpDelay);
    if (!r) return null;
    const f = r.mode === MODE.CUBE ? toWorld(pose, r.pos) : r.pos;
    return [f[0], f[1] + 1, f[2]];
  }

  private remoteAt(id: number, t: number): RemotePlayer | null {
    const S = this.snaps;
    if (!S.length) return null;
    let a = S[0];
    let b = S[S.length - 1];
    for (let i = 0; i < S.length - 1; i++) {
      if (S[i].t <= t && S[i + 1].t >= t) {
        a = S[i];
        b = S[i + 1];
        break;
      }
    }
    const pb = b.players.get(id);
    const pa = a.players.get(id);
    if (!pb) return pa ?? null;
    // 아직 다음 스냅샷이 안 왔으면 멈추지 말고 마지막 속도로 잠깐(최대 0.12초) 이어서 움직여요
    if (t > b.t && S.length >= 2) {
      const p0 = S[S.length - 2].players.get(id);
      const t0 = S[S.length - 2].t;
      if (p0 && p0.mode === pb.mode && p0.face === pb.face && b.t > t0) {
        const k = Math.min(t - b.t, 0.12) / (b.t - t0);
        return { ...pb, pos: [pb.pos[0] + (pb.pos[0] - p0.pos[0]) * k, pb.pos[1] + (pb.pos[1] - p0.pos[1]) * k, pb.pos[2] + (pb.pos[2] - p0.pos[2]) * k] };
      }
      return pb;
    }
    if (!pa || pa.mode !== pb.mode || pa.face !== pb.face || b.t === a.t) return pb;
    const k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
    const lerp = (x: V3, y: V3): V3 => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
    return { ...pb, pos: lerp(pa.pos, pb.pos), look: norm3(lerp(pa.look, pb.look)) };
  }

  private renderRemotes(t: number, dt: number) {
    const last = this.snaps[this.snaps.length - 1];
    if (!last) return;
    const pose = this.pose(t);
    const seen = new Set<number>();
    for (const id of last.players.keys()) {
      if (id === this.myId) continue;
      const r = this.remoteAt(id, t);
      if (!r) continue;
      seen.add(id);
      this.avatars.ensure(id, this.names.get(id) ?? `#${id}`);
      const feet = r.mode === MODE.CUBE ? toWorld(pose, r.pos) : r.pos;
      const up = r.mode === MODE.CUBE ? dirToWorld(pose, FACE_N[r.face]) : ([0, 1, 0] as V3);
      this.avatars.place(id, feet, up, r.look, { alive: !!(r.flags & PF.ALIVE), melee: !!(r.flags & PF.MELEE), attacked: !!(last.players.get(id)!.flags & PF.ATTACKED), hp: r.hp }, dt);
      this.updateRemoteHook(id, r, feet, up, pose, dt);
    }
    for (const id of this.avatars.ids()) if (!seen.has(id)) this.avatars.remove(id);
    for (const [id, h] of this.remoteHooks) {
      if (seen.has(id)) continue;
      if (h.busy) {
        h.reel();
        h.update(dt, this.stage.camera, { anchor: arr(h.tip) }, this.time);
      } else {
        h.dispose(this.stage.scene);
        this.remoteHooks.delete(id);
      }
    }
  }

  /** 다른 플레이어의 갈고리: 스냅샷에 실린 단계가 바뀌는 순간을 잡아 연출해요 */
  private updateRemoteHook(id: number, r: RemotePlayer, feet: V3, up: V3, pose: Pose, dt: number) {
    let h = this.remoteHooks.get(id);
    if (!r.hook && !h) return;
    if (!h) {
      h = new HookRope(this.stage.scene, this.fx.particles, false);
      this.remoteHooks.set(id, h);
    }
    const anchor: V3 = [feet[0] + up[0] * 1.3, feet[1] + up[1] * 1.3, feet[2] + up[2] * 1.3];
    const hk = r.hook;
    let target: V3 | undefined;
    if (hk) {
      target = hk.gk === 0 ? toWorld(pose, hk.gp) : hk.gp;
      if (hk.gk === 2) {
        let bd = 30;
        for (const m of this.minionDraw) {
          const d = dist3(m.p, hk.gp);
          if (d < bd) {
            bd = d;
            target = m.p;
          }
        }
      }
      if (hk.gs === 1 && (h.phase === 'idle' || h.phase === 'reel')) h.fire(anchor);
      if (hk.gs === 2 && h.phase !== 'latched') {
        h.latch(target);
        sfx.hookLatch(target, false);
      }
    } else if (h.phase === 'fly' || h.phase === 'latched') h.reel();
    h.update(dt, this.stage.camera, { anchor, target, prog: hk ? hk.prog : 1, speed: 40 }, this.time);
  }

  /** 1인칭 왼손 갈고리 장치 위치 (월드) */
  private handWorld(): V3 {
    // 1인칭 무기는 다른 카메라로 그려서, 화면에 보이는 발사구 자리를 실제 공간으로 옮겨요
    const ndc = this.vm.hookNDC(this.stage.viewCam);
    const cam = this.stage.camera;
    const p = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(0.7).add(cam.position);
    return arr(p);
  }

  /** 내 갈고리: 예측한 물리 상태를 따라 연출 단계를 맞춰요 (서버 보정으로 바뀌어도 자연스럽게) */
  private updateHook(dt: number, pose: Pose, cam: THREE.PerspectiveCamera) {
    const ph = this.phys;
    const anchor = this.handWorld();
    let target: V3 | undefined;
    let prog = 1;
    if (ph.gs) {
      target = hookTarget(ph, pose);
      if (ph.gk === 2) {
        // 큐블릿에 건 갈고리는 화면에 보이는 큐블릿을 따라가요
        const m = this.minionDraw.find((x) => x.id === this.mobHook);
        if (m) target = m.p;
      }
      if (ph.gs === 1) {
        // 물리는 60Hz라 그 사이도 이어서 날아가게 보간해요
        const d = dist3(target, ropeAnchor(ph, pose));
        prog = d > 0 ? Math.max(0, Math.min(1, 1 - (ph.gd - PLAYER.hookSpeed * this.acc) / d)) : 1;
        if (this.hook.phase === 'idle' || this.hook.phase === 'reel' || this.hook.phase === 'miss') this.hook.fire(anchor);
      } else if (this.hook.phase !== 'latched') {
        const n = ph.gk === 0 ? dirToWorld(pose, FACE_N[ph.gf]) : undefined;
        this.hook.latch(target, n);
      }
    } else if (this.hook.phase === 'fly' || this.hook.phase === 'latched') {
      this.hook.reel();
    }
    const speed = Math.hypot(ph.v[0], ph.v[1], ph.v[2]);
    this.hook.update(dt, cam, { anchor, target, prog, speed }, this.time);

    // 끌려가는 동안 옆으로 흐르는 만큼 몸을 기울여요
    let rollT = 0;
    if (ph.mode === MODE.GRAPPLE) {
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      rollT = Math.max(-0.14, Math.min(0.14, -(ph.v[0] * right.x + ph.v[1] * right.y + ph.v[2] * right.z) * 0.006));
    }
    this.hookRoll += (rollT - this.hookRoll) * Math.min(1, dt * 6);
  }

  private updateNetText() {
    const now = performance.now() / 1000;
    if (now - this.lastRateAt >= 1) {
      this.snapRate = this.snapCount / (now - this.lastRateAt || 1);
      this.snapCount = 0;
      this.lastRateAt = now;
    }
    const c = this.corrections;
    const avg = c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0;
    const mx = c.length ? Math.max(...c) : 0;
    this.hud.setNet(
      [
        `핑 ${(this.net.rtt * 1000).toFixed(0)}ms`,
        `스냅샷 ${this.snapRate.toFixed(1)}/s`,
        `확인 대기 입력 ${this.pending.length}`,
        `보정 평균 ${(avg * 100).toFixed(1)}cm · 최대 ${(mx * 100).toFixed(1)}cm`,
        `받음 ${(this.net.bytesIn / 1024).toFixed(0)}KB · 보냄 ${(this.net.bytesOut / 1024).toFixed(0)}KB`,
        `모드 ${['지면', '큐브', '갈고리'][this.phys.mode]} 면 ${this.phys.face}`,
      ].join('\n'),
    );
  }

  /** 테스트/봇용: 월드의 한 점을 바라보기 */
  aimAt(target: V3) {
    const pose = this.pose(this.simT || serverClock());
    const eye = v(eyeWorld(this.phys, pose));
    const dirW = v(target).sub(eye).normalize();
    const fq = this.frameQ(this.phys, pose);
    const d = dirW.clone().applyQuaternion(fq.clone().invert());
    const up = this.frameUp(this.phys);
    const flat = d.clone().addScaledVector(up, -d.dot(up)).normalize();
    // 위 방향을 맞춘 기본 자세에서 flat 방향을 바라보게
    const base = new THREE.Quaternion().setFromUnitVectors(Y, up);
    const fwd0 = new THREE.Vector3(0, 0, -1).applyQuaternion(base);
    const ang = Math.atan2(fwd0.clone().cross(flat).dot(up), fwd0.dot(flat));
    this.bodyQ.copy(new THREE.Quaternion().setFromAxisAngle(up, ang).multiply(base));
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.dot(up))));
  }

  /** 테스트용: 현재 상태 요약 */
  debugState() {
    const c = this.corrections;
    return {
      id: this.myId,
      mode: this.phys.mode,
      face: this.phys.face,
      p: this.phys.p,
      hp: this.hp,
      alive: this.alive,
      pending: this.pending.length,
      rtt: this.net.rtt,
      corrAvg: c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0,
      corrMax: c.length ? Math.max(...c) : 0,
      remotes: this.avatars.ids().length,
      globalHp: this.global.hp,
      myDamage: this.myDamage,
      dist: dist3(feetWorld(this.phys, this.pose(this.simT)), [0, 0, 0]),
    };
  }
}

function serverClockNow(g: Game) {
  return g.net.synced ? g.net.serverNow() : serverClock();
}

function faceNormalOf(p: V3): V3 {
  const ax = Math.abs(p[0]);
  const ay = Math.abs(p[1]);
  const az = Math.abs(p[2]);
  if (ax >= ay && ax >= az) return [Math.sign(p[0]), 0, 0];
  if (ay >= az) return [0, Math.sign(p[1]), 0];
  return [0, 0, Math.sign(p[2])];
}
