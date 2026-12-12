"""학습 파이프라인 공통 코드. 무거운 라이브러리를 import하지 않아서 어디서든 테스트할 수 있다."""
from __future__ import annotations

import json
import random
import re
import subprocess
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
ENGINE = WEB / "engine.js"


def load_prompt() -> dict:
    return json.loads((WEB / "prompt.json").read_text("utf-8"))


def scorer_window() -> int:
    m = re.search(r"SCORER_WINDOW\s*=\s*(\d+)", ENGINE.read_text("utf-8"))
    return int(m.group(1))


# ---------- 프롬프트: web/engine.js의 buildMessages와 글자 하나까지 같아야 한다 ----------

def build_messages(P: dict, s: dict, text: str) -> list[dict]:
    keep = ", ".join(k for k in s.get("keep", []) if k) or "없음"
    if s["tone"] == "custom":
        tone = s.get("customTone") or P["maps"]["tone"]["keep"]
    else:
        tone = P["maps"]["tone"][s["tone"]]
    fields = {
        "lang": P["maps"]["lang"][s["lang"]],
        "tone": tone,
        "persona": P["maps"]["persona"][s["persona"]],
        "purpose": P["maps"]["purpose"][s["purpose"]],
        "strength": P["maps"]["strength"][s["strength"]],
        "length": P["maps"]["length"][s["length"]],
        "keep": keep,
    }
    user = P["user"]
    for k, v in fields.items():
        user = user.replace("{" + k + "}", v)
    user = user.replace("{text}", text)
    return [{"role": "system", "content": P["system"]}, {"role": "user", "content": user}]


# ---------- 사람 글 출처 ----------
# 모두 ChatGPT 이전에 사람이 쓴 글이 대부분인 공개 데이터셋. 하나가 없어지거나 바뀌어도 나머지로 진행한다.
# tone/persona/purpose는 그 출처 글의 성격이다. 모델은 "이런 설정이면 이런 사람 글이 나온다"를 배운다.

SOURCES = [
    dict(name="hc3_en", lang="en", hub_file=("Hello-SimpleAI/HC3", "all.jsonl"), field="human_answers",
         tone="casual", persona="native", purpose="etc"),
    dict(name="ivypanda", lang="en", dataset=("qwedsacf/ivypanda-essays", None, "train"), field="TEXT",
         tone="academic", persona="student", purpose="report"),
    dict(name="writingprompts", lang="en", dataset=("euclaise/writingprompts", None, "train"), field="story",
         tone="casual", persona="native", purpose="story"),
    dict(name="cnn", lang="en", dataset=("abisee/cnn_dailymail", "3.0.0", "train"), field="article",
         tone="news", persona="expert", purpose="etc"),
    dict(name="ko_petitions", lang="ko", dataset=("heegyu/korean-petitions", None, "train"), field="content",
         tone="casual", persona="native", purpose="etc"),
    dict(name="ko_news", lang="ko", dataset=("daekeun-ml/naver-news-summarization-ko", None, "train"), field="document",
         tone="news", persona="expert", purpose="etc"),
    dict(name="ko_wiki", lang="ko", dataset=("wikimedia/wikipedia", "20231101.ko", "train"), field="text",
         tone="academic", persona="expert", purpose="paper"),
]


def detect_lang(text: str) -> str:
    ko = len(re.findall(r"[가-힣]", text))
    en = len(re.findall(r"[A-Za-z]", text))
    return "ko" if ko > 0 and ko >= en * 0.3 else "en"


def clean_text(t: str) -> str:
    t = t.replace("\r", "")
    t = re.sub(r"https?://\S+", "", t)
    t = re.sub(r"[ \t ]+", " ", t)
    t = re.sub(r" *\n *", "\n", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    # writingprompts, cnn 특유의 잔재
    t = t.replace("<newline>", "\n").replace("(CNN) --", "").replace("-LRB-", "(").replace("-RRB-", ")")
    return t.strip()


def _size(t: str, lang: str) -> int:
    return len(re.sub(r"\s", "", t)) if lang == "ko" else len(t.split())


LIMITS = {"ko": (180, 750), "en": (50, 190)}  # 한국어는 공백 뺀 글자 수, 영어는 단어 수


def passages(text: str, lang: str, rng: random.Random) -> list[str]:
    """글 하나를 학습에 알맞은 길이의 조각들로 자른다. 문단 경계를 최대한 지킨다."""
    lo, hi = LIMITS[lang]
    target = rng.randint(lo, hi)
    out, cur = [], []
    for para in [p.strip() for p in text.split("\n") if p.strip()]:
        cur.append(para)
        size = _size("\n".join(cur), lang)
        if size >= target:
            joined = "\n\n".join(cur)
            if size <= hi * 1.25:
                out.append(joined)
            cur = []
            target = rng.randint(lo, hi)
    if cur and lo <= _size("\n\n".join(cur), lang) <= hi:
        out.append("\n\n".join(cur))
    return [p for p in out if looks_like_prose(p, lang)]


def looks_like_prose(t: str, lang: str) -> bool:
    if detect_lang(t) != lang:
        return False
    lines = t.split("\n")
    if sum(1 for l in lines if re.match(r"^\s*([-*•·]|\d+[.)])\s", l)) > len(lines) / 3:
        return False  # 목록 위주
    digits = len(re.findall(r"\d", t))
    if digits > len(t) * 0.08:
        return False  # 표·숫자 나열
    if lang == "ko" and len(re.findall(r"[.?!다요]", t)) < 2:
        return False
    return True


# ---------- AI 말투로 바꾸는 프롬프트 (학습 데이터 생성용) ----------

AIIFY = {
    "en": {
        "heavy": [
            "Rewrite the passage below the way a polished AI assistant writes: formal and balanced, smooth transitions such as 'Furthermore', 'Moreover' and 'Additionally', evenly sized sentences, generic framing, and a short wrap-up sentence at the end. Keep every fact, name and number. Output only the rewritten passage.",
            "You are ChatGPT. A user asked you to 'improve and professionalize' the passage below. Rewrite it in your usual helpful, articulate style. Keep all facts, names and numbers. Output only the rewritten passage, no preface.",
            "Write an informative paragraph that covers exactly the same content as the passage below, in the typical style of an AI-generated article: clear topic sentence, comprehensive and neutral tone, words like 'crucial', 'various', 'significant', and a concluding sentence. Keep all facts and numbers. Output only the paragraph.",
        ],
        "light": [
            "Lightly polish the passage below the way an AI writing assistant would: make wording more formal and sentences more uniform, add one or two connective phrases, fix anything informal. Keep the structure, facts and roughly the same length. Output only the passage.",
        ],
    },
    "ko": {
        "heavy": [
            "아래 글을 AI 어시스턴트가 쓰는 전형적인 문체로 다시 써 줘. 격식 있고 균형 잡힌 '~습니다' 체, '또한', '더불어', '이를 통해' 같은 연결어, 비슷한 길이의 문장, 일반론적인 도입과 마지막 정리 문장을 넣어. 사실, 이름, 숫자는 모두 그대로 둬. 다시 쓴 글만 출력해.",
            "너는 ChatGPT야. 사용자가 아래 글을 '더 전문적이고 깔끔하게 다듬어 달라'고 했어. 평소 네 문체대로 다시 써. 사실, 이름, 숫자는 모두 지켜. 설명 없이 결과 글만 출력해.",
            "아래 글과 똑같은 내용을 다루는 정보성 글을, AI가 생성한 보고서 문체로 써 줘. 명확한 주제문, 중립적이고 포괄적인 어조, '다양한', '중요한 역할', '효과적으로' 같은 표현, 마무리 요약 문장을 넣어. 사실과 숫자는 그대로. 결과 글만 출력해.",
        ],
        "light": [
            "아래 글을 AI 글쓰기 도우미가 다듬듯이 가볍게 손봐 줘. 표현을 조금 더 격식 있게, 문장 길이를 고르게, 연결어를 한두 개 넣어. 구조와 사실, 길이는 거의 그대로 둬. 결과 글만 출력해.",
        ],
    },
}


def aiify_messages(text: str, lang: str, level: str, rng: random.Random) -> list[dict]:
    inst = rng.choice(AIIFY[lang][level])
    return [{"role": "user", "content": f"{inst}\n\n<<<\n{text}\n>>>"}]


def clean_generation(t: str) -> str:
    t = re.sub(r"<think>[\s\S]*?</think>", "", t)
    t = t.strip().strip("<>").strip()
    t = re.sub(r"^(here('|’)s|here is|sure[,!]|다음은|아래는)[^\n]*\n+", "", t, flags=re.I)
    t = re.sub(r"^```[a-z]*\n?|\n?```$", "", t)
    return t.strip()


def numbers_of(t: str) -> list[str]:
    return [n.rstrip(",.") for n in re.findall(r"\d[\d,.]*", t)]


def pair_ok(human: str, ai: str, lang: str) -> bool:
    if not ai or detect_lang(ai) != lang:
        return False
    r = len(ai) / max(len(human), 1)
    if not 0.55 <= r <= 1.8:
        return False
    hn, an = numbers_of(human), numbers_of(ai)
    return all(n in an for n in hn)


# ---------- 학습 예제의 설정값 ----------

def label_settings(human: str, ai: str, meta: dict, rng: random.Random) -> dict:
    sim = SequenceMatcher(None, ai, human, autojunk=False).ratio()
    strength = "light" if sim > 0.6 else "medium" if sim > 0.35 else "strong"
    r = len(human) / max(len(ai), 1)
    length = "short" if r < 0.88 else "long" if r > 1.13 else "same"
    keep: list[str] = []
    if rng.random() < 0.4:
        cands = set(numbers_of(human)) | set(re.findall(r"\b[A-Z][a-zA-Z]{2,}\b", human)) | set(re.findall(r"[가-힣]{3,}", human))
        cands = [c for c in cands if c in ai]
        keep = rng.sample(sorted(cands), k=min(len(cands), rng.randint(1, 2))) if cands else []
    tone = meta["tone"] if rng.random() > 0.25 else "keep"
    return dict(lang=meta["lang"], tone=tone, persona=meta["persona"], purpose=meta["purpose"],
                strength=strength, length=length, keep=keep)


# ---------- engine.js 호출 (문장 분리·간이 지표를 브라우저와 똑같이) ----------

def engine_features(texts: list[str]) -> list[dict]:
    inp = "\n".join(json.dumps({"text": t}, ensure_ascii=False) for t in texts) + "\n"
    out = subprocess.run(["node", str(ENGINE), "features"], input=inp, capture_output=True, text=True, check=True)
    return [json.loads(l) for l in out.stdout.splitlines() if l.strip()]


def read_jsonl(path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def write_jsonl(path, rows) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
