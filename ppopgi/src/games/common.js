// 게임 공통 도우미: 움직이는 캐릭터(Actor), 이름표, 배치, 자주 쓰는 연출 묶음.
import { hex, mix, scale, clamp, ease, TAU, WHITE, Rng } from "../engine/core.js";
import { drawPerson, shadow } from "../engine/people.js";
import { text, clip } from "../engine/text.js";
import { sfx } from "../engine/audio.js";

export const INK = hex("#0b0a14");
export const GOLD = ["#5a3a08", "#a86c10", "#f0b424", "#ffe066", "#fff6c4"].map(hex);
export { hex, mix, scale, clamp, ease, TAU, WHITE, Rng, text, clip, sfx, drawPerson, shadow };

export function nameTag(p, person, x, y, o = {}) {
  const max = o.max ?? 44, size = o.size ?? 7;
  text(p, clip(person.name, max, size), x, y, o.color ?? hex("#ffffff"), { size, align: "center", outline: INK, a: o.a ?? 1 });
}

export class Actor {
  constructor(person, x = 0, y = 0) {
    this.person = person;
    this.x = x;
    this.y = y;
    this.z = 0;
    this.vz = 0;
    this.vx = 0;
    this.vy = 0;
    this.flip = false;
    this.expr = "normal";
    this.pose = "idle";
    this.running = false;
    this.t = Math.random() * 10;
    this.squash = 0;
    this.a = 1;
    this.white = 0;
    this.tint = undefined;
    this.tag = true;
    this.scale = 1;
    this.gone = false;
    this.shake = 0;
    this.grav = 700;
    this.spin = 0;
  }
  hop(v = 140) {
    if (this.z <= 0.01) {
      this.vz = v;
      this.squash = -0.2;
    }
  }
  update(dt) {
    this.t += dt;
    if (this.z > 0 || this.vz > 0) {
      this.vz -= this.grav * dt;
      this.z += this.vz * dt;
      if (this.z <= 0) {
        this.z = 0;
        if (this.vz < -150) this.squash = 0.3;
        this.vz = 0;
      }
    }
    this.squash *= Math.exp(-12 * dt);
    this.white = Math.max(0, this.white - dt * 6);
    this.shake = Math.max(0, this.shake - dt);
  }
  get pose2() {
    if (this.running) return Math.floor(this.t * 10) % 2 ? "run1" : "run2";
    return this.pose;
  }
  draw(p, o = {}) {
    if (this.gone || this.a <= 0) return;
    const sx = this.shake > 0 ? Math.round(Math.sin(this.t * 80) * 1.5) : 0;
    if (o.shadow !== false) shadow(p, this.x, this.y, 5 * this.scale * (1 - Math.min(0.5, this.z / 80)), 0.35 * this.a);
    drawPerson(p, this.person, this.x + sx, this.y - this.z, {
      pose: this.pose2, expr: this.expr, flip: this.flip, scale: this.scale, a: this.a, white: this.white > 0.5, tint: this.tint, tintK: this.tintK, squash: this.squash,
    });
    if (this.tag && o.tag !== false) nameTag(p, this.person, this.x, this.y + 2, { a: this.a, max: o.tagMax ?? 44, size: o.tagSize ?? 7 });
  }
  /** 머리 위 좌표 */
  get head() {
    return [this.x, this.y - this.z - 20 * this.scale];
  }
}

/** 원형 배치 */
export function ring(n, cx, cy, rx, ry, start = -Math.PI / 2) {
  return Array.from({ length: n }, (_, i) => {
    const a = start + (i / n) * TAU;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, a];
  });
}

/** 격자 배치 (가운데 정렬) */
export function grid(n, cx, cy, w, h, cols) {
  cols = cols ?? Math.ceil(Math.sqrt((n * w) / h));
  const rows = Math.ceil(n / cols), cw = w / cols, ch = h / Math.max(1, rows);
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols), inRow = r === rows - 1 ? n - r * cols : cols;
    const c = i % cols;
    return [cx - ((inRow - 1) * cw) / 2 + c * cw, cy - ((rows - 1) * ch) / 2 + r * ch];
  });
}

/** 배열 섞기 (rng) */
export function shuffle(arr, R) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 결정 연출 묶음: 결과 쪽이면 크게, 아니면 작게. 위치 x,y(머리 위).
 * 반환: 이번 판정의 라벨/톤.
 */
export async function reveal(ctx, pos, x, y, o = {}) {
  const tone = ctx.toneFor(pos), lab = ctx.labelFor(pos);
  const big = ctx.isResult(pos) && !ctx.session.full;
  if (tone === "good" || (ctx.session.full && pos === 0)) {
    sfx.play(big ? "power6" : "coin", { vol: 0.6 });
    ctx.fx.add("confetti", { x, y: y + 20, count: big ? 70 : 30, power: big ? 0.9 : 0.6 });
    if (big) ctx.fx.add("coins", { x, y: y + 22, count: 14, power: 0.7 });
    ctx.pop(x, y - 4, lab, "#ffe066", { size: "b", scale: big ? 2 : 1, life: 1.6 });
  } else if (tone === "bad") {
    sfx.play("expM", { vol: 0.6 });
    sfx.play("neg1", { vol: 0.5, delay: 0.2 });
    ctx.fx.add("bolt", { x, y: y + 22, height: Math.min(200, y + 30) });
    ctx.fx.add("curse", { x, y: y + 22 });
    ctx.flash(0.7, "#d8e8ff");
    ctx.shake(5, 0.4);
    ctx.pop(x, y - 4, lab, "#ff5a6a", { size: "b", scale: 2, life: 1.6 });
  } else if (tone === "safe") {
    sfx.play("power1", { vol: 0.4 });
    ctx.pop(x, y - 2, lab, "#8affb0", { size: 9, life: 1.1 });
  } else if (tone === "neutral") {
    sfx.play("coin2", { vol: 0.45, rate: 1 + Math.min(1, pos * 0.05) });
    ctx.pop(x, y - 2, lab, "#a8d8ff", { size: "b", life: 1.3 });
  } else {
    sfx.play("err1", { vol: 0.35 });
    ctx.pop(x, y - 2, lab, "#b0a8c8", { size: 9, life: 1.1 });
  }
  return { tone, lab, big };
}

/** 한 명씩 뽑는 방식에서 이번 라운드 이후 처리: 여러 명 남았으면 배너. */
export async function roundBanner(ctx, person, pos) {
  if (ctx.decided) return;
  const tone = ctx.toneFor(pos);
  const sub = ctx.session.full ? `남은 ${ctx.remaining.length}명` : `남은 결과 ${ctx.need}개`;
  await ctx.banner(`${ctx.labelFor(pos).replace("!", "")} : ${person.name}`, sub, tone === "bad" ? "#ff6a7a" : tone === "good" ? "#ffe066" : "#a8d8ff", { life: 1.3, wait: 1.1, tone: tone === "bad" ? "bad" : tone === "good" ? "good" : "neutral" });
}

/** 한 명씩 뽑는 게임에서 라운드가 길어지면 자동으로 빨라지게 */
export function roundSpeed(ctx, round) {
  if (round >= 3 && ctx.remaining.length > 4) return 2;
  return 1;
}

/** 반투명 타원 (디더링 없이 섞기) */
export function softEllipse(p, cx, cy, rx, ry, c, a) {
  if (a <= 0 || rx < 0.5 || ry < 0.5) return;
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) p.blend(x, y, c, a);
    }
}
