"""3단계: 오픈 모델을 휴머나이징 전용으로 파인튜닝한다 (LoRA, Unsloth).

python train/03_finetune.py --data data/pairs.jsonl --out runs/hz
Colab 무료 T4 기준 Qwen3-1.7B, 8천 쌍, 2에폭에 1~2시간 정도 걸린다.

프롬프트는 브라우저와 똑같이 만든다: system+user에 chat template을 씌우고(enable_thinking=False)
그 뒤에 정답(사람 글)을 붙인다. 손실은 정답 부분에서만 계산한다.
"""
import argparse
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import read_jsonl  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/pairs.jsonl")
    ap.add_argument("--out", default="runs/hz")
    ap.add_argument("--base", default="unsloth/Qwen3-1.7B", help="베이스 모델. 브라우저용 ONNX가 있는 계열이어야 한다")
    ap.add_argument("--max-len", type=int, default=2048)
    ap.add_argument("--epochs", type=float, default=2)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--rank", type=int, default=32)
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--accum", type=int, default=4)
    ap.add_argument("--eval-frac", type=float, default=0.03)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()

    from unsloth import FastLanguageModel, is_bfloat16_supported  # noqa: I001  (unsloth는 가장 먼저 import)
    import torch
    from datasets import Dataset
    from transformers import DataCollatorForSeq2Seq, Trainer, TrainingArguments

    model, tok = FastLanguageModel.from_pretrained(a.base, max_seq_length=a.max_len, load_in_4bit=True)
    model = FastLanguageModel.get_peft_model(
        model, r=a.rank, lora_alpha=a.rank * 2, lora_dropout=0, bias="none",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth", random_state=a.seed,
    )

    def template(msgs, **kw):
        return tok.apply_chat_template(msgs, tokenize=False, enable_thinking=False, **kw)

    # 답 뒤에 붙는 종료 표시를 chat template에서 직접 알아낸다 (Qwen이면 <|im_end|>)
    probe = template([{"role": "user", "content": "x"}, {"role": "assistant", "content": "§§§"}])
    end = probe.split("§§§", 1)[1].rstrip("\n") or tok.eos_token
    print("종료 표시:", repr(end))

    rows = read_jsonl(a.data)
    random.Random(a.seed).shuffle(rows)
    feats, skipped = [], 0
    for r in rows:
        prompt = template(r["messages"][:2], add_generation_prompt=True)
        p_ids = tok(prompt, add_special_tokens=False).input_ids
        f_ids = tok(prompt + r["messages"][2]["content"] + end, add_special_tokens=False).input_ids
        if f_ids[: len(p_ids)] != p_ids or len(f_ids) > a.max_len:
            skipped += 1
            continue
        feats.append({"input_ids": f_ids, "attention_mask": [1] * len(f_ids),
                      "labels": [-100] * len(p_ids) + f_ids[len(p_ids):]})
    print(f"학습 예제 {len(feats)}개 (건너뜀 {skipped}개)")
    n_eval = max(20, int(len(feats) * a.eval_frac))
    train_ds, eval_ds = Dataset.from_list(feats[n_eval:]), Dataset.from_list(feats[:n_eval])

    args = TrainingArguments(
        output_dir=a.out, per_device_train_batch_size=a.batch, gradient_accumulation_steps=a.accum,
        num_train_epochs=a.epochs, learning_rate=a.lr, warmup_ratio=0.03, lr_scheduler_type="cosine",
        weight_decay=0.01, logging_steps=10, eval_strategy="steps", eval_steps=100, save_strategy="no",
        fp16=not is_bfloat16_supported(), bf16=is_bfloat16_supported(), optim="adamw_8bit",
        group_by_length=True, report_to="none", seed=a.seed,
    )
    trainer = Trainer(model=model, args=args, train_dataset=train_ds, eval_dataset=eval_ds,
                      data_collator=DataCollatorForSeq2Seq(tok, padding=True, label_pad_token_id=-100))
    trainer.train()
    print("평가 손실:", trainer.evaluate())

    out = Path(a.out)
    model.save_pretrained(out / "lora")
    tok.save_pretrained(out / "lora")

    # 눈으로 확인할 수 있게 평가 예제 몇 개를 실제로 돌려 본다
    FastLanguageModel.for_inference(model)
    for r in rows[:3]:
        prompt = template(r["messages"][:2], add_generation_prompt=True)
        ids = tok(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
        with torch.no_grad():
            g = model.generate(**ids, max_new_tokens=700, do_sample=True, temperature=0.9, top_p=0.92)
        print("\n=== AI 말투 입력 ===\n" + r["ai"] + "\n=== 모델 출력 ===\n"
              + tok.decode(g[0, ids.input_ids.shape[1]:], skip_special_tokens=True))

    model.save_pretrained_merged(str(out / "merged"), tok, save_method="merged_16bit")
    print(f"\n합친 모델 저장 → {out / 'merged'}  (다음: 04_export_web.py)")


if __name__ == "__main__":
    main()
