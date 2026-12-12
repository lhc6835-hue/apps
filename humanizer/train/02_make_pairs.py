"""2단계: 사람 글을 일부러 'AI 말투'로 바꿔서 (AI 말투 → 원래 사람 글) 쌍을 만든다.

모델은 이 쌍을 거꾸로 배운다. 입력은 AI 말투, 정답은 언제나 실제 사람이 쓴 원문이라서
모델이 내놓는 글의 분포가 사람 글 쪽으로 간다.

python train/02_make_pairs.py --in data/passages.jsonl --out data/pairs.jsonl --limit 8000
  --backend vllm     (기본, Colab GPU에서 가장 빠름)
  --backend hf       (vLLM이 안 깔릴 때. 느림)
  --backend openai --base-url http://localhost:11434/v1   (Ollama 등 OpenAI 호환 서버)
  --backend mock     (GPU 없이 파이프라인만 점검)
"""
import argparse
import os
import random
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import (aiify_messages, build_messages, clean_generation, label_settings, load_prompt,  # noqa: E402
                    pair_ok, read_jsonl, write_jsonl)


def gen_vllm(model, convs, temperature, max_tokens):
    from vllm import LLM, SamplingParams
    llm = LLM(model=model, max_model_len=4096, gpu_memory_utilization=0.9,
              dtype="half", quantization="awq" if "awq" in model.lower() else None)
    sp = SamplingParams(temperature=temperature, top_p=0.95, max_tokens=max_tokens)
    outs = llm.chat(convs, sp, use_tqdm=True)
    return [o.outputs[0].text for o in outs]


def gen_hf(model, convs, temperature, max_tokens, batch=8):
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(model)
    tok.padding_side = "left"
    m = AutoModelForCausalLM.from_pretrained(model, torch_dtype=torch.float16, device_map="auto")
    res = []
    for i in range(0, len(convs), batch):
        prompts = [tok.apply_chat_template(c, tokenize=False, add_generation_prompt=True) for c in convs[i:i + batch]]
        enc = tok(prompts, return_tensors="pt", padding=True).to(m.device)
        out = m.generate(**enc, max_new_tokens=max_tokens, do_sample=True, temperature=temperature, top_p=0.95)
        res += tok.batch_decode(out[:, enc.input_ids.shape[1]:], skip_special_tokens=True)
        print(f"{min(i + batch, len(convs))}/{len(convs)}", flush=True)
    return res


def gen_openai(model, convs, temperature, max_tokens, base_url):
    import requests
    key = os.environ.get("OPENAI_API_KEY", "none")
    res = []
    for i, c in enumerate(convs):
        r = requests.post(f"{base_url.rstrip('/')}/chat/completions", timeout=300,
                          headers={"Authorization": f"Bearer {key}"},
                          json={"model": model, "messages": c, "temperature": temperature, "max_tokens": max_tokens})
        r.raise_for_status()
        res.append(r.json()["choices"][0]["message"]["content"])
        if i % 50 == 0:
            print(f"{i}/{len(convs)}", flush=True)
    return res


def gen_mock(convs):
    """점검용: 원문에 전형적인 AI 표현을 덧붙이기만 한다."""
    out = []
    for c in convs:
        text = re.search(r"<<<\n([\s\S]*)\n>>>", c[0]["content"]).group(1)
        if re.search(r"[가-힣]", text):
            out.append("현대 사회에서 이는 중요한 주제입니다. " + text + " 결론적으로, 이는 다양한 측면에서 의미가 있습니다.")
        else:
            out.append("In today's fast-paced world, this is crucial. " + text + " Ultimately, it is a testament to progress.")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", default="data/passages.jsonl")
    ap.add_argument("--out", default="data/pairs.jsonl")
    ap.add_argument("--limit", type=int, default=8000)
    ap.add_argument("--backend", default="vllm", choices=["vllm", "hf", "openai", "mock"])
    ap.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct-AWQ", help="AI 말투를 만들 오픈 모델")
    ap.add_argument("--base-url", default="http://localhost:11434/v1")
    ap.add_argument("--light-ratio", type=float, default=0.35, help="가볍게 AI화한 예제 비율")
    ap.add_argument("--temperature", type=float, default=0.8)
    ap.add_argument("--max-tokens", type=int, default=1200)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    rng = random.Random(a.seed)

    rows = read_jsonl(a.inp)[: a.limit]
    levels = ["light" if rng.random() < a.light_ratio else "heavy" for _ in rows]
    convs = [aiify_messages(r["text"], r["lang"], lv, rng) for r, lv in zip(rows, levels)]
    print(f"{len(convs)}개 생성 시작 ({a.backend}, {a.model})", flush=True)

    if a.backend == "vllm":
        outs = gen_vllm(a.model, convs, a.temperature, a.max_tokens)
    elif a.backend == "hf":
        outs = gen_hf(a.model, convs, a.temperature, a.max_tokens)
    elif a.backend == "openai":
        outs = gen_openai(a.model, convs, a.temperature, a.max_tokens, a.base_url)
    else:
        outs = gen_mock(convs)

    P = load_prompt()
    pairs, dropped = [], 0
    for r, lv, raw in zip(rows, levels, outs):
        ai = clean_generation(raw)
        if not pair_ok(r["text"], ai, r["lang"]):
            dropped += 1
            continue
        s = label_settings(r["text"], ai, r, rng)
        msgs = build_messages(P, s, ai) + [{"role": "assistant", "content": r["text"]}]
        pairs.append({"messages": msgs, "ai": ai, "human": r["text"], "settings": s,
                      "meta": {"source": r.get("source"), "aiify": lv}})
    write_jsonl(a.out, pairs)
    print(f"쌍 {len(pairs)}개 저장 → {a.out} (걸러낸 것 {dropped}개)")


if __name__ == "__main__":
    main()
