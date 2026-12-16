# FRACTURE

Nothing remains whole. 무너진 기하학 세계를 떠다니는 CORE의 2D 횡스크롤 액션 어드벤처.

- 플레이: https://fracture.celesta.workers.dev
- 현재 범위: 1지역 THE REMNANTS(방 12개) + 보스 THE COLLAPSED

## 조작
- PC: A/D 이동 · Space 점프 · 클릭/J 공격(3단) · Shift/L/우클릭 대시 · E 형태 변화 · M 지도 · Esc 메뉴
- 모바일(가로): 왼쪽 끌어 이동 · 오른쪽 공격/점프/대시 버튼
- 게임패드: A 점프 · X 공격 · B/RB 대시 · Y 형태 변화

## 개발
- `node scripts/dev-server.mjs` (MUSIC_DIR=music) 또는 `npx wrangler dev`
- `node scripts/check-zone.mjs [roomId]` 지역 연결/배치 검사
- `scripts/subset-font.sh <pretendard static dir>` 글자를 바꾸면 폰트 서브셋 다시 만들기
- 배포: `CLOUDFLARE_API_TOKEN=... npx wrangler deploy` (정적 파일은 src/static.js로 묶임)
- 음악은 용량 때문에 KV에 따로: `scripts/upload-music.sh`
- `?debug=1` 무적 + `__game.warp(roomId, x, y)`

음원/폰트 출처는 CREDITS.txt
