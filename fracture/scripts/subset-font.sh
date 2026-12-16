#!/bin/bash
# 게임 코드에 쓰인 글자만 남겨 Pretendard를 줄인다.
# 사용: scripts/subset-font.sh <Pretendard otf가 있는 폴더>
set -e
SRC=${1:?pretendard static otf dir}
cd "$(dirname "$0")/.."
python3 - <<'PY' > /tmp/fracture-chars.txt
import glob, string
s = set(string.printable)
for f in glob.glob('public/js/**/*.js', recursive=True) + ['public/index.html']:
    s |= set(open(f, encoding='utf8').read())
s |= set('·—…←→↑↓◆')
print(''.join(sorted(c for c in s if c >= ' ')))
PY
for w in Regular SemiBold; do
  out=public/fonts/pretendard-sub.woff2; [ $w = SemiBold ] && out=public/fonts/pretendard-sub-semibold.woff2
  pyftsubset "$SRC/Pretendard-$w.otf" --text-file=/tmp/fracture-chars.txt --flavor=woff2 --layout-features='*' --output-file=$out
done
ls -la public/fonts
