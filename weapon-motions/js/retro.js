// 로우 프레임(스톱모션) 표시.
// 움직임 계산은 매 프레임 그대로 하고, 총과 팔을 그릴 때만 정해진 간격(예: 12fps)으로 찍어 둔
// 자세를 보여 준다. 그래서 모션 자체는 바뀌지 않고 "몇 장의 그림으로 보이느냐"만 달라진다.
// 화면 회전(마우스 시점)과 월드는 그대로 매끄럽다.
//
// 그리기 직전에 찍어 둔 값을 씌우고(apply), 그린 뒤 원래 값으로 되돌린다(restore).
// 되돌리지 않으면 이벤트가 한 번만 바꾸는 상태(탄창 보이기 등)가 지워지기 때문이다.

export class FrameHold {
  constructor(getRoots) {
    this.getRoots = getRoots; // 총·팔·손에 든 탄창·떨어지는 탄창의 뿌리 객체들
    this.fps = 12;
    this.acc = 0;
    this.has = false;
    this.force = false;
    this.gen = 0; // 찍은 차례(이번 사진에 들어 있는 객체인지 가리는 데 쓴다)
    this.slots = new WeakMap(); // 객체 → { snap, live }
    this.applied = [];
  }

  // 시뮬레이션 시간 dt가 흐른 뒤 부른다. 찍을 때가 되면 지금 자세를 찍는다.
  tick(dt) {
    if (!this.fps) { this.has = false; return; }
    const step = 1 / this.fps;
    this.acc += dt;
    if (this.force || !this.has || this.acc >= step) {
      this.acc = this.force ? 0 : this.acc % step;
      this.force = false;
      this.capture();
    }
  }
  // 바로 다음 그림을 새로 찍게 한다(쏘는 순간처럼 늦으면 안 되는 때)
  now() { this.force = true; }

  slot(o) {
    let s = this.slots.get(o);
    if (!s) {
      s = { snap: rec(), live: rec(), gen: -1 };
      this.slots.set(o, s);
    }
    return s;
  }

  capture() {
    this.gen++;
    for (const r of this.getRoots()) {
      r.traverse((o) => {
        const s = this.slot(o);
        save(o, s.snap);
        s.gen = this.gen;
      });
    }
    this.has = true;
  }

  apply() {
    this.applied.length = 0;
    if (!this.fps || !this.has) return;
    for (const r of this.getRoots()) {
      r.traverse((o) => {
        const s = this.slot(o);
        save(o, s.live);
        this.applied.push(o);
        if (s.gen === this.gen) load(o, s.snap);
        else o.visible = false; // 찍은 뒤에 새로 생긴 것(방금 떨어진 탄창 등)은 다음 그림부터 보인다
      });
    }
  }

  restore() {
    if (!this.applied.length) return;
    for (const o of this.applied) load(o, this.slots.get(o).live);
    this.applied.length = 0;
    for (const r of this.getRoots()) r.updateMatrixWorld(true);
  }
}

function rec() {
  return { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1], v: true, m: null, op: -1, li: -1 };
}
function save(o, r) {
  o.position.toArray(r.p);
  o.quaternion.toArray(r.q);
  o.scale.toArray(r.s);
  r.v = o.visible;
  if (!o.matrixAutoUpdate) { r.m ||= new Array(16); o.matrix.toArray(r.m); }
  r.op = o.material && !Array.isArray(o.material) && o.material.transparent ? o.material.opacity : -1;
  r.li = o.isLight ? o.intensity : -1;
}
function load(o, r) {
  o.position.fromArray(r.p);
  o.quaternion.fromArray(r.q);
  o.scale.fromArray(r.s);
  o.visible = r.v;
  if (!o.matrixAutoUpdate && r.m) { o.matrix.fromArray(r.m); o.matrixWorldNeedsUpdate = true; }
  if (r.op >= 0) o.material.opacity = r.op;
  if (r.li >= 0) o.intensity = r.li;
}
