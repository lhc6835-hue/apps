#!/bin/bash
# 음악 파일(music/*.mp3)을 KV에 올린다. Worker 용량 한도(3MB gzip) 때문에 따로 둔다.
cd "$(dirname "$0")/.."
NS=$(grep -o '"id": "[0-9a-f]*"' wrangler.jsonc | head -1 | grep -o '[0-9a-f]\{32\}')
for f in music/*.mp3; do
  npx wrangler kv key put --remote --namespace-id "$NS" "$f" --path "$f"
done
