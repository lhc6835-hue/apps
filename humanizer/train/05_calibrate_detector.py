"""5단계: 웹페이지에 들어 있는 자체 검사기를 실제 데이터로 보정한다.

python train/05_calibrate_detector.py --pairs data/pairs.jsonl --out web/detector.json

사람 글(쌍의 정답)과 AI 글(쌍의 입력 + HC3의 ChatGPT 답변)에서
브라우저와 똑같은 방법으로 특징을 뽑고, 로지스틱 회귀로 가중치를 맞춘다.
- 문장 분리와 간이 지표: web/engine.js를 node로 그대로 실행
- 토큰 NLL: 브라우저 검사 모델과 같은 Qwen3-0.6B, 같은 창 크기(SCORER_WINDOW)
만들어진 detector.json을 web/ 폴더에 두면 페이지가 자동으로 읽는다.
"""
import argparse
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import engine_features, read_jsonl, scorer_window  # noqa: E402

FULL = ["meanNLL", "tokSD", "sentSD", "sentLenCV", "tellDensity", "startRatio", "endTop", "dash"]
HEUR = ["sentLenCV", "tellDensity", "startRatio", "endTop", "dash"]


def hc3_chatgpt(n, rng):
    try:
        from huggingface_hub import hf_hub_download
        path = hf_hub_download("Hello-SimpleAI/HC3", "all.jsonl", repo_type="dataset")
        texts = []
        with open(path, encoding="utf-8") as f:
            for line in f:
                texts += [t for t in json.loads(line).get("chatgpt_answers", []) if t and len(t.split()) > 40]
        rng.shuffle(texts)
        return texts[:n]
    except Exception as e:
        print("HC3를 못 받아서 건너뜀:", e)
        return []


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pairs", default="data/pairs.jsonl")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "web" / "detector.json"))
    ap.add_argument("--scorer", default="Qwen/Qwen3-0.6B", help="브라우저 검사 모델(onnx-community/Qwen3-0.6B-ONNX)의 원본")
    ap.add_argument("--per-class", type=int, default=600)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    rng = random.Random(a.seed)

    import numpy as np
    import torch
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    from sklearn.model_selection import train_test_split
    from transformers import AutoModelForCausalLM, AutoTokenizer

    pairs = read_jsonl(a.pairs)
    rng.shuffle(pairs)
    human = [p["human"] for p in pairs[: a.per_class]]
    ai = [p["ai"] for p in pairs[a.per_class: a.per_class * 2]] + hc3_chatgpt(a.per_class // 3, rng)
    texts, y = human + ai, [0] * len(human) + [1] * len(ai)
    print(f"사람 {len(human)}개, AI {len(ai)}개")

    eng = engine_features(texts)
    tok = AutoTokenizer.from_pretrained(a.scorer)
    model = AutoModelForCausalLM.from_pretrained(a.scorer, torch_dtype=torch.float16).cuda().eval()
    W = scorer_window()

    @torch.no_grad()
    def sentence_nll(sentences):
        # app.js의 sentenceNLL과 같은 계산
        ids, owner = [], []
        for i, s in enumerate(sentences):
            t = tok.encode((" " if i else "") + s, add_special_tokens=False)
            ids += t
            owner += [i] * len(t)
        per = [[] for _ in sentences]
        for w in range(0, len(ids), W):
            win = ids[w: w + W]
            if len(win) < 2:
                break
            logits = model(torch.tensor([win]).cuda()).logits[0].float()
            nll = -torch.log_softmax(logits[:-1], -1).gather(1, torch.tensor(win[1:]).cuda()[:, None])[:, 0]
            for t, v in enumerate(nll.tolist(), start=1):
                per[owner[w + t]].append(v)
        return per

    rows, sent_h, sent_ai = [], [], []
    for i, (e, label) in enumerate(zip(eng, y)):
        per = sentence_nll(e["sentences"])
        allv = [v for p in per for v in p]
        means = [float(np.mean(p)) for p in per if p]
        f = dict(e["heur"], meanNLL=float(np.mean(allv)) if allv else 0.0, tokSD=float(np.std(allv)) if allv else 0.0,
                 sentSD=float(np.std(means)) if len(means) > 1 else 0.0)
        rows.append(f)
        (sent_ai if label else sent_h).extend(means)
        if i % 100 == 0:
            print(f"특징 {i}/{len(eng)}", flush=True)

    y = np.array(y)
    out = {"calibrated": True, "scorer": a.scorer, "n": len(y)}
    for name, keys in (("full", FULL), ("heur", HEUR)):
        X = np.array([[r[k] for k in keys] for r in rows])
        mu, sd = X.mean(0), X.std(0) + 1e-6
        Xtr, Xte, ytr, yte = train_test_split((X - mu) / sd, y, test_size=0.25, random_state=a.seed, stratify=y)
        clf = LogisticRegression(C=1.0, max_iter=2000).fit(Xtr, ytr)
        auc = roc_auc_score(yte, clf.predict_proba(Xte)[:, 1])
        acc = clf.score(Xte, yte)
        w = clf.coef_[0] / sd  # 표준화 전 원래 단위로 되돌린다
        b = float(clf.intercept_[0] - (clf.coef_[0] * mu / sd).sum())
        out[name] = {"bias": round(b, 4), "weights": {k: round(float(v), 4) for k, v in zip(keys, w)}}
        out[f"{name}_eval"] = {"auc": round(float(auc), 4), "accuracy": round(float(acc), 4)}
        print(f"[{name}] AUC {auc:.3f}, 정확도 {acc:.3f}")

    mh, ma = float(np.median(sent_h)), float(np.median(sent_ai))
    out["sentence"] = {"pivotNLL": round((mh + ma) / 2, 4), "slope": round(float(np.clip(4 / max(mh - ma, 1e-3), 0.5, 6)), 4)}
    Path(a.out).write_text(json.dumps(out, indent=2, ensure_ascii=False))
    print(f"저장 → {a.out}")


if __name__ == "__main__":
    main()
