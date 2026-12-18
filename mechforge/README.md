# MECHFORGE

로봇의 두뇌를 블록 코딩으로 만들고, 다른 사람이 만든 로봇과 3D로 대결하는 코딩 플랫폼.

## 구조
- `shared/` 규칙 엔진. 서버와 브라우저가 같이 쓴다.
  - `compile.js` 블록 JSON → 바이트코드, `sim.js` 결정론적 전투 VM, `parts.js` 부품과 맵, `bots.js` 공식 로봇, `mechscript.js` 텍스트 보기
- `client/` 브라우저 앱 (three.js 3D 뷰어, Blockly 에디터)
  - `arena3d.js` 경기장과 재생, `robot3d.js` 부품 조합으로 만드는 로봇 모델, `fx3d.js` 파티클과 폭발, `blocks.js` 블록 언어
  - `pages/` 갤러리, 로봇 상세, 에디터, 전투
- `src/worker.js` Cloudflare Worker. `scripts/build.mjs`가 번들과 `public/`을 `src/static.js`에 넣는다.

## 실행
```
npm install
npm test              # 전투 엔진 라운드로빈 + 결정론 검사
npm run dev           # http://127.0.0.1:8788
CLOUDFLARE_API_TOKEN=proxy-injected WRANGLER_SEND_METRICS=false npx wrangler deploy
```

## 라이선스 메모
- Blockly: Apache 2.0, three.js: MIT, Pretendard: OFL (자주 쓰는 한글 2,350자만 남긴 부분 글꼴)
