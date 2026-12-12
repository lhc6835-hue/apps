#!/usr/bin/env bash
# GPU 없이 돌릴 수 있는 검사 전부: 엔진 단위 테스트, JS/Python 프롬프트 일치, 학습 데이터 파이프라인(가짜 생성기)
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d)

node --test tests/engine.test.mjs

python3 - "$T" <<'PY'
import json, subprocess, sys, random
sys.path.insert(0, "train")
from common import build_messages, load_prompt, engine_features, scorer_window
P = load_prompt()
rng = random.Random(1)
rows = []
for i in range(40):
    s = dict(lang=rng.choice(["ko","en"]), tone=rng.choice(list(P["maps"]["tone"])+["custom"]), customTone=rng.choice(["","선배처럼 {lang}"]),
             persona=rng.choice(list(P["maps"]["persona"])), purpose=rng.choice(list(P["maps"]["purpose"])),
             strength=rng.choice(list(P["maps"]["strength"])), length=rng.choice(list(P["maps"]["length"])),
             keep=rng.sample(["GDP","3.2%","김철수",""], k=rng.randint(0,3)))
    rows.append({"settings": s, "text": f"본문 {i} {{text}} {{keep}}\n둘째 줄"})
inp = "".join(json.dumps(r, ensure_ascii=False)+"\n" for r in rows)
js = subprocess.run(["node","web/engine.js","messages","web/prompt.json"], input=inp, capture_output=True, text=True, check=True).stdout.splitlines()
for r, j in zip(rows, js):
    assert json.loads(j) == build_messages(P, r["settings"], r["text"]), r
assert len(js) == len(rows)
f = engine_features(["첫 문장이다. 둘째 문장입니다!", "One. Two? Three."])
assert [len(x["sentences"]) for x in f] == [2, 3], f
assert scorer_window() == 384
print("프롬프트 JS/Python 일치:", len(rows), "건 OK")
PY

mkdir -p "$T/mine"
cat > "$T/mine/a.txt" <<'TXT'
지난주에 처음으로 혼자 캠핑을 갔다. 짐을 너무 많이 챙겨서 차 트렁크가 안 닫혔는데, 결국 의자 하나를 빼고 출발했다. 도착하니 비가 왔다. 텐트 치는 데만 한 시간 반. 그래도 저녁에 비가 그치고 나서 끓여 먹은 라면은 진짜 맛있었다.

다음 날 아침엔 새소리에 깼다. 알람 없이 일어난 게 몇 달 만인지 모르겠다. 커피를 내리면서 생각해 보니, 회사 일 걱정을 한 번도 안 했더라. 그게 제일 좋았다. 돌아오는 길에 다음 달 일정을 벌써 잡았다. 이번엔 의자 두 개 다 가져갈 거다.
TXT
cat > "$T/mine/b.txt" <<'TXT'
I started running last spring, mostly because my doctor told me to. The first week was awful. I couldn't make it around the block without stopping, and my knees hated me for it. But somewhere around week five, something changed. I stopped dreading it.

Now I run four mornings a week. It's not about speed. Honestly, I'm still slow, and a guy in his seventies passes me most Saturdays. I just like the quiet before everyone else wakes up, and I like that it's the one hour of the day nobody can email me.
TXT
python3 train/01_collect.py --no-hub --local "$T/mine" --out "$T/passages.jsonl" --local-repeat 2
python3 train/02_make_pairs.py --backend mock --in "$T/passages.jsonl" --out "$T/pairs.jsonl"
python3 - "$T/pairs.jsonl" <<'PY'
import json, sys
rows = [json.loads(l) for l in open(sys.argv[1])]
assert rows, "쌍이 하나도 없음"
r = rows[0]
assert [m["role"] for m in r["messages"]] == ["system", "user", "assistant"]
assert r["messages"][2]["content"] == r["human"] and r["ai"] in r["messages"][1]["content"]
print("파이프라인 점검 OK:", len(rows), "쌍, 예시 설정", r["settings"])
PY
rm -rf "$T"
echo "모두 통과"
