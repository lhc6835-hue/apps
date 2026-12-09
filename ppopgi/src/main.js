// 뽑기천국: 앱 흐름 (타이틀 → 참가자 → 카테고리 → 방식 → 플레이 → 결과)
import { Screen } from "./engine/screen.js";
import { loadFonts } from "./engine/text.js";
import { sfx } from "./engine/audio.js";
import { makePeople } from "./engine/people.js";
import { CATEGORIES, groupResult, slotLabel, teamName, TEAM_COLORS } from "./engine/session.js";
import { Runner } from "./engine/runner.js";
import { TitleScene } from "./scenes/title.js";
import { GAMES } from "./games/index.js";
import { iconURL, CAT_ICONS } from "./ui/icons.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem("ppg." + k);
      return v === null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem("ppg." + k, JSON.stringify(v));
    } catch (e) {}
  },
};

const SAMPLE = ["민수", "지영", "철수", "영희", "수빈", "도윤", "하린", "서준", "예린", "태양"];
const ITEM_PRESETS = {
  "점심 메뉴": ["김치찌개", "돈까스", "짜장면", "초밥", "햄버거", "쌀국수", "제육볶음", "마라탕"],
  "벌칙 내용": ["커피 쏘기", "노래 한 곡", "애교 3종", "엉덩이로 이름 쓰기", "설거지 당번", "칭찬 10개 하기", "다음 모임 장소 예약", "개인기 하나"],
  "간식": ["떡볶이", "치킨", "피자", "붕어빵", "아이스크림", "마카롱", "탕후루", "과자 파티"],
  "1~6": ["1", "2", "3", "4", "5", "6"],
};

class App {
  constructor() {
    this.screen = new Screen($("#view"));
    this.title = new TitleScene(this.screen);
    this.runner = null;
    this.names = store.get("names", SAMPLE.slice(0, 6));
    this.items = store.get("items", ITEM_PRESETS["점심 메뉴"]);
    this.cat = store.get("cat", "win");
    this.opts = store.get("opts", { K: 1, teams: 2, cols: 0 });
    this.filter = "rec";
    this.speed = 1;
    this.auto = store.get("auto", false);
    this.history = [];
    this.cur = "title";
    this.bind();
    this.renderSetup();
    let last = performance.now();
    const loop = (now) => {
      const rdt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.screen.tick(rdt);
      if (this.runner) {
        this.runner.update(rdt);
        this.runner.draw();
      } else {
        this.title.update(rdt);
        this.title.draw();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ---------- 화면 전환
  go(id, push = true) {
    if (push && this.cur && this.cur !== id) this.history.push(this.cur);
    this.cur = id;
    $$(".scr").forEach((s) => s.classList.toggle("active", s.id === "scr-" + id));
    if (id === "cats") this.renderCats();
    if (id === "games") this.renderGames();
  }
  back() {
    sfx.play("back", { vol: 0.5 });
    const prev = this.history.pop() ?? "title";
    this.go(prev, false);
  }

  bind() {
    document.addEventListener("pointerdown", () => sfx.unlock(), { capture: true });
    document.addEventListener("keydown", () => sfx.unlock(), { capture: true });
    $("#btn-start").onclick = () => {
      sfx.unlock();
      sfx.play("select", { vol: 0.6 });
      this.go("setup");
    };
    $$("[data-back]").forEach((b) => (b.onclick = () => this.back()));
    const ta = $("#names");
    ta.value = this.names.join("\n");
    ta.oninput = () => {
      this.names = parseNames(ta.value);
      store.set("names", this.names);
      this.renderSetup(false);
    };
    $("#btn-num").onclick = () => {
      const n = clampInt($("#num-n").value, 2, 40);
      ta.value = Array.from({ length: n }, (_, i) => `${i + 1}번`).join("\n");
      ta.oninput();
      sfx.play("move", { vol: 0.5 });
    };
    $("#btn-sample").onclick = () => {
      ta.value = SAMPLE.join("\n");
      ta.oninput();
      sfx.play("move", { vol: 0.5 });
    };
    $("#btn-dedupe").onclick = () => {
      ta.value = dedupe(parseNames(ta.value)).join("\n");
      ta.oninput();
      sfx.play("move", { vol: 0.5 });
    };
    $("#btn-clear").onclick = () => {
      ta.value = "";
      ta.oninput();
      ta.focus();
      sfx.play("back", { vol: 0.5 });
    };
    $("#btn-setup-next").onclick = () => {
      const n = dedupe(this.names).length;
      if (n < 2) return this.toast("2명 이상 적어주세요!");
      if (n > 40) return this.toast("40명까지만 할 수 있어요");
      this.names = dedupe(this.names);
      ta.value = this.names.join("\n");
      store.set("names", this.names);
      sfx.play("select", { vol: 0.6 });
      this.go("cats");
    };
    $$("[data-filter]").forEach(
      (b) =>
        (b.onclick = () => {
          this.filter = b.dataset.filter;
          $$("[data-filter]").forEach((x) => x.classList.toggle("active", x === b));
          sfx.play("move", { vol: 0.4 });
          this.renderGameGrid();
        }),
    );
    $("#btn-random-game").onclick = () => {
      const list = this.gameList().filter((g) => this.gameOk(g));
      const g = list[Math.floor(Math.random() * list.length)];
      if (g) this.play(g);
    };
    $("#btn-quit").onclick = () => this.quit();
    $("#btn-speed").onclick = () => {
      this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
      if (this.runner) this.runner.speed = this.speed;
      $("#btn-speed").textContent = `▶ ${this.speed}배`;
      sfx.play("move", { vol: 0.4 });
    };
    $("#btn-auto").onclick = () => {
      this.auto = !this.auto;
      store.set("auto", this.auto);
      this.syncAuto();
      if (this.auto && this.runner?.prompting) this.runner.prompting.auto = 0.6;
      sfx.play("move", { vol: 0.4 });
    };
    this.syncAuto();
    $("#btn-sound").onclick = () => {
      sfx.setMuted(!sfx.muted);
      $("#btn-sound").textContent = sfx.muted ? "×" : "♪";
    };
    $("#btn-sound").textContent = sfx.muted ? "×" : "♪";
    $("#btn-res-detail").onclick = () => this.openResult();
    $("#btn-res-again").onclick = () => this.play(this.game);
    $("#btn-res-other").onclick = () => {
      this.quit(true);
      this.go("games", false);
    };
    $("#btn-res-home").onclick = () => {
      this.quit(true);
      this.history = [];
      this.go("title", false);
    };
    $("#btn-modal-close").onclick = $("#btn-modal-ok").onclick = () => $("#modal").classList.add("hidden");
    $("#btn-credits").onclick = () => this.openCredits();
    $(".title-sub").textContent = `${GAMES.length}가지 뽑기 방식으로 운명을 결정하세요`;
    $("#btn-copy").onclick = () => {
      navigator.clipboard?.writeText(this.resultText).then(
        () => this.toast("결과를 복사했어요"),
        () => this.toast("복사하지 못했어요"),
      );
    };
    // 캔버스를 눌러도 버튼 대기 통과
    $("#view").addEventListener("pointerdown", (e) => {
      if (!this.runner) return;
      const [x, y] = this.screen.toLogical(e.clientX, e.clientY);
      if (this.runner.game.onPointer?.(x, y)) return;
      if (this.runner.prompting && !this.runner.game.noTapPrompt) this.runner.prompting.done();
    });
    $("#stage").addEventListener("pointerdown", (e) => {
      if (e.target === $("#stage") && this.runner?.prompting && !this.runner.game.noTapPrompt) this.runner.prompting.done();
    });
    addEventListener("keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && this.runner?.prompting && document.activeElement?.tagName !== "TEXTAREA") {
        e.preventDefault();
        this.runner.prompting.done();
      }
      if (e.key === "Escape" && !$("#modal").classList.contains("hidden")) $("#modal").classList.add("hidden");
    });
  }

  syncAuto() {
    $("#btn-auto").textContent = this.auto ? "자동 켬" : "자동 끔";
    $("#btn-auto").classList.toggle("gold", this.auto);
  }

  toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(this._toast);
    this._toast = setTimeout(() => t.classList.add("hidden"), 1800);
  }

  // ---------- 참가자
  renderSetup() {
    const list = this.names, seen = new Set();
    $("#name-count").textContent = `${dedupe(list).length}명`;
    const chips = $("#chips");
    chips.innerHTML = "";
    const people = makePeople(dedupe(list));
    for (const n of list) {
      const d = document.createElement("span");
      d.className = "chip" + (seen.has(n) ? " dup" : "");
      const pp = people.find((x) => x.name === n);
      if (pp) d.style.setProperty("--c", pp.color);
      d.textContent = n;
      seen.add(n);
      chips.appendChild(d);
    }
  }

  // ---------- 카테고리
  renderCats() {
    const grid = $("#cat-grid");
    grid.innerHTML = "";
    $("#cats-count").textContent = `참가자 ${this.names.length}명`;
    for (const c of Object.values(CATEGORIES)) {
      const b = document.createElement("button");
      b.className = `card cat ${c.tone === "bad" ? "bad" : c.tone === "good" ? "good" : "neutral"}`;
      b.innerHTML = `<img class="ic" src="${iconURL("cat-" + c.id, CAT_ICONS[c.id])}" alt=""><div><div class="nm">${c.title}</div><div class="ds">${c.desc}</div><div class="tags"><span class="tag">${countGames(c.id)}가지 방식</span></div></div>`;
      b.onclick = () => {
        this.cat = c.id;
        store.set("cat", c.id);
        sfx.play("select", { vol: 0.6 });
        this.go("games");
      };
      grid.appendChild(b);
    }
  }

  // ---------- 방식 선택
  get entries() {
    return CATEGORIES[this.cat].items ? dedupe(this.items) : dedupe(this.names);
  }
  gameList() {
    if (this.filter === "all") return GAMES.slice();
    // 그 카테고리를 앞쪽에 적어 둔 게임(전용에 가까운 것)이 먼저, 같으면 인기 우선
    const score = (g) => g.cats.indexOf(this.cat) * 2 - (g.hot ? 1 : 0);
    return GAMES.filter((g) => g.cats.includes(this.cat)).sort((a, b) => score(a) - score(b));
  }
  gameOk(g) {
    const n = this.entries.length;
    return n >= (g.min ?? 2) && n <= (g.max ?? 40);
  }
  renderGames() {
    const c = CATEGORIES[this.cat];
    $("#games-title").textContent = c.title;
    this.renderOpts();
    this.renderGameGrid();
  }
  renderOpts() {
    const c = CATEGORIES[this.cat], box = $("#cat-opts");
    box.innerHTML = "";
    const N = this.entries.length;
    const stepper = (label, key, min, max, fmt = (v) => v) => {
      const l = document.createElement("label");
      const v = clampInt(this.opts[key] ?? min, min, max);
      this.opts[key] = v;
      l.innerHTML = `${label} <span class="stepper"><button class="btn small">−</button><span class="v">${fmt(v)}</span><button class="btn small">+</button></span>`;
      const [m, , pl] = l.querySelectorAll(".stepper > *");
      const set = (d) => {
        this.opts[key] = clampInt(this.opts[key] + d, min, max);
        l.querySelector(".v").textContent = fmt(this.opts[key]);
        store.set("opts", this.opts);
        sfx.play("move", { vol: 0.4 });
      };
      m.onclick = () => set(-1);
      pl.onclick = () => set(1);
      box.appendChild(l);
    };
    if (c.items) {
      const wrap = document.createElement("div");
      wrap.className = "full";
      wrap.innerHTML = `<div class="hint">뽑을 항목 (한 줄에 하나)</div><textarea class="items" spellcheck="false"></textarea><div class="row wrap" style="margin-top:8px"></div>`;
      const ta = wrap.querySelector("textarea");
      ta.value = this.items.join("\n");
      ta.oninput = () => {
        this.items = parseNames(ta.value);
        store.set("items", this.items);
        $("#games-count").textContent = `항목 ${dedupe(this.items).length}개`;
        this.renderGameGrid();
      };
      const row = wrap.querySelector(".row");
      for (const k of Object.keys(ITEM_PRESETS)) {
        const b = document.createElement("button");
        b.className = "btn small";
        b.textContent = k;
        b.onclick = () => {
          ta.value = ITEM_PRESETS[k].join("\n");
          ta.oninput();
          sfx.play("move", { vol: 0.4 });
        };
        row.appendChild(b);
      }
      box.appendChild(wrap);
    }
    if (c.needK) stepper(c.kLabel, "K", 1, Math.max(1, N - 1), (v) => `${v}${c.items ? "개" : "명"}`);
    if (c.id === "team") stepper("팀 수", "teams", 2, Math.max(2, Math.min(8, Math.floor(N / 1))), (v) => `${v}팀`);
    if (c.id === "seat") stepper("한 줄 자리 수", "cols", 0, 8, (v) => (v === 0 ? "자동" : `${v}칸`));
    if (c.id === "pair") {
      const l = document.createElement("label");
      l.textContent = N % 2 ? "인원이 홀수라 마지막 조는 3명이 돼요" : "두 명씩 짝을 지어요";
      box.appendChild(l);
    }
    if (c.id === "order") {
      const l = document.createElement("label");
      l.textContent = "1등부터 꼴찌까지 순서를 모두 정해요";
      box.appendChild(l);
    }
    $("#games-count").textContent = c.items ? `항목 ${N}개` : `참가자 ${N}명`;
    box.classList.toggle("hidden", !box.children.length);
  }
  renderGameGrid() {
    const grid = $("#game-grid");
    grid.innerHTML = "";
    const list = this.gameList();
    for (const g of list) {
      const ok = this.gameOk(g);
      const b = document.createElement("button");
      b.className = "card" + (ok ? "" : " disabled");
      const rec = g.cats.includes(this.cat);
      b.innerHTML = `<img class="ic" src="${iconURL("game-" + g.id, g.icon)}" alt=""><div class="nm">${g.name}</div><div class="ds">${g.desc}</div><div class="tags">${rec && this.filter === "all" ? '<span class="tag hot">추천</span>' : ""}${g.hot ? '<span class="tag hot">인기</span>' : ""}<span class="tag">${ok ? kindLabel(g.kind) : `${g.min ?? 2}~${g.max ?? 40}명`}</span></div>`;
      b.onclick = () => ok && this.play(g);
      grid.appendChild(b);
    }
  }

  // ---------- 플레이
  play(g) {
    sfx.unlock();
    sfx.play("select2", { vol: 0.6 });
    if (this.runner) this.quit(true);
    this.game = g;
    const people = makePeople(this.entries);
    const c = CATEGORIES[this.cat];
    const opts = { ...this.opts, K: c.needK ? clampInt(this.opts.K, 1, people.length - 1) : 1, teams: clampInt(this.opts.teams, 2, people.length) };
    $("#result-bar").classList.add("hidden");
    $("#modal").classList.add("hidden");
    $("#ticker").innerHTML = "";
    $("#hud-status").textContent = "";
    $("#hud-title").textContent = `${c.title} · ${g.name}`;
    this.go("play", this.cur !== "play");
    this.runner = new Runner(this, g, { people, cat: this.cat, opts });
    this.runner.speed = this.speed;
  }
  quit(silent) {
    if (this.runner) this.runner.abort();
    this.runner = null;
    this.hidePrompt();
    $("#result-bar").classList.add("hidden");
    $("#modal").classList.add("hidden");
    if (!silent) this.back();
  }
  showPrompt(label, cb) {
    const b = $("#btn-prompt");
    b.textContent = label;
    b.classList.remove("hidden");
    b.onclick = (e) => {
      e.stopPropagation();
      cb();
    };
  }
  hidePrompt() {
    $("#btn-prompt").classList.add("hidden");
  }
  setStatus(s) {
    $("#hud-status").textContent = s;
  }
  updateTicker(r) {
    const s = r.session, box = $("#ticker");
    const last = s.log[s.log.length - 1];
    if (!last) return;
    const p = s.people[last.id], lab = r.labelFor(last.pos), tone = r.toneFor(last.pos);
    if (!s.full && !s.isResult(last.pos) && s.N > 12) return; // 많은 인원 탈락은 생략
    const d = document.createElement("span");
    d.className = "chip" + (tone === "bad" ? " bad" : tone === "out" || tone === "safe" ? " out" : "");
    d.style.setProperty("--c", p.color);
    d.innerHTML = `<b>${esc(lab)}</b>${esc(p.name)}`;
    box.appendChild(d);
    while (box.children.length > 14) box.removeChild(box.firstChild);
  }
  showResult(r) {
    this.hidePrompt();
    this.resultText = summarize(r);
    setTimeout(() => {
      if (this.runner !== r) return;
      $("#result-bar").classList.remove("hidden");
      $("#ticker").innerHTML = "";
    }, 1800);
  }
  openCredits() {
    sfx.play("select", { vol: 0.5 });
    $("#modal-title").textContent = "만든 사람들 · 출처";
    $("#btn-copy").classList.add("hidden");
    $("#modal-body").innerHTML = `<div class="credits">
      <p><b>게임·캐릭터·이펙트·배경</b><br>뽑기천국을 위해 새로 그린 픽셀 아트예요. 이펙트는 pixelfx 엔진 위에서 직접 만들었어요.</p>
      <p><b>효과음</b><br>Juhani Junkala — The Essential Retro Video Game Sound Effects Collection (CC0, OpenGameArt)<br>
      환호성: Gregor Quendel — Free Crowd Cheering Sounds (CC BY 4.0, 잘라서 사용)</p>
      <p><b>글꼴</b><br>갈무리 Galmuri — quiple (SIL Open Font License 1.1)</p>
      <p><b>엔진</b><br>pixelfx core — Patch, Hugo Duprez (MIT)</p>
    </div>`;
    $("#modal").classList.remove("hidden");
  }
  openResult() {
    $("#btn-copy").classList.remove("hidden");
    const r = this.runner;
    if (!r) return;
    sfx.play("select", { vol: 0.5 });
    const s = r.session, c = s.cat, body = $("#modal-body");
    $("#modal-title").textContent = `${c.title} 결과`;
    const res = s.result();
    let html = "";
    const li = (rk, p) => `<li><span class="rk">${esc(rk)}</span><span class="sw" style="background:${p.color}"></span>${esc(p.name)}</li>`;
    if (!s.full) {
      html += `<div class="big-result ${c.id === "penalty" ? "bad" : ""}">${res.chosen.map((p) => esc(p.name)).join(", ")}</div>`;
      html += `<ul class="res-list">${res.ranking.map((p, i) => (p ? li(r.labelFor(i), p) : "")).join("")}</ul>`;
    } else if (c.id === "order") {
      html += `<ul class="res-list">${res.ranking.map((p, i) => li(`${i + 1}등`, p)).join("")}</ul>`;
    } else if (c.id === "seat") {
      const N = res.ranking.length, cols = s.opts.cols || Math.max(2, Math.min(8, Math.ceil(Math.sqrt(N * 1.8))));
      html += `<div class="seat-front">앞 (교탁)</div><div class="seat-grid" style="grid-template-columns:repeat(${cols},1fr)">${res.ranking.map((p, i) => `<div><small>${i + 1}번</small>${esc(p.name)}</div>`).join("")}</div>`;
    } else if (c.id === "team") {
      groupResult(s).forEach((tm, i) => {
        html += `<div class="res-group"><h3 style="color:${TEAM_COLORS[i % TEAM_COLORS.length]}">${teamName(i)} (${tm.length}명)</h3><ul class="res-list">${tm.map((p) => li("", p)).join("")}</ul></div>`;
      });
    } else if (c.id === "pair") {
      groupResult(s).forEach((pr, i) => {
        html += `<div class="res-group"><h3>${i + 1}조</h3><ul class="res-list">${pr.map((p) => li("", p)).join("")}</ul></div>`;
      });
    }
    body.innerHTML = html;
    $("#modal").classList.remove("hidden");
  }
}

function summarize(r) {
  const s = r.session, c = s.cat, res = s.result();
  let out = `[뽑기천국] ${c.title} · ${r.gameDef.name}\n`;
  if (!s.full) out += `${c.id === "penalty" ? "벌칙" : c.id === "item" ? "선택" : "당첨"}: ${res.chosen.map((p) => p.name).join(", ")}\n`;
  else if (c.id === "order") out += res.ranking.map((p, i) => `${i + 1}. ${p.name}`).join("\n");
  else if (c.id === "seat") out += res.ranking.map((p, i) => `${i + 1}번 자리: ${p.name}`).join("\n");
  else if (c.id === "team") out += groupResult(s).map((t, i) => `${teamName(i)}: ${t.map((p) => p.name).join(", ")}`).join("\n");
  else if (c.id === "pair") out += groupResult(s).map((t, i) => `${i + 1}조: ${t.map((p) => p.name).join(" ♥ ")}`).join("\n");
  return out;
}

function parseNames(s) {
  return s
    .split(/[\n,]+/)
    .map((x) => x.trim().slice(0, 16))
    .filter(Boolean);
}
function dedupe(list) {
  const seen = new Map(), out = [];
  for (const n of list) {
    if (!seen.has(n)) {
      seen.set(n, 1);
      out.push(n);
    } else {
      const k = seen.get(n) + 1;
      seen.set(n, k);
      out.push(`${n}${k}`);
    }
  }
  return out;
}
const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v || a)));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const kindLabel = (k) => ({ single: "한 명씩", sequence: "순위 경쟁", elim: "서바이벌", hidden: "숨은 결과" })[k] ?? "";
const countGames = (cat) => GAMES.filter((g) => g.cats.includes(cat)).length;

(async () => {
  try {
    await loadFonts();
  } catch (e) {
    console.warn("font", e);
  }
  window.app = new App();
})();
