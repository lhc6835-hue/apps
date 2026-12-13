// 큐블릿(잡몹): 큐브 표면에서 튀어나와 가장 가까운 사람을 쫓아가 자폭해요.
// 위치는 서버만 계산하고 스냅샷으로 보내요. 맞히기 판정은 화면 지연을 감안해서 과거 위치도 봐줘요.
import { MINION, type Pose, toLocal } from '../shared/boss';
import { CUBE_HALF } from '../shared/constants';
import { type V3, add3, dist3, dot3, len3, madd3, norm3, qRot, scale3, sub3 } from '../shared/math';
import type { MinionRec } from '../shared/protocol';

export interface Minion {
  id: number;
  p: V3;
  v: V3;
  hp: number;
  born: number;
  seed: number;
  hist: { t: number; p: V3 }[];
  /** 몸에서 떼어낸 큐브 번호 (-1 = 없음) */
  vox: number;
}

export interface Target {
  id: number;
  /** 몸 중심 (월드) */
  c: V3;
}

const HIST_SEC = 0.6;

export class Minions {
  list = new Map<number, Minion>();
  private seq = 0;

  get count() {
    return this.list.size;
  }

  /** 새 큐블릿 id (자리가 없으면 -1) */
  spawn(p: V3, v: V3, now: number, vox = -1): number {
    if (this.list.size >= MINION.max) return -1;
    const id = (this.seq = (this.seq % 60000) + 1);
    this.list.set(id, { id, p: [...p] as V3, v: [...v] as V3, hp: MINION.hp, born: now, seed: Math.random() * 100, hist: [], vox });
    return id;
  }

  /** 한 틱 진행. 자폭한 것과 수명이 다한 것을 돌려줘요 */
  update(dt: number, now: number, targets: Target[], pose: Pose) {
    const boom: { m: Minion; target: Target }[] = [];
    const expired: Minion[] = [];
    const all = [...this.list.values()];
    for (const m of all) {
      if (now - m.born > MINION.life) {
        expired.push(m);
        this.list.delete(m.id);
        continue;
      }
      // 가장 가까운 사람
      let best: Target | null = null;
      let bd = Infinity;
      for (const t of targets) {
        const d = dist3(t.c, m.p);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      const age = now - m.born;
      let want: V3 = [0, 0, 0];
      if (best && age > 0.9) {
        // 똑바로 오지 않고 살짝 나선을 그리며 다가와요 (맞히는 재미)
        const to = norm3(sub3(best.c, m.p));
        const side = norm3([to[2], 0, -to[0]]);
        const wob = Math.sin(now * 2.2 + m.seed) * 0.45;
        want = scale3(norm3(madd3(madd3(to, side, wob), [0, 1, 0], Math.cos(now * 1.7 + m.seed) * 0.2)), MINION.speed);
        if (bd < MINION.explodeRange) {
          boom.push({ m, target: best });
          this.list.delete(m.id);
          continue;
        }
      }
      const k = 1 - Math.exp(-(age > 0.9 ? 2.4 : 0.8) * dt);
      m.v = add3(m.v, scale3(sub3(want, m.v), k));
      if (age <= 0.9) m.v[1] -= 6 * dt; // 처음엔 튀어나오면서 살짝 떨어짐
      // 서로 너무 붙지 않게
      for (const o of all) {
        if (o === m || !this.list.has(o.id)) continue;
        const d = sub3(m.p, o.p);
        const l = len3(d);
        if (l > 0.01 && l < 3) m.v = madd3(m.v, d, ((3 - l) / l) * 6 * dt);
      }
      m.p = madd3(m.p, m.v, dt);
      if (m.p[1] < 1.2) {
        m.p[1] = 1.2;
        if (m.v[1] < 0) m.v[1] = 0;
      }
      // 큐브 속으로 파고들지 않게 바깥으로 밀어내요
      const l = toLocal(pose, m.p);
      const lim = CUBE_HALF + 2;
      if (Math.abs(l[0]) < lim && Math.abs(l[1]) < lim && Math.abs(l[2]) < lim) {
        let ax = 0;
        for (let i = 1; i < 3; i++) if (Math.abs(l[i]) > Math.abs(l[ax])) ax = i;
        const out: V3 = [0, 0, 0];
        out[ax] = Math.sign(l[ax]) || 1;
        l[ax] = out[ax] * lim;
        m.p = add3(qRot(pose.rot, l), pose.pos);
        const nw = qRot(pose.rot, out);
        const vn = dot3(m.v, nw);
        if (vn < 0) m.v = madd3(m.v, nw, -vn);
      }
      m.hist.push({ t: now, p: [...m.p] as V3 });
      while (m.hist.length && m.hist[0].t < now - HIST_SEC) m.hist.shift();
    }
    return { boom, expired };
  }

  /** 시각 t 무렵의 위치 후보들 (지금 + 과거 몇 개): 화면에 늦게 보이는 걸 감안 */
  private positions(m: Minion, t: number): V3[] {
    const out: V3[] = [m.p];
    for (const back of [0.1, 0.2, 0.3]) {
      const want = t - back;
      let best = m.hist[0];
      for (const h of m.hist) if (Math.abs(h.t - want) < Math.abs((best?.t ?? 0) - want)) best = h;
      if (best) out.push(best.p);
    }
    return out;
  }

  /** 총알: 광선에 가장 먼저 맞는 큐블릿 */
  rayHit(o: V3, d: V3, maxT: number, t: number): { m: Minion; t: number; p: V3 } | null {
    let res: { m: Minion; t: number; p: V3 } | null = null;
    const R = MINION.radius + 0.35;
    for (const m of this.list.values()) {
      for (const c of this.positions(m, t)) {
        const oc = sub3(c, o);
        const tc = dot3(oc, d);
        if (tc < 0 || tc > maxT) continue;
        const off = len3(madd3(oc, d, -tc));
        if (off > R) continue;
        const th = tc - Math.sqrt(R * R - off * off);
        if (!res || th < res.t) res = { m, t: th, p: madd3(o, d, th) };
        break;
      }
    }
    return res;
  }

  /** 꿰뚫는 총알: 광선에 맞는 큐블릿 전부 (가까운 순) */
  rayHitAll(o: V3, d: V3, maxT: number, t: number): { m: Minion; t: number; p: V3 }[] {
    const out: { m: Minion; t: number; p: V3 }[] = [];
    const R = MINION.radius + 0.35;
    for (const m of this.list.values()) {
      for (const c of this.positions(m, t)) {
        const oc = sub3(c, o);
        const tc = dot3(oc, d);
        if (tc < 0 || tc > maxT) continue;
        const off = len3(madd3(oc, d, -tc));
        if (off > R) continue;
        const th = tc - Math.sqrt(R * R - off * off);
        out.push({ m, t: th, p: madd3(o, d, th) });
        break;
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }

  /** 폭발/충격: 한 점 주변 반경 안의 큐블릿 */
  near(c: V3, radius: number): Minion[] {
    const out: Minion[] = [];
    for (const m of this.list.values()) if (len3(sub3(m.p, c)) < radius + MINION.radius) out.push(m);
    return out;
  }

  /** 칼: 앞쪽 부채꼴 안에 있는 큐블릿 전부 */
  meleeHits(eye: V3, look: V3, range: number, t: number): Minion[] {
    const out: Minion[] = [];
    for (const m of this.list.values()) {
      for (const c of this.positions(m, t)) {
        const d = sub3(c, eye);
        const l = len3(d);
        if (l > range + MINION.radius + 0.6) continue;
        if (l > 1.5 && dot3(d, look) / l < 0.45) continue;
        out.push(m);
        break;
      }
    }
    return out;
  }

  records(): MinionRec[] {
    return [...this.list.values()].map((m) => ({ id: m.id, pos: m.p, hp: m.hp }));
  }

  clear() {
    this.list.clear();
  }
}
