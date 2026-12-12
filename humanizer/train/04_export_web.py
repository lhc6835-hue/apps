"""4단계: 파인튜닝한 모델을 브라우저(transformers.js, WebGPU)용 ONNX로 바꿔서 Hugging Face에 올린다.

python train/04_export_web.py --merged runs/hz/merged --out runs/hz/web --repo 내아이디/humanizer-qwen3-1.7b

결과 폴더 구조 (transformers.js가 읽는 형식):
  config.json, generation_config.json, tokenizer.json, tokenizer_config.json
  onnx/model_q4f16.onnx, onnx/model_q4f16.onnx_data      (4비트 가중치 + fp16 연산, 약 1.2GB)

올린 뒤 웹페이지의 '재작성 모델' 칸에 저장소 이름을 넣거나, 주소 뒤에 ?model=저장소이름 을 붙이면 된다.
"""
import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

TOKENIZER_FILES = ["tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "vocab.json", "merges.txt",
                   "added_tokens.json", "chat_template.jinja", "generation_config.json"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--merged", default="runs/hz/merged")
    ap.add_argument("--out", default="runs/hz/web")
    ap.add_argument("--repo", help="올릴 Hugging Face 저장소 (예: myname/humanizer-qwen3-1.7b). 비우면 올리지 않는다")
    ap.add_argument("--private", action="store_true", help="비공개로 올리기 (브라우저에서 못 받으니 주의)")
    a = ap.parse_args()
    merged, out = Path(a.merged), Path(a.out)
    build = out.parent / "genai_build"

    # 1) onnxruntime-genai 모델 빌더: int4 가중치 + WebGPU용 fp16
    subprocess.run([sys.executable, "-m", "onnxruntime_genai.models.builder", "-m", str(merged), "-o", str(build),
                    "-p", "int4", "-e", "web", "-c", str(out.parent / "hf_cache")], check=True)

    # 2) transformers.js 형식으로 다시 저장 (외부 데이터 파일 이름이 정해져 있다)
    import onnx
    (out / "onnx").mkdir(parents=True, exist_ok=True)
    m = onnx.load(str(build / "model.onnx"), load_external_data=True)
    ins = [i.name for i in m.graph.input]
    outs = [o.name for o in m.graph.output]
    need_in = {"input_ids", "attention_mask", "past_key_values.0.key", "past_key_values.0.value"}
    need_out = {"logits", "present.0.key", "present.0.value"}
    missing = (need_in - set(ins)) | (need_out - set(outs))
    if missing:
        raise SystemExit(f"ONNX 입출력 이름이 transformers.js 형식과 달라요: {missing}\n입력: {ins[:6]}\n출력: {outs[:4]}")
    kv_type = next(i for i in m.graph.input if i.name == "past_key_values.0.key").type.tensor_type.elem_type
    onnx.save_model(m, str(out / "onnx" / "model_q4f16.onnx"), save_as_external_data=True,
                    all_tensors_to_one_file=True, location="model_q4f16.onnx_data", size_threshold=1024)
    del m

    # 3) 설정·토크나이저
    for f in TOKENIZER_FILES:
        if (merged / f).exists():
            shutil.copy(merged / f, out / f)
    cfg = json.loads((merged / "config.json").read_text())
    cfg["transformers.js_config"] = {
        "dtype": "q4f16",
        "use_external_data_format": {"model_q4f16.onnx": 1},
        "kv_cache_dtype": {"q4f16": "float16" if kv_type == onnx.TensorProto.FLOAT16 else "float32"},
    }
    (out / "config.json").write_text(json.dumps(cfg, indent=2, ensure_ascii=False))
    tc_path = out / "tokenizer_config.json"
    tc = json.loads(tc_path.read_text())
    if "chat_template" not in tc and (out / "chat_template.jinja").exists():
        tc["chat_template"] = (out / "chat_template.jinja").read_text()  # transformers.js는 여기서 읽는다
        tc_path.write_text(json.dumps(tc, indent=2, ensure_ascii=False))
    if "chat_template" not in tc:
        raise SystemExit("tokenizer_config.json에 chat_template이 없어요. 베이스 모델의 토크나이저를 확인해 주세요.")
    (out / "README.md").write_text(
        "---\nlibrary_name: transformers.js\npipeline_tag: text-generation\ntags: [humanizer, onnx, webgpu]\n---\n"
        "# Humanizer\n\nAI 말투의 한국어·영어 글을 사람이 쓴 글처럼 다시 쓰도록 파인튜닝한 모델 (transformers.js, WebGPU용 q4f16).\n")

    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file()) / 1e9
    print(f"변환 완료 → {out} ({size:.2f} GB)")

    # 4) 업로드
    if a.repo:
        from huggingface_hub import HfApi
        api = HfApi()
        api.create_repo(a.repo, private=a.private, exist_ok=True)
        api.upload_folder(folder_path=str(out), repo_id=a.repo, commit_message="Humanizer web model")
        print(f"올림 → https://huggingface.co/{a.repo}")
        print(f"웹페이지에서 쓰기: 주소 뒤에 ?model={a.repo}")


if __name__ == "__main__":
    main()
