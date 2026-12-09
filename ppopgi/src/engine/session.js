// 판정: 모든 뽑기 방식은 결국 "순위표"를 채운다. 위에서부터(good), 아래에서부터(out),
// 또는 특정 순위에 바로(place). 카테고리는 그 순위표의 어느 부분이 결과인지만 정한다.
//  당첨 K명 = 위 K칸, 벌칙 K명 = 아래 K칸, 순서·자리·팀·짝 = 전체.

export const CATEGORIES = {
  win: { id: "win", name: "당첨", title: "당첨자 뽑기", desc: "행운의 주인공을 뽑아요", tone: "good", needK: true, kLabel: "당첨 인원" },
  penalty: { id: "penalty", name: "벌칙", title: "벌칙자 뽑기", desc: "오늘의 희생양은 누구?", tone: "bad", needK: true, kLabel: "벌칙 인원" },
  order: { id: "order", name: "순서", title: "순서 정하기", desc: "1등부터 꼴찌까지 전부", tone: "neutral", full: true },
  seat: { id: "seat", name: "자리", title: "자리 배치", desc: "누가 어디 앉을까?", tone: "neutral", full: true },
  team: { id: "team", name: "팀", title: "팀 나누기", desc: "공평하게 팀을 섞어요", tone: "neutral", full: true },
  pair: { id: "pair", name: "짝꿍", title: "짝 정하기", desc: "두 명씩 짝을 지어요", tone: "neutral", full: true },
  item: { id: "item", name: "아무거나", title: "항목 뽑기", desc: "메뉴·벌칙 내용·선물 등", tone: "good", needK: true, kLabel: "뽑을 개수", items: true },
};

export class Session {
  constructor(people, cat, opts = {}) {
    this.people = people;
    this.N = people.length;
    this.cat = CATEGORIES[cat] ?? CATEGORIES.win;
    this.K = Math.max(1, Math.min(this.N - 1, opts.K ?? 1));
    this.opts = opts;
    this.rank = new Array(this.N).fill(null); // 위치 → id
    this.pos = new Map(); // id → 위치
    this.log = []; // [{id, how, pos}]
    this.listeners = [];
  }
  get full() {
    return !!this.cat.full;
  }
  /** 결과를 찾는 쪽: 당첨/아무거나는 위, 벌칙은 아래. */
  get seeksTop() {
    return this.cat.id !== "penalty";
  }
  ranked(id) {
    return this.pos.has(id);
  }
  get remaining() {
    return this.people.filter((p) => !this.pos.has(p.id));
  }
  empties() {
    const e = [];
    for (let i = 0; i < this.N; i++) if (this.rank[i] === null) e.push(i);
    return e;
  }
  _set(id, i, how) {
    if (this.pos.has(id) || i < 0 || i >= this.N || this.rank[i] !== null) return -1;
    this.rank[i] = id;
    this.pos.set(id, i);
    this.log.push({ id, how, pos: i });
    for (const f of this.listeners) f(id, how, i);
    return i;
  }
  /** 위에서부터 다음 칸 (1등, 2등…) */
  good(id) {
    const e = this.empties();
    return e.length ? this._set(id, e[0], "good") : -1;
  }
  /** 아래에서부터 (꼴찌, 꼴찌-1…) */
  out(id) {
    const e = this.empties();
    return e.length ? this._set(id, e[e.length - 1], "out") : -1;
  }
  place(id, i) {
    return this._set(id, i, "place");
  }
  /** 이 카테고리가 찾는 쪽으로 (당첨이면 위, 벌칙이면 아래) */
  chosen(id) {
    return this.seeksTop ? this.good(id) : this.out(id);
  }
  /** 찾는 쪽이 아님 (당첨 모드의 꽝, 벌칙 모드의 세이프) */
  passed(id) {
    return this.seeksTop ? this.out(id) : this.good(id);
  }
  /** 이번에 정해진 사람이 결과에 들어가는지 (연출 강도 결정용) */
  isResult(i) {
    if (this.full) return true;
    return this.cat.id === "penalty" ? i >= this.N - this.K : i < this.K;
  }
  get decided() {
    const e = this.empties();
    if (this.full) return e.length <= 1;
    if (!e.length) return true;
    const cut = this.cat.id === "penalty" ? this.N - this.K : this.K;
    return e.every((i) => i < cut) || e.every((i) => i >= cut);
  }
  /** 아직 몇 명이 더 "결과 쪽"으로 정해져야 하는지 */
  get need() {
    const cut = this.cat.id === "penalty" ? this.N - this.K : this.K;
    if (this.full) return Math.max(0, this.empties().length - 1);
    return this.cat.id === "penalty" ? this.rank.slice(cut).filter((v) => v === null).length : this.rank.slice(0, cut).filter((v) => v === null).length;
  }
  /** 마무리: 남은 빈칸 채우기 (정해진 쪽 순서대로) */
  settle() {
    const rem = this.remaining;
    if (!rem.length) return;
    const e = this.empties();
    rem.forEach((p, k) => this._set(p.id, e[k], "rest"));
  }
  /** 결과 사람 목록 */
  result() {
    const byId = (id) => this.people[id];
    const ranking = this.rank.map((id) => (id === null ? null : byId(id)));
    if (this.full) return { ranking };
    if (this.cat.id === "penalty") return { chosen: ranking.slice(this.N - this.K).filter(Boolean).reverse(), ranking };
    return { chosen: ranking.slice(0, this.K).filter(Boolean), ranking };
  }
}

/**
 * 숨은 칸 방식(사다리·보물상자·카드)에 쓸 결과 칸들. 카테고리에 맞게 만든다.
 * 각 칸: { label, kind: "win"|"lose"|"blank"|"safe"|"rank", rank }
 */
export function slotsFor(session) {
  const N = session.N, K = session.K, c = session.cat.id;
  if (c === "penalty") return Array.from({ length: N }, (_, i) => (i < K ? { label: "벌칙", kind: "lose" } : { label: "통과", kind: "safe" }));
  if (session.full) return Array.from({ length: N }, (_, i) => ({ label: slotLabel(session, i), kind: "rank", rank: i }));
  return Array.from({ length: N }, (_, i) => (i < K ? { label: c === "item" ? "선택" : "당첨", kind: "win" } : { label: "꽝", kind: "blank" }));
}

/** 순위 → 카테고리별 표시 (1등 / 3번 자리 / A팀 / 2조) */
export function slotLabel(session, i) {
  const c = session.cat.id, o = session.opts;
  if (c === "seat") return `${i + 1}번`;
  if (c === "team") return teamName(i % (o.teams ?? 2));
  if (c === "pair") return `${Math.floor(i / 2) + 1}조`;
  return `${i + 1}등`;
}

export const TEAM_NAMES = ["A팀", "B팀", "C팀", "D팀", "E팀", "F팀", "G팀", "H팀"];
export const TEAM_COLORS = ["#ff5a5a", "#3f8cff", "#3ccf6e", "#ffc93c", "#b45cff", "#ff8a2a", "#2ad4d0", "#ff6fb5"];
export const teamName = (t) => TEAM_NAMES[t] ?? `${t + 1}팀`;

/** 숨은 칸을 판정에 반영 */
export function applySlot(session, id, slot) {
  switch (slot.kind) {
    case "rank":
      return session.place(id, slot.rank);
    case "win":
      return session.good(id);
    case "lose":
      return session.out(id);
    case "safe":
      return session.good(id);
    default:
      return session.out(id);
  }
}

/** 자리/팀/짝 결과 묶기 */
export function groupResult(session) {
  const { ranking } = session.result();
  const o = session.opts, c = session.cat.id;
  if (c === "team") {
    const T = o.teams ?? 2, teams = Array.from({ length: T }, () => []);
    ranking.forEach((p, i) => p && teams[i % T].push(p));
    return teams;
  }
  if (c === "pair") {
    const pairs = [];
    for (let i = 0; i < ranking.length; i += 2) pairs.push(ranking.slice(i, i + 2).filter(Boolean));
    if (pairs.length > 1 && pairs[pairs.length - 1].length === 1) pairs[pairs.length - 2].push(...pairs.pop());
    return pairs;
  }
  return ranking;
}
