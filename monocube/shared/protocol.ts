// 통신 형식. 자주 오가는 메시지(입력, 스냅샷, 공격)는 바이너리로 압축하고,
// 가끔 오는 이벤트(입장, 보스 패턴 등)만 JSON으로 보내요.

import type { BossAction } from './boss';
import type { V3 } from './math';
import type { InputCmd, Phys } from './physics';

export const MSG = {
  INPUT: 1,
  ATTACK: 2,
  SNAPSHOT: 10,
} as const;

export const WEAPON_ID = { RIFLE: 0, BLADE: 1 } as const;

// ───────────── 작은 바이트 쓰기/읽기 도구
class Writer {
  buf: ArrayBuffer;
  dv: DataView;
  o = 0;
  constructor(size = 1024) {
    this.buf = new ArrayBuffer(size);
    this.dv = new DataView(this.buf);
  }
  private ensure(n: number) {
    if (this.o + n <= this.buf.byteLength) return;
    const nb = new ArrayBuffer(Math.max(this.buf.byteLength * 2, this.o + n));
    new Uint8Array(nb).set(new Uint8Array(this.buf));
    this.buf = nb;
    this.dv = new DataView(nb);
  }
  u8(v: number) { this.ensure(1); this.dv.setUint8(this.o, v); this.o += 1; }
  i8(v: number) { this.ensure(1); this.dv.setInt8(this.o, v); this.o += 1; }
  u16(v: number) { this.ensure(2); this.dv.setUint16(this.o, v, true); this.o += 2; }
  i16(v: number) { this.ensure(2); this.dv.setInt16(this.o, v, true); this.o += 2; }
  u32(v: number) { this.ensure(4); this.dv.setUint32(this.o, v >>> 0, true); this.o += 4; }
  f32(v: number) { this.ensure(4); this.dv.setFloat32(this.o, v, true); this.o += 4; }
  f64(v: number) { this.ensure(8); this.dv.setFloat64(this.o, v, true); this.o += 8; }
  v3f(v: V3) { this.f32(v[0]); this.f32(v[1]); this.f32(v[2]); }
  bytes(b: Uint8Array) { this.ensure(b.length); new Uint8Array(this.buf, this.o, b.length).set(b); this.o += b.length; }
  done(): Uint8Array<ArrayBuffer> { return new Uint8Array(this.buf, 0, this.o); }
}

class Reader {
  dv: DataView;
  o = 0;
  constructor(buf: ArrayBuffer | Uint8Array) {
    this.dv = buf instanceof Uint8Array ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength) : new DataView(buf);
  }
  u8() { const v = this.dv.getUint8(this.o); this.o += 1; return v; }
  i8() { const v = this.dv.getInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  i16() { const v = this.dv.getInt16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }
  f64() { const v = this.dv.getFloat64(this.o, true); this.o += 8; return v; }
  v3f(): V3 { return [this.f32(), this.f32(), this.f32()]; }
}

const q8 = (x: number) => Math.max(-127, Math.min(127, Math.round(x * 127)));
const q16u = (x: number) => Math.max(-32767, Math.min(32767, Math.round(x * 32767)));
const POS_SCALE = 100; // 월드 좌표 1cm 단위 (±327m)
const qpos = (x: number) => Math.max(-32767, Math.min(32767, Math.round(x * POS_SCALE)));
const LOCAL_SCALE = 400; // 큐브 로컬 좌표 2.5mm 단위 (±81m)

/** 입력의 버튼 바이트 맨 윗비트: 뒤에 갈고리를 건 큐블릿 정보가 붙어요 */
const MOB_BIT = 0x80;

// ───────────── 클라이언트 → 서버: 입력 묶음
export function encodeInputs(list: InputCmd[]): Uint8Array<ArrayBuffer> {
  const w = new Writer(8 + list.length * 32);
  w.u8(MSG.INPUT);
  w.u8(list.length);
  for (const c of list) {
    w.u32(c.seq);
    w.f64(c.t);
    w.i8(q8(c.wish[0])); w.i8(q8(c.wish[1])); w.i8(q8(c.wish[2]));
    w.i16(q16u(c.look[0])); w.i16(q16u(c.look[1])); w.i16(q16u(c.look[2]));
    w.u8(c.btn | (c.mob ? MOB_BIT : 0));
    if (c.mob) {
      w.u16(c.mob.id);
      w.i16(qpos(c.mob.p[0])); w.i16(qpos(c.mob.p[1])); w.i16(qpos(c.mob.p[2]));
    }
  }
  return w.done();
}

/** 클라이언트도 서버와 똑같은 양자화 값을 써야 예측이 어긋나지 않아요 */
export function quantizeInput(c: InputCmd): InputCmd {
  return {
    seq: c.seq,
    t: c.t,
    wish: [q8(c.wish[0]) / 127, q8(c.wish[1]) / 127, q8(c.wish[2]) / 127],
    look: [q16u(c.look[0]) / 32767, q16u(c.look[1]) / 32767, q16u(c.look[2]) / 32767],
    btn: c.btn,
    mob: c.mob ? { id: c.mob.id, p: [qpos(c.mob.p[0]) / POS_SCALE, qpos(c.mob.p[1]) / POS_SCALE, qpos(c.mob.p[2]) / POS_SCALE] } : undefined,
  };
}

export function decodeInputs(r: Reader): InputCmd[] {
  const n = r.u8();
  const out: InputCmd[] = [];
  for (let i = 0; i < n; i++) {
    const seq = r.u32();
    const t = r.f64();
    const wish: V3 = [r.i8() / 127, r.i8() / 127, r.i8() / 127];
    const look: V3 = [r.i16() / 32767, r.i16() / 32767, r.i16() / 32767];
    const b = r.u8();
    const btn = b & ~MOB_BIT;
    let mob: InputCmd['mob'];
    if (b & MOB_BIT) mob = { id: r.u16(), p: [r.i16() / POS_SCALE, r.i16() / POS_SCALE, r.i16() / POS_SCALE] };
    out.push({ seq, t, wish, look, btn, mob });
  }
  return out;
}

// ───────────── 클라이언트 → 서버: 공격
export interface AttackMsg {
  weapon: number;
  combo: number;
  t: number;
  origin: V3;
  dir: V3;
}
export function encodeAttack(a: AttackMsg): Uint8Array<ArrayBuffer> {
  const w = new Writer(40);
  w.u8(MSG.ATTACK);
  w.u8(a.weapon);
  w.u8(a.combo);
  w.f64(a.t);
  w.v3f(a.origin);
  w.i16(q16u(a.dir[0])); w.i16(q16u(a.dir[1])); w.i16(q16u(a.dir[2]));
  return w.done();
}
export function decodeAttack(r: Reader): AttackMsg {
  const weapon = r.u8();
  const combo = r.u8();
  const t = r.f64();
  const origin = r.v3f();
  const dir: V3 = [r.i16() / 32767, r.i16() / 32767, r.i16() / 32767];
  return { weapon, combo, t, origin, dir };
}

// ───────────── 서버 → 클라이언트: 스냅샷
export interface RemotePlayer {
  id: number;
  mode: number;
  face: number;
  pos: V3; // mode=1이면 큐브 로컬, 아니면 월드
  look: V3; // 월드 기준 시선
  hp: number;
  flags: number; // 1: 살아있음, 2: 근접무기 들고 있음, 4: 이번 틱 공격함, 8: 갈고리 사용 중
  /** flags에 HOOK이 있을 때만: 갈고리 끝 (gk=0 큐브 로컬, 1 월드, 2 큐블릿과 만날 자리), 단계, 날아간 정도(0~1) */
  hook?: { gk: number; gs: number; gp: V3; prog: number };
}
export const PF = { ALIVE: 1, MELEE: 2, ATTACKED: 4, HOOK: 8 } as const;

export interface HitRec {
  by: number;
  local: V3;
  dmg: number;
  crit: boolean;
  melee: boolean;
}

/** 큐블릿(잡몹) */
export interface MinionRec {
  id: number;
  pos: V3;
  hp: number;
}

export interface GlobalState {
  hp: number;
  maxHp: number;
  dps: number;
  online: number;
  season: number;
  state: number; // 0: 전투중 1: 격파
}

export interface Snapshot {
  t: number;
  ack: number;
  self: Phys;
  selfHp: number;
  selfAlive: boolean;
  global: GlobalState;
  players: RemotePlayer[];
  hits: HitRec[];
  minions: MinionRec[];
}

/** 모두에게 똑같이 가는 부분 (한 번만 인코딩) */
export function encodeSnapshotShared(g: GlobalState, players: RemotePlayer[], hits: HitRec[], minions: MinionRec[] = []): Uint8Array<ArrayBuffer> {
  const w = new Writer(64 + players.length * 16 + hits.length * 12 + minions.length * 9);
  w.f64(g.hp);
  w.f64(g.maxHp);
  w.f32(g.dps);
  w.u16(g.online);
  w.u16(g.season);
  w.u8(g.state);
  w.u8(players.length);
  for (const p of players) {
    w.u16(p.id);
    w.u8(p.mode);
    w.u8(p.face);
    const sc = p.mode === 1 ? LOCAL_SCALE : POS_SCALE;
    w.i16(Math.max(-32767, Math.min(32767, Math.round(p.pos[0] * sc))));
    w.i16(Math.max(-32767, Math.min(32767, Math.round(p.pos[1] * sc))));
    w.i16(Math.max(-32767, Math.min(32767, Math.round(p.pos[2] * sc))));
    w.i16(q16u(p.look[0])); w.i16(q16u(p.look[1])); w.i16(q16u(p.look[2]));
    w.u8(Math.max(0, Math.min(255, Math.round(p.hp))));
    const hk = p.flags & PF.HOOK ? p.hook : undefined;
    w.u8(hk ? p.flags : p.flags & ~PF.HOOK);
    if (hk) {
      const hs = hk.gk === 0 ? LOCAL_SCALE : POS_SCALE;
      w.u8(hk.gk | (hk.gs << 2));
      w.i16(Math.max(-32767, Math.min(32767, Math.round(hk.gp[0] * hs))));
      w.i16(Math.max(-32767, Math.min(32767, Math.round(hk.gp[1] * hs))));
      w.i16(Math.max(-32767, Math.min(32767, Math.round(hk.gp[2] * hs))));
      w.u8(Math.round(Math.max(0, Math.min(1, hk.prog)) * 255));
    }
  }
  const nh = Math.min(255, hits.length);
  w.u8(nh);
  for (let i = 0; i < nh; i++) {
    const h = hits[i];
    w.u16(h.by);
    w.i16(Math.round(h.local[0] * LOCAL_SCALE));
    w.i16(Math.round(h.local[1] * LOCAL_SCALE));
    w.i16(Math.round(h.local[2] * LOCAL_SCALE));
    w.u16(Math.min(65535, h.dmg));
    w.u8((h.crit ? 1 : 0) | (h.melee ? 2 : 0));
  }
  const nm = Math.min(255, minions.length);
  w.u8(nm);
  for (let i = 0; i < nm; i++) {
    const m = minions[i];
    w.u16(m.id);
    w.i16(qpos(m.pos[0]));
    w.i16(qpos(m.pos[1]));
    w.i16(qpos(m.pos[2]));
    w.u8(Math.max(0, Math.min(255, Math.ceil(m.hp))));
  }
  return w.done();
}

/** 받는 사람마다 다른 앞부분: 마지막으로 처리한 입력 번호 + 내 물리 상태 전체 */
export function encodeSnapshot(t: number, ack: number, self: Phys, hp: number, alive: boolean, shared: Uint8Array): Uint8Array<ArrayBuffer> {
  const w = new Writer(96 + shared.length);
  w.u8(MSG.SNAPSHOT);
  w.f64(t);
  w.u32(ack);
  w.u8(self.mode);
  w.u8(self.face);
  w.v3f(self.p);
  w.v3f(self.v);
  w.u8((self.ground ? 1 : 0) | (alive ? 2 : 0));
  w.u8(self.jumps);
  w.f32(self.dashT);
  w.f32(self.dashCd);
  w.v3f(self.gp);
  w.u8(self.gk | (self.gs << 2) | (self.gf << 4));
  w.f32(self.gd);
  w.f32(self.gT);
  w.f32(self.gCd);
  w.u8(Math.max(0, Math.min(255, Math.round(hp))));
  w.bytes(shared);
  return w.done();
}

export function decodeSnapshot(r: Reader): Snapshot {
  const t = r.f64();
  const ack = r.u32();
  const mode = r.u8();
  const face = r.u8();
  const p = r.v3f();
  const v = r.v3f();
  const fl = r.u8();
  const jumps = r.u8();
  const dashT = r.f32();
  const dashCd = r.f32();
  const gp = r.v3f();
  const gb = r.u8();
  const gk = gb & 3;
  const gs = (gb >> 2) & 3;
  const gf = gb >> 4;
  const gd = r.f32();
  const gT = r.f32();
  const gCd = r.f32();
  const selfHp = r.u8();
  const self: Phys = { mode, face, p, v, ground: !!(fl & 1), jumps, dashT, dashCd, gp, gk, gs, gd, gf, gT, gCd };
  const global: GlobalState = {
    hp: r.f64(),
    maxHp: r.f64(),
    dps: r.f32(),
    online: r.u16(),
    season: r.u16(),
    state: r.u8(),
  };
  const np = r.u8();
  const players: RemotePlayer[] = [];
  for (let i = 0; i < np; i++) {
    const id = r.u16();
    const pm = r.u8();
    const pf = r.u8();
    const sc = pm === 1 ? LOCAL_SCALE : POS_SCALE;
    const pos: V3 = [r.i16() / sc, r.i16() / sc, r.i16() / sc];
    const look: V3 = [r.i16() / 32767, r.i16() / 32767, r.i16() / 32767];
    const hp = r.u8();
    const flags = r.u8();
    let hook: RemotePlayer['hook'];
    if (flags & PF.HOOK) {
      const b = r.u8();
      const gk = b & 3;
      const hs = gk === 0 ? LOCAL_SCALE : POS_SCALE;
      const gp: V3 = [r.i16() / hs, r.i16() / hs, r.i16() / hs];
      hook = { gk, gs: (b >> 2) & 3, gp, prog: r.u8() / 255 };
    }
    players.push({ id, mode: pm, face: pf, pos, look, hp, flags, hook });
  }
  const nh = r.u8();
  const hits: HitRec[] = [];
  for (let i = 0; i < nh; i++) {
    const by = r.u16();
    const local: V3 = [r.i16() / LOCAL_SCALE, r.i16() / LOCAL_SCALE, r.i16() / LOCAL_SCALE];
    const dmg = r.u16();
    const f = r.u8();
    hits.push({ by, local, dmg, crit: !!(f & 1), melee: !!(f & 2) });
  }
  const nm = r.u8();
  const minions: MinionRec[] = [];
  for (let i = 0; i < nm; i++) {
    const id = r.u16();
    const pos: V3 = [r.i16() / POS_SCALE, r.i16() / POS_SCALE, r.i16() / POS_SCALE];
    minions.push({ id, pos, hp: r.u8() });
  }
  return { t, ack, self, selfHp, selfAlive: !!(fl & 2), global, players, hits, minions };
}

export function readMessage(buf: ArrayBuffer | Uint8Array): { type: number; r: Reader } {
  const r = new Reader(buf);
  return { type: r.u8(), r };
}

// ───────────── JSON 이벤트
export type ServerEvent =
  /** vox: 작은 큐브마다 1바이트(0 = 부서짐, 1~255 = 체력) base64 */
  | { type: 'welcome'; id: number; arena: string; names: Record<number, string>; actions: BossAction[]; weak: number; loadout: LoadoutInfo; vox: string }
  | { type: 'loadout'; loadout: LoadoutInfo }
  /** 파편을 벌었어요 (why가 있으면 특별 보너스) */
  | { type: 'earn'; n: number; why?: string }
  /** 저장된 파편 잔액 */
  | { type: 'shards'; total: number }
  /** 내 누적 피해 (계정에 저장된 것 + 아직 저장 전인 것) */
  | { type: 'mine'; total: number }
  | { type: 'join'; id: number; name: string }
  | { type: 'leave'; id: number }
  | { type: 'action'; a: BossAction }
  | { type: 'beamLock'; id: number; dir: V3 }
  /** 약점 큐브 번호 (-1 = 없음) */
  | { type: 'weak'; w: number }
  /** 작은 큐브 체력 변화: [번호, 체력(0~255)] 반복 */
  | { type: 'vox'; u: number[] }
  /** 작은 큐브가 부서져 떨어져 나감 (by: 마지막 일격, 0 = 다른 경기장) */
  | { type: 'vbreak'; i: number; by: number }
  | { type: 'vmove'; cells: number[]; off: [number, number, number] }
  /** 보스가 표면에서 큐블릿을 만들어 내보냄: 나온 자리의 큐브 번호들 */
  | { type: 'swarm'; list: number[] }
  /** 몸 전체를 다시 받아요 (시즌 변경 등) */
  | { type: 'vreset'; vox: string }
  | { type: 'hurt'; amount: number; src: string; from: V3 | null }
  | { type: 'feed'; text: string; kind: string }
  | { type: 'respawn' }
  | { type: 'pong'; c: number; s: number }
  | { type: 'season'; season: number; maxHp: number; state: number; killer?: string | null; nextIn?: number }
  | { type: 'minionClear' }
  /** 큐블릿이 죽음 (by: 처치한 사람, 0이면 스스로 터짐 / boom: 사람 근처에서 자폭) */
  | { type: 'minionDie'; id: number; p: V3; by: number; boom: boolean }
  /** 갈고리 일격: 플레이어 id, 벤 큐블릿, 자리, 근접 무기 모양 */
  | { type: 'strike'; id: number; mob: number; p: V3; model: string; kill: boolean }
  /** 내 공격이 큐블릿에 맞음 (서버 확인) */
  | { type: 'minionHit'; id: number; dmg: number; p: V3 };

export type ClientEvent = { type: 'ping'; c: number } | { type: 'slot'; slot: number } | { type: 'loadout' };

/** 경기장에서 쓰는 무기 (서버가 계정에서 읽어 확정) */
export interface LoadoutInfo {
  ranged: string;
  rangedLv: number;
  melee: string;
  meleeLv: number;
  /** 계정이 있어 파편이 저장되는지 */
  saved: boolean;
}
