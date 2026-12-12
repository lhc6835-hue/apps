"""1단계: 사람이 쓴 글을 모아 학습용 조각(passage)으로 자른다.

python train/01_collect.py --out data/passages.jsonl --per-source 2500
python train/01_collect.py --out data/passages.jsonl --local my_writing/ --local-tone blog --local-persona student

--local 폴더의 .txt/.md 파일은 본인이 직접 쓴 글을 넣는 곳이다. 넣을수록 결과가 본인 문체에 가까워진다.
"""
import argparse
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import SOURCES, clean_text, detect_lang, passages, write_jsonl  # noqa: E402


def iter_source(src, limit_docs):
    if "hub_file" in src:
        from huggingface_hub import hf_hub_download
        repo, fname = src["hub_file"]
        path = hf_hub_download(repo, fname, repo_type="dataset")
        with open(path, encoding="utf-8") as f:
            for i, line in enumerate(f):
                if i >= limit_docs:
                    break
                v = json.loads(line).get(src["field"])
                for t in v if isinstance(v, list) else [v]:
                    if t:
                        yield t
        return
    from datasets import load_dataset
    name, config, split = src["dataset"]
    ds = load_dataset(name, config, split=split, streaming=True)
    for i, row in enumerate(ds):
        if i >= limit_docs:
            break
        t = row.get(src["field"])
        if t:
            yield t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/passages.jsonl")
    ap.add_argument("--per-source", type=int, default=2500, help="출처마다 최대 조각 수")
    ap.add_argument("--only", nargs="*", help="이 이름의 출처만 (예: hc3_en ko_petitions)")
    ap.add_argument("--no-hub", action="store_true", help="공개 데이터셋은 건너뛰고 --local만 쓴다")
    ap.add_argument("--local", help="직접 쓴 글(.txt/.md)이 든 폴더")
    ap.add_argument("--local-tone", default="blog")
    ap.add_argument("--local-persona", default="student")
    ap.add_argument("--local-purpose", default="etc")
    ap.add_argument("--local-repeat", type=int, default=3, help="직접 쓴 글은 비중을 높이려고 여러 번 자른다")
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    rng = random.Random(a.seed)

    rows, seen = [], set()

    def add(text, meta):
        for p in passages(clean_text(text), meta["lang"], rng):
            key = p[:80]
            if key in seen:
                continue
            seen.add(key)
            rows.append({"text": p, **meta})
            yield

    if not a.no_hub:
        for src in SOURCES:
            if a.only and src["name"] not in a.only:
                continue
            meta = {k: src[k] for k in ("lang", "tone", "persona", "purpose")} | {"source": src["name"]}
            n = 0
            try:
                for doc in iter_source(src, limit_docs=a.per_source * 6):
                    for _ in add(doc, meta):
                        n += 1
                    if n >= a.per_source:
                        break
                print(f"[ok] {src['name']}: {n}개", flush=True)
            except Exception as e:  # 데이터셋이 없어지거나 형식이 바뀐 경우
                print(f"[건너뜀] {src['name']}: {type(e).__name__}: {e}", flush=True)

    if a.local:
        files = [p for p in Path(a.local).rglob("*") if p.suffix.lower() in (".txt", ".md")]
        n = 0
        for _ in range(a.local_repeat):
            for f in files:
                t = f.read_text("utf-8", errors="ignore")
                meta = {"lang": detect_lang(t), "tone": a.local_tone, "persona": a.local_persona,
                        "purpose": a.local_purpose, "source": "local"}
                for _ in add(t, meta):
                    n += 1
            seen.clear()  # 반복할 때마다 다른 길이로 잘리게
        print(f"[ok] local: {n}개 ({len(files)}개 파일)")

    rng.shuffle(rows)
    write_jsonl(a.out, rows)
    by = {}
    for r in rows:
        by[r["lang"]] = by.get(r["lang"], 0) + 1
    print(f"총 {len(rows)}개 저장 → {a.out}  {by}")


if __name__ == "__main__":
    main()
